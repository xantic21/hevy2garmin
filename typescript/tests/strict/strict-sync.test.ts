/**
 * Contract item 8, end to end against a stateful fake Garmin: repeated,
 * out-of-order and concurrent calls, no watch activity, unknown provenance,
 * duplicate timestamps, same-day workouts, UTC/DST, API errors, lost
 * responses, failed backups, partial read-backs, crash/restart, legacy
 * pending rows. Every test asserts how many Garmin writes happened, and the
 * fake has no upload or delete to call at all.
 */
import { describe, expect, it } from "vitest";
import {
  memoryStrictLedger,
  reconcileStrictJournal,
  resolveStrictJournal,
  restoreStrictBackup,
  strictFirstSyncVerified,
  strictInPlaceSync,
  strictWriteBlock,
  STRICT_FIRST_SYNC_REQUIRED,
  type StrictLedger,
  type StrictSyncOptions,
  StrictModeViolation,
} from "../../src/strict";
import { createFakeGarmin, fakeLegacy, hevyWorkout, nativeActivity, NOW, type FakeActivity } from "./fake-garmin";

function setup(opts: { activities?: FakeActivity[]; workouts?: Array<Record<string, unknown>>; synced?: string[]; pending?: string[]; ledger?: StrictLedger } = {}) {
  const garmin = createFakeGarmin(opts.activities ?? [nativeActivity()]);
  const legacy = fakeLegacy(opts.synced, opts.pending);
  const ledger = opts.ledger ?? memoryStrictLedger(() => NOW);
  let garminBuilt = 0;
  const deps = {
    ledger,
    legacy: legacy.store,
    garmin: async () => {
      garminBuilt += 1;
      return garmin.port;
    },
    fetchWorkouts: async () => (opts.workouts ?? [hevyWorkout()]) as never,
    now: () => NOW,
    sleep: async () => {},
    owner: "test-owner",
  };
  const run = (o: StrictSyncOptions = {}) => strictInPlaceSync(deps, { verifyDelayMs: 0, ...o });
  return { garmin, legacy, ledger, deps, run, garminBuilt: () => garminBuilt };
}

describe("dry run", () => {
  it("is the default and writes nothing to Garmin or the database", async () => {
    const t = setup();
    const before = JSON.stringify((t.ledger as unknown as { dump(): unknown }).dump());
    const r = await t.run();
    expect(r.status).toBe("dry_run");
    expect(r.plan).toMatchObject({ activityId: 9001, activeSets: 5, setsAlreadyApplied: false, rename: "Push Day", descriptionChange: true });
    expect(t.garmin.writes()).toBe(0);
    expect(r.writes).toBe(0);
    expect(JSON.stringify((t.ledger as unknown as { dump(): unknown }).dump())).toBe(before);
    expect(t.legacy.marked).toEqual([]);
  });
});

describe("the happy path", () => {
  it("writes sets then name/description into the original activity, verified, and records native metrics", async () => {
    const t = setup();
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("synced");
    expect(t.garmin.calls.putSets).toBe(1);
    expect(t.garmin.calls.putMeta).toBe(1);
    expect(r.writes).toBe(2);
    const a = t.garmin.state.get(9001)!;
    expect(a.activityId).toBe(9001);
    expect(a.activityName).toBe("Push Day");
    expect(a.description).toContain("[hevy2garmin]");
    expect(a.calories).toBe(412);
    const binding = await t.ledger.getBindingByHevy("hevy-1");
    expect(binding).toMatchObject({ garminActivityId: 9001, state: "verified", leaseOwner: null });
    expect((await t.ledger.getOriginalBackup(9001))?.payload).toMatchObject({ activityName: "Strength", exerciseSets: [] });
    expect(t.legacy.marked).toEqual([
      { hevyId: "hevy-1", opts: expect.objectContaining({ garminActivityId: "9001", calories: 412, avgHr: 118, syncMethod: "strict_inplace" }) },
    ]);
    for (const id of r.journalIds) expect((await t.ledger.getJournal(id))?.phase).toBe("verified");
  });

  it("is idempotent: a repeated call writes nothing", async () => {
    const t = setup();
    await t.run({ dryRun: false });
    const again = await t.run({ dryRun: false, targetHevyId: "hevy-1" });
    expect(again.status).toBe("already_synced");
    const next = await t.run({ dryRun: false });
    expect(next.status).toBe("none");
    expect(t.garmin.writes()).toBe(2);
  });

  it("an explicit resync of identical data sends nothing", async () => {
    const t = setup();
    await t.run({ dryRun: false });
    const r = await t.run({ dryRun: false, targetHevyId: "hevy-1", resync: true });
    expect(r.status).toBe("synced");
    expect(r.writes).toBe(0);
  });
});

describe("gates that stop before any Garmin IO", () => {
  it("automatic triggers do nothing until the owner activates them", async () => {
    const t = setup();
    for (const trigger of ["cron", "webhook"] as const) {
      const r = await t.run({ dryRun: false, trigger });
      expect(r.status).toBe("blocked");
      expect(r.reason).toMatch(/owner activates/);
    }
    expect(t.garminBuilt()).toBe(0);
    // Activated, but still no verified manual sync: the go-live order holds it back.
    expect((await t.run({ dryRun: false, trigger: "cron", automaticEnabled: true })).reason).toBe(STRICT_FIRST_SYNC_REQUIRED);
    expect(t.garminBuilt()).toBe(0);
  });

  it("an unmapped exercise needs review and Garmin is never contacted", async () => {
    const t = setup({ workouts: [hevyWorkout({ exercises: [{ title: "Totally Made Up Exercise", sets: [{ type: "normal", reps: 3 }] }] })] });
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("needs_review");
    expect(t.garminBuilt()).toBe(0);
  });

  it("a legacy pending upload is quarantined, never replayed", async () => {
    const t = setup({ pending: ["hevy-1"] });
    expect((await t.run({ dryRun: false })).status).toBe("none");
    expect((await t.run({ dryRun: false, targetHevyId: "hevy-1" })).status).toBe("blocked");
    expect(t.garmin.writes()).toBe(0);
  });

  it("a workout already in the legacy ledger is not rewritten automatically", async () => {
    const t = setup({ synced: ["hevy-1"] });
    expect((await t.run({ dryRun: false })).status).toBe("none");
    expect((await t.run({ dryRun: false, targetHevyId: "hevy-1" })).status).toBe("needs_review");
    expect(t.garmin.writes()).toBe(0);
  });

  it("an unfinished workout waits", async () => {
    const t = setup({ workouts: [hevyWorkout({ end_time: "2026-03-10T21:00:00Z" })] });
    expect((await t.run({ dryRun: false, targetHevyId: "hevy-1" })).status).toBe("pending");
    expect((await t.run({ dryRun: false })).status).toBe("none");
    expect(t.garmin.writes()).toBe(0);
  });

  it("a resync without a workout id is refused", async () => {
    expect((await setup().run({ dryRun: false, resync: true })).status).toBe("blocked");
  });
});

