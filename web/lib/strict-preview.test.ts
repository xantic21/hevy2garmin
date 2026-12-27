/** The dashboard confirms only a strict preview that has a plan (audit R4). */
import { describe, expect, it } from "vitest";
import { confirmablePlan, outcomeLine, previewLine } from "./strict-preview";
import { serverMessage } from "./i18n/server-messages";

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
    expect(confirmablePlan({}, { strict: false, ok: true })).toEqual({ legacy: true });
  });
  it("a failed preview is never confirmable, in either mode, and says why", () => {
    for (const strict of [true, false]) {
      const c = confirmablePlan({ error: "DB unavailable: timeout" }, { strict, ok: false });
      expect("refusal" in c && c.refusal).toBe("The preview failed: DB unavailable: timeout.");
    }
    const html = confirmablePlan({}, { ok: false });
    expect("refusal" in html && html.refusal).toMatch(/no answer from the server/);
  });
  it("in strict mode an answer without a strict field (error page, non-JSON body) is a refusal, not legacy", () => {
    const c = confirmablePlan({}, { strict: true, ok: true });
    expect("refusal" in c && c.refusal).toMatch(/no strict answer/);
    const withError = confirmablePlan({ error: "Unauthorized" }, { strict: true, ok: true });
    expect("refusal" in withError && withError.refusal).toMatch(/Unauthorized/);
  });
});

describe("previewLine", () => {
  it("names the target activity and what would be written", () => {
    expect(previewLine(dry)).toEqual({ text: "Would merge 5 sets\u00a0· into Garmin activity 9100001\u00a0· rename to “Legs”\u00a0· description updated.", detail: null });
  });
  it("says plainly why there is nothing to confirm and keeps the engine's reason apart", () => {
    expect(previewLine({ strict: { status: "pending", reason: "no qualifying original activity" } })).toEqual({
      text: "Nothing to confirm: the watch activity is not there yet.",
      detail: "no qualifying original activity",
    });
    expect(previewLine({ strict: { status: "pending", reason: "x", garminUnavailable: "listing" } })?.text).toBe("Nothing to confirm: Garmin could not be read.");
  });
  it("is null outside strict mode", () => {
    expect(previewLine({})).toBeNull();
  });
});

describe("outcomeLine", () => {
  it("a merge names its activity", () => {
    expect(outcomeLine({ strict: { status: "synced", activityId: 9100001 } })).toEqual({ text: "Merged and verified into Garmin activity 9100001.", detail: null });
    expect(outcomeLine({})).toBeNull();
  });
  it.each(["pending", "needs_review", "blocked", "failed", "uncertain"])("%s has a plain sentence in both languages, the reason apart", (status) => {
    const line = outcomeLine({ strict: { status, reason: "PUT exerciseSets 1 → 400" } })!;
    expect(line.text).toMatch(/^Not merged: [a-z]/i);
    expect(line.text).not.toMatch(/PUT|nothing to merge/);
    expect(line.detail).toBe("PUT exerciseSets 1 → 400");
    expect(serverMessage(line.text, "de")).toMatch(/^Nicht vereint: /);
    expect(serverMessage(line.text, "de")).not.toMatch(/\b(the|this|could|unknown)\b/);
  });
});
