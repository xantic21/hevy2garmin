"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  initialLoopState,
  stepLoop,
  loopPercent,
  errorText,
  type LoopState,
  type SyncOneLike,
} from "@/lib/sync-loop";
import { EngineReason } from "@/components/technical-details";
import { withBasePath } from "@/lib/base-path";
import { dashboard } from "@/lib/i18n/dashboard";
import { useLanguage } from "@/components/language-provider";
import { formatDisplayNumber } from "@/lib/language";
import { serverMessage } from "@/lib/i18n/server-messages";
import { stoppedLine } from "@/lib/strict-preview";

/**
 * Live "Sync all" for the dashboard — ports the Python syncNow() loop. Clicking
 * Start runs /api/sync-one?live=1 repeatedly, advancing a pure reducer
 * (lib/sync-loop) and showing a live progress bar + per-status counts until
 * nothing is left, an error, or Stop. Because each iteration performs a real
 * Garmin write (an upload, or in strict mode a merge into the watch activity),
 * Start is behind an inline confirmation and the server also requires
 * authorization for ?live=1.
 */
/**
 * Append this pass to the dashboard's Sync log.
 *
 * Best-effort on purpose: the sync itself already happened, and failing to
 * write a log row must not be reported to the user as a failed sync. The loop
 * has no `failed` counter of its own, because it stops on the first error
 * rather than counting them, so an error ends the run with whatever it had
 * plus one failure.
 */
async function recordRun(state: LoopState): Promise<void> {
  try {
    await fetch(withBasePath("/api/sync-run"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        synced: state.synced,
        skipped: state.skipped,
        failed: state.errorKind && state.stop?.kind !== "blocked" ? 1 : 0,
        refused: state.stop?.kind === "blocked",
      }),
    });
  } catch {
    // The log is diagnostic. Losing a row is the lesser loss.
  }
}

export function SyncLoop({ ready, strict = false, held = null }: { ready: boolean; strict?: boolean; held?: string | null }) {
  const router = useRouter();
  const language = useLanguage();
  const t = dashboard[language];
  const num = (n: number) => formatDisplayNumber(n, language);
  const [state, setState] = useState<LoopState>(initialLoopState);
  const [running, setRunning] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const stopRef = useRef(false);

  async function runLoop() {
    setConfirming(false);
    setRunning(true);
    stopRef.current = false;
    let cur: LoopState = { ...initialLoopState };
    setState(cur);
    try {
      // Cap iterations defensively so a misbehaving server can't spin forever.
      for (let i = 0; i < 500; i++) {
        if (stopRef.current) {
          cur = { ...cur, done: true, message: t.pausedAfter(cur.synced + cur.skipped, num(cur.synced + cur.skipped)) };
          setState(cur);
          break;
        }
        let httpStatus = 0;
        let result: SyncOneLike = {};
        try {
          // batch=1: this loop posts ONE aggregate row to /api/sync-run when it
          // finishes, so the route must not also write a row per workout.
          const res = await fetch(withBasePath("/api/sync-one?live=1&batch=1"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ live: 1 }),
          });
          httpStatus = res.status;
          result = (await res.json().catch(() => ({}))) as SyncOneLike;
        } catch (err) {
          cur = { ...cur, done: true, errorKind: "generic", message: err instanceof Error ? err.message : t.networkError };
          setState(cur);
          break;
        }
        const { state: next, cont } = stepLoop(cur, { httpStatus, result });
        cur = next;
        setState(cur);
        if (!cont) break;
      }
    } finally {
      setRunning(false);
      // Record the whole pass as ONE row in the Sync log. The dashboard's own
      // buttons drive /api/sync-one per workout, and nothing on that path ever
      // wrote the log, so the panel said "No sync runs recorded yet" while
      // workouts were plainly syncing (#611). A row per workout would fill the
      // panel with dozens of one-line entries instead, so the totals go once,
      // here, where the run actually ends.
      await recordRun(cur);
      // Also after a run that stopped itself: the open entries and the held buttons are news then.
      router.refresh();
    }
  }

  const pct = loopPercent(state);
  const why = stoppedLine(state.stop?.code);
  const onGarmin = state.total > 0 ? state.total - state.remaining : state.synced;

  return (
    <section className="rounded-xl border border-border bg-surface-elevated p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-text">{t.liveSync}</h2>
          <p className="mt-0.5 text-sm text-text-secondary">
            {strict
              ? t.loopStrict
              : t.loopUpload}
          </p>
        </div>
        {running ? (
          <button
            type="button"
            onClick={() => { stopRef.current = true; }}
            className="oui-button oui-button-tonal"
          >
            {t.stop}
          </button>
        ) : !confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={!ready || held !== null}
            aria-describedby={!ready || held !== null ? "sync-held" : undefined}
            className="oui-button oui-button-primary"
          >
            {t.syncAllNow}
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-text-muted">
              {strict ? t.askMergeAll : t.askUploadAll}
            </span>
            <button type="button" onClick={runLoop} className="oui-button oui-button-primary">
              {t.start}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="oui-button oui-button-text">
              {t.cancel}
            </button>
          </div>
        )}
      </div>

      {(running || state.started || state.done) && (
        <div className="mt-3" aria-live="polite">
          {/* Strict mode gives no count of what is left, so no bar and no "pending". */}
          {!strict && <div className="h-2 w-full overflow-hidden rounded-full bg-surface-active">
            <div
              className="h-full rounded-full bg-teal transition-[width] duration-value"
              style={{ width: `${pct}%` }}
              role="progressbar"
              aria-label={t.progress}
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>}
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-text-secondary">
            {!strict && <span className="whitespace-nowrap">{t.onGarminCount} <span className="font-semibold text-text">{num(onGarmin)}</span></span>}
            {!strict && <span className="whitespace-nowrap">{t.pendingCount} <span className="font-semibold text-text">{num(state.remaining)}</span></span>}
            <span className="whitespace-nowrap">{t.syncedCount} <span className="font-semibold text-success">{num(state.synced)}</span></span>
            {state.skipped > 0 && <span className="whitespace-nowrap">{t.skippedCount} <span className="font-semibold text-text-muted">{num(state.skipped)}</span></span>}
            {running && state.currentTitle && <span className="text-text-muted">· {state.currentTitle}…</span>}
          </div>
          {state.done && state.stop && (
            <p className={`mt-2 text-xs ${state.errorKind ? "text-danger" : "text-text-secondary"}`} role={state.errorKind ? "alert" : undefined}>
              {why ? serverMessage(why, language) : t.loopStop[state.stop.kind]}
              {state.stop.passed > 0 && ` ${t.loopPassedOver(state.stop.passed, num(state.stop.passed))}`}
              {!!state.stop.needPerson && ` ${t.needPerson(state.stop.needPerson, num(state.stop.needPerson))}`}
            </p>
          )}
          {state.done && state.stop?.reason && state.stop.kind !== "incomplete" && (
            <EngineReason label={t.technicalDetails} text={serverMessage(state.stop.reason, language)} />
          )}
          {state.done && !state.stop && state.message && (
            <p className={`mt-2 text-xs ${state.errorKind ? "text-danger" : "text-text-secondary"}`} role={state.errorKind ? "alert" : undefined}>
              {serverMessage(state.errorKind ? errorText(state.errorKind, state.message) : state.message, language)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
