/**
 * One wording for a synced workout's outcome, wherever it is shown: the
 * dashboard's recent workouts and sync log, the History table and the workout
 * rows. Each of them had its own map, the dashboard printed the raw codes
 * ("success", "manual"), and every success read "Uploaded", although in strict
 * in-place mode nothing is ever uploaded: the sets are merged into the watch's
 * own activity (sync_method 'strict_inplace').
 */

import type { StrictReasonCode } from "hevy2garmin";
import { DEFAULT_LANGUAGE, type Language } from "./language";

const DE_LABELS = {
  Merged: "Vereint", Matched: "Zugeordnet", Uploaded: "Hochgeladen",
  "Marked as synced": "Als synchronisiert markiert", Restored: "Zurückgesetzt", Skipped: "Übersprungen", Failed: "Fehlgeschlagen",
  Manual: "Manuell", Scheduled: "Geplant", Webhook: "Webhook", "Batch sync": "Sammel-Sync",
  Synced: "Synchronisiert", Preview: "Vorschau", Deferred: "Zurückgestellt",
  Waiting: "Wartet", "Waiting for the watch activity": "Wartet auf die Uhrenaktivität", "Workout still running": "Workout läuft noch",
  "Garmin not readable": "Garmin nicht lesbar", "Activity missing": "Aktivität fehlt", "Not finished": "Nicht abgeschlossen", "Needs review": "Prüfung erforderlich",
  "Outcome uncertain": "Ergebnis unklar", "Nothing to do": "Nichts zu tun", Error: "Fehler",
};
/** Every label of this file: the type check fails when one has no German text. */
type Label = keyof typeof DE_LABELS;

function localized(label: Label, language: Language): string {
  return language === "de" ? DE_LABELS[label] : label;
}

/** A label we know, translated; an unknown code is shown as it reads. */
function named(labels: Record<string, Label>, code: string, language: Language): string {
  return Object.hasOwn(labels, code) ? localized(labels[code], language) : humanize(code);
}

/** synced_workouts.status, and how its sync_method says the workout reached Garmin. */
export function ledgerStatusLabel(status: string, syncMethod?: string | null, language: Language = DEFAULT_LANGUAGE): string {
  switch (status) {
    case "success":
      if (syncMethod === "strict_inplace" || syncMethod === "merge") return localized("Merged", language);
      if (syncMethod === "match") return localized("Matched", language);
      return localized("Uploaded", language);
    case "restored":
      return localized("Restored", language);
    case "manual":
      return localized("Marked as synced", language);
    case "skipped":
      return localized("Skipped", language);
    case "failed":
      return localized("Failed", language);
    default:
      return humanize(status);
  }
}

/** The pill colours for a synced_workouts.status. */
export function ledgerStatusClass(status: string): string {
  return LEDGER_STATUS_CLASS[status] ?? "bg-surface-active text-text-secondary";
}

const LEDGER_STATUS_CLASS: Record<string, string> = {
  success: "bg-success/15 text-success",
  manual: "bg-warm/15 text-warm",
  skipped: "bg-surface-active text-text-muted",
  restored: "bg-warm/15 text-warm",
  failed: "bg-danger/15 text-danger",
};

/** The outcome after the dot in a sync_log.trigger (lib/strict-routes.ts AutomaticOutcome, among others). */
const DE_OUTCOME: Record<string, string> = {
  merged: "vereint", locked: "gesperrt", skipped: "übersprungen", failed: "fehlgeschlagen", synced: "synchronisiert",
  "nothing to do": "nichts zu tun", waiting: "wartet", "garmin unavailable": "Garmin nicht erreichbar", "needs review": "Prüfung erforderlich",
  refused: "abgelehnt", unknown: "unbekannt",
};

/**
 * A sync_log.trigger ("manual", "manual (one)", "cron · merged", "webhook · locked")
 * for people: the first word names who started the run, the rest is kept.
 */
export function syncTriggerLabel(trigger: string, language: Language = DEFAULT_LANGUAGE): string {
  const t = trigger.trim();
  const m = /^([a-z_]+)(.*)$/i.exec(t);
  if (!m) return t || "—";
  const word = m[1].toLowerCase();
  const who = Object.hasOwn(TRIGGER_LABEL, word) ? localized(TRIGGER_LABEL[word], language) : humanize(m[1]);
  // A no-break space, so the dot before an outcome never opens a line.
  const tail = language === "de" ? m[2].replace(/^ \(one\)$/, " (einzeln)").replace(/ · (merged|locked|skipped|failed|synced|nothing to do|waiting|garmin unavailable|needs review|refused|unknown)(?= ·|$)/g, (_, state: string) => " · " + DE_OUTCOME[state]) : m[2];
  return `${who}${tail.replace(/ ·/g, "\u00a0·")}`;
}

const TRIGGER_LABEL: Record<string, Label> = {
  manual: "Manual",
  cron: "Scheduled",
  webhook: "Webhook",
  batch: "Batch sync",
};

/** The pill text for a sync route's answer (lib/strict-routes.ts strictView, or the legacy engine's), and the engine's code if it has one. */
export function syncResultLabel(status: string, strict: boolean, language: Language = DEFAULT_LANGUAGE, code?: unknown): string {
  if (status === "synced") return localized(strict ? "Merged" : "Synced", language);
  if (typeof code === "string" && Object.hasOwn(CODE_LABEL, code)) return localized(CODE_LABEL[code as StrictReasonCode], language);
  // The legacy engine waits for one thing only, the watch activity; the strict one names it by its code.
  if (strict && status === "merge_pending") return localized("Waiting", language);
  return named(SYNC_RESULT_LABEL, status, language);
}

/** One pill per code, so that it never contradicts the sentence beside it (audit N41). The Record makes a new code a compile error here. */
const CODE_LABEL: Record<StrictReasonCode, Label> = {
  stopped: "Deferred",
  server_stop: "Deferred",
  open_write: "Deferred",
  not_released: "Deferred",
  not_ready: "Deferred",
  preview_needed: "Deferred",
  plan_changed: "Deferred",
  busy: "Deferred",
  changed_meanwhile: "Deferred",
  legacy_pending: "Deferred",
  partly_written: "Not finished",
  not_recorded: "Not finished",
  not_finished: "Workout still running",
  no_activity: "Waiting for the watch activity",
  activity_gone: "Activity missing",
  garmin_unreadable: "Garmin not readable",
};

const SYNC_RESULT_LABEL: Record<string, Label> = {
  dry_run: "Preview",
  skipped: "Skipped",
  deferred: "Deferred",
  merge_pending: "Waiting for the watch activity",
  needs_review: "Needs review",
  processing: "Outcome uncertain",
  failed: "Failed",
  none: "Nothing to do",
  error: "Error",
};

/** "needs_review" → "Needs review": never a raw code in front of a person. */
function humanize(code: string): string {
  const words = code.replace(/[_-]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "—";
}