describe("matching: one unambiguous native original or nothing", () => {
  it.each([
    ["no watch activity yet", [] as FakeActivity[], "pending"],
    ["only our own earlier upload", [nativeActivity({ manufacturer: "DEVELOPMENT" })], "pending"],
    ["unknown provenance", [nativeActivity({ manufacturer: "WAHOO" })], "needs_review"],
    ["missing provenance", [nativeActivity({ manufacturer: "" })], "needs_review"],
    ["a different sport", [nativeActivity({ typeKey: "running" })], "pending"],
    ["two native candidates (duplicate timestamps)", [nativeActivity(), nativeActivity({ activityId: 9002 })], "needs_review"],
    ["an unsaved activity", [nativeActivity({ duration: 0 })], "needs_review"],
  ])("%s → %s, no writes", async (_n, activities, status) => {
    const t = setup({ activities });
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe(status);
    expect(t.garmin.writes()).toBe(0);
  });

  it("two Hevy workouts matching one activity on the same day need review", async () => {
    const t = setup({
      workouts: [
        hevyWorkout(),
        hevyWorkout({ id: "hevy-2", start_time: "2026-03-10T17:05:00Z", end_time: "2026-03-10T17:55:00Z" }),
      ],
    });
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("needs_review");
    expect(r.reason).toMatch(/hevy-2/);
    expect(t.garmin.writes()).toBe(0);
  });

  it("same-day workouts that each have their own activity both merge", async () => {
    const t = setup({
      activities: [nativeActivity(), nativeActivity({ activityId: 9100, startTimeGMT: "2026-03-10 07:00:00", duration: 2400 })],
      workouts: [hevyWorkout(), hevyWorkout({ id: "hevy-am", start_time: "2026-03-10T07:01:00Z", end_time: "2026-03-10T07:39:00Z" })],
    });
    expect((await t.run({ dryRun: false })).activityId).toBe(9001);
    expect((await t.run({ dryRun: false })).activityId).toBe(9100);
    expect(await t.ledger.getBindingByActivity(9100)).toMatchObject({ hevyId: "hevy-am" });
  });

  it("an activity bound to another workout is never written again", async () => {
    const ledger = memoryStrictLedger(() => NOW);
    await ledger.claimBinding({ hevyId: "someone-else", activityId: 9001, owner: "x", now: NOW, leaseMs: 1 });
    const t = setup({ ledger });
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("needs_review");
    expect(t.garmin.writes()).toBe(0);
  });

  it("matches correctly across the DST change with explicit offsets", async () => {
    // Europe/Berlin switches on 2026-03-29; Hevy reports +02:00 local time.
    const t = setup({
      activities: [nativeActivity({ startTimeGMT: "2026-03-29 08:00:00" })],
      workouts: [hevyWorkout({ start_time: "2026-03-29T10:01:00+02:00", end_time: "2026-03-29T10:55:00+02:00" })],
    });
    const r = await strictInPlaceSync({ ...t.deps, now: () => new Date("2026-03-29T12:00:00Z") }, { dryRun: false, verifyDelayMs: 0 });
    expect(r.status).toBe("synced");
  });

  it("a possibly truncated listing is not decided on", async () => {
    const t = setup();
    t.garmin.behaviour.list = "truncated";
    expect((await t.run({ dryRun: false })).status).toBe("needs_review");
    expect(t.garmin.writes()).toBe(0);
  });

  it("API errors (401/429/5xx/timeouts) on reads defer and never write", async () => {
    const t = setup();
    t.garmin.behaviour.list = "throw";
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("pending");
    expect(r.reason).toMatch(/429/);
    expect(t.garmin.writes()).toBe(0);
  });
});

