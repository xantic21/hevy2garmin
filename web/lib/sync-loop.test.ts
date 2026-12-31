import { describe, it, expect } from "vitest";
import {
  initialLoopState,
  stepLoop,
  classifyError,
  loopPercent,
  errorHint,
  errorText,
  type LoopState,
} from "./sync-loop";

function ok(result: Record<string, unknown>) {
  return { httpStatus: 200, result };
}

/** Drive a full sequence of responses through the reducer. */
function drive(seq: Array<{ httpStatus: number; result: Record<string, unknown> }>): LoopState {
  let s = { ...initialLoopState };
  for (const step of seq) {
    const { state, cont } = stepLoop(s, step);
    s = state;
    if (!cont) break;
  }
  return s;
}

describe("classifyError", () => {
  it("maps error strings to branches", () => {
    expect(classifyError("Garmin requires upload consent")).toBe("consent");
    expect(classifyError("Your Hevy API key is invalid")).toBe("hevy_key");
    expect(classifyError("Login failed: bad token")).toBe("garmin_auth");
    expect(classifyError("OAuth expired")).toBe("garmin_auth");
    expect(classifyError("kaboom")).toBe("generic");
  });
});

describe("stepLoop — clean 3-workout run", () => {
  it("counts 3 synced, seeds total, ends caught-up at 100%", () => {
    const final = drive([
      ok({ status: "synced", remaining: 2, workout: { title: "Push A" } }),
      ok({ status: "synced", remaining: 1, workout: { title: "Pull B" } }),
      ok({ status: "synced", remaining: 0, workout: { title: "Legs C" } }),
      ok({ status: "none", remaining: 0, dedupDecision: "no_candidates" }),
    ]);
    expect(final.synced).toBe(3);
    expect(final.total).toBe(3);
    expect(final.remaining).toBe(0);
    expect(final.done).toBe(true);
    expect(final.message).toBe("All caught up.");
    expect(loopPercent(final)).toBe(100);
  });

  it("finishes without a trailing none when remaining hits 0", () => {
    const final = drive([
      ok({ status: "synced", remaining: 1, workout: { title: "A" } }),
      ok({ status: "synced", remaining: 0, workout: { title: "B" } }),
    ]);
    expect(final.synced).toBe(2);
    expect(final.done).toBe(true);
  });
});

describe("stepLoop — termination branches", () => {
  it("busy (claim_lost) stops immediately", () => {
    const { state, cont } = stepLoop(initialLoopState, ok({ status: "deferred", dedupDecision: "claim_lost", remaining: 5 }));
    expect(cont).toBe(false);
    expect(state.message).toMatch(/already running/);
  });

  it("error stops and classifies the branch", () => {
    const { state, cont } = stepLoop(initialLoopState, ok({ status: "error", error: "Garmin requires upload consent" }));
    expect(cont).toBe(false);
    expect(state.errorKind).toBe("consent");
    expect(errorHint(state.errorKind!)).toMatch(/consent/i);
  });

  it("401 stops with an unauthorized prompt before any work", () => {
    const { state, cont } = stepLoop(initialLoopState, { httpStatus: 401, result: {} });
    expect(cont).toBe(false);
    expect(state.errorKind).toBe("unauthorized");
    expect(state.message).toMatch(/Sign in/);
  });

  it("nothing to sync (immediate none) → caught up, 0 synced", () => {
    const { state, cont } = stepLoop(initialLoopState, ok({ status: "none", remaining: 0, dedupDecision: "no_candidates" }));
    expect(cont).toBe(false);
    expect(state.synced).toBe(0);
    expect(state.message).toBe("All caught up.");
  });

  it("a mid-run error after one synced keeps the synced count", () => {
    const final = drive([
      ok({ status: "synced", remaining: 2, workout: { title: "A" } }),
      ok({ status: "error", error: "Login failed" }),
      ok({ status: "synced", remaining: 0 }), // never reached
    ]);
    expect(final.synced).toBe(1);
    expect(final.errorKind).toBe("garmin_auth");
  });
});

describe("loopPercent", () => {
  it("is 0 before the total is known", () => {
    expect(loopPercent(initialLoopState)).toBe(0);
  });
});

describe("errorText", () => {
  // #715: the generic hint used to replace the server message, so a failed
  // run said only "Something went wrong" and nobody could tell what failed.
  it("keeps the server message for a generic error", () => {
    const { state } = stepLoop(initialLoopState, { httpStatus: 504, result: {} });
    expect(errorText(state.errorKind!, state.message)).toBe(
      "Something went wrong during the sync. Sync failed (504).",
    );
  });

  it("keeps the engine's error text for a generic error", () => {
    const { state } = stepLoop(initialLoopState, ok({ status: "error", error: "Hevy API returned 429" }));
    expect(errorText(state.errorKind!, state.message)).toBe(
      "Something went wrong during the sync. Hevy API returned 429",
    );
  });

  it("shows only the actionable hint for the known kinds", () => {
    const { state } = stepLoop(initialLoopState, ok({ status: "error", error: "Garmin requires upload consent" }));
    expect(errorText(state.errorKind!, state.message)).toBe(errorHint("consent"));
  });

  it("falls back to the hint when there is no message", () => {
    expect(errorText("generic", null)).toBe(errorHint("generic"));
  });
});

