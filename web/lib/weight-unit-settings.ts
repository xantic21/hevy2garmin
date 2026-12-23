import type { Sql } from "./pending-store";
import { weightUnit, type WeightUnit } from "./weight-units";

/** Read the presentation preference separately from canonical profile/FIT units. */
export async function loadWeightUnit(sql: Sql): Promise<WeightUnit> {
  return readWeightUnit(sql).catch(() => "kg" as const);
}

/** For a write to Garmin: a database that cannot answer is an error, not "kg". */
export async function readWeightUnit(sql: Sql): Promise<WeightUnit> {
  const rows = await sql`SELECT value FROM app_cache WHERE key = ${"display_units"} LIMIT 1`;
  return weightUnit(rows[0]?.value?.weight);
}
