/**
 * Encode a validated StrictIntent as the ONE exerciseSets payload a strict
 * merge writes. Deterministic: the same intent, activity and original sets
 * always give byte-identical JSON, which is what the journal hashes.
 *
 * Differences from the upstream builder, each deliberate:
 *  - A missing weight or rep count is sent as null, never as 0 (zero/missing).
 *  - No UNKNOWN → TOTAL_BODY fallback: the intent has already refused it.
 *  - No name-stripping retries: one payload, one PUT. A rejected exercise name
 *    is a mapping error for a person to fix, not a reason to write a degraded
 *    copy over the user's activity.
 *  - Sets are matched in performed order: a superset is interleaved round by
 *    round (A1, B1, A2, …), as the watch records it.
 *  - The watch's own per-set timing is kept whenever its ACTIVE set count
 *    equals Hevy's (contract: "preserve native timing"). Otherwise the sets
 *    are laid out over the activity's own duration, as upstream does; the
 *    watch's original segmentation stays in the immutable backup.
 */
import { DEFAULT_SET_TIMING, type ExercisePayloadEntry, type SetTiming } from "../exercise-sets";
import { toUtcDate } from "../match";
import type { StrictIntent } from "./intent";

export interface StrictExerciseSet {
  exercises: ExercisePayloadEntry[];
  duration: number;
  setType: "ACTIVE" | "REST";
  startTime: string;
  wktStepIndex: number;
  messageIndex: number;
  repetitionCount?: number | null;
  weight?: number | null;
}

export interface StrictSetsPayload {
  activityId: number;
  exerciseSets: StrictExerciseSet[];
}

export interface StrictPayloadResult {
  payload: StrictSetsPayload;
  timingSource: "native" | "synthesized";
}

export interface StrictActivityFrame {
  activityId: number;
  startTimeGMT: string;
  durationS: number;
}

const kgToGrams = (kg: number | null): number | null => (kg == null ? null : Math.round(kg * 1000));

export interface PerformedSet {
  exIdx: number;
  setIdx: number;
}

/**
 * The sets in the order they were performed. Hevy stores sets per exercise,
 * but exercises sharing a superset id are performed round by round
 * (A1, B1, A2, B2, …), which is also the order the watch records them in.
 * A superset starts where its first exercise stands in the workout; an
 * exercise outside a superset is performed whole. Without this, a superset's
 * Hevy sets were laid onto the watch's alternating sets exercise by exercise,
 * and half of them carried the partner exercise's name, reps and weight.
 */
export function performedOrder(intent: StrictIntent): PerformedSet[] {
  const out: PerformedSet[] = [];
  const placed = new Set<number>();
  intent.exercises.forEach((ex, exIdx) => {
    if (placed.has(exIdx)) return;
    const group =
      ex.supersetId == null
        ? [exIdx]
        : intent.exercises.flatMap((other, i) => (other.supersetId === ex.supersetId ? [i] : []));
    for (const i of group) placed.add(i);
    const rounds = Math.max(0, ...group.map((i) => intent.exercises[i].sets.length));
    for (let r = 0; r < rounds; r++) {
      for (const i of group) if (r < intent.exercises[i].sets.length) out.push({ exIdx: i, setIdx: r });
    }
  });
  return out;
}

