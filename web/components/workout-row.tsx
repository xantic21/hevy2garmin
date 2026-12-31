"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { canResync, resyncOutcome, type ResyncOutcome } from "@/lib/resync-row";
import { confirmablePlan, type PreviewLike } from "@/lib/strict-preview";
import { resyncedDate } from "@/lib/resynced";
import { formatDate } from "@/lib/format-date";
import { ledgerStatusClass, ledgerStatusLabel } from "@/lib/status-labels";
import { useLanguage } from "@/components/language-provider";
import { training } from "@/lib/i18n/training";
import { serverMessage } from "@/lib/i18n/server-messages";

export interface WorkoutItem {
  hevy_id: string;
  title: string | null;
  when: string | null;
  /** When the row was last resynced; `when` stays the original sync (#709). */
  resynced_at?: string | null;
  garmin_activity_id: string | null;
  detail?: string | null;
  kind: "terminal" | "pending";
  state: string;
  /** A terminal row's sync_method: 'strict_inplace' is a merge into the watch activity, not an upload. */
  sync_method?: string | null;
  /** A cached heart rate exists (strict mode stores none of its own). */
  hasHr?: boolean;
}

function StatusPill({ item }: { item: WorkoutItem }) {
  const language = useLanguage();
  const t = training[language];
  if (item.kind === "terminal") {
    return (
      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${ledgerStatusClass(item.state)}`}>
        {ledgerStatusLabel(item.state, item.sync_method, language)}
      </span>
    );
  }
  return <span className="inline-block rounded-full bg-teal-bg px-2.5 py-0.5 text-xs font-medium text-on-teal-bg">{t.pendingState(item.state)}</span>;
}

function HrChart({ samples }: { samples: number[] }) {
  const t = training[useLanguage()];
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  const range = max - min || 1;
  const avg = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  const W = 600;
  const H = 120;
  const pad = 8;
  const xy = (v: number, i: number) => {
    const x = pad + (i / Math.max(1, samples.length - 1)) * (W - 2 * pad);
    const y = pad + (1 - (v - min) / range) * (H - 2 * pad);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };
  const line = samples.map(xy).join(" ");
  const area = `${pad},${H - pad} ${line} ${W - pad},${H - pad}`;
  return (
    <div className="mt-2">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full rounded-lg bg-surface" style={{ height: 110 }}>
        <polygon points={area} fill="rgba(239, 68, 68, 0.12)" />
        <polyline points={line} fill="none" stroke="#ef4444" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-text-muted tabular-nums">
        <span className="whitespace-nowrap">{t.hrMin(min)}</span>
        <span className="whitespace-nowrap">{t.hrAvg(avg)}</span>
        <span className="whitespace-nowrap">{t.hrMax(max)}</span>
      </div>
    </div>
  );
}

const actionBtn = "oui-button oui-button-tonal";

/**
 * A workout row with an on-demand heart-rate chart and, for in-flight (pending)
 * workouts, manual-resolution controls. The HR toggle appears only when the
 * workout is matched to a Garmin activity; expanding it fetches the cached HR
 * from /api/workout/[id]/hr (read-only) and draws an inline SVG.
 *
 * Pending rows get a "Resolve" affordance revealing "Mark as synced" (the user
 * uploaded it themselves), "Skip" (never sync this one), and "Abandon" (drop the
 * stuck in-flight attempt so it can retry). Terminal rows get an "Unsync"
 * affordance that drops the local ledger row so the workout becomes a sync
 * candidate again. All of these POST to DB-only routes (no Garmin call) and
 * refresh the list on success.
 *
 * Rows this app synced, with a Garmin activity, also get "Resync", which
 * pushes the current Hevy version into that activity in place (#701). It is the one
 * action here that writes to Garmin, so it asks first, and it reports its
 * outcome on the row: done, the activity is gone, or an error. `edited` puts
 * the "Edited in Hevy" badge beside it, and `onResyncOutcome` tells the list
 * how the resync went, so a success can take the badge away.
 */
export function WorkoutRow({
  item,
  edited = false,
  onResyncOutcome,
  strict = false,
  timeZone = null,
}: {
  item: WorkoutItem;
  edited?: boolean;
  onResyncOutcome?: (hevyId: string, outcome: ResyncOutcome) => void;
  /** Strict in-place mode: no unsync, and a legacy in-flight upload is quarantined, never replayed. */
  strict?: boolean;
  /** The saved profile timezone (lib/format-date.ts); the server page passes it so both render the same text. */
  timeZone?: string | null;
}) {
  const router = useRouter();
  const language = useLanguage();
  const t = training[language];
  const [open, setOpen] = useState(false);
  const [samples, setSamples] = useState<number[] | null | undefined>(undefined); // undefined = not fetched
  const [loading, setLoading] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [unsyncing, setUnsyncing] = useState(false);
  const [acting, setActing] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [recoveryMsg, setRecoveryMsg] = useState<string | null>(null);
  const [retryConfirm, setRetryConfirm] = useState(false);
  const [resyncConfirm, setResyncConfirm] = useState(false);
  const [resyncResult, setResyncResult] = useState<ResyncOutcome | null>(null);
  const canHr = Boolean(item.garmin_activity_id) && (!strict || Boolean(item.hasHr));
  const canResolve = item.kind === "pending";
  // Strict mode keeps every binding: unsync would let a workout be written twice.
  const canUnsync = !strict && (item.kind === "terminal");
  const fmtDate = (value: string | null) => formatDate(value, timeZone, "dateTime", "—", language);
  const resyncedAt = resyncedDate(item.resynced_at);
  const resynced = resyncedAt ? t.resynced(fmtDate(resyncedAt)) : null;

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && samples === undefined) {
      setLoading(true);
      try {
        const res = await fetch(withBasePath(`/api/workout/${encodeURIComponent(item.hevy_id)}/hr`));
        const d = (await res.json().catch(() => ({}))) as { samples?: unknown };
        setSamples(Array.isArray(d.samples) ? (d.samples as number[]) : null);
      } catch {
        setSamples(null);
      } finally {
        setLoading(false);
      }
    }
  }

  async function resolve(action: "mark-synced" | "skip") {
    setActing(true);
    setActionErr(null);
    try {
      const res = await fetch(withBasePath(`/api/workout/${encodeURIComponent(item.hevy_id)}/${action}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "resolved from web" }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        setActionErr(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      // The server component re-queries; this row moves to terminal and the
      // pending banner count drops.
      setResolving(false);
      router.refresh();
    } catch (err) {
      setActionErr(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setActing(false);
    }
  }

  async function abandon() {
    setActing(true);
    setActionErr(null);
    try {
      const res = await fetch(withBasePath(`/api/pending/${encodeURIComponent(item.hevy_id)}/abandon`), {
        method: "POST",
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        setActionErr(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      // The pending row is dropped; the workout becomes a candidate again and
      // this row leaves the list on refresh.
      setResolving(false);
      router.refresh();
    } catch (err) {
      setActionErr(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setActing(false);
    }
  }

  async function reconcile() {
    setActing(true);
    setActionErr(null);
    setRecoveryMsg(null);
    try {
      const res = await fetch(withBasePath(`/api/pending/${encodeURIComponent(item.hevy_id)}/reconcile`), {
        method: "POST",
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string; error?: string };
      if (!res.ok || !d.ok) {
        setActionErr(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      if (d.status === "reconciled_synced") {
        setResolving(false);
        router.refresh(); // Garmin already had it — this row is now terminal.
      } else {
        setRecoveryMsg(t.notOnGarminYet);
      }
    } catch (err) {
      setActionErr(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setActing(false);
    }
  }

  async function retry() {
    setActing(true);
    setActionErr(null);
    setRecoveryMsg(null);
    try {
      const res = await fetch(withBasePath(`/api/pending/${encodeURIComponent(item.hevy_id)}/retry`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: item.hevy_id }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string; error?: string };
      if (!res.ok || !d.ok) {
        setActionErr(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      setRetryConfirm(false);
      setResolving(false);
      router.refresh();
    } catch (err) {
      setActionErr(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setActing(false);
    }
  }

  async function unsync() {
    setActing(true);
    setActionErr(null);
    try {
      const res = await fetch(withBasePath(`/api/unsync/${encodeURIComponent(item.hevy_id)}`), {
        method: "POST",
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        setActionErr(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      // The terminal row is gone; the server re-query drops it from the list and
      // the workout becomes a sync candidate again.
      setUnsyncing(false);
      router.refresh();
    } catch (err) {
      setActionErr(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setActing(false);
    }
  }

  async function resync() {
    setActing(true);
    setResyncResult(null);
    try {
      const url = withBasePath(`/api/sync/${encodeURIComponent(item.hevy_id)}`);
      // The live resync writes exactly the plan this preview computed (strict mode refuses it otherwise).
      const preview = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resync: true }) });
      const p = (await preview.json().catch(() => ({}))) as PreviewLike;
      // A failed preview, or (in strict mode) one without a strict answer or a plan:
      // show why; no live call.
      const c = confirmablePlan(p, { strict, ok: preview.ok });
      if ("refusal" in c) {
        setResyncResult({ kind: preview.ok && p.strict ? "missing" : "error", text: c.refusal });
        return;
      }
      const planSha256 = "planSha256" in c ? c.planSha256 : undefined;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ live: true, resync: true, ...(planSha256 ? { planSha256 } : {}) }),
      });
      const d = (await res.json().catch(() => ({}))) as { status?: unknown; error?: unknown };
      const outcome = resyncOutcome(res.ok, d);
      setResyncResult(outcome);
      onResyncOutcome?.(item.hevy_id, outcome);
      if (outcome.kind === "success") {
        setResyncConfirm(false);
        router.refresh();
      }
    } catch (err) {
      setResyncResult({ kind: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setActing(false);
    }
  }

  const resyncResultCls = {
    success: "text-success",
    missing: "text-warm",
    error: "text-danger",
  } as const;

  return (
    <li className={`px-4 py-3 ${item.kind === "terminal" ? "bg-surface-subtle" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-40 flex-1">
          <div className="break-words text-sm font-medium text-text" data-user-title>{item.title || t.untitledWorkout}</div>
          <div className="mt-0.5 text-xs tabular-nums text-text-muted">
            {fmtDate(item.when)}
            {resynced && (
              <span className="hidden sm:inline">
                {"\u00a0· "}
                <span className="whitespace-nowrap">{resynced}</span>
              </span>
            )}
            {item.garmin_activity_id ? (
              <>
                {"\u00a0· "}
                {/* The dot after the link belongs to it: it never starts a line. */}
                <span className="whitespace-nowrap">
                  <a
                    href={`https://connect.garmin.com/modern/activity/${item.garmin_activity_id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-teal underline underline-offset-2 hover:text-teal-light"
                    onClick={(e) => e.stopPropagation()}
                  >
                    Garmin {item.garmin_activity_id}
                  </a>
                  {"\u00a0·"}
                </span>{" "}
              </>
            ) : (
              "\u00a0· "
            )}
            <a
              href={`https://hevy.com/workout/${item.hevy_id}`}
              target="_blank"
              rel="noreferrer"
              className="text-text-secondary underline underline-offset-2 hover:text-text"
              onClick={(e) => e.stopPropagation()}
            >
              Hevy
            </a>
            {item.detail && <span className="text-text-secondary">&nbsp;· {serverMessage(item.detail, language)}</span>}
          </div>
          {/* On a narrow screen the note gets its own line rather than
              lengthening the date line beside the buttons. */}
          {resynced && (
            <div className="mt-0.5 text-xs text-text-muted sm:hidden">
              <span className="whitespace-nowrap">{resynced}</span>
            </div>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {canResolve && (
            <button type="button" onClick={() => setResolving((v) => !v)} className={actionBtn}>
              {resolving ? t.cancel : t.resolve}
            </button>
          )}
          {canHr && (
            <button type="button" onClick={toggle} className={actionBtn}>
              {open ? t.hideHr : t.showHr}
            </button>
          )}
          {edited && (
            <span
              className="inline-block whitespace-nowrap rounded-full bg-warm-bg px-2.5 py-0.5 text-xs font-medium text-warm"
              title={t.editedTitle}
            >
              {t.edited}
            </span>
          )}
          {canResync(item) && (!strict || item.sync_method === "strict_inplace") && (
            <button
              type="button"
              onClick={() => {
                setResyncConfirm((v) => !v);
                setResyncResult(null);
              }}
              className={actionBtn}
            >
              {resyncConfirm ? t.cancel : t.resync}
            </button>
          )}
          {canUnsync && (
            <button type="button" onClick={() => setUnsyncing((v) => !v)} className={actionBtn}>
              {unsyncing ? t.cancel : t.unsync}
            </button>
          )}
          <StatusPill item={item} />
        </div>
      </div>

      {resyncConfirm && (
        <div className="mt-2 rounded-lg border border-border bg-surface p-3">
          <p className="text-xs font-medium text-text">{t.resyncQuestion}</p>
          <p className="mt-1 text-xs text-text-muted">
            {t.resyncWarning}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={resync}
              disabled={acting}
              className="oui-button oui-button-primary"
            >
              {acting ? t.resyncing : t.resync}
            </button>
          </div>
        </div>
      )}

      {resyncResult && (
        <p
          className={`mt-2 text-xs ${resyncResultCls[resyncResult.kind]}`}
          role={resyncResult.kind === "success" ? "status" : "alert"}
        >
          {serverMessage(resyncResult.text, language)}
        </p>
      )}

      {unsyncing && (
        <div className="mt-2 rounded-lg border border-border bg-surface p-3">
          <p className="text-xs text-text-muted">
            {t.unsyncWarning}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={unsync}
              disabled={acting}
              className="oui-button oui-button-danger"
            >
              {acting ? t.working : t.unsync}
            </button>
            {actionErr && (
              <span className="text-xs text-danger" role="alert">
                {actionErr}
              </span>
            )}
          </div>
        </div>
      )}

      {resolving && strict && (
        <div className="mt-2 rounded-2xl border border-warm-dim/60 bg-warm-bg p-3">
          <p className="text-xs text-text">
            {t.strictInFlight}
          </p>
        </div>
      )}

      {resolving && !strict && (
        <div className="mt-2 rounded-lg border border-border bg-surface p-3">
          <p className="text-xs text-text-muted">
            {t.inFlight}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => resolve("mark-synced")}
              disabled={acting}
              className="oui-button oui-button-tonal"
            >
              {acting ? t.working : t.markSynced}
            </button>
            <button
              type="button"
              onClick={() => resolve("skip")}
              disabled={acting}
              className="oui-button oui-button-tonal"
            >
              {t.skip}
            </button>
            <button
              type="button"
              onClick={abandon}
              disabled={acting}
              title={t.abandonTitle}
              className="oui-button oui-button-text"
            >
              {t.abandon}
            </button>
            {actionErr && (
              <span className="text-xs text-danger" role="alert">
                {actionErr}
              </span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-border pt-3">
            <span className="text-xs text-text-muted">{t.recovery}</span>
            <button
              type="button"
              onClick={reconcile}
              disabled={acting}
              title={t.checkGarminTitle}
              className={actionBtn}
            >
              {acting ? t.working : t.checkGarmin}
            </button>
            {!retryConfirm ? (
              <button
                type="button"
                onClick={() => setRetryConfirm(true)}
                disabled={acting}
                title={t.retryTitle}
                className={actionBtn}
              >
                {t.retryUpload}
              </button>
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={retry}
                  disabled={acting}
                  className="oui-button oui-button-primary"
                >
                  {acting ? t.retrying : t.confirmReupload}
                </button>
                <button
                  type="button"
                  onClick={() => setRetryConfirm(false)}
                  disabled={acting}
                  className={actionBtn}
                >
                  {t.cancel}
                </button>
              </span>
            )}
            {recoveryMsg && (
              <span className="text-xs text-text-secondary">{recoveryMsg}</span>
            )}
          </div>
        </div>
      )}

      {open && (
        <div>
          {loading ? (
            <p className="mt-2 text-xs text-text-muted">{t.loadingHr}</p>
          ) : samples ? (
            <HrChart samples={samples} />
          ) : (
            <p className="mt-2 text-xs text-text-muted">{t.noHr}</p>
          )}
        </div>
      )}
    </li>
  );
}
