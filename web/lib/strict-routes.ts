/**
 * Route handlers for strict mode. Each sync route calls one of these first
 * thing when `strictModeActive()`, so the legacy engine, GitHub-dispatched
 * runs and the staged webhook retry are unreachable in a strict deployment.
 *
 * Responses keep the fields the existing dashboard components read (status,
 * dryRun, workout, garminActivityId, error, mode, totals) and add `strict`
 * with the full strict result, so nothing in the UI reads a missing field.
 */
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { recordSyncRun, STRICT_FIRST_SYNC_REQUIRED, type StrictSyncResult, type StrictTrigger } from "hevy2garmin";
import { authEnabled, productionRuntime, SESSION_COOKIE, verifySession } from "./auth";
import { bearerMatches } from "./bearer";
import { getDb } from "./db";
import { getSessionEpoch } from "./session-epoch";
import { hevyWorkoutsOnce, runStrictSync, STRICT_BATCH_AUTOMATIC_REQUIRED, STRICT_START_DATE_REQUIRED, type StrictRouteOptions } from "./strict-sync";
import { postgresSyncStore } from "./sync-store";

type Sql = ReturnType<typeof getDb>;

/** Session cookie (with the sign-out-everywhere epoch) or the CRON_SECRET bearer. */

/** Time after which a live batch request starts no further workout (one sync stays within 60 s). */
export const STRICT_BATCH_BUDGET_MS = 20_000;

export async function strictAuthorized(request: Request, opts: { allowCron: boolean }): Promise<boolean> {
  const cron = process.env.CRON_SECRET ?? "";
  if (opts.allowCron && cron && bearerMatches(request.headers.get("authorization"), cron)) return true;
  if (!authEnabled()) return !productionRuntime();
  const store = await cookies();
  const cookie = store.get(SESSION_COOKIE)?.value ?? null;
  // The sign-out-everywhere epoch; unreadable (no database) means epoch 0, as the proxy assumes.
  let epoch = 0;
  try {
    epoch = await getSessionEpoch(getDb());
  } catch {
    epoch = 0;
  }
  return verifySession(cookie, epoch);
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const text = await request.text();
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    return null;
  }
}

function flag(request: Request, body: Record<string, unknown>, name: string): boolean {
  const q = new URL(request.url).searchParams.get(name);
  if (q === "1" || q === "true") return true;
  const b = body[name];
  return b === 1 || b === true || b === "1" || b === "true";
}

const STATUS_VIEW: Record<StrictSyncResult["status"], string> = {
  dry_run: "dry_run",
  synced: "synced",
  already_synced: "skipped",
  none: "none",
  pending: "merge_pending",
  needs_review: "needs_review",
  blocked: "deferred",
  failed: "failed",
  uncertain: "processing",
};

/** The legacy-shaped view of a strict result, with the full result attached. */
export function strictView(r: StrictSyncResult, remaining = 0) {
  return {
    status: STATUS_VIEW[r.status],
    dryRun: r.dryRun,
    wouldUpload: false,
    dedupDecision: `strict_${r.status}`,
    workout: r.hevyId ? { hevy_id: r.hevyId, title: r.title, start_time: null } : null,
    fitStats: null,
    existingGarminActivityId: r.activityId,
    garminActivityId: r.activityId,
    // What a confirm sends back: a live manual sync writes only this previewed plan.
    planSha256: r.plan?.planSha256 ?? null,
    remaining,
    syncMethod: r.activityId ? "merge" : null,
    error: ["failed", "blocked", "uncertain", "needs_review"].includes(r.status) ? r.reason : null,
    mergeFallbackReason: r.status === "pending" ? r.reason : null,
    strict: r,
  };
}

/** Per-workout outcomes the next candidate may still be fine after. */
const SKIP_TO_NEXT = new Set<StrictSyncResult["status"]>(["pending", "needs_review"]);
export const MAX_CANDIDATES_PER_REQUEST = 10;

