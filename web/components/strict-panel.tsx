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
import { goLiveSteps } from "@/lib/go-live-steps";
import { FoldArrow } from "@/components/fold-arrow";
import { withIdentifiers } from "@/components/identifiers";
import { useCallback, useState, useEffect, useRef } from "react";
import { EngineReason, TechnicalDetails } from "@/components/technical-details";
import { withBasePath } from "@/lib/base-path";
import { useRouter } from "next/navigation";
import { CandidateRow } from "@/components/candidates-list";
import { useDialog } from "@/components/use-dialog";
import { useLanguage } from "@/components/language-provider";
import { formatDate } from "@/lib/format-date";
import { strict } from "@/lib/i18n/strict";
import { DEFAULT_LANGUAGE, formatDisplayNumber, type Language } from "@/lib/language";
import { expectedWord, findingKind, serverMessage, statusWord } from "@/lib/i18n/server-messages";

export interface StrictStatusView {
  mode: "strict_inplace";
  automaticEnabled: boolean;
  envStop?: boolean;
  firewall: { installed: boolean; blocked: number; recent: Array<{ at: string; reason: string; method: string; path: string }> };
  schema: { ready: boolean; missing: string[] };
  writeBlock: { blocked: boolean; reason: string | null };
  control: { frozen: boolean; reason: string | null; updatedAt: string | null };
  openJournal: Array<{ id: string; hevyId: string; activityId: number; step: string; phase: string; updatedAt: string; title?: string | null; startTime?: string | null }>;
  bindings: Record<string, number>;
  reviewBindings: Array<{ hevyId: string; activityId: number; state: string; lastError: string | null; title?: string | null; startTime?: string | null; updatedAt?: string }>;
  credentials?: { configured: boolean; currentKid: string | null; rows: number; encryptedCurrent: number; encryptedPrevious: number; plaintext: number; unreadable: string[] };
  /** Go-live state: "Sync all" and automatic runs need a verified manual sync and a start date. */
  firstSyncVerified?: boolean;
  syncStartDate?: string | null;
  /** The latest verified merges; each can be undone (original backup) and evidenced. */
  recentMerges?: Array<{ hevyId: string; activityId: number; journalId: string; updatedAt: string; restoredToOriginal: boolean; title?: string | null; startTime?: string | null }>;
}

export { goLiveSteps };

interface AuditReport {
  window: { start: string; end: string };
  summary: Record<string, number>;
  cleanupCandidates: Array<{ activityId: number; keepActivityId: number; hevyId: string; reason: string }>;
  findings: Array<{ kind: string; severity: string; evidence: string; recommendation: string; activityIds: number[] }>;
  truncatedDays: string[];
  reportSha256: string;
  deleted: 0;
}

function GarminLink({ id }: { id: number }) {
  return (
    <a className="text-teal underline" href={`https://connect.garmin.com/modern/activity/${id}`} target="_blank" rel="noreferrer">
      {id}
    </a>
  );
}

export type RestoreSource = "original" | "pre_write";

export function restorePrompt(journalId: string, source: RestoreSource, language: Language = DEFAULT_LANGUAGE): string {
  const t = strict[language];
  return `${t.restorePrompt[source]}\n${t.restoreTypeToConfirm(journalId)}`;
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
  language: Language = DEFAULT_LANGUAGE,
): { journalId: string; source: RestoreSource; confirm: string } | null {
  if (source !== "original" && source !== "pre_write") return null;
  const typed = ask(restorePrompt(journalId, source, language));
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
  language = DEFAULT_LANGUAGE,
}: {
  journalId: string;
  disabled: boolean;
  onChoose: (source: RestoreSource | null) => void;
  language?: Language;
}) {
  // A prop, not the context: this stays a stateless function.
  const t = strict[language];
  return (
    <div role="group" aria-label={t.restoreGroup(journalId)} className="flex w-full flex-col gap-2 rounded-2xl bg-canvas/70 px-4 py-3">
      <p className="t-caption text-text-secondary">{t.restoreWhich}</p>
      <ul className="t-caption list-disc pl-4 text-text-muted">
        <li>{t.restoreOriginalHelp}</li>
        <li>{t.restorePreWriteHelp}</li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="oui-button oui-button-danger" disabled={disabled} onClick={() => onChoose("original")}>
          {t.restoreOriginal}
        </button>
        <button type="button" className="oui-button oui-button-danger" disabled={disabled} onClick={() => onChoose("pre_write")}>
          {t.restorePreWrite}
        </button>
        <button type="button" className="oui-button oui-button-tonal" onClick={() => onChoose(null)}>
          {t.cancel}
        </button>
      </div>
    </div>
  );
}

