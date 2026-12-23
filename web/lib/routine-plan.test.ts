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
      exercises: [
        { name: "Bench Press (Barbell)", sets: ["3 × 10 reps · 40 kg"] },
        { name: "Bent Over Row (Barbell)", sets: ["3 × 8 reps · 30 kg"] },
      ],
    });
    expect(plank).toEqual({ superset: false, rounds: null, exercises: [{ name: "Plank", sets: ["60 s"] }] });
    expect(garminSupersetRounds(uniform)).toEqual([3]);
  });

  it("keeps an uneven or varied superset grouped without a round count, as Garmin interleaves it", () => {
    for (const r of [
      routine([set(10, 40), set(10, 40)], [set(8, 30)]),
      routine([set(10, 40), set(8, 40)], [set(8, 30), set(8, 30)]),
      routine([set(10, 40, "warmup"), set(10, 40)], [set(8, 30), set(8, 30)]),
    ]) {
      expect(routinePlan(r)[0]).toMatchObject({ superset: true, rounds: null });
      expect(garminSupersetRounds(r)).toEqual([]);
    }
  });

  it("writes rep ranges and pounds", () => {
    const r: HevyRoutine = { exercises: [{ title: "Curl", sets: [{ rep_range: { start: 8, end: 12 }, weight_kg: 10 }] }] };
    expect(routinePlan(r, "lb")[0].exercises[0].sets).toEqual(["8 to 12 reps · 22.05 lbs"]);
  });
});
