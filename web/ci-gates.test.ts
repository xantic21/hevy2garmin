/** Audit H-14, H-32, H-33: CI runs what it claims to run. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(join(__dirname, "..", ".github", "workflows", "ci.yml"), "utf8");
function dbTests(dir = ""): string[] {
  return readdirSync(join(__dirname, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return ["node_modules", ".next"].includes(entry.name) ? [] : dbTests(path);
    return /\.db(\.[a-z]+)*\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** When the workflow runs, word for word: a filter on the pull request would leave some of them unchecked. */
const TRIGGER = `on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
`;
/** Every key at this depth is one of these, spelled like this. So `"if"`, `if :`, `needs` and what comes next are all noticed (audit N43). */
const only = (text: string, indent: string, keys: string) => text.split("\n").every((l) => !new RegExp(`^${indent}[^ ]`).test(l) || new RegExp(`^${indent}(${keys}):( |$)`).test(l));
/** Variables that decide what a shell or Node does before it reads its command. */
const PRELOADED = /\b(BASH_ENV|SHELLOPTS|BASHOPTS|LD_PRELOAD|NODE_OPTIONS|GITHUB_ENV|GITHUB_PATH)\b|\bPATH["']?\s*:/;

/** The jobs of a workflow that runs for every pull request, each as its own text. */
function jobsOf(text: string): string[] {
  const plain = text.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  if (!`${plain}\n`.split(/^(?=\S)/m).some((block) => block.trimEnd() === TRIGGER.trimEnd())) return [];
  if (!only(plain, "", "name|on|permissions|concurrency|jobs") || PRELOADED.test(plain)) return [];
  return plain.split(/^jobs:$/m)[1].split(/^(?=  [\w-]+:$)/m).slice(1);
}

/** A step that runs, with the runner's own shell, which stops at a failure, and whose failure fails the job. */
const binding = (job: string, step: string) =>
  only(job.split(/^    steps:$/m)[0].replace(/^.*\n/, ""), "    ", "name|runs-on|timeout-minutes|defaults|services|env") &&
  only(job.split(/^    steps:$/m)[1] ?? "-", "    ", "") &&
  !/\bshell["']?\s*:/.test(job) &&
  only(step.replace(/^      - /, "        "), "        ", "name|id|uses|with|env|working-directory|run");
const stepsOf = (job: string) => job.split(/^(?=      - )/m).slice(1);
/** A job that starts its own Postgres and names it. */
const hasDatabase = (job: string) => /^    services:\n      postgres:\n        image: postgres:/m.test(job) && /^\s+DATABASE_URL: postgres(ql)?:\/\/\S+@localhost:\d+\/\S+$/m.test(job);

/** The database tests that really run: in a job with a database, with a URL that cannot be empty. */
function databaseTestsRun(text: string): string[] {
  return jobsOf(text)
    .filter(hasDatabase)
    .flatMap((job) => stepsOf(job).filter((step) => binding(job, step)))
    .flatMap((step) => step.split("\n"))
    .filter((l) => /^\s*(run: )?([A-Z_]+=\w+ )*TEST_DATABASE_URL="\$\{DATABASE_URL:\?\}" npx vitest run /.test(l) && !/[|;&]/.test(l))
    .flatMap((l) => l.trim().split(/\s+/));
}

const targetsChecked = (text: string) =>
  jobsOf(text).some((job) => stepsOf(job).some((step) => binding(job, step) && /^        run: python3 tools\/maintenance\/strict_mutations\.py --targets$/m.test(step)));

/** The preview Vercel would build, and its start: word for word, so that nothing in them can be passed over. */
const PREVIEW_STEPS = [
  `      - name: Build the way it is deployed (a Vercel preview, synthetic staging)
        env:
          DATABASE_URL: postgres://ci:ci@localhost:5432/ci
          VERCEL: "1"
          VERCEL_ENV: preview
          H2G_STAGING: synthetic
        run: npm run build`,
  `      - name: Start that preview build and answer on /login
        env:
          DATABASE_URL: postgres://ci:ci@localhost:5432/ci
          VERCEL: "1"
          VERCEL_ENV: preview
          H2G_STAGING: synthetic
          H2G_PASSWORD: ci-test-password
          HEVY2GARMIN_SECRET: ci-test-secret-32-chars-abcdefgh
        run: |
          setsid npx next start --port 8095 --hostname 127.0.0.1 > preview.log 2>&1 &
          server=$!
          code=
          for i in $(seq 1 30); do
            sleep 1
            code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8095/login || true)
            [ "$code" = "200" ] && break
          done
          kill -- -"$server"
          sleep 1
          ! curl -s -o /dev/null http://127.0.0.1:8095/login || { echo "the preview server is still running"; exit 1; }
          [ "$code" = "200" ] || { echo "GET /login -> $code"; cat preview.log; exit 1; }`,
];
const NAME = (step: string) => `${step.split("\n")[0]}\n`;
/** Both steps stand one after the other in a job that counts. */
const previewServed = (text: string) =>
  jobsOf(text).some((job) => {
    const steps = stepsOf(job).map((step) => step.trimEnd());
    const at = steps.indexOf(PREVIEW_STEPS[0]);
    return at >= 0 && steps[at + 1] === PREVIEW_STEPS[1] && PREVIEW_STEPS.every((step) => binding(job, step));
  });

describe("ci.yml", () => {
  it("runs every database test in a job with a database", () => {
    const runs = databaseTestsRun(workflow);
    const found = dbTests();
    expect(found.length).toBeGreaterThan(5);
    expect(found.filter((file) => !runs.includes(file))).toEqual([]);
  });

  it("checks that every negative control still finds its target", () => {
    expect(targetsChecked(workflow)).toBe(true);
  });

  it("does not count a test run that could not fail or has no database", () => {
    const job = (extra: string, run: string, url = "postgresql://test:test@localhost:5432/x", service = "    services:\n      postgres:\n        image: postgres:16\n") =>
      `${TRIGGER}\njobs:\n  a:\n${service}    env:\n      DATABASE_URL: ${url}\n    steps:\n      - name: t\n${extra}        run: ${run}\n`;
    const good = 'TEST_DATABASE_URL="${DATABASE_URL:?}" npx vitest run lib/x.db.test.ts';
    expect(databaseTestsRun(job("", good))).toContain("lib/x.db.test.ts");
    for (const [what, text] of [
      ["an empty URL", job("", 'TEST_DATABASE_URL="" npx vitest run lib/x.db.test.ts')],
      ["an unset database", job("", good, '""')],
      ["no database service", job("", good, undefined, "")],
      ["a step switched off", job("        if: false\n", good)],
      ["a step switched off in quotes", job('        "if": false\n', good)],
      ["a step switched off with a space", job("        if : false\n", good)],
      ["a step that begins with being off", job("", good).replace("- name: t\n", "- if: false\n        name: t\n")],
      ["a job switched off below its steps", `${job("", good)}    if: false\n`],
      ["no pull request", job("", good).replace("  pull_request:\n    branches: [main]\n", "")],
      ["a masked failure", job("", `${good} || true`)],
      ["a tolerated failure", job("        continue-on-error: true\n", good)],
    ]) expect(databaseTestsRun(text), what).toEqual([]);
    const targets = "python3 tools/maintenance/strict_mutations.py --targets";
    expect(targetsChecked(job("", targets))).toBe(true);
    expect(targetsChecked(job("", `${targets} || true`))).toBe(false);
    expect(targetsChecked(job("        if: false\n", targets))).toBe(false);
    expect(targetsChecked(job("        continue-on-error: true\n", targets))).toBe(false);
  });

  it("builds and starts the Vercel preview, whole and binding", () => {
    expect(previewServed(workflow)).toBe(true);
    const [build, start] = PREVIEW_STEPS;
    const script = '          code=\n';
    /** The job of the preview, with `lines` among its own keys. */
    const inJob = (lines: string, from = workflow) => from.replace(/^(  [\w-]+:\n)(?=(?:(?!^  [\w-]+:\n)[\s\S])*Start that preview build)/m, (head) => `${head}${lines}`);
    const off = workflow.replace("\njobs:\n", "$&  off:\n    if: false\n    runs-on: ubuntu-latest\n    steps:\n      - run: true\n\n");
    // What changes nothing for these steps is let through: another job that is off, a variable of the job.
    expect(off).not.toBe(workflow);
    expect(previewServed(off)).toBe(true);
    expect(previewServed(inJob("    env:\n      SOME_VALUE: x\n"))).toBe(true);
    for (const [what, text] of [
      ["the start switched off", workflow.replace(NAME(start), `$&        if: false\n`)],
      ["the build switched off", workflow.replace(NAME(build), `$&        if: false\n`)],
      ["a tolerated failure of the start", workflow.replace(NAME(start), `$&        continue-on-error: true\n`)],
      ["a tolerated failure of the build", workflow.replace(NAME(build), `$&        continue-on-error: true\n`)],
      ["an early end", workflow.replace(script, `${script}          exit 0\n`)],
      ["an answer nobody gave", workflow.replace('          kill -- -"$server"\n', "          code=200\n$&")],
      ["a masked last line", workflow.replace('          [ "$code" = "200" ] || {', '          true || [ "$code" = "200" ] || {')],
      ["a shell that goes on after a failure", workflow.replace(NAME(start), `$&        shell: bash {0}\n`)],
      ["such a shell for the whole job", workflow.replace(/^    defaults:\n      run:\n/gm, "$&        shell: bash {0}\n")],
      ["the self-hosted shape", workflow.replace('          VERCEL: "1"\n', "")],
      ["a masked build", workflow.replace("H2G_STAGING: synthetic\n        run: npm run build\n", "H2G_STAGING: synthetic\n        run: npm run build || true\n")],
      ["the job switched off", inJob("    if: false\n")],
      // Audit N43: other spellings, and what stands around the job.
      ["the job switched off in quotes", inJob('    "if": false\n')],
      ["the job switched off in single quotes", inJob("    'if': false\n")],
      ["the job switched off with a space", inJob("    if : false\n")],
      ["a tolerated failure of the job in quotes", inJob('    "continue-on-error": true\n')],
      ["keys taken from elsewhere", inJob("    <<: *off\n")],
      ["a job that waits for one that is off", inJob("    needs: off\n", off)],
      ["a file the shell reads first", inJob("    env:\n      BASH_ENV: ./off.sh\n")],
      ["such a file for the workflow", workflow.replace("\njobs:\n", "\nenv:\n  BASH_ENV: ./off.sh\n$&")],
      ["such a file from an earlier step", workflow.replace(NAME(build), '      - run: echo "BASH_ENV=./off.sh" >> "$GITHUB_ENV"\n$&')],
      ["a shell that runs nothing", inJob("    env: { SHELLOPTS: noexec }\n")],
      ["such a shell in quotes", inJob('    defaults:\n      run:\n        "shell": bash -n {0}\n')],
      ["such a shell for the workflow", workflow.replace("\njobs:\n", "\ndefaults:\n  run:\n    shell : bash -n {0}\n$&")],
      ["no pull request", workflow.replace("  pull_request:\n    branches: [main]\n", "")],
      ["closed pull requests only", workflow.replace("  pull_request:\n", "$&    types: [closed]\n")],
      ["pull requests for another branch", workflow.replace("  pull_request:\n    branches: [main]\n", "  pull_request:\n    branches: [off]\n")],
      ["pull requests without some files", workflow.replace("  pull_request:\n", "$&    paths-ignore: [web/**]\n")],
      ["the trigger twice", workflow.replace("\npermissions:\n", '\n"on": workflow_dispatch\n$&')],
    ]) {
      expect(text, `${what}: planted`).not.toBe(workflow);
      expect(previewServed(text), what).toBe(false);
    }
  });

  it("lets a pull request skip the browser runs only for documents, never for tools", () => {
    const patterns = [...workflow.matchAll(/grep -qvE '([^']+)' <<< "\$changed" \|\| run=false/g)].map((m) => new RegExp(m[1]));
    expect(patterns).toHaveLength(2);
    for (const skip of patterns) {
      for (const path of ["docs/a.md", "README.md"]) expect(skip.test(path), path).toBe(true);
      for (const path of ["tools/portfolio/policy.json", "tools/maintenance/strict_mutations.py", "web/app/page.tsx", "web/README.md"]) expect(skip.test(path), path).toBe(false);
    }
  });
});
