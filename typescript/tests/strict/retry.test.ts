/**
 * Retry behaviour: a failure before anything was sent is retried by a later
 * run; anything after a request left is not. Garmin being unreadable is said
 * as such, so a run stops asking.
 */
import { describe, expect, it } from "vitest";
import { memoryStrictLedger, strictInPlaceSync, type StrictSyncOptions } from "../../src/strict";
import { createFakeGarmin, fakeLegacy, hevyWorkout, nativeActivity, NOW } from "./fake-garmin";

function setup(workouts = [hevyWorkout()]) {
  const garmin = createFakeGarmin([nativeActivity()]);
  const ledger = memoryStrictLedger(() => NOW);
  const deps = {
    ledger,
    legacy: fakeLegacy().store,
    garmin: async () => garmin.port,
    fetchWorkouts: async () => workouts as never,
    now: () => NOW,
    sleep: async () => {},
    owner: "test-owner",
  };
  const run = (o: StrictSyncOptions = {}) => strictInPlaceSync(deps, { dryRun: false, verifyDelayMs: 0, ...o });
  return { garmin, ledger, run };
}

/** One failing read under the lock: the claim exists, nothing was sent. */
function failOnceUnderLock(t: ReturnType<typeof setup>, message: string) {
  const read = t.garmin.port.exerciseSets;
  let calls = 0;
  t.garmin.port.exerciseSets = async (id) => {
    calls += 1;
    if (calls === 2) throw new Error(message);
    return read(id);
  };
}

describe("a failure before anything was sent", () => {
  it("is recorded on the workout and retried by the next untargeted run", async () => {
    const t = setup();
    failOnceUnderLock(t, "connectapi → 503");
    const first = await t.run();
    expect(first.status).toBe("pending");
    expect(first.garminUnavailable).toBeUndefined();
    expect(t.garmin.writes()).toBe(0);
    expect((await t.ledger.getBindingByHevy("hevy-1"))?.lastError).toContain("nothing was written");

    const second = await t.run();
    expect(second.status).toBe("synced");
    expect(t.garmin.calls.putSets).toBe(1);
  });

  it("leaves a claim whose lease is still running alone", async () => {
    const t = setup();
    await t.ledger.claimBinding({ hevyId: "hevy-1", activityId: 9001, owner: "other", now: NOW, leaseMs: 60_000 });
    expect((await t.run()).status).toBe("none");
    expect(t.garmin.writes()).toBe(0);
  });

  it.each(["verified", "needs_review"] as const)("never takes up a %s binding, journal or not", async (state) => {
    const t = setup();
    await t.ledger.claimBinding({ hevyId: "hevy-1", activityId: 9001, owner: "gone", now: NOW, leaseMs: 60_000 });
    await t.ledger.releaseBinding("hevy-1", "gone", { state });
    expect((await t.run()).status).toBe("none");
    expect(t.garmin.writes()).toBe(0);
  });

  it("takes turns: the workout tried longest ago is next", async () => {
    const newer = hevyWorkout({ id: "hevy-2", start_time: "2026-03-09T17:02:00+00:00", end_time: "2026-03-09T17:58:00+00:00" });
    const t = setup([newer, hevyWorkout()]);
    for (const [hevyId, activityId, minutesAgo] of [["hevy-2", 9002, 5], ["hevy-1", 9001, 50]] as const) {
      const at = new Date(NOW.getTime() - minutesAgo * 60_000);
      await t.ledger.claimBinding({ hevyId, activityId, owner: "gone", now: at, leaseMs: 1 });
    }
    // A claim's `updatedAt` is its last attempt.
    expect((await t.run({ dryRun: true })).hevyId).toBe("hevy-1");
  });

  it("comes after workouts that were never tried", async () => {
    const newer = hevyWorkout({ id: "hevy-2", start_time: "2026-03-09T17:02:00+00:00", end_time: "2026-03-09T17:58:00+00:00" });
    const t = setup([hevyWorkout(), newer]);
    await t.ledger.claimBinding({ hevyId: "hevy-1", activityId: 9001, owner: "gone", now: new Date(NOW.getTime() - 3_600_000), leaseMs: 60_000 });
    expect((await t.run({ dryRun: true })).hevyId).toBe("hevy-2");
  });
});

describe("after a request left", () => {
  it("is not retried on its own", async () => {
    const t = setup();
    t.garmin.behaviour.put = "timeout_not_applied";
    expect((await t.run()).status).toBe("failed");
    t.garmin.behaviour.put = "apply";
    expect((await t.run()).status).toBe("none");
    expect(t.garmin.calls.putSets).toBe(1);
  });
});

describe("Garmin unreadable", () => {
  it("says so for a failed listing", async () => {
    const t = setup();
    t.garmin.behaviour.list = "throw";
    expect(await t.run()).toMatchObject({ status: "pending", garminUnavailable: "rate_limited" });
  });

  it("marks a listing that fails for another reason as such", async () => {
    const t = setup();
    t.garmin.port.activitiesByDate = async () => {
      throw new Error("connectapi → 503");
    };
    expect(await t.run()).toMatchObject({ status: "pending", garminUnavailable: "listing" });
  });

  it("says so for a rate limit under the lock", async () => {
    const t = setup();
    failOnceUnderLock(t, "connectapi → 429");
    expect(await t.run()).toMatchObject({ status: "pending", garminUnavailable: "rate_limited" });
  });
});
