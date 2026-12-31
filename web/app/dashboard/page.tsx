import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoDashboard } from "@/lib/demo-data";
import { DatabaseDownPage } from "@/components/database-down";
import { restoredWorkoutIds } from "@/lib/restored";
import { ifNoTable } from "@/lib/missing-table";
import { loadGarminConnection, loadHevyConnection } from "@/lib/connections";
import { SyncPanel } from "@/components/sync-panel";
import { SyncLoop } from "@/components/sync-loop";
import { BatchSync } from "@/components/batch-sync";
import { AutoSyncToggle } from "@/components/autosync-toggle";
import { ServerSchedule } from "@/components/server-schedule";
import { serverSyncSchedule } from "@/lib/server-schedule";
import { PipelineDiagram } from "@/components/pipeline-diagram";
import { HEVY_TO_GARMIN } from "hevy2garmin";
import { withBasePath } from "@/lib/base-path";
import { UpdateBanner } from "@/components/update-banner";
import { StrictPanel, type StrictStatusView } from "@/components/strict-panel";
import { strictModeActive } from "@/lib/strict-mode";
import { strictStatus } from "@/lib/strict-sync";
import { goLiveSteps } from "@/lib/go-live-steps";
import { automaticSyncSentence } from "@/lib/automatic-sync-state";
import { withIdentifiers } from "@/components/identifiers";
import { formatDate } from "@/lib/format-date";
import { loadUserTimeZone } from "@/lib/sync-settings";
import { ledgerStatusClass, ledgerStatusLabel, syncTriggerLabel } from "@/lib/status-labels";
import { dashboard } from "@/lib/i18n/dashboard";
import { requestLanguage } from "@/lib/i18n/server";
import { formatDisplayNumber, type Language } from "@/lib/language";
import { VersionFooterView } from "@/components/version-footer";
import { getVersionInfo } from "@/lib/version";

import { connection } from "next/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: dashboard[await requestLanguage()].title };
}

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface RecentWorkout {
  hevy_id: string;
  title: string;
  synced_at: string | null;
  calories: number;
  avg_hr: number | null;
  garmin_activity_id: string | null;
  status: string;
  /** How it reached Garmin: 'strict_inplace' (merged), 'upload', 'match', … */
  sync_method?: string | null;
}

interface SyncLogEntry {
  id: number;
  time: string | null;
  synced: number;
  skipped: number;
  failed: number;
  trigger: string;
}

interface DashboardData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  hevyConnected: boolean;
  garminConnected: boolean;
  totalSynced: number;
  syncedThisWeek: number;
  markedSynced: number;
  skipped: number;
  pending: number;
  routinesSynced: number;
  routinesScheduled: number;
  recent: RecentWorkout[];
  syncLog: SyncLogEntry[];
  autoSyncEnabled: boolean;
  autoSyncInterval: number;
  /** Strict in-place mode's live status, or null when it could not be read. */
  strict?: StrictStatusView | null;
  /** The saved profile timezone every date is shown in (null: UTC). */
  timeZone?: string | null;
}

const EMPTY: DashboardData = {
  dbConfigured: false,
  hevyConnected: false,
  garminConnected: false,
  totalSynced: 0,
  syncedThisWeek: 0,
  markedSynced: 0,
  skipped: 0,
  pending: 0,
  routinesSynced: 0,
  routinesScheduled: 0,
  recent: [],
  syncLog: [],
  autoSyncEnabled: false,
  autoSyncInterval: 120,
};

