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
  strict?: { status?: unknown; reason?: unknown; garminUnavailable?: unknown; activityId?: unknown; needPerson?: number; plan?: StrictPlanView | null } | null;
}

export type Confirmable = { planSha256: string } | { refusal: string } | { legacy: true };

const PLAN_SHA256 = /^[0-9a-f]{64}$/;

const STATUS_TEXT: Record<string, string> = {
  pending: "the watch activity is not there yet",
  needs_review: "this workout needs a person",
  already_synced: "already merged and verified",
  none: "nothing to merge",
  blocked: "live writes are blocked right now",
  failed: "the merge failed",
  uncertain: "the result of the write is unknown",
};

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
  const why = strict.garminUnavailable ? "Garmin could not be read" : STATUS_TEXT[String(strict.status)] ?? "nothing to merge";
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
  return notDone(p.strict, (why) => `Not merged: ${why}.`);
}
