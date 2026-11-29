/**
 * The cron/webhook entry stays LOCKED (423) for every go-live refusal, not only
 * for the owner's flag: a first verified manual sync and a sync start date are
 * preconditions too (lib/strict-sync.ts, the engine). Other refusals are a
 * normal answer of an unlocked deployment.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STRICT_FIRST_SYNC_REQUIRED } from "hevy2garmin";

const run = vi.fn();
const getDb = vi.fn(() => ({}));
vi.mock("./db", () => ({ getDb: () => getDb() }));
vi.mock("./strict-sync", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runStrictSync: (...a: unknown[]) => run(...a),
}));

import { strictAutomaticRoute } from "./strict-routes";
import { STRICT_BATCH_AUTOMATIC_REQUIRED, STRICT_START_DATE_REQUIRED } from "./strict-sync";

const blocked = (reason: string) => ({ status: "blocked", reason, trigger: "cron", dryRun: false, hevyId: null, title: null, activityId: null, journalIds: [], writes: 0, plan: null, issues: [] });
const call = () => strictAutomaticRoute(new Request("http://h/api/cron/sync", { headers: { authorization: "Bearer s3cret-cron" } }), "cron");

beforeEach(() => {
  run.mockReset();
  getDb.mockClear();
  process.env.CRON_SECRET = "s3cret-cron";
});
afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe("strict cron route: locked until the go-live order allows it", () => {
  it.each([
    ["the owner's flag", "automatic strict sync is off until the owner activates it"],
    ["a first verified manual sync", STRICT_FIRST_SYNC_REQUIRED],
    ["a sync start date", STRICT_START_DATE_REQUIRED],
    ["the owner's automatic enable (Sync all)", STRICT_BATCH_AUTOMATIC_REQUIRED],
  ])("waiting for %s → 423 strict_locked", async (_what, reason) => {
    run.mockResolvedValue(blocked(reason));
    const res = await call();
    expect(res.status).toBe(423);
    expect((await res.json()).mode).toBe("strict_locked");
  });

  it("any other refusal is an answer, not the lock", async () => {
    run.mockResolvedValue(blocked("strict writes are frozen: stopped from the dashboard"));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBeTruthy();
  });

  it("a wrong bearer never reaches the database or the engine", async () => {
    const res = await strictAutomaticRoute(new Request("http://h/api/cron/sync", { headers: { authorization: "Bearer nope" } }), "cron");
    expect(res.status).toBe(401);
    expect(getDb).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});

describe("strict cron and webhook routes without CRON_SECRET (governance P3-1)", () => {
  it.each([
    ["cron", "unset", undefined],
    ["cron", "(empty)", ""],
    ["webhook", "unset", undefined],
    ["webhook", "(empty)", ""],
  ] as const)("%s with CRON_SECRET %s → 503 before the database and the engine", async (trigger, _label, value) => {
    if (value === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = value;
    // Even a request that carries a bearer is refused: an unset secret never matches anything.
    const res = await strictAutomaticRoute(new Request(`http://h/api/cron/${trigger === "cron" ? "sync" : "webhook"}`, { headers: { authorization: "Bearer s3cret-cron" } }), trigger);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("CRON_SECRET is unset.");
    expect(getDb).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});
