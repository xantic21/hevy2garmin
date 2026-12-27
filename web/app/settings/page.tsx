import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoSettings } from "@/lib/demo-data";
import { DatabaseDownPage } from "@/components/database-down";
import { ifNoTable } from "@/lib/missing-table";
import { SettingsForm } from "@/components/settings-form";
import { strictModeActive } from "@/lib/strict-mode";
import { strictStatus } from "@/lib/strict-sync";
import { automaticSyncSentence } from "@/lib/automatic-sync-state";
import type { GoLiveState } from "@/lib/go-live-steps";
import { DangerZone } from "@/components/danger-zone";
import { WeightConverter } from "@/components/weight-converter";
import { SessionsCard } from "@/components/sessions-card";
import { ThemeChoiceField } from "@/components/theme-choice";
import { LanguageChoiceField } from "@/components/language-choice";
import { requestLanguage, requestLanguageChoice } from "@/lib/i18n/server";
import { settings } from "@/lib/i18n/settings";
import { common } from "@/lib/i18n/common";
import { formatDisplayNumber, type Language } from "@/lib/language";
import { ScanDuplicates } from "@/components/scan-duplicates";
import { KeptSets } from "@/components/kept-sets";
import { loadKeptSets, type KeptSets as Kept } from "@/lib/workout-sets";
import { serverSyncSchedule } from "@/lib/server-schedule";
import { formatDate } from "@/lib/format-date";
import { weightUnit } from "@/lib/weight-units";

import { connection } from "next/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: settings[await requestLanguage()].title };
}

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface PlatformRow {
  platform: string;
  auth_type: string;
  status: string;
  connected_at: string | null;
  expires_at: string | null;
}

interface ConfigEntry {
  key: string;
  value: Record<string, unknown>;
  updated_at: string | null;
}

interface SettingsData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  platforms: PlatformRow[];
  config: ConfigEntry[];
  syncedCount: number;
  /** The kept exercises and sets (#918). */
  keptSets: Kept;
  /** Strict mode's live status, or null when it could not be read. */
  strict?: GoLiveState | null;
}

const EMPTY: SettingsData = { dbConfigured: false, platforms: [], config: [], syncedCount: 0, keptSets: { enabled: true, complete: true, count: 0 } };

// The user-editable config the Python app persists to app_cache (config.py).
const CONFIG_KEYS = ["user_profile", "timing", "hr_fusion", "merge_settings", "auto_sync", "sync_window", "display_units"];

