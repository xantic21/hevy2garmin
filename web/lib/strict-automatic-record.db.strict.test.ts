/**
 * IIOA-HEVY2GARMIN-01 against real Postgres: an authorised automatic run writes
 * its row into the sync_log table the dashboard reads, with the real schema.
 * The unit test fixes the values; this one proves the insert itself works,
 * because a failed record is only logged and would not fail any HTTP check.
 *
 * Runs only with TEST_DATABASE_URL naming a database it may create scratch
 * databases in. Never point it at a database with real data.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";
import type { Sql } from "./pending-store";
import { SCHEMA_STATEMENTS } from "./schema";
import { createScratchDatabase } from "./test-scratch-db";

const run = vi.fn();
const holder: { sql: Sql | null } = { sql: null };
vi.mock("./db", () => ({ getDb: () => holder.sql }));
vi.mock("./strict-sync", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runStrictSync: (...a: unknown[]) => run(...a),
}));

import { strictAutomaticRoute } from "./strict-routes";

const url = process.env.TEST_DATABASE_URL;
const result = (status: string, reason: string | null = null) => ({
  status, reason, trigger: "cron", dryRun: false, hevyId: "syn-1", title: "Synthetic", activityId: 1, journalIds: [], writes: 0, plan: null, issues: [],
});
const call = (trigger: "cron" | "webhook" = "cron") =>
  strictAutomaticRoute(new Request("http://h/api/cron/sync", { headers: { authorization: "Bearer s3cret-cron" } }), trigger);

describe.skipIf(!url)("automatic run record (real Postgres)", () => {
  let db: ReturnType<typeof postgres>;
  let drop: () => Promise<void>;

  beforeAll(async () => {
    const scratch = await createScratchDatabase("autorun");
    db = scratch.db;
    holder.sql = scratch.sql;
    drop = scratch.drop;
    for (const s of SCHEMA_STATEMENTS) await db.unsafe(s);
  });
  beforeEach(async () => {
    run.mockReset();
    process.env.CRON_SECRET = "s3cret-cron";
    vi.spyOn(console, "info").mockImplementation(() => {});
    await db.unsafe("DELETE FROM sync_log");
  });
  afterAll(async () => {
    delete process.env.CRON_SECRET;
    await drop?.();
  });

  const rows = () => db.unsafe("SELECT synced, skipped, failed, trigger FROM sync_log ORDER BY id");

  it("a locked run and a merged run each leave one row the dashboard reads", async () => {
    run.mockResolvedValueOnce(result("blocked", "automatic strict sync is off until the owner activates it"));
    expect((await call()).status).toBe(423);
    run.mockResolvedValueOnce(result("synced"));
    expect((await call("webhook")).status).toBe(200);
    expect(await rows()).toEqual([
      { synced: 0, skipped: 0, failed: 0, trigger: "cron · locked" },
      { synced: 1, skipped: 0, failed: 0, trigger: "webhook · merged" },
    ]);
  });

  it("the longest label fits the trigger column", async () => {
    run.mockResolvedValueOnce({ ...result("pending"), hevyId: "syn-a" }).mockResolvedValueOnce({ ...result("none"), hevyId: null });
    await call("webhook");
    expect(await rows()).toEqual([{ synced: 0, skipped: 1, failed: 0, trigger: "webhook · nothing to do" }]);
  });
});
