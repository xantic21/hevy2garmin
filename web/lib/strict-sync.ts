/**
 * Binds the strict in-place engine to this app: Postgres ledgers, the
 * dashboard's Garmin client (behind the process firewall), the Hevy fetch,
 * the sync window and the user's mappings and timing.
 *
 * Every route that syncs goes through `runStrictSync` in strict mode. The
 * legacy engine (`./sync-one`) is never reached from a strict deployment.
 */
import { saveConfigKey } from "./config";
import {
  installStrictGarminFirewall,
  isStrictFirewallInstalled,
  listStrictCandidates,
  reconcileStrictJournal,
  resolveStrictJournal,
  restoreStrictBackup,
  strictGarminPort,
  strictInPlaceSync,
  strictWriteBlock,
  firewallStats,
  firewallSelfTest,
  strictHardStopActive,
  strictFirstSyncVerified,
  STRICT_FIRST_SYNC_REQUIRED,
  auditDuplicates,
  gatherActivities,
  STRICT_LISTING_LIMIT,
  type StrictSyncOptions,
  type StrictSyncResult,
  type StrictTrigger,
  type RateLimitOptions,
} from "hevy2garmin";
import type { GarminClient } from "garmin-auth";
import { vaultStatus } from "./credential-vault";
import { installStagingTransport } from "./staging-simulator";
import { getGarminClient } from "./garmin-upload";
import { fetchAllWorkouts, fetchAllWorkoutsReadOnly, type HevyWorkout } from "./hevy-sync";
import type { Sql } from "./pending-store";
import { postgresSyncStore } from "./sync-store";
import { loadCustomMappings, loadSyncSettings, loadSyncStartDate } from "./sync-settings";
import { readWeightUnit } from "./weight-unit-settings";
import { parseStartDate, withinSyncWindow } from "./sync-window";
import { postgresStrictLedger, strictSchemaReady } from "./strict-ledger-store";
import { strictAutomaticEnabled, strictModeActive } from "./strict-mode";

/**
 * Install the Garmin firewall if strict mode is on. Called at server start
 * (instrumentation.ts) AND before any Garmin client is built, so a runtime
 * that skips instrumentation (a test, a script) is still guarded.
 */
export function ensureStrictFirewall(): boolean {
  if (!strictModeActive()) return false;
  // Synthetic staging: what the firewall allows goes to the in-process simulator, never the network.
  installStagingTransport();
  if (!isStrictFirewallInstalled(globalThis)) installStrictGarminFirewall(globalThis);
  return true;
}

export interface StrictRouteOptions {
  dryRun: boolean;
  trigger: StrictTrigger;
  targetHevyId?: string;
  excludeHevyIds?: string[];
  resync?: boolean;
  /** The previewed plan; a live run with a different plan writes nothing. */
  expectPlanSha256?: string;
  /** Test seams. `stopBefore`: the history is only needed back to this date. */
  fetchWorkouts?: (stopBefore?: Date | null) => Promise<HevyWorkout[]>;
  garminClientFactory?: () => Promise<GarminClient>;
  /** Test seam: production waits STRICT_VERIFY_DELAY_MS before read-back and paces Garmin calls. */
  timing?: { verifyDelayMs?: number; rateLimit?: RateLimitOptions };
}

/**
 * Garmin pacing and backoff inside a route. The engine's default backoff budget
 * (90 s) is sized for a 300 s function, but these routes stop at 60 s: a
 * rate-limited call there outlived the function, and a run cut off after its
 * write leaves the deployment blocked until someone reconciles it. With this
 * budget a rate limit ends the call with an error the engine records instead.
 */
export const STRICT_ROUTE_RATE_LIMIT: RateLimitOptions = { maxTotalWaitMs: 15_000 };

/**
 * A live run must have the Hevy history this soon after it starts, or it ends
 * without writing: a write begun later could be cut off by the 60 s function
 * limit, which leaves the deployment blocked until someone reconciles it.
 */