describe("uncertain outcomes are resolved by read-back, never by retrying", () => {
  it("a lost response after a PUT that landed is verified, not resent", async () => {
    const t = setup();
    t.garmin.behaviour.put = "timeout_applied";
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("synced");
    expect(t.garmin.calls.putSets).toBe(1);
  });

  it("a timeout that did not land is reported unchanged, without freezing", async () => {
    const t = setup();
    t.garmin.behaviour.put = "timeout_not_applied";
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("failed");
    expect(r.reason).toMatch(/did not apply/);
    expect(t.garmin.calls.putSets).toBe(1);
    expect((await strictWriteBlock(t.ledger)).blocked).toBe(false);
    expect((await t.ledger.getJournal(r.journalIds[0]))?.phase).toBe("not_applied");
  });

  it("a rejected PUT leaves the activity unchanged and the original intact", async () => {
    const t = setup({ activities: [nativeActivity({ sets: [{ setType: "ACTIVE", repetitionCount: 3, weight: 1000, exercises: [{ category: "CURL", name: null }] }] })] });
    t.garmin.behaviour.put = "reject";
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("failed");
    expect(t.garmin.state.get(9001)!.sets).toHaveLength(1);
    expect(t.garmin.calls.putMeta).toBe(0);
  });

  it("dropped exercise names freeze all strict writes for review, with a restorable backup", async () => {
    const t = setup({
      activities: [nativeActivity()],
      workouts: [hevyWorkout(), hevyWorkout({ id: "hevy-2", start_time: "2026-03-09T17:02:00Z", end_time: "2026-03-09T17:58:00Z" })],
    });
    t.garmin.behaviour.put = "apply_dropping_names";
    const r = await t.run({ dryRun: false, targetHevyId: "hevy-1" });
    expect(r.status).toBe("needs_review");
    expect(r.mismatches?.sets.some((m) => m.field === "name")).toBe(true);
    expect(t.garmin.calls.putMeta).toBe(0); // the name is never changed over wrong sets
    expect((await t.ledger.getControl()).frozen).toBe(true);
    const blocked = await t.run({ dryRun: false, targetHevyId: "hevy-2" });
    expect(blocked.status).toBe("blocked");
    expect(t.garmin.calls.putSets).toBe(1);

    // Controlled recovery: an explicit, confirmed restore of the verified backup.
    expect((await restoreStrictBackup(t.deps, { journalId: r.journalIds[0], source: "original", confirm: false })).status).toBe("refused");
    t.garmin.behaviour.put = "apply";
    const restored = await restoreStrictBackup(t.deps, { journalId: r.journalIds[0], source: "original", confirm: true });
    expect(restored.status).toBe("restored");
    expect(t.garmin.state.get(9001)!.sets).toEqual([]);
    expect((await t.ledger.getBindingByHevy("hevy-1"))?.state).toBe("needs_review");
    // The stop switch stays on until a person lifts it.
    expect((await t.ledger.getControl()).frozen).toBe(true);
  });

  it("a workout left out because its write needs a person is counted, not passed off as done", async () => {
    const t = setup();
    expect(await t.run({ dryRun: true, excludeHevyIds: ["hevy-1"] })).not.toHaveProperty("needPerson");
    t.garmin.behaviour.put = "apply_changing_calories";
    expect((await t.run({ dryRun: false })).status).toBe("needs_review");
    for (const dryRun of [true, false]) {
      const next = await t.run({ dryRun });
      if (next.status === "none") expect(next).toMatchObject({ reason: "no unsynced finished workout", needPerson: 1 });
      else expect(next.status).toBe("blocked"); // live: the open write stops everything first
    }
    // One the caller has already tried and listed is not counted a second time.
    expect(await t.run({ dryRun: true, excludeHevyIds: ["hevy-1"] })).not.toHaveProperty("needPerson");
  });

  it("a recomputed native metric is a mismatch, not a success", async () => {
    const t = setup();
    t.garmin.behaviour.put = "apply_changing_calories";
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("needs_review");
    expect(r.mismatches?.metrics[0]).toMatchObject({ path: "summaryDTO.calories", before: 412, after: 449 });
  });

  it("a failed read-back leaves the write uncertain and blocking until reconciled", async () => {
    const t = setup();
    t.garmin.behaviour.readback = "throw_after_put";
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("uncertain");
    expect((await strictWriteBlock(t.ledger)).blocked).toBe(true);
    expect((await t.run({ dryRun: false })).status).toBe("blocked");
    t.garmin.behaviour.readback = "ok";
    // A dry run still plans, and says why live writes are blocked.
    const preview = await t.run({ targetHevyId: "hevy-1" });
    expect(preview.status).toBe("dry_run");
    expect(preview.reason).toMatch(/reconciled/);
    expect(preview.plan?.setsAlreadyApplied).toBe(true);

    const rec = await reconcileStrictJournal(t.deps, r.journalIds[0]);
    expect(rec).toMatchObject({ status: "verified", writes: 0 });
    expect((await strictWriteBlock(t.ledger)).blocked).toBe(false);
    // The next manual sync finds the sets applied and finishes without resending them.
    const resume = await t.run({ dryRun: false, targetHevyId: "hevy-1" });
    expect(resume.status).toBe("synced");
    expect(t.garmin.calls.putSets).toBe(1);
    expect(t.garmin.calls.putMeta).toBe(1);
  });

  it("a crash after put_sent is recovered by read-back after restart", async () => {
    const t = setup();
    // Simulate the process dying mid-request: the PUT lands, the process never returns.
    const crashing = { ...t.garmin.port, putExerciseSets: async (id: number, p: never) => {
      await t.garmin.port.putExerciseSets(id, p);
      throw new Error("process killed");
    } };
    const journalBefore = await t.ledger.listOpenJournal();
    expect(journalBefore).toEqual([]);
    const first = await strictInPlaceSync({ ...t.deps, garmin: async () => crashing }, { dryRun: false, verifyDelayMs: 0 });
    // From the ledger's point of view the request was sent and its fate is unknown
    // until read back; here read-back succeeded, so it is verified despite the error.
    expect(first.status).toBe("synced");

    // Now a real crash: journal left in put_sent, lease held by a dead owner.
    const t2 = setup();
    // The dead writer claimed an hour ago; its lease has expired.
    await t2.ledger.claimBinding({ hevyId: "hevy-1", activityId: 9001, owner: "dead", now: new Date(NOW.getTime() - 3_600_000), leaseMs: 1000 });
    const pre = await t2.ledger.saveBackup({ garminActivityId: 9001, hevyId: "hevy-1", kind: "pre_write", payload: { activityId: 9001, exerciseSets: [], activityName: "Strength", description: null, preservedMetrics: {} }, sha256: "" });
    const { sha256Canonical } = await import("../../src/strict");
    const fixed = await t2.ledger.saveBackup({ ...pre, kind: "pre_write", sha256: sha256Canonical(pre.payload) });
    const entry = await t2.ledger.openJournal({ hevyId: "hevy-1", garminActivityId: 9001, step: "exercise_sets", owner: "dead", intendedSha256: "x", intended: { activityId: 9001, exerciseSets: [] }, backupId: fixed.id });
    await t2.ledger.advanceJournal(entry.id, ["intent"], "put_sent");
    expect((await t2.run({ dryRun: false })).status).toBe("blocked");
    const rec = await reconcileStrictJournal(t2.deps, entry.id);
    expect(rec.status).toBe("verified");
    expect(t2.garmin.writes()).toBe(0);
  });
});

describe("backups", () => {
  it("a backup that cannot be saved means nothing is written", async () => {
    const ledger = memoryStrictLedger(() => NOW);
    const broken: StrictLedger = { ...ledger, saveBackup: async () => { throw new Error("disk full"); } };
    const t = setup({ ledger: broken });
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("failed");
    expect(t.garmin.writes()).toBe(0);
    expect((await ledger.getBindingByHevy("hevy-1"))?.leaseOwner).toBeNull();
  });

  it("a backup that reads back differently means nothing is written", async () => {
    const ledger = memoryStrictLedger(() => NOW);
    const corrupt: StrictLedger = {
      ...ledger,
      getBackup: async (id) => {
        const b = await ledger.getBackup(id);
        return b ? { ...b, payload: { tampered: true } } : null;
      },
    };
    const t = setup({ ledger: corrupt });
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("failed");
    expect(r.reason).toMatch(/backup could not be verified/);
    expect(t.garmin.writes()).toBe(0);
  });
});

describe("concurrency and ordering", () => {
  it("concurrent runs for the same workout write exactly once", async () => {
    const t = setup();
    const runs = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        strictInPlaceSync({ ...t.deps, owner: `w${i}` }, { dryRun: false, verifyDelayMs: 0, targetHevyId: "hevy-1" }),
      ),
    );
    expect(runs.filter((r) => r.status === "synced")).toHaveLength(1);
    expect(t.garmin.calls.putSets).toBe(1);
    expect(t.garmin.calls.putMeta).toBe(1);
  });

  it("a needs_review entry stays until an operator resolves it, then writes may resume", async () => {
    const t = setup();
    t.garmin.behaviour.put = "apply_dropping_names";
    const r = await t.run({ dryRun: false });
    expect(await resolveStrictJournal(t.ledger, r.journalIds[0], "checked on Garmin Connect")).toBe(true);
    expect((await strictWriteBlock(t.ledger)).blocked).toBe(true); // still frozen
    await t.ledger.setFrozen(false, null);
    expect((await strictWriteBlock(t.ledger)).blocked).toBe(false);
  });
});

