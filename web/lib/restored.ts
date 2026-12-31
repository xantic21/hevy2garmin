import type { Sql } from "./pending-store";
import { ifNoTable } from "./missing-table";

/**
 * Workouts whose merge was undone: the latest restore of a workout whose binding
 * now needs review put a backup back (the original, or the state before a write). Their ledger row still says success, so
 * the lists ask here before they call them merged or count them.
 */
export async function restoredWorkoutIds(sql: Sql): Promise<Set<string>> {
  const rows = await sql`
    SELECT hevy_id FROM (
      SELECT DISTINCT ON (j.hevy_id) j.hevy_id, j.phase, j.detail ->> 'source' AS source
      FROM strict_journal j
      JOIN strict_bindings b
        ON b.hevy_id = j.hevy_id AND b.garmin_activity_id = j.garmin_activity_id AND b.state = 'needs_review'
      WHERE j.step = 'restore'
      ORDER BY j.hevy_id, j.id DESC
    ) latest
    WHERE phase = 'verified' AND source IN ('original', 'pre_write')
  `.catch(ifNoTable([] as Array<{ hevy_id: string }>));
  return new Set((rows as Array<{ hevy_id: string }>).map((r) => String(r.hevy_id)));
}