export const STRICT_HEVY_LIST_DEADLINE_MS = 40_000;

/**
 * The Hevy workout list, read at most once per request. A request that tries
 * several candidates ("Sync all", the automatic run) used to read the whole
 * Hevy history again for every candidate, at a second per page. Only Garmin is
 * ever written, so the list cannot change under the request; the ledger, which
 * does, is read fresh by every run.
 */
export function hevyWorkoutsOnce(
  o: Pick<StrictRouteOptions, "fetchWorkouts" | "dryRun">,
): (stopBefore?: Date | null) => Promise<HevyWorkout[]> {
  // A dry run reads Hevy without recording the key's status: no sync bookkeeping.
  const until = Date.now() + STRICT_HEVY_LIST_DEADLINE_MS; // counted from the start of the run
  const fetch =
    o.fetchWorkouts ??
    ((stopBefore?: Date | null) =>
      o.dryRun ? fetchAllWorkoutsReadOnly(undefined, { stopBefore }) : fetchAllWorkouts(undefined, { until, stopBefore }));
  // Kept per boundary: a list paged back to a start date never answers a caller that needs all of it.
  const once = new Map<number | null, Promise<HevyWorkout[]>>();
  return (stopBefore) => {
    const key = stopBefore?.getTime() ?? null;
    let list = once.get(key);
    if (!list) once.set(key, (list = fetch(stopBefore ?? null)));
    return list;
  };
}

/**
 * `start`: the parsed sync start date when the caller already read it (one read
 * per run); undefined = read it here, for callers without a go-live check.
 */
function deps(sql: Sql, o: Pick<StrictRouteOptions, "fetchWorkouts" | "garminClientFactory" | "resync" | "timing" | "dryRun">, start?: Date | null) {
  const clientFactory = o.garminClientFactory ?? (() => getGarminClient());
  const fetch = hevyWorkoutsOnce(o);
  // The workouts Hevy listed for this run, so a live run can keep the name of the one it acted on.
  const seen: HevyWorkout[] = [];
  return {
    seen,
    ledger: postgresStrictLedger(sql),
    legacy: postgresSyncStore(sql),
    garmin: async () => {
      ensureStrictFirewall();
      return strictGarminPort(await clientFactory(), o.timing?.rateLimit ?? STRICT_ROUTE_RATE_LIMIT);
    },
    fetchWorkouts: async () => {
      // The sync window chooses candidates; a resync addresses a workout by id.
      // It is read first, so the Hevy history is paged only back to it.
      const window = o.resync ? null : start !== undefined ? start : await configuredStartDate(sql);
      const all = await fetch(window);
      seen.push(...all);
      return withinSyncWindow(all, window) as never;
    },
  };
}

/** The user's mapping, timing and description choices, in strict-engine terms. */
async function strictOptions(sql: Sql): Promise<Pick<StrictSyncOptions, "customMappings" | "timing" | "metadata">> {
  const [settings, custom, weightUnit] = await Promise.all([loadSyncSettings(sql, true), loadCustomMappings(sql, true), readWeightUnit(sql)]);
  return {
    customMappings: Object.keys(custom).length ? custom : undefined,
    timing: settings.merge.timing,
    metadata: { rename: true, description: settings.descriptionEnabled, weightUnit },
  };
}

/**
 * The deployment-level stop switch: H2G_STRICT_STOP=1 blocks every live strict
 * write regardless of the database (which may be the thing that is broken).
 * The DB stop switch (strict_control) is the operator's in-app equivalent.
 */
export function strictEnvStop(env: Record<string, string | undefined> = process.env): boolean {
  // The engine's definition, so the route check and the network boundary agree.
  return strictHardStopActive(env);
}

function blockedResult(o: StrictRouteOptions, reason: string): StrictSyncResult {
  return {
    status: "blocked",
    reason,
    trigger: o.trigger,
    dryRun: o.dryRun,
    hevyId: o.targetHevyId ?? null,
    title: null,
    activityId: null,
    journalIds: [],
    writes: 0,
    plan: null,
    issues: [],
  };
}