describe("closed re-audit findings", () => {
  it("#3 reconcile refuses while the writer still holds its lease, so it cannot close an in-flight write", async () => {
    const t = setup();
    await t.ledger.claimBinding({ hevyId: "hevy-1", activityId: 9001, owner: "live-writer", now: NOW, leaseMs: 600_000 });
    const pre = await t.ledger.saveBackup({ garminActivityId: 9001, hevyId: "hevy-1", kind: "pre_write", payload: { activityId: 9001, exerciseSets: [], activityName: "Strength", description: null, preservedMetrics: {} }, sha256: "" });
    const { sha256Canonical } = await import("../../src/strict");
    const b = await t.ledger.saveBackup({ ...pre, sha256: sha256Canonical(pre.payload) });
    const e = await t.ledger.openJournal({ hevyId: "hevy-1", garminActivityId: 9001, step: "exercise_sets", owner: "live-writer", intendedSha256: "x", intended: { activityId: 9001, exerciseSets: [] }, backupId: b.id });
    await t.ledger.advanceJournal(e.id, ["intent"], "put_sent");
    const r = await reconcileStrictJournal(t.deps, e.id);
    expect(r.status).toBe("refused");
    expect((await t.ledger.getJournal(e.id))?.phase).toBe("put_sent");
  });

  it("#3 a writer whose journal entry was moved underneath it freezes instead of trusting its verdict", async () => {
    const t = setup();
    const ledger = t.ledger;
    let raced = false;
    const racing: StrictLedger = {
      ...ledger,
      advanceJournal: async (id, from, to, detail) => {
        if (!raced && to === "verified") {
          raced = true;
          await ledger.advanceJournal(id, from, "not_applied", { by: "someone else" });
        }
        return ledger.advanceJournal(id, from, to, detail);
      },
    };
    const r = await strictInPlaceSync({ ...t.deps, ledger: racing }, { dryRun: false, verifyDelayMs: 0 });
    expect(r.status).toBe("needs_review");
    expect((await ledger.getControl()).frozen).toBe(true);
  });

  it("#4 a mismatch found by reconcile protects the workout like a live mismatch", async () => {
    const t = setup();
    t.garmin.behaviour.readback = "throw_after_put";
    t.garmin.behaviour.put = "apply_dropping_names";
    const first = await t.run({ dryRun: false });
    expect(first.status).toBe("uncertain");
    await t.ledger.releaseBinding("hevy-1", "test-owner").catch(() => false);
    t.garmin.behaviour.readback = "ok";
    const rec = await reconcileStrictJournal(t.deps, first.journalIds[0]);
    expect(rec.status).toBe("needs_review");
    expect((await t.ledger.getBindingByHevy("hevy-1"))?.state).toBe("needs_review");
    await resolveStrictJournal(t.ledger, first.journalIds[0], "checked");
    await t.ledger.setFrozen(false, null);
    const again = await t.run({ dryRun: false, targetHevyId: "hevy-1" });
    expect(again.status).toBe("needs_review");
    expect(t.garmin.calls.putSets).toBe(1);
  });

  it("#5 an evening workout west of UTC is found although Garmin lists by local date", async () => {
    const { strictSearchRange } = await import("../../src/strict");
    // 18:00-19:00 in Los Angeles on 26 Nov = 02:00-03:00 UTC on 27 Nov.
    const range = strictSearchRange({ start_time: "2026-11-26T18:00:00-08:00", end_time: "2026-11-26T19:00:00-08:00" });
    expect(range).toEqual({ start: "2026-11-26", end: "2026-11-28" });
    const t = setup({
      activities: [nativeActivity({ startTimeGMT: "2026-11-27 02:01:00", duration: 3500 })],
      workouts: [hevyWorkout({ start_time: "2026-11-26T18:00:00-08:00", end_time: "2026-11-26T19:00:00-08:00" })],
    });
    // A Garmin that honours the range by LOCAL date (the activity is on the 26th in LA).
    const listed = t.garmin.port.activitiesByDate;
    t.garmin.port.activitiesByDate = async (s, e) => ("2026-11-26" >= s && "2026-11-26" <= e ? listed(s, e) : []);
    const r = await strictInPlaceSync({ ...t.deps, now: () => new Date("2026-11-27T12:00:00Z") }, { dryRun: true });
    expect(r.status).toBe("dry_run");
    expect(r.activityId).toBe(9001);
  });

  it("#6 restoring the original removes the description strict mode added to an activity that had none", async () => {
    const t = setup({ activities: [nativeActivity({ description: null })] });
    t.garmin.behaviour.put = "apply_dropping_names";
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("needs_review");
    t.garmin.behaviour.put = "apply";
    // Put the block there as a completed metadata write would have.
    t.garmin.state.get(9001)!.description = "[hevy2garmin]\nHevy: Push Day\n[/hevy2garmin]";
    const restored = await restoreStrictBackup(t.deps, { journalId: r.journalIds[0], source: "original", confirm: true });
    expect(restored.status).toBe("restored");
    expect(t.garmin.state.get(9001)!.description ?? "").toBe("");
  });

  it("#9 a strict write is never resent by the rate limiter", async () => {
    const { strictGarminPort } = await import("../../src/strict");
    let calls = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response("rate limit", { status: 429 });
    }) as typeof fetch;
    try {
      const client = { domain: "garmin.com", di_token: "t", refreshDiToken: async () => {} } as never;
      const port = strictGarminPort(client, { delayMs: 0, baseWaitMs: 0, maxAttempts: 3, sleep: async () => {} });
      await expect(port.putExerciseSets(1, { activityId: 1, exerciseSets: [] })).rejects.toThrow(/429/);
      expect(calls).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("review round 2: hard stop, recovery exclusivity, full verification", () => {
  const withStop = async <T>(fn: () => Promise<T>) => {
    const prev = process.env.H2G_STRICT_STOP;
    process.env.H2G_STRICT_STOP = "1";
    try {
      return await fn();
    } finally {
      if (prev === undefined) delete process.env.H2G_STRICT_STOP;
      else process.env.H2G_STRICT_STOP = prev;
    }
  };

  async function reviewedEntry() {
    const t = setup();
    t.garmin.behaviour.put = "apply_dropping_names";
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("needs_review");
    t.garmin.behaviour.put = "apply";
    return { t, journalId: r.journalIds[0] };
  }

  it("1: H2G_STRICT_STOP refuses a restore before anything is read or written", async () => {
    const { t, journalId } = await reviewedEntry();
    const before = { writes: t.garmin.writes(), reads: t.garmin.calls.sets };
    const r = await withStop(() => restoreStrictBackup(t.deps, { journalId, source: "original", confirm: true }));
    expect(r).toMatchObject({ status: "refused", writes: 0 });
    expect(r.reason).toMatch(/H2G_STRICT_STOP/);
    expect(t.garmin.writes()).toBe(before.writes);
    expect(t.garmin.calls.sets).toBe(before.reads);
    expect(await t.ledger.getActivityLock(9001)).toBeNull();
  });

  it("1: H2G_STRICT_STOP refuses a live sync; the database freeze alone still allows the verified restore", async () => {
    const t = setup();
    const blocked = await withStop(() => t.run({ dryRun: false }));
    expect(blocked.status).toBe("blocked");
    expect(t.garmin.writes()).toBe(0);
    const { t: t2, journalId } = await reviewedEntry();
    expect((await t2.ledger.getControl()).frozen).toBe(true);
    const restored = await restoreStrictBackup(t2.deps, { journalId, source: "original", confirm: true }, { verifyDelayMs: 0 });
    expect(restored.status).toBe("restored");
  });

  it("1: H2G_STRICT_STOP stops a live sync before the ledger is touched (no claim, backup, journal or lock)", async () => {
    // The engine plans from reads first; the dashboard refuses even those (web: runStrictSync, staging test).
    const t = setup();
    const r = await withStop(() => t.run({ dryRun: false }));
    expect(r).toMatchObject({ status: "blocked", writes: 0 });
    expect(r.reason).toMatch(/H2G_STRICT_STOP/);
    expect(await t.ledger.listBindings()).toEqual([]);
    expect(await t.ledger.listJournalForActivity(9001)).toEqual([]);
    expect(await t.ledger.getActivityLock(9001)).toBeNull();
    expect(await t.ledger.getOriginalBackup(9001)).toBeNull(); // no backup taken either
    expect(t.garmin.writes()).toBe(0);
  });

  it("1: H2G_STRICT_STOP set DURING a live sync (after the backup) still stops the write before any journal entry", async () => {
    const t = setup();
    const ledger = t.deps.ledger;
    // The operator sets the stop switch while this run is between its backup and its write.
    t.deps.ledger = new Proxy(ledger, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver);
        if (prop !== "saveBackup" || typeof v !== "function") return typeof v === "function" ? v.bind(target) : v;
        return async (...a: unknown[]) => {
          const out = await (v as (...x: unknown[]) => unknown).apply(target, a);
          process.env.H2G_STRICT_STOP = "1";
          return out;
        };
      },
    });
    try {
      const r = await t.run({ dryRun: false });
      expect(r.status).toBe("blocked");
      expect(r.reason).toMatch(/H2G_STRICT_STOP/);
    } finally {
      delete process.env.H2G_STRICT_STOP;
    }
    expect(t.garmin.writes()).toBe(0);
    expect(await ledger.listJournalForActivity(9001)).toEqual([]);
    expect(await ledger.getActivityLock(9001)).toBeNull(); // released on the way out
  });

  it("1: the firewall refuses even a capability-scoped write while the hard stop is set", async () => {
    const { createStrictFetch, withGarminWriteCapability, isStrictModeViolation } = await import("../../src/strict");
    let network = 0;
    const f = createStrictFetch((async () => {
      network += 1;
      return new Response(null, { status: 204 });
    }) as typeof fetch);
    const init = { method: "POST", headers: { "X-HTTP-Method-Override": "PUT" }, body: JSON.stringify({ activityId: 5, exerciseSets: [] }) };
    const err = await withStop(() =>
      withGarminWriteCapability({ activityId: 5, allow: new Set(["exercise_sets"]) }, () =>
        f("https://connectapi.garmin.com/activity-service/activity/5/exerciseSets", init),
      ).catch((e) => e),
    );
    expect(isStrictModeViolation(err)).toBe(true);
    expect(network).toBe(0);
  });

  it("2: two concurrent restores of the same entry: exactly one writes", async () => {
    const { t, journalId } = await reviewedEntry();
    const before = t.garmin.calls.putSets;
    const runs = await Promise.all([1, 2, 3].map((i) => restoreStrictBackup({ ...t.deps, owner: `op${i}` }, { journalId, source: "original", confirm: true }, { verifyDelayMs: 0 })));
    expect(runs.filter((r) => r.status === "restored")).toHaveLength(1);
    expect(runs.filter((r) => r.status === "refused")).toHaveLength(2);
    expect(t.garmin.calls.putSets - before).toBe(1);
  });

  it("2: a restore is refused while a sync holds the activity, and a sync while a restore does", async () => {
    const { t, journalId } = await reviewedEntry();
    await t.ledger.acquireActivityLock({ activityId: 9001, owner: "someone-syncing", purpose: "sync", now: NOW, leaseMs: 600_000 });
    const r = await restoreStrictBackup(t.deps, { journalId, source: "original", confirm: true }, { verifyDelayMs: 0 });
    expect(r.status).toBe("refused");
    expect(r.reason).toMatch(/locked by a sync/);
    await t.ledger.releaseActivityLock(9001, "someone-syncing");

    const t2 = setup();
    await t2.ledger.acquireActivityLock({ activityId: 9001, owner: "operator", purpose: "restore", now: NOW, leaseMs: 600_000 });
    const s = await t2.run({ dryRun: false });
    expect(s.status).toBe("blocked");
    expect(s.reason).toMatch(/locked by a restore/);
    expect(t2.garmin.writes()).toBe(0);
    expect((await t2.ledger.getBindingByHevy("hevy-1"))?.leaseOwner).toBeNull();
  });

  it("2: reconcile is refused while a restore holds the activity", async () => {
    const t = setup();
    t.garmin.behaviour.readback = "throw_after_put";
    const first = await t.run({ dryRun: false });
    expect(first.status).toBe("uncertain");
    t.garmin.behaviour.readback = "ok";
    await t.ledger.acquireActivityLock({ activityId: 9001, owner: "operator", purpose: "restore", now: NOW, leaseMs: 600_000 });
    const rec = await reconcileStrictJournal(t.deps, first.journalIds[0]);
    expect(rec.status).toBe("refused");
    expect((await t.ledger.getJournal(first.journalIds[0]))?.phase).toBe("uncertain");
  });

  it("2: a refused intent → put_sent transition means the restore sends nothing", async () => {
    const { t, journalId } = await reviewedEntry();
    const ledger = t.ledger;
    const refusing: StrictLedger = {
      ...ledger,
      advanceJournal: async (id, from, to, detail) => (to === "put_sent" ? false : ledger.advanceJournal(id, from, to, detail)),
    };
    const before = t.garmin.writes();
    const r = await restoreStrictBackup({ ...t.deps, ledger: refusing }, { journalId, source: "original", confirm: true }, { verifyDelayMs: 0 });
    expect(r.status).toBe("failed");
    expect(t.garmin.writes()).toBe(before);
    const restoreJournal = (await ledger.listJournalForActivity(9001)).find((e) => e.step === "restore");
    expect(restoreJournal?.phase).toBe("aborted");
  });

  it("2: a restore cannot start while another write is in flight on the activity", async () => {
    const { t, journalId } = await reviewedEntry();
    const pre = await t.ledger.saveBackup({ garminActivityId: 9001, hevyId: "x", kind: "pre_write", payload: {}, sha256: "" });
    await t.ledger.openJournal({ hevyId: "x", garminActivityId: 9001, step: "exercise_sets", owner: "w", intendedSha256: "a", intended: {}, backupId: pre.id });
    const before = t.garmin.writes();
    const r = await restoreStrictBackup(t.deps, { journalId, source: "original", confirm: true }, { verifyDelayMs: 0 });
    expect(r.status).toBe("refused");
    expect(r.reason).toMatch(/already has a write in flight/);
    expect(t.garmin.writes()).toBe(before);
  });

  it("2: a crash mid-restore leaves a blocking entry that only read-back closes", async () => {
    const { t, journalId } = await reviewedEntry();
    let landed = false;
    const crashing = { ...t.garmin.port, putExerciseSets: async (id: number, p: never) => {
      await t.garmin.port.putExerciseSets(id, p);
      landed = true;
      throw new Error("process killed");
    }, exerciseSets: async (id: number) => {
      if (landed) throw new Error("process killed");
      return t.garmin.port.exerciseSets(id);
    } };
    const r = await restoreStrictBackup({ ...t.deps, garmin: async () => crashing as never }, { journalId, source: "original", confirm: true }, { verifyDelayMs: 0 });
    expect(r.status).toBe("uncertain");
    expect(await t.ledger.getActivityLock(9001)).toBeNull();
    const open = (await t.ledger.listOpenJournal()).find((e) => e.step === "restore");
    expect(open?.phase).toBe("uncertain");
    const rec = await reconcileStrictJournal(t.deps, open!.id);
    expect(rec.status).toBe("verified");
  });

  it("3: a changed rest duration, a shifted start time or a lost exercise entry is a mismatch", async () => {
    const { compareSetSequences, buildStrictIntent, encodeStrictPayload } = await import("../../src/strict");
    const intent = buildStrictIntent(hevyWorkout());
    const { payload } = encodeStrictPayload(intent, { activityId: 9001, startTimeGMT: "2026-03-10 17:00:00", durationS: 3600 }, null);
    const read = () => ({ activityId: 9001, exerciseSets: structuredClone(payload.exerciseSets) as Array<Record<string, unknown>> });
    expect(compareSetSequences(payload, read(), { activityId: 9001 })).toEqual([]);

    const rest = read();
    const restIdx = rest.exerciseSets.findIndex((s) => s.setType === "REST");
    rest.exerciseSets[restIdx].duration = Number(rest.exerciseSets[restIdx].duration) + 5;
    expect(compareSetSequences(payload, rest).map((m) => m.field)).toEqual(["duration"]);

    const shifted = read();
    shifted.exerciseSets[2].startTime = "2026-03-10T17:05:00.0";
    expect(compareSetSequences(payload, shifted).map((m) => m.field)).toEqual(["startTime"]);

    const lost = read();
    (lost.exerciseSets[0].exercises as unknown[]).length = 0;
    expect(compareSetSequences(payload, lost).map((m) => m.field)).toEqual(["exercises"]);

    const prob = read();
    ((prob.exerciseSets[0].exercises as Array<Record<string, unknown>>)[0]).probability = 0;
    expect(compareSetSequences(payload, prob).map((m) => m.field)).toEqual(["probability"]);
  });

  it("3: missing required values never pass, while an intended null may be absent", async () => {
    const { compareSetSequences } = await import("../../src/strict");
    const intended = { exerciseSets: [{ setType: "ACTIVE", startTime: "2026-03-10T17:00:00.0", duration: 30, repetitionCount: 8, weight: null, wktStepIndex: 0, exercises: [{ category: "CURL", name: null, probability: 100 }] }] };
    const full = { activityId: 1, exerciseSets: [{ setType: "ACTIVE", startTime: "2026-03-10T17:00:00.0", duration: 30, repetitionCount: 8, wktStepIndex: 0, exercises: [{ category: "CURL", probability: 100 }] }] };
    expect(compareSetSequences(intended, full, { activityId: 1 })).toEqual([]);
    for (const drop of ["startTime", "duration", "repetitionCount", "wktStepIndex", "setType"]) {
      const r = structuredClone(full) as { exerciseSets: Array<Record<string, unknown>> };
      delete r.exerciseSets[0][drop];
      expect(compareSetSequences(intended, r).length, drop).toBeGreaterThan(0);
    }
    expect(compareSetSequences(intended, { exerciseSets: full.exerciseSets }, { activityId: 1 }).map((m) => m.field)).toEqual(["activityId"]);
    expect(compareSetSequences(intended, { activityId: 1 }, { activityId: 1 }).map((m) => m.field)).toEqual(["count"]);
  });

  it("3: an activity whose detail lacks a required metric is never written", async () => {
    const t = setup();
    const detail = t.garmin.port.activityDetail;
    t.garmin.port.activityDetail = async (id) => {
      const d = await detail(id);
      if (d) delete (d.summaryDTO as Record<string, unknown>).duration;
      return d;
    };
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("needs_review");
    expect(r.reason).toMatch(/summaryDTO.duration/);
    expect(t.garmin.writes()).toBe(0);
  });

  it("3: a read-back that names another activity is never a pass", async () => {
    const t = setup();
    const sets = t.garmin.port.exerciseSets;
    let calls = 0;
    t.garmin.port.exerciseSets = async (id) => {
      const s = await sets(id);
      calls += 1;
      // 1: planning read, 2: the re-check under the lock, 3: the read-back after the write.
      return calls > 2 ? { ...s, activityId: 4242 } : s;
    };
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("needs_review");
    expect(r.mismatches?.sets.some((m) => m.field === "activityId")).toBe(true);
    expect((await t.ledger.getControl()).frozen).toBe(true);
  });

  it("3: restore fidelity covers the watch's own timing and rests", async () => {
    const watchSets = [
      { setType: "ACTIVE", startTime: "2026-03-10T17:01:00.0", duration: 33.5, repetitionCount: 9, weight: 41000, wktStepIndex: 0, messageIndex: 0, exercises: [{ category: "BENCH_PRESS", name: null, probability: 47 }] },
      { setType: "REST", startTime: "2026-03-10T17:01:33.5", duration: 97.25, wktStepIndex: 0, messageIndex: 1, exercises: [] },
    ];
    const t = setup({ activities: [nativeActivity({ sets: watchSets })] });
    t.garmin.behaviour.put = "apply_dropping_names";
    const r = await t.run({ dryRun: false });
    t.garmin.behaviour.put = "apply";
    const restored = await restoreStrictBackup(t.deps, { journalId: r.journalIds[0], source: "original", confirm: true }, { verifyDelayMs: 0 });
    expect(restored.status).toBe("restored");
    expect(t.garmin.state.get(9001)!.sets).toEqual(watchSets);
  });
});

