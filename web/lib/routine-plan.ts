/**
 * What a Hevy routine plans, for reading on the Routines page. Grouped by the
 * engine's own functions, so a superset shows here exactly as the planned
 * workout on Garmin would hold it (#806). Presentation only: nothing is written.
 */
import { routineUnits, supersetBlockRounds, type HevyRoutine, type RoutineSet } from "hevy2garmin";
import { weightFromKg, type WeightUnit } from "./weight-units";

export interface PlannedExercise {
  name: string;
  /** Each set in performed order; identical neighbours are counted ("3 × 10 reps · 40 kg"). */
  sets: string[];
}

export interface PlannedUnit {
  superset: boolean;
  /** Rounds of a superset whose rounds are all the same, else null. */
  rounds: number | null;
  exercises: PlannedExercise[];
}

function setText(set: RoutineSet, unit: WeightUnit): string {
  const parts: string[] = [];
  const start = set.rep_range?.start ?? null;
  const end = set.rep_range?.end ?? null;
  if (set.reps != null) parts.push(`${set.reps} reps`);
  else if (start != null && end != null && start !== end) parts.push(`${start} to ${end} reps`);
  else if (end != null || start != null) parts.push(`${end ?? start} reps`);
  if (set.duration_seconds != null) parts.push(`${set.duration_seconds} s`);
  if (set.weight_kg != null) {
    const value = Math.round(weightFromKg(set.weight_kg, unit) * 100) / 100;
    parts.push(`${value} ${unit === "lb" ? "lbs" : "kg"}`);
  }
  const warmup = (set.type ?? "").toLowerCase() === "warmup" ? "Warm-up " : "";
  return `${warmup}${parts.join(" · ") || "open set"}`;
}

function counted(texts: string[]): string[] {
  const runs: Array<{ text: string; n: number }> = [];
  for (const text of texts) {
    const last = runs[runs.length - 1];
    if (last && last.text === text) last.n += 1;
    else runs.push({ text, n: 1 });
  }
  return runs.map((r) => (r.n > 1 ? `${r.n} × ${r.text}` : r.text));
}

export function routinePlan(routine: HevyRoutine, unit: WeightUnit = "kg"): PlannedUnit[] {
  return routineUnits(routine.exercises ?? []).map((members) => ({
    superset: members.length >= 2,
    rounds: supersetBlockRounds(members),
    exercises: members.map((m) => ({
      name: m.title || m.name || "Exercise",
      sets: counted((m.sets ?? []).map((s) => setText(s, unit))),
    })),
  }));
}