/** Live triggers that never run without an explicit sync start date. */
const START_DATE_GATED: ReadonlySet<StrictTrigger> = new Set(["batch", "cron", "webhook"]);
export const STRICT_START_DATE_REQUIRED = "set a sync start date in Settings first: automatic and batch syncs never sweep the whole history";
export const STRICT_BATCH_AUTOMATIC_REQUIRED = "batch sync stays off until the owner enables automatic sync (H2G_STRICT_AUTOMATIC)";
export const STRICT_MANUAL_TARGET_REQUIRED = "a live manual sync names its workout: preview that workout, then confirm it";
export const STRICT_MANUAL_PLAN_REQUIRED = "a live manual sync needs the plan from its preview: preview the workout, then confirm it";
const PLAN_SHA256 = /^[0-9a-f]{64}$/;

/** The configured sync start date, parsed; null when none or unparseable. */
async function configuredStartDate(sql: Sql): Promise<Date | null> {
  return parseStartDate(await loadSyncStartDate(sql).catch(() => null));
}

export async function runStrictSync(sql: Sql, o: StrictRouteOptions): Promise<StrictSyncResult> {
  ensureStrictFirewall();
  if (!o.dryRun && strictEnvStop()) {
    return blockedResult(o, "H2G_STRICT_STOP is set: live strict writes are stopped for this deployment");
  }
  // A live manual sync writes exactly what its preview showed: one named workout
  // and the preview's plan hash (the engine refuses a different plan, G26).
  // So does EVERY live run that names a workout or is a resync, whatever its
  // trigger. Checked before any IO. Only the untargeted "Sync all", cron and
  // webhook go without a plan, under their own gates.
  const targeted = Boolean(o.targetHevyId) || Boolean(o.resync);
  if (!o.dryRun && (o.trigger === "manual" || targeted)) {
    if (!o.targetHevyId) return blockedResult(o, STRICT_MANUAL_TARGET_REQUIRED);
    if (!PLAN_SHA256.test(o.expectPlanSha256 ?? "")) return blockedResult(o, STRICT_MANUAL_PLAN_REQUIRED);
  }
  // Read once per run: the go-live check and the sync window use the same value.
  const startDate = await configuredStartDate(sql);
  // Go-live order for a live "Sync all" or automatic run: first a manual sync
  // merged and verified (the engine checks this again), then a deliberately
  // chosen start date, so it never sweeps the whole Hevy history, then the
  // owner's automatic enable: until then only single manual syncs run (a
  // legacy database may already hold an old start date). An automatic run the
  // owner has not enabled keeps the engine's own refusal (423 locked). All of
  // it before Hevy or Garmin is touched.
  const automaticOff = (o.trigger === "cron" || o.trigger === "webhook") && !strictAutomaticEnabled();
  if (!o.dryRun && START_DATE_GATED.has(o.trigger) && !automaticOff) {
    if (!(await strictFirstSyncVerified(postgresStrictLedger(sql)).catch(() => false))) return blockedResult(o, STRICT_FIRST_SYNC_REQUIRED);
    if (!startDate) return blockedResult(o, STRICT_START_DATE_REQUIRED);
    if (o.trigger === "batch" && !strictAutomaticEnabled()) return blockedResult(o, STRICT_BATCH_AUTOMATIC_REQUIRED);
  }
  if (!o.dryRun) {
    const schema = await strictSchemaReady(sql);
    if (!schema.ready) {
      return {
        status: "blocked",
        reason: `strict ledger schema is incomplete (${schema.missing.join(", ")}); live writes stay off`,
        trigger: o.trigger,
        dryRun: false,
        hevyId: o.targetHevyId ?? null,
        title: null,
        activityId: null,
        journalIds: [],
        writes: 0,
        plan: null,
        issues: [],
      };
    }
  }
  const d = deps(sql, o, startDate);
  const done = await strictInPlaceSync(d, {
    ...(await strictOptions(sql)),
    dryRun: o.dryRun,
    trigger: o.trigger,
    automaticEnabled: strictAutomaticEnabled(),
    targetHevyId: o.targetHevyId,
    excludeHevyIds: o.excludeHevyIds,
    resync: o.resync,
    ...(o.expectPlanSha256 !== undefined ? { expectPlanSha256: o.expectPlanSha256 } : {}),
    ...(o.timing?.verifyDelayMs !== undefined ? { verifyDelayMs: o.timing.verifyDelayMs } : {}),
  });
  if (!o.dryRun && done.hevyId) await rememberName(sql, d.seen, done.hevyId);
  return done;
}

