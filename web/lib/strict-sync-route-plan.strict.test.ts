/**
 * A live single-workout sync confirms its preview (audit M3): the route forwards
 * the preview's plan hash to the engine, the preview answer carries it, and a
 * dry run never forwards one.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.fn();
vi.mock("./db", () => ({ getDb: () => ({}) }));
vi.mock("./auth", async (importOriginal) => ({ ...(await importOriginal<object>()), authEnabled: () => false, productionRuntime: () => false }));
vi.mock("./strict-sync", async (importOriginal) => ({ ...(await importOriginal<object>()), runStrictSync: (...a: unknown[]) => run(...a) }));

import { strictSyncRoute } from "./strict-routes";

const PLAN = "a".repeat(64);
const result = (over: Record<string, unknown> = {}) => ({ status: "dry_run", reason: null, trigger: "manual", dryRun: true, hevyId: "w1", title: null, activityId: 7, journalIds: [], writes: 0, plan: { planSha256: PLAN }, issues: [], ...over });
const post = (url: string, body: unknown) => new Request(`http://h${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => run.mockReset());

describe("strict single-workout route: preview and confirm are bound", () => {
  it("the preview answer carries the plan hash", async () => {
    run.mockResolvedValue(result());
    const res = await strictSyncRoute(post("/api/sync/w1", {}), "w1");
    expect((await res.json()).planSha256).toBe(PLAN);
    expect(run.mock.calls[0][1]).toMatchObject({ dryRun: true, targetHevyId: "w1" });
    expect(run.mock.calls[0][1].expectPlanSha256).toBeUndefined();
  });

  it("a live confirm forwards the plan hash with the workout id", async () => {
    run.mockResolvedValue(result({ status: "synced", dryRun: false }));
    await strictSyncRoute(post("/api/sync/w1?live=1", { live: 1, planSha256: PLAN }), "w1");
    expect(run.mock.calls[0][1]).toMatchObject({ dryRun: false, trigger: "manual", targetHevyId: "w1", expectPlanSha256: PLAN });
  });

  it("a live confirm without a plan reaches the strict sync without one (which refuses it)", async () => {
    run.mockResolvedValue(result({ status: "blocked" }));
    await strictSyncRoute(post("/api/sync/w1?live=1", { live: 1 }), "w1");
    expect(run.mock.calls[0][1].expectPlanSha256).toBeUndefined();
  });
});

describe("a named workout is never a batch (audit R2)", () => {
  it("?batch=1 on the targeted route still runs as a manual sync bound to the plan", async () => {
    run.mockResolvedValue(result({ status: "blocked" }));
    await strictSyncRoute(post("/api/sync/w1?live=1&batch=1&resync=1", { live: 1, batch: 1, resync: 1 }), "w1");
    expect(run.mock.calls[0][1]).toMatchObject({ dryRun: false, trigger: "manual", targetHevyId: "w1", resync: true });
    expect(run.mock.calls[0][1].expectPlanSha256).toBeUndefined();
  });
  it("the untargeted sync-one keeps its batch path for the loop", async () => {
    run.mockResolvedValue(result({ status: "none", hevyId: null }));
    await strictSyncRoute(post("/api/sync-one?live=1&batch=1", { live: 1, batch: 1 }));
    expect(run.mock.calls[0][1]).toMatchObject({ dryRun: false, trigger: "batch" });
  });
});
