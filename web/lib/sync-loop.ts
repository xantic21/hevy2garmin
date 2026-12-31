/**
 * Pure reducer for the dashboard live sync loop — ports the Python syncNow()
 * client loop over /api/sync-one. Kept free of fetch/DOM so it can be unit
 * tested exhaustively; the SyncLoop component drives it.
 *
 * Each step feeds the HTTP status + the SyncOneResult of one /api/sync-one call
 * and returns the next state plus whether the loop should continue. The loop
 * terminates on: nothing-left (status "none"), unauthorized (401), a busy claim
 * (dedupDecision "claim_lost"), any error, or a caught network failure.
 */

export interface SyncOneLike {
  status?: "synced" | "skipped" | "deferred" | "dry_run" | "none" | "error";
  remaining?: number;
  dedupDecision?: string;
  workout?: { title?: string | null } | null;
  garminActivityId?: number | null;
  error?: string | null;
  /** Strict mode attaches the engine's result; it gives no count of what is left. */
  strict?: { status?: string; reason?: string | null; code?: string; writes?: number; incomplete?: boolean; needPerson?: number } | null;
  passedOver?: Array<{ strict?: { status?: string; reason?: string | null; writes?: number } | null }>;
}

/** Why a strict run ended without being caught up. */
export interface LoopStop {
  kind: "failed" | "uncertain" | "needs_review" | "blocked" | "pending" | "incomplete" | "passed_over";
  reason: string | null;
  /** The engine's code for a refusal, a wait or a half-finished merge: it says more than the kind (audits N33, N39). */
  code?: string;
  passed: number;
  /** Workouts left out because an earlier write needs a person. */
  needPerson?: number;
}

export type ErrorKind = "consent" | "hevy_key" | "garmin_auth" | "generic" | "unauthorized";

export interface LoopState {
  started: boolean;
  total: number;
  synced: number;
  skipped: number;
  remaining: number;
  currentTitle: string | null;
  done: boolean;
  message: string | null;
  errorKind: ErrorKind | null;
  stop: LoopStop | null;
}

export const initialLoopState: LoopState = {
  started: false,
  total: 0,
  synced: 0,
  skipped: 0,
  remaining: 0,
  currentTitle: null,
  done: false,
  message: null,
  errorKind: null,
  stop: null,
};

/** Classify an /api/sync-one error string into an actionable branch. */
export function classifyError(error: string): ErrorKind {
  if (/consent|upload consent/i.test(error)) return "consent";
  if (/Hevy API key/i.test(error)) return "hevy_key";
  if (/login failed|\bauth\b|oauth|\btoken\b/i.test(error)) return "garmin_auth";
  return "generic";
}

/** Percent complete (0–100) for the progress bar. */
export function loopPercent(s: LoopState): number {
  if (!s.total) return 0;
  return Math.min(100, Math.round(((s.synced + s.skipped) / s.total) * 100));
}

export interface StepInput {
  httpStatus: number;
  result: SyncOneLike;
}

export interface StepOutput {
  state: LoopState;
  cont: boolean;
}

