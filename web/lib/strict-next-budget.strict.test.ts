/**
 * One request that tries several workouts (the automatic run, "Sync all") reads
 * the Hevy history once, not once per workout, and starts no further workout
 * once its time budget is spent: the function stops at 60 s, and a run cut off
 * after a write leaves the deployment blocked until someone reconciles it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.fn();
vi.mock("./db", () => ({ getDb: () => ({}) }));
vi.mock("./strict-sync", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runStrictSync: (...a: unknown[]) => run(...a),
}));

import { automaticTally, runOutcome, runStrictNext, strictBatchRoute } from "./strict-routes";
import { STRICT_ROUTE_RATE_LIMIT } from "./strict-sync";

const pending = (hevyId: string) => ({ status: "pending", reason: "no watch activity yet", trigger: "cron", dryRun: false, hevyId, title: null, activityId: null, journalIds: [], writes: 0, plan: null, issues: [] });

beforeEach(() => {
  run.mockReset();
  // The engine reads the workouts on every run, as strictInPlaceSync does.
  let n = 0;
  run.mockImplementation(async (_sql: unknown, o: { fetchWorkouts: () => Promise<unknown[]> }) => {
    await o.fetchWorkouts();
    return pending(`w${++n}`);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete process.env.H2G_BATCH_BUDGET_MS;
});

describe("runStrictNext", () => {
  it("reads the Hevy history once for all the workouts it tries", async () => {
    const hevy = vi.fn(async () => [{ id: "w1" }]);
    const { result, passedOver } = await runStrictNext({} as never, { dryRun: false, trigger: "cron", fetchWorkouts: hevy as never });
    expect(passedOver).toHaveLength(10);
    expect(result).toMatchObject({ status: "none", incomplete: true }); // the limit, not the end of the list
    expect(run).toHaveBeenCalledTimes(10);
    expect(hevy).toHaveBeenCalledTimes(1);
  });

  it("starts no further workout once the request's time budget is spent", async () => {
    process.env.H2G_BATCH_BUDGET_MS = "1000";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T04:17:00Z"));
    run.mockImplementation(async () => {
      vi.setSystemTime(new Date(Date.now() + 600)); // each workout takes 0.6 s
      return pending(`w${run.mock.calls.length}`);
    });
    const { result, passedOver } = await runStrictNext({} as never, { dryRun: false, trigger: "cron", fetchWorkouts: (async () => []) as never });
    expect(run).toHaveBeenCalledTimes(2);
    expect(passedOver).toHaveLength(2);
    expect(result).toMatchObject({ status: "none", reason: expect.stringMatching(/time budget/), incomplete: true });
  });

  it("stops at the first workout Garmin cannot be read for", async () => {
    run.mockImplementation(async () => ({ ...pending("w1"), garminUnavailable: "rate_limited" }));
    const { result, passedOver } = await runStrictNext({} as never, { dryRun: false, trigger: "cron", fetchWorkouts: (async () => []) as never });
    expect(run).toHaveBeenCalledTimes(1);
    expect(passedOver).toEqual([]);
    expect(result).toMatchObject({ status: "pending", garminUnavailable: "rate_limited" });
  });

  it("goes on after one failed listing and stops at the second", async () => {
    run.mockImplementation(async () => ({ ...pending(`w${run.mock.calls.length}`), garminUnavailable: "listing" }));
    const { passedOver } = await runStrictNext({} as never, { dryRun: false, trigger: "cron", fetchWorkouts: (async () => []) as never });
    expect(run).toHaveBeenCalledTimes(2);
    expect(passedOver).toHaveLength(1);
  });

  it("reports the unread workout when nothing else is open", async () => {
    run.mockImplementationOnce(async () => ({ ...pending("w1"), garminUnavailable: "listing" }));
    run.mockImplementationOnce(async () => ({ ...pending("w1"), status: "none", hevyId: null }));
    const { result, passedOver } = await runStrictNext({} as never, { dryRun: false, trigger: "cron", fetchWorkouts: (async () => []) as never });
    expect(result).toMatchObject({ status: "pending", hevyId: "w1", garminUnavailable: "listing" });
    expect(passedOver).toEqual([]); // counted once, as the result
    expect(automaticTally(runOutcome(result), passedOver.length)).toEqual({ synced: 0, skipped: 1, failed: 0 });
  });

  it("the clean end is complete", async () => {
    run.mockImplementation(async () => ({ ...pending("w1"), status: "none", hevyId: null, reason: "no unsynced finished workout" }));
    const { result } = await runStrictNext({} as never, { dryRun: false, trigger: "cron", fetchWorkouts: (async () => []) as never });
    expect(result.incomplete).toBeUndefined();
  });

  it("logs an unreadable Garmin as its own outcome, not as waiting", () => {
    expect(runOutcome({ status: "pending", garminUnavailable: "listing" })).toBe("garmin unavailable");
    expect(runOutcome({ status: "pending" })).toBe("waiting");
  });

  it("ends a \"Sync all\" request there too, without asking for more", async () => {
    // No password and no production runtime: the open local setup, whatever the host sets.
    for (const name of ["VERCEL", "HEVY2GARMIN_SECRET", "H2G_SECRET", "H2G_PASSWORD", "H2G_PASSWORD_HASH"]) vi.stubEnv(name, "");
    run.mockImplementation(async () => ({ ...pending("w1"), garminUnavailable: "rate_limited" }));
    const res = await strictBatchRoute(new Request("http://x/api/sync", { method: "POST", body: JSON.stringify({ live: true }) }));
    expect(await res.json()).toMatchObject({ more: false, tried: ["w1"] });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("\"Sync all\" passes on how many workouts were left out for a person", async () => {
    for (const name of ["VERCEL", "HEVY2GARMIN_SECRET", "H2G_SECRET", "H2G_PASSWORD", "H2G_PASSWORD_HASH"]) vi.stubEnv(name, "");
    run.mockImplementation(async () => ({ ...pending("w1"), status: "none", hevyId: null, needPerson: 1 }));
    const res = await strictBatchRoute(new Request("http://x/api/sync", { method: "POST", body: JSON.stringify({ live: true }) }));
    expect(await res.json()).toMatchObject({ runs: [], needPerson: 1 });
  });

  it("caps Garmin's rate-limit backoff well inside the 60 s function", () => {
    expect(STRICT_ROUTE_RATE_LIMIT.maxTotalWaitMs).toBeLessThanOrEqual(20_000);
  });
});
