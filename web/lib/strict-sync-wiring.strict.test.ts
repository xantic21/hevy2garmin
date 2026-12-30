/**
 * What a strict run hands the engine from the saved settings: the weight unit of
 * the description, and the sync start date, which a resync is not limited by.
 * And what it refuses before the engine is asked, each with its own code.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const engine = vi.fn(async (..._a: unknown[]) => ({ status: "dry_run" }));
const state = { firstSync: true, missing: [] as string[] };
vi.mock("hevy2garmin", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  strictInPlaceSync: (...a: unknown[]) => engine(...a),
  strictFirstSyncVerified: async () => state.firstSync,
}));
vi.mock("./strict-ledger-store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  strictSchemaReady: async () => ({ ready: !state.missing.length, missing: state.missing }),
}));

import { STRICT_FIRST_SYNC_REQUIRED } from "hevy2garmin";
import { runStrictSync, STRICT_BATCH_AUTOMATIC_REQUIRED, STRICT_MANUAL_PLAN_REQUIRED, STRICT_MANUAL_TARGET_REQUIRED, STRICT_START_DATE_REQUIRED } from "./strict-sync";

const sql = (async (_strings: TemplateStringsArray, ...values: unknown[]) => {
  if (values.includes("display_units")) return [{ value: { weight: "lb" } }];
  if (values.includes("sync_window")) return [{ value: { start_date: "2026-12-01" } }];
  return [];
}) as never;

const workouts = [
  { id: "new", start_time: "2026-12-05T10:00:00Z" },
  { id: "old", start_time: "2026-11-05T10:00:00Z" },
];

/** One dry run; what the engine got as options, its workouts, and the fetch boundary. */
async function run(extra: { resync?: boolean }) {
  engine.mockClear();
  const fetchWorkouts = vi.fn(async (_stopBefore?: Date | null) => workouts as never);
  await runStrictSync(sql, { dryRun: true, trigger: "manual", fetchWorkouts, ...extra } as never);
  const [deps, options] = engine.mock.calls[0] as [{ fetchWorkouts: () => Promise<Array<{ id: string }>> }, { metadata: { weightUnit: string } }];
  const ids = (await deps.fetchWorkouts()).map((w) => w.id);
  return { options, ids, stopBefore: fetchWorkouts.mock.calls[0][0] };
}

describe("a strict run", () => {
  it("writes the description in the saved weight unit", async () => {
    expect((await run({})).options.metadata.weightUnit).toBe("lb");
  });

  it("offers only workouts from the start date and pages Hevy back to it", async () => {
    const r = await run({});
    expect(r.ids).toEqual(["new"]);
    expect(r.stopBefore).toEqual(new Date("2026-12-01T00:00:00Z"));
  });

  /** A database where reading `key` (or the custom mappings) fails. */
  const failing = (key: string, code?: string) =>
    (async (strings: TemplateStringsArray, ...values: unknown[]) => {
      if (values.includes(key) || strings.join("").includes(key)) throw Object.assign(new Error("database is down"), { code });
      return [];
    }) as never;

  it.each(["display_units", "merge_settings", "hr_fusion", "user_profile", "timing", "custom_mappings"])(
    "stops, and builds nothing for the engine, when %s cannot be read",
    async (key) => {
      engine.mockClear();
      await expect(runStrictSync(failing(key), { dryRun: true, trigger: "manual", fetchWorkouts: async () => [] } as never)).rejects.toThrow("database is down");
      expect(engine).not.toHaveBeenCalled();
    },
  );

  it("takes a table that does not exist yet as nothing saved", async () => {
    engine.mockClear();
    await runStrictSync(failing("custom_mappings", "42P01"), { dryRun: true, trigger: "manual", fetchWorkouts: async () => [] } as never);
    expect(engine).toHaveBeenCalledOnce();
  });

  it("does not limit a resync by the start date", async () => {
    const r = await run({ resync: true });
    expect(r.ids).toEqual(["new", "old"]);
    expect(r.stopBefore).toBeNull();
  });
});

/** Audit N40: the dashboard's next step hangs on the code, so each refusal of this file has its own assertion. */
describe("a live run refused before the engine names its code", () => {
  const PLAN = "0".repeat(64);
  const noStart = (async () => []) as never;
  const confirmed = { trigger: "manual", targetHevyId: "new", expectPlanSha256: PLAN };
  afterEach(() => {
    vi.unstubAllEnvs();
    Object.assign(state, { firstSync: true, missing: [] });
  });

  it.each<[string, code: string, reason: string, options: object, given?: () => void, db?: never]>([
    ["the server's stop", "server_stop", "H2G_STRICT_STOP is set: live strict writes are stopped for this deployment", confirmed, () => vi.stubEnv("H2G_STRICT_STOP", "1")],
    ["no workout named", "preview_needed", STRICT_MANUAL_TARGET_REQUIRED, { trigger: "manual" }],
    ["no plan", "preview_needed", STRICT_MANUAL_PLAN_REQUIRED, { trigger: "manual", targetHevyId: "new" }],
    ["no verified manual sync", "not_released", STRICT_FIRST_SYNC_REQUIRED, { trigger: "batch" }, () => (state.firstSync = false)],
    ["no start date", "not_released", STRICT_START_DATE_REQUIRED, { trigger: "batch" }, undefined, noStart],
    ["automatic sync not enabled", "not_released", STRICT_BATCH_AUTOMATIC_REQUIRED, { trigger: "batch" }],
    ["incomplete tables", "not_ready", "strict ledger schema is incomplete (strict_journal); live writes stay off", confirmed, () => state.missing.push("strict_journal")],
  ])("%s: %s", async (_name, code, reason, options, given, db) => {
    given?.();
    engine.mockClear();
    const r = await runStrictSync(db ?? sql, { dryRun: false, fetchWorkouts: async () => workouts, ...options } as never);
    expect(r).toMatchObject({ status: "blocked", code, reason, writes: 0 });
    expect(engine).not.toHaveBeenCalled();
  });

  it("with everything given the engine is asked", async () => {
    engine.mockClear();
    await runStrictSync(sql, { dryRun: false, fetchWorkouts: async () => workouts, ...confirmed } as never);
    expect(engine).toHaveBeenCalledOnce();
  });
});