/** Advance the loop one iteration. */
export function stepLoop(prev: LoopState, input: StepInput): StepOutput {
  const { httpStatus, result } = input;
  const s = { ...prev };

  // Unauthorized live sync → stop and prompt to sign in.
  if (httpStatus === 401) {
    return { state: { ...s, done: true, errorKind: "unauthorized", message: "Sign in to sync." }, cont: false };
  }
  // Any non-OK HTTP → stop with the server message.
  if (httpStatus >= 400) {
    return {
      state: { ...s, done: true, errorKind: "generic", message: result.error ?? `Sync failed (${httpStatus}).` },
      cont: false,
    };
  }

  if (result.strict) return stepStrict(s, result);

  const status = result.status;
  const remaining = typeof result.remaining === "number" ? result.remaining : s.remaining;

  if (status === "error") {
    const kind = classifyError(result.error ?? "");
    return { state: { ...s, done: true, errorKind: kind, message: result.error ?? "Sync error." }, cont: false };
  }
  if (result.dedupDecision === "claim_lost") {
    return { state: { ...s, done: true, message: "Another sync is already running." }, cont: false };
  }
  if (status === "none") {
    return { state: { ...s, remaining: 0, done: true, message: "All caught up." }, cont: false };
  }

  if (status === "synced") {
    s.synced += 1;
    s.currentTitle = result.workout?.title ?? s.currentTitle;
  } else if (status === "skipped" || status === "deferred") {
    s.skipped += 1;
    s.currentTitle = result.workout?.title ?? s.currentTitle;
  }
  // Seed the total from the first productive iteration (done + remaining).
  if (!s.started && (status === "synced" || status === "skipped" || status === "deferred")) {
    s.started = true;
    s.total = s.synced + s.skipped + remaining;
  }
  s.remaining = remaining;

  // Keep going while work remains; otherwise finish.
  if (remaining > 0) return { state: s, cont: true };
  return { state: { ...s, done: true, message: "All caught up." }, cont: false };
}

/** One strict answer. Only a clean "nothing to do" is "all caught up". */
function stepStrict(s: LoopState, result: SyncOneLike): StepOutput {
  const engine = result.strict?.status ?? "";
  const reason = result.strict?.reason ?? result.error ?? null;
  const passed = result.passedOver ?? [];
  // A write that now needs review blocks further writes, also when a later candidate answered.
  // It is the cause of the stop, so it does not count as passed over.
  const written = passed.find((p) => p.strict?.status === "needs_review" && (p.strict.writes ?? 0) > 0);
  const end = (kind: LoopStop["kind"], why: string | null): StepOutput => ({
    state: {
      ...s,
      done: true,
      stop: { kind, reason: why, passed: passed.filter((p) => p !== written).length, ...(kind === engine && result.strict?.code ? { code: result.strict.code } : {}) },
      errorKind: kind === "pending" || kind === "incomplete" || kind === "passed_over" ? null : "generic",
      message: why,
    },
    cont: false,
  });
  if (engine === "synced" || engine === "already_synced") {
    if (engine === "synced") s.synced += 1;
    else s.skipped += 1;
    s.started = true;
    s.currentTitle = result.workout?.title ?? s.currentTitle;
  }
  if (written) return end("needs_review", written.strict?.reason ?? null);
  if (engine === "synced" || engine === "already_synced") return { state: s, cont: true };
  if (engine === "none") {
    if (result.strict?.incomplete) return end("incomplete", reason);
    const needPerson = result.strict?.needPerson ?? 0;
    if (passed.length || needPerson) {
      const { state } = end("passed_over", null);
      return { state: { ...state, stop: { ...state.stop!, ...(needPerson ? { needPerson } : {}) } }, cont: false };
    }
    return { state: { ...s, done: true, message: "All caught up." }, cont: false };
  }
  const known = ["failed", "uncertain", "needs_review", "blocked", "pending"] as const;
  return end(known.find((k) => k === engine) ?? "failed", reason);
}

/** Human message for an error kind (with an actionable hint). */
export function errorHint(kind: ErrorKind): string {
  switch (kind) {
    case "consent":
      return "Garmin needs upload consent. Enable third-party uploads in your Garmin Connect settings, then retry.";
    case "hevy_key":
      return "Your Hevy API key looks expired. Update it on Setup, then retry.";
    case "garmin_auth":
      return "Garmin sign-in expired. Reconnect Garmin on Setup, then retry.";
    case "unauthorized":
      return "Sign in to run a sync.";
    default:
      return "Something went wrong during the sync.";
  }
}

/**
 * What the panel says when a run stops on an error. The three known kinds have
 * a hint that tells the user what to do, so the raw text adds nothing. The
 * generic kind has no such hint, and the server message is the only clue to
 * what failed, so it stays (#715).
 */
export function errorText(kind: ErrorKind, message: string | null): string {
  const hint = errorHint(kind);
  if (kind !== "generic" || !message) return hint;
  return `${hint} ${message}`;
}
