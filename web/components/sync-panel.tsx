"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { EngineReason } from "@/components/technical-details";
import { withBasePath } from "@/lib/base-path";
import { isMerged, outcomeLine, previewLine, type PreviewLike } from "@/lib/strict-preview";
import { syncResultLabel } from "@/lib/status-labels";
import { dashboard } from "@/lib/i18n/dashboard";
import { useLanguage } from "@/components/language-provider";
import { formatDisplayNumber } from "@/lib/language";
import { serverMessage } from "@/lib/i18n/server-messages";

/** Mirrors the SyncOneResult shape returned by /api/sync-one. */
interface SyncResult {
  status: "synced" | "skipped" | "deferred" | "dry_run" | "none" | "error";
  dryRun: boolean;
  wouldUpload: boolean;
  dedupDecision: string;
  workout: { hevy_id: string; title: string | null; start_time: string | null } | null;
  fitStats: {
    exercises: number;
    totalSets: number;
    calories: number;
    avgHr: number | null;
    durationS: number;
  } | null;
  existingGarminActivityId: number | null;
  garminActivityId: number | null;
  remaining: number;
  syncMethod: "upload" | "match" | null;
  error: string | null;
  /** Strict mode: the previewed plan; a live sync confirms exactly this plan for this workout. */
  planSha256?: string | null;
  /** Strict mode only: the engine's answer (status, reason, target activity, plan). */
  strict?: PreviewLike["strict"];
}

const STATUS_STYLE: Record<string, string> = {
  synced: "bg-success-bg text-success",
  dry_run: "bg-teal-bg text-on-teal-bg",
  skipped: "bg-surface-active text-text-muted",
  deferred: "bg-warm-bg text-warm",
  none: "bg-surface-active text-text-muted",
  error: "bg-danger-bg text-danger",
};

/**
 * Sync controls for the dashboard.
 *
 * "Preview" runs /api/sync-one in its default DRY-RUN mode: it computes what the
 * next sync WOULD do (which workout, whether it would upload or match an
 * existing Garmin activity) without writing anything to Garmin or the DB.
 *
 * "Sync now" opts into a real write (?live=1): an upload, or in strict mode a
 * merge into the previewed workout's watch activity. Because a bad write can
 * create a duplicate or change the watch activity, it is guarded behind an
 * explicit inline confirmation, worded for the mode, and the server
 * independently requires authorization before it will run live.
 */
