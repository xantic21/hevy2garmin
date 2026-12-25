"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { withBasePath } from "@/lib/base-path";
import type { PlannedUnit } from "@/lib/routine-plan";
import { RoutinePlan } from "@/components/routine-plan";

interface Routine {
  id: string;
  title: string;
  exercises: number;
  plan?: PlannedUnit[];
}

const btn = "oui-button oui-button-tonal";

/**
 * The device's language, for the user's own titles: the page is English, so long
 * words in another language only get hyphens when the text says which it is.
 */
const noChange = () => () => {};
const useDeviceLang = () => useSyncExternalStore<string | undefined>(noChange, () => navigator.language, () => undefined);

export function RoutineRow({ r, onGarmin, readOnly }: { r: Routine; onGarmin: boolean; readOnly: boolean }) {
  const router = useRouter();
  const lang = useDeviceLang();
  const [busy, setBusy] = useState<null | "sync" | "schedule">(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Starts from the server's synced table, so a routine already on Garmin still
  // reads "Re-sync" after a refresh (#735). When the server's answer changes (a
  // sync elsewhere, a Remove), the row follows it.
  const [synced, setSynced] = useState(onGarmin);
  const [serverSynced, setServerSynced] = useState(onGarmin);
  if (serverSynced !== onGarmin) {
    setServerSynced(onGarmin);
    setSynced(onGarmin);
  }
  const [showSchedule, setShowSchedule] = useState(false);
  const [date, setDate] = useState("");
  const [recurring, setRecurring] = useState(false);
  const [weekday, setWeekday] = useState(1); // Mon
  const [weeks, setWeeks] = useState("4");
  const dateId = useId();

  async function sync() {
    setBusy("sync");
    setError(null);
    setMsg(null);
    try {
      const res = await fetch(withBasePath(`/api/routines/${encodeURIComponent(r.id)}/sync`), { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; status?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ?? `Request failed (${res.status}).`);
        return;
      }
      setSynced(true);
      setMsg(d.status === "skipped" ? "Already on Garmin, nothing changed." : "Synced to Garmin as a planned workout.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function schedule() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError(recurring ? "Pick a start date first." : "Pick a date first.");
      return;
    }
    setBusy("schedule");
    setError(null);
    setMsg(null);
    try {
      const payload = recurring
        ? { mode: "recurring", weekday, start_date: date, weeks: Number.parseInt(weeks || "1", 10) }
        : { date };
      const res = await fetch(withBasePath(`/api/routines/${encodeURIComponent(r.id)}/schedule`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; scheduled?: number; total?: number };
      if (!res.ok || !d.ok) {
        setError(d.error ?? `Request failed (${res.status}).`);
        return;
      }
      setShowSchedule(false);
      setMsg(recurring ? `Scheduled ${d.scheduled ?? d.total} weekly sessions.` : `Scheduled for ${date}.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div lang={lang} className="break-words text-sm font-medium text-text" data-outside-text>{r.title}</div>
          <div className="mt-0.5 text-xs text-text-muted">
            {r.exercises} exercise{r.exercises === 1 ? "" : "s"}
            {synced && <span className="text-success">&nbsp;· on Garmin</span>}
          </div>
        </div>
        {!readOnly && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={sync} disabled={busy !== null} className={btn}>
              {busy === "sync" ? "Syncing…" : synced ? "Re-sync" : "Sync to Garmin"}
            </button>
            <button
              type="button"
              onClick={() => setShowSchedule((v) => !v)}
              disabled={busy !== null}
              className={btn}
            >
              {showSchedule ? "Cancel" : "Schedule"}
            </button>
          </div>
        )}
      </div>
      {r.plan && r.plan.length > 0 && <RoutinePlan plan={r.plan} title={r.title} lang={lang} />}
      {showSchedule && !readOnly && (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={dateId} className="text-xs text-text-muted">{recurring ? "Start date" : "Date"}</label>
            <input
              id={dateId}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-border-input bg-surface px-3 py-1.5 text-xs text-text focus:border-teal focus:outline-none"
            />
            <label className="flex items-center gap-1.5 text-xs text-text-secondary">
              <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} className="h-3.5 w-3.5 accent-teal" />
              Repeat weekly
            </label>
          </div>
          {recurring && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-text-muted">on</span>
              <select
                value={weekday}
                onChange={(e) => setWeekday(Number.parseInt(e.target.value, 10))}
                aria-label="Weekday"
                className="rounded-lg border border-border-input bg-surface px-2 py-1.5 text-xs text-text focus:border-teal focus:outline-none"
              >
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d, i) => (
                  <option key={d} value={i}>{d}</option>
                ))}
              </select>
              <span className="text-xs text-text-muted">for</span>
              <input
                type="number"
                min={1}
                max={52}
                value={weeks}
                onChange={(e) => setWeeks(e.target.value)}
                aria-label="Weeks"
                className="w-16 rounded-lg border border-border-input bg-surface px-2 py-1.5 text-xs text-text focus:border-teal focus:outline-none"
              />
              <span className="text-xs text-text-muted">weeks</span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={schedule}
              disabled={busy !== null}
              className="oui-button oui-button-primary"
            >
              {busy === "schedule" ? "Scheduling…" : recurring ? "Add weekly" : "Add to calendar"}
            </button>
            <span className="text-xs text-text-muted">Sync the routine first if you haven&apos;t.</span>
          </div>
        </div>
      )}
      {msg && !error && <div className="mt-1.5 text-xs text-success">{msg}</div>}
      {error && (
        <div className="mt-1.5 text-xs text-danger" role="alert">
          {error}
        </div>
      )}
    </li>
  );
}

/**
 * Your Hevy routines, with per-routine "Sync to Garmin" (create a planned
 * workout) and "Schedule" (add it to a calendar date). Fetches /api/hevy-routines
 * (read-only) on mount; degrades quietly when Hevy is unreachable.
 */
interface BulkState {
  running: boolean;
  total: number;
  synced: number;
  failed: number;
  done: boolean;
}

/**
 * `syncedIds`: Hevy ids of the routines the synced table has on Garmin.
 * `readOnly`: strict mode refuses every routine write, so the list offers no
 * Sync, Schedule or Sync all, and says why in one line.
 */
export function HevyRoutinesList({ syncedIds = [], readOnly = false }: { syncedIds?: string[]; readOnly?: boolean }) {
  const onGarmin = new Set(syncedIds);
  const router = useRouter();
  const [phase, setPhase] = useState<"loading" | "ready">("loading");
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [note, setNote] = useState<string | null>(null);
  // A demo is not a failure, so it must not be phrased as one (#634).
  const [demo, setDemo] = useState(false);
  const [query, setQuery] = useState("");
  const [bulk, setBulk] = useState<BulkState | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const stopRef = useRef(false);

  useEffect(() => {
    let alive = true;
    fetch(withBasePath("/api/hevy-routines"))
      .then((res) => res.json())
      .then((d: { routines?: Routine[]; error?: string; demo?: boolean }) => {
        if (!alive) return;
        setRoutines(Array.isArray(d.routines) ? d.routines : []);
        if (d.demo) setDemo(true);
        if (d.error) setNote(d.error);
        setPhase("ready");
      })
      .catch((err) => {
        if (!alive) return;
        setNote(err instanceof Error ? err.message : String(err));
        setPhase("ready");
      });
    return () => {
      alive = false;
    };
  }, []);

  const filtered = query.trim()
    ? routines.filter((r) => r.title.toLowerCase().includes(query.trim().toLowerCase()))
    : routines;

  // Sync every (filtered) routine to Garmin, one at a time, with live progress.
  // Each iteration is a real Garmin planned-workout write, so it's confirmed first.
  async function syncAll() {
    setConfirmAll(false);
    const list = filtered;
    if (list.length === 0) return;
    stopRef.current = false;
    let synced = 0;
    let failed = 0;
    setBulk({ running: true, total: list.length, synced, failed, done: false });
    for (const r of list) {
      if (stopRef.current) break;
      try {
        const res = await fetch(withBasePath(`/api/routines/${encodeURIComponent(r.id)}/sync`), { method: "POST" });
        const d = (await res.json().catch(() => ({}))) as { ok?: boolean };
        if (res.ok && d.ok) synced += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
      setBulk({ running: true, total: list.length, synced, failed, done: false });
    }
    setBulk({ running: false, total: list.length, synced, failed, done: true });
    router.refresh();
  }

  const bulkPct = bulk && bulk.total ? Math.round(((bulk.synced + bulk.failed) / bulk.total) * 100) : 0;

  return (
    <section className="mb-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-text">Your Hevy routines</h2>
          {readOnly && (
            <p className="mt-0.5 text-xs text-text-muted">Read-only: strict in-place mode refuses routine syncs and schedules.</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {routines.length > 0 && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search routines"
              className="w-full max-w-xs rounded-lg border border-border-input bg-surface px-3 py-2 text-sm text-text focus:border-teal focus:outline-none"
            />
          )}
          {routines.length > 0 && !readOnly &&
            (bulk?.running ? (
              <button
                type="button"
                onClick={() => { stopRef.current = true; }}
                className="oui-button oui-button-tonal"
              >
                Stop
              </button>
            ) : !confirmAll ? (
              <button
                type="button"
                onClick={() => setConfirmAll(true)}
                className="oui-button oui-button-primary"
              >
                Sync all
              </button>
            ) : (
              <span className="flex items-center gap-2">
                <span className="text-xs text-text-muted">Sync {filtered.length} to Garmin?</span>
                <button type="button" onClick={syncAll} className="oui-button oui-button-primary">
                  Start
                </button>
                <button type="button" onClick={() => setConfirmAll(false)} className="oui-button oui-button-text">
                  Cancel
                </button>
              </span>
            ))}
        </div>
      </div>

      {bulk && (
        <div className="mb-3" aria-live="polite">
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-active">
            <div className="h-full rounded-full bg-teal transition-all" style={{ width: `${bulkPct}%` }} role="progressbar" aria-label="Routine sync progress" aria-valuenow={bulkPct} aria-valuemin={0} aria-valuemax={100} />
          </div>
          <p className="mt-1.5 text-xs text-text-secondary tabular-nums">
            {bulk.done ? "Done\u00a0— " : "Syncing\u00a0— "}
            <span className="text-success">{bulk.synced} synced</span>
            {bulk.failed > 0 && <span className="text-danger">&nbsp;· {bulk.failed} failed</span>}
            {" of "}
            {bulk.total}
          </p>
        </div>
      )}
      {phase === "loading" ? (
        <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
          Loading routines from Hevy…
        </div>
      ) : routines.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
          {demo
            ? "The demo is not connected to a Hevy account, so there is nothing live to list here. The routines synced to Garmin are below."
            : note
              ? `Couldn't load routines: ${note}`
              : "No routines found in Hevy."}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-text-muted">
          No routines match “{query}”.
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface-elevated">
            {filtered.map((r) => (
              <RoutineRow key={r.id} r={r} onGarmin={onGarmin.has(String(r.id))} readOnly={readOnly} />
            ))}
          </ul>
          <p className="mt-2 text-xs text-text-muted tabular-nums">
            {filtered.length} of {routines.length} routine{routines.length === 1 ? "" : "s"}
          </p>
        </>
      )}
    </section>
  );
}
