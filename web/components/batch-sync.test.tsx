import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { stopReason, strictPreview } from "./batch-sync";

describe("stopReason", () => {
  it("names the reason of a run that could not read Garmin", () => {
    expect(stopReason([{ status: "synced" }, { status: "skipped", strict: { reason: "could not read Garmin", garminUnavailable: "listing" } }])).toBe("could not read Garmin");
  });

  it("prefers the reason of a stopped batch, and is silent otherwise", () => {
    expect(stopReason([{ status: "skipped", strict: { reason: "x", garminUnavailable: "rate_limited" } }, { status: "deferred", error: "frozen" }])).toBe("frozen");
    expect(stopReason([{ status: "skipped", strict: { reason: "waiting for the watch" } }])).toBeNull();
    expect(stopReason(undefined)).toBeNull();
  });
});

// Audit H-03: the strict preview never claims a total it has not counted.
describe("strictPreview", () => {
  it("names the next workout and says more may follow", () => {
    const text = strictPreview({ workout: { title: "Push" }, strict: { status: "dry_run" } }, 0, "en");
    expect(text).toContain("Push");
    expect(text).toContain("More may follow");
    expect(text).not.toMatch(/\d workouts? would/);
  });

  it("says nothing to sync only when the engine found nothing and passed nothing over", () => {
    expect(strictPreview({ strict: { status: "none" } }, 0, "en")).toContain("Nothing to sync");
    expect(strictPreview({ strict: { status: "none" } }, 3, "en")).toContain("Passed over: 3");
    expect(strictPreview({ strict: { status: "none", reason: "time budget of this request spent; the next run continues", incomplete: true } }, 1, "en")).toContain("Not every open workout");
    // The engine's clean end names a reason too: that is not an unfinished pass.
    expect(strictPreview({ strict: { status: "none", reason: "no unsynced finished workout" } }, 0, "en")).toContain("Nothing to sync");
    expect(strictPreview({ strict: { status: "blocked", reason: "frozen" } }, 0, "de")).toContain("nichts vereinen");
  });
});
