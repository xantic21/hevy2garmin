import type { Metadata } from "next";
import Link from "next/link";
import { DatabaseDownPage } from "@/components/database-down";
import { restoredWorkoutIds } from "@/lib/restored";
import { ifNoTable } from "@/lib/missing-table";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoHistory } from "@/lib/demo-data";
import { resyncedDate } from "@/lib/resynced";
import { formatDate } from "@/lib/format-date";
import { loadUserTimeZone } from "@/lib/sync-settings";
import { ledgerStatusClass, ledgerStatusLabel } from "@/lib/status-labels";
import { requestLanguage } from "@/lib/i18n/server";
import { training } from "@/lib/i18n/training";
import type { Language } from "@/lib/language";

import { connection } from "next/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: training[await requestLanguage()].historyTitle };
}

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface HistoryRow {
  hevy_id: string;
  title: string;
  synced_at: string | null;
  // Set when a resync rewrote the row; synced_at stays the original (#709).
  resynced_at: string | null;
  calories: number | null;
  avg_hr: number | null;
  garmin_activity_id: string | null;
  status: string;
  /** How it reached Garmin: 'strict_inplace' (merged), 'upload', 'match', … */
  sync_method?: string | null;
}

interface HistoryData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  total: number;
  /** Merges that were undone: listed, but not counted as done. */
  restored?: number;
  rows: HistoryRow[];
  /** The saved profile timezone every date is shown in (null: UTC). */
  timeZone?: string | null;
}

const EMPTY: HistoryData = { dbConfigured: false, total: 0, rows: [] };
const LIMIT = 100;

