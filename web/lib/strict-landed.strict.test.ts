/**
 * Audit N39: what Garmin has taken and what was verified is never called "Not merged". From the
 * engine's own answer to the sentence on the dashboard, in both languages.
 */
import { describe, expect, it } from "vitest";
import { memoryStrictLedger, strictInPlaceSync, type StrictGarminPort, type StrictLedger } from "hevy2garmin";
import { outcomeLine } from "./strict-preview";
import { strictView } from "./strict-routes";
import { serverMessage, UNTRANSLATED_MARK } from "./i18n/server-messages";

const NOW = new Date("2026-02-02T20:00:00Z");
const workout = {
  id: "syn-1",
  title: "Legs (synthetic)",
  start_time: "2026-02-02T18:01:00Z",
  end_time: "2026-02-02T18:53:00Z",
  updated_at: "2026-02-02T19:00:00Z",
  exercises: [{ title: "Squat (Barbell)", sets: [{ type: "normal", weight_kg: 100, reps: 5 }] }],
};

type Answers = { sets?: string; name?: string; readBack?: string; lost?: (ledger: StrictLedger) => Partial<StrictLedger> };

/** One live run. `sets`, `name`, `readBack`: Garmin fails there with that text; `lost`: the ledger's calls that fail. */
async function live({ sets, name, readBack, lost }: Answers) {
  const activity = { activityName: "Strength", description: "", sets: [] as unknown[] };
  let sent = false;
  const read = <T>(v: T): T => {
    if (sent && readBack) throw new Error(readBack);
    return v;
  };
  const garmin: StrictGarminPort = {
    activitiesByDate: async () => [{ activityId: 7, startTimeGMT: "2026-02-02 18:00:00", duration: 3300, manufacturer: "GARMIN", activityType: { typeKey: "strength_training" } }] as never,
    activityDetail: async () =>
      read({
        activityId: 7,
        activityName: activity.activityName,
        description: activity.description,
        activityTypeDTO: { typeKey: "strength_training" },
        metadataDTO: { manufacturer: "GARMIN", deviceMetaDataDTO: { deviceId: 1 } },
        summaryDTO: { startTimeGMT: "2026-02-02 18:00:00", duration: 3300, averageHR: 121, maxHR: 160, calories: 380 },
      }),
    exerciseSets: async () => read({ activityId: 7, exerciseSets: structuredClone(activity.sets) }),
    putExerciseSets: async (_id, payload) => {
      sent = true;
      if (sets) throw new Error(sets);
      activity.sets = structuredClone(payload.exerciseSets as unknown[]);
    },
    updateActivityMetadata: async (_id, fields) => {
      if (name) throw new Error(name);
      Object.assign(activity, fields);
    },
  };
  const ledger = memoryStrictLedger(() => NOW);
  const result = await strictInPlaceSync(
    {
      ledger: { ...ledger, ...lost?.(ledger) },
      legacy: { loadSyncedIds: async () => new Set(), loadPendingIds: async () => new Set(), markSynced: async () => {} } as never,
      garmin: async () => garmin,
      fetchWorkouts: async () => [workout] as never,
      now: () => NOW,
      sleep: async () => {},
    },
    { dryRun: false, trigger: "manual", targetHevyId: "syn-1", verifyDelayMs: 0 },
  );
  // As the dashboard gets it: the route's answer as JSON.
  const line = outcomeLine(JSON.parse(JSON.stringify(strictView(result))))!;
  return { result, en: line.text, detail: line.detail!, de: serverMessage(line.text, "de"), detailDe: serverMessage(line.detail!, "de") };
}

/** The n-th call of a ledger method, and every one after it, finds no database. */
const goneAt = (method: "getControl" | "renewActivityLock" | "releaseBinding" | "advanceJournal", n: number) => (ledger: StrictLedger) => {
  let calls = 0;
  return { [method]: async (...a: never[]) => (++calls < n ? (ledger[method] as (...a: never[]) => unknown)(...a) : Promise.reject(new Error("connection terminated"))) } as Partial<StrictLedger>;
};

const PARTLY = [/^Partly merged: the sets are on Garmin and verified, the name and description are not; preview/, /^Teilweise vereint: die Sätze sind bei Garmin und geprüft, Name und Beschreibung noch nicht; /];
const RECORD = [/^Merged, not finished: it is on Garmin and verified, but not recorded here yet; preview/, /^Vereint, noch nicht abgeschlossen: es ist bei Garmin und geprüft, aber hier noch nicht vermerkt; /];
const UNKNOWN = [/^Unclear: the result of the write is unknown\.$/, /^Unklar: das Ergebnis des Schreibvorgangs ist unbekannt\.$/];
const NOTHING = [/^Not merged: the merge failed\.$/, /^Nicht vereint: das Vereinen ist fehlgeschlagen\.$/];

describe("the sentence after a failure says what is on Garmin (audit N39)", () => {
  it.each<[string, Answers, status: string, RegExp[]]>([
    ["the name is refused", { name: "PUT → 400" }, "failed", PARTLY],
    ["the name times out", { name: "The operation was aborted due to timeout" }, "failed", PARTLY],
    ["the database is lost before the name", { lost: goneAt("getControl", 3) }, "failed", PARTLY],
    ["the database is lost after both writes", { lost: goneAt("renewActivityLock", 5) }, "failed", RECORD],
    ["the last record is lost", { lost: goneAt("releaseBinding", 1) }, "failed", RECORD],
    ["the read-back fails", { readBack: "connectapi → 503" }, "uncertain", UNKNOWN],
    ["the database is lost while the sets are on their way", { lost: goneAt("advanceJournal", 2) }, "uncertain", UNKNOWN],
    ["the FIRST write is refused", { sets: "PUT → 400" }, "failed", NOTHING],
    ["the FIRST write times out", { sets: "The operation was aborted due to timeout" }, "failed", NOTHING],
  ])("%s", async (_name, answers, status, [en, de]) => {
    const r = await live(answers);
    expect(r.result.status).toBe(status);
    expect(r.en).toMatch(en);
    expect(r.de).toMatch(de);
  });

  it("the exact text names what is unchanged: the name after the second write, the activity after the first", async () => {
    const name = await live({ name: "PUT → 400" });
    expect(name.detail).toBe("Garmin did not apply the metadata write: PUT → 400; the name and description are unchanged");
    expect(name.detailDe).toMatch(/^Garmin hat Name und Beschreibung nicht übernommen: .*; sie sind unverändert$/);
    const sets = await live({ sets: "PUT → 400" });
    expect(sets.detail).toBe("Garmin did not apply the exercise_sets write: PUT → 400; the activity is unchanged");
    expect(sets.detailDe).toMatch(/; die Aktivität ist unverändert$/);
  });

  it("a run without a failure is a merge", async () => {
    const r = await live({});
    expect(r).toMatchObject({ en: "Merged and verified into Garmin activity 7.", result: { status: "synced", writes: 2 } });
    expect(r.de).not.toContain(UNTRANSLATED_MARK);
  });
});
