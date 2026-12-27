import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoWorkouts } from "@/lib/demo-data";
import { WorkoutList } from "@/components/workout-list";
import { strictModeActive } from "@/lib/strict-mode";
import { CandidatesList } from "@/components/candidates-list";
import { loadUserTimeZone } from "@/lib/sync-settings";
import { DatabaseDownPage } from "@/components/database-down";
import { restoredWorkoutIds } from "@/lib/restored";
import { ifNoTable } from "@/lib/missing-table";

import { requestLanguage } from "@/lib/i18n/server";
import { training } from "@/lib/i18n/training";

import { connection } from "next/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: training[await requestLanguage()].workoutsTitle };
}

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface WorkoutItem {
  hevy_id: string;
  title: string;
  when: string | null;
  // Normalised state for the pill: terminal statuses from synced_workouts
  // (success/manual/skipped) or a pending phase from pending_uploads.
  state: string;
  detail: string | null;
  garmin_activity_id: string | null;
  // Set when a resync rewrote the row; `when` stays the original sync (#709).
  resynced_at: string | null;
  kind: "terminal" | "pending";
  /** A terminal row's sync_method: 'strict_inplace' reads "Merged", not "Uploaded". */
  sync_method?: string | null;
  /** A cached heart rate exists (strict mode stores none of its own). */
  hasHr?: boolean;
}

interface WorkoutsData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  items: WorkoutItem[];
  /** The saved profile timezone every date is shown in (null: UTC). */
  timeZone?: string | null;
}

const EMPTY: WorkoutsData = { dbConfigured: false, items: [] };

type TerminalRow = {
  hevy_id: string;
  title: string | null;
  synced_at: string | null;
  resynced_at: string | null;
  garmin_activity_id: string | null;
  status: string;
  sync_method: string | null;
};

type PendingRow = {
  hevy_id: string;
  phase: string | null;
  next_step: string | null;
  last_error: string | null;
  garmin_activity_id: string | null;
  created_at: string | null;
  payload_title: string | null;
};

async function loadWorkouts(): Promise<WorkoutsData> {
  if (demoMode()) return demoWorkouts();
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }

  let terminal: TerminalRow[];
  let pending: PendingRow[];
  let timeZone: string | null;
  let restored: Set<string>;
  try {
    // A missing table is a fresh install and reads as empty. Anything else means the database did
    // not answer, and the page says so instead of showing "No workouts recorded yet" (#765).
    [terminal, pending, timeZone, restored] = await Promise.all([
      sql`
        SELECT hevy_id, title, synced_at, resynced_at, garmin_activity_id,
               COALESCE(status, 'success') AS status, sync_method
        FROM synced_workouts
        ORDER BY synced_at DESC
        LIMIT 100
      `.catch(ifNoTable([] as TerminalRow[])),
      sql`
        SELECT hevy_id, phase, next_step, last_error, garmin_activity_id,
               created_at,
               (payload ->> 'title') AS payload_title
        FROM pending_uploads
        ORDER BY created_at DESC
        LIMIT 100
      `.catch(ifNoTable([] as PendingRow[])),
      loadUserTimeZone(sql),
      restoredWorkoutIds(sql),
    ]);
  } catch (error) {
    console.error("[loadWorkouts] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }

  const pendingItems: WorkoutItem[] = pending.map((p) => ({
    hevy_id: p.hevy_id,
    title: p.payload_title ?? "",
    when: p.created_at ?? null,
    state: p.phase ?? "pending",
    detail: p.last_error ?? p.next_step ?? null,
    garmin_activity_id: p.garmin_activity_id ?? null,
    resynced_at: null,
    kind: "pending",
  }));

  const pendingIds = new Set(pendingItems.map((p) => p.hevy_id));

  const terminalItems: WorkoutItem[] = terminal
    // A hevy_id in pending_uploads is mid-flight; prefer its pending row.
    .filter((t) => !pendingIds.has(t.hevy_id))
    .map((t) => ({
      hevy_id: t.hevy_id,
      title: t.title ?? "",
      when: t.synced_at ?? null,
      state: restored.has(t.hevy_id) ? "restored" : t.status,
      detail: null,
      garmin_activity_id: t.garmin_activity_id ?? null,
      resynced_at: t.resynced_at ?? null,
      kind: "terminal",
      sync_method: t.sync_method ?? null,
    }));

  // Pending first (they need attention), then terminal, each newest-first.
  const items = [...pendingItems, ...terminalItems];
  // Only a convenience: without the table or an answer, no row offers heart rate in strict mode.
  const cached = items.length
    ? await Promise.resolve(sql`SELECT hevy_id FROM hr_cache WHERE hevy_id = ANY(${items.map((i) => i.hevy_id)}::text[])`).catch(() => [])
    : [];
  const withHr = new Set((cached as Array<{ hevy_id: string }>).map((r) => r.hevy_id));
  return { dbConfigured: true, items: items.map((i) => ({ ...i, hasHr: withHr.has(i.hevy_id) })), timeZone };
}

export default async function WorkoutsPage() {
  if (!demoMode()) await connection();
  const data = await loadWorkouts();
  const t = training[await requestLanguage()];
  if (data.dbDown) return <DatabaseDownPage title={t.workoutsTitle} />;

  return (
    <main className="oui-page max-w-5xl">
      <header className="mb-4">
        <h1 className="oui-title">{t.workoutsTitle}</h1>
        <p className="mt-1 text-sm text-text-secondary">
          {t.workoutsIntro}
        </p>
      </header>

      <div className="mb-6 rounded-lg border border-border bg-surface p-4 text-sm text-text-muted">
        {strictModeActive() ? t.workoutsStrictHelp : t.workoutsHelp}
      </div>

      {data.dbConfigured && <CandidatesList timeZone={data.timeZone ?? null} />}

      {!data.dbConfigured && (
        <div className="mb-6 rounded-lg border border-warm/40 bg-warm/10 p-4 text-sm text-warm">
          {t.noDatabase}
        </div>
      )}

      {data.items.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface p-8 text-center">
          <p className="text-sm font-medium text-text-secondary">
            {t.noWorkoutsRecorded}
          </p>
          <p className="mt-1 text-xs text-text-muted">
            {t.workoutsWillAppear}
          </p>
        </div>
      ) : (
        <section>
          <h2 className="mb-3 text-lg font-semibold text-text">{t.recordedWorkouts}</h2>
          <WorkoutList items={data.items} strict={strictModeActive()} timeZone={data.timeZone ?? null} />
        </section>
      )}
    </main>
  );
}
