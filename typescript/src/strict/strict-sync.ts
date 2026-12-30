/**
 * Strict in-place merge: the ONLY sync path a strict deployment runs.
 *
 * It writes a Hevy workout's sets into the one original Garmin strength
 * activity the user's watch recorded, and nothing else:
 *   - no FIT upload and no delete can be expressed here (the Garmin port has
 *     neither), and the process firewall refuses them at the network anyway;
 *   - no strategy fallback: anything uncertain ends as `pending`,
 *     `needs_review`, `blocked`, `failed` or `uncertain`, never as an upload;
 *   - dry run is the default and performs zero writes, to Garmin AND to the
 *     database.
 *
 * Live write sequence, each step durable before the next:
 *   claim exclusive binding (both ids, atomic, leased)
 *   → snapshot activity (sets, name, description, native metrics)
 *   → persist `original` (first ever) + `pre_write` backups, read both back,
 *     verify their SHA-256
 *   → journal `intent` → `put_sent` (compare-and-set, before the request)
 *   → ONE PUT inside a capability scope for this activity id
 *   → read back sets and activity; verify every ACTIVE set field and every
 *     preserved native metric
 *   → `verified`, or `not_applied` (Garmin still holds the backup), or
 *     `needs_review` + global freeze. Never a blind retry.
 */
import { randomUUID } from "node:crypto";
import type { GarminClient } from "garmin-auth";
import { getActivitiesByDate, getActivityDetail, getActivityExerciseSets, pushExerciseSets, updateActivityMetadata } from "../garmin";
import type { CandidateActivity } from "../merge-match";
import { createRateLimiter, isRateLimited, type RateLimitOptions } from "../rate-limit";
import type { SetTiming } from "../exercise-sets";
import type { CustomMappings } from "../mapper";
import { selectStrictMergeMatch } from "../strict-merge-policy";
import type { SyncStore } from "../sync/store";
import type { DedupWorkout } from "../sync/types";
import { mergeDescription, strictDescriptionBlock, type DescriptionWeightUnit } from "./description";
import { isStrictModeViolation, strictHardStopActive, withGarminWriteCapability, type GarminWriteKind } from "./firewall";
import { blockingIssues, buildStrictIntent, type StrictIntentIssue } from "./intent";
import { BLOCKING_PHASES, isJournalConflict, type JournalPhase, type JournalStep, type LockPurpose, type StrictBinding, type StrictLedger } from "./ledger";
import { encodeStrictPayload, type StrictSetsPayload } from "./payload";
import {
  activityNameOf,
  compareSetSequences,
  comparePreservedMetrics,
  descriptionOf,
  extractPreservedMetrics,
  missingRequiredMetrics,
  sha256Canonical,
  type MetricMismatch,
  type SetMismatch,
} from "./verify";

/**
 * The Garmin date range to list. Garmin filters by each activity's LOCAL date,
 * so a UTC range can miss an evening session west of UTC (or a morning one far
 * east). One day either side of the UTC dates covers every timezone (UTC−12 to
 * UTC+14); the matcher then decides by real instants.
 */
export function strictSearchRange(workout: { start_time?: unknown; end_time?: unknown }): { start: string; end: string } | null {
  const s = Date.parse(String(workout.start_time ?? ""));
  const e = Date.parse(String(workout.end_time ?? ""));
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return null;
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { start: day(s - 86_400_000), end: day(e + 86_400_000) };
}

/** The Garmin surface strict mode can reach. There is no upload and no delete. */
export interface StrictGarminPort {
  activitiesByDate(startDate: string, endDate: string): Promise<CandidateActivity[]>;
  activityDetail(activityId: number): Promise<Record<string, unknown> | null>;
  exerciseSets(activityId: number): Promise<Record<string, unknown>>;
  putExerciseSets(activityId: number, payload: StrictSetsPayload): Promise<void>;
  updateActivityMetadata(activityId: number, fields: { activityName?: string; description?: string }): Promise<void>;
}

/** The listing size the default port asks for; a full page is treated as possibly truncated. */
export const STRICT_LISTING_LIMIT = 50;

export function strictGarminPort(client: GarminClient, options: RateLimitOptions = {}): StrictGarminPort {
  const limit = createRateLimiter(options);
  // Writes are paced but never resent: a 429 or a timeout on a PUT is an
  // uncertain outcome that only read-back may decide, never a blind retry.
  const limitWrite = createRateLimiter({ ...options, maxAttempts: 1 });
  return Object.freeze({
    activitiesByDate: async (s: string, e: string) =>
      (await limit(() => getActivitiesByDate(client, s, e, STRICT_LISTING_LIMIT))) as unknown as CandidateActivity[],
    activityDetail: (id: number) => limit(() => getActivityDetail(client, id)),
    exerciseSets: (id: number) => limit(() => getActivityExerciseSets(client, id)),
    putExerciseSets: (id: number, payload: StrictSetsPayload) => limitWrite(() => pushExerciseSets(client, id, payload)),
    updateActivityMetadata: (id: number, fields: { activityName?: string; description?: string }) =>
      limitWrite(() => updateActivityMetadata(client, id, fields)),
  });
}

export type StrictTrigger = "manual" | "batch" | "cron" | "webhook";