async function loadHistory(): Promise<HistoryData> {
  if (demoMode()) return demoHistory();
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }

  try {
    const restored = await restoredWorkoutIds(sql);
    const undone = [...restored];
    const [counts, rows, timeZone] = await Promise.all([
      // Counted from the rows themselves: a restore can exist for a workout that has none.
      sql`
        SELECT count(*) FILTER (WHERE NOT (hevy_id = ANY(${undone}::text[])))::int AS total,
               count(*) FILTER (WHERE hevy_id = ANY(${undone}::text[]))::int AS restored
        FROM synced_workouts
      `.catch(ifNoTable([] as Array<{ total: number; restored: number }>)),
      sql`
        SELECT hevy_id, title, synced_at, resynced_at, calories, avg_hr,
               garmin_activity_id, COALESCE(status, 'success') AS status, sync_method
        FROM synced_workouts
        ORDER BY synced_at DESC
        LIMIT ${LIMIT}
      `.catch(ifNoTable([] as HistoryRow[])),
      loadUserTimeZone(sql),
    ]);

    return {
      dbConfigured: true,
      timeZone,
      total: counts[0]?.total ?? 0,
      restored: counts[0]?.restored ?? 0,
      rows: rows.map((r) => ({
        hevy_id: r.hevy_id,
        title: r.title ?? "",
        synced_at: r.synced_at ?? null,
        resynced_at: r.resynced_at ?? null,
        calories: r.calories != null ? Number(r.calories) : null,
        avg_hr: r.avg_hr != null ? Number(r.avg_hr) : null,
        garmin_activity_id: r.garmin_activity_id ?? null,
        status: restored.has(r.hevy_id) ? "restored" : r.status,
        sync_method: r.sync_method ?? null,
      })),
    };
  } catch (error) {
    console.error("[loadHistory] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
}

/** When a resync last rewrote the row, on its own line under the sync date. */
function ResyncedNote({ at, timeZone, language }: { at: string | null; timeZone: string | null | undefined; language: Language }) {
  const when = resyncedDate(at);
  const label = when ? training[language].resynced(formatDate(when, timeZone, "dateTimeYear", "—", language)) : null;
  return label ? <div className="text-xs">{label}</div> : null;
}

function StatusPill({ status, syncMethod, language }: { status: string; syncMethod?: string | null; language: Language }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${ledgerStatusClass(status)}`}>
      <svg
        width="11"
        height="11"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {status === "restored" ? <path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5" /> : <polyline points="20 6 9 17 4 12" />}
      </svg>
      {ledgerStatusLabel(status, syncMethod, language)}
    </span>
  );
}

export default async function HistoryPage() {
  if (!demoMode()) await connection();
  const data = await loadHistory();
  const language = await requestLanguage();
  const t = training[language];
  if (data.dbDown) return <DatabaseDownPage title={t.historyTitle} />;

  return (
    <main className="oui-page max-w-5xl">
      <header className="@container mb-6">
        <h1 className="oui-title">{t.historyTitle}</h1>
        {/* On a phone one statement a line, for the reason given at the list below. */}
        <p className="mt-1 text-sm text-text-secondary">
          {[
            t.resolved(data.total),
            data.restored ? t.restoredCount(data.restored) : "",
            data.total + (data.restored ?? 0) > LIMIT ? t.showingRecent(LIMIT) : "",
          ].filter(Boolean).map((text, i) => (
            <span key={text} className="block @[36rem]:inline">
              {i > 0 && <span className="hidden @[36rem]:inline">&nbsp;· </span>}
              {text}
            </span>
          ))}
        </p>
      </header>

      {!data.dbConfigured && (
        <div className="mb-6 rounded-lg border border-warm/40 bg-warm/10 p-4 text-sm text-warm">
          {t.noDatabase}
        </div>
      )}

      {data.rows.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface p-8 text-center">
          <svg
            width="40"
            height="40"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="mx-auto mb-3 text-text-muted"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15 14" />
          </svg>
          <p className="text-sm font-medium text-text-secondary">
            {t.noWorkoutsSynced}
          </p>
          <p className="mt-1 text-xs text-text-muted">
            {t.goTo}{" "}
            <Link href="/workouts" className="text-teal underline">
              {t.workoutsTitle}
            </Link>{" "}
            {t.andClickSync}
          </p>
        </div>
      ) : (
        <div className="@container">
        {/* A narrow box lists the workouts: six columns do not fit there. */}
        <ul aria-label={t.historyTitle} className="divide-y divide-border rounded-xl border border-border bg-surface-elevated text-sm @[52rem]:hidden">
          {data.rows.map((r) => (
            <li key={r.hevy_id} className="px-3 py-3">
              <div className="font-medium text-text" data-user-title>
                {r.title || t.untitledWorkout}
              </div>
              <div className="tabular-nums text-text-muted">
                {formatDate(r.synced_at, data.timeZone, "dateTimeYear", "—", language)}
                <ResyncedNote at={r.resynced_at} timeZone={data.timeZone} language={language} />
              </div>
              {/* One value a line on a phone: side by side they fit or not by a few pixels, and the list would jump when the font arrives. */}
              <dl className="mt-1 flex flex-col gap-x-4 @[36rem]:flex-row">
                {([[t.colCalories, r.calories], [t.colAvgHr, r.avg_hr], [t.colGarminId, r.garmin_activity_id]] as const).map(([name, value]) => (
                  <div key={name} className="flex flex-wrap gap-x-[0.3em]">
                    <dt className="whitespace-nowrap text-text-muted">{name}</dt>
                    <dd className="tabular-nums text-text-secondary">{value ?? "—"}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-1">
                <StatusPill status={r.status} syncMethod={r.sync_method} language={language} />
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface-elevated @[52rem]:block" tabIndex={0} role="region" aria-label={t.historyTitle}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-muted">
                <th className="whitespace-nowrap px-4 py-2 font-medium">{t.colSynced}</th>
                <th className="px-4 py-2 font-medium">{t.colTitle}</th>
                <th className="px-4 py-2 text-right font-medium">{t.colCalories}</th>
                <th className="whitespace-nowrap px-4 py-2 text-right font-medium">{t.colAvgHr}</th>
                <th className="whitespace-nowrap px-4 py-2 font-medium">{t.colGarminId}</th>
                <th className="px-4 py-2 font-medium">{t.colStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.rows.map((r) => (
                <tr key={r.hevy_id}>
                  <td className="whitespace-nowrap px-4 py-2 tabular-nums text-text-muted">
                    {formatDate(r.synced_at, data.timeZone, "dateTimeYear", "—", language)}
                    <ResyncedNote at={r.resynced_at} timeZone={data.timeZone} language={language} />
                  </td>
                  <td className="px-4 py-2 font-medium text-text" data-user-title>
                    {r.title || t.untitledWorkout}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums text-text-secondary">
                    {r.calories ?? "—"}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums text-text-secondary">
                    {r.avg_hr ?? "—"}
                  </td>
                  <td className="px-4 py-2 tabular-nums text-text-muted">
                    {r.garmin_activity_id ?? "—"}
                  </td>
                  <td className="px-4 py-2">
                    <StatusPill status={r.status} syncMethod={r.sync_method} language={language} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </div>
      )}
    </main>
  );
}