async function loadDashboard(): Promise<DashboardData> {
  if (demoMode()) return demoDashboard();
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }

  try {
    // A missing table degrades to a sane default. Any other failure means the database did not
    // answer, and the catch below says so rather than showing an empty account (#765).
    // A merge that was undone counts and reads as restored, not merged.
    const restored = await restoredWorkoutIds(sql);
    const undone = [...restored];
    const [hevyConn, garminConn, counts, recent, syncLog, autoSync, pendingRow, routinesRow, timeZone] = await Promise.all([
      loadHevyConnection(sql),
      loadGarminConnection(sql),
      sql`
        SELECT
          count(*) FILTER (WHERE COALESCE(status, 'success') = 'success' AND NOT (hevy_id = ANY(${undone}::text[])))::int AS total,
          count(*) FILTER (
            WHERE COALESCE(status, 'success') = 'success' AND NOT (hevy_id = ANY(${undone}::text[]))
              AND synced_at >= (now() - interval '7 days')
          )::int AS week,
          count(*) FILTER (WHERE status = 'manual')::int AS marked,
          count(*) FILTER (WHERE status = 'skipped')::int AS skipped
        FROM synced_workouts
      `.catch(ifNoTable([] as Array<{ total: number; week: number; marked: number; skipped: number }>)),
      sql`
        SELECT hevy_id, title, synced_at, calories, avg_hr,
               garmin_activity_id, COALESCE(status, 'success') AS status, sync_method
        FROM synced_workouts
        ORDER BY synced_at DESC
        LIMIT 10
      `.catch(ifNoTable([] as RecentWorkout[])),
      sql`
        SELECT id, time, synced, skipped, failed, trigger
        FROM sync_log
        ORDER BY id DESC
        LIMIT 10
      `.catch(ifNoTable([] as SyncLogEntry[])),
      sql`
        SELECT value FROM app_cache WHERE key = 'auto_sync' LIMIT 1
      `.catch(ifNoTable([] as Array<{ value: unknown }>)),
      sql`SELECT count(*)::int AS n FROM pending_uploads`.catch(ifNoTable([] as Array<{ n: number }>)),
      sql`
        SELECT
          count(*)::int AS total,
          count(*) FILTER (
            WHERE hevy_routine_id IN (SELECT DISTINCT hevy_routine_id FROM routine_schedules)
          )::int AS scheduled
        FROM synced_routines
      `.catch(ifNoTable([] as Array<{ total: number; scheduled: number }>)),
      loadUserTimeZone(sql),
    ]);

    const autoSyncValue =
      autoSync[0]?.value && typeof autoSync[0].value === "object"
        ? (autoSync[0].value as Record<string, unknown>)
        : {};

    return {
      dbConfigured: true,
      // Only the stored or configured login counts: an old sync says nothing about today's (lib/connections.ts).
      hevyConnected: hevyConn.connected,
      garminConnected: garminConn.connected,
      totalSynced: counts[0]?.total ?? 0,
      syncedThisWeek: counts[0]?.week ?? 0,
      markedSynced: counts[0]?.marked ?? 0,
      skipped: counts[0]?.skipped ?? 0,
      pending: pendingRow[0]?.n ?? 0,
      routinesSynced: routinesRow[0]?.total ?? 0,
      routinesScheduled: routinesRow[0]?.scheduled ?? 0,
      recent: recent.map((r) => ({
        hevy_id: r.hevy_id,
        title: r.title ?? "",
        synced_at: r.synced_at ?? null,
        calories: Number(r.calories) || 0,
        avg_hr: r.avg_hr != null ? Number(r.avg_hr) : null,
        garmin_activity_id: r.garmin_activity_id ?? null,
        status: restored.has(r.hevy_id) ? "restored" : r.status,
        sync_method: r.sync_method ?? null,
      })),
      syncLog: syncLog.map((r) => ({
        id: Number(r.id),
        time: r.time ?? null,
        synced: Number(r.synced) || 0,
        skipped: Number(r.skipped) || 0,
        failed: Number(r.failed) || 0,
        trigger: r.trigger ?? "manual",
      })),
      autoSyncEnabled: Boolean(autoSyncValue.enabled),
      autoSyncInterval: Number(autoSyncValue.interval_minutes) || 120,
      strict: strictModeActive() ? ((await strictStatus(sql).catch(() => null)) as StrictStatusView | null) : null,
      timeZone,
    };
  } catch (error) {
    console.error("[loadDashboard] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
}

/** Audit H-25: why "Start live sync" and "Sync all" would be refused right now. */
function heldReason(s: StrictStatusView, language: Language): string | null {
  const t = dashboard[language];
  if (s.control.frozen || s.envStop) return t.heldStopped;
  if (s.writeBlock.blocked) return t.heldBlocked;
  const steps = goLiveSteps(s, language);
  return steps.length ? t.heldRelease(steps.join("; ")) : null;
}

function ConnectionBadge({ label, connected, language }: { label: string; connected: boolean; language: Language }) {
  const t = dashboard[language];
  return (
    <div className="flex items-center gap-2 rounded-lg bg-surface px-4 py-3 border border-border">
      <span
        className={`inline-block h-2.5 w-2.5 rounded-full ${
          connected ? "bg-success" : "bg-danger"
        }`}
        aria-hidden
      />
      <div className="flex flex-col leading-tight">
        <span className="text-sm font-medium text-text">{label}</span>
        <span className={`text-xs ${connected ? "text-success" : "text-text-muted"}`}>
          {connected ? t.connected : t.notConnected}
        </span>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: number | string;
  accent: string;
}) {
  return (
    <div className="rounded-xl bg-surface-elevated border border-border p-4">
      <div className="break-words text-xs text-text-muted">{label}</div>
      <div className={`mt-1 text-3xl font-semibold tabular-nums ${accent}`}>{value}</div>
    </div>
  );
}

function StatusPill({ status, syncMethod, language }: { status: string; syncMethod?: string | null; language: Language }) {
  return (
    <span className={`inline-block rounded-xl px-2.5 py-0.5 text-xs font-medium ${ledgerStatusClass(status)}`}>
      {ledgerStatusLabel(status, syncMethod, language)}
    </span>
  );
}

export default async function DashboardPage() {
  if (!demoMode()) await connection();
  const data = await loadDashboard();
  const language = await requestLanguage();
  const t = dashboard[language];
  const num = (n: number) => formatDisplayNumber(n, language);
  const date = (value: string | null) => formatDate(value, data.timeZone, "dateTime", "—", language);
  if (data.dbDown) return <DatabaseDownPage title={t.title} />;
  const strict = strictModeActive();
  const held = strict && data.strict ? heldReason(data.strict, language) : null;

  return (
    <main className="oui-page max-w-5xl">
      <header className="mb-6">
        <h1 className="oui-title">{t.title}</h1>
        <p className="mt-1 text-sm text-text-secondary">
          {strict ? t.introStrict : t.intro}
        </p>
      </header>

      {/* Strict mode: pulling upstream code into this fork is disabled, so no update banner. */}
      {!strict && <UpdateBanner />}

      {!data.dbConfigured && (
        <div className="mb-6 rounded-lg border border-warm/40 bg-warm-bg p-4 text-sm text-warm">
          {t.noDatabase}
        </div>
      )}

      {/* Connection badges */}
      <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <ConnectionBadge label="Hevy" connected={data.hevyConnected} language={language} />
        <ConnectionBadge label="Garmin Connect" connected={data.garminConnected} language={language} />
      </section>

      {data.dbConfigured && (!data.hevyConnected || !data.garminConnected) && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warm/40 bg-warm-bg p-4">
          <p className="text-sm text-warm">
            {!data.hevyConnected && !data.garminConnected
              ? t.connectBoth
              : !data.garminConnected
                ? t.garminMissing(strict)
                : t.hevyMissing}
          </p>
          <a
            href={withBasePath("/setup")}
            className="oui-button oui-button-tonal"
          >
            {!data.garminConnected ? t.connectGarmin : t.connectHevy}
          </a>
        </div>
      )}

      {/* Audit H-17: the main action first, then what waits for review, then the protection details. */}
      {strict && (
        <div className="mb-6">
          <SyncPanel ready={data.hevyConnected && data.garminConnected} strict={strict} />
        </div>
      )}
      {strict && <StrictPanel initial={data.strict ?? null} connected={data.hevyConnected && data.garminConnected} timeZone={data.timeZone ?? null} />}

      {/* Stat cards */}
      <section className="mb-8 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-3 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,max(9.5rem,30%)),1fr))]">
        <StatCard label={t.onGarmin} value={num(data.totalSynced)} accent="text-teal" />
        <StatCard label={t.markedSynced} value={num(data.markedSynced)} accent="text-warm" />
        <StatCard label={t.skipped} value={num(data.skipped)} accent="text-text-muted" />
        <StatCard label={t.pending} value={num(data.pending)} accent="text-warm" />
        <StatCard label={t.routinesSynced} value={num(data.routinesSynced)} accent="text-teal" />
        <StatCard label={t.syncedThisWeek} value={num(data.syncedThisWeek)} accent="text-text-secondary" />
      </section>

      {data.routinesSynced > 0 && (
        <section className="mb-8">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-elevated p-4">
            <div>
              <h3 className="text-sm font-semibold text-text">{t.routines}</h3>
              <p className="mt-0.5 text-xs text-text-muted tabular-nums">
                {t.routinesSummary(num(data.routinesSynced), num(data.routinesScheduled))}
              </p>
            </div>
            <a href={withBasePath("/routines")} className="inline-flex min-h-12 items-center text-xs font-medium text-teal underline">
              {t.manage}
            </a>
          </div>
        </section>
      )}

      {/* Sync controls (preview is dry-run; live upload is gated) */}
      <div className="mb-8 flex flex-col gap-4">
        {!strict && <SyncPanel ready={data.hevyConnected && data.garminConnected} strict={strict} />}
        {(held || !(data.hevyConnected && data.garminConnected)) && (
          <p id="sync-held" className="text-sm text-warning">
            {data.hevyConnected && data.garminConnected ? held : t.connectFirst}
          </p>
        )}
        <SyncLoop ready={data.hevyConnected && data.garminConnected} strict={strict} held={held} />
        <BatchSync ready={data.hevyConnected && data.garminConnected} onServer={serverSyncSchedule() != null} strict={strict} held={held} />
      </div>

      <div className="mb-8">
        {strict ? (
          <div className="oui-card flex flex-col gap-1">
            <span className="t-eyebrow">{t.automaticSync}</span>
            <p className="text-sm text-text">
              {withIdentifiers(automaticSyncSentence(data.strict ?? null, language))}
            </p>
          </div>
        ) : serverSyncSchedule() ? (
          <ServerSchedule schedule={serverSyncSchedule() ?? ""} language={language} />
        ) : (
          <AutoSyncToggle enabled={data.autoSyncEnabled} interval={data.autoSyncInterval} />
        )}
      </div>

      {!strict && <PipelineDiagram mappingCount={Object.keys(HEVY_TO_GARMIN).length} language={language} />}

      {/* Recent synced workouts */}
      <section className="mb-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-text">{t.recentWorkouts}</h2>
          {data.recent.length > 0 && (
            <a href={withBasePath("/history")} className="oui-button oui-button-text">
              {t.all}
            </a>
          )}
        </div>
        {data.recent.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
            {t.noWorkouts}
          </div>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface-elevated">
            {data.recent.map((w) => (
              <li
                key={w.hevy_id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-40 flex-1">
                  <div className="break-words text-sm font-medium text-text" data-user-title>
                    {w.title || t.untitled}
                  </div>
                  <div className="mt-0.5 text-xs tabular-nums text-text-muted">
                    {date(w.synced_at)}
                    {w.calories > 0 && <span>&nbsp;· {t.kcal(num(w.calories))}</span>}
                    {w.avg_hr != null && <span>&nbsp;· {t.bpmAvg(num(w.avg_hr))}</span>}
                  </div>
                </div>
                <StatusPill status={w.status} syncMethod={w.sync_method} language={language} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Sync log */}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-text">{t.syncLog}</h2>
        {data.syncLog.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
            {t.noRuns}
          </div>
        ) : (
          <div className="@container">
          {/* A narrow box lists the runs: five columns do not fit there. */}
          <ul aria-label={t.syncLog} className="divide-y divide-border rounded-xl border border-border bg-surface-elevated text-sm @[48rem]:hidden">
            {data.syncLog.map((entry) => (
              <li key={entry.id} className="px-3 py-3">
                <div className="tabular-nums text-text-secondary">{date(entry.time)}</div>
                <div className="text-text-muted">{syncTriggerLabel(entry.trigger, language)}</div>
                <dl className="mt-1 flex flex-wrap gap-x-4">
                  {([[t.synced, entry.synced, "text-success"], [t.skipped, entry.skipped, "text-text-muted"], [t.failed, entry.failed, entry.failed > 0 ? "text-danger" : "text-text-muted"]] as const).map(([name, count, color]) => (
                    <div key={name} className="flex gap-[0.3em] whitespace-nowrap">
                      <dt className="text-text-muted">{name}</dt>
                      <dd className={color}>{num(count)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          {/* A scrollable region must be reachable by keyboard (axe scrollable-region-focusable),
              as in /history; it first showed when automatic runs started writing rows here. */}
          <div className="hidden overflow-x-auto @[48rem]:block rounded-xl border border-border bg-surface-elevated" tabIndex={0} role="region" aria-label={t.syncLog}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-muted">
                  <th className="px-4 py-2 font-medium">{t.when}</th>
                  <th className="px-4 py-2 font-medium">{t.trigger}</th>
                  <th className="px-4 py-2 text-right font-medium">{t.synced}</th>
                  <th className="px-4 py-2 text-right font-medium">{t.skipped}</th>
                  <th className="px-4 py-2 text-right font-medium">{t.failed}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.syncLog.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-4 py-2 tabular-nums text-text-secondary">{date(entry.time)}</td>
                    <td className="px-4 py-2 text-text-secondary">{syncTriggerLabel(entry.trigger, language)}</td>
                    <td className="px-4 py-2 text-right text-success">{num(entry.synced)}</td>
                    <td className="px-4 py-2 text-right text-text-muted">{num(entry.skipped)}</td>
                    <td
                      className={`px-4 py-2 text-right ${
                        entry.failed > 0 ? "text-danger" : "text-text-muted"
                      }`}
                    >
                      {num(entry.failed)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>
        )}
      </section>

      <VersionFooterView version={getVersionInfo()} language={language} />
    </main>
  );
}