async function send(path: string, body: unknown, language: Language) {
  const res = await fetch(withBasePath(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || data.ok === false) throw new Error(data.error ? serverMessage(String(data.error), language) : strict[language].requestFailed(res.status));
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

export function StrictPanel({ initial, connected = true, timeZone = null }: { initial: StrictStatusView | null; connected?: boolean; timeZone?: string | null }) {
  const language = useLanguage();
  const t = strict[language];
  const router = useRouter();
  const post = (path: string, body: unknown) => send(path, body, language);
  const [status, setStatus] = useState<StrictStatusView | null>(initial);
  // The page read again (after a sync elsewhere on it) brings a newer state: take it over.
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    setStatus(initial);
  }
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
      router.refresh();
    } catch (e) {
      setMessage({ kind: "error", text: serverMessage((e as Error).message, language) });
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
    if (typed !== null) setMessage({ kind: "error", text: t.nothingSent });
  };

  const reconcile = (id: string) =>
    act(`reconcile-${id}`, async () => {
      const d = await post("/api/strict/reconcile", { journalId: id });
      const r = d.result as { status: string; reason: string | null };
      return t.reconcileResult(id, statusWord(r.status, language), r.reason && serverMessage(r.reason, language));
    });

  const restore = async (id: string, source: RestoreSource | null) => {
    if (!source) {
      // The choice closes: the focus goes back to the button that opened it.
      document.getElementById(`restore-toggle-${id}`)?.focus();
      return setRestoreChoice(null);
    }
    // The choice stays open until something is sent, so Cancel and Escape give
    // the focus back to the button that asked.
    const typed = await ask({ title: t.restoreTitle, text: restorePrompt(id, source, language), field: t.confirmationField, confirmLabel: t.restore, danger: true });
    if (typed !== `RESTORE ${id}`) refused(typed);
    const body = restoreBody(id, source, () => typed, language);
    if (!body) return; // Cancel, or the phrase was not typed: nothing is sent.
    setRestoreChoice(null);
    void act(`restore-${id}`, async () => {
      const d = await post("/api/strict/restore", body);
      const r = d.result as { status: string; reason: string | null };
      const evidenceHint = r.status === "restored" && body.source === "original" ? t.evidenceHint : "";
      return t.restoreResult(id, statusWord(r.status, language), r.reason && serverMessage(r.reason, language), evidenceHint);
    });
  };

  const evidence = (id: string, activityId: number) =>
    act(`evidence-${id}`, async () => {
      const d = await post("/api/strict/evidence", { journalId: id });
      if (d.refused) throw new Error(serverMessage(String(d.refused), language));
      const bundle = d.bundle as { verdict: { ok: boolean; expected: string } };
      const blob = new Blob([JSON.stringify({ bundle: d.bundle, bundleSha256: d.bundleSha256 }, null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `strict-evidence-${activityId}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
      return t.evidenceResult(activityId, bundle.verdict.ok, expectedWord(bundle.verdict.expected, language));
    });

  const resolve = async (id: string) => {
    const note = await ask({ title: t.closeTitle, text: t.closeText, field: t.noteField, confirmLabel: t.markReviewed });
    if (!note?.trim()) return;
    void act(`resolve-${id}`, async () => {
      const d = await post("/api/strict/resolve", { journalId: id, note });
      return d.resolved ? t.journalClosed(id) : t.journalNotClosed(id, d.reason == null ? null : serverMessage(String(d.reason), language));
    });
  };

  const stop = () =>
    act("stop", async () => {
      await post("/api/strict/freeze", { frozen: true, reason: "stopped from the dashboard" });
      return t.allStopped;
    });

  const lift = async () => {
    const typed = await ask({ title: t.liftTitle, text: t.liftText, field: t.confirmationField, confirmLabel: t.liftConfirm, danger: true });
    if (typed !== "UNFREEZE") return refused(typed);
    void act("lift", async () => {
      const d = await post("/api/strict/freeze", { frozen: false, confirm: typed });
      return d.frozen === false ? t.stopLifted : t.stillStopped(serverMessage(String(d.reason ?? ""), language));
    });
  };

  const encrypt = async () => {
    const typed = await ask({ title: t.encryptTitle, text: t.encryptText, field: t.confirmationField, confirmLabel: t.encrypt });
    if (typed !== "ENCRYPT") return refused(typed);
    void act("encrypt", async () => {
      const d = await post("/api/strict/credentials", { confirm: typed });
      const r = d.result as { encrypted: string[]; rotated: string[]; failed: string[] };
      const done = r.encrypted.length + r.rotated.length;
      return r.failed.length
        ? t.encryptPartly(done, r.failed.length, r.failed.join(", "))
        : t.encryptDone(done);
    });
  };

  const runAudit = () =>
    act("audit", async () => {
      const res = await fetch(withBasePath("/api/strict/duplicate-audit?days=90"), { cache: "no-store" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; report?: AuditReport; error?: string };
      if (!res.ok || !d.report) throw new Error(d.error ? serverMessage(d.error, language) : t.auditFailed(res.status));
      setAudit(d.report);
      return t.auditFinished(d.report.findings.length, d.report.cleanupCandidates.length);
    });

  if (!status) {
    return (
      <section aria-labelledby="strict-heading" className="oui-card mb-6">
        <h2 id="strict-heading" className="t-title text-text">{t.heading}</h2>
        <p className="mt-1 text-sm text-text-secondary">{t.unavailable}</p>
      </section>
    );
  }

  const stopped = status.control.frozen || Boolean(status.envStop);
  const vault = describeVault(status.credentials, language);
  const open = status.openJournal;
  const verified = status.bindings.verified ?? 0;
  const review = (status.bindings.needs_review ?? 0) + (status.bindings.claimed ?? 0);
  // A calendar day has no time zone of its own; an instant is shown in the page's.
  // Plain text: the formatted date breaks only where a line may break.
  const withDates = (text: string) =>
    text.replace(/\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z)?/g, (iso) =>
      iso.includes("T") ? formatDate(iso, timeZone, "dateTimeYear", iso, language) : formatDate(iso, "UTC", "date", iso, language),
    );
  // Audit H-04: "Ready" only when a write could really happen.
  const notReady = !status.schema.ready || vault.tone === "bad" || !status.firewall.installed || !connected;
  const allWell = !stopped && !status.writeBlock.blocked && !notReady && open.length === 0 && review === 0;
  // The workout's own name and start; without a name its ID, so no two entries read alike.
  const heading = (entry: { hevyId: string; title?: string | null; startTime?: string | null; updatedAt?: string }) => {
    const at = entry.startTime ? formatDate(entry.startTime, timeZone, "dateTime", "—", language) : entry.updatedAt ? formatDate(entry.updatedAt, timeZone, "date", "—", language) : "";
    return `${entry.title || `${t.workoutLabel} ${entry.hevyId}`}${at ? `\u00a0· ${at}` : ""}`;
  };

  return (
    <section aria-labelledby="strict-heading" className="oui-card mb-6 flex flex-col gap-5 tabular-nums">
      {dialog}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1 basis-[20rem]">
          <span className="t-eyebrow">{t.protection}</span>
          <h2 id="strict-heading" className="t-headline mt-1 text-text">{t.heading}</h2>
          <div className="mt-1 flex max-w-[62ch] flex-col gap-1 text-sm text-text-secondary">
            {t.intro.map((line) => <p key={line}>{line}</p>)}
          </div>
        </div>
        <span
          role="status"
          className={`oui-pill ${stopped ? "bg-danger-bg text-danger" : status.writeBlock.blocked || notReady ? "bg-warm-bg text-warning" : "bg-teal-bg text-on-teal-bg"}`}
        >
          {stopped ? t.writesStopped : status.writeBlock.blocked ? t.writesBlocked : notReady ? t.notReady : t.ready}
        </span>
      </div>

      {(status.writeBlock.blocked || status.envStop || !status.schema.ready || vault.problem) && (
        <div className="rounded-2xl border border-warm-dim/60 bg-warm-bg px-4 py-3 text-sm text-text">
          {status.envStop && <p><strong>{withIdentifiers("H2G_STRICT_STOP")}</strong>{t.envStopRest}</p>}
          {status.writeBlock.reason && (
            <>
              <p>{status.control.frozen ? t.blockedStopped : t.blockedOpen}</p>
              <EngineReason label={t.details} text={serverMessage(status.writeBlock.reason, language)} />
            </>
          )}
          {!status.schema.ready && <p>{t.schemaIncomplete(status.schema.missing.join(", "))}</p>}
          {vault.problem && <p>{withIdentifiers(vault.problem)}</p>}
        </div>
      )}

      {open.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="t-title text-text">{t.openWrites}</h3>
          <ul className="oui-group">
            {open.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text">
                    {heading(e)}&nbsp;· {t.phase[e.phase] ?? e.phase}
                  </p>
                  <p className="t-caption text-text-muted">
                    {e.step === "exercise_sets" ? t.stepSets : e.step === "metadata" ? t.stepMetadata : t.stepRestore}
                  </p>
                  <TechnicalDetails label={t.details}>
                    <span className="inline-block max-w-full">{t.journal} {e.id}</span>&nbsp;· {t.activityLower}{" "}<GarminLink id={e.activityId} />&nbsp;· {t.workoutLower} {e.hevyId}
                  </TechnicalDetails>
                </div>
                <div className="flex flex-wrap gap-2">
                  {e.phase !== "needs_review" && (
                    <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={() => void reconcile(e.id)}>
                      {t.checkReadBack}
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
                        {t.restoreBackup}
                      </button>
                      <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={() => resolve(e.id)}>
                        {t.markReviewedButton}
                      </button>
                    </>
                  )}
                </div>
                {restoreChoice === e.id && (
                  <RestoreChoice language={language} journalId={e.id} disabled={busy !== null} onChoose={(source) => restore(e.id, source)} />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {review > 0 && status.reviewBindings.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="t-title text-text">{t.needPerson}</h3>
          <ul className="oui-group">
            {status.reviewBindings.map((b) => {
              const entry = (
                <>
                  <p className="text-sm font-semibold text-text">
                    {heading(b)}&nbsp;· {b.state === "claimed" ? t.unfinished : t.needsReview}
                  </p>
                  <TechnicalDetails label={t.details}>
                    {t.workoutLabel} {b.hevyId}&nbsp;· {t.activityLower} <GarminLink id={b.activityId} />
                    {b.lastError && <span className="mt-0.5 block" data-outside-text>{withDates(serverMessage(b.lastError, language))}</span>}
                  </TechnicalDetails>
                </>
              );
              // An unfinished one is no longer in the "To sync" list: a manual sync, previewed and confirmed, ends it (audit N33).
              return b.state === "claimed" ? (
                <CandidateRow key={b.hevyId} c={{ hevy_id: b.hevyId, title: b.title ?? null, start_time: b.startTime ?? null }} timeZone={timeZone}>
                  {entry}
                </CandidateRow>
              ) : (
                <li key={b.hevyId} className="px-4 py-3">{entry}</li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {status.control.frozen ? (
          <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={lift}>
            {t.liftButton}
          </button>
        ) : (
          <button type="button" className="oui-button oui-button-danger" disabled={busy !== null} onClick={() => void stop()}>
            {t.stopAll}
          </button>
        )}
        {status.credentials?.configured && (status.credentials.plaintext > 0 || status.credentials.encryptedPrevious > 0) && (
          <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={encrypt}>
            {busy === "encrypt" ? t.encrypting : t.encryptButton}
          </button>
        )}
        <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={() => void runAudit()}>
          {busy === "audit" ? t.auditing : t.auditButton}
        </button>
      </div>

      {message && (
        <p ref={messageRef} role={message.kind === "error" ? "alert" : "status"} className={`text-sm ${message.kind === "error" ? "text-danger" : "text-success"}`}>
          {withDates(message.text)}
        </p>
      )}

      {audit && (
        <div className="flex flex-col gap-2">
          <h3 className="t-title text-text">
            {t.auditTitle}&nbsp;· <span className="whitespace-nowrap">{withDates(audit.window.start)}&nbsp;–</span> <span className="whitespace-nowrap">{withDates(audit.window.end)}</span>
          </h3>
          <p className="t-caption text-text-muted">
            {t.auditMeta(audit.deleted, audit.reportSha256.slice(0, 12))}
            {audit.truncatedDays.length > 0 && withDates(t.truncatedDays(audit.truncatedDays.join(", ")))}
          </p>
          {audit.findings.length === 0 ? (
            <p className="text-sm text-success">{t.noFindings}</p>
          ) : (
            <ul className="oui-group">
              {audit.findings.map((f, i) => (
                <li key={i} className="px-4 py-3">
                  <p className="text-sm font-semibold text-text">
                    {f.severity === "duplicate" ? t.duplicate : f.severity === "conflict" ? t.conflict : t.note}&nbsp;· {findingKind(f.kind, language)}
                  </p>
                  <p className="t-caption mt-0.5 text-text-secondary">{withDates(serverMessage(f.evidence, language))}</p>
                  <p className="t-caption mt-0.5 text-text-muted">{withDates(serverMessage(f.recommendation, language))}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {/* Audit H-17: the protection details fold away while nothing needs a person. */}
      <details open={!allWell} className="group/protection">
        <summary className="flex min-h-12 cursor-pointer items-center gap-1 text-sm font-semibold text-text">
          <FoldArrow className="group-open/protection:rotate-90" />
          {t.protectionDetails}
        </summary>
        <div className="flex flex-col gap-5 pt-2">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
            <Fact label={t.firewall} value={status.firewall.installed ? t.firewallOn(status.firewall.blocked) : t.firewallOff} tone={status.firewall.installed ? "ok" : "bad"} />
            <Fact label={t.ledger} value={status.schema.ready ? t.verified : t.incomplete} tone={status.schema.ready ? "ok" : "bad"} />
            <Fact
              label={t.automaticSync}
              value={status.automaticEnabled ? (goLiveSteps(status).length ? t.enabledLocked : t.ownerEnabled) : t.offUntilApproved}
              tone={status.automaticEnabled ? "warn" : "neutral"}
            />
            <Fact label={t.mergedVerified} value={formatDisplayNumber(verified, language)} tone="neutral" />
            <Fact label={t.storedCredentials} value={vault.label} tone={vault.tone} />
          </div>

          {goLiveSteps(status).length > 0 && (
            <div className="rounded-2xl border border-border px-4 py-3 text-sm text-text">
              <p className="font-semibold">{t.manualOnly}</p>
              <p className="mt-1 text-text-secondary">
                {withIdentifiers(t.lockedUntil(goLiveSteps(status, language).join("; ")))}
              </p>
            </div>
          )}

          {(status.recentMerges ?? []).length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="t-title text-text">{t.recentMerges}</h3>
              <ul className="oui-group">
                {(status.recentMerges ?? []).map((m) => (
                  <li key={m.journalId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-text">
                        {heading(m)}&nbsp;· {m.restoredToOriginal ? t.restoredToOriginal : t.mergedAndVerified}
                      </p>
                      <TechnicalDetails label={t.details}>
                        {t.activity}{" "}<GarminLink id={m.activityId} />&nbsp;· {t.workoutLower} {m.hevyId}&nbsp;· <span className="inline-block max-w-full">{t.journalLower} {m.journalId}</span>
                      </TechnicalDetails>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="oui-button oui-button-tonal" disabled={busy !== null} onClick={() => void evidence(m.journalId, m.activityId)}>
                        {busy === `evidence-${m.journalId}` ? t.reading : t.evidence}
                      </button>
                      {!m.restoredToOriginal && (
                        <button type="button" className="oui-button oui-button-danger" disabled={busy !== null} onClick={() => restore(m.journalId, "original")}>
                          {t.restoreOriginal}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </details>
    </section>
  );
}

/** One line for the credential vault: sealed with the current key is the only "ok". Counts only, never a value. */
export function describeVault(c: StrictStatusView["credentials"], language: Language = DEFAULT_LANGUAGE): { label: string; tone: "ok" | "warn" | "bad" | "neutral"; problem: string | null } {
  const t = strict[language];
  if (!c) return { label: t.vaultUnknown, tone: "neutral", problem: null };
  if (c.unreadable.length) return { label: t.vaultCannotOpen, tone: "bad", problem: t.vaultCannotOpenProblem(c.unreadable.join(", ")) };
  if (!c.configured) return { label: c.plaintext ? t.vaultNotEncrypted : t.vaultNoKey, tone: "bad", problem: t.vaultNoKeyProblem };
  if (c.plaintext) return { label: t.vaultPlainLabel(c.plaintext), tone: "bad", problem: t.vaultPlainProblem(c.plaintext) };
  if (c.encryptedPrevious) return { label: t.vaultOldLabel(c.encryptedPrevious), tone: "warn", problem: t.vaultOldProblem(c.encryptedPrevious) };
  return { label: c.rows ? t.vaultEncrypted : t.vaultNone, tone: "ok", problem: null };
}
