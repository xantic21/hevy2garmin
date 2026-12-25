import { describe, expect, it } from "vitest";
import { routineToGarminWorkout, type HevyRoutine } from "hevy2garmin";
import { routinePlan } from "./routine-plan";

const set = (reps: number, weight_kg: number, type = "normal") => ({ type, reps, weight_kg });
const routine = (bench: ReturnType<typeof set>[], row: ReturnType<typeof set>[]): HevyRoutine => ({
  id: "r1",
  title: "Push Pull",
  exercises: [
    { title: "Bench Press (Barbell)", superset_id: 0, rest_seconds: 90, sets: bench },
    { title: "Bent Over Row (Barbell)", superset_id: 0, rest_seconds: 90, sets: row },
    { title: "Plank", superset_id: null, sets: [{ type: "normal", duration_seconds: 60 }] },
  ],
});
/** Repeat blocks of the workout Garmin would get that hold two or more exercises. */
const garminSupersetRounds = (r: HevyRoutine): number[] => {
  const steps = (routineToGarminWorkout(r) as { workoutSegments: Array<{ workoutSteps: Array<Record<string, unknown>> }> })
    .workoutSegments[0].workoutSteps;
  return steps
    .filter((s) => s.type === "RepeatGroupDTO")
    .filter((s) => (s.workoutSteps as Array<{ category?: string; stepName?: string }>).filter((c) => c.category || c.stepName).length >= 2)
    .map((s) => s.numberOfIterations as number);
};

describe("routinePlan", () => {
  const uniform = routine([set(10, 40), set(10, 40), set(10, 40)], [set(8, 30), set(8, 30), set(8, 30)]);

  it("shows a uniform superset as one group with its rounds, as the Garmin workout holds it", () => {
    const [superset, plank] = routinePlan(uniform);
    expect(superset).toEqual({
      superset: true,
      rounds: 3,
      uneven: false,
      rest: "Rest 90 s after each round",
      exercises: [
        { name: "Bench Press (Barbell)", builtIn: true, sets: ["10 reps\u00a0· 40 kg"] },
        { name: "Bent Over Row (Barbell)", builtIn: true, sets: ["8 reps\u00a0· 30 kg"] },
      ],
    });
    expect(plank).toEqual({ superset: false, rounds: null, uneven: false, rest: null, exercises: [{ name: "Plank", builtIn: true, sets: ["60 s"] }] });
    expect(garminSupersetRounds(uniform)).toEqual([3]);
  });

  it("keeps an uneven or varied superset grouped without a round count, as Garmin interleaves it", () => {
    for (const r of [
      routine([set(10, 40), set(10, 40)], [set(8, 30)]),
      routine([set(10, 40), set(8, 40)], [set(8, 30), set(8, 30)]),
      routine([set(10, 40, "warmup"), set(10, 40)], [set(8, 30), set(8, 30)]),
    ]) {
      expect(routinePlan(r)[0]).toMatchObject({ superset: true, rounds: null, uneven: true });
      expect(garminSupersetRounds(r)).toEqual([]);
    }
  });

  it("shows the rests the planned workout has, none after its last set (#730)", () => {
    const r: HevyRoutine = {
      exercises: [
        { title: "Bench", superset_id: 1, rest_seconds: 30, sets: [set(10, 40), set(10, 40)] },
        { title: "Row", superset_id: 1, rest_seconds: 60, sets: [set(8, 30), set(8, 30)] },
        { title: "Curl", rest_seconds: 45, sets: [set(10, 10), set(10, 10)] },
        { title: "Raise", rest_seconds: 20, sets: [set(10, 5)] },
        { title: "Dip", rest_seconds: 0, sets: [set(10, 0)] },
        { title: "Plank", rest_seconds: 60, sets: [{ duration_seconds: 60 }] },
      ],
    };
    expect(routinePlan(r).map((u) => u.rest)).toEqual([
      "Rest 60 s after each round",
      "Rest 45 s after each set",
      "Rest 20 s after the set",
      null,
      null,
    ]);
    const ending = (title: string) => routinePlan({ exercises: r.exercises!.filter((e) => e.title === title) })[0].rest;
    expect(ending("Curl")).toBe("Rest 45 s between sets");
    expect(routinePlan({ exercises: r.exercises!.slice(0, 2) })[0].rest).toBe("Rest 60 s between rounds");
  });

  it("keeps every set of a uniform superset whose sets read differently", () => {
    const r = routine([set(10, 40), set(10, 40, "dropset")], [set(8, 30), set(8, 30)]);
    expect(routinePlan(r)[0]).toMatchObject({ rounds: 2, exercises: [{ sets: ["10 reps\u00a0· 40 kg", "Drop set 10 reps\u00a0· 40 kg"] }, { sets: ["8 reps\u00a0· 30 kg"] }] });
  });

  it("tells Hevy's own English exercise names from the user's", () => {
    const named = (title: string) => routinePlan({ id: "r", exercises: [{ title, sets: [] }] } as never)[0].exercises[0].builtIn;
    expect([named("Bench Press (Barbell)"), named("Schulterdrücken"), named("toString")]).toEqual([true, undefined, undefined]);
  });

  it("does not show a superset for a lone superset id", () => {
    const [only] = routinePlan({ exercises: [{ title: "Bench", superset_id: 3, sets: [set(10, 40)] }] });
    expect(only).toMatchObject({ superset: false, rounds: null, uneven: false });
  });

  it("marks warm-up, drop and failure sets, and reads distance, a zero range and reps before time", () => {
    const r = {
      exercises: [
        {
          title: "Mix",
          sets: [
            { type: "warmup", reps: 10 },
            { type: "dropset", reps: 8 },
            { type: "failure", reps: 6 },
            { distance_meters: 400 },
            { rep_range: { start: 0, end: 0 } },
            { reps: 5, duration_seconds: 30 },
          ],
        },
      ],
    } as HevyRoutine;
    expect(routinePlan(r)[0].exercises[0].sets).toEqual(["Warm-up 10 reps", "Drop set 8 reps", "Failure set 6 reps", "400 m", "open set", "5 reps"]);
  });

  it("writes rep ranges and pounds", () => {
    const r: HevyRoutine = { exercises: [{ title: "Curl", sets: [{ rep_range: { start: 8, end: 12 }, weight_kg: 10 }] }] };
    expect(routinePlan(r, "lb")[0].exercises[0].sets).toEqual(["8 to 12 reps\u00a0· 22.05 lbs"]);
  });
});
