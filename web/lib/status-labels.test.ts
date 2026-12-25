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
  });

  it("words the strict outcomes for people", () => {
    expect(syncResultLabel("merge_pending", true)).toBe("Waiting for the watch activity");
    expect(syncResultLabel("needs_review", true)).toBe("Needs review");
    expect(syncResultLabel("processing", true)).toBe("Outcome uncertain");
    expect(syncResultLabel("something_new", true)).toBe("Something new");
  });
});