describe("go-live order: batch and automatic runs only after a first verified manual sync", () => {
  const second = () => ({
    workouts: [hevyWorkout(), hevyWorkout({ id: "hevy-2", title: "Pull Day", start_time: "2026-03-09T17:02:00+00:00", end_time: "2026-03-09T17:58:00+00:00" })],
    activities: [nativeActivity(), nativeActivity({ activityId: 9002, startTimeGMT: "2026-03-09 17:00:00" })],
  });

  it("refuses a live batch, cron or webhook run before Hevy or Garmin is touched", async () => {
    const t = setup(second());
    let fetched = 0;
    const fetchWorkouts = t.deps.fetchWorkouts;
    t.deps.fetchWorkouts = async () => {
      fetched += 1;
      return fetchWorkouts();
    };
    for (const trigger of ["batch", "cron", "webhook"] as const) {
      const r = await t.run({ dryRun: false, trigger, automaticEnabled: true });
      expect(r.status).toBe("blocked");
      expect(r.reason).toBe(STRICT_FIRST_SYNC_REQUIRED);
      expect(r.writes).toBe(0);
    }
    expect(fetched).toBe(0);
    expect(t.garminBuilt()).toBe(0);
    expect(t.garmin.writes()).toBe(0);
    expect(await strictFirstSyncVerified(t.ledger)).toBe(false);
  });

  it("leaves dry runs and a manual live run alone, then lets batch and cron run", async () => {
    const t = setup(second());
    expect((await t.run({ dryRun: true, trigger: "batch" })).status).toBe("dry_run");
    const first = await t.run({ dryRun: false, trigger: "manual", targetHevyId: "hevy-1" });
    expect(first.status).toBe("synced");
    expect(await strictFirstSyncVerified(t.ledger)).toBe(true);
    const batch = await t.run({ dryRun: false, trigger: "batch" });
    expect(batch.status).toBe("synced");
    expect(batch.hevyId).toBe("hevy-2");
  });

  it("does not count a binding that is only claimed or needs review", async () => {
    const t = setup(second());
    const claim = await t.ledger.claimBinding({ hevyId: "hevy-9", activityId: 9009, owner: "x", now: NOW, leaseMs: 1000 });
    expect(claim.ok).toBe(true);
    expect(await strictFirstSyncVerified(t.ledger)).toBe(false);
    expect(await t.ledger.setBindingState("hevy-9", "needs_review", "test")).toBe(true);
    expect((await t.run({ dryRun: false, trigger: "batch" })).reason).toBe(STRICT_FIRST_SYNC_REQUIRED);
  });
});

