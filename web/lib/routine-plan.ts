/**
 * What a Hevy routine plans, for reading on the Routines page. Grouped by the
 * engine's own functions, so a superset shows here exactly as the planned
 * workout on Garmin would hold it (#806), with its rests. Presentation only:
 * nothing is written.
 */
import { HEVY_TO_GARMIN, routineUnits, supersetBlockRounds, type HevyRoutine, type RoutineSet } from "hevy2garmin";
import { weightFromKg, type WeightUnit } from "./weight-units";

export interface PlannedExercise {
  name: string;
  /** The name is Hevy's English one, not the user's words. */
  builtIn?: boolean;
  /** Each set in performed order; identical neighbours are counted ("3 × 10 reps · 40 kg"). */
  sets: string[];
}

export interface PlannedUnit {
  superset: boolean;
  /** Rounds of a superset whose rounds are all the same, else null. */
  rounds: number | null;
  /** A superset whose rounds are not all the same. */
  uneven: boolean;
  /** When the planned workout rests, or null when it does not. */
  rest: string | null;
  exercises: PlannedExercise[];
}

const SET_MARKS: Record<string, string> = { warmup: "Warm-up ", dropset: "Drop set ", failure: "Failure set " };
const positive = (v: number | null | undefined): number | null => (typeof v === "number" && v > 0 ? v : null);

/** What one set asks for, the target read in the engine's order: reps, a rep range, a duration. */
function setText(set: RoutineSet, unit: WeightUnit): string {
  const parts: string[] = [];
  const start = positive(set.rep_range?.start);
  const end = positive(set.rep_range?.end);
  const distance = positive((set as { distance_meters?: number | null }).distance_meters);
  if (set.reps != null) parts.push(`${set.reps} reps`);
  else if (start != null && end != null && start !== end) parts.push(`${start} to ${end} reps`);
  else if (end != null || start != null) parts.push(`${end ?? start} reps`);
  else if (set.duration_seconds != null) parts.push(`${set.duration_seconds} s`);
  if (distance != null) parts.push(`${distance} m`);
  if (set.weight_kg != null) {
    const value = Math.round(weightFromKg(set.weight_kg, unit) * 100) / 100;
    parts.push(`${value} ${unit === "lb" ? "lbs" : "kg"}`);
  }
  return `${SET_MARKS[(set.type ?? "").toLowerCase()] ?? ""}${parts.join("\u00a0· ") || "open set"}`;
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

/** As the engine builds it: a rest after every set or round, none after the workout's last (#730). */
function restText(seconds: number | null | undefined, superset: boolean, sets: number, endsWorkout: boolean): string | null {
  if (!seconds || sets === 0 || (endsWorkout && sets === 1)) return null;
  const what = superset ? "round" : "set";
  if (endsWorkout) return `Rest ${seconds} s between ${what}s`;
  return sets > 1 ? `Rest ${seconds} s after each ${what}` : `Rest ${seconds} s after the ${what}`;
}

export function routinePlan(routine: HevyRoutine, unit: WeightUnit = "kg"): PlannedUnit[] {
  const units = routineUnits(routine.exercises ?? []);
  const last = units.reduce((at, u, i) => (u.some((e) => (e.sets?.length ?? 0) > 0) ? i : at), -1);
  return units.map((members, index) => {
    const superset = members.length >= 2;
    const rounds = supersetBlockRounds(members);
    const most = Math.max(0, ...members.map((m) => m.sets?.length ?? 0));
    return {
      superset,
      rounds,
      uneven: superset && rounds == null && most > 1,
      // A superset rests as its last member says.
      rest: restText(members[members.length - 1].rest_seconds, superset, most, index === last),
      exercises: members.map((m) => {
        const texts = (m.sets ?? []).map((set) => setText(set, unit));
        const name = m.title || m.name || "Exercise";
        return {
          name,
          ...(Object.hasOwn(HEVY_TO_GARMIN, name) ? { builtIn: true } : {}),
          // A round of a uniform superset is one set of each member. Sets the engine
          // treats alike can still read differently (distance, drop, failure): show all.
          sets: rounds != null && texts.every((t) => t === texts[0]) ? texts.slice(0, 1) : counted(texts),
        };
      }),
    };
  });
}