export interface StrictSyncDeps {
  ledger: StrictLedger;
  /** The dashboard's ledger: read to keep legacy rows out, written once a merge is verified. */
  legacy: Pick<SyncStore, "loadSyncedIds" | "loadPendingIds" | "markSynced">;
  garmin: () => Promise<StrictGarminPort>;
  fetchWorkouts: () => Promise<DedupWorkout[]>;
  owner?: string;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

export interface StrictSyncOptions {
  /** DEFAULT true: zero writes to Garmin and to the database. */
  dryRun?: boolean;
  trigger?: StrictTrigger;
  /** The owner gate for cron/webhook. DEFAULT false: automatic paths do nothing. */
  automaticEnabled?: boolean;
  targetHevyId?: string;
  /** Hevy ids to skip when picking the next candidate (a batch passes the ones it tried). */
  excludeHevyIds?: Iterable<string>;
  /** Re-write an already verified binding (same workout, same activity). Explicit only. */
  resync?: boolean;
  customMappings?: CustomMappings;
  timing?: Partial<SetTiming>;
  includeWarmups?: boolean;
  /** Name and description updates, each separately journaled and verified. DEFAULT both on. */
  metadata?: { rename?: boolean; description?: boolean; weightUnit?: DescriptionWeightUnit };
  verifyDelayMs?: number;
  leaseMs?: number;
  /**
   * The plan the owner previewed (`StrictPlan.planSha256`). A live run whose
   * plan differs (other mappings, settings, Hevy edits, watch data) is refused
   * before anything is written.
   */
  expectPlanSha256?: string;
}

export type StrictStatus =
  | "dry_run"
  | "synced"
  | "already_synced"
  | "none"
  | "pending"
  | "needs_review"
  | "blocked"
  | "failed"
  | "uncertain";

/**
 * Why a run is refused or waits, as a fixed code: each one has its own next
 * step for a person. `reason` is the exact text for the technical details.
 */
export type StrictReasonCode =
  | "stopped" // the stop switch is on: lift it first
  | "server_stop" // H2G_STRICT_STOP is set on the server
  | "open_write" // an earlier write is not verified yet: check it first
  | "not_released" // a go-live step is missing (batch, automatic)
  | "not_ready" // the ledger's tables are incomplete
  | "preview_needed" // a live manual sync without the plan of a preview
  | "plan_changed" // the plan is not the previewed one: preview again
  | "busy" // another sync, check or restore holds the workout or the activity
  | "changed_meanwhile" // the activity or its binding changed during the run
  | "legacy_pending" // an upload from before strict mode is still pending
  | "partly_written" // the sets are on Garmin, the name and description are not
  | "not_recorded" // written and verified, but not recorded here yet
  | "not_finished" // the Hevy workout is still running
  | "no_activity" // no watch recording yet
  | "activity_gone" // there was one, and Garmin no longer lists it
  | "garmin_unreadable"; // Garmin did not answer; nothing was decided

export interface StrictPlan {
  activityId: number;
  activityName: string | null;
  timingSource: "native" | "synthesized";
  activeSets: number;
  setsAlreadyApplied: boolean;
  rename: string | null;
  descriptionChange: boolean;
  intendedSha256: string;
  /** Everything this run would write (sets payload, new name, new description), hashed. */
  planSha256: string;
}

export interface StrictSyncResult {
  status: StrictStatus;
  reason: string | null;
  /** Always set with `blocked` and `pending`; with `failed` when verified sets are already on Garmin. */
  code?: StrictReasonCode;
  trigger: StrictTrigger;
  dryRun: boolean;
  hevyId: string | null;
  title: string | null;
  activityId: number | null;
  journalIds: string[];
  /** Garmin write requests actually sent by this call. */
  writes: number;
  plan: StrictPlan | null;
  issues: StrictIntentIssue[];
  /** Garmin could not be read. `rate_limited`: a run that tries several must
   *  stop. `listing`: the date range could not be listed, which may concern only
   *  this workout; a second one in the same run means Garmin is down. */
  garminUnavailable?: "rate_limited" | "listing";
  /** A run that tries several workouts ended before it looked at every one. */
  incomplete?: boolean;
  /** With `none`: workouts left out because an earlier write needs a person (failed, uncertain, undone). */
  needPerson?: number;
  mismatches?: { sets: SetMismatch[]; metrics: MetricMismatch[]; metadata: string[] };
}

export const STRICT_VERIFY_DELAY_MS = 4000;
export const DEFAULT_LEASE_MS = 10 * 60 * 1000;
const AUTOMATIC: ReadonlySet<StrictTrigger> = new Set(["cron", "webhook"]);

/** A refusal or a wait without its code does not compile. */
type Coded =
  | { status: Exclude<StrictStatus, "blocked" | "pending" | "failed"> }
  | { status: "blocked" | "pending"; code: StrictReasonCode }
  | { status: "failed"; code?: "partly_written" | "not_recorded" };

function result(base: Partial<StrictSyncResult> & Pick<StrictSyncResult, "trigger" | "dryRun"> & Coded): StrictSyncResult {
  return {
    reason: null,
    hevyId: null,
    title: null,
    activityId: null,
    journalIds: [],
    writes: 0,
    plan: null,
    issues: [],
    ...base,
  };
}

/** Live triggers that wait for a first verified manual sync (go-live order). */
const FIRST_SYNC_GATED: ReadonlySet<StrictTrigger> = new Set(["batch", "cron", "webhook"]);
export const STRICT_FIRST_SYNC_REQUIRED = "automatic and batch syncs start only after a first verified manual sync";

/** Whether at least one merge is bound and verified by read-back. Read-only. */
export async function strictFirstSyncVerified(ledger: StrictLedger): Promise<boolean> {
  return (await ledger.listBindings()).some((b) => b.state === "verified");
}

/** Whether strict writes are currently allowed. Read-only. */
export async function strictWriteBlock(ledger: StrictLedger): Promise<{ blocked: false; reason: null } | { blocked: true; reason: string; code: StrictReasonCode }> {
  const control = await ledger.getControl();
  if (control.frozen) return { blocked: true, code: "stopped", reason: `strict writes are frozen: ${control.reason ?? "no reason recorded"}` };
  const open = await ledger.listOpenJournal();
  const blocking = open.find((e) => BLOCKING_PHASES.has(e.phase));
  if (blocking) {
    return {
      blocked: true,
      code: "open_write",
      reason: `journal ${blocking.id} (${blocking.phase}) on activity ${blocking.garminActivityId} must be reconciled first`,
    };
  }
  return { blocked: false, reason: null };
}

/** Close `intent` entries whose owner can no longer be sending: nothing was sent for them. */
async function abortStaleIntents(ledger: StrictLedger, now: Date, leaseMs: number): Promise<void> {
  for (const e of await ledger.listOpenJournal()) {
    if (e.phase === "intent" && now.getTime() - Date.parse(e.createdAt) > leaseMs) {
      await ledger.advanceJournal(e.id, ["intent"], "aborted", { abortedReason: "stale intent; no request was sent" });
    }
  }
}

const isFinished = (w: DedupWorkout, now: Date) => {
  const end = Date.parse(String(w.end_time ?? ""));
  return Number.isFinite(end) && end <= now.getTime();
};

/**
 * A claim that was released (or has expired) before anything was journaled: no
 * request was ever sent for it, so trying it again is not a blind retry.
 */
async function neverSent(ledger: StrictLedger, b: StrictBinding, now: Date): Promise<boolean> {
  if (b.state !== "claimed") return false;
  if (b.leaseOwner && b.leaseUntil && Date.parse(b.leaseUntil) > now.getTime()) return false;
  return (await ledger.listJournalForActivity(b.garminActivityId)).every((e) => e.hevyId !== b.hevyId);
}

const unavailable = (e: unknown): { garminUnavailable?: "rate_limited" } => (isRateLimited(e) ? { garminUnavailable: "rate_limited" } : {});

/** Read-only: the workouts strict mode would consider, newest first. */
export async function listStrictCandidates(
  deps: Pick<StrictSyncDeps, "ledger" | "legacy" | "fetchWorkouts" | "now">,
): Promise<Array<{ hevyId: string; title: string | null; startTime: string | null }>> {
  const now = (deps.now ?? (() => new Date()))();
  const [workouts, synced, pending, bindings] = await Promise.all([
    deps.fetchWorkouts(),
    deps.legacy.loadSyncedIds(),
    deps.legacy.loadPendingIds(),
    deps.ledger.listBindings(),
  ]);
  const bound = new Set(bindings.map((b) => b.hevyId));
  return workouts
    .filter((w) => !bound.has(String(w.id)) && !synced.has(String(w.id)) && !pending.has(String(w.id)) && isFinished(w, now))
    .map((w) => ({ hevyId: String(w.id), title: (w.title as string | null) ?? null, startTime: (w.start_time as string | null) ?? null }));
}

export async function strictInPlaceSync(deps: StrictSyncDeps, options: StrictSyncOptions = {}): Promise<StrictSyncResult> {
  const dryRun = options.dryRun ?? true;
  const trigger: StrictTrigger = options.trigger ?? "manual";
  const clock = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const owner = deps.owner ?? `strict-${randomUUID()}`;
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  const verifyDelayMs = options.verifyDelayMs ?? STRICT_VERIFY_DELAY_MS;
  const rename = options.metadata?.rename ?? true;
  const describe = options.metadata?.description ?? true;
  const { ledger, legacy } = deps;
  const base = { trigger, dryRun };

  // 0. Gates that need no IO at all.
  if (AUTOMATIC.has(trigger) && !options.automaticEnabled) {
    return result({ ...base, status: "blocked", code: "not_released", reason: "automatic strict sync is off until the owner activates it" });
  }
  if (options.resync && !options.targetHevyId) {
    return result({ ...base, status: "blocked", code: "preview_needed", reason: "a resync needs an explicit workout id" });
  }

  // 1. The stop switch and any unreconciled write. Read-only, so a dry run
  //    reports it too; a live run stops here.
  const block = await strictWriteBlock(ledger);
  if (block.blocked && !dryRun) return result({ ...base, status: "blocked", code: block.code, reason: block.reason });

  // 1b. Go-live order: a live "Sync all" or automatic run starts only after a
  //     first manual sync was merged and verified by read-back. Ledger only, so
  //     it is decided before Hevy or Garmin is touched.
  if (!dryRun && FIRST_SYNC_GATED.has(trigger) && !(await strictFirstSyncVerified(ledger))) {
    return result({ ...base, status: "blocked", code: "not_released", reason: STRICT_FIRST_SYNC_REQUIRED });
  }

  // 2. Pick the workout.
  const now = clock();
  const [workouts, syncedIds, pendingIds, bindings] = await Promise.all([
    deps.fetchWorkouts(),
    legacy.loadSyncedIds(),
    legacy.loadPendingIds(),
    ledger.listBindings(),
  ]);
  const excluded = new Set([...(options.excludeHevyIds ?? [])].map(String));
  const bindingOf = (id: string) => bindings.find((b) => b.hevyId === id) ?? null;
  let workout: DedupWorkout | undefined;
  if (options.targetHevyId) {
    const id = options.targetHevyId;
    workout = workouts.find((w) => String(w.id) === id);
    if (!workout) return result({ ...base, status: "none", hevyId: id, reason: "Hevy does not list this workout" });
    if (pendingIds.has(id)) {
      return result({
        ...base,
        status: "blocked",
        code: "legacy_pending",
        hevyId: id,
        reason: "a legacy pending upload exists for this workout; it is quarantined and never replayed",
      });
    }
    const binding = bindingOf(id);
    if (binding?.state === "needs_review") {
      return result({ ...base, status: "needs_review", hevyId: id, activityId: binding.garminActivityId, reason: binding.lastError ?? "binding needs review" });
    }
    if (binding?.state === "verified" && !options.resync) {
      return result({ ...base, status: "already_synced", hevyId: id, activityId: binding.garminActivityId });
    }
    if (!binding && syncedIds.has(id)) {
      return result({
        ...base,
        status: "needs_review",
        hevyId: id,
        reason: "this workout was synced before strict mode (legacy ledger); strict mode does not rewrite it automatically",
      });
    }
  } else {
    const open = (w: DedupWorkout) => {
      const id = String(w.id);
      return !excluded.has(id) && !syncedIds.has(id) && !pendingIds.has(id) && isFinished(w, now);
    };
    // New workouts first; one whose earlier attempt never sent anything comes
    // after them, so a workout that keeps failing cannot hold the others back.
    workout = workouts.find((w) => open(w) && !bindingOf(String(w.id)));
    // Retries take turns: the one tried longest ago is next.
    const claimed = workouts
      .flatMap((w) => {
        const b = bindingOf(String(w.id));
        return b && open(w) ? [{ w, b }] : [];
      })
      .sort((x, y) => Date.parse(x.b.updatedAt) - Date.parse(y.b.updatedAt));
    for (const { w, b } of workout ? [] : claimed) {
      if (await neverSent(ledger, b, now)) {
        workout = w;
        break;
      }
    }
    if (!workout) {
      // Said, not hidden: a write that failed or was undone is never sent again by itself.
      const needPerson = bindings.filter((b) => b.state !== "verified" && !excluded.has(b.hevyId)).length;
      return result({ ...base, status: "none", reason: "no unsynced finished workout", ...(needPerson ? { needPerson } : {}) });
    }
  }
  const hevyId = String(workout.id);
  const idBase = { ...base, hevyId, title: (workout.title as string | null) ?? null };

  // 3. Validate the intent: mapping, units, set types, timing. No Garmin IO yet.
  const intent = buildStrictIntent(workout as Record<string, unknown>, {
    customMappings: options.customMappings,
    includeWarmups: options.includeWarmups,
  });
  const blocking = blockingIssues(intent);
  if (blocking.length) {
    return result({ ...idBase, status: "needs_review", reason: blocking.map((i) => i.message).join("; "), issues: intent.issues });
  }
  if (!isFinished(workout, now)) {
    return result({ ...idBase, status: "pending", code: "not_finished", reason: "the Hevy workout has not finished yet", issues: intent.issues });
  }

  // 4. Find the one original activity. Any read failure defers.
  const garmin = await deps.garmin();
  const range = strictSearchRange(workout);
  if (!range) return result({ ...idBase, status: "needs_review", reason: "workout has no usable interval", issues: intent.issues });
  let listing: CandidateActivity[];
  try {
    listing = await garmin.activitiesByDate(range.start, range.end);
  } catch (e) {
    return result({ ...idBase, status: "pending", code: "garmin_unreadable", reason: `Garmin listing unavailable: ${(e as Error).message}`, issues: intent.issues, ...(isRateLimited(e) ? unavailable(e) : { garminUnavailable: "listing" as const }) });
  }
  if (!Array.isArray(listing)) {
    return result({ ...idBase, status: "needs_review", reason: "Garmin returned an unreadable activity listing", issues: intent.issues });
  }
  if (listing.length >= STRICT_LISTING_LIMIT) {
    return result({ ...idBase, status: "needs_review", reason: "Garmin listing may be truncated; refusing to decide", issues: intent.issues });
  }
  const decision = selectStrictMergeMatch(workout, listing, now);
  const ownBinding = bindingOf(hevyId);
  if (decision.status !== "matched") {
    // It had its activity before, so it is not waiting for the watch (audit N41).
    if (decision.status === "pending" && ownBinding && !listing.some((a) => a.activityId === ownBinding.garminActivityId)) {
      return result({ ...idBase, status: "pending", code: "activity_gone", reason: `Garmin no longer lists activity ${ownBinding.garminActivityId}, which this workout is bound to`, issues: intent.issues });
    }
    return result({ ...idBase, ...(decision.status === "pending" ? { status: "pending", code: "no_activity" } : { status: "needs_review" }), reason: decision.reason, issues: intent.issues });
  }
  const activity = decision.match.activity;
  const activityId = activity.activityId;
  const actBase = { ...idBase, activityId, issues: intent.issues };

  // The reverse question: does another Hevy workout claim the same session?
  const startMs = Date.parse(String(workout.start_time));
  for (const other of workouts) {
    if (String(other.id) === hevyId) continue;
    const otherStart = Date.parse(String(other.start_time ?? ""));
    if (!Number.isFinite(otherStart) || Math.abs(otherStart - startMs) > 36 * 3600 * 1000) continue;
    if (selectStrictMergeMatch(other, [activity], now).status === "matched") {
      return result({ ...actBase, status: "needs_review", reason: `Hevy workout ${String(other.id)} matches the same Garmin activity` });
    }
  }
  const actBinding = bindings.find((b) => b.garminActivityId === activityId);
  if (actBinding && actBinding.hevyId !== hevyId) {
    return result({ ...actBase, status: "needs_review", reason: `activity is already bound to Hevy workout ${actBinding.hevyId}` });
  }
  if (ownBinding && ownBinding.garminActivityId !== activityId) {
    return result({ ...actBase, status: "needs_review", reason: `workout is already bound to activity ${ownBinding.garminActivityId}` });
  }

  // 5. Read the activity as it is now, and plan the exact bytes.
  let detail: Record<string, unknown> | null;
  let originalSets: Record<string, unknown>;
  try {
    detail = await garmin.activityDetail(activityId);
    originalSets = await garmin.exerciseSets(activityId);
  } catch (e) {
    return result({ ...actBase, status: "pending", code: "garmin_unreadable", reason: `Garmin activity unreadable: ${(e as Error).message}`, ...unavailable(e) });
  }
  if (!detail) return result({ ...actBase, status: "pending", code: "activity_gone", reason: "the activity is no longer on Garmin" });
  const detailType = (detail.activityTypeDTO as { typeKey?: string } | undefined)?.typeKey;
  const detailMaker = String((detail.metadataDTO as { manufacturer?: string } | undefined)?.manufacturer ?? "").toUpperCase();
  const detailChecked: Record<string, unknown> = detail;
  const missing = missingRequiredMetrics(detail);
  if (missing.length) {
    return result({ ...actBase, status: "needs_review", reason: `activity detail lacks required values (${missing.join(", ")}); nothing to verify against` });
  }
  if (Number(detail.activityId) !== activityId || detailType !== "strength_training" || detailMaker !== "GARMIN") {
    return result({ ...actBase, status: "needs_review", reason: "activity detail does not confirm a native Garmin strength activity" });
  }
  if (!originalSets || typeof originalSets !== "object") {
    return result({ ...actBase, status: "needs_review", reason: "existing exercise sets are unreadable" });
  }

  let encoded;
  try {
    encoded = encodeStrictPayload(
      intent,
      { activityId, startTimeGMT: String(activity.startTimeGMT), durationS: Number(activity.duration) },
      originalSets,
      options.timing,
    );
  } catch (e) {
    return result({ ...actBase, status: "needs_review", reason: `could not lay the sets out: ${(e as Error).message}` });
  }
  const payload = encoded.payload;
  const intendedSha256 = sha256Canonical(payload);
  const setsAlreadyApplied = compareSetSequences(payload, originalSets, { activityId }).length === 0;
  const currentName = activityNameOf(detail);
  const currentDescription = descriptionOf(detail);
  const newName = rename && intent.title !== currentName ? intent.title : null;
  const mergedDescription = describe ? mergeDescription(currentDescription, strictDescriptionBlock(intent, options.metadata?.weightUnit)) : null;
  const issues = [...intent.issues];
  if (describe && mergedDescription === null) {
    issues.push({ code: "description_too_long", severity: "warn", message: "description left unchanged: it would exceed Garmin's length limit" });
  }
  const newDescription = mergedDescription !== null && mergedDescription !== currentDescription ? mergedDescription : null;
  const plan: StrictPlan = {
    activityId,
    activityName: currentName,
    timingSource: encoded.timingSource,
    activeSets: intent.activeSetCount,
    setsAlreadyApplied,
    rename: newName,
    descriptionChange: newDescription !== null,
    intendedSha256,
    planSha256: sha256Canonical({ activityId, sets: payload, name: newName, description: newDescription }),
  };

  if (dryRun) {
    return result({ ...actBase, issues, status: "dry_run", plan, reason: block.blocked ? block.reason : null });
  }

  // ---- LIVE ----
  if (strictHardStopActive()) {
    return result({ ...actBase, issues, plan, status: "blocked", code: "server_stop", reason: "H2G_STRICT_STOP is set: every Garmin write is refused" });
  }
  if (options.expectPlanSha256 !== undefined && options.expectPlanSha256 !== plan.planSha256) {
    return result({
      ...actBase,
      issues,
      plan,
      status: "blocked",
      code: "plan_changed",
      reason: "the plan differs from the previewed one (mappings, settings, the Hevy workout or the watch data changed); nothing was written: preview again",
    });
  }
  await abortStaleIntents(ledger, now, leaseMs);
  const claim = await ledger.claimBinding({ hevyId, activityId, owner, now: clock(), leaseMs });
  if (!claim.ok) {
    return result({
      ...actBase,
      issues,
      plan,
      ...(claim.reason === "lease_held" ? { status: "blocked", code: "busy" } : { status: "needs_review" }),
      reason: `binding refused: ${claim.reason}`,
    });
  }
  // The activity itself, for the whole write: no restore or reconcile may
  // touch it meanwhile, and no other sync either.
  const lock = await ledger.acquireActivityLock({ activityId, owner, purpose: "sync", now: clock(), leaseMs });
  if (!lock.ok) {
    const reason = `activity is locked by a ${lock.heldBy?.purpose ?? "concurrent"} operation; nothing was written`;
    await ledger.releaseBinding(hevyId, owner, { lastError: reason }).catch(() => false);
    return result({ ...actBase, issues, plan, status: "blocked", code: "busy", reason });
  }
  // Fencing: every write (and the final record) first renews the lock, and only
  // if it was held without interruption. A lapsed lease never writes again.
  const acquiredAt = lock.lock.acquiredAt;
  const fence = async (): Promise<string | null> =>
    (await ledger.renewActivityLock({ activityId, owner, acquiredAt, now: clock(), leaseMs }))
      ? null
      : "the activity lock lapsed (lease expired or another operation took the activity); nothing more is sent";
  try {
    return await liveWrite();
  } finally {
    await ledger.releaseActivityLock(activityId, owner).catch(() => false);
  }

  async function liveWrite(): Promise<StrictSyncResult> {
  const detail = detailChecked;

  const journalIds: string[] = [];
  let writes = 0;
  // What is on Garmin and verified, by this run or found applied. `writes` cannot say it: a refused request counts too (audit N39).
  let setsVerified = setsAlreadyApplied;
  let namesVerified = newName === null && newDescription === null;
  const landed = () => (!setsVerified ? undefined : namesVerified ? "not_recorded" : "partly_written");
  // A request left, and its read-back has not settled it.
  let unsettled = false;
  const preservedBefore = extractPreservedMetrics(detail);
  const done = (r: Partial<StrictSyncResult> & Coded) =>
    result({ ...actBase, issues, plan, journalIds, writes, ...r });

  // Under the lock, before anything is written: the reads above were taken
  // BEFORE the lock, so another operation (a restore, a review) may have
  // finished in between. Write only if the binding and the activity are still
  // exactly what this run planned from.
  const bindingNow = await ledger.getBindingByHevy(hevyId);
  if (!bindingNow || bindingNow.leaseOwner !== owner || bindingNow.state === "needs_review") {
    await ledger.releaseBinding(hevyId, owner).catch(() => false);
    return done({
      ...(bindingNow?.state === "needs_review" ? { status: "needs_review" } : { status: "blocked", code: "changed_meanwhile" }),
      reason: "the workout's binding changed after this run read it (a restore or a review happened meanwhile); nothing was written",
    });
  }
  let setsNow: Record<string, unknown>;
  let detailNow: Record<string, unknown> | null;
  try {
    setsNow = await garmin.exerciseSets(activityId);
    detailNow = await garmin.activityDetail(activityId);
  } catch (e) {
    const reason = `Garmin activity unreadable under the lock: ${(e as Error).message}; nothing was written`;
    await ledger.releaseBinding(hevyId, owner, { lastError: reason }).catch(() => false);
    return done({ status: "pending", code: "garmin_unreadable", reason, ...unavailable(e) });
  }
  const unchanged =
    detailNow != null &&
    sha256Canonical(setsNow) === sha256Canonical(originalSets) &&
    activityNameOf(detailNow) === currentName &&
    descriptionOf(detailNow) === currentDescription &&
    comparePreservedMetrics(preservedBefore, detailNow).length === 0;
  if (!unchanged) {
    const reason = "the activity changed after this run read it (another operation finished in between); nothing was written; run the sync again";
    await ledger.releaseBinding(hevyId, owner, { lastError: reason }).catch(() => false);
    return done({ status: "blocked", code: "changed_meanwhile", reason });
  }

  try {
    // 6. Immutable backups, persisted and read back before any mutation.
    const snapshot = {
      activityId,
      exerciseSets: (originalSets as { exerciseSets?: unknown }).exerciseSets ?? [],
      activityName: currentName,
      description: currentDescription,
      preservedMetrics: preservedBefore,
    };
    const snapshotSha = sha256Canonical(snapshot);
    const original = await ledger.saveBackup({ garminActivityId: activityId, hevyId, kind: "original", payload: snapshot, sha256: snapshotSha });
    const pre = await ledger.saveBackup({ garminActivityId: activityId, hevyId, kind: "pre_write", payload: snapshot, sha256: snapshotSha });
    const [origBack, preBack] = await Promise.all([ledger.getBackup(original.id), ledger.getBackup(pre.id)]);
    const intact = (b: typeof origBack) => b != null && sha256Canonical(b.payload) === b.sha256;
    if (!intact(origBack) || !intact(preBack) || preBack!.sha256 !== snapshotSha) {
      await ledger.releaseBinding(hevyId, owner, { lastError: "backup could not be verified; nothing was written" });
      return done({ status: "failed", code: landed(), reason: "backup could not be verified; nothing was written" });
    }

    // 7. The writes, each journaled and verified. Sets first: a name or a
    //    description is never changed on an activity whose sets are wrong.
    const write = async (step: JournalStep, kind: GarminWriteKind, intended: unknown, perform: () => Promise<void>, expectSets?: unknown) => {
      const before = writes;
      const outcome = await guardedWrite({
        ledger,
        garmin,
        step,
        kind,
        hevyId,
        activityId,
        owner,
        intended,
        backupId: pre.id,
        backupPayload: snapshot,
        preservedBefore,
        perform: () => {
          unsettled = true;
          writes = before + 1;
          return perform();
        },
        sleep,
        verifyDelayMs,
        fence,
        expectSets,
      });
      if (outcome.journalId) journalIds.push(outcome.journalId);
      writes = before + (outcome.sent ? 1 : 0);
      unsettled = outcome.status === "uncertain" || outcome.status === "needs_review";
      return outcome;
    };

    if (!setsAlreadyApplied) {
      const o = await write("exercise_sets", "exercise_sets", payload, () => garmin.putExerciseSets(activityId, payload));
      if (o.status !== "verified") return await finishFailure(o);
      setsVerified = true;
    }
    if (newName !== null || newDescription !== null) {
      const fields: { activityName?: string; description?: string } = {};
      if (newName !== null) fields.activityName = newName;
      if (newDescription !== null) fields.description = newDescription;
      // The sets must still be what this run verified (or found applied) when the name changes.
      const o = await write("metadata", "metadata", fields, () => garmin.updateActivityMetadata(activityId, fields), payload);
      if (o.status !== "verified") return await finishFailure(o);
      namesVerified = true;
    }

    // 8. Record it, still under an uninterrupted lock. The calories and heart rate are the watch's own.
    const lapsed = await fence();
    if (lapsed) {
      await ledger.releaseBinding(hevyId, owner, { lastError: lapsed }).catch(() => false);
      return done({ status: "blocked", code: "not_recorded", reason: `${lapsed}; the writes were verified but are not recorded yet; a manual sync records them` });
    }
    const summary = (detail.summaryDTO ?? {}) as Record<string, unknown>;
    // The binding last: until it is verified, one more manual sync records what is missing.
    await legacy.markSynced(hevyId, {
      garminActivityId: String(activityId),
      title: intent.title,
      calories: Number.isFinite(Number(summary.calories)) ? Math.round(Number(summary.calories)) : null,
      avgHr: Number.isFinite(Number(summary.averageHR)) ? Math.round(Number(summary.averageHR)) : null,
      hevyUpdatedAt: intent.updatedAt,
      syncMethod: "strict_inplace",
      ...(options.resync ? { resync: true } : {}),
    });
    await ledger.releaseBinding(hevyId, owner, { state: "verified", lastError: null, lastJournalId: journalIds.at(-1) ?? null });
    return done({ status: "synced" });
  } catch (e) {
    await ledger.releaseBinding(hevyId, owner, { lastError: (e as Error).message.slice(0, 500) }).catch(() => false);
    const reason = (e as Error).message;
    return done(unsettled ? { status: "uncertain", reason } : { status: "failed", code: landed(), reason });
  }

  async function finishFailure(o: GuardedOutcome): Promise<StrictSyncResult> {
    if (o.status === "needs_review") {
      await ledger.setBindingState(hevyId, "needs_review", o.reason);
      await ledger.releaseBinding(hevyId, owner, { lastError: o.reason }).catch(() => false);
    } else {
      await ledger.releaseBinding(hevyId, owner, { lastError: o.reason }).catch(() => false);
    }
    const rest = { reason: o.reason, mismatches: o.mismatches };
    // Stopped before the name: the sets are on Garmin and verified, so this is not "nothing happened".
    if (o.status === "blocked") return done({ status: "blocked", code: landed() ?? o.code, ...rest });
    if (o.status === "needs_review" || o.status === "uncertain") return done({ status: o.status, ...rest });
    return done({ status: "failed", code: landed(), ...rest });
  }
  }
}

type GuardedOutcome = GuardedDetails &
  ({ status: "verified" | "not_applied" | "uncertain" | "needs_review" | "failed" } | { status: "blocked"; code: StrictReasonCode });

interface GuardedDetails {
  reason: string | null;
  journalId: string | null;
  sent: boolean;
  mismatches?: { sets: SetMismatch[]; metrics: MetricMismatch[]; metadata: string[] };
}

interface GuardedWriteInput {
  ledger: StrictLedger;
  garmin: StrictGarminPort;
  step: JournalStep;
  kind: GarminWriteKind;
  hevyId: string;
  activityId: number;
  owner: string;
  intended: unknown;
  backupId: string;
  backupPayload: { exerciseSets: unknown; activityName: string | null; description: string | null };
  preservedBefore: Record<string, unknown>;
  perform: () => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  verifyDelayMs: number;
  /** Renews the activity lock; a reason when it lapsed (then nothing is sent). */
  fence: () => Promise<string | null>;
  /** Sets that must still be on Garmin after this write (the metadata step). */
  expectSets?: unknown;
}

/** One journaled, capability-scoped, read-back-verified Garmin write. */
async function guardedWrite(w: GuardedWriteInput): Promise<GuardedOutcome> {
  const { ledger, garmin, activityId } = w;
  // Another process may have frozen writes since this run started.
  const block = await strictWriteBlock(ledger);
  if (block.blocked) return { status: "blocked", code: block.code, reason: block.reason, journalId: null, sent: false };

  if (strictHardStopActive()) return { status: "blocked", code: "server_stop", reason: "H2G_STRICT_STOP is set: every Garmin write is refused", journalId: null, sent: false };
  const lapsed = await w.fence();
  if (lapsed) return { status: "blocked", code: "busy", reason: lapsed, journalId: null, sent: false };
  const intendedSha256 = sha256Canonical(w.intended);
  let entry;
  try {
    entry = await ledger.openJournal({
      hevyId: w.hevyId,
      garminActivityId: activityId,
      step: w.step,
      owner: w.owner,
      intendedSha256,
      intended: w.intended,
      backupId: w.backupId,
      ...(w.expectSets !== undefined ? { detail: { expectSets: w.expectSets } } : {}),
    });
  } catch (e) {
    if (isJournalConflict(e)) return { status: "blocked", code: "open_write", reason: (e as Error).message, journalId: null, sent: false };
    throw e;
  }
  // Durable BEFORE the request leaves: a crash from here on is an open,
  // blocking entry that only read-back can close.
  if (!(await ledger.advanceJournal(entry.id, ["intent"], "put_sent"))) {
    await ledger.advanceJournal(entry.id, ["intent"], "aborted", { abortedReason: "intent → put_sent was refused" }).catch(() => false);
    return { status: "failed", reason: "journal could not be advanced; nothing was sent", journalId: entry.id, sent: false };
  }
  // Last check before the request leaves: the lock must still be ours, uninterrupted.
  const lapsedLate = await w.fence();
  if (lapsedLate) {
    await ledger.advanceJournal(entry.id, ["put_sent"], "aborted", { abortedReason: lapsedLate });
    return { status: "blocked", code: "busy", reason: lapsedLate, journalId: entry.id, sent: false };
  }

  let sendError: string | null = null;
  try {
    await withGarminWriteCapability({ activityId, allow: new Set([w.kind]) }, w.perform);
    await ledger.advanceJournal(entry.id, ["put_sent"], "put_acknowledged");
  } catch (e) {
    if (isStrictModeViolation(e)) {
      // Refused before any byte left the process.
      const message = (e as Error).message;
      await ledger.advanceJournal(entry.id, ["put_sent"], "aborted", { error: message });
      return { status: "failed", reason: message, journalId: entry.id, sent: false };
    }
    sendError = (e as Error).message.slice(0, 500);
    await ledger.advanceJournal(entry.id, ["put_sent"], "uncertain", { error: sendError });
  }

  return verifyJournalEntry(
    ledger,
    garmin,
    entry.id,
    specOf(w.step, activityId, w.intended, w.backupPayload, w.preservedBefore, w.expectSets !== undefined ? { expectSets: w.expectSets } : {}),
    w.sleep,
    w.verifyDelayMs,
    sendError,
  );
}

interface VerifySpec {
  activityId: number;
  /** ACTIVE sets that must now be on Garmin, or null when this write did not touch sets. */
  intendedSets: unknown | null;
  /** Name/description that must now be on Garmin, or null when untouched. */
  intendedMeta: { activityName?: string; description?: string } | null;
  /** The state immediately before this write, to recognise "not applied". */
  before: { exerciseSets: unknown; activityName: string | null; description: string | null };
  preservedBefore: Record<string, unknown>;
  step: JournalStep;
  /** Sets that must be on Garmin although this write did not touch them (metadata step). */
  expectSets: unknown | null;
}

function specOf(
  step: JournalStep,
  activityId: number,
  intended: unknown,
  before: VerifySpec["before"],
  preservedBefore: Record<string, unknown>,
  detail: Record<string, unknown>,
): VerifySpec {
  if (step === "metadata") {
    return { step, activityId, intendedSets: null, intendedMeta: intended as VerifySpec["intendedMeta"], before, preservedBefore, expectSets: detail?.expectSets ?? null };
  }
  if (step === "restore") {
    const meta = (detail?.metaFields ?? null) as VerifySpec["intendedMeta"];
    return { step, activityId, intendedSets: intended, intendedMeta: meta && Object.keys(meta).length ? meta : null, before, preservedBefore, expectSets: null };
  }
  return { step, activityId, intendedSets: intended, intendedMeta: null, before, preservedBefore, expectSets: null };
}

/**
 * Read back and close (or escalate) one journal entry. Shared by the live
 * write and by `reconcileStrictJournal`, so a crash-recovery verdict is the
 * same verdict the original run would have reached.
 */
async function verifyJournalEntry(
  ledger: StrictLedger,
  garmin: StrictGarminPort,
  journalId: string,
  spec: VerifySpec,
  sleep: (ms: number) => Promise<void>,
  delayMs: number,
  sendError: string | null,
): Promise<GuardedOutcome> {
  const sent = true;
  if (delayMs > 0) await sleep(delayMs);
  let readSets: Record<string, unknown>;
  let readDetail: Record<string, unknown> | null;
  try {
    readSets = await garmin.exerciseSets(spec.activityId);
    readDetail = await garmin.activityDetail(spec.activityId);
  } catch (e) {
    const reason = `read-back failed (${(e as Error).message}); strict writes stay blocked until journal ${journalId} is reconciled`;
    await ledger.advanceJournal(journalId, ["put_acknowledged"], "uncertain", { readbackError: (e as Error).message });
    return { status: "uncertain", reason, journalId, sent };
  }
  if (!readDetail) {
    const reason = `activity ${spec.activityId} is gone after the write`;
    await ledger.advanceJournal(journalId, ["put_sent", "put_acknowledged", "uncertain"], "needs_review", { reason });
    await ledger.setFrozen(true, `${reason} (journal ${journalId})`);
    return { status: "needs_review", reason, journalId, sent };
  }

  // Identity first: a read-back of another activity, or one that does not say
  // which activity it is, proves nothing.
  if (Number(readDetail.activityId) !== spec.activityId) {
    const reason = `read-back names activity ${String(readDetail.activityId ?? "(none)")}, not ${spec.activityId}`;
    await ledger.advanceJournal(journalId, ["put_sent", "put_acknowledged", "uncertain"], "needs_review", { reason });
    await ledger.setFrozen(true, `${reason} (journal ${journalId})`);
    return { status: "needs_review", reason, journalId, sent };
  }
  const metrics = comparePreservedMetrics(spec.preservedBefore, readDetail);
  // The whole sequence: ACTIVE and REST, timing, every exercise field. Sets
  // identity is required whether or not this write touched the sets.
  // A restore must reproduce the backup exactly: a field the backup does not
  // have must not be left behind on Garmin either (absent means null).
  const primary =
    spec.intendedSets != null
      ? compareSetSequences(spec.intendedSets, readSets, { activityId: spec.activityId, absentMeansNull: spec.step === "restore" })
      : compareSetSequences(readSets, readSets, { activityId: spec.activityId }).filter((m) => m.field === "activityId");
  // A name/description write must leave the verified sets exactly as they were.
  const guard = spec.expectSets != null ? compareSetSequences(spec.expectSets, readSets, { activityId: spec.activityId }) : [];
  const sets = [...primary, ...guard];
  const metadata: string[] = [];
  const name = activityNameOf(readDetail);
  const desc = descriptionOf(readDetail);
  if (spec.intendedMeta) {
    const f = spec.intendedMeta;
    if (f.activityName !== undefined && name !== f.activityName) {
      metadata.push(`activityName: expected ${JSON.stringify(f.activityName)}, got ${JSON.stringify(name)}`);
    }
    if (f.description !== undefined && (desc ?? "") !== f.description) metadata.push("description differs from what was written");
  }
  const setsUnchanged =
    spec.intendedSets == null ? guard.length === 0 : compareSetSequences({ exerciseSets: spec.before.exerciseSets }, readSets).length === 0;
  const metaUnchanged =
    spec.intendedMeta == null ||
    ((spec.intendedMeta.activityName === undefined || name === spec.before.activityName) &&
      (spec.intendedMeta.description === undefined || (desc ?? "") === (spec.before.description ?? "")));
  const from: JournalPhase[] = ["put_sent", "put_acknowledged", "uncertain"];

  // Every closing transition is a compare-and-set. If it fails, someone else
  // moved this entry while we were reading back (a concurrent reconcile, an
  // operator): our verdict may be stale, so writes are frozen for a person.
  const conflict = async (): Promise<GuardedOutcome> => {
    const reason = `journal ${journalId} changed while its read-back ran; strict writes are frozen for review`;
    await ledger.setFrozen(true, reason);
    return { status: "needs_review", reason, journalId, sent };
  };
  if (!sets.length && !metadata.length && !metrics.length) {
    if (!(await ledger.advanceJournal(journalId, from, "verified", { verifiedAt: new Date().toISOString() }))) return conflict();
    return { status: "verified", reason: null, journalId, sent };
  }
  if (setsUnchanged && metaUnchanged && !metrics.length) {
    const why = sendError ? `: ${sendError}` : "";
    const reason =
      spec.step === "metadata"
        ? `Garmin did not apply the metadata write${why}; the name and description are unchanged`
        : `Garmin did not apply the ${spec.step} write${why}; the activity is unchanged`;
    if (!(await ledger.advanceJournal(journalId, from, "not_applied", { reason }))) return conflict();
    return { status: "not_applied", reason, journalId, sent };
  }
  const reason = `read-back does not match the ${spec.step} write; strict writes are frozen until a person reviews journal ${journalId}`;
  // Frozen whether or not this transition wins: a mismatch is never ignored.
  await ledger.advanceJournal(journalId, from, "needs_review", { sets, metrics, metadata });
  await ledger.setFrozen(true, `read-back mismatch on activity ${spec.activityId} (journal ${journalId})`);
  return { status: "needs_review", reason, journalId, sent, mismatches: { sets, metrics, metadata } };
}

export interface StrictRecoveryDeps {
  ledger: StrictLedger;
  garmin: () => Promise<StrictGarminPort>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  owner?: string;
}

export interface StrictRecoveryResult {
  status: "verified" | "not_applied" | "needs_review" | "uncertain" | "aborted" | "not_open" | "restored" | "refused" | "failed";
  reason: string | null;
  journalId: string;
  writes: number;
}

/**
 * Reconcile one open journal entry by READ-BACK ONLY. Never writes to Garmin.
 * This is the controlled recovery after a crash, timeout or lost response.
 */
export async function reconcileStrictJournal(
  deps: StrictRecoveryDeps,
  journalId: string,
  options: { leaseMs?: number } = {},
): Promise<StrictRecoveryResult> {
  const now = (deps.now ?? (() => new Date()))();
  const entry = await deps.ledger.getJournal(journalId);
  if (!entry) return { status: "not_open", reason: "no such journal entry", journalId, writes: 0 };
  if (entry.phase === "intent") {
    if (now.getTime() - Date.parse(entry.createdAt) <= (options.leaseMs ?? DEFAULT_LEASE_MS)) {
      return { status: "refused", reason: "the writer may still be running; try again after its lease", journalId, writes: 0 };
    }
    await deps.ledger.advanceJournal(journalId, ["intent"], "aborted", { abortedReason: "stale intent; no request was sent" });
    return { status: "aborted", reason: null, journalId, writes: 0 };
  }
  if (!["put_sent", "put_acknowledged", "uncertain"].includes(entry.phase)) {
    return { status: entry.phase === "needs_review" ? "needs_review" : "not_open", reason: `journal is ${entry.phase}`, journalId, writes: 0 };
  }
  // The writer may still be between its PUT and its own read-back. Reading back
  // now could see the old state and close the entry as not applied just before
  // the PUT lands. Wait until the writer's lease has expired or been released.
  const binding = await deps.ledger.getBindingByHevy(entry.hevyId);
  if (binding?.leaseOwner === entry.owner && binding.leaseUntil && Date.parse(binding.leaseUntil) > now.getTime()) {
    return { status: "refused", reason: "the writer still holds its lease; try again after it finishes or the lease expires", journalId, writes: 0 };
  }
  // And the activity itself: no sync or restore may run while it is read back.
  const owner = deps.owner ?? `reconcile-${randomUUID()}`;
  const lock = await deps.ledger.acquireActivityLock({
    activityId: entry.garminActivityId,
    owner,
    purpose: "reconcile",
    now,
    leaseMs: options.leaseMs ?? DEFAULT_LEASE_MS,
  });
  if (!lock.ok) {
    return { status: "refused", reason: `activity is locked by a ${lock.heldBy?.purpose ?? "concurrent"} operation`, journalId, writes: 0 };
  }
  try {
    return await reconcileUnderLock();
  } finally {
    await deps.ledger.releaseActivityLock(entry.garminActivityId, owner).catch(() => false);
  }

  async function reconcileUnderLock(): Promise<StrictRecoveryResult> {
  if (!entry) return { status: "not_open", reason: "no such journal entry", journalId, writes: 0 };
  const current = await deps.ledger.getJournal(journalId);
  if (!current || current.phase !== entry.phase) {
    return { status: "refused", reason: `journal moved to ${current?.phase ?? "nothing"} meanwhile; look again`, journalId, writes: 0 };
  }
  const backup = await deps.ledger.getBackup(entry.backupId);
  if (!backup || sha256Canonical(backup.payload) !== backup.sha256) {
    await deps.ledger.advanceJournal(journalId, [entry.phase], "needs_review", { reason: "backup missing or corrupt" });
    await deps.ledger.setFrozen(true, `backup for journal ${journalId} missing or corrupt`);
    return { status: "needs_review", reason: "backup missing or corrupt", journalId, writes: 0 };
  }
  const payload = backup.payload as GuardedWriteInput["backupPayload"] & { preservedMetrics: Record<string, unknown> };
  const garmin = await deps.garmin();
  const out = await verifyJournalEntry(
    deps.ledger,
    garmin,
    journalId,
    specOf(entry.step, entry.garminActivityId, entry.intended, payload, payload.preservedMetrics ?? {}, entry.detail),
    async () => {},
    0,
    null,
  );
  if (entry.step === "restore") {
    // A restore is an operator's recovery: whatever the read-back says, the
    // workout stays under review, and a verified restore closes the entry it
    // restored exactly as the restore itself would have.
    const reviewed = typeof entry.detail?.forJournal === "string" ? entry.detail.forJournal : null;
    if (out.status === "verified" && reviewed) {
      const moved = await deps.ledger.advanceJournal(reviewed, ["needs_review", "verified"], "restored", {
        restoredBy: journalId,
        source: entry.detail?.source ?? null,
        reconciled: true,
      });
      if (!moved) await deps.ledger.setFrozen(true, `journal ${reviewed} changed while its restore was reconciled`);
    }
    await deps.ledger.setBindingState(
      entry.hevyId,
      "needs_review",
      out.status === "verified" ? "restore reconciled as verified; review before syncing again" : `restore reconciled as ${out.status}; review the activity`,
    );
    return { status: out.status as StrictRecoveryResult["status"], reason: out.reason, journalId, writes: 0 };
  }
  if (out.status === "needs_review") {
    // Same protection as a live mismatch: no manual sync may write this workout again.
    await deps.ledger.setBindingState(entry.hevyId, "needs_review", out.reason ?? "read-back mismatch found by reconcile");
  }
  if (out.status === "verified" || out.status === "not_applied") {
    // The rest of that sync (metadata, ledger row) is resumed by the next
    // manual sync of the workout, which finds these sets already applied.
    await deps.ledger.setBindingState(entry.hevyId, "claimed", `reconciled as ${out.status}; run a manual sync to finish`);
  }
  return { status: out.status as StrictRecoveryResult["status"], reason: out.reason, journalId, writes: 0 };
  }
}

/**
 * Operator-approved restore of an activity to a verified backup: its `pre_write`
 * snapshot (undo the last write) or its `original` (undo everything strict
 * mode ever wrote). Never automatic: requires `confirm: true`.
 *
 * Guarantees, in order, each checked before any network write:
 *  - H2G_STRICT_STOP refuses it outright (the database stop switch does not:
 *    a verified recovery is exactly what a frozen deployment may need);
 *  - the activity lock is held for the whole restore, so no sync, reconcile or
 *    second restore can interleave;
 *  - the reviewed entry is re-read under the lock and must still be
 *    needs_review/verified; the backup must pass its integrity check;
 *  - the current state is read, identified and snapshotted (a verified
 *    pre_write backup), so the restore itself can be undone;
 *  - its own journal entry must open (one in-flight write per activity) and
 *    move intent → put_sent by compare-and-set; if either fails, nothing is sent.
 * Then exactly one sets write and, if needed, one name/description write,
 * read back over the full set sequence and the activity's native metrics.
 */
export async function restoreStrictBackup(
  deps: StrictRecoveryDeps,
  input: { journalId: string; source: "pre_write" | "original"; confirm: boolean },
  options: { leaseMs?: number; verifyDelayMs?: number } = {},
): Promise<StrictRecoveryResult> {
  const { ledger } = deps;
  const refuse = (reason: string, journalId = input.journalId): StrictRecoveryResult => ({ status: "refused", reason, journalId, writes: 0 });
  if (input.confirm !== true) return refuse("a restore must be confirmed explicitly");
  if (strictHardStopActive()) return refuse("H2G_STRICT_STOP is set: every Garmin write is refused, restores included");
  const first = await ledger.getJournal(input.journalId);
  if (!first) return { status: "not_open", reason: "no such journal entry", journalId: input.journalId, writes: 0 };
  const activityId = first.garminActivityId;
  const clock = deps.now ?? (() => new Date());
  const owner = deps.owner ?? `restore-${randomUUID()}`;
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  const lock = await ledger.acquireActivityLock({ activityId, owner, purpose: "restore", now: clock(), leaseMs });
  if (!lock.ok) return refuse(`activity ${activityId} is locked by a ${lock.heldBy?.purpose ?? "concurrent"} operation`);
  const acquiredAt = lock.lock.acquiredAt;
  const fenced = () => ledger.renewActivityLock({ activityId, owner, acquiredAt, now: clock(), leaseMs });
  try {
    return await restoreUnderLock();
  } finally {
    await ledger.releaseActivityLock(activityId, owner).catch(() => false);
  }

  async function restoreUnderLock(): Promise<StrictRecoveryResult> {
    const entry = await ledger.getJournal(input.journalId);
    if (!entry || !["needs_review", "verified"].includes(entry.phase)) {
      return refuse(`cannot restore from a ${entry?.phase ?? "missing"} entry; reconcile it first`);
    }
    const backup = input.source === "original" ? await ledger.getOriginalBackup(activityId) : await ledger.getBackup(entry.backupId);
    if (!backup || backup.garminActivityId !== activityId || sha256Canonical(backup.payload) !== backup.sha256) {
      return refuse("backup missing, for another activity, or failed its integrity check", entry.id);
    }
    const target = backup.payload as GuardedWriteInput["backupPayload"] & { preservedMetrics: Record<string, unknown> };
    if (!Array.isArray(target.exerciseSets)) return refuse("backup holds no set list to restore", entry.id);
    const garmin = await deps.garmin();

    // The restore is itself reversible: snapshot the current state first.
    let current: Record<string, unknown>;
    let detail: Record<string, unknown> | null;
    try {
      current = await garmin.exerciseSets(activityId);
      detail = await garmin.activityDetail(activityId);
    } catch (e) {
      return { status: "failed", reason: `could not read the activity: ${(e as Error).message}`, journalId: entry.id, writes: 0 };
    }
    if (!detail) return { status: "failed", reason: "the activity is no longer on Garmin", journalId: entry.id, writes: 0 };
    if (Number(detail.activityId) !== activityId || Number((current as { activityId?: unknown }).activityId) !== activityId) {
      return refuse("Garmin's answer does not identify the activity; nothing was written", entry.id);
    }
    const missing = missingRequiredMetrics(detail);
    if (missing.length) return refuse(`activity detail lacks required values (${missing.join(", ")})`, entry.id);
    const snapshot = {
      activityId,
      exerciseSets: (current as { exerciseSets?: unknown }).exerciseSets ?? [],
      activityName: activityNameOf(detail),
      description: descriptionOf(detail),
      preservedMetrics: extractPreservedMetrics(detail),
    };
    const pre = await ledger.saveBackup({ garminActivityId: activityId, hevyId: entry.hevyId, kind: "pre_write", payload: snapshot, sha256: sha256Canonical(snapshot) });
    const reread = await ledger.getBackup(pre.id);
    if (!reread || reread.sha256 !== sha256Canonical(reread.payload)) {
      return { status: "failed", reason: "pre-restore backup could not be verified; nothing was written", journalId: entry.id, writes: 0 };
    }

    const setsPayload = { activityId, exerciseSets: target.exerciseSets };
    const metaFields: { activityName?: string; description?: string } = {};
    if (target.activityName != null && target.activityName !== snapshot.activityName) metaFields.activityName = target.activityName;
    // An original without a description is restored by clearing what strict
    // mode added (Garmin stores "no description" as empty).
    if ((target.description ?? "") !== (snapshot.description ?? "")) metaFields.description = target.description ?? "";

    let restoreEntry;
    try {
      restoreEntry = await ledger.openJournal({
        hevyId: entry.hevyId,
        garminActivityId: activityId,
        step: "restore",
        owner,
        intendedSha256: sha256Canonical(setsPayload),
        intended: setsPayload,
        backupId: pre.id,
        detail: { restoring: backup.id, source: input.source, forJournal: entry.id, metaFields },
      });
    } catch (e) {
      if (isJournalConflict(e)) return refuse((e as Error).message, entry.id);
      throw e;
    }
    // Durable before anything leaves; a refused transition means nothing is sent.
    if (!(await ledger.advanceJournal(restoreEntry.id, ["intent"], "put_sent"))) {
      await ledger.advanceJournal(restoreEntry.id, ["intent"], "aborted", { abortedReason: "intent → put_sent was refused" }).catch(() => false);
      return { status: "failed", reason: "restore journal could not be advanced; nothing was sent", journalId: restoreEntry.id, writes: 0 };
    }
    if (strictHardStopActive()) {
      await ledger.advanceJournal(restoreEntry.id, ["put_sent"], "aborted", { abortedReason: "H2G_STRICT_STOP set before sending" });
      return refuse("H2G_STRICT_STOP is set: every Garmin write is refused, restores included", restoreEntry.id);
    }
    if (!(await fenced())) {
      await ledger.advanceJournal(restoreEntry.id, ["put_sent"], "aborted", { abortedReason: "activity lock lapsed before sending" });
      return refuse("the activity lock lapsed (lease expired or another operation took the activity); nothing was sent", restoreEntry.id);
    }

    let writes = 0;
    let sendError: string | null = null;
    let refusedBeforeNetwork = false;
    const allow = new Set<GarminWriteKind>(["exercise_sets"]);
    if (Object.keys(metaFields).length) allow.add("metadata");
    const attempt = async (call: () => Promise<void>) => {
      try {
        await call();
        writes += 1;
      } catch (e) {
        if (isStrictModeViolation(e)) refusedBeforeNetwork = writes === 0;
        else writes += 1; // it may have reached Garmin
        throw e;
      }
    };
    const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const verifyDelayMs = options.verifyDelayMs ?? STRICT_VERIFY_DELAY_MS;
    // A lost answer is not a lost write. As the live sync does, read back: the
    // name and description follow only when Garmin shows exactly the restored
    // sets on the same activity, with its recorded values unchanged, and this
    // run may still write. The sets are never sent again.
    const setsArrived = async (error: unknown): Promise<boolean> => {
      // An explicit refusal is an answer, not a lost one (408 is a timeout).
      const status = Number((error as { status?: unknown }).status ?? /→ (\d{3})\b/.exec((error as Error).message)?.[1] ?? 0);
      if (status >= 400 && status < 500 && status !== 408) return false;
      if (verifyDelayMs > 0) await sleep(verifyDelayMs);
      try {
        const now = await garmin.exerciseSets(activityId);
        if (compareSetSequences(setsPayload, now, { activityId, absentMeansNull: true }).length) return false;
        const seen = await garmin.activityDetail(activityId);
        if (!seen || Number(seen.activityId) !== activityId || comparePreservedMetrics(snapshot.preservedMetrics, seen).length) return false;
        return !strictHardStopActive() && Boolean(await fenced());
      } catch {
        return false;
      }
    };
    try {
      await withGarminWriteCapability({ activityId, allow }, async () => {
        const followUp = Object.keys(metaFields).length > 0;
        try {
          await attempt(() => garmin.putExerciseSets(activityId, setsPayload as StrictSetsPayload));
        } catch (e) {
          if (!followUp || isStrictModeViolation(e) || !(await setsArrived(e))) throw e;
          sendError = (e as Error).message;
        }
        if (followUp) await attempt(() => garmin.updateActivityMetadata(activityId, metaFields));
      });
      if (!(await ledger.advanceJournal(restoreEntry.id, ["put_sent"], sendError === null ? "put_acknowledged" : "uncertain", sendError === null ? undefined : { error: sendError }))) {
        await ledger.setFrozen(true, `restore journal ${restoreEntry.id} changed during its write`);
      }
    } catch (e) {
      sendError = (e as Error).message;
      if (refusedBeforeNetwork) {
        await ledger.advanceJournal(restoreEntry.id, ["put_sent"], "aborted", { error: sendError });
        return { status: "failed", reason: sendError, journalId: restoreEntry.id, writes: 0 };
      }
      await ledger.advanceJournal(restoreEntry.id, ["put_sent"], "uncertain", { error: sendError });
    }
    const out = await verifyJournalEntry(
      ledger,
      garmin,
      restoreEntry.id,
      specOf("restore", activityId, setsPayload, snapshot, snapshot.preservedMetrics, { metaFields }),
      sleep,
      verifyDelayMs,
      sendError,
    );
    if (out.status === "verified") {
      if (!(await ledger.advanceJournal(entry.id, ["needs_review", "verified"], "restored", { restoredBy: restoreEntry.id, source: input.source }))) {
        await ledger.setFrozen(true, `journal ${entry.id} changed while it was being restored`);
        return { status: "needs_review", reason: `journal ${entry.id} changed during the restore; frozen for review`, journalId: restoreEntry.id, writes };
      }
      await ledger.setBindingState(entry.hevyId, "needs_review", `restored to the ${input.source} backup by an operator; review before syncing again`);
      return { status: "restored", reason: null, journalId: restoreEntry.id, writes };
    }
    return { status: out.status as StrictRecoveryResult["status"], reason: out.reason, journalId: restoreEntry.id, writes };
  }
}

/** Operator closes a reviewed entry. Local only. */
export async function resolveStrictJournal(ledger: StrictLedger, journalId: string, note: string): Promise<boolean> {
  return ledger.advanceJournal(journalId, ["needs_review"], "resolved", { resolution: note.slice(0, 500), resolvedAt: new Date().toISOString() });
}
