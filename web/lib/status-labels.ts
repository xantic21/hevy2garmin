/**
 * One wording for a synced workout's outcome, wherever it is shown: the
 * dashboard's recent workouts and sync log, the History table and the workout
 * rows. Each of them had its own map, the dashboard printed the raw codes
 * ("success", "manual"), and every success read "Uploaded", although in strict
 * in-place mode nothing is ever uploaded: the sets are merged into the watch's
 * own activity (sync_method 'strict_inplace').
 */

/** synced_workouts.status, and how its sync_method says the workout reached Garmin. */
export function ledgerStatusLabel(status: string, syncMethod?: string | null): string {
  switch (status) {
    case "success":
      if (syncMethod === "strict_inplace" || syncMethod === "merge") return "Merged";
      if (syncMethod === "match") return "Matched";
      return "Uploaded";
    case "manual":
      return "Marked as synced";
    case "skipped":
      return "Skipped";
    case "failed":
      return "Failed";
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
  failed: "bg-danger/15 text-danger",
};

/**
 * A sync_log.trigger ("manual", "manual (one)", "cron · merged", "webhook · locked")
 * for people: the first word names who started the run, the rest is kept.
 */
export function syncTriggerLabel(trigger: string): string {
  const t = trigger.trim();
  const m = /^([a-z_]+)(.*)$/i.exec(t);
  if (!m) return t || "—";
  const who = TRIGGER_LABEL[m[1].toLowerCase()] ?? humanize(m[1]);
  // A no-break space, so the dot before an outcome never opens a line.
  return `${who}${m[2].replace(/ ·/g, "\u00a0·")}`;
}

const TRIGGER_LABEL: Record<string, string> = {
  manual: "Manual",
  cron: "Scheduled",
  webhook: "Webhook",
  batch: "Sync all",
};

/** The pill text for a sync route's answer (lib/strict-routes.ts strictView, or the legacy engine's). */
export function syncResultLabel(status: string, strict: boolean): string {
  if (status === "synced") return strict ? "Merged" : "Synced";
  return SYNC_RESULT_LABEL[status] ?? humanize(status);
}

const SYNC_RESULT_LABEL: Record<string, string> = {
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
