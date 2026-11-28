/** The dashboard's go-live notice names every precondition still missing, in order. */
import { describe, expect, it } from "vitest";
import { goLiveSteps } from "./strict-panel";

describe("goLiveSteps", () => {
  it("lists all three before anything is done", () => {
    expect(goLiveSteps({ firstSyncVerified: false, syncStartDate: null, automaticEnabled: false })).toEqual([
      "a first manual sync of one workout, merged and verified",
      "a sync start date in Settings",
      "the owner's flag H2G_STRICT_AUTOMATIC (automatic runs only)",
    ]);
  });
  it("drops each one once it is met", () => {
    expect(goLiveSteps({ firstSyncVerified: true, syncStartDate: null, automaticEnabled: false })).toHaveLength(2);
    expect(goLiveSteps({ firstSyncVerified: true, syncStartDate: "2026-12-01", automaticEnabled: false })).toEqual(["the owner's flag H2G_STRICT_AUTOMATIC (automatic runs only)"]);
    expect(goLiveSteps({ firstSyncVerified: true, syncStartDate: "2026-12-01", automaticEnabled: true })).toEqual([]);
  });
  it("a missing verified sync is never hidden by the other two", () => {
    expect(goLiveSteps({ firstSyncVerified: false, syncStartDate: "2026-12-01", automaticEnabled: true })).toEqual(["a first manual sync of one workout, merged and verified"]);
  });
});
