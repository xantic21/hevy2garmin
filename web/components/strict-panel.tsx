"use client";

/**
 * Strict in-place mode, at a glance and under control.
 *
 * Shows what protects the user's Garmin data right now (firewall, ledger
 * schema, stop switches, automatic gate), every write whose outcome is not yet
 * verified, and the bindings that need a person. Every action goes through the
 * signed-in /api/strict/* routes; the two that can change Garmin (restore) or
 * re-enable writes (lift the stop) need an explicit typed confirmation.
 */
import { withIdentifiers } from "@/components/identifiers";
import { useCallback, useState, useEffect, useRef } from "react";
import { withBasePath } from "@/lib/base-path";
import { useDialog } from "@/components/use-dialog";

export interface StrictStatusView {
  mode: "strict_inplace";
  automaticEnabled: boolean;
  envStop?: boolean;
  firewall: { installed: boolean; blocked: number; recent: Array<{ at: string; reason: string; method: string; path: string }> };
  schema: { ready: boolean; missing: string[] };
  writeBlock: { blocked: boolean; reason: string | null };
  control: { frozen: boolean; reason: string | null; updatedAt: string | null };
  openJournal: Array<{ id: string; hevyId: string; activityId: number; step: string; phase: string; updatedAt: string }>;
  bindings: Record<string, number>;
  reviewBindings: Array<{ hevyId: string; activityId: number; state: string; lastError: string | null }>;
  credentials?: { configured: boolean; currentKid: string | null; rows: number; encryptedCurrent: number; encryptedPrevious: number; plaintext: number; unreadable: string[] };
  /** Go-live state: "Sync all" and automatic runs need a verified manual sync and a start date. */
  firstSyncVerified?: boolean;
  syncStartDate?: string | null;
  /** The latest verified merges; each can be undone (original backup) and evidenced. */
  recentMerges?: Array<{ hevyId: string; activityId: number; journalId: string; updatedAt: string; restoredToOriginal: boolean }>;
}

/** What still holds "Sync all" and automatic runs back, in go-live order. Pure; exported for tests. */
export function goLiveSteps(s: Pick<StrictStatusView, "firstSyncVerified" | "syncStartDate" | "automaticEnabled">): string[] {
  const steps: string[] = [];
  if (!s.firstSyncVerified) steps.push("a first manual sync of one workout, merged and verified");
  if (!s.syncStartDate) steps.push("a sync start date in Settings");
  if (!s.automaticEnabled) steps.push("the H2G_STRICT_AUTOMATIC flag set by the owner");
  return steps;
}

interface AuditReport {
  window: { start: string; end: string };
  summary: Record<string, number>;
  cleanupCandidates: Array<{ activityId: number; keepActivityId: number; hevyId: string; reason: string }>;
  findings: Array<{ kind: string; severity: string; evidence: string; recommendation: string; activityIds: number[] }>;
  truncatedDays: string[];
  reportSha256: string;
  deleted: 0;
}

const PHASE_LABEL: Record<string, string> = {
  intent: "Recorded, not sent",
  put_sent: "Sent, outcome unknown",
  put_acknowledged: "Accepted, not yet verified",
  uncertain: "Uncertain",
  needs_review: "Needs review",
};

export type RestoreSource = "original" | "pre_write";

const RESTORE_PROMPT: Record<RestoreSource, string> = {
  original: "This writes the verified ORIGINAL backup (the watch's own sets, name and description) back to Garmin and reads it back. Everything strict mode wrote to this activity is undone.",
  pre_write: "This writes the verified pre-write backup (the activity as it was just before this write) back to Garmin and reads it back.",
};

export function restorePrompt(journalId: string, source: RestoreSource): string {
  return `${RESTORE_PROMPT[source]}\nType RESTORE ${journalId} to confirm.`;
}

/**
 * The restore request body, or null when the operator stopped: no source
 * chosen (Cancel), or a typed phrase other than RESTORE <id>. Null sends
 * nothing; `ask` is not even called without a source. Exported for tests.
 */
export function restoreBody(
  journalId: string,
  source: RestoreSource | null,
  ask: (message: string) => string | null,
): { journalId: string; source: RestoreSource; confirm: string } | null {
  if (source !== "original" && source !== "pre_write") return null;
  const typed = ask(restorePrompt(journalId, source));
  return typed === `RESTORE ${journalId}` ? { journalId, source, confirm: typed } : null;
}

/**
 * Which backup a restore writes back: two labelled choices and a Cancel that
 * aborts. (It used to be window.confirm, whose Cancel meant "pre-write" rather
 * than "stop".) Stateless; exported for tests.
 */
