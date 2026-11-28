/**
 * What a strict preview lets the dashboard confirm (audit R4). Pure; used by the
 * candidates list and the workout row, so neither makes a live call that the
 * server would refuse for want of a plan.
 *
 *  - strict mode, a plan:     the live call confirms exactly this plan hash;
 *  - strict mode, no plan:    nothing to confirm; the preview's own reason is shown;
 *  - upstream (legacy) mode:  no plan binding exists there; the old flow stays.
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
  strict?: { status?: unknown; reason?: unknown; activityId?: unknown; plan?: StrictPlanView | null } | null;
}

export type Confirmable = { planSha256: string } | { refusal: string } | { legacy: true };

const PLAN_SHA256 = /^[0-9a-f]{64}$/;

const STATUS_TEXT: Record<string, string> = {
  pending: "the watch activity is not there yet",
  needs_review: "this workout needs a person (see the strict panel)",
  already_synced: "already merged and verified",
  none: "nothing to merge",
  blocked: "live writes are blocked right now",
};

/** Whether this preview may be confirmed, and with which plan. */
export function confirmablePlan(p: PreviewLike | null | undefined): Confirmable {
  if (!p || !p.strict) return { legacy: true };
  if (typeof p.planSha256 === "string" && PLAN_SHA256.test(p.planSha256) && p.strict.status === "dry_run") return { planSha256: p.planSha256 };
  const reason = typeof p.strict.reason === "string" && p.strict.reason.trim() ? p.strict.reason : STATUS_TEXT[String(p.strict.status)] ?? "nothing to merge";
  return { refusal: `Nothing to confirm: ${reason}.` };
}

/** One line for a strict preview: the target activity and what would be written. Null outside strict mode. */
export function previewSummary(p: PreviewLike | null | undefined): string | null {
  if (!p || !p.strict) return null;
  const c = confirmablePlan(p);
  if ("refusal" in c) return c.refusal;
  const plan = p.strict.plan ?? {};
  const parts = [
    plan.setsAlreadyApplied ? "sets already on Garmin" : `${Number(plan.activeSets ?? 0)} sets`,
    `into Garmin activity ${String(plan.activityId ?? p.strict.activityId ?? "?")}`,
    plan.timingSource === "synthesized" ? "set timing synthesized" : null,
    typeof plan.rename === "string" && plan.rename ? `rename to “${plan.rename}”` : null,
    plan.descriptionChange ? "description updated" : null,
  ].filter(Boolean);
  return `Would merge ${parts.join(" · ")}.`;
}

/** One line for a strict LIVE answer: merged, or why not. Null outside strict mode. */
export function strictOutcome(p: PreviewLike | null | undefined): string | null {
  if (!p || !p.strict) return null;
  if (p.strict.status === "synced") return `Merged and verified into Garmin activity ${String(p.strict.activityId ?? "?")}.`;
  const reason = typeof p.strict.reason === "string" && p.strict.reason.trim() ? p.strict.reason : STATUS_TEXT[String(p.strict.status)] ?? String(p.strict.status ?? "no answer");
  return `Not merged: ${reason}.`;
}
