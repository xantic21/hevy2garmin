/**
 * Contract item 5 ("check exercise mappings, units, weights, reps, warm-ups
 * and special cases") as pinned invariants, so drift in the mapping tables or
 * the encoder shows up as a failing test rather than on someone's activity.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HEVY_TO_GARMIN, TEMPLATE_TO_GARMIN } from "../../src/exercise-map";
import { categoryToString } from "../../src/exercise-sets";
import { fitExerciseStrings } from "../../src/exercise-strings";
import { lookupExercise, UNKNOWN_CATEGORY } from "../../src/mapper";
import { blockingIssues, buildStrictIntent, encodeStrictPayload } from "../../src/strict";

const tables = { HEVY_TO_GARMIN, TEMPLATE_TO_GARMIN } as Record<string, Record<string, [number, number]>>;

describe("built-in mapping tables", () => {
  it.each(Object.keys(tables))("%s: the set API name and the FIT profile name agree for every mapped category", (name) => {
    for (const [key, [cat, sub]] of Object.entries(tables[name])) {
      if (cat === UNKNOWN_CATEGORY) continue;
      const api = categoryToString(cat);
      const [fit, fitName] = fitExerciseStrings(cat, sub);
      expect(api, `${key} → ${cat}/${sub}`).not.toBe("UNKNOWN");
      expect(fit, `${key} → ${cat}/${sub}`).toBe(api);
      if (sub === 65535) expect(fitName, key).toBeNull();
      else expect(fitName, `${key} → ${cat}/${sub}`).not.toBeNull();
    }
  });

  it("names exactly the exercises Garmin has no category for, so strict mode asks for a mapping", () => {
    const unknown = Object.entries(HEVY_TO_GARMIN).filter(([, [c]]) => c === UNKNOWN_CATEGORY).map(([k]) => k).sort();
    expect(unknown).toEqual(["Lying Neck Curls", "Lying Neck Curls (Weighted)", "Lying Neck Extension", "Lying Neck Extension (Weighted)"]);
    const w = { id: "x", start_time: "2026-01-01T10:00:00Z", end_time: "2026-01-01T11:00:00Z", exercises: [{ title: unknown[0], sets: [{ type: "normal", reps: 10 }] }] };
    expect(blockingIssues(buildStrictIntent(w)).map((i) => i.code)).toEqual(["unmapped_exercise"]);
  });
});

type ReviewedMapping = {
  title: string;
  before: [number, number];
  pair: [number, number];
  category: string;
  name: string | null;
  template_ids: string[];
};
const reviewed = JSON.parse(
  readFileSync(join(__dirname, "..", "..", "..", "tests", "fixtures", "standard_mapping_review.json"), "utf8"),
) as ReviewedMapping[];

describe("standard mapping semantic review", () => {
  it("pins every standard pair", () => {
    const pins = JSON.parse(
      readFileSync(join(__dirname, "..", "..", "..", "tests", "fixtures", "standard_mapping_pins.json"), "utf8"),
    );
    expect(Object.keys(pins)).toHaveLength(458);
    expect(HEVY_TO_GARMIN).toEqual(pins);
  });

  it.each(reviewed)("$title resolves and encodes the reviewed exercise", ({ title, before, pair, category, name, template_ids }) => {
    expect(pair).not.toEqual(before);
    expect(HEVY_TO_GARMIN[title]).toEqual(pair);
    expect(fitExerciseStrings(...pair)).toEqual([category, name]);
    for (const id of template_ids) {
      expect(TEMPLATE_TO_GARMIN[id]).toEqual(pair);
      expect(lookupExercise("Synthetic localized exercise", id)).toMatchObject({
        category: pair[0], subcategory: pair[1], source: "template",
      });
    }
    const workout = {
      id: "synthetic-review", start_time: "2026-01-01T10:00:00Z", end_time: "2026-01-01T10:01:00Z",
      exercises: [{ title, sets: [{ type: "normal", weight_kg: 10, reps: 5 }] }],
    };
    const intent = buildStrictIntent(workout);
    expect(blockingIssues(intent)).toEqual([]);
    expect(intent.exercises[0]).toMatchObject({
      category: pair[0], subcategory: pair[1], categoryName: category, subName: name,
    });
    if (name === null) expect(intent.issues.map((issue) => issue.code)).toContain("generic_exercise_name");
    const { payload } = encodeStrictPayload(intent, { activityId: 1, startTimeGMT: "2026-01-01 10:00:00", durationS: 60 }, null);
    expect(payload.exerciseSets[0]).toMatchObject({
      weight: 10000, repetitionCount: 5, exercises: [{ category, name, probability: 100 }],
    });
    // User mappings must remain untouched by the standard table correction.
    expect(lookupExercise(title, template_ids[0], { [title]: before })).toMatchObject({
      category: before[0], subcategory: before[1], source: "custom",
    });
  });

  it.each([[37, 35], [45, 4], [49, 3]] as [number, number][])(
    "does not bypass strict category validation for FIT-only %i/%i",
    (category, subcategory) => {
      const intent = buildStrictIntent({
        id: "synthetic-unsupported", start_time: "2026-01-01T10:00:00Z", end_time: "2026-01-01T10:01:00Z",
        exercises: [{ title: "Synthetic unsupported", sets: [{ type: "normal", reps: 5 }] }],
      }, { customMappings: { "Synthetic unsupported": [category, subcategory] } });
      expect(blockingIssues(intent).map((issue) => issue.code)).toContain("invalid_mapping");
    },
  );
});

describe("units and numbers", () => {
  const frame = { activityId: 1, startTimeGMT: "2026-01-01 10:00:00", durationS: 3600 };
  const one = (set: Record<string, unknown>) => {
    const intent = buildStrictIntent({
      id: "u",
      start_time: "2026-01-01T10:00:00Z",
      end_time: "2026-01-01T11:00:00Z",
      exercises: [{ title: "Bench Press (Barbell)", sets: [set] }],
    });
    return encodeStrictPayload(intent, frame, null).payload.exerciseSets[0];
  };

  it.each([
    [100, 100000],
    [22.5, 22500],
    [45.359237, 45359], // 100 lb as Hevy reports it: kilograms, never pounds
    [2.267962, 2268], // 5 lb plate
    [0.5, 500],
    [0, 0],
  ])("%f kg is written as %i g", (kg, grams) => {
    expect(one({ type: "normal", weight_kg: kg, reps: 5 }).weight).toBe(grams);
  });

  it("keeps a recorded zero apart from a missing value, for weight and reps", () => {
    expect(one({ type: "normal", weight_kg: null, reps: 0 })).toMatchObject({ weight: null, repetitionCount: 0 });
    expect(one({ type: "normal", weight_kg: 0, reps: null })).toMatchObject({ weight: 0, repetitionCount: null });
  });

  it("uses a timed set's own duration (plank, carries)", () => {
    expect(one({ type: "normal", duration_seconds: 75 }).duration).toBeGreaterThan(0);
  });
});

describe("the anonymised real-workout fixture through the strict model", () => {
  const workouts = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "tests", "fixtures", "real_workouts.json"), "utf8")) as Array<Record<string, unknown>>;

  it("every workout either validates or names exactly what blocks it", () => {
    const report = workouts.map((w) => {
      const intent = buildStrictIntent({ ...w, end_time: w.end_time ?? w.start_time });
      return { id: w.id, block: blockingIssues(intent).map((i) => i.code) };
    });
    for (const r of report) {
      for (const code of r.block) expect(["unmapped_exercise", "invalid_interval"]).toContain(code);
    }
    // The fixture is a regression baseline: most real sessions must be writable.
    expect(report.filter((r) => r.block.length === 0).length).toBeGreaterThanOrEqual(Math.ceil(workouts.length * 0.8));
  });
});
