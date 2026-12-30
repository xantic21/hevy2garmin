import type { Metadata } from "next";
import { strictModeActive } from "@/lib/strict-mode";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoRoutines } from "@/lib/demo-data";
import { HevyRoutinesList } from "@/components/hevy-routines-list";
import { RoutineSchedules } from "@/components/routine-schedules";
import { RoutineRemove } from "@/components/routine-remove";
import { formatDate } from "@/lib/format-date";
import { loadUserTimeZone } from "@/lib/sync-settings";
import { DatabaseDownPage } from "@/components/database-down";
import { ifNoTable } from "@/lib/missing-table";
import { requestLanguage } from "@/lib/i18n/server";
import { training } from "@/lib/i18n/training";
import type { Language } from "@/lib/language";

export async function generateMetadata(): Promise<Metadata> {
  return { title: training[await requestLanguage()].routinesTitle };
}

import { connection } from "next/server";

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface RoutineRow {
  hevy_routine_id: string;
  title: string;
  status: string;
  garmin_workout_id: string | null;
  scheduled_date: string | null;
  synced_at: string | null;
  schedules: Array<{ scheduleId: string; date: string }>;
  schedule_count: number;
}

interface RoutinesData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  total: number;
  scheduled: number;
  rows: RoutineRow[];
  /** The saved profile timezone every date is shown in (null: UTC). */
  timeZone?: string | null;
}

type SyncedRoutineRow = {
  hevy_routine_id: string;
  title: string | null;
  status: string;
  garmin_workout_id: string | null;
  scheduled_date: string | null;
  synced_at: string | null;
};

type ScheduleRow = { hevy_routine_id: string; schedule_id: string; scheduled_date: string | null };

const EMPTY: RoutinesData = { dbConfigured: false, total: 0, scheduled: 0, rows: [] };
const LIMIT = 100;