describe("the previewed plan binds the live run", () => {
  it("a live run with a different expected plan writes nothing; the previewed one merges", async () => {
    const t = setup();
    const preview = await t.run({ dryRun: true, targetHevyId: "hevy-1" });
    expect(preview.plan?.planSha256).toMatch(/^[0-9a-f]{64}$/);
    const other = await t.run({ dryRun: false, targetHevyId: "hevy-1", expectPlanSha256: "0".repeat(64) });
    expect(other.status).toBe("blocked");
    expect(other.reason).toMatch(/plan differs from the previewed one/);
    expect(t.garmin.writes()).toBe(0);
    const ok = await t.run({ dryRun: false, targetHevyId: "hevy-1", expectPlanSha256: preview.plan?.planSha256 });
    expect(ok.status).toBe("synced");
  });
});

describe("the owner's flag holds automatic runs even after a verified manual sync", () => {
  it("cron and webhook stay blocked without automaticEnabled, before any Hevy or Garmin IO", async () => {
    const t = setup({
      workouts: [hevyWorkout(), hevyWorkout({ id: "hevy-2", start_time: "2026-03-09T17:02:00+00:00", end_time: "2026-03-09T17:58:00+00:00" })],
      activities: [nativeActivity(), nativeActivity({ activityId: 9002, startTimeGMT: "2026-03-09 17:00:00" })],
    });
    expect((await t.run({ dryRun: false, trigger: "manual", targetHevyId: "hevy-1" })).status).toBe("synced");
    const built = t.garminBuilt();
    for (const trigger of ["cron", "webhook"] as const) {
      const r = await t.run({ dryRun: false, trigger });
      expect(r).toMatchObject({ status: "blocked", writes: 0 });
      expect(r.reason).toMatch(/owner activates/);
    }
    expect(t.garminBuilt()).toBe(built);
  });
});

