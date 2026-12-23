import type { Sql } from "./pending-store";
import { weightUnit, type WeightUnit } from "./weight-units";

/** Read the presentation preference separately from canonical profile/FIT units. */
export async function loadWeightUnit(sql: Sql): Promise<WeightUnit> {
  return readWeightUnit(sql).catch(() => "kg" as const);
}

/** For a write to Garmin: a database that cannot answer is an error, not "kg".
 * A table that does not exist yet (42P01) means nothing is saved. */
export async function readWeightUnit(sql: Sql): Promise<WeightUnit> {
  const rows = await sql`SELECT value FROM app_cache WHERE key = ${"display_units"} LIMIT 1`.catch((e: unknown) => {
    if ((e as { code?: unknown }).code !== "42P01") throw e;
    return [] as Array<{ value: unknown }>;
  });
  return weightUnit(rows[0]?.value?.weight);
}