// The strict routes answer with a `strict` result attached and no count of what
// is left (audit H-01): "all caught up" only when the engine found nothing and
// passed nothing over.
describe("stepLoop: strict answers", () => {
  const strict = (status: string, engine: string, over: Record<string, unknown> = {}) =>
    ok({
      status,
      remaining: 0,
      passedOver: [],
      workout: { title: "Push" },
      error: null,
      strict: { status: engine, reason: null, writes: 0 },
      ...over,
    });

  it("goes on after a merge and ends caught up only when nothing is left", () => {
    const s = drive([strict("synced", "synced"), strict("synced", "synced"), strict("none", "none", { workout: null })]);
    expect([s.synced, s.done, s.message, s.errorKind, s.stop]).toEqual([2, true, "All caught up.", null, null]);
  });

  it.each([
    ["failed", "failed", "failed"],
    ["processing", "uncertain", "uncertain"],
    ["needs_review", "needs_review", "needs_review"],
    ["deferred", "blocked", "blocked"],
    ["merge_pending", "pending", "pending"],
  ])("stops on %s and never says caught up", (status, engine, kind) => {
    const s = drive([strict(status, engine, { strict: { status: engine, reason: "synthetic reason", writes: 0 } })]);
    expect(s.done).toBe(true);
    expect(s.message).not.toBe("All caught up.");
    expect(s.stop).toEqual({ kind, reason: "synthetic reason", passed: 0 });
    expect(s.skipped).toBe(0);
    expect(Boolean(s.errorKind)).toBe(kind !== "pending");
  });

  it("a workout left out for a person is named, not passed off as caught up", () => {
    const s = drive([strict("none", "none", { strict: { status: "none", reason: "no unsynced finished workout", writes: 0, needPerson: 2 } })]);
    expect([s.stop, s.errorKind, s.message]).toEqual([{ kind: "passed_over", reason: null, passed: 0, needPerson: 2 }, null, null]);
  });

  it("an incomplete pass (time budget, candidate limit) is not caught up", () => {
    const s = drive([strict("none", "none", { strict: { status: "none", reason: "no actionable workout among the next 10", writes: 0, incomplete: true } })]);
    expect(s.stop?.kind).toBe("incomplete");
    expect(s.message).not.toBe("All caught up.");
  });

  it("is caught up after the engine's clean end, which names a reason too", () => {
    const s = drive([strict("none", "none", { strict: { status: "none", reason: "no unsynced finished workout", writes: 0 } })]);
    expect([s.stop, s.message]).toEqual([null, "All caught up."]);
  });

  it("names the workouts it passed over", () => {
    const s = drive([strict("none", "none", { passedOver: [{ strict: { status: "pending", writes: 0 } }, { strict: { status: "pending", writes: 0 } }] })]);
    expect(s.stop).toEqual({ kind: "passed_over", reason: null, passed: 2 });
  });

  // Audit N37: one count must not hide the other.
  it("keeps the workouts that need a person when others were passed over", () => {
    const s = drive([strict("none", "none", { strict: { status: "none", reason: "no unsynced finished workout", writes: 0, needPerson: 2 }, passedOver: [{ strict: { status: "pending", writes: 0 } }] })]);
    expect(s.stop).toEqual({ kind: "passed_over", reason: null, passed: 1, needPerson: 2 });
  });

  it("keeps the engine's code of a refusal, a wait or a half-finished merge (audits N33, N39)", () => {
    for (const [engine, code] of [["blocked", "busy"], ["pending", "no_activity"], ["failed", "partly_written"]] as const) {
      expect(drive([strict("deferred", engine, { strict: { status: engine, code, reason: "x", writes: 0 } })]).stop).toEqual({ kind: engine, reason: "x", passed: 0, code });
    }
    expect(drive([strict("error", "failed", { strict: { status: "failed", reason: "x", writes: 0 } })]).stop).toEqual({ kind: "failed", reason: "x", passed: 0 });
    // Not that of a later workout, when an earlier one is the cause of the stop.
    const written = { strict: { status: "needs_review", reason: "read-back differs", writes: 1 } };
    expect(drive([strict("deferred", "pending", { strict: { status: "pending", code: "no_activity", reason: "x", writes: 0 }, passedOver: [written] })]).stop).toEqual({ kind: "needs_review", reason: "read-back differs", passed: 0 });
  });

  it("stops when a passed-over workout was written and needs review", () => {
    const s = drive([strict("synced", "synced", { passedOver: [{ strict: { status: "needs_review", reason: "read-back differs", writes: 1 } }] })]);
    expect([s.synced, s.done, s.stop?.kind, s.errorKind]).toEqual([1, true, "needs_review", "generic"]);
    // The workout that caused the stop was not passed over.
    expect(s.stop?.passed).toBe(0);
  });
});
