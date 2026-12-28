/**
 * Audit N33: a refusal says which one it is. Each code has its own next step on
 * the dashboard, so every one is produced here by the situation it stands for.
 */
import { describe, expect, it } from "vitest";
import { memoryStrictLedger, strictInPlaceSync, type StrictLedger, type StrictReasonCode, type StrictSyncOptions, type StrictSyncResult } from "../../src/strict";
import { createFakeGarmin, fakeLegacy, hevyWorkout, nativeActivity, NOW, type FakeActivity } from "./fake-garmin";

const LEASE = { owner: "someone-else", now: NOW, leaseMs: 600_000 };

function setup(o: { activities?: FakeActivity[]; workouts?: Array<Record<string, unknown>>; pending?: string[] } = {}) {
  const garmin = createFakeGarmin(o.activities ?? [nativeActivity()]);
  const real = memoryStrictLedger(() => NOW);
  const port = { ...garmin.port };
  const deps = {
    ledger: real as StrictLedger,
    legacy: fakeLegacy([], o.pending).store,
    garmin: async () => port,
    fetchWorkouts: async () => (o.workouts ?? [hevyWorkout()]) as never,
    now: () => NOW,
    sleep: async () => {},
    owner: "test-owner",
  };
  /** Replace one ledger method for this run. */
  const hook = (method: keyof StrictLedger, make: (call: (...a: never[]) => Promise<unknown>) => (...a: never[]) => Promise<unknown>) => {
    deps.ledger = new Proxy(real, {
      get(target, prop) {
        const v = Reflect.get(target, prop) as unknown;
        const bound = typeof v === "function" ? (v.bind(target) as (...a: never[]) => Promise<unknown>) : v;
        return prop === method ? make(bound as (...a: never[]) => Promise<unknown>) : bound;
      },
    });
  };
  const run = (options: StrictSyncOptions = {}) => strictInPlaceSync(deps, { verifyDelayMs: 0, dryRun: false, targetHevyId: "hevy-1", ...options });
  return { garmin, port, real, hook, run };
}

/** The activity lock is lost at the n-th renewal: two per write (before it is recorded, before it is sent), one before the record. */
const lostAt = (n: number) => async () => {
  const t = setup();
  let calls = 0;
  t.hook("renewActivityLock", (call) => async (...a) => (++calls >= n ? false : call(...a)));
  return { t, r: await t.run() };
};

const CASES: Array<[StrictReasonCode, StrictSyncResult["status"], writes: number, () => Promise<{ r: StrictSyncResult }>]> = [
  ["not_released", "blocked", 0, async () => ({ r: await setup().run({ trigger: "cron", targetHevyId: undefined }) })],
  ["not_released", "blocked", 0, async () => ({ r: await setup().run({ trigger: "batch", targetHevyId: undefined }) })],
  ["preview_needed", "blocked", 0, async () => ({ r: await setup().run({ resync: true, targetHevyId: undefined }) })],
  ["stopped", "blocked", 0, async () => {
    const t = setup();
    await t.real.setFrozen(true, "test");
    return { r: await t.run() };
  }],
  ["open_write", "blocked", 0, async () => {
    const t = setup();
    t.garmin.behaviour.readback = "throw_after_put";
    expect((await t.run()).status).toBe("uncertain");
    return { r: await t.run() };
  }],
  ["server_stop", "blocked", 0, async () => {
    process.env.H2G_STRICT_STOP = "1";
    try {
      return { r: await setup().run() };
    } finally {
      delete process.env.H2G_STRICT_STOP;
    }
  }],
  ["legacy_pending", "blocked", 0, async () => ({ r: await setup({ pending: ["hevy-1"] }).run() })],
  ["plan_changed", "blocked", 0, async () => ({ r: await setup().run({ expectPlanSha256: "0".repeat(64) }) })],
  ["busy", "blocked", 0, async () => {
    const t = setup();
    expect((await t.real.claimBinding({ hevyId: "hevy-1", activityId: 9001, ...LEASE })).ok).toBe(true);
    return { r: await t.run() };
  }],
  ["busy", "blocked", 0, async () => {
    const t = setup();
    expect((await t.real.acquireActivityLock({ activityId: 9001, purpose: "restore", ...LEASE })).ok).toBe(true);
    return { r: await t.run() };
  }],
  ["busy", "blocked", 0, lostAt(1)],
  ["busy", "blocked", 0, lostAt(2)],
  ["partly_written", "blocked", 1, lostAt(3)],
  ["not_recorded", "blocked", 2, lostAt(5)],
  ["changed_meanwhile", "blocked", 0, async () => {
    const t = setup();
    t.hook("acquireActivityLock", (call) => async (...a) => {
      t.garmin.state.get(9001)!.description = "edited on the phone meanwhile";
      return call(...a);
    });
    return { r: await t.run() };
  }],
  ["not_finished", "pending", 0, async () => ({ r: await setup({ workouts: [hevyWorkout({ end_time: "2026-03-10T21:00:00Z" })] }).run() })],
  ["no_activity", "pending", 0, async () => ({ r: await setup({ activities: [] }).run() })],
  ["garmin_unreadable", "pending", 0, async () => {
    const t = setup();
    t.port.activitiesByDate = async () => Promise.reject(new Error("Garmin 503"));
    return { r: await t.run() };
  }],
  ["garmin_unreadable", "pending", 0, async () => {
    const t = setup();
    t.port.activityDetail = async () => Promise.reject(new Error("Garmin 503"));
    return { r: await t.run() };
  }],
];

describe("a refused or waiting run names its code (audit N33)", () => {
  it.each(CASES)("%s (%s, %i writes)", async (code, status, writes, produce) => {
    const { r } = await produce();
    expect(r).toMatchObject({ code, status, writes });
    expect(r.reason).toBeTruthy();
  });

  it("a run that merges or only previews has none", async () => {
    expect(await setup().run({ dryRun: true })).not.toHaveProperty("code");
    expect(await setup().run()).toMatchObject({ status: "synced", writes: 2 });
    expect(await setup().run()).not.toHaveProperty("code");
  });

  it("after a lost record one more manual sync finishes it without a write", async () => {
    const { t, r } = await lostAt(5)();
    expect(r).toMatchObject({ code: "not_recorded" });
    t.hook("getControl", (call) => call);
    expect(await t.run()).toMatchObject({ status: "synced", writes: 0 });
  });
});