describe("an unverified write anywhere stops every live sync", () => {
  it.each(["put_sent", "uncertain"] as const)("a %s journal entry on another activity blocks the next live sync", async (phase) => {
    const t = setup();
    const { sha256Canonical } = await import("../../src/strict");
    const payload = { activityId: 9999, exerciseSets: [], activityName: "Other", description: null, preservedMetrics: {} };
    const backup = await t.ledger.saveBackup({ garminActivityId: 9999, hevyId: "hevy-other", kind: "pre_write", payload, sha256: sha256Canonical(payload) });
    const entry = await t.ledger.openJournal({ hevyId: "hevy-other", garminActivityId: 9999, step: "exercise_sets", owner: "other", intendedSha256: "x", intended: { activityId: 9999, exerciseSets: [] }, backupId: backup.id });
    await t.ledger.advanceJournal(entry.id, ["intent"], "put_sent");
    if (phase === "uncertain") await t.ledger.advanceJournal(entry.id, ["put_sent"], "uncertain");
    const r = await t.run({ dryRun: false });
    expect(r.status).toBe("blocked");
    expect(r.reason).toMatch(/must be reconciled first/);
    expect(t.garmin.writes()).toBe(0);
  });
});

describe("a restore whose sets answer is lost", () => {
  const before = () => [{ setType: "ACTIVE", repetitionCount: 3, weight: 1000, exercises: [{ category: "CURL", name: null }] }];
  /** A verified merge, then the restore of the original with the given Garmin behaviour. */
  async function restoreAfterMerge(put: "timeout_applied" | "timeout_not_applied", stop?: (t: ReturnType<typeof setup>) => void) {
    const t = setup({ activities: [nativeActivity({ sets: before() })] });
    const merged = await t.run({ dryRun: false });
    expect(merged.status).toBe("synced");
    expect(t.garmin.state.get(9001)!.activityName).toBe("Push Day");
    const sent = { ...t.garmin.calls };
    t.garmin.behaviour.put = put;
    stop?.(t);
    const r = await restoreStrictBackup(t.deps, { journalId: merged.journalIds[0], source: "original", confirm: true }, { verifyDelayMs: 0 });
    return { t, r, putSets: t.garmin.calls.putSets - sent.putSets, putMeta: t.garmin.calls.putMeta - sent.putMeta };
  }

  it("goes on with the name and description once the read-back shows the restored sets", async () => {
    const { t, r, putSets, putMeta } = await restoreAfterMerge("timeout_applied");
    expect(r.status).toBe("restored");
    expect([putSets, putMeta]).toEqual([1, 1]);
    expect(t.garmin.state.get(9001)!.activityName).toBe("Strength");
    expect(t.garmin.state.get(9001)!.description ?? "").toBe("");
    expect((await t.ledger.getControl()).frozen).toBe(false);
  });

  it("writes nothing more when the sets did not arrive", async () => {
    const { t, r, putSets, putMeta } = await restoreAfterMerge("timeout_not_applied");
    expect(r.status).not.toBe("restored");
    expect([putSets, putMeta]).toEqual([1, 0]);
    expect(t.garmin.state.get(9001)!.activityName).toBe("Push Day");
  });

  it("writes nothing more when the read-back fails", async () => {
    const { r, putSets, putMeta } = await restoreAfterMerge("timeout_applied", (t) => {
      const read = t.garmin.port.exerciseSets;
      t.garmin.port.exerciseSets = async (id) => {
        if (t.garmin.behaviour.put === "timeout_applied" && t.garmin.calls.putSets > 1) throw new Error("connectapi → 503");
        return read(id);
      };
    });
    expect(r.status).toBe("uncertain");
    expect([putSets, putMeta]).toEqual([1, 0]);
  });
});

