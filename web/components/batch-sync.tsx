"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { EngineReason } from "@/components/technical-details";
import { withBasePath } from "@/lib/base-path";
import { dashboard } from "@/lib/i18n/dashboard";
import { useLanguage } from "@/components/language-provider";
import { formatDisplayNumber, type Language } from "@/lib/language";
import { serverMessage } from "@/lib/i18n/server-messages";

interface BatchResult {
  dryRun: boolean;
  mode: "preview" | "dispatch" | "inline";
  candidates?: number;
  triggered?: boolean;
  ran?: number;
  totalSynced?: number;
  totalSkipped?: number;
  totalDeferred?: number;
  totalError?: number;
  error?: string;
  /** Strict live batch: one entry per workout tried, `more` while candidates remain. */
  runs?: Array<{ status: string; error?: string | null; strict?: { reason?: string | null; garminUnavailable?: string } }>;
  /** Strict preview: the next workout, and how many were passed over on the way to it. */
  preview?: StrictPreview;
  passed?: number;
  more?: boolean;
  /** Strict live batch: workouts left out because an earlier write needs a person. */
  needPerson?: number;
  tried?: string[];
}

interface StrictPreview {
  workout?: { title?: string | null } | null;
  strict?: { status?: string; reason?: string | null; incomplete?: boolean; needPerson?: number } | null;
}

/** Audit H-03: the strict preview looks at one workout, so it names it and gives no total. */
export function strictPreview(p: StrictPreview, passed: number, language: Language): string {
  const t = dashboard[language];
  const num = (n: number) => formatDisplayNumber(n, language);
  if (p.strict?.status === "dry_run") return t.previewNext(p.workout?.title || "—");
  if (p.strict?.status === "none") {
    if (p.strict.incomplete) return t.loopStop.incomplete;
    const n = p.strict.needPerson ?? 0;
    const left = n ? ` ${t.needPerson(n, num(n))}` : "";
    if (passed) return t.previewNoneNow(passed, num(passed)) + left;
    return left ? t.loopStop.passed_over + left : t.nothingToSync;
  }
  return t.previewNoneNow(passed + 1, num(passed + 1));
}

/** Strict: why a batch stopped (a go-live gate, a freeze, an open write, Garmin unreadable). */
export function stopReason(runs: BatchResult["runs"]): string | null {
  return runs?.find((r) => r.status === "deferred" && r.error)?.error ?? runs?.find((r) => r.strict?.garminUnavailable)?.strict?.reason ?? null;
}

/**
 * Batch "Sync all" for the dashboard.
 *
 * "Preview all" runs /api/sync in dry-run and reports how many workouts would
 * sync. "Sync all" opts into a real batch (?live=1): on a deployed instance it
 * triggers the sync GitHub Action (repository_dispatch); locally it loops the
 * sync engine; in strict mode it merges each workout into its watch activity on
 * this server instead. Because a batch writes many activities, it is guarded
 * behind an inline confirmation, and the server independently requires
 * authorization.
 */
