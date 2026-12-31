/** The owner's GO Deploy gate (scripts/go-deploy.mjs): one planted fault per condition. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkBuild, main, REPO } from "./scripts/go-deploy.mjs";

const SHA = "a".repeat(40);
const R = `repos/${REPO}`;
const PULL = `${R}/pulls/7`;
const COMMENT = `${R}/issues/comments/99`;
const LIST = `${R}/issues/7/comments?per_page=100&page=1`;
const OF_COMMIT = `${R}/commits/${SHA}/pulls?per_page=100`;
const HEAD = `${R}/git/ref/heads/main`;
const RUNS = `${R}/actions/runs?head_sha=${SHA}&branch=main&event=push&per_page=100`;
const JOBS = `${R}/actions/runs/5/jobs?filter=latest&per_page=100`;
const REQUIRED: string[] = JSON.parse(readFileSync(join(__dirname, "..", "tools", "portfolio", "policy.json"), "utf8")).run_profiles["ci.yml"]["push main"].full;
const DEPLOYMENTS = `${R}/deployments?sha=${SHA}&environment=Production&per_page=100`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answers = Record<string, any>;

function good(): Answers {
  const pull = { number: 7, base: { ref: "main", repo: { full_name: REPO } }, merged: true, merge_commit_sha: SHA, merged_at: "2026-01-01T10:00:00Z" };
  const comment = {
    id: 99,
    issue_url: `https://api.github.com/repos/${REPO}/issues/7`,
    user: { login: REPO.split("/")[0], type: "User" },
    author_association: "OWNER",
    performed_via_github_app: null,
    created_at: "2026-01-01T11:00:00Z",
    updated_at: "2026-01-01T11:00:00Z",
    body: `GO Deploy ${SHA}`,
  };
  return structuredClone({
    [PULL]: pull,
    [OF_COMMIT]: [pull],
    [COMMENT]: comment,
    [LIST]: [comment],
    [HEAD]: { object: { sha: SHA } },
    [RUNS]: { total_count: 1, workflow_runs: [{ id: 5, path: ".github/workflows/ci.yml", event: "push", head_branch: "main", head_sha: SHA, status: "completed", conclusion: "success", run_attempt: 1 }] },
    [JOBS]: { total_count: REQUIRED.length, jobs: REQUIRED.map((name) => ({ name, status: "completed", conclusion: "success", run_id: 5 })) },
    [DEPLOYMENTS]: [],
  });
}

const reader = (answers: Answers) => async (path: string) => {
  if (!(path in answers)) throw new Error(`cannot read ${path}`);
  return answers[path];
};
const call = (answers: Answers, commit = SHA) => main(["--pr", "7", "--comment", "99", "--commit", commit], { get: reader(answers) });
const production = { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_SHA: SHA };
async function build(answers: Answers, env: Record<string, string> = production) {
  const stamped: string[] = [];
  const code = await main(["build"], { env, get: reader(answers), stamp: (c: string) => stamped.push(c) });
  return { code, stamped };
}

afterEach(() => vi.restoreAllMocks());
const quiet = () => [vi.spyOn(console, "error").mockImplementation(() => {}), vi.spyOn(console, "log").mockImplementation(() => {})];

describe("the owner's GO", () => {
  it("passes both ways and stamps the commit", async () => {
    quiet();
    expect(await call(good())).toBe(0);
    expect(await build(good())).toEqual({ code: 0, stamped: [SHA] });
  });

  it("is found among other comments and on a later page", async () => {
    quiet();
    const answers = good();
    const go = answers[LIST][0];
    answers[LIST] = Array.from({ length: 100 }, (_, i) => ({ ...go, id: i, body: "note" }));
    answers[LIST.replace("&page=1", "&page=2")] = [go];
    expect((await build(answers)).code).toBe(0);
  });

  const commentFaults: Array<[string, Answers]> = [
    ["another pull request", { issue_url: `https://api.github.com/repos/${REPO}/issues/17` }],
    ["another author", { user: { login: "someone", type: "User" } }],
    ["a bot", { user: { login: REPO.split("/")[0], type: "Bot" } }],
    ["not the owner", { author_association: "COLLABORATOR" }],
    ["posted through an app", { performed_via_github_app: { slug: "claude" } }],
    ["edited", { updated_at: "2026-01-01T11:00:01Z" }],
    ["before the merge", { created_at: "2026-01-01T09:00:00Z", updated_at: "2026-01-01T09:00:00Z" }],
    ["no time", { created_at: null, updated_at: null }],
    ["another commit", { body: `GO Deploy ${"b".repeat(40)}` }],
    ["more text", { body: `GO Deploy ${SHA} please` }],
    ["a line break", { body: `GO Deploy ${SHA}\n` }],
  ];
  it.each(commentFaults)("refuses a comment: %s", async (_name, change) => {
    quiet();
    for (const list of [COMMENT, LIST]) {
      const answers = good();
      const target = list === LIST ? answers[LIST][0] : answers[COMMENT];
      Object.assign(target, change);
      if (list === COMMENT) expect(await call(answers)).toBe(1);
      else expect(await build(answers)).toEqual({ code: 1, stamped: [] });
    }
  });

  it("refuses a comment without the app field, or none at all", async () => {
    quiet();
    const answers = good();
    delete answers[LIST][0].performed_via_github_app;
    delete answers[COMMENT].performed_via_github_app;
    expect(await call(answers)).toBe(1);
    expect((await build(answers)).code).toBe(1);
    answers[LIST] = [];
    expect((await build(answers)).code).toBe(1);
  });

  const pullFaults: Array<[string, Answers]> = [
    ["not merged", { merged: false, merged_at: null }],
    ["another merge commit", { merge_commit_sha: "b".repeat(40) }],
    ["another branch", { base: { ref: "other", repo: { full_name: REPO } } }],
    ["another repository", { base: { ref: "main", repo: { full_name: "someone/fork" } } }],
  ];
  it.each(pullFaults)("refuses a pull request: %s", async (_name, change) => {
    quiet();
    const answers = good();
    Object.assign(answers[PULL], change);
    Object.assign(answers[OF_COMMIT][0], change);
    expect(await call(answers)).toBe(1);
    expect((await build(answers)).code).toBe(1);
  });

  it.each(["", "main", "a".repeat(39), "A".repeat(40)])("refuses the commit %j", async (commit) => {
    quiet();
    expect(await call(good(), commit)).toBe(1);
    expect((await build(good(), { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_SHA: commit })).code).toBe(1);
  });

  it.each([OF_COMMIT, LIST, RUNS, JOBS])("a build refuses when %s cannot be read", async (path) => {
    quiet();
    const answers = good();
    delete answers[path];
    expect(await build(answers)).toEqual({ code: 1, stamped: [] });
  });

  it.each([PULL, COMMENT, HEAD, RUNS, JOBS, DEPLOYMENTS])("the call refuses when %s cannot be read", async (path) => {
    quiet();
    const answers = good();
    delete answers[path];
    expect(await call(answers)).toBe(1);
  });

  const ciFaults: Array<[string, (a: Answers) => void]> = [
    ["no CI run", (a) => void (a[RUNS] = { total_count: 0, workflow_runs: [] })],
    ["runs left out", (a) => void (a[RUNS].total_count = 2)],
    ["CI running", (a) => void (a[RUNS].workflow_runs[0].status = "in_progress")],
    ["CI red", (a) => void (a[RUNS].workflow_runs[0].conclusion = "failure")],
    ["a re-run", (a) => void (a[RUNS].workflow_runs[0].run_attempt = 2)],
    ["only another workflow", (a) => void (a[RUNS].workflow_runs[0].path = ".github/workflows/other.yml")],
    ["a run of a pull request", (a) => void (a[RUNS].workflow_runs[0].event = "pull_request")],
    ["a run of another branch", (a) => void (a[RUNS].workflow_runs[0].head_branch = "other")],
    ["a run of another commit", (a) => void (a[RUNS].workflow_runs[0].head_sha = "b".repeat(40))],
    ["two CI runs", (a) => void (a[RUNS] = { total_count: 2, workflow_runs: [a[RUNS].workflow_runs[0], { ...a[RUNS].workflow_runs[0], id: 6 }] })],
    ["a skipped job", (a) => void (a[JOBS].jobs[0].conclusion = "skipped")],
    ["a job still running", (a) => void (a[JOBS].jobs[0].status = "in_progress")],
    ["a required job missing", (a) => void (a[JOBS] = { total_count: REQUIRED.length - 1, jobs: a[JOBS].jobs.slice(1) })],
    ["a required job twice", (a) => void (a[JOBS] = { total_count: REQUIRED.length + 1, jobs: [...a[JOBS].jobs, a[JOBS].jobs[0]] })],
    ["jobs left out", (a) => void (a[JOBS].total_count += 1)],
    ["a job of another run", (a) => void (a[JOBS].jobs[0].run_id = 6)],
  ];
  const callFaults: Array<[string, (a: Answers) => void]> = [
    ...ciFaults,
    ["main moved on", (a) => void (a[HEAD].object.sha = "b".repeat(40))],
    ["already deployed", (a) => void (a[DEPLOYMENTS] = [{ id: 1 }])],
  ];
  it.each(ciFaults)("a build refuses: %s", async (_name, plant) => {
    quiet();
    const answers = good();
    plant(answers);
    expect(await build(answers)).toEqual({ code: 1, stamped: [] });
  });

  it("a build of an approved commit still passes after main moved on (emergency stop)", async () => {
    quiet();
    const answers = good();
    answers[HEAD].object.sha = "b".repeat(40);
    expect((await build(answers)).code).toBe(0);
  });
  it.each(callFaults)("the call refuses: %s", async (_name, plant) => {
    quiet();
    const answers = good();
    plant(answers);
    expect(await call(answers)).toBe(1);
  });

  it("leaves builds that are not Vercel production to the quarantine, without reading anything", async () => {
    for (const env of [{}, { VERCEL_ENV: "preview" }, { VERCEL: "1", VERCEL_ENV: "preview" }] as Array<Record<string, string>>) {
      expect(await build({}, env)).toEqual({ code: 0, stamped: [] });
    }
  });

  it.each([
    { VERCEL: "1" },
    { VERCEL_GIT_COMMIT_SHA: SHA },
    { VERCEL: "1", VERCEL_ENV: "Production" },
    { VERCEL: "1", VERCEL_ENV: "staging" },
    { VERCEL_ENV: "development" },
  ] as Array<Record<string, string>>)("refuses a build on Vercel that does not say production or preview: %j", async (env) => {
    quiet();
    expect(await build(good(), env)).toEqual({ code: 1, stamped: [] });
  });

  it("the call checks every push run of the commit, not only ci.yml", async () => {
    quiet();
    const other = { id: 6, path: ".github/workflows/other.yml", event: "push", head_branch: "main", head_sha: SHA, status: "completed", conclusion: "success", run_attempt: 1 };
    for (const [fault, code] of [[{}, 0], [{ conclusion: "failure" }, 1], [{ status: "in_progress" }, 1], [{ run_attempt: 2 }, 1], [{ head_sha: "b".repeat(40) }, 1]] as const) {
      const answers = good();
      answers[RUNS] = { total_count: 2, workflow_runs: [answers[RUNS].workflow_runs[0], { ...other, ...fault }] };
      expect(await call(answers), JSON.stringify(fault)).toBe(code);
    }
  });

  it("reads without a sign-in, and any status but 200 refuses", async () => {
    quiet();
    const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 403 }));
    expect(await main(["build"], { env: production, stamp: () => expect.fail("stamped") })).toBe(1);
    expect(Object.keys(fetched.mock.calls[0][1]?.headers ?? {})).not.toContain("Authorization");
    await expect(checkBuild(SHA, reader({}))).rejects.toThrow();
  });
});