describe("a restore after a lost sets answer writes the name only on proof", () => {
  type Setup = ReturnType<typeof setup>;
  type Sets = Array<Record<string, unknown>>;
  const before = () => [{ setType: "ACTIVE", repetitionCount: 3, weight: 1000, exercises: [{ category: "CURL", name: null }] }];
  const lost = () => new Error("The operation was aborted due to timeout");

  /**
   * A verified merge, then a restore whose sets PUT stores `stored(backup sets)`
   * and throws `error`. `during` runs inside the read-back that follows.
   */
  async function restore(o: { stored?: (sets: Sets) => Sets; error?: Error; during?: (t: Setup, clock: { now: Date }) => void; detail?: Record<string, unknown>; setsId?: number; gone?: boolean } = {}) {
    const t = setup({ activities: [nativeActivity({ sets: before() })] });
    const merged = await t.run({ dryRun: false });
    expect(merged.status).toBe("synced");
    const clock = { now: NOW };
    const order: string[] = [];
    let putSets = 0;
    let waited = 0;
    let readsAfterPut = 0;
    const meta = t.garmin.calls.putMeta;
    const port = t.garmin.port;
    const { exerciseSets, activityDetail } = port;
    port.putExerciseSets = async (id, payload) => {
      putSets += 1;
      order.push("put");
      const sets = structuredClone(payload.exerciseSets) as unknown as Sets;
      t.garmin.state.get(id)!.sets = o.stored ? o.stored(sets) : sets;
      throw o.error ?? lost();
    };
    port.exerciseSets = async (id) => {
      const answer = await exerciseSets(id);
      if (putSets === 0 || readsAfterPut++ > 0) return answer;
      order.push("read");
      o.during?.(t, clock);
      return o.setsId === undefined ? answer : { ...answer, activityId: o.setsId };
    };
    port.activityDetail = async (id) => {
      const answer = await activityDetail(id);
      if (o.gone && putSets > 0) return null;
      return putSets > 0 && o.detail ? { ...answer, ...o.detail } : answer;
    };
    const advance = t.ledger.advanceJournal.bind(t.ledger);
    const phases: string[] = [];
    t.ledger.advanceJournal = async (id, from, to, detail) => {
      if (id !== merged.journalIds[0]) phases.push(to);
      return advance(id, from, to, detail);
    };
    const deps = { ...t.deps, now: () => clock.now, sleep: async () => { waited += 1; order.push("wait"); } };
    const r = await restoreStrictBackup(deps, { journalId: merged.journalIds[0], source: "original", confirm: true }, { verifyDelayMs: 5 });
    return { t, r, putSets, putMeta: t.garmin.calls.putMeta - meta, order, phases, waited };
  }

  const nothingMore = (x: Awaited<ReturnType<typeof restore>>) => {
    expect(x.r.status).not.toBe("restored");
    expect([x.putSets, x.putMeta]).toEqual([1, 0]);
    expect(x.t.garmin.state.get(9001)!.activityName).toBe("Push Day");
  };

  it("waits, reads, then finishes: put_sent, uncertain, verified", async () => {
    const x = await restore();
    expect(x.r.status).toBe("restored");
    expect([x.putSets, x.putMeta]).toEqual([1, 1]);
    expect(x.order.slice(0, 3)).toEqual(["put", "wait", "read"]);
    expect(x.phases.slice(0, 3)).toEqual(["put_sent", "uncertain", "verified"]);
  });

  it("an error without a message is journaled as uncertain, not as acknowledged", async () => {
    const x = await restore({ error: new Error("") });
    expect(x.phases.slice(0, 2)).toEqual(["put_sent", "uncertain"]);
  });

  it("a server error still finishes", async () => {
    expect((await restore({ error: new Error("connectapi PUT /x → 500") })).r.status).toBe("restored");
  });

  it.each([400, 401, 403, 404, 409, 429])("an explicit refusal (%i) writes nothing more, although the sets match", async (status) => {
    nothingMore(await restore({ error: new Error(`connectapi PUT /x → ${status}`) }));
    nothingMore(await restore({ error: Object.assign(new Error("refused"), { status }) }));
  });

  it("a request timeout (408) is a lost answer, not a refusal", async () => {
    expect((await restore({ error: new Error("connectapi PUT /x → 408") })).r.status).toBe("restored");
  });

  it("an activity that is gone during the read-back gets nothing more", async () => {
    nothingMore(await restore({ gone: true }));
  });

  it("a firewall refusal writes nothing more", async () => {
    nothingMore(await restore({ error: new StrictModeViolation("refused at the network") }));
  });

  it("the same number of sets with one rep different is not the restored sets", async () => {
    nothingMore(await restore({ stored: (sets) => [{ ...sets[0], repetitionCount: 4 }, ...sets.slice(1)] }));
  });

  it("a field the backup does not have is not the restored sets", async () => {
    nothingMore(await restore({ stored: (sets) => [{ ...sets[0], duration: 45 }, ...sets.slice(1)] }));
  });

  it("sets or values named for another activity prove nothing", async () => {
    nothingMore(await restore({ setsId: 1234 }));
    nothingMore(await restore({ detail: { activityId: 1234 } }));
  });

  it("changed recorded values stop the follow-up", async () => {
    nothingMore(await restore({ during: (t) => { t.garmin.state.get(9001)!.calories = 999; } }));
  });

  it("a lock that lapses during the read-back writes nothing more", async () => {
    nothingMore(await restore({ during: (_t, clock) => { clock.now = new Date(clock.now.getTime() + 3_600_000); } }));
  });

  it("H2G_STRICT_STOP set during the read-back writes nothing more", async () => {
    try {
      nothingMore(await restore({ during: () => { process.env.H2G_STRICT_STOP = "1"; } }));
    } finally {
      delete process.env.H2G_STRICT_STOP;
    }
  });
});