/**
 * The next workout that can actually be acted on. A workout whose watch
 * activity has not arrived, or that needs review, is passed over (and listed)
 * instead of being returned again and again to a client that loops.
 */
export async function runStrictNext(
  sql: Sql,
  o: Omit<StrictRouteOptions, "targetHevyId" | "excludeHevyIds">,
): Promise<{ result: StrictSyncResult; passedOver: StrictSyncResult[] }> {
  const tried: string[] = [];
  const passedOver: StrictSyncResult[] = [];
  // One Hevy read for every candidate of this request, and no new candidate
  // once the budget is spent (the function stops at 60 s; the next run goes on).
  const fetchWorkouts = hevyWorkoutsOnce(o);
  const budgetMs = strictBudgetMs();
  const started = Date.now();
  const garminDown = garminDownDetector();
  // A run that acted on nothing reports a workout Garmin could not be read for,
  // if it passed one over: "nothing to do" would hide the outage.
  const idle = (result: StrictSyncResult) => {
    const unread = passedOver.find((p) => p.garminUnavailable);
    return unread ? { result: unread, passedOver: passedOver.filter((p) => p !== unread) } : { result, passedOver };
  };
  for (let i = 0; i < MAX_CANDIDATES_PER_REQUEST; i++) {
    if (i > 0 && Date.now() - started > budgetMs) {
      return idle({ ...passedOver.at(-1)!, status: "none", reason: "time budget of this request spent; the next run continues", incomplete: true });
    }
    const r = await runStrictSync(sql, { ...o, fetchWorkouts, excludeHevyIds: tried });
    if (r.status === "none") return idle(r);
    // With Garmin unreadable the next candidate would only ask it again.
    if (garminDown(r) || !SKIP_TO_NEXT.has(r.status) || !r.hevyId) return { result: r, passedOver };
    tried.push(r.hevyId);
    passedOver.push(r);
  }
  return idle({ ...passedOver.at(-1)!, status: "none", reason: `no actionable workout among the next ${MAX_CANDIDATES_PER_REQUEST}`, incomplete: true });
}

/** Whether a run should stop asking Garmin: a rate limit, or a second failed listing. */
function garminDownDetector(): (r: StrictSyncResult) => boolean {
  let listingFailures = 0;
  return (r) => r.garminUnavailable === "rate_limited" || (r.garminUnavailable === "listing" && ++listingFailures >= 2);
}

/** A request's time budget for starting another workout (H2G_BATCH_BUDGET_MS overrides it for tests). */
function strictBudgetMs(): number {
  return Math.max(1_000, Number(process.env.H2G_BATCH_BUDGET_MS) || STRICT_BATCH_BUDGET_MS);
}

function db(): Sql | NextResponse {
  try {
    return getDb();
  } catch (err) {
    return NextResponse.json({ error: `DB unavailable: ${(err as Error).message}` }, { status: 503 });
  }
}

