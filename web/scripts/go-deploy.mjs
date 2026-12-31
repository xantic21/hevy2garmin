#!/usr/bin/env node
/**
 * The owner's `GO Deploy <sha>` comment, checked by one implementation in two places
 * (docs/OWNER_RUNBOOK.md, block D). Reads GitHub with GET only; deploys nothing.
 * Anything missing, invalid or unreadable refuses.
 *
 *  - `build` (package.json "build"): a Vercel production build runs only if the pull
 *    request merged as VERCEL_GIT_COMMIT_SHA carries that comment and the commit's CI
 *    on main is green. Read without a
 *    sign-in (public repository). It stamps the commit into lib/go-deploy-stamp.json;
 *    a production deployment without that stamp is quarantined at runtime.
 *  - `--pr N --comment ID --commit SHA` (before the deployment call): the same comment
 *    rules, plus current main, green first-attempt CI and no
 *    earlier production deployment. Read through `gh api`.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The variables Vercel itself sets; any of them means the build runs there. */
const VERCEL_MARKERS = JSON.parse(readFileSync(new URL("../lib/vercel-markers.json", import.meta.url), "utf8"));

export const REPO = "xantic21/hevy2garmin";
const OWNER = REPO.split("/")[0];

export class Refused extends Error {}

const need = (holds, reason) => {
  if (!holds) throw new Refused(reason);
};
const time = (value) => {
  const t = typeof value === "string" ? Date.parse(value) : NaN;
  need(!Number.isNaN(t), "a timestamp is missing");
  return t;
};
const fullSha = (commit) => need(typeof commit === "string" && /^[0-9a-f]{40}$/.test(commit), "the commit is not a full SHA");

function requireMergedToMain(pull, commit) {
  need(pull.base?.repo?.full_name === REPO, "the pull request is in another repository");
  need(pull.base.ref === "main", "the pull request does not target main");
  need(typeof pull.merged_at === "string", "the pull request is not merged");
  need(pull.merge_commit_sha === commit, "the commit is not this pull request's merge");
}

function requireGo(comment, pull, commit) {
  need(comment.issue_url?.endsWith(`/repos/${REPO}/issues/${pull.number}`), "the comment is on another pull request");
  need(comment.user?.login === OWNER, "the author is not the repository owner");
  need(comment.user.type === "User", "the author is not a user");
  need(comment.author_association === "OWNER", "the association is not OWNER");
  need("performed_via_github_app" in comment, "the app field is missing");
  need(comment.performed_via_github_app === null, "the comment was posted through an app");
  need(comment.created_at === comment.updated_at, "the comment was edited");
  need(time(comment.created_at) > time(pull.merged_at), "the comment was not written after the merge");
  need(comment.body === `GO Deploy ${commit}`, "the text is not exactly the GO");
}

/**
 * Green first-attempt CI of this commit: exactly one run of ci.yml for the push to
 * main, every job green, and each job the portfolio policy requires there once.
 * Returns all push runs of the commit on main.
 */