async function loadRoutines(): Promise<RoutinesData> {
  if (demoMode()) return demoRoutines();

  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }

  let rows: SyncedRoutineRow[];
  let scheduleEntries: ScheduleRow[];
  let timeZone: string | null;
  try {
    // A missing table is a fresh install and reads as empty. Anything else means the database did
    // not answer, and the page says so instead of showing "No routines synced yet" (#765).
    [rows, scheduleEntries, timeZone] = await Promise.all([
      sql`
        SELECT hevy_routine_id, title, COALESCE(status, 'success') AS status,
               garmin_workout_id, scheduled_date, synced_at
        FROM synced_routines
        ORDER BY synced_at DESC NULLS LAST
        LIMIT ${LIMIT}
      `.catch(ifNoTable([] as SyncedRoutineRow[])),
      sql`
        SELECT hevy_routine_id, schedule_id, scheduled_date
        FROM routine_schedules
        ORDER BY scheduled_date ASC
      `.catch(ifNoTable([] as ScheduleRow[])),
      loadUserTimeZone(sql),
    ]);
  } catch (error) {
    console.error("[loadRoutines] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }

  const schedules = new Map<string, Array<{ scheduleId: string; date: string }>>();
  for (const e of scheduleEntries) {
    const list = schedules.get(e.hevy_routine_id) ?? [];
    list.push({ scheduleId: String(e.schedule_id), date: e.scheduled_date ?? "" });
    schedules.set(e.hevy_routine_id, list);
  }

  const mapped: RoutineRow[] = rows.map((r) => ({
    hevy_routine_id: r.hevy_routine_id,
    title: r.title ?? "",
    status: r.status,
    garmin_workout_id: r.garmin_workout_id ?? null,
    scheduled_date: r.scheduled_date ?? null,
    synced_at: r.synced_at ?? null,
    schedules: schedules.get(r.hevy_routine_id) ?? [],
    schedule_count: (schedules.get(r.hevy_routine_id) ?? []).length,
  }));

  return {
    dbConfigured: true,
    total: mapped.length,
    scheduled: mapped.filter((r) => r.schedule_count > 0).length,
    rows: mapped,
    timeZone,
  };
}


function StatusPill({ status, language }: { status: string; language: Language }) {
  const t = training[language];
  const map: Record<string, { cls: string; label: string }> = {
    success: { cls: "bg-success-bg text-success", label: t.statusSynced },
    failed: { cls: "bg-danger-bg text-danger", label: t.statusFailed },
    skipped: { cls: "bg-surface-active text-text-muted", label: t.statusSkipped },
  };
  const s = map[status] ?? { cls: "bg-surface-active text-text-secondary", label: t.statusOther(status) };
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${s.cls}`}>
      {s.label}
    </span>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-border bg-surface-elevated p-4">
      <div className="text-2xl font-semibold tabular-nums text-text">{value}</div>
      <div className="mt-0.5 text-xs text-text-muted">{label}</div>
    </div>
  );
}

export default async function RoutinesPage() {
  if (!demoMode()) await connection();
  const data = await loadRoutines();
  const language = await requestLanguage();
  const t = training[language];
  if (data.dbDown) return <DatabaseDownPage title={t.routinesTitle} />;
  // Strict mode refuses every routine write (sync, schedule, unschedule, remove; 423 in the
  // proxy and in each route), so the page offers none of them: it lists, read-only.
  const strict = strictModeActive();

  return (
    <main className="oui-page max-w-5xl">
      <header className="mb-4">
        <h1 className="oui-title">{t.routinesTitle}</h1>
        <p className="mt-1 text-sm text-text-secondary">
          {strictModeActive() ? t.routinesStrictIntro : t.routinesIntro}
        </p>
      </header>

      {strict ? (
        <div role="note" className="oui-card mb-6 border-warm-dim/60 bg-warm-bg text-sm text-text">
          {t.routinesStrictNote}
        </div>
      ) : (
        <div className="mb-6 rounded-lg border border-border bg-surface p-4 text-sm text-text-muted">
          {t.routinesHelp}
        </div>
      )}

      {data.dbConfigured && (
        <HevyRoutinesList
          syncedIds={data.rows.filter((r) => r.status !== "missing_on_garmin").map((r) => r.hevy_routine_id)}
          readOnly={strict}
        />
      )}

      {!data.dbConfigured && (
        <div className="mb-6 rounded-lg border border-warm/40 bg-warm-bg p-4 text-sm text-warm">
          {t.noDatabase}
        </div>
      )}

      <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-4">
        <StatCard label={t.syncedRoutines} value={data.total} />
        <StatCard label={t.withSchedule} value={data.scheduled} />
      </div>

      {data.rows.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface p-8 text-center">
          <p className="text-sm font-medium text-text-secondary">
            {t.noRoutinesSynced}
          </p>
          <p className="mt-1 text-xs text-text-muted">
            {strict
              ? t.noRoutinesStrict
              : t.noRoutinesPipeline}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface-elevated" tabIndex={0} role="region" aria-label={t.routinesTitle}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-muted">
                <th className="px-4 py-2 font-medium">{t.colRoutine}</th>
                <th className="px-4 py-2 font-medium">{t.colStatus}</th>
                <th className="px-4 py-2 font-medium">{t.colGarminWorkout}</th>
                <th className="px-4 py-2 font-medium">{t.colScheduled}</th>
                <th className="px-4 py-2 font-medium">{t.colSynced}</th>
                {/* Labelled for screen readers without an sr-only span: that is absolutely
                    positioned, escapes the table's scroll box and widened the whole page. */}
                {!strict && <th className="px-4 py-2 font-medium" aria-label={t.colRemove} />}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.rows.map((r) => (
                <tr key={r.hevy_routine_id}>
                  <td className="px-4 py-2 font-medium text-text" data-user-title>
                    {r.title || t.untitledRoutine}
                  </td>
                  <td className="px-4 py-2">
                    <StatusPill status={r.status} language={language} />
                  </td>
                  <td className="px-4 py-2 tabular-nums text-text-secondary">
                    {r.garmin_workout_id || "—"}
                  </td>
                  <td className="px-4 py-2">
                    <RoutineSchedules hevyRoutineId={r.hevy_routine_id} entries={r.schedules} readOnly={strict} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 tabular-nums text-text-muted">
                    {formatDate(r.synced_at, data.timeZone, "dateTimeYear", "—", language)}
                  </td>
                  {!strict && (
                    <td className="px-4 py-2 text-right">
                      <RoutineRemove hevyRoutineId={r.hevy_routine_id} title={r.title || t.thisRoutine} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
