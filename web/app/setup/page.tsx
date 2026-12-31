import type { Metadata } from "next";
import { Fragment } from "react";
import { access } from "@/lib/i18n/access";
import { requestLanguage } from "@/lib/i18n/server";
import type { Language } from "@/lib/language";
import { getDb } from "@/lib/db";
import { demoMode } from "@/lib/demo";
import { demoSetup } from "@/lib/demo-data";
import { authEnabled, productionRuntime } from "@/lib/auth";
import { loadGarminConnection, loadHevyConnection, type Connection } from "@/lib/connections";
import { ConnectHevy } from "@/components/connect-hevy";
import { ConnectGarmin } from "@/components/connect-garmin";
import { directGarminLogin } from "@/lib/direct-login-flag";
import { configuredLoginWorker } from "@/lib/garmin-login-worker";
import { SetupTimezone } from "@/components/setup-timezone";
import { strictModeActive } from "@/lib/strict-mode";
import { formatDate } from "@/lib/format-date";
import { DatabaseDownPage } from "@/components/database-down";
import { ifNoTable } from "@/lib/missing-table";
import { Identifier } from "@/components/identifiers";

import { connection } from "next/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: access[await requestLanguage()].setupTitle };
}

// Self-hosted, this reads Postgres per request and renders dynamically. The public
// demo has no database and serves fixed sample data, so it prerenders as a static
// page. The connection() call in the component forces the dynamic render off the
// demo; leaving it out in demo mode lets the page be prerendered at build.

interface SetupData {
  /** The database did not answer, as opposed to answering with nothing (#765). */
  dbDown?: boolean;
  dbConfigured: boolean;
  hevy: Connection;
  garmin: Connection;
  /** user_profile.timezone, or null when nothing has been chosen yet (#639). */
  timezone: string | null;
}

const NONE: Connection = { connected: false, connectedAt: null };
const EMPTY: SetupData = { dbConfigured: false, hevy: NONE, garmin: NONE, timezone: null };

async function loadSetup(): Promise<SetupData> {
  if (demoMode()) return demoSetup();
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return EMPTY;
  }
  let hevy: Connection;
  let garmin: Connection;
  let profile: Array<{ value: unknown }>;
  try {
    // The connection reads throw when the database does not answer (only a missing table reads as
    // "not connected"). That crashed the page into Next's bare error screen; it now says so (#765).
    [hevy, garmin, profile] = await Promise.all([
      loadHevyConnection(sql),
      loadGarminConnection(sql),
      sql`SELECT value FROM app_cache WHERE key = 'user_profile' LIMIT 1`.catch(ifNoTable([] as Array<{ value: unknown }>)),
    ]);
  } catch (error) {
    console.error("[loadSetup] the database did not answer:", (error as Error)?.message ?? error);
    return { ...EMPTY, dbConfigured: true, dbDown: true };
  }
  const raw = profile[0]?.value;
  const tz =
    raw && typeof raw === "object" && typeof (raw as { timezone?: unknown }).timezone === "string"
      ? ((raw as { timezone: string }).timezone.trim() || null)
      : null;
  return { dbConfigured: true, hevy, garmin, timezone: tz };
}

/**
 * `labels` exists because a timezone is not a connection (#639). Reusing this
 * dot unchanged put "Not connected" under the Timezone heading, which reads as
 * a broken integration rather than a field nobody has filled in yet.
 */
function StatusDot({
  connected,
  labels,
  tone = "bg-danger",
}: {
  connected: boolean;
  labels: [string, string];
  /** A missing timezone is not a failure, so it should not be red like one. */
  tone?: string;
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className={`inline-block h-2.5 w-2.5 rounded-full ${connected ? "bg-success" : tone}`}
        aria-hidden
      />
      <span className={`text-xs ${connected ? "text-success" : "text-text-muted"}`}>
        {connected ? labels[0] : labels[1]}
      </span>
    </span>
  );
}

/** A catalog sentence with its {names} replaced by marked-up elements, in the language's own order. */
function fill(template: string, parts: Record<string, React.ReactNode>) {
  return template.split(/\{(\w+)\}/).map((piece, i) => <Fragment key={i}>{i % 2 ? parts[piece] : piece}</Fragment>);
}

