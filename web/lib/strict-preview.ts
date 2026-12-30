/**
 * What a strict preview lets the dashboard confirm (audit R4). Pure; used by the
 * candidates list and the workout row, so neither makes a live call that the
 * server would refuse for want of a plan.
 *
 *  - strict mode, a plan:     the live call confirms exactly this plan hash;
 *  - strict mode, no plan:    nothing to confirm; the preview's own reason is shown;
 *  - upstream (legacy) mode:  no plan binding exists there; the old flow stays.
 *
 * A failed preview (HTTP error) is never confirmable, and a caller that knows it
 * runs in strict mode passes `strict: true`, so an answer without the `strict`
 * field (an error page, a non-JSON body) is a refusal, not "legacy".
 */
import type { StrictReasonCode } from "hevy2garmin";

export interface StrictPlanView {
  activityId?: unknown;
  activeSets?: unknown;
  setsAlreadyApplied?: unknown;
  rename?: unknown;
  descriptionChange?: unknown;
  timingSource?: unknown;
}

export interface PreviewLike {
  planSha256?: unknown;
  error?: unknown;
  strict?: { status?: unknown; reason?: unknown; code?: unknown; writes?: unknown; activityId?: unknown; needPerson?: number; plan?: StrictPlanView | null } | null;
}

export type Confirmable = { planSha256: string } | { refusal: string } | { legacy: true };

const PLAN_SHA256 = /^[0-9a-f]{64}$/;

const STATUS_TEXT: Record<string, string> = {
  pending: "it has to wait",
  needs_review: "this workout needs a person",
  already_synced: "already merged and verified",
  none: "nothing to merge",
  blocked: "it was refused",
  failed: "the merge failed",
  uncertain: "the result of the write is unknown",
};

/**
 * Why a run was refused or waits, by the engine's code: what is so, and what
 * comes next (audit N33). The Record makes a new code a compile error here.
 */
const CODE_TEXT: Record<StrictReasonCode, string> = {
  stopped: "all writes are stopped; lift the stop first",
  server_stop: "writing is switched off on this server",
  open_write: "an earlier write is not verified yet; check it first",
  not_released: "this sync is still locked; the details name the open step",
  not_ready: "the database is not ready for writing; the details say what is missing",
  preview_needed: "it needs a preview first; preview the workout, then confirm it",
  plan_changed: "something changed after the preview, so nothing was written; preview the workout again",
  busy: "another run may still be working on this workout; try again in a few minutes",
  changed_meanwhile: "the workout or its activity changed during the sync, so nothing was written; try again",
  legacy_pending: "an old upload of this workout is still open and is never sent from here; check in Garmin Connect whether its activity exists",
  partly_written: "the sets are on Garmin and verified, the name and description are not; preview the workout again and confirm it",
  not_recorded: "it is on Garmin and verified, but not recorded here yet; preview the workout again and confirm it",
  not_finished: "the Hevy workout has not finished yet",
  no_activity: "the watch activity is not there yet",
  activity_gone: "Garmin no longer lists the watch activity of this workout; check it in Garmin Connect",
  garmin_unreadable: "Garmin could not be read; try again later",
};
const isCode = (code: unknown): code is StrictReasonCode => typeof code === "string" && Object.hasOwn(CODE_TEXT, code);

/** Something was written, so "Not merged" or "Stopped" alone would be wrong. */
const LEAD: Partial<Record<StrictReasonCode, string>> = { partly_written: "Partly merged", not_recorded: "Merged, not finished" };

/** Why the sync loop ended, as a sentence; null when the answer has no code. */
export const stoppedLine = (code: unknown): string | null => (isCode(code) ? `${LEAD[code] ?? "Stopped"}: ${CODE_TEXT[code]}.` : null);

const errorOf = (p: PreviewLike | null | undefined): string | null => (typeof p?.error === "string" && p.error.trim() ? p.error.trim() : null);

/** Whether this preview may be confirmed, and with which plan. */
export function confirmablePlan(p: PreviewLike | null | undefined, opts: { strict?: boolean; ok?: boolean } = {}): Confirmable {
  if (opts.ok === false) return { refusal: `The preview failed: ${errorOf(p) ?? "no answer from the server"}.` };
  if (!p || !p.strict) {
    if (opts.strict) return { refusal: `Nothing to confirm: the preview gave no strict answer${errorOf(p) ? ` (${errorOf(p)})` : ""}.` };
    return { legacy: true };
  }
  if (typeof p.planSha256 === "string" && PLAN_SHA256.test(p.planSha256) && p.strict.status === "dry_run") return { planSha256: p.planSha256 };
  const reason = typeof p.strict.reason === "string" && p.strict.reason.trim() ? p.strict.reason : STATUS_TEXT[String(p.strict.status)] ?? "nothing to merge";
  return { refusal: `Nothing to confirm: ${reason}.` };
}

/** What a strict answer says on the main line, and the engine's own reason, which is shown folded (audit H-09). */
export interface StrictLine {
  text: string;
  detail: string | null;
}

function notDone(strict: NonNullable<PreviewLike["strict"]>, say: (why: string) => string): StrictLine {
  const why = isCode(strict.code) ? CODE_TEXT[strict.code] : STATUS_TEXT[String(strict.status)] ?? "nothing to merge";
  return { text: say(why), detail: typeof strict.reason === "string" && strict.reason.trim() ? strict.reason : null };
}

/** A strict preview: the target activity and what would be written, or why not. Null outside strict mode. */
export function previewLine(p: PreviewLike | null | undefined): StrictLine | null {
  if (!p || !p.strict) return null;
  if ("refusal" in confirmablePlan(p)) return notDone(p.strict, (why) => `Nothing to confirm: ${why}.`);
  const plan = p.strict.plan ?? {};
  const parts = [
    plan.setsAlreadyApplied ? "sets already on Garmin" : `${Number(plan.activeSets ?? 0)} sets`,
    `into Garmin activity ${String(plan.activityId ?? p.strict.activityId ?? "?")}`,
    plan.timingSource === "synthesized" ? "set timing synthesized" : null,
    typeof plan.rename === "string" && plan.rename ? `rename to “${plan.rename}”` : null,
    plan.descriptionChange ? "description updated" : null,
  ].filter(Boolean);
  return { text: `Would merge ${parts.join("\u00a0· ")}.`, detail: null };
}

/** A strict LIVE answer: merged, or why not. Null outside strict mode. */
export function outcomeLine(p: PreviewLike | null | undefined): StrictLine | null {
  if (!p || !p.strict) return null;
  if (p.strict.status === "synced") return { text: `Merged and verified into Garmin activity ${String(p.strict.activityId ?? "?")}.`, detail: null };
  // Something was sent, and it is not known, or not as planned, what is on Garmin now (audit N39).
  const unclear = p.strict.status === "uncertain" || (p.strict.status === "needs_review" && Number(p.strict.writes) > 0);
  const lead = (isCode(p.strict.code) && LEAD[p.strict.code]) || (unclear ? "Unclear" : "Not merged");
  return notDone(p.strict, (why) => `${lead}: ${why}.`);
}

/** Whether a live answer leaves nothing to do for its workout. Any other one is worth a second look at the same workout. */
export const isMerged = (p: PreviewLike): boolean => p.strict?.status === "synced" || p.strict?.status === "already_synced";
