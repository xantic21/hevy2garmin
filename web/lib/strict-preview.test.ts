/** The dashboard confirms only a strict preview that has a plan (audit R4). */
import { describe, expect, it } from "vitest";
import type { StrictReasonCode } from "hevy2garmin";
import { confirmablePlan, isMerged, outcomeLine, previewLine, stoppedLine } from "./strict-preview";
import { serverMessage, UNTRANSLATED_MARK } from "./i18n/server-messages";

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
    expect(previewLine({ strict: { status: "pending", code: "no_activity", reason: "no qualifying original activity" } })).toEqual({
      text: "Nothing to confirm: the watch activity is not there yet.",
      detail: "no qualifying original activity",
    });
    expect(previewLine({ strict: { status: "pending", code: "garmin_unreadable", reason: "x" } })?.text).toBe("Nothing to confirm: Garmin could not be read; try again later.");
    expect(previewLine({ strict: { status: "pending", code: "not_finished", reason: "x" } })?.text).toBe("Nothing to confirm: the Hevy workout has not finished yet.");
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
  it.each([
    ["pending", 0, "Not merged", "Nicht vereint"],
    ["needs_review", 0, "Not merged", "Nicht vereint"],
    ["needs_review", 1, "Unclear", "Unklar"], // something was written, and it is not what was planned (audit N39)
    ["blocked", 0, "Not merged", "Nicht vereint"],
    ["failed", 1, "Not merged", "Nicht vereint"], // a refused request counts as a write
    ["uncertain", 1, "Unclear", "Unklar"],
  ])("%s with %i writes has a plain sentence in both languages, the reason apart", (status, writes, lead, leadDe) => {
    const line = outcomeLine({ strict: { status, writes, reason: "PUT exerciseSets 1 → 400" } })!;
    expect(line.text).toMatch(new RegExp(`^${lead}: [a-z]`, "i"));
    expect(line.text).not.toMatch(/PUT|nothing to merge/);
    expect(line.detail).toBe("PUT exerciseSets 1 → 400");
    expect(serverMessage(line.text, "de")).toMatch(new RegExp(`^${leadDe}: `));
    expect(serverMessage(line.text, "de")).not.toMatch(/\b(the|this|could|unknown)\b/);
  });

  // Audit N33: one sentence per code, with what comes next. Never "blocked" for all of them.
  const CODES: Record<StrictReasonCode, [en: RegExp, de: RegExp]> = {
    stopped: [/lift the stop first/, /hebe zuerst den Stopp auf/],
    server_stop: [/switched off on this server/, /auf diesem Server abgeschaltet/],
    open_write: [/earlier write is not verified yet; check it first/, /prüfe ihn zuerst/],
    not_released: [/still locked; the details name the open step/, /nennen den offenen Schritt/],
    not_ready: [/database is not ready/, /Datenbank ist noch nicht bereit/],
    preview_needed: [/preview the workout, then confirm it/, /zuerst eine Vorschau/],
    plan_changed: [/changed after the preview, so nothing was written; preview the workout again/, /nichts geschrieben; sieh dir die Vorschau des Workouts noch einmal an/],
    busy: [/try again in a few minutes/, /in ein paar Minuten erneut/],
    changed_meanwhile: [/changed during the sync, so nothing was written; try again/, /nichts geschrieben; versuche es erneut/],
    legacy_pending: [/old upload of this workout is still open.*check in Garmin Connect/, /alter Upload offen.*prüfe in Garmin Connect/],
    partly_written: [/^Partly merged: the sets are on Garmin and verified/, /^Teilweise vereint: die Sätze sind bei Garmin und geprüft/],
    not_recorded: [/^Merged, not finished: it is on Garmin and verified, but not recorded here yet/, /^Vereint, noch nicht abgeschlossen: es ist bei Garmin und geprüft/],
    not_finished: [/Hevy workout has not finished yet/, /Hevy-Workout ist noch nicht beendet/],
    no_activity: [/watch activity is not there yet/, /Aktivität von der Uhr ist noch nicht da/],
    activity_gone: [/Garmin no longer lists the watch activity of this workout; check it in Garmin Connect/, /führt die Aktivität dieses Workouts nicht mehr auf; prüfe sie in Garmin Connect/],
    garmin_unreadable: [/Garmin could not be read; try again later/, /Garmin war nicht lesbar; versuche es später erneut/],
  };
  it.each(Object.entries(CODES))("code %s says what is so and what comes next, in both languages", (code, [en, de]) => {
    const written = code === "partly_written" || code === "not_recorded";
    const line = outcomeLine({ strict: { status: "blocked", code, reason: "exact text" } })!;
    expect(line).toEqual({ text: expect.stringMatching(en), detail: "exact text" });
    // A run that failed after verified writes says the same (audit N39).
    if (written) expect(outcomeLine({ strict: { status: "failed", code, writes: 2, reason: "exact text" } })).toEqual(line);
    expect(line.text.startsWith("Not merged: ")).toBe(!written);
    expect(line.text).not.toContain("blocked");
    expect(serverMessage(line.text, "de")).toMatch(de);
    // The loop says the same after "Stopped".
    const stopped = stoppedLine(code)!;
    expect(stopped).toBe(written ? line.text : line.text.replace("Not merged", "Stopped"));
    expect(serverMessage(stopped, "de")).toMatch(de);
    expect(serverMessage(stopped, "de")).not.toContain(UNTRANSLATED_MARK);
  });
  it("no two codes share a sentence, and an unknown one claims nothing", () => {
    expect(new Set(Object.keys(CODES).map(stoppedLine)).size).toBe(Object.keys(CODES).length);
    for (const code of [undefined, null, "toString", "new_code"]) {
      expect(stoppedLine(code)).toBeNull();
      expect(outcomeLine({ strict: { status: "blocked", code, reason: "x" } })!.text).toBe("Not merged: it was refused.");
    }
  });
});

describe("isMerged", () => {
  it("only a merge that is verified leaves nothing to look at again", () => {
    const merged = ["synced", "already_synced", "dry_run", "none", "pending", "needs_review", "blocked", "failed", "uncertain"].filter((status) => isMerged({ strict: { status } }));
    expect(merged).toEqual(["synced", "already_synced"]);
    expect(isMerged({ error: "x" })).toBe(false);
  });
});
