import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { stopReason } from "./batch-sync";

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