function synthesize(intent: StrictIntent, frame: StrictActivityFrame, timing: SetTiming): StrictExerciseSet[] {
  const start = toUtcDate(frame.startTimeGMT);
  if (!start) throw new Error("activity start is not a parseable instant");
  interface Planned { exIdx: number; setIdx: number; setDur: number; recorded: boolean; restDur: number }
  const order = performedOrder(intent);
  const planned: Planned[] = order.map((p, k) => {
    const ex = intent.exercises[p.exIdx];
    const s = ex.sets[p.setIdx];
    const recorded = s.durationS != null && s.durationS > 0;
    const setDur = recorded ? s.durationS! : s.type === "warmup" ? timing.warmupSetS : timing.workingSetS;
    const next = order[k + 1];
    const sameGroup = next !== undefined && ex.supersetId != null && intent.exercises[next.exIdx].supersetId === ex.supersetId;
    // Within a superset round the partner follows without a rest; a round ends
    // with a set rest; leaving an exercise (or a superset) takes the exercise rest.
    const restDur = !next
      ? 0
      : sameGroup
        ? next.setIdx === p.setIdx
          ? 0
          : timing.restSetsS
        : next.exIdx === p.exIdx
          ? timing.restSetsS
          : timing.restExercisesS;
    return { exIdx: p.exIdx, setIdx: p.setIdx, setDur, recorded, restDur };
  });
  // A duration Hevy recorded (a plank, a carry) is kept exactly; only the
  // estimated set lengths and the rests are stretched or squeezed to fill the
  // activity. Scaling everything turned a recorded 60 s plank into 120 s or 18 s.
  const fixed = planned.reduce((t, p) => t + (p.recorded ? p.setDur : 0), 0);
  const flexible = planned.reduce((t, p) => t + (p.recorded ? 0 : p.setDur) + p.restDur, 0);
  const scale = flexible > 0 ? Math.max(0.3, Math.min(2.0, (frame.durationS - fixed) / flexible)) : 1;
  const at = (offsetS: number) => new Date(start.getTime() + Math.round(offsetS * 1000)).toISOString().replace(/\.\d+Z$/, ".0");

  const out: StrictExerciseSet[] = [];
  let cursor = 0;
  let msg = 0;
  for (const p of planned) {
    const ex = intent.exercises[p.exIdx];
    const s = ex.sets[p.setIdx];
    const dur = p.recorded ? p.setDur : Math.round(p.setDur * scale * 1000) / 1000;
    out.push({
      exercises: [{ category: ex.categoryName, name: ex.subName, probability: 100 }],
      duration: dur,
      repetitionCount: s.reps,
      weight: kgToGrams(s.weightKg),
      setType: "ACTIVE",
      startTime: at(cursor),
      wktStepIndex: p.exIdx,
      messageIndex: msg++,
    });
    cursor += dur;
    if (p.restDur > 0) {
      const rest = Math.round(p.restDur * scale * 1000) / 1000;
      out.push({ exercises: [], duration: rest, setType: "REST", startTime: at(cursor), wktStepIndex: p.exIdx, messageIndex: msg++ });
      cursor += rest;
    }
  }
  return out;
}

/** Hevy's identity, reps and weight onto the watch's own set list, by ACTIVE position in performed order. */
function overlayNative(intent: StrictIntent, original: Array<Record<string, unknown>>): StrictExerciseSet[] | null {
  const flat = performedOrder(intent).map(({ exIdx, setIdx }) => ({ exIdx, set: intent.exercises[exIdx].sets[setIdx] }));
  const watchActive = original.filter((s) => s?.setType === "ACTIVE");
  if (!watchActive.length || watchActive.length !== flat.length) return null;
  for (const s of original) {
    if (!Number.isFinite(Number(s?.duration)) || typeof s?.startTime !== "string" || !Number.isFinite(Number(s?.messageIndex))) {
      return null; // the watch's own timing is unreadable, so it cannot be preserved faithfully
    }
  }
  const out: StrictExerciseSet[] = [];
  let ai = 0;
  for (const s of original) {
    if (s.setType === "ACTIVE") {
      const { exIdx, set } = flat[ai++];
      const ex = intent.exercises[exIdx];
      out.push({
        exercises: [{ category: ex.categoryName, name: ex.subName, probability: 100 }],
        duration: Number(s.duration),
        repetitionCount: set.reps,
        weight: kgToGrams(set.weightKg),
        setType: "ACTIVE",
        startTime: String(s.startTime),
        wktStepIndex: exIdx,
        messageIndex: Number(s.messageIndex),
      });
    } else {
      out.push({
        exercises: Array.isArray(s.exercises) ? (s.exercises as ExercisePayloadEntry[]) : [],
        duration: Number(s.duration),
        setType: "REST",
        startTime: String(s.startTime),
        wktStepIndex: Number(s.wktStepIndex ?? 0),
        messageIndex: Number(s.messageIndex),
      });
    }
  }
  return out;
}

export function encodeStrictPayload(
  intent: StrictIntent,
  frame: StrictActivityFrame,
  original: Record<string, unknown> | null,
  timing: Partial<SetTiming> = {},
): StrictPayloadResult {
  if (!Number.isSafeInteger(frame.activityId) || frame.activityId <= 0) throw new Error("invalid activity id");
  if (!(frame.durationS > 0)) throw new Error("activity has no duration");
  const t: SetTiming = { ...DEFAULT_SET_TIMING };
  for (const [k, v] of Object.entries(timing)) {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) t[k as keyof SetTiming] = v;
  }
  const originalSets = Array.isArray(original?.exerciseSets) ? (original!.exerciseSets as Array<Record<string, unknown>>) : [];
  const native = overlayNative(intent, originalSets);
  return {
    payload: { activityId: frame.activityId, exerciseSets: native ?? synthesize(intent, frame, t) },
    timingSource: native ? "native" : "synthesized",
  };
}