export function RestoreChoice({
  journalId,
  disabled,
  onChoose,
}: {
  journalId: string;
  disabled: boolean;
  onChoose: (source: RestoreSource | null) => void;
}) {
  return (
    <div role="group" aria-label={`Restore journal ${journalId}`} className="flex w-full flex-col gap-2 rounded-2xl bg-canvas/70 px-4 py-3">
      <p className="t-caption text-text-secondary">Which backup goes back to Garmin? You type a confirmation next; the restore is checked by read-back.</p>
      <ul className="t-caption list-disc pl-4 text-text-muted">
        <li>Original: the watch&apos;s own sets, name and description. Everything strict mode wrote is undone.</li>
        <li>Pre-write state: the activity as it was just before this write.</li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="oui-button oui-button-danger" disabled={disabled} onClick={() => onChoose("original")}>
          Restore original…
        </button>
        <button type="button" className="oui-button oui-button-danger" disabled={disabled} onClick={() => onChoose("pre_write")}>
          Restore pre-write state…
        </button>
        <button type="button" className="oui-button oui-button-tonal" onClick={() => onChoose(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

async function post(path: string, body: unknown) {
  const res = await fetch(withBasePath(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || data.ok === false) throw new Error(String(data.error ?? `Request failed (${res.status})`));
  return data;
}

function Fact({ label, value, tone }: { label: string; value: string; tone: "ok" | "warn" | "bad" | "neutral" }) {
  const toneClass =
    tone === "ok" ? "text-success" : tone === "warn" ? "text-warning" : tone === "bad" ? "text-danger" : "text-text-secondary";
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-canvas/70 px-4 py-3">
      <span className="t-eyebrow">{label}</span>
      <span className={`text-sm font-semibold ${toneClass}`}>{value}</span>
    </div>
  );
}

export function StrictPanel({ initial }: { initial: StrictStatusView | null }) {
  const [status, setStatus] = useState<StrictStatusView | null>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [audit, setAudit] = useState<AuditReport | null>(null);
  const [restoreChoice, setRestoreChoice] = useState<string | null>(null);
  const [dialog, ask] = useDialog();

  const refresh = useCallback(async () => {
    const res = await fetch(withBasePath("/api/strict/status"), { cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as { status?: StrictStatusView };
    if (data.status) setStatus(data.status);
  }, []);

  async function act(key: string, fn: () => Promise<string>) {
    setBusy(key);
    setMessage(null);
    try {
      setMessage({ kind: "ok", text: await fn() });
      await refresh();
    } catch (e) {
      setMessage({ kind: "error", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  // A message can sit far below the button that caused it: bring it into view,
  // also when the same text appears again.
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // Braces: scrollIntoView returns a promise in newer browsers, which is no cleanup.
    messageRef.current?.scrollIntoView({ block: "center" });
  }, [message]);

  /** Says why a confirmed dialog did nothing; a cancelled one stays silent. */
  const refused = (typed: string | null) => {
    if (typed !== null) setMessage({ kind: "error", text: "Nothing was sent: the confirmation text did not match." });
  };

  const reconcile = (id: string) =>
    act(`reconcile-${id}`, async () => {
      const d = await post("/api/strict/reconcile", { journalId: id });
      const r = d.result as { status: string; reason: string | null };
      return `Journal ${id}: ${r.status}${r.reason ? ` (${r.reason})` : ""}. Read-back only; nothing was written to Garmin.`;
    });

  const restore = async (id: string, source: RestoreSource | null) => {
    if (!source) {
      // The choice closes: the focus goes back to the button that opened it.
      document.getElementById(`restore-toggle-${id}`)?.focus();
      return setRestoreChoice(null);
    }
    // The choice stays open until something is sent, so Cancel and Escape give
    // the focus back to the button that asked.
    const typed = await ask({ title: "Restore to Garmin", text: restorePrompt(id, source), field: "Confirmation", confirmLabel: "Restore", danger: true });
    if (typed !== `RESTORE ${id}`) refused(typed);
    const body = restoreBody(id, source, () => typed);
    if (!body) return; // Cancel, or the phrase was not typed: nothing is sent.
    setRestoreChoice(null);
    void act(`restore-${id}`, async () => {
      const d = await post("/api/strict/restore", body);
      const r = d.result as { status: string; reason: string | null };
      const evidenceHint = r.status === "restored" && body.source === "original" ? " Download the evidence again: expect verdict OK (original)." : "";
      return `Restore of journal ${id}: ${r.status}${r.reason ? ` (${r.reason})` : ""}.${evidenceHint}`;
    });
  };

  const evidence = (id: string, activityId: number) =>
    act(`evidence-${id}`, async () => {
      const d = await post("/api/strict/evidence", { journalId: id });
      if (d.refused) throw new Error(String(d.refused));
      const bundle = d.bundle as { verdict: { ok: boolean; expected: string } };
      const blob = new Blob([JSON.stringify({ bundle: d.bundle, bundleSha256: d.bundleSha256 }, null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `strict-evidence-${activityId}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
      return `Evidence for activity ${activityId}: verdict ${bundle.verdict.ok ? "OK" : "NOT OK"} (${bundle.verdict.expected}). Read-only; nothing was written.`;
    });

  const resolve = async (id: string) => {
    const note = await ask({ title: "Close this write", text: "What did you check, and what is the activity's state now? (kept in the journal)", field: "Your note", confirmLabel: "Mark reviewed" });
    if (!note?.trim()) return;
    void act(`resolve-${id}`, async () => {
      const d = await post("/api/strict/resolve", { journalId: id, note });
      return d.resolved ? `Journal ${id} closed.` : `Journal ${id} was not closed (${String(d.reason ?? "not in review")}).`;
    });
  };

  const stop = () =>
    act("stop", async () => {
      await post("/api/strict/freeze", { frozen: true, reason: "stopped from the dashboard" });
      return "All strict writes are stopped.";
    });

  const lift = async () => {
    const typed = await ask({ title: "Lift the stop switch?", text: "Live merges become possible again. Type UNFREEZE to confirm.", field: "Confirmation", confirmLabel: "Lift the stop", danger: true });
    if (typed !== "UNFREEZE") return refused(typed);
    void act("lift", async () => {
      const d = await post("/api/strict/freeze", { frozen: false, confirm: typed });
      return d.frozen === false ? "Stop lifted." : `Still stopped: ${String(d.reason ?? "")}`;
    });
  };

  const encrypt = async () => {
    const typed = await ask({ title: "Encrypt stored logins?", text: "Encrypt every stored credential with the current key (and re-encrypt those under an old key)? Type ENCRYPT to confirm.", field: "Confirmation", confirmLabel: "Encrypt" });
    if (typed !== "ENCRYPT") return refused(typed);
    void act("encrypt", async () => {
      const d = await post("/api/strict/credentials", { confirm: typed });
      const r = d.result as { encrypted: string[]; rotated: string[]; failed: string[] };
      const done = r.encrypted.length + r.rotated.length;
      return r.failed.length
        ? `Encrypted ${done}; ${r.failed.length} could not be changed (${r.failed.join(", ")}). Check the keys and try again.`
        : `Encrypted ${done} stored credential${done === 1 ? "" : "s"}. Take a new encrypted backup and delete older plaintext ones.`;
    });
  };

  const runAudit = () =>
    act("audit", async () => {
      const res = await fetch(withBasePath("/api/strict/duplicate-audit?days=90"), { cache: "no-store" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; report?: AuditReport; error?: string };
      if (!res.ok || !d.report) throw new Error(d.error ?? `Audit failed (${res.status})`);
      setAudit(d.report);
      return `Audit finished: ${d.report.findings.length} finding(s), ${d.report.cleanupCandidates.length} cleanup candidate(s). Nothing was deleted.`;
    });

  if (!status) {
    return (
      <section aria-labelledby="strict-heading" className="oui-card mb-6">
        <h2 id="strict-heading" className="t-title text-text">Strict in-place merge</h2>
        <p className="mt-1 text-sm text-text-secondary">
          Status is unavailable without a database. Nothing can be written to Garmin until it is.
        </p>
      </section>
    );
  }

  const stopped = status.control.frozen || Boolean(status.envStop);
  const vault = describeVault(status.credentials);
  const open = status.openJournal;
  const verified = status.bindings.verified ?? 0;
  const review = (status.bindings.needs_review ?? 0) + (status.bindings.claimed ?? 0);

  return (
    <section aria-labelledby="strict-heading" className="oui-card mb-6 flex flex-col gap-5">
      {dialog}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="t-eyebrow">Protection</span>
          <h2 id="strict-heading" className="t-headline mt-1 text-text">Strict in-place merge</h2>
          <p className="mt-1 max-w-[62ch] text-sm text-text-secondary">
            Hevy sets are written into the one activity your watch recorded, with a verified backup first and a full
            read-back after. Nothing is uploaded and nothing is deleted.
          </p>
        </div>
        <span
          role="status"
          className={`oui-pill ${stopped ? "bg-danger-bg text-danger" : status.writeBlock.blocked ? "bg-warm-bg text-warning" : "bg-teal-bg text-teal"}`}
        >
          {stopped ? "Writes stopped" : status.writeBlock.blocked ? "Writes blocked" : "Ready"}
        </span>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
        <Fact label="Network firewall" value={status.firewall.installed ? `On\u00a0· ${status.firewall.blocked} blocked` : "Not installed"} tone={status.firewall.installed ? "ok" : "bad"} />
        <Fact label="Ledger" value={status.schema.ready ? "Verified" : "Incomplete"} tone={status.schema.ready ? "ok" : "bad"} />
        <Fact
          label="Automatic sync"
          value={status.automaticEnabled ? (goLiveSteps(status).length ? "Enabled, still locked" : "Owner-enabled") : "Off until approved"}
          tone={status.automaticEnabled ? "warn" : "neutral"}
        />
        <Fact label="Merged & verified" value={String(verified)} tone="neutral" />
        <Fact label="Stored credentials" value={vault.label} tone={vault.tone} />
      </div>

      {(status.writeBlock.blocked || status.envStop || !status.schema.ready || vault.problem) && (
        <div className="rounded-2xl border border-warm-dim/60 bg-warm-bg px-4 py-3 text-sm text-text">
          {status.envStop && <p><strong>{withIdentifiers("H2G_STRICT_STOP")}</strong> is set for this deployment: live writes are off.</p>}
          {status.writeBlock.reason && <p>{withIdentifiers(status.writeBlock.reason)}</p>}
          {!status.schema.ready && <p>Ledger schema incomplete: {status.schema.missing.join(", ")}.</p>}
          {vault.problem && <p>{withIdentifiers(vault.problem)}</p>}
        </div>
      )}

      {goLiveSteps(status).length > 0 && (
        <div className="rounded-2xl border border-border px-4 py-3 text-sm text-text">
          <p className="font-semibold">Manual sync only for now</p>
          <p className="mt-1 text-text-secondary">
            Sync one workout at a time. &ldquo;Sync all&rdquo; and automatic runs stay locked until: {withIdentifiers(goLiveSteps(status).join("; "))}.
          </p>
        </div>
      )}

      {(status.recentMerges ?? []).length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="t-title text-text">Recent merges</h3>
          <ul className="oui-group">
            {(status.recentMerges ?? []).map((m) => (
              <li key={m.journalId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text">
                    Activity{" "}
                    <a className="text-teal underline" href={`https://connect.garmin.com/modern/activity/${m.activityId}`} target="_blank" rel="noreferrer">
                      {m.activityId}
                    </a>
                   &nbsp;· {m.restoredToOriginal ? "restored to the original" : "merged and verified"}
                  </p>
                  <p className="t-caption text-text-muted">
                    Workout {m.hevyId}&nbsp;· journal {m.journalId}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={() => void evidence(m.journalId, m.activityId)}>
                    {busy === `evidence-${m.journalId}` ? "Reading…" : "Evidence"}
                  </button>
                  {!m.restoredToOriginal && (
                    <button type="button" className="oui-button oui-button-danger" disabled={busy !== null} onClick={() => restore(m.journalId, "original")}>
                      Restore original…
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {open.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="t-title text-text">Writes waiting for verification</h3>
          <ul className="oui-group">
            {open.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text">
                    Journal {e.id}&nbsp;· {PHASE_LABEL[e.phase] ?? e.phase}
                  </p>
                  <p className="t-caption text-text-muted">
                    {e.step === "exercise_sets" ? "Sets" : e.step === "metadata" ? "Name and description" : "Restore"}&nbsp;· activity{" "}
                    <a className="text-teal underline" href={`https://connect.garmin.com/modern/activity/${e.activityId}`} target="_blank" rel="noreferrer">
                      {e.activityId}
                    </a>
                   &nbsp;· workout {e.hevyId}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {e.phase !== "needs_review" && (
                    <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={() => void reconcile(e.id)}>
                      Check by read-back
                    </button>
                  )}
                  {e.phase === "needs_review" && (
                    <>
                      <button
                        type="button"
                        className="oui-button oui-button-danger"
                        disabled={busy !== null}
                        id={`restore-toggle-${e.id}`}
                        aria-expanded={restoreChoice === e.id}
                        onClick={() => setRestoreChoice(restoreChoice === e.id ? null : e.id)}
                      >
                        Restore backup…
                      </button>
                      <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={() => resolve(e.id)}>
                        Mark reviewed…
                      </button>
                    </>
                  )}
                </div>
                {restoreChoice === e.id && (
                  <RestoreChoice journalId={e.id} disabled={busy !== null} onChoose={(source) => restore(e.id, source)} />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {review > 0 && status.reviewBindings.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="t-title text-text">Workouts that need a person</h3>
          <ul className="oui-group">
            {status.reviewBindings.map((b) => (
              <li key={b.hevyId} className="px-4 py-3">
                <p className="text-sm font-semibold text-text">
                  Workout {b.hevyId} → activity {b.activityId}&nbsp;· {b.state === "claimed" ? "unfinished" : "needs review"}
                </p>
                {b.lastError && <p className="t-caption mt-0.5 text-text-muted" data-outside-text>{b.lastError}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {status.control.frozen ? (
          <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={lift}>
            Lift stop…
          </button>
        ) : (
          <button type="button" className="oui-button oui-button-danger" disabled={busy !== null} onClick={() => void stop()}>
            Stop all writes
          </button>
        )}
        {status.credentials?.configured && (status.credentials.plaintext > 0 || status.credentials.encryptedPrevious > 0) && (
          <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={encrypt}>
            {busy === "encrypt" ? "Encrypting…" : "Encrypt stored credentials…"}
          </button>
        )}
        <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={() => void runAudit()}>
          {busy === "audit" ? "Auditing…" : "Audit duplicates (read-only)"}
        </button>
      </div>

      {message && (
        <p ref={messageRef} role={message.kind === "error" ? "alert" : "status"} className={`text-sm ${message.kind === "error" ? "text-danger" : "text-success"}`}>
          {message.text}
        </p>
      )}

      {audit && (
        <div className="flex flex-col gap-2">
          <h3 className="t-title text-text">
            Duplicate audit&nbsp;· {audit.window.start}&nbsp;– {audit.window.end}
          </h3>
          <p className="t-caption text-text-muted">
            Read-only. Deleted: {audit.deleted}. The report ID starts with {audit.reportSha256.slice(0, 12)}. Cite it when approving any cleanup.
            {audit.truncatedDays.length > 0 && ` Possibly truncated days: ${audit.truncatedDays.join(", ")}.`}
          </p>
          {audit.findings.length === 0 ? (
            <p className="text-sm text-success">No duplicates or ledger conflicts found.</p>
          ) : (
            <ul className="oui-group">
              {audit.findings.map((f, i) => (
                <li key={i} className="px-4 py-3">
                  <p className="text-sm font-semibold text-text">
                    {f.severity === "duplicate" ? "Duplicate" : f.severity === "conflict" ? "Conflict" : "Note"}&nbsp;· {f.kind.replace(/_/g, " ")}
                  </p>
                  <p className="t-caption mt-0.5 text-text-secondary">{f.evidence.replace(/(\d{4}-\d\d-\d\d)T(\d\d:\d\d)(?::\d\d(?:\.\d+)?)?Z/g, "$1 $2 UTC")}</p>
                  <p className="t-caption mt-0.5 text-text-muted">{f.recommendation}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** One line for the credential vault: sealed with the current key is the only "ok". Counts only, never a value. */
export function describeVault(c: StrictStatusView["credentials"]): { label: string; tone: "ok" | "warn" | "bad" | "neutral"; problem: string | null } {
  if (!c) return { label: "Unknown", tone: "neutral", problem: null };
  if (c.unreadable.length) return { label: "Cannot open", tone: "bad", problem: `Stored credentials cannot be opened with the configured keys (${c.unreadable.join(", ")}). Add the old key as H2G_CREDENTIALS_KEYS_PREVIOUS first.` };
  if (!c.configured) return { label: c.plaintext ? "Not encrypted" : "No key set", tone: "bad", problem: "H2G_CREDENTIALS_KEY is not set: credentials cannot be stored or used in strict mode." };
  if (c.plaintext) return { label: `${c.plaintext} not encrypted`, tone: "bad", problem: `${c.plaintext} stored credential${c.plaintext === 1 ? " is" : "s are"} still plaintext. Encrypt them ("Encrypt stored credentials…" below). Strict mode does not use them until then.` };
  if (c.encryptedPrevious) return { label: `${c.encryptedPrevious} on old key`, tone: "warn", problem: `${c.encryptedPrevious} credential${c.encryptedPrevious === 1 ? " is" : "s are"} sealed with a previous key. Re-encrypt before removing it.` };
  return { label: c.rows ? "Encrypted" : "None stored", tone: "ok", problem: null };
}