/** POST /api/sync-one and /api/sync/[hevyId] in strict mode. Dry run unless live AND authorized. */
export async function strictSyncRoute(request: Request, target?: string): Promise<NextResponse> {
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  const live = flag(request, body, "live");
  if (live && !(await strictAuthorized(request, { allowCron: false }))) {
    return NextResponse.json({ error: "Unauthorized: a live sync requires a session." }, { status: 401 });
  }
  const sql = db();
  if (sql instanceof NextResponse) return sql;
  // A named workout is always a manual sync (bound to its preview's plan), whatever
  // `batch` says; only the untargeted "Sync all" path runs as a batch.
  const trigger: StrictTrigger = !target && flag(request, body, "batch") ? "batch" : "manual";
  // A live single-workout sync confirms its preview: the plan hash comes back with it.
  const planSha256 = typeof body.planSha256 === "string" ? body.planSha256 : undefined;
  try {
    if (target) {
      const r = await runStrictSync(sql, {
        dryRun: !live,
        trigger,
        targetHevyId: target,
        resync: flag(request, body, "resync"),
        ...(live && planSha256 !== undefined ? { expectPlanSha256: planSha256 } : {}),
      });
      return NextResponse.json(strictView(r));
    }
    const { result, passedOver } = await runStrictNext(sql, { dryRun: !live, trigger });
    return NextResponse.json({ ...strictView(result), passedOver: passedOver.map((p) => strictView(p)) });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

/** POST /api/sync (the batch) in strict mode: never dispatches to GitHub Actions. */
export async function strictBatchRoute(request: Request): Promise<NextResponse> {
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  const live = flag(request, body, "live");
  if (live && !(await strictAuthorized(request, { allowCron: false }))) {
    return NextResponse.json({ error: "Unauthorized: a live batch sync requires a session." }, { status: 401 });
  }
  const sql = db();
  if (sql instanceof NextResponse) return sql;
  try {
    if (!live) {
      const { result, passedOver } = await runStrictNext(sql, { dryRun: true, trigger: "batch" });
      return NextResponse.json({
        dryRun: true,
        mode: "preview",
        candidates: result.status === "none" ? 0 : 1 + passedOver.length,
        passed: passedOver.length,
        preview: strictView(result),
        strict: true,
      });
    }
    const runs: StrictSyncResult[] = [];
    // Workouts an earlier request of the same "Sync all" already tried (the client sends them back).
    const earlier = Array.isArray(body.exclude) ? body.exclude.filter((x): x is string => typeof x === "string").slice(0, 1000) : [];
    const tried: string[] = [...earlier];
    // One request stays well inside the function limit (maxDuration 60 s): a new
    // workout starts only while the budget lasts, and the client calls again
    // for the rest. A run cut off mid-write by the platform would leave the
    // deployment blocked until someone reconciles it.
    const budgetMs = strictBudgetMs();
    const started = Date.now();
    const fetchWorkouts = hevyWorkoutsOnce({ dryRun: false });
    let more = false;
    let stopped = false;
    let needPerson: number | undefined;
    const garminDown = garminDownDetector();
    for (let i = 0; i < 50; i++) {
      if (Date.now() - started > budgetMs) {
        more = true;
        break;
      }
      const r = await runStrictSync(sql, { dryRun: false, trigger: "batch", fetchWorkouts, excludeHevyIds: [...tried] });
      if (r.status === "none") {
        needPerson = r.needPerson;
        break;
      }
      runs.push(r);
      if (r.hevyId) tried.push(r.hevyId);
      // A global stop (freeze, unreconciled write, uncertain outcome, Garmin unreadable) ends the batch.
      if (garminDown(r) || r.status === "blocked" || r.status === "uncertain" || (r.status === "needs_review" && r.writes > 0)) {
        stopped = true;
        break;
      }
    }
    const count = (s: StrictSyncResult["status"]) => runs.filter((r) => r.status === s).length;
    return NextResponse.json({
      dryRun: false,
      mode: "inline",
      strict: true,
      runs: runs.map((r) => strictView(r)),
      // More candidates may remain: the client calls again with `exclude: tried`.
      more: more && !stopped,
      tried,
      needPerson,
      totalSynced: count("synced"),
      totalSkipped: count("already_synced") + count("pending"),
      totalDeferred: count("blocked") + count("needs_review"),
      totalError: count("failed") + count("uncertain"),
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

/**
 * IIOA-HEVY2GARMIN-01: what one automatic run (cron, webhook) did, as a fixed
 * category. It is all that is recorded about the run, with three counts: never a
 * workout id, title, activity or Garmin value. Every engine status maps to one
 * category (the Record type makes a new status a compile error); anything else
 * reads "unknown" and counts as failed, so a surprise is never shown as fine.
 */
export type AutomaticOutcome = "locked" | "merged" | "nothing to do" | "waiting" | "garmin unavailable" | "needs review" | "refused" | "failed" | "unknown";

const AUTOMATIC_OUTCOME: Record<StrictSyncResult["status"], AutomaticOutcome> = {
  synced: "merged",
  already_synced: "nothing to do",
  none: "nothing to do",
  pending: "waiting",
  needs_review: "needs review",
  blocked: "refused",
  failed: "failed",
  uncertain: "failed",
  dry_run: "unknown", // an automatic run is always live; a dry run here is a defect
};

export function automaticOutcome(status: string): AutomaticOutcome {
  return Object.hasOwn(AUTOMATIC_OUTCOME, status) ? AUTOMATIC_OUTCOME[status as StrictSyncResult["status"]] : "unknown";
}

/** An unreadable Garmin is not the same as a watch activity still to arrive. */
export function runOutcome(result: Pick<StrictSyncResult, "status" | "garminUnavailable">): AutomaticOutcome {
  return result.garminUnavailable ? "garmin unavailable" : automaticOutcome(result.status);
}

/** The sync_log counts of one automatic run; workouts passed over are skipped. */
export function automaticTally(outcome: AutomaticOutcome, passedOver: number): { synced: number; skipped: number; failed: number } {
  return {
    synced: outcome === "merged" ? 1 : 0,
    skipped: passedOver + (outcome === "waiting" || outcome === "garmin unavailable" || outcome === "needs review" ? 1 : 0),
    failed: outcome === "failed" || outcome === "unknown" ? 1 : 0,
  };
}

/**
 * One sync_log row ("cron · merged" and its counts), which the dashboard's Sync
 * log shows, and one log line with the same fields. Before this, a strict
 * automatic run that merged nothing left no trace once the platform's runtime
 * logs had expired (first scheduled run, 30.11.2026). Only an authorised run is
 * recorded: a missing secret or a wrong bearer never opens the database. The
 * record is an audit trail, not the job, so it can never change the answer.
 */
async function recordAutomaticRun(sql: Sql, trigger: "cron" | "webhook", outcome: AutomaticOutcome, passedOver: number): Promise<void> {
  try {
    const tally = automaticTally(outcome, passedOver);
    console.info(`[strict] automatic run: trigger=${trigger} outcome="${outcome}" synced=${tally.synced} skipped=${tally.skipped} failed=${tally.failed}`);
    if (!(await recordSyncRun(postgresSyncStore(sql), tally, `${trigger} · ${outcome}`))) {
      console.error(`[strict] automatic run: sync_log row not written (trigger=${trigger})`);
    }
  } catch {
    console.error(`[strict] automatic run: sync_log row not written (trigger=${trigger})`);
  }
}

/**
 * GET /api/cron/sync and POST /api/cron/webhook in strict mode. Bearer
 * CRON_SECRET only (constant-time). Locked (423) until the owner gate is set,
 * and then never more than the strict engine allows.
 */
export async function strictAutomaticRoute(request: Request, trigger: "cron" | "webhook"): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) return NextResponse.json({ ok: false, error: "CRON_SECRET is unset." }, { status: 503 });
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  const sql = db();
  if (sql instanceof NextResponse) return sql;
  try {
    const { result, passedOver } = await runStrictNext(sql, { dryRun: false, trigger });
    // Locked until the go-live order allows it: the owner's flag, a first verified
    // manual sync and a sync start date.
    if (result.status === "blocked" && (/owner activates/.test(result.reason ?? "") || result.reason === STRICT_FIRST_SYNC_REQUIRED || result.reason === STRICT_START_DATE_REQUIRED || result.reason === STRICT_BATCH_AUTOMATIC_REQUIRED)) {
      await recordAutomaticRun(sql, trigger, "locked", passedOver.length);
      return NextResponse.json({ ok: false, mode: "strict_locked", strict: true, reason: result.reason }, { status: 423 });
    }
    await recordAutomaticRun(sql, trigger, runOutcome(result), passedOver.length);
    return NextResponse.json({
      ok: !["failed", "uncertain"].includes(result.status),
      mode: "strict",
      status: strictView(result).status,
      strict: result,
      passedOver: passedOver.length,
    });
  } catch (err) {
    await recordAutomaticRun(sql, trigger, "failed", 0);
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