export function SyncPanel({ ready, strict = false }: { ready: boolean; strict?: boolean }) {
  const router = useRouter();
  const language = useLanguage();
  const t = dashboard[language];
  const num = (n: number) => formatDisplayNumber(n, language);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [busy, setBusy] = useState<null | "preview" | "live">(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmLive, setConfirmLive] = useState(false);

  // Strict mode: "Sync now" confirms the previewed workout and plan, nothing else.
  const previewed = strict && result?.status === "dry_run" && result.workout?.hevy_id && result.planSha256 ? { hevyId: result.workout.hevy_id, planSha256: result.planSha256 } : null;

  // After a confirm that did not end in a merge, "Preview" looks at the same workout again, not at the next one (audits N33, N39).
  const [again, setAgain] = useState<string | undefined>();

  const needPerson = result?.strict?.status === "none" ? result.strict.needPerson ?? 0 : 0;
  const line = needPerson
    ? { text: `${t.loopStop.passed_over} ${t.needPerson(needPerson, num(needPerson))}`, detail: null }
    : result ? (result.dryRun ? previewLine(result) : outcomeLine(result)) : null;

  async function run(live: boolean) {
    setBusy(live ? "live" : "preview");
    setError(null);
    try {
      const target = live ? previewed?.hevyId : again;
      if (live) setAgain(target); // also when no answer comes back
      const url = `${target ? `/api/sync/${encodeURIComponent(target)}` : "/api/sync-one"}${live ? "?live=1" : ""}`;
      const res = await fetch(withBasePath(url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(live ? (strict && previewed ? { live: 1, planSha256: previewed.planSha256 } : { live: 1 }) : {}),
      });
      const d = (await res.json().catch(() => ({}))) as SyncResult & { error?: string };
      if (!res.ok) {
        setError(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      setResult(d);
      setAgain(live && !isMerged(d) ? target : undefined);
      setConfirmLive(false);
    } catch (err) {
      setError(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setBusy(null);
      if (live) router.refresh();
    }
  }

  return (
    <section className="rounded-xl border border-border bg-surface-elevated p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-text">{t.runSync}</h2>
          <p className="mt-0.5 text-sm text-text-secondary">
            {strict
              ? t.runSyncStrict
              : t.runSyncUpload}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => run(false)}
            disabled={busy !== null}
            className="oui-button oui-button-tonal"
          >
            {busy === "preview" ? t.previewing : t.preview}
          </button>
          {!confirmLive ? (
            <button
              type="button"
              onClick={() => setConfirmLive(true)}
              disabled={busy !== null || !ready || (strict && !previewed)}
              title={ready && strict && !previewed ? t.previewFirst : undefined}
              className="oui-button oui-button-primary"
            >
              {t.syncNow}
            </button>
          ) : (
            <span className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => run(true)}
                disabled={busy !== null}
                className="oui-button oui-button-primary"
              >
                {busy === "live" ? t.syncing : strict ? t.confirmMerge : t.confirmUpload}
              </button>
              <button
                type="button"
                onClick={() => setConfirmLive(false)}
                disabled={busy !== null}
                className="oui-button oui-button-tonal"
              >
                {t.cancel}
              </button>
            </span>
          )}
        </div>
      </div>

      {!ready && <p className="mt-3 text-sm text-warning">{t.connectFirst}</p>}

      {confirmLive && (
        <p className="mt-3 rounded-lg border border-warm/40 bg-warm-bg p-3 text-xs text-warm">
          {strict
            ? t.warnMergeOne
            : t.warnUploadOne}
        </p>
      )}

      {error && (
        <p className="mt-3 rounded-lg border border-danger/40 bg-danger-bg p-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <div role="status">
      {result && (
        <div className="mt-4 rounded-lg border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
                STATUS_STYLE[result.status] ?? "bg-surface-active text-text-secondary"
              }`}
            >
              {result.dryRun ? t.preview : syncResultLabel(result.status, strict, language, result.strict?.code)}
            </span>
            <span className="text-sm text-text">
              {line !== null ? serverMessage(line.text, language) : (t.decisions[result.dedupDecision] ?? result.dedupDecision)}
            </span>
          </div>

          {line?.detail && <EngineReason label={t.technicalDetails} text={serverMessage(line.detail, language)} />}

          {result.workout && (
            <div className="mt-3 text-sm">
              <div className="font-medium text-text">
                {result.workout.title || t.untitled}
              </div>
              {result.fitStats && (
                <div className="mt-1 text-xs text-text-muted tabular-nums">
                  {t.exercises(result.fitStats.exercises, num(result.fitStats.exercises))}&nbsp;· {t.sets(result.fitStats.totalSets, num(result.fitStats.totalSets))}&nbsp;·{" "}
                  {t.kcal(num(result.fitStats.calories))}
                  {result.fitStats.avgHr != null && <>&nbsp;· {t.bpmAvg(num(result.fitStats.avgHr))}</>}&nbsp;·{" "}
                  {t.duration(Math.floor(Math.round(result.fitStats.durationS / 60) / 60), Math.round(result.fitStats.durationS / 60) % 60)}
                </div>
              )}
            </div>
          )}

          {(result.garminActivityId || result.existingGarminActivityId) && (
            <div className="mt-2 text-xs text-text-muted">
              {t.garminActivity((result.garminActivityId ?? result.existingGarminActivityId)!, result.syncMethod === "match")}
            </div>
          )}

          {!strict && (
            <div className="mt-2 text-xs text-text-muted">
              {t.leftToConsider(result.remaining, num(result.remaining))}
            </div>
          )}
        </div>
      )}
      </div>
    </section>
  );
}
