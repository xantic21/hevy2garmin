/** The dashboard confirms only a strict preview that has a plan (audit R4). */
import { describe, expect, it } from "vitest";
import { confirmablePlan, previewSummary, strictOutcome } from "./strict-preview";

const PLAN = "b".repeat(64);
const dry = { planSha256: PLAN, strict: { status: "dry_run", reason: null, activityId: 9100001, plan: { activityId: 9100001, activeSets: 5, setsAlreadyApplied: false, rename: "Legs", descriptionChange: true, timingSource: "native" } } };

describe("confirmablePlan", () => {
  it("a strict dry run with a plan is confirmable with exactly that plan", () => {
    expect(confirmablePlan(dry)).toEqual({ planSha256: PLAN });
  });
  it.each([
    [{ planSha256: null, strict: { status: "pending", reason: "no qualifying original activity" } }, "no qualifying original activity"],
    [{ planSha256: null, strict: { status: "needs_review", reason: null } }, "needs a person"],
    [{ planSha256: null, strict: { status: "already_synced" } }, "already merged"],
    [{ planSha256: "not-a-hash", strict: { status: "dry_run" } }, "nothing to merge"],
    [{ planSha256: PLAN, strict: { status: "blocked", reason: "strict writes are frozen" } }, "frozen"],
  ])("no plan, no confirm: %o", (p, reason) => {
    const c = confirmablePlan(p);
    expect("refusal" in c && c.refusal).toMatch(new RegExp(reason));
  });
  it("upstream (legacy) mode keeps its own flow", () => {
    expect(confirmablePlan({ error: null })).toEqual({ legacy: true });
  });
});

describe("previewSummary", () => {
  it("names the target activity and what would be written", () => {
    expect(previewSummary(dry)).toBe("Would merge 5 sets · into Garmin activity 9100001 · rename to “Legs” · description updated.");
  });
  it("shows the preview's own reason when there is nothing to confirm", () => {
    expect(previewSummary({ strict: { status: "pending", reason: "no qualifying original activity" } })).toBe("Nothing to confirm: no qualifying original activity.");
  });
  it("is null outside strict mode", () => {
    expect(previewSummary({})).toBeNull();
  });
});

describe("strictOutcome", () => {
  it("a merge names its activity; anything else gives its reason", () => {
    expect(strictOutcome({ strict: { status: "synced", activityId: 9100001 } })).toBe("Merged and verified into Garmin activity 9100001.");
    expect(strictOutcome({ strict: { status: "blocked", reason: "strict writes are frozen" } })).toBe("Not merged: strict writes are frozen.");
    expect(strictOutcome({})).toBeNull();
  });
});