const nameKey = (hevyId: string) => `strict_workout:${hevyId}`;

/**
 * Title and start time of a workout a live run acted on, so the panel can name
 * it later (audit H-09). Never a reason for a sync to fail.
 */
async function rememberName(sql: Sql, seen: HevyWorkout[], hevyId: string): Promise<void> {
  const w = seen.find((x) => String(x.id) === hevyId) as { title?: unknown; start_time?: unknown } | undefined;
  if (!w) return;
  const value = { title: typeof w.title === "string" ? w.title : null, startTime: typeof w.start_time === "string" ? w.start_time : null };
  try {
    await saveConfigKey(sql, nameKey(hevyId), value);
  } catch (err) {
    console.warn(`[strict] the workout's name was not kept: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function strictCandidates(sql: Sql, o: Pick<StrictRouteOptions, "fetchWorkouts"> = {}) {
  return listStrictCandidates(deps(sql, { ...o, dryRun: true }));
}

/** How many workouts wait for a person: the entries the dashboard lists under that heading. */
export async function strictNeedPerson(sql: Sql): Promise<number> {
  return (await postgresStrictLedger(sql).listBindings()).filter((b) => b.state !== "verified").length;
}

export const RECENT_MERGES = 10;

/**
 * The latest verified merges with the journal entry of their sets write: the
 * one a restore of the original backup and the evidence bundle start from.
 */
async function recentMerges(ledger: ReturnType<typeof postgresStrictLedger>, bindings: Awaited<ReturnType<ReturnType<typeof postgresStrictLedger>["listBindings"]>>) {
  // Verified merges, and merges an operator restored to the original (the binding
  // then needs review), so the evidence of the restore stays one click away.
  const candidates = bindings
    .filter((b) => b.state === "verified" || b.state === "needs_review")
    .sort((x, y) => (x.updatedAt < y.updatedAt ? 1 : x.updatedAt > y.updatedAt ? -1 : 0));
  const out: Array<{ hevyId: string; activityId: number; journalId: string; updatedAt: string; restoredToOriginal: boolean }> = [];
  for (const b of candidates) {
    if (out.length >= RECENT_MERGES) break;
    const journal = (await ledger.listJournalForActivity(b.garminActivityId)).filter((e) => e.hevyId === b.hevyId);
    const sets = [...journal].reverse().find((e) => e.step === "exercise_sets" && (e.phase === "verified" || e.phase === "restored"));
    if (!sets) continue;
    const restore = [...journal].reverse().find((e) => e.step === "restore");
    const restoredToOriginal = restore?.phase === "verified" && restore.detail?.source === "original";
    if (b.state === "needs_review" && !restoredToOriginal) continue; // a review case, listed under "needs a person"
    out.push({ hevyId: b.hevyId, activityId: b.garminActivityId, journalId: sets.id, updatedAt: b.updatedAt, restoredToOriginal });
  }
  return out;
}

/** Everything the dashboard shows about strict mode. Read-only. */
export async function strictStatus(sql: Sql) {
  const ledger = postgresStrictLedger(sql);
  const [schema, block, control, open, bindings, credentials, startDate, firstSyncVerified] = await Promise.all([
    strictSchemaReady(sql),
    strictWriteBlock(ledger).catch((e: Error) => ({ blocked: true, reason: e.message })),
    ledger.getControl().catch(() => ({ frozen: false, reason: null, updatedAt: null })),
    ledger.listOpenJournal().catch(() => []),
    ledger.listBindings().catch(() => []),
    vaultStatus(sql),
    loadSyncStartDate(sql).catch(() => null),
    strictFirstSyncVerified(ledger).catch(() => false),
  ]);
  const counts = { claimed: 0, verified: 0, needs_review: 0 } as Record<string, number>;
  for (const b of bindings) counts[b.state] = (counts[b.state] ?? 0) + 1;
  const merges = await recentMerges(ledger, bindings).catch(() => []);
  // Audit H-09: the lists name a workout by its title; the ids stay in the details.
  const named = [...new Set([...open.map((e) => e.hevyId), ...bindings.filter((b) => b.state !== "verified").map((b) => b.hevyId), ...merges.map((m) => m.hevyId)])];
  const rows = named.length
    ? await Promise.resolve(sql`SELECT hevy_id, title FROM synced_workouts WHERE hevy_id = ANY(${named}::text[])`).catch(() => [])
    : [];
  const titles = new Map((rows as Array<{ hevy_id: string; title: string | null }>).map((r) => [r.hevy_id, r.title]));
  const kept = named.length
    ? await Promise.resolve(sql`SELECT key, value FROM app_cache WHERE key = ANY(${named.map(nameKey)}::text[])`).catch(() => [])
    : [];
  const names = new Map((kept as Array<{ key: string; value: { title?: string | null; startTime?: string | null } | null }>).map((r) => [r.key, r.value]));
  const titleOf = (hevyId: string, intended?: unknown) =>
    titles.get(hevyId) || names.get(nameKey(hevyId))?.title || (intended as { activityName?: string } | null)?.activityName || null;
  const startOf = (hevyId: string) => names.get(nameKey(hevyId))?.startTime ?? null;
  return {
    mode: "strict_inplace" as const,
    automaticEnabled: strictAutomaticEnabled(),
    envStop: strictEnvStop(),
    // Enforcement, proven by a network-free self-test against the live global
    // fetch (not just a marker, which a later wrapper such as Next's would hide).
    firewall: { installed: await firewallSelfTest(globalThis), outermost: isStrictFirewallInstalled(globalThis), ...firewallStats() },
    schema,
    writeBlock: block,
    control,
    // Counts only: whether every stored credential is sealed with the current key.
    credentials,
    openJournal: open.map((e) => ({
      id: e.id,
      hevyId: e.hevyId,
      title: titleOf(e.hevyId, e.intended),
      startTime: startOf(e.hevyId),
      activityId: e.garminActivityId,
      step: e.step,
      phase: e.phase,
      updatedAt: e.updatedAt,
      detail: e.detail,
    })),
    bindings: counts,
    // Go-live state: batch and automatic runs need a verified manual sync and a start date.
    firstSyncVerified,
    syncStartDate: parseStartDate(startDate) ? startDate : null,
    // The latest verified merges, each undoable from the dashboard (restore of its original backup).
    recentMerges: merges.map((m) => ({ ...m, title: titleOf(m.hevyId), startTime: startOf(m.hevyId) })),
    reviewBindings: bindings
      .filter((b) => b.state !== "verified")
      .map((b) => ({ hevyId: b.hevyId, title: titleOf(b.hevyId), startTime: startOf(b.hevyId), updatedAt: b.updatedAt, activityId: b.garminActivityId, state: b.state, lastError: b.lastError })),
  };
}

function recoveryDeps(sql: Sql, garminClientFactory?: () => Promise<GarminClient>, rateLimit?: RateLimitOptions) {
  return {
    ledger: postgresStrictLedger(sql),
    garmin: async () => {
      ensureStrictFirewall();
      return strictGarminPort(await (garminClientFactory ?? (() => getGarminClient()))(), rateLimit ?? STRICT_ROUTE_RATE_LIMIT);
    },
  };
}

export async function strictReconcile(sql: Sql, journalId: string, f?: () => Promise<GarminClient>, rateLimit?: RateLimitOptions) {
  return reconcileStrictJournal(recoveryDeps(sql, f, rateLimit), journalId);
}

/**
 * Controlled recovery. The DATABASE stop switch does not block it (recovering
 * a frozen deployment is its purpose); H2G_STRICT_STOP does, here and again at
 * the network boundary.
 */
export async function strictRestore(
  sql: Sql,
  input: { journalId: string; source: "pre_write" | "original"; confirm: boolean },
  f?: () => Promise<GarminClient>,
  timing?: { verifyDelayMs?: number; rateLimit?: RateLimitOptions },
) {
  if (strictEnvStop()) {
    return { status: "refused" as const, reason: "H2G_STRICT_STOP is set: every Garmin write is refused, restores included", journalId: input.journalId, writes: 0 };
  }
  ensureStrictFirewall();
  return restoreStrictBackup(recoveryDeps(sql, f, timing?.rateLimit), input, {
    verifyDelayMs: timing?.verifyDelayMs,
  });
}

export async function strictResolve(sql: Sql, journalId: string, note: string): Promise<boolean> {
  return resolveStrictJournal(postgresStrictLedger(sql), journalId, note);
}

export const strictSetFrozen = (sql: Sql, frozen: boolean, reason: string | null) =>
  postgresStrictLedger(sql).setFrozen(frozen, reason);

/**
 * The read-only historical duplicate audit (contract item 6) over the last
 * `days` days. Reads Hevy, Garmin (paged by date, truncation reported) and
 * both ledgers; writes nothing anywhere.
 */
export async function strictDuplicateAudit(
  sql: Sql,
  days: number,
  o: { fetchWorkouts?: () => Promise<HevyWorkout[]>; garminClientFactory?: () => Promise<GarminClient>; now?: Date; rateLimit?: RateLimitOptions } = {},
) {
  ensureStrictFirewall();
  const now = o.now ?? new Date();
  const span = Math.max(1, Math.min(365, Math.floor(days)));
  const start = new Date(now.getTime() - span * 86_400_000).toISOString().slice(0, 10);
  const end = now.toISOString().slice(0, 10);
  const port = strictGarminPort(await (o.garminClientFactory ?? (() => getGarminClient()))(), o.rateLimit ?? STRICT_ROUTE_RATE_LIMIT);
  const [all, ledgerRows, bindings] = await Promise.all([
    (o.fetchWorkouts ?? (() => fetchAllWorkoutsReadOnly()))(),
    sql`SELECT hevy_id, garmin_activity_id, sync_method, status FROM synced_workouts`.catch(() => []),
    postgresStrictLedger(sql).listBindings().catch(() => []),
  ]);
  const workouts = (all as Array<Record<string, unknown>>)
    .filter((w) => String(w.start_time ?? "").slice(0, 10) >= start)
    .map((w) => ({ id: String(w.id), title: (w.title as string | null) ?? null, start_time: (w.start_time as string | null) ?? null, end_time: (w.end_time as string | null) ?? null }));
  const { activities, truncatedDays } = await gatherActivities(
    (s, e) => port.activitiesByDate(s, e) as never,
    { start, end },
    STRICT_LISTING_LIMIT,
  );
  return auditDuplicates({
    window: { start, end },
    workouts,
    activities,
    ledger: (ledgerRows as Array<Record<string, unknown>>).map((r) => ({
      hevyId: String(r.hevy_id),
      garminActivityId: r.garmin_activity_id == null ? null : String(r.garmin_activity_id),
      syncMethod: (r.sync_method as string | null) ?? null,
      status: (r.status as string | null) ?? null,
    })),
    bindings,
    truncatedDays,
    now,
  });
}
