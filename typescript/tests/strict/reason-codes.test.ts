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
  return { garmin, port, real, deps, hook, run };
}

/** The n-th call of one ledger method (with `on`, every one from there) does `act` first: something else happened in the middle of this run. */
const during = (method: keyof StrictLedger, n: number, act: (t: ReturnType<typeof setup>) => Promise<unknown>, on = false) => async () => {
  const t = setup();
  let calls = 0;
  t.hook(method, (call) => async (...a) => {
    if (++calls === n || (on && calls > n)) await act(t);
    return call(...a);
  });
  return { t, r: await t.run() };
};
const databaseGone = async () => Promise.reject(new Error("connection terminated"));
/** Garmin answers the name request like this; the sets before it are taken. */
const nameWrite = (meta: "reject" | "timeout_not_applied") => async () => {
  const t = setup();
  t.garmin.behaviour.meta = meta;
  return { t, r: await t.run() };
};
const LATE = { owner: "someone-else", backupId: "1", intended: {}, intendedSha256: "x" };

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
  // The same refusals while the run is under way (audit N40): getControl is read at the start and before each write.
  ["stopped", "blocked", 0, during("getControl", 2, (t) => t.real.setFrozen(true, "test"))],
  ["server_stop", "blocked", 0, async () => {
    try {
      return await during("getControl", 2, async () => (process.env.H2G_STRICT_STOP = "1"))();
    } finally {
      delete process.env.H2G_STRICT_STOP;
    }
  }],
  ["open_write", "blocked", 0, during("openJournal", 1, (t) => t.real.openJournal({ hevyId: "hevy-2", garminActivityId: 9001, step: "exercise_sets", ...LATE }))],
  // Garmin took the sets and they are verified: whatever fails next, that is said (audit N39).
  ["partly_written", "failed", 2, nameWrite("reject")],
  ["partly_written", "failed", 2, nameWrite("timeout_not_applied")],
  ["partly_written", "failed", 1, during("getControl", 3, databaseGone)],
  ["not_recorded", "failed", 2, during("renewActivityLock", 5, databaseGone)],
  ["not_recorded", "failed", 2, during("releaseBinding", 1, databaseGone)],
  ["changed_meanwhile", "blocked", 0, during("getBindingByHevy", 1, (t) => t.real.releaseBinding("hevy-1", "test-owner"))],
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
  ["garmin_unreadable", "pending", 0, during("acquireActivityLock", 1, async (t) => (t.port.exerciseSets = async () => Promise.reject(new Error("Garmin 503"))))],
  ["activity_gone", "pending", 0, async () => {
    const t = setup();
    t.port.activityDetail = async () => null;
    return { r: await t.run() };
  }],
  ["activity_gone", "pending", 0, async () => {
    // Bound by an earlier try; since then the activity was deleted, so Garmin no longer lists it.
    const t = setup({ activities: [] });
    await t.real.claimBinding({ ...LEASE, hevyId: "hevy-1", activityId: 9001, now: new Date(NOW.getTime() - 3_600_000), leaseMs: 1 });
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

  it.each([["the lock lapsed", lostAt(5)], ["the binding was not written", during("releaseBinding", 1, databaseGone)]])("after a lost record one more manual sync finishes it without a write: %s", async (_name, lose) => {
    const { t, r } = await lose();
    expect(r).toMatchObject({ code: "not_recorded" });
    t.hook("getControl", (call) => call);
    expect(await t.run()).toMatchObject({ status: "synced", writes: 0 });
  });

  it("also when only the dashboard's own row was not written", async () => {
    const t = setup();
    const { markSynced } = t.deps.legacy;
    t.deps.legacy.markSynced = databaseGone;
    expect(await t.run()).toMatchObject({ status: "failed", code: "not_recorded", writes: 2 });
    t.deps.legacy.markSynced = markSynced;
    expect(await t.run()).toMatchObject({ status: "synced", writes: 0 });
  });

  it("after a refused name one more manual sync writes only the name", async () => {
    const { t, r } = await nameWrite("reject")();
    expect(r.reason).toMatch(/^Garmin did not apply the metadata write: .*; the name and description are unchanged$/);
    t.garmin.behaviour.meta = "apply";
    expect(await t.run()).toMatchObject({ status: "synced", writes: 1 });
    expect(t.garmin.calls).toMatchObject({ putSets: 1, putMeta: 2 });
  });

  // Audit N39: a refused request counts as a write, so the count alone must not say "on Garmin".
  it.each(["reject", "timeout_not_applied"] as const)("a first write that Garmin did not take has no code: %s", async (put) => {
    const t = setup();
    t.garmin.behaviour.put = put;
    const r = await t.run();
    expect(r).toMatchObject({ status: "failed", writes: 1 });
    expect(r.code).toBeUndefined();
    expect(r.reason).toMatch(/the activity is unchanged$/);
  });

  // The request left, and the database that should say so is gone: nobody knows the result.
  it.each([["sets", 2, 1], ["name", 5, 2]])("a write whose record is lost on the way is unknown, not failed: %s", async (_name, call, writes) => {
    const { t, r } = await during("advanceJournal", call, databaseGone, true)();
    expect(r).toMatchObject({ status: "uncertain", writes });
    expect(r.code).toBeUndefined();
    t.hook("getControl", (c) => c);
    expect(await t.run()).toMatchObject({ status: "blocked", code: "open_write" });
  });
});
