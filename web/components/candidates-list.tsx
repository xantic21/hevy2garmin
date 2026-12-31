"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { EngineReason } from "@/components/technical-details";
import { withBasePath } from "@/lib/base-path";
import { confirmablePlan, outcomeLine, previewLine, type PreviewLike } from "@/lib/strict-preview";
import { formatDate } from "@/lib/format-date";
import { useLanguage } from "@/components/language-provider";
import { dashboard } from "@/lib/i18n/dashboard";
import { strict } from "@/lib/i18n/strict";
import { formatDisplayNumber } from "@/lib/language";
import { serverMessage } from "@/lib/i18n/server-messages";

interface Candidate {
  hevy_id: string;
  title: string | null;
  start_time: string | null;
}

interface SyncResult {
  status: string;
  dryRun: boolean;
  wouldUpload: boolean;
  dedupDecision: string;
  garminActivityId: number | null;
  error: string | null;
  /** Strict mode: the previewed plan; the confirm sends it back. */
  planSha256?: string | null;
  /** Strict mode only: the engine's answer (status, reason, target activity, plan). */
  strict?: PreviewLike["strict"];
}

const btn = "oui-button oui-button-tonal";

/** One workout with its Preview and Sync. `children` replaces the title and the time (the strict panel's unfinished entries). */
export function CandidateRow({ c, onSynced, timeZone, children }: { c: Candidate; onSynced?: (id: string) => void; timeZone: string | null; children?: ReactNode }) {
  const language = useLanguage();
  const t = strict[language];
  const router = useRouter();
  const [busy, setBusy] = useState<null | "preview" | "live">(null);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  /** The answer, or null on an error (shown in the row). */
  async function run(live: boolean): Promise<SyncResult | null> {
    setBusy(live ? "live" : "preview");
    setError(null);
    try {
      const res = await fetch(withBasePath(`/api/sync/${encodeURIComponent(c.hevy_id)}${live ? "?live=1" : ""}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // A live sync confirms the plan its preview showed (strict mode refuses it otherwise).
        body: JSON.stringify(live ? { live: 1, ...(result?.planSha256 ? { planSha256: result.planSha256 } : {}) } : {}),
      });
      const d = (await res.json().catch(() => ({}))) as SyncResult & { error?: string };
      if (!res.ok) {
        setError(d.error ? serverMessage(d.error, language) : t.requestFailedSentence(res.status));
        return null;
      }
      setResult(d);
      setConfirm(false);
      if (live && d.status === "synced") onSynced?.(c.hevy_id);
      return d;
    } catch (err) {
      setError(serverMessage(err instanceof Error ? err.message : String(err), language));
      return null;
    } finally {
      setBusy(null);
      if (live) router.refresh();
    }
  }

  const line = result ? (result.dryRun ? previewLine(result) : outcomeLine(result)) : null;

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-40 flex-1">
          {children ?? (
            <>
              <div className="break-words text-sm font-medium text-text" data-user-title>{c.title || t.untitled}</div>
              <div className="mt-0.5 whitespace-nowrap text-xs tabular-nums text-text-muted">{formatDate(c.start_time, timeZone, "dateTime", "—", language)}</div>
            </>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={() => run(false)} disabled={busy !== null} className={btn}>
            {busy === "preview" ? t.previewing : t.preview}
          </button>
          {!confirm ? (
            <button
              type="button"
              onClick={async () => {
                // Preview first, so the confirm carries the plan it showed. A strict
                // preview without a plan offers no confirm: its reason is shown instead.
                // A refused confirm carries the old plan too, so only a preview counts (audit N33).
                const p = result && "planSha256" in confirmablePlan(result) ? result : await run(false);
                if (p && !("refusal" in confirmablePlan(p))) setConfirm(true);
              }}
              disabled={busy !== null}
              className="oui-button oui-button-primary"
            >
              {t.sync}
            </button>
          ) : (
            <span className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => run(true)}
                disabled={busy !== null}
                className="oui-button oui-button-primary"
              >
                {busy === "live" ? t.syncing : t.confirm}
              </button>
              <button type="button" onClick={() => setConfirm(false)} disabled={busy !== null} className={btn}>
                {t.cancel}
              </button>
            </span>
          )}
        </div>
      </div>
      <div role="status">
      {result && !error && (
        <div className="mt-1.5 text-xs text-text-secondary">
          {result.dryRun ? t.previewPrefix : ""}
          {line !== null ? serverMessage(line.text, language) : (t.decision[result.dedupDecision] ?? result.dedupDecision)}
          {result.status === "synced" && result.garminActivityId
            ? `\u00a0· Garmin\u00a0${result.garminActivityId}`
            : ""}
          {line?.detail && <EngineReason label={t.details} text={serverMessage(line.detail, language)} />}
        </div>
      )}
      </div>
      {error && (
        <div className="mt-1.5 text-xs text-danger" role="alert">
          {error}
        </div>
      )}
    </li>
  );
}

/**
 * The unsynced-workouts ("to sync") list on the workouts page. Fetches
 * /api/candidates (a read-only Hevy probe) on mount and offers a per-workout
 * Preview (dry-run) and gated Sync (live). Degrades quietly when Hevy is
 * unreachable or nothing is pending.
 */
export function CandidatesList({ timeZone = null }: { timeZone?: string | null }) {
  const language = useLanguage();
  const t = strict[language];
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [needPerson, setNeedPerson] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  // A demo is not a failure, so it must not be phrased as one (#634).
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(withBasePath("/api/candidates"))
      .then((r) => r.json())
      .then((d: { candidates?: Candidate[]; error?: string; demo?: boolean; needPerson?: number }) => {
        if (d.demo) setDemo(true);
        if (!alive) return;
        setCandidates(Array.isArray(d.candidates) ? d.candidates : []);
        setNeedPerson(d.needPerson ?? 0);
        if (d.error) setNote(d.error);
        setPhase("ready");
      })
      .catch((err) => {
        if (!alive) return;
        setNote(err instanceof Error ? err.message : String(err));
        setPhase("error");
      });
    return () => {
      alive = false;
    };
  }, []);

  const onSynced = (id: string) => setCandidates((cs) => cs.filter((c) => c.hevy_id !== id));

  return (
    <section className="mb-8">
      <h2 className="mb-3 text-lg font-semibold text-text">{t.toSync}</h2>
      {phase === "loading" ? (
        <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
          {t.checking}
        </div>
      ) : candidates.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
          {demo
            ? t.demoList
            : note
              ? t.loadFailed(serverMessage(note, language))
              : needPerson
                ? `${dashboard[language].loopStop.passed_over} ${dashboard[language].needPerson(needPerson, formatDisplayNumber(needPerson, language))}`
                : t.allSynced}
        </div>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface-elevated">
          {candidates.map((c) => (
            <CandidateRow key={c.hevy_id} c={c} onSynced={onSynced} timeZone={timeZone} />
          ))}
        </ul>
      )}
    </section>
  );
}
