/**
 * What a strict run hands the engine from the saved settings: the weight unit of
 * the description, and the sync start date, which a resync is not limited by.
 */
import { describe, expect, it, vi } from "vitest";

const engine = vi.fn(async (..._a: unknown[]) => ({ status: "dry_run" }));
vi.mock("hevy2garmin", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  strictInPlaceSync: (...a: unknown[]) => engine(...a),
}));

import { runStrictSync } from "./strict-sync";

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