export function BatchSync({ ready, onServer = false, strict = false, held = null }: { ready: boolean; onServer?: boolean; strict?: boolean; held?: string | null }) {
  const router = useRouter();
  const language = useLanguage();
  const t = dashboard[language];
  const num = (n: number) => formatDisplayNumber(n, language);
  const [result, setResult] = useState<BatchResult | null>(null);
  const [busy, setBusy] = useState<null | "preview" | "live">(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  async function run(live: boolean) {
    setBusy(live ? "live" : "preview");
    setError(null);
    try {
      // A strict "Sync all" runs as short requests (each within the function
      // limit); the server says `more` while candidates remain.
      let exclude: string[] = [];
      let d: BatchResult = {} as BatchResult;
      const all: NonNullable<BatchResult["runs"]> = [];
      for (let round = 0; round < 50; round++) {
        const res = await fetch(withBasePath(`/api/sync${live ? "?live=1" : ""}`), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(live ? { live: 1, exclude } : {}),
        });
        d = (await res.json().catch(() => ({}))) as BatchResult;
        if (!res.ok) {
          setError(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
          return;
        }
        all.push(...(d.runs ?? []));
        if (!live || !d.more || !Array.isArray(d.tried)) break;
        exclude = d.tried;
      }
      if (live && all.length) {
        const count = (...s: string[]) => all.filter((r) => s.includes(r.status)).length;
        d = {
          ...d,
          runs: all,
          totalSynced: count("synced"),
          totalSkipped: count("skipped", "merge_pending"),
          totalDeferred: count("deferred", "needs_review"),
          totalError: count("failed", "processing"),
        };
      }
      setResult(d);
      setConfirm(false);
    } catch (err) {
      setError(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setBusy(null);
      if (live) router.refresh();
    }
  }

  const stoppedReason = stopReason(result?.runs);
  // The engine's own reason stands folded under the sentence (audit H-09).
  const previewStatus = result?.preview?.strict?.status;
  const technical = stoppedReason ?? (previewStatus && previewStatus !== "none" && previewStatus !== "dry_run" ? result?.preview?.strict?.reason : null);

  return (
    <section className="rounded-xl border border-border bg-surface-elevated p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-text">{t.syncEverything}</h2>
          <p className="mt-0.5 text-sm text-text-secondary">
            {strict
              ? t.batchStrict
              : t.batchUpload(onServer)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => run(false)}
            disabled={busy !== null}
            className="oui-button oui-button-tonal"
          >
            {busy === "preview" ? t.checking : t.previewAll}
          </button>
          {!confirm ? (
            <button
              type="button"
              onClick={() => setConfirm(true)}
              disabled={busy !== null || !ready || held !== null}
              aria-describedby={!ready || held !== null ? "sync-held" : undefined}
              className="oui-button oui-button-primary"
            >
              {t.syncAll}
            </button>
          ) : (
            <span className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => run(true)}
                disabled={busy !== null}
                className="oui-button oui-button-primary"
              >
                {busy === "live" ? t.starting : t.confirmSyncAll}
              </button>
              <button
                type="button"
                onClick={() => setConfirm(false)}
                disabled={busy !== null}
                className="oui-button oui-button-tonal"
              >
                {t.cancel}
              </button>
            </span>
          )}
        </div>
      </div>

      {confirm && (
        <p className="mt-3 rounded-lg border border-warm/40 bg-warm-bg p-3 text-xs text-warm">
          {strict
            ? t.warnMergeAll
            : t.warnUploadAll}
        </p>
      )}

      {error && (
        <p className="mt-3 rounded-lg border border-danger/40 bg-danger-bg p-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <div role="status">
      {result && (
        <div className="mt-4 rounded-lg border border-border bg-surface p-4 text-sm">
          {result.mode === "preview" && (
            <span className="text-text">
              {result.preview?.strict
                ? strictPreview(result.preview, result.passed ?? 0, language)
                : result.candidates === 0
                  ? t.nothingToSync
                  : t.wouldSync(result.candidates ?? 0, num(result.candidates ?? 0))}
            </span>
          )}
          {result.mode === "dispatch" && (
            <span className="text-success">
              {t.dispatched}
            </span>
          )}
          {result.mode === "inline" && (
            <span className="text-text tabular-nums">
              {t.batchSummary(
                num(result.totalSynced ?? 0),
                num(result.totalSkipped ?? 0),
                result.totalDeferred ? num(result.totalDeferred) : null,
                result.totalError ? num(result.totalError) : null,
              )}
              {stoppedReason ? ` ${t.batchStopped}` : ""}
              {result.needPerson ? ` ${t.needPerson(result.needPerson, num(result.needPerson))}` : ""}
            </span>
          )}
          {technical && <EngineReason label={t.technicalDetails} text={serverMessage(technical, language)} />}
        </div>
      )}
      </div>
    </section>
  );
}
