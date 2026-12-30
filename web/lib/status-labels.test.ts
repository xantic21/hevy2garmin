/**
 * One wording for a synced workout's outcome (lib/status-labels.ts). The
 * dashboard printed raw codes and every success read "Uploaded", although a
 * strict in-place sync never uploads: it merges into the watch activity.
 */
import { describe, expect, it } from "vitest";
import { ledgerStatusClass, ledgerStatusLabel, syncResultLabel, syncTriggerLabel } from "./status-labels";

describe("ledgerStatusLabel", () => {
  it("names a strict in-place success a merge, never an upload", () => {
    expect(ledgerStatusLabel("success", "strict_inplace")).toBe("Merged");
    expect(ledgerStatusLabel("success", "merge")).toBe("Merged");
  });

  it("keeps the legacy outcomes as they happened", () => {
    expect(ledgerStatusLabel("success", "upload")).toBe("Uploaded");
    expect(ledgerStatusLabel("success", "upload_fallback")).toBe("Uploaded");
    expect(ledgerStatusLabel("success", null)).toBe("Uploaded");
    expect(ledgerStatusLabel("success", "match")).toBe("Matched");
  });

  it("never shows a raw code", () => {
    expect(ledgerStatusLabel("manual")).toBe("Marked as synced");
    expect(ledgerStatusLabel("skipped")).toBe("Skipped");
    expect(ledgerStatusLabel("failed")).toBe("Failed");
    expect(ledgerStatusLabel("missing_on_garmin")).toBe("Missing on garmin");
    expect(ledgerStatusLabel("")).toBe("—");
  });

  it("colours by status, with a neutral fallback", () => {
    expect(ledgerStatusClass("success")).toContain("text-success");
    expect(ledgerStatusClass("failed")).toContain("text-danger");
    expect(ledgerStatusClass("odd")).toBe("bg-surface-active text-text-secondary");
  });
});

describe("syncTriggerLabel", () => {
  it("names who started the run and keeps the rest", () => {
    expect(syncTriggerLabel("manual")).toBe("Manual");
    expect(syncTriggerLabel("manual (one)")).toBe("Manual (one)");
    expect(syncTriggerLabel("cron")).toBe("Scheduled");
    expect(syncTriggerLabel("cron · merged")).toBe("Scheduled\u00a0· merged");
    expect(syncTriggerLabel("webhook · locked")).toBe("Webhook\u00a0· locked");
    expect(syncTriggerLabel("auto")).toBe("Auto");
    expect(syncTriggerLabel("")).toBe("—");
  });
});

describe("syncResultLabel", () => {
  it("says merged in strict mode and synced otherwise", () => {
    expect(syncResultLabel("synced", true)).toBe("Merged");
    expect(syncResultLabel("synced", false)).toBe("Synced");
    expect(syncResultLabel("merge_pending", false)).toBe("Waiting for the watch activity");
  });

  it("words the strict outcomes for people", () => {
    expect(syncResultLabel("needs_review", true)).toBe("Needs review");
    expect(syncResultLabel("processing", true)).toBe("Outcome uncertain");
    expect(syncResultLabel("something_new", true)).toBe("Something new");
  });

  // Audit N41: "Waiting for the watch activity" stood for every run that waits.
  it.each([
    ["merge_pending", "no_activity", "Waiting for the watch activity", "Wartet auf die Uhrenaktivität"],
    ["merge_pending", "activity_gone", "Activity missing", "Aktivität fehlt"],
    ["merge_pending", "not_finished", "Workout still running", "Workout läuft noch"],
    ["merge_pending", "garmin_unreadable", "Garmin not readable", "Garmin nicht lesbar"],
    ["merge_pending", undefined, "Waiting", "Wartet"],
    ["merge_pending", "toString", "Waiting", "Wartet"],
    ["deferred", "busy", "Deferred", "Zurückgestellt"],
    ["deferred", "partly_written", "Not finished", "Nicht abgeschlossen"],
    ["failed", "partly_written", "Not finished", "Nicht abgeschlossen"],
    ["failed", "not_recorded", "Not finished", "Nicht abgeschlossen"],
    ["failed", undefined, "Failed", "Fehlgeschlagen"],
  ])("%s with the code %s is %s", (status, code, en, de) => {
    expect(syncResultLabel(status, true, "en", code)).toBe(en);
    expect(syncResultLabel(status, true, "de", code)).toBe(de);
  });
});
