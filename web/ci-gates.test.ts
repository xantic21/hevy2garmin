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

  it("starts the preview build and asks it for the sign-in page", () => {
    const step = jobsOf(workflow).flatMap(stepsOf).find((s) => s.includes("Start that preview build"))!;
    expect(step).toMatch(/VERCEL_ENV: preview/);
    expect(step).toMatch(/next start[\s\S]*\/login/);
    // The whole line: with "true ||" before it the step would pass without an answer.
    expect(step.split("\n").map((line) => line.trim())).toContain('[ "$code" = "200" ] || { echo "GET /login -> $code"; cat preview.log; exit 1; }');
    // The whole server ends with the step, not only npx.
    expect(step).toMatch(/setsid npx next start[\s\S]*kill -- -"\$server"/);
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