/* A production deploy with no password: the proxy serves only this page and the login page
   (#550), so the connect forms would only fail. Say what to do instead. */
function SetPasswordFirst({ language }: { language: Language }) {
  const t = access[language];
  const code = (value: string) => <Identifier value={value} className="rounded bg-surface px-1" />;
  return (
    <main className="oui-page max-w-3xl">
      <header className="mb-6">
        <h1 className="oui-title">{t.passwordFirstTitle}</h1>
        <p className="mt-1 text-sm text-text-secondary">{t.passwordFirstIntro}</p>
      </header>
      <section
        data-testid="set-password-first"
        className="rounded-xl border border-warm/40 bg-warm-bg p-5 text-sm text-text"
      >
        <ol className="list-decimal space-y-2 pl-5">
          {/* Vercel's own menu names stay as Vercel writes them. */}
          <li>{fill(t.stepOpen, { settings: <strong>Settings</strong>, variables: <strong>Environment Variables</strong> })}</li>
          <li>{fill(t.stepAdd, { password: code("H2G_PASSWORD"), secret: code("HEVY2GARMIN_SECRET") })}</li>
          <li>{t.stepRedeploy}</li>
        </ol>
        <p className="mt-4 text-xs text-text-muted">{fill(t.selfHosting, { command: code("next start") })}</p>
      </section>
    </main>
  );
}

export default async function SetupPage() {
  if (!demoMode()) await connection();
  // The public demo is read-only and has no owner to set a password, so it shows
  // the connected sample here rather than the password prompt, the same choice the
  // proxy makes for every demo page (#634).
  const language = await requestLanguage();
  const t = access[language];
  if (productionRuntime() && !authEnabled() && !demoMode()) return <SetPasswordFirst language={language} />;
  const data = await loadSetup();
  if (data.dbDown) return <DatabaseDownPage title={t.setupTitle} />;
  const hevyConnected = data.hevy.connected;
  const garminConnected = data.garmin.connected;
  const connectionLabels: [string, string] = [t.connected, t.notConnected];
  // No-break spaces: a date never breaks over two lines.
  const day = (value: string) => formatDate(value, data.timezone, "date", "", language).replace(/ /g, "\u00a0");

  return (
    <main className="oui-page max-w-3xl">
      <header className="mb-6">
        <h1 className="oui-title">{t.setupTitle}</h1>
        <p className="mt-1 text-sm text-text-secondary">{t.setupIntro}</p>
      </header>

      {!data.dbConfigured && (
        <div className="mb-6 rounded-lg border border-warm/40 bg-warm-bg p-4 text-sm text-warm">
          {t.noDatabase}
        </div>
      )}

      {/* Hevy */}
      <section className="mb-6 rounded-xl border border-border bg-surface-elevated p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-text">Hevy</h2>
          <StatusDot connected={hevyConnected} labels={connectionLabels} />
        </div>
        {hevyConnected && data.hevy.connectedAt && (
          <p className="mb-3 text-xs text-text-muted">
            {t.connectedOn(day(data.hevy.connectedAt))}
          </p>
        )}
        <ConnectHevy connected={hevyConnected} />
      </section>

      {/* Garmin */}
      <section className="rounded-xl border border-border bg-surface-elevated p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-text">Garmin Connect</h2>
          <StatusDot connected={garminConnected} labels={connectionLabels} />
        </div>
        {garminConnected && data.garmin.connectedAt && (
          <p className="mb-3 text-xs text-text-muted">
            {t.connectedOn(day(data.garmin.connectedAt))}
          </p>
        )}
        <ConnectGarmin
          connected={garminConnected}
          loginService={directGarminLogin() ? "direct" : configuredLoginWorker() ? "worker" : "none"}
        />
      </section>

      {/* Timezone (#639). Last, because it only matters once something can sync,
          and first-time users should not meet a text field before the two
          connections that actually gate everything. */}
      <section className="mt-6 rounded-xl border border-border bg-surface-elevated p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-text">{t.timezone}</h2>
          <StatusDot connected={data.timezone !== null} labels={[t.set, t.notSet]} tone="bg-text-muted" />
        </div>
        <SetupTimezone current={data.timezone} strict={strictModeActive()} />
      </section>
    </main>
  );
}