async function loadSettings(): Promise<SettingsData> {
  if (demoMode()) return demoSettings();
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }

  try {
    const [platforms, config, counts, keptSets] = await Promise.all([
      sql`
        SELECT platform, auth_type, status, connected_at, expires_at
        FROM platform_credentials
        ORDER BY platform ASC
      `.catch(ifNoTable([] as PlatformRow[])),
      sql`
        SELECT key, value, updated_at
        FROM app_cache
        WHERE key = ANY(${CONFIG_KEYS})
        ORDER BY key ASC
      `.catch(ifNoTable([] as ConfigEntry[])),
      sql`SELECT count(*)::int AS n FROM synced_workouts`.catch(ifNoTable([] as Array<{ n: number }>)),
      loadKeptSets(sql),
    ]);

    return {
      dbConfigured: true,
      syncedCount: Number(counts[0]?.n ?? 0),
      keptSets,
      strict: strictModeActive() ? await strictStatus(sql).catch(() => null) : null,
      platforms: platforms.map((p) => ({
        platform: p.platform,
        auth_type: p.auth_type ?? "",
        status: p.status ?? "disconnected",
        connected_at: p.connected_at ?? null,
        expires_at: p.expires_at ?? null,
      })),
      config: config.map((c) => ({
        key: c.key,
        // The postgres driver returns JSONB as a parsed object already.
        value:
          c.value && typeof c.value === "object"
            ? (c.value as Record<string, unknown>)
            : {},
        updated_at: c.updated_at ?? null,
      })),
    };
  } catch (error) {
    console.error("[loadSettings] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
}

function titleCase(key: string): string {
  return key
    .split("_")
    .map((w, i) => (i ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

function configName(key: string, language: Language): string {
  return settings[language].configNames[key] ?? titleCase(key);
}

function fmtValue(value: unknown, language: Language): string {
  if (value === null || value === undefined || value === "") return settings[language].notSet;
  if (typeof value === "boolean") return value ? settings[language].on : settings[language].off;
  // No grouping: a birth year is a number too.
  if (typeof value === "number" && language !== "en") return formatDisplayNumber(value, language, { useGrouping: false, maximumFractionDigits: 10 });
  if (Array.isArray(value)) return value.length ? value.join(", ") : "—";
  if (typeof value === "object") return JSON.stringify(value);
  // A stored calendar day reads like every other date here.
  if (typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value)) return formatDate(value, "UTC", "date", value, language);
  return String(value);
}

function StatusPill({ status, language }: { status: string; language: Language }) {
  const connected = status === "connected" || status === "active";
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
        connected ? "bg-success/15 text-success" : "bg-surface-active text-text-muted"
      }`}
    >
      {settings[language].statusNames[status] ?? status}
    </span>
  );
}

export default async function SettingsPage() {
  if (!demoMode()) await connection();
  const data = await loadSettings();
  const language = await requestLanguage();
  const t = settings[language];
  if (data.dbDown) return <DatabaseDownPage title={t.title} />;
  const cfg = (key: string): Record<string, unknown> =>
    data.config.find((c) => c.key === key)?.value ?? {};
  const autoSync = cfg("auto_sync");
  const hrFusion = cfg("hr_fusion");
  const merge = cfg("merge_settings");
  const profile = cfg("user_profile");
  const timing = cfg("timing");
  const syncWindow = cfg("sync_window");
  const numOrNull = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));
  // Every date in the zone the user saved (the same profile row the form edits).
  const timeZone = typeof profile.timezone === "string" ? profile.timezone : null;
  const fmtDate = (value: string | null) => formatDate(value, timeZone, "dateTimeYear", "—", language);

  return (
    <main className="oui-page max-w-5xl">
      <header className="mb-4">
        <h1 className="oui-title">{t.title}</h1>
        <p className="mt-1 text-sm text-text-secondary">
          {t.subtitle}
        </p>
      </header>

      <div className="mb-6 rounded-lg border border-border bg-surface p-4 text-sm text-text-muted">
        {t.intro}
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/setup" className="oui-button oui-button-tonal">
            {common[language].setup}
          </Link>
          <Link href="/mappings" className="oui-button oui-button-tonal">
            {common[language].mappings}
          </Link>
        </div>
      </div>

      <ThemeChoiceField />
      {/* The public demo is English only. */}
      {!demoMode() && <LanguageChoiceField initial={await requestLanguageChoice()} />}

      {!data.dbConfigured && (
        <div className="mb-6 rounded-lg border border-warm/40 bg-warm/10 p-4 text-sm text-warm">
          {t.noDatabase}
        </div>
      )}

      {/* Connections */}
      <section className="mb-8">
        <h2 className="mb-3 text-lg font-semibold text-text">{t.connections}</h2>
        {data.platforms.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
            {t.noConnections}
          </div>
        ) : (
          <>
            <ul className="space-y-3 sm:hidden" aria-label={t.platformConnections}>
              {data.platforms.map((p) => (
                <li key={p.platform} className="oui-card">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold text-text">{p.platform}</h3>
                    <StatusPill status={p.status} language={language} />
                  </div>
                  <dl className="mt-3 space-y-3 text-sm text-text-secondary">
                    <div><dt className="font-semibold">{t.auth}</dt><dd>{p.auth_type || "—"}</dd></div>
                    <div><dt className="font-semibold">{t.connected}</dt><dd className="tabular-nums">{fmtDate(p.connected_at)}</dd></div>
                    <div><dt className="font-semibold">{t.expires}</dt><dd className="tabular-nums">{fmtDate(p.expires_at)}</dd></div>
                  </dl>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface-elevated sm:block" tabIndex={0} role="region" aria-label={t.platformConnections}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-muted">
                  <th className="px-4 py-2 font-medium">{t.platform}</th>
                  <th className="px-4 py-2 font-medium">{t.auth}</th>
                  <th className="px-4 py-2 font-medium">{t.status}</th>
                  <th className="px-4 py-2 font-medium">{t.connected}</th>
                  <th className="px-4 py-2 font-medium">{t.expires}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.platforms.map((p) => (
                  <tr key={p.platform}>
                    <td className="px-4 py-2 font-medium text-text">{p.platform}</td>
                    <td className="px-4 py-2 text-text-secondary">
                      {p.auth_type || "—"}
                    </td>
                    <td className="px-4 py-2">
                      <StatusPill status={p.status} language={language} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 tabular-nums text-text-muted">
                      {fmtDate(p.connected_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 tabular-nums text-text-muted">
                      {fmtDate(p.expires_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </section>

      {/* Editable config */}
      <section className="mb-8">
        <h2 className="mb-3 text-lg font-semibold text-text">{t.configuration}</h2>
        <SettingsForm
          strict={strictModeActive()}
          automaticSentence={automaticSyncSentence(data.strict ?? null, language)}
          githubTokenSet={data.platforms.some((r) => r.platform === "github" && r.status === "active")}
          serverSchedule={serverSyncSchedule()}
          autoSyncEnabled={Boolean(autoSync.enabled)}
          autoSyncInterval={Number(autoSync.interval_minutes) || 120}
          hrFusionEnabled={hrFusion.enabled == null ? true : Boolean(hrFusion.enabled)}
          mergeWatchStrategy={String(merge.merge_watch_strategy ?? "merge")}
          weightKg={numOrNull(profile.weight_kg)}
          weightUnit={weightUnit(cfg("display_units").weight)}
          birthYear={numOrNull(profile.birth_year)}
          sex={profile.sex != null ? String(profile.sex) : null}
          vo2max={numOrNull(profile.vo2max)}
          timezone={profile.timezone != null ? String(profile.timezone) : null}
          syncStartDate={syncWindow.start_date != null ? String(syncWindow.start_date) : null}
          mergeMode={Boolean(merge.merge_mode)}
          descriptionEnabled={Boolean(merge.description_enabled)}
          mergeOverlapPct={numOrNull(merge.merge_overlap_pct)}
          mergeMaxDriftMin={numOrNull(merge.merge_max_drift_min)}
          mergeActivityTypes={Array.isArray(merge.merge_activity_types) ? (merge.merge_activity_types as unknown[]).map(String) : []}
          workingSetSeconds={numOrNull(timing.working_set_seconds)}
          warmupSetSeconds={numOrNull(timing.warmup_set_seconds)}
          restBetweenSetsSeconds={numOrNull(timing.rest_between_sets_seconds)}
          restBetweenExercisesSeconds={numOrNull(timing.rest_between_exercises_seconds)}
        />
        {/* Outside the form, so Enter in the converter doesn't save the settings. */}
        <WeightConverter />
      </section>

      {/* All stored config (read-only reference) */}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-text">{t.storedConfig}</h2>
        {data.config.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
            {t.noConfig}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {data.config.map((c) => (
              <div
                key={c.key}
                className="rounded-xl border border-border bg-surface-elevated p-4"
              >
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-text">
                    {configName(c.key, language)}
                  </h3>
                  <span className="text-xs tabular-nums text-text-muted">
                    {fmtDate(c.updated_at)}
                  </span>
                </div>
                <dl className="space-y-1">
                  {Object.entries(c.value).map(([k, v]) => (
                    <div
                      key={k}
                      className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"
                    >
                      <dt className="text-text-muted">{configName(k, language)}</dt>
                      <dd className="ml-auto min-w-0 text-right font-medium tabular-nums text-text-secondary">
                        {fmtValue(v, language)}
                      </dd>
                    </div>
                  ))}
                  {Object.keys(c.value).length === 0 && (
                    <p className="text-xs text-text-muted">{t.empty}</p>
                  )}
                </dl>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Sessions & security */}
      <section className="mt-8">
        <h2 className="mb-3 text-lg font-semibold text-text">{t.sessions}</h2>
        <SessionsCard />
      </section>

      {/* Maintenance */}
      <section className="mt-8">
        <h2 className="mb-3 text-lg font-semibold text-text">{t.maintenance}</h2>
        {data.dbConfigured && <KeptSets initial={data.keptSets} />}
        <ScanDuplicates />
      </section>

      {/* Danger zone: unsync-all is locked in strict mode (it would let workouts be written twice). */}
      {!strictModeActive() && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold text-danger">{t.dangerZone}</h2>
          <DangerZone syncedCount={data.syncedCount} />
        </section>
      )}
    </main>
  );
}