async function requireGreenCI(commit, get) {
  const runs = await get(`repos/${REPO}/actions/runs?head_sha=${commit}&branch=main&event=push&per_page=100`);
  need(runs.total_count === runs.workflow_runs.length, "not all CI runs were returned");
  const ci = runs.workflow_runs.filter((r) => r.path === ".github/workflows/ci.yml");
  need(ci.length === 1, "there is not exactly one CI run of this commit on main");
  const [run] = ci;
  need(run.event === "push" && run.head_branch === "main", "the CI run is not of a push to main");
  requireGreenRun(run, commit);
  const list = await get(`repos/${REPO}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
  need(list.total_count === list.jobs.length, "not all CI jobs were returned");
  for (const job of list.jobs) {
    need(job.run_id === run.id, "a job of another run was returned");
    need(job.status === "completed" && job.conclusion === "success", "a CI job did not succeed");
  }
  const policy = JSON.parse(readFileSync(new URL("../../tools/portfolio/policy.json", import.meta.url), "utf8"));
  const required = policy.run_profiles["ci.yml"]["push main"].full;
  need(required.length > 0, "the policy names no required job");
  for (const name of required) need(list.jobs.filter((j) => j.name === name).length === 1, `required CI job missing or doubled: ${name}`);
  return runs.workflow_runs;
}

function requireGreenRun(run, commit) {
  need(run.head_sha === commit, "a CI run of another commit was returned");
  need(run.status === "completed", "a CI run on main is not finished");
  need(run.conclusion === "success", "a CI run on main did not succeed");
  need(run.run_attempt === 1, "a CI run on main is not a first attempt");
}

/** The build gate: green CI of the commit, and some comment on the pull request merged as `commit` is the owner's GO. */
export async function checkBuild(commit, get) {
  fullSha(commit);
  const pulls = await get(`repos/${REPO}/commits/${commit}/pulls?per_page=100`);
  const merged = pulls.filter((p) => p.merge_commit_sha === commit && p.base?.ref === "main");
  need(merged.length === 1, "no pull request was merged into main as this commit");
  const pull = merged[0];
  requireMergedToMain(pull, commit);
  // Not "current main": a redeploy of an approved commit (emergency stop) must pass after main moved.
  await requireGreenCI(commit, get);
  for (let page = 1; page <= 20; page++) {
    const comments = await get(`repos/${REPO}/issues/${pull.number}/comments?per_page=100&page=${page}`);
    need(Array.isArray(comments), "the comments are unreadable");
    for (const comment of comments) {
      try {
        requireGo(comment, pull, commit);
        return { pr: pull.number, comment: comment.id };
      } catch (e) {
        if (!(e instanceof Refused)) throw e;
      }
    }
    if (comments.length < 100) break;
  }
  throw new Refused(`pull request ${pull.number} has no valid "GO Deploy ${commit}" comment of the owner`);
}

/** The check before the deployment call. */
export async function checkCall(pr, commentId, commit, get) {
  fullSha(commit);
  const pull = await get(`repos/${REPO}/pulls/${pr}`);
  need(pull.number === pr, "another pull request was returned");
  need(pull.merged === true, "the pull request is not merged");
  requireMergedToMain(pull, commit);
  const comment = await get(`repos/${REPO}/issues/comments/${commentId}`);
  need(comment.id === commentId, "another comment was returned");
  requireGo(comment, pull, commit);
  const head = await get(`repos/${REPO}/git/ref/heads/main`);
  need(head.object?.sha === commit, "the commit is not the current main");
  for (const run of await requireGreenCI(commit, get)) requireGreenRun(run, commit);
  const deployments = await get(`repos/${REPO}/deployments?sha=${commit}&environment=Production&per_page=100`);
  need(Array.isArray(deployments) && deployments.length === 0, "a production deployment of this commit already exists");
}

const anonymous = async (path) => {
  const res = await fetch(`https://api.github.com/${path}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "deploy-gate" },
    signal: AbortSignal.timeout(20_000),
  });
  need(res.status === 200, `GitHub answered ${res.status} for ${path}`);
  return res.json();
};

const signedIn = async (path) =>
  JSON.parse(execFileSync("gh", ["api", "--hostname", "github.com", "--method", "GET", path], { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "ignore"] }));

/**
 * Exit code of the command line: 0 only when allowed.
 * @param {string[]} args
 * @param {{ env?: Record<string, string | undefined>, get?: (path: string) => Promise<any>, stamp?: (commit: string) => void }} [deps]
 */
export async function main(args, { env = process.env, get, stamp } = {}) {
  try {
    if (args[0] === "build") {
      // Previews and builds outside Vercel are decided by the deployment quarantine.
      const vercelEnv = (env.VERCEL_ENV ?? "").trim();
      // Audit H-12: a build that looks like Vercel must say which of the two it is.
      const onVercel = VERCEL_MARKERS.some((k) => (env[k] ?? "").trim() !== "");
      need(!onVercel || vercelEnv === "production" || vercelEnv === "preview", "a Vercel build whose VERCEL_ENV is neither production nor preview");
      if (vercelEnv !== "production") return 0;
      const commit = env.VERCEL_GIT_COMMIT_SHA ?? "";
      const go = await checkBuild(commit, get ?? anonymous);
      (stamp ?? writeStamp)(commit);
      console.log(`[go-deploy] owner's GO found: comment ${go.comment} on pull request ${go.pr}`);
      return 0;
    }
    const opt = (name) => {
      const i = args.indexOf(name);
      need(i >= 0 && args[i + 1] !== undefined, `missing ${name}`);
      return args[i + 1];
    };
    await checkCall(Number(opt("--pr")), Number(opt("--comment")), opt("--commit"), get ?? signedIn);
    return 0;
  } catch (e) {
    console.error(`refused: ${e instanceof Refused ? e.message : `unreadable answer (${e?.constructor?.name})`}`);
    return 1;
  }
}

function writeStamp(commit) {
  writeFileSync(new URL("../lib/go-deploy-stamp.json", import.meta.url), `${JSON.stringify({ commit })}\n`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
