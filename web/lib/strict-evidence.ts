/**
 * Evidence for one strict merge, READ-ONLY (it replaces what only the retired
 * gate F panel offered, for every verified merge):
 *
 *  - before:   the verified original backup of the activity,
 *  - intended: the journaled sets and name/description writes,
 *  - after:    a fresh read of the activity through the firewall (reads only),
 *
 * each compared, with a verdict that is OK only when every comparison for the
 * expected state (merged, or restored to the original) ran and passed, and a
 * SHA-256 over the whole bundle. Nothing here writes to Garmin or the database.
 */
import {
  activityNameOf,
  comparePreservedMetrics,
  compareSetSequences,
  descriptionOf,
  sha256Canonical,
  strictGarminPort,
} from "hevy2garmin";
import type { GarminClient } from "garmin-auth";
import { getGarminClient } from "./garmin-upload";
import type { Sql } from "./pending-store";
import { postgresStrictLedger } from "./strict-ledger-store";
import { ensureStrictFirewall } from "./strict-sync";

const DONE = ["verified", "needs_review", "restored"];

export async function strictEvidence(sql: Sql, journalId: string, garminClientFactory?: () => Promise<GarminClient>) {
  const ledger = postgresStrictLedger(sql);
  const entry = await ledger.getJournal(journalId);
  if (!entry) return { refused: "no such journal entry" };
  const activityId = entry.garminActivityId;
  const hevyId = entry.hevyId;
  const original = await ledger.getOriginalBackup(activityId);
  const journal = (await ledger.listJournalForActivity(activityId)).filter((e) => e.hevyId === hevyId || e.step === "restore");
  const latest = (step: string) => [...journal].reverse().find((e) => e.step === step) ?? null;
  const setsEntry = [...journal].reverse().find((e) => e.step === "exercise_sets" && DONE.includes(e.phase)) ?? null;
  const metaEntry = [...journal].reverse().find((e) => e.step === "metadata" && DONE.includes(e.phase)) ?? null;
  const restoreEntry = latest("restore");
  const restoredToOriginal = restoreEntry?.phase === "verified" && restoreEntry.detail?.source === "original";
  const merged = !restoredToOriginal && setsEntry?.phase === "verified" && (metaEntry === null || metaEntry.phase === "verified");
  const expected: "merged" | "original" | "untouched" | "review" = restoredToOriginal ? "original" : merged ? "merged" : journal.length === 0 ? "untouched" : "review";

  let after: { detail: Record<string, unknown> | null; sets: Record<string, unknown> | null; error: string | null } = { detail: null, sets: null, error: null };
  try {
    ensureStrictFirewall();
    const port = strictGarminPort(await (garminClientFactory ?? (() => getGarminClient()))());
    after = { detail: await port.activityDetail(activityId), sets: await port.exerciseSets(activityId), error: null };
  } catch (e) {
    after = { detail: null, sets: null, error: (e as Error).message };
  }
  const before = original?.payload as { exerciseSets?: unknown; activityName?: string | null; description?: string | null; preservedMetrics?: Record<string, unknown> } | undefined;
  const afterSets = (after.sets as { exerciseSets?: unknown } | null)?.exerciseSets;
  const nameNow = after.detail ? activityNameOf(after.detail) : null;
  const descriptionNow = after.detail ? descriptionOf(after.detail) : null;
  const metaIntended = (metaEntry?.intended ?? null) as { activityName?: string; description?: string } | null;
  const field = (label: string, want: unknown, got: unknown) => (want === got ? [] : [{ field: label, expected: want, actual: got }]);

  const comparisons = {
    // Garmin answered for this activity in both reads.
    activityIdConfirmed: after.detail && after.sets ? Number(after.detail.activityId) === activityId && Number(after.sets.activityId) === activityId : null,
    // Every journaled intent and the backup still hash to what was stored.
    integrity:
      original === null
        ? null
        : [original.sha256 === sha256Canonical(original.payload) ? null : "original backup", ...journal.map((e) => (sha256Canonical(e.intended) === e.intendedSha256 ? null : `journal ${e.id}`))].filter(Boolean),
    // Native metrics (HR, calories, duration, ...) as they were before the first write.
    preservedMetrics: before?.preservedMetrics && after.detail ? comparePreservedMetrics(before.preservedMetrics, after.detail) : null,
    // The sets on Garmin now against what the verified write intended.
    setsAgainstIntended: setsEntry && after.sets ? compareSetSequences(setsEntry.intended, after.sets, { activityId }) : null,
    // The sets on Garmin now against the original backup, nothing left behind.
    setsAgainstOriginal:
      Array.isArray(before?.exerciseSets) && after.sets
        ? compareSetSequences({ activityId, exerciseSets: before.exerciseSets }, after.sets, { activityId, absentMeansNull: true })
        : null,
    // Name and description against the journaled metadata write.
    metadataAgainstIntended:
      metaIntended && after.detail
        ? [
            ...("activityName" in metaIntended ? field("activityName", metaIntended.activityName, nameNow) : []),
            ...("description" in metaIntended ? field("description", metaIntended.description, descriptionNow) : []),
          ]
        : null,
    // Name and description against the original backup.
    metadataAgainstOriginal: before && after.detail ? [...field("activityName", before.activityName ?? null, nameNow), ...field("description", before.description ?? null, descriptionNow)] : null,
    nameNow,
    descriptionNow,
  };
  const required: Record<typeof expected, Array<keyof typeof comparisons>> = {
    merged: ["activityIdConfirmed", "integrity", "preservedMetrics", "setsAgainstIntended", "metadataAgainstIntended"],
    original: ["activityIdConfirmed", "integrity", "preservedMetrics", "setsAgainstOriginal", "metadataAgainstOriginal"],
    untouched: [],
    review: [],
  };
  const checks = Object.fromEntries(
    required[expected]
      .filter((k) => !(k === "metadataAgainstIntended" && metaEntry === null))
      .map((k) => {
        const v = comparisons[k];
        return [k, v === null ? "not_compared" : v === true || (Array.isArray(v) && v.length === 0) ? "passed" : "failed"];
      }),
  ) as Record<string, "passed" | "failed" | "not_compared">;
  const verdict = {
    expected,
    ok: after.error === null && (expected === "merged" || expected === "original") && Object.values(checks).every((c) => c === "passed"),
    checks,
    readError: after.error,
  };
  const bundle = {
    generatedAt: new Date().toISOString(),
    subject: { journalId, hevyId, activityId },
    verdict,
    before: original ? { backupId: original.id, sha256: original.sha256, capturedAt: original.capturedAt, intact: sha256Canonical(original.payload) === original.sha256, payload: original.payload } : null,
    intended: setsEntry ? { journalId: setsEntry.id, phase: setsEntry.phase, intendedSha256: setsEntry.intendedSha256, intended: setsEntry.intended } : null,
    metadataIntended: metaEntry ? { journalId: metaEntry.id, phase: metaEntry.phase, intendedSha256: metaEntry.intendedSha256, intended: metaEntry.intended } : null,
    restore: restoreEntry ? { journalId: restoreEntry.id, phase: restoreEntry.phase, detail: restoreEntry.detail } : null,
    after: { ...after, setsSha256: afterSets !== undefined ? sha256Canonical(afterSets) : null },
    comparisons,
  };
  return { bundle, bundleSha256: sha256Canonical(bundle) };
}
