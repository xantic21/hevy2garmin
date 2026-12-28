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

/** The jobs of the workflow, each as its own text. */
const jobsOf = (text: string) =>
  text
    .split("\n")
    .filter((l) => !l.trim().startsWith("#"))
    .join("\n")
    .split(/^jobs:$/m)[1]
    .split(/^(?=  [\w-]+:$)/m)
    .slice(1);

/** A step that runs, and whose failure fails the job. */
const binding = (job: string, step: string) => !/^    if:/m.test(job) && !/^    continue-on-error:/m.test(job) && !/^\s+(if|continue-on-error):/m.test(step);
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
/** Both steps stand one after the other in a job that counts, with the runner's own shell, which stops at a failure. */
const previewServed = (text: string) =>
  jobsOf(text).some((job) => {
    const steps = stepsOf(job).map((step) => step.trimEnd());
    const at = steps.indexOf(PREVIEW_STEPS[0]);
    return at >= 0 && steps[at + 1] === PREVIEW_STEPS[1] && PREVIEW_STEPS.every((step) => binding(job, step)) && !/^\s+shell:/m.test(job.split(/^    steps:$/m)[0]);
  }) && !/^\s+shell:/m.test(text.split(/^jobs:$/m)[0]);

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
      `jobs:\n  a:\n${service}    env:\n      DATABASE_URL: ${url}\n    steps:\n      - name: t\n${extra}        run: ${run}\n`;
    const good = 'TEST_DATABASE_URL="${DATABASE_URL:?}" npx vitest run lib/x.db.test.ts';
    expect(databaseTestsRun(job("", good))).toContain("lib/x.db.test.ts");
    for (const [what, text] of [
      ["an empty URL", job("", 'TEST_DATABASE_URL="" npx vitest run lib/x.db.test.ts')],
      ["an unset database", job("", good, '""')],
      ["no database service", job("", good, undefined, "")],
      ["a step switched off", job("        if: false\n", good)],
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
      ["the job switched off", workflow.replace(/^(  [\w-]+:\n)(?=(?:(?!^  [\w-]+:\n)[\s\S])*Start that preview build)/m, "$1    if: false\n")],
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
