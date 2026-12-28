/**
 * Strict in-place merge, end to end in the dashboard's own runtime:
 * the real routes' strict engine binding, real Postgres (schema bootstrap,
 * ledgers, insert-only backups), the real network firewall on the process
 * fetch, and a Garmin Connect simulated at the HTTP level. Hevy is a fixture.
 *
 * Synthetic data only. Runs with TEST_DATABASE_URL (CI: the empty-database
 * job's Postgres); skipped otherwise.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The pages are rendered outside a running Next server.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
import postgres from "postgres";
import { deleteActivity, sha256Canonical, STRICT_FIRST_SYNC_REQUIRED, StrictModeViolation, uploadFit } from "hevy2garmin";
import type { GarminClient } from "garmin-auth";
import { SCHEMA_STATEMENTS } from "./schema";
import type { Sql } from "./pending-store";
import { createScratchDatabase } from "./test-scratch-db";
import { ensureStrictFirewall, runStrictSync, strictReconcile, strictRestore, strictNeedPerson, strictStatus, STRICT_BATCH_AUTOMATIC_REQUIRED, STRICT_MANUAL_PLAN_REQUIRED, STRICT_MANUAL_TARGET_REQUIRED, STRICT_START_DATE_REQUIRED } from "./strict-sync";
import { strictEvidence } from "./strict-evidence";
import { restoredWorkoutIds } from "./restored";
import { runStrictNext, strictView } from "./strict-routes";
import { initialLoopState, stepLoop } from "./sync-loop";
import { strictPreview } from "../components/batch-sync";
import { dashboard } from "./i18n/dashboard";
import { training } from "./i18n/training";
import { syncOneWorkout } from "./sync-one";

const url = process.env.TEST_DATABASE_URL;
const FAST = { delayMs: 0, maxAttempts: 1, baseWaitMs: 0 };

/** A Garmin Connect that keeps state and records every request it receives. */
function garminServer() {
  const activity = {
    activityId: 424242,
    activityName: "Strength",
    description: "my own note",
    sets: [] as unknown[],
    calories: 380,
  };
  const behaviour = { dropNames: false, ignoreMetadata: false, refuseSets: false };
  const requests: Array<{ method: string; path: string }> = [];
  const detail = () => ({
    activityId: activity.activityId,
    activityName: activity.activityName,
    description: activity.description,
    activityTypeDTO: { typeKey: "strength_training" },
    metadataDTO: { manufacturer: "GARMIN", deviceMetaDataDTO: { deviceId: 1 } },
    summaryDTO: { startTimeGMT: "2026-02-02 18:00:00", duration: 3300, averageHR: 121, maxHR: 160, calories: activity.calories },
  });
  const fetchImpl = async (input: unknown, init?: RequestInit): Promise<Response> => {
    const u = new URL(String(input instanceof Request ? input.url : input));
    const method = String(init?.method ?? "GET").toUpperCase();
    const override = (init?.headers as Record<string, string> | undefined)?.["X-HTTP-Method-Override"];
    const effective = (override ?? method).toUpperCase();
    requests.push({ method: effective, path: u.pathname });
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
    if (u.hostname !== "connectapi.garmin.com") return new Response("not here", { status: 404 });
    if (u.pathname === "/activitylist-service/activities/search/activities") {
      return json([{ activityId: activity.activityId, startTimeGMT: "2026-02-02 18:00:00", duration: 3300, manufacturer: "GARMIN", activityType: { typeKey: "strength_training" } }]);
    }
    if (u.pathname === `/activity-service/activity/${activity.activityId}` && effective === "GET") return json(detail());
    if (u.pathname === `/activity-service/activity/${activity.activityId}/exerciseSets` && effective === "GET") {
      return json({ activityId: activity.activityId, exerciseSets: activity.sets });
    }
    if (u.pathname === `/activity-service/activity/${activity.activityId}/exerciseSets` && effective === "PUT") {
      if (behaviour.refuseSets) return json({ message: "refused" }, 400);
      const sent = (JSON.parse(String(init?.body)) as { exerciseSets: Array<Record<string, unknown>> }).exerciseSets;
      activity.sets = behaviour.dropNames
        ? sent.map((x) => ({ ...x, exercises: ((x.exercises as Array<Record<string, unknown>>) ?? []).map((e) => ({ ...e, name: null })) }))
        : sent;
      return new Response(null, { status: 204 });
    }
    if (u.pathname === `/activity-service/activity/${activity.activityId}` && effective === "PUT") {
      const b = JSON.parse(String(init?.body)) as { activityName?: string; description?: string };
      if (behaviour.ignoreMetadata) return new Response(null, { status: 204 });
      if (b.activityName !== undefined) activity.activityName = b.activityName;
      if (b.description !== undefined) activity.description = b.description;
      return new Response(null, { status: 204 });
    }
    return json({ error: "unexpected" }, 500);
  };
  return { activity, requests, fetchImpl, behaviour };
}

const client = { domain: "garmin.com", di_token: "t", refreshDiToken: async () => {}, connectapi: async (p: string) => (await fetch(`https://connectapi.garmin.com${p}`)).json() } as unknown as GarminClient;

const workout = {
  id: "e2e-hevy-1",
  title: "Legs (synthetic)",
  start_time: "2026-02-02T18:01:00Z",
  end_time: "2026-02-02T18:53:00Z",
  updated_at: "2026-02-02T19:00:00Z",
  exercises: [
    { title: "Squat (Barbell)", sets: [{ type: "warmup", weight_kg: 60, reps: 8 }, { type: "normal", weight_kg: 100, reps: 5 }] },
    { title: "Plank", sets: [{ type: "normal", duration_seconds: 60 }] },
  ],
};

describe.skipIf(!url)("strict in-place merge end to end (Postgres + firewall + HTTP Garmin)", () => {
  let db: ReturnType<typeof postgres>;
  let sql: Sql;
  let server: ReturnType<typeof garminServer>;
  const realFetch = globalThis.fetch;

  let drop: () => Promise<void>;
  beforeAll(async () => {
    const scratch = await createScratchDatabase("e2e");
    db = scratch.db;
    sql = scratch.sql;
    drop = scratch.drop;

  });

  beforeEach(async () => {
    await db.unsafe("DROP TABLE IF EXISTS strict_bindings, strict_backups, strict_journal, strict_control, strict_activity_locks, strict_gate_f CASCADE");
    for (const s of SCHEMA_STATEMENTS) await db.unsafe(s);
    await db.unsafe("DELETE FROM synced_workouts WHERE hevy_id LIKE 'e2e-%'");
    server = garminServer();
    globalThis.fetch = server.fetchImpl as typeof fetch;
    ensureStrictFirewall(); // wraps the fake network exactly as instrumentation.ts wraps the real one
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await drop?.();
  });

  const once = (dryRun: boolean, expectPlanSha256?: string) =>
    runStrictSync(sql, {
      dryRun,
      trigger: "manual",
      targetHevyId: workout.id,
      fetchWorkouts: async () => [workout] as never,
      garminClientFactory: async () => client,
      timing: { verifyDelayMs: 0, rateLimit: FAST },
      ...(expectPlanSha256 !== undefined ? { expectPlanSha256 } : {}),
    });
  /** As the dashboard does it: a live sync confirms the plan of its preview. */
  const run = async (dryRun: boolean) => (dryRun ? once(true) : once(false, (await once(true)).plan?.planSha256 ?? undefined));

  /** Every row of every table in the database, as one digest per table. */
  const snapshot = async () => {
    const tables = (await db`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`).map((t) => String(t.tablename));
    const out: Record<string, string> = {};
    for (const t of tables) {
      out[t] = String((await db.unsafe(`SELECT md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS d FROM "${t}" x`))[0].d);
    }
    return out;
  };

  it("dry run: reads only, no Garmin write and no database row", async () => {
    await run(true); // the first query of a process may bootstrap the schema (§12a); measure after it
    const before = await snapshot();
    const r = await run(true);
    expect(await snapshot()).toEqual(before); // every row of every table, not only the ledger
    expect(r.status).toBe("dry_run");
    expect(server.requests.filter((q) => q.method !== "GET")).toEqual([]);
    expect((await db`SELECT count(*)::int AS n FROM strict_bindings`)[0].n).toBe(0);
    expect((await db`SELECT count(*)::int AS n FROM strict_backups`)[0].n).toBe(0);
    expect((await db`SELECT count(*)::int AS n FROM strict_journal`)[0].n).toBe(0);
  });

  it("live: exactly two allowed writes, verified, durable ledger, user note kept, no upload or delete", async () => {
    const r = await run(false);
    expect(r.status).toBe("synced");
    const writes = server.requests.filter((q) => q.method !== "GET");
    expect(writes).toEqual([
      { method: "PUT", path: "/activity-service/activity/424242/exerciseSets" },
      { method: "PUT", path: "/activity-service/activity/424242" },
    ]);
    expect(server.requests.some((q) => q.path.includes("upload-service") || q.method === "DELETE")).toBe(false);
    expect(server.activity.activityName).toBe("Legs (synthetic)");
    expect(server.activity.description?.startsWith("my own note\n\n[hevy2garmin]")).toBe(true);
    expect(server.activity.calories).toBe(380);

    const [binding] = await db`SELECT * FROM strict_bindings`;
    expect(binding).toMatchObject({ hevy_id: "e2e-hevy-1", garmin_activity_id: "424242", state: "verified", lease_owner: null });
    const backups = await db`SELECT kind FROM strict_backups ORDER BY id`;
    expect(backups.map((b) => b.kind)).toEqual(["original", "pre_write"]);
    const journal = await db`SELECT step, phase FROM strict_journal ORDER BY id`;
    expect(journal.map((j) => `${j.step}:${j.phase}`)).toEqual(["exercise_sets:verified", "metadata:verified"]);
    const [legacyRow] = await db`SELECT garmin_activity_id, sync_method, calories, avg_hr FROM synced_workouts WHERE hevy_id = 'e2e-hevy-1'`;
    expect(legacyRow).toMatchObject({ garmin_activity_id: "424242", sync_method: "strict_inplace", calories: 380, avg_hr: 121 });

    const status = await strictStatus(sql);
    expect(status).toMatchObject({ mode: "strict_inplace", automaticEnabled: false, writeBlock: { blocked: false }, bindings: { verified: 1 } });
    expect(status.firewall.installed).toBe(true);

    // Repeated: the preview finds it merged; with no plan to confirm, a live call is refused; nothing more is written.
    expect((await run(true)).status).toBe("already_synced");
    expect(await run(false)).toMatchObject({ status: "blocked", reason: STRICT_MANUAL_PLAN_REQUIRED, writes: 0 });
    expect(server.requests.filter((q) => q.method !== "GET")).toHaveLength(2);
  });

  it("in the same process, uploads, deletes and the legacy engine are refused before the network", async () => {
    const before = server.requests.length;
    await expect(uploadFit(client, new Uint8Array([1]), undefined)).rejects.toBeInstanceOf(StrictModeViolation);
    await expect(deleteActivity(client, 424242)).rejects.toBeInstanceOf(StrictModeViolation);
    await expect(syncOneWorkout(sql, { dryRun: false })).rejects.toBeInstanceOf(StrictModeViolation);
    expect(server.requests.length).toBe(before);
    const status = await strictStatus(sql);
    expect(status.firewall.blocked).toBeGreaterThanOrEqual(2);
  });

  it("a lost response is reconciled by read-back after restart, not resent", async () => {
    // First attempt: the PUT lands but the process "dies" before read-back.
    const crashing = async (input: unknown, init?: RequestInit) => {
      const res = await server.fetchImpl(input, init);
      const u = String(input);
      if (u.endsWith("/exerciseSets") && init?.method === "POST") throw new Error("socket hang up");
      if (u.endsWith("/exerciseSets") && String(init?.method ?? "GET") === "GET" && server.activity.sets.length) {
        throw new Error("process killed before read-back");
      }
      return res;
    };
    globalThis.fetch = crashing as typeof fetch;
    (globalThis as { fetch: typeof fetch }).fetch = crashing as typeof fetch;
    ensureStrictFirewall();
    const first = await run(false);
    expect(first.status).toBe("uncertain");
    expect((await db`SELECT phase FROM strict_journal`)[0].phase).toBe("uncertain");

    // "Restart": a healthy network; live writes are blocked until reconciled.
    globalThis.fetch = server.fetchImpl as typeof fetch;
    ensureStrictFirewall();
    expect((await run(false)).status).toBe("blocked");
    const rec = await strictReconcile(sql, first.journalIds[0], async () => client, FAST);
    expect(rec).toMatchObject({ status: "verified", writes: 0 });
    const resumed = await run(false);
    expect(resumed.status).toBe("synced");
    const setPuts = server.requests.filter((q) => q.method === "PUT" && q.path.endsWith("/exerciseSets"));
    expect(setPuts).toHaveLength(1);
  });

  describe("controlled recovery on Postgres (review round 2)", () => {
    async function needsReview() {
      server.behaviour.dropNames = true;
      const r = await run(false);
      expect(r.status).toBe("needs_review");
      server.behaviour.dropNames = false;
      return r.journalIds[0];
    }
    const restore = (journalId: string) =>
      strictRestore(sql, { journalId, source: "original", confirm: true }, async () => client, { verifyDelayMs: 0, rateLimit: FAST });

    it("H2G_STRICT_STOP refuses the restore; the database freeze alone does not", async () => {
      const journalId = await needsReview();
      const st = await strictStatus(sql);
      expect(st.control.frozen).toBe(true);
      // A review case is not a merge: not listed, and it does not unlock "Sync all".
      expect(st.recentMerges).toEqual([]);
      expect(st.firstSyncVerified).toBe(false);
      const writesBefore = server.requests.filter((q) => q.method !== "GET").length;
      process.env.H2G_STRICT_STOP = "1";
      try {
        const refused = await restore(journalId);
        expect(refused).toMatchObject({ status: "refused", writes: 0 });
      } finally {
        delete process.env.H2G_STRICT_STOP;
      }
      expect(server.requests.filter((q) => q.method !== "GET").length).toBe(writesBefore);
      const ok = await restore(journalId);
      expect(ok.status).toBe("restored");
      expect(server.activity.sets).toEqual([]);
      expect(server.activity.description).toBe("my own note");
    });

    it("three concurrent restores: exactly one writes, on real Postgres locks", async () => {
      const journalId = await needsReview();
      const before = server.requests.filter((q) => q.method === "PUT" && q.path.endsWith("/exerciseSets")).length;
      const runs = await Promise.all([1, 2, 3].map(() => restore(journalId)));
      expect(runs.filter((r) => r.status === "restored")).toHaveLength(1);
      expect(runs.filter((r) => r.status === "refused")).toHaveLength(2);
      expect(server.requests.filter((q) => q.method === "PUT" && q.path.endsWith("/exerciseSets")).length - before).toBe(1);
      expect((await db`SELECT count(*)::int AS n FROM strict_activity_locks`)[0].n).toBe(0);
    });
  });

  describe("go-live order (manual first), then undo and evidence of a verified merge", () => {
    const live = (trigger: "batch" | "cron" | "webhook") =>
      runStrictSync(sql, {
        dryRun: false,
        trigger,
        fetchWorkouts: async () => [workout] as never,
        garminClientFactory: async () => client,
        timing: { verifyDelayMs: 0, rateLimit: FAST },
      });
    const puts = () => server.requests.filter((q) => q.method === "PUT").length;

    const setStart = async (d: string | null) => {
      await db`DELETE FROM app_cache WHERE key = 'sync_window'`;
      if (d) await db`INSERT INTO app_cache (key, value) VALUES ('sync_window', ${db.json({ start_date: d })})`;
    };

    it("before a verified manual sync: batch and automatic runs are refused, start date or not; Garmin is never touched", async () => {
      process.env.H2G_STRICT_AUTOMATIC = "enabled-by-owner";
      try {
        for (const d of [null, "2026-02-01"]) {
          await setStart(d);
          for (const t of ["batch", "cron", "webhook"] as const) {
            const r = await live(t);
            expect(r.status, `${t} ${d}`).toBe("blocked");
            expect(r.reason, `${t} ${d}`).toBe(STRICT_FIRST_SYNC_REQUIRED);
          }
        }
        expect(server.requests).toEqual([]);
        const st = await strictStatus(sql);
        expect(st.firstSyncVerified).toBe(false);
        expect(st.syncStartDate).toBe("2026-02-01");
        expect(st.recentMerges).toEqual([]);
        // A dry run of "Sync all" still previews.
        expect((await runStrictSync(sql, { dryRun: true, trigger: "batch", fetchWorkouts: async () => [workout] as never, garminClientFactory: async () => client })).status).toBe("dry_run");
      } finally {
        delete process.env.H2G_STRICT_AUTOMATIC;
        await setStart(null);
      }
    });

    it("after the manual merge: start date required, evidence OK (merged), restore original, evidence OK (original), locked again", async () => {
      expect((await run(false)).status).toBe("synced");
      const st = await strictStatus(sql);
      expect(st.firstSyncVerified).toBe(true);
      expect(st.recentMerges).toHaveLength(1);
      const m = st.recentMerges[0];
      expect(m).toMatchObject({ hevyId: workout.id, activityId: 424242, restoredToOriginal: false });
      const sets = (await db`SELECT step FROM strict_journal WHERE id = ${m.journalId}`)[0];
      expect(sets.step).toBe("exercise_sets");

      process.env.H2G_STRICT_AUTOMATIC = "enabled-by-owner";
      try {
        await setStart(null);
        for (const t of ["batch", "cron", "webhook"] as const) expect((await live(t)).reason, t).toBe(STRICT_START_DATE_REQUIRED);
        await setStart("2026-02-01");
        // Without the owner's automatic enable, "Sync all" stays off: single manual syncs only (audit D1).
        delete process.env.H2G_STRICT_AUTOMATIC;
        const putsBefore = puts();
        expect(await live("batch")).toMatchObject({ status: "blocked", reason: STRICT_BATCH_AUTOMATIC_REQUIRED, writes: 0 });
        expect(puts()).toBe(putsBefore);
        process.env.H2G_STRICT_AUTOMATIC = "enabled-by-owner";
        const allowed = await live("batch");
        expect([STRICT_FIRST_SYNC_REQUIRED, STRICT_START_DATE_REQUIRED]).not.toContain(allowed.reason);
        expect(allowed.writes).toBe(0); // the one workout is already merged
        delete process.env.H2G_STRICT_AUTOMATIC;
        // Without the owner's flag a cron run keeps the engine's own refusal.
        expect((await live("cron")).reason).toMatch(/owner activates/);
      } finally {
        delete process.env.H2G_STRICT_AUTOMATIC;
        await setStart(null);
      }

      const writesBefore = puts();
      const e1 = await strictEvidence(sql, m.journalId, async () => client);
      type Evidence = { bundle: { verdict: { ok: boolean; expected: string } }; bundleSha256: string };
      expect((e1 as Evidence).bundle.verdict).toMatchObject({ ok: true, expected: "merged" });
      expect((e1 as Evidence).bundleSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(puts()).toBe(writesBefore); // evidence reads only

      const r = await strictRestore(sql, { journalId: m.journalId, source: "original", confirm: true }, async () => client, { verifyDelayMs: 0, rateLimit: FAST });
      // Audit H-05: the lists no longer call this workout merged.
      expect([...(await restoredWorkoutIds(sql))]).toEqual([m.hevyId]);
      expect(r.status).toBe("restored");
      const e2 = await strictEvidence(sql, m.journalId, async () => client);
      expect((e2 as Evidence).bundle.verdict).toMatchObject({ ok: true, expected: "original" });
      expect(server.activity.sets).toEqual([]);
      expect(server.activity.description).toBe("my own note");
      // The restored merge no longer counts: batch and automatic runs are locked again.
      const after = await strictStatus(sql);
      expect(after.firstSyncVerified).toBe(false);
      expect(after.recentMerges).toEqual([expect.objectContaining({ journalId: m.journalId, restoredToOriginal: true })]);
      expect((await live("batch")).reason).toBe(STRICT_FIRST_SYNC_REQUIRED);
    });

    it("evidence is NOT OK when Garmin no longer holds the merge, or cannot be read", async () => {
      expect((await run(false)).status).toBe("synced");
      const { journalId } = (await strictStatus(sql)).recentMerges[0];
      type Evidence = { bundle: { verdict: { ok: boolean; checks: Record<string, string>; readError: string | null } } };
      // Someone edited the sets on Garmin after the merge.
      server.activity.sets = [];
      const changed = (await strictEvidence(sql, journalId, async () => client)) as Evidence;
      expect(changed.bundle.verdict.ok).toBe(false);
      expect(changed.bundle.verdict.checks.setsAgainstIntended).toBe("failed");
      // Garmin cannot be read: no verdict without the fresh read.
      const unreadable = (await strictEvidence(sql, journalId, async () => {
        throw new Error("Garmin unavailable");
      })) as Evidence;
      expect(unreadable.bundle.verdict.ok).toBe(false);
      expect(unreadable.bundle.verdict.readError).toMatch(/Garmin unavailable/);
    });

    it("a failed name/description write is not a merge: not listed, nothing unlocked", async () => {
      server.behaviour.ignoreMetadata = true;
      const r = await run(false);
      server.behaviour.ignoreMetadata = false;
      expect(["failed", "needs_review"]).toContain(r.status);
      expect((await db`SELECT state FROM strict_bindings WHERE hevy_id = ${workout.id}`)[0].state).not.toBe("verified");
      const st = await strictStatus(sql);
      expect(st.recentMerges).toEqual([]);
      expect(st.firstSyncVerified).toBe(false);
    });

    it("a merge rolled back to the pre-write state is a review case, not a recent merge", async () => {
      expect((await run(false)).status).toBe("synced");
      const { journalId } = (await strictStatus(sql)).recentMerges[0];
      const r = await strictRestore(sql, { journalId, source: "pre_write", confirm: true }, async () => client, { verifyDelayMs: 0, rateLimit: FAST });
      expect(r.status).toBe("restored");
      expect((await db`SELECT state FROM strict_bindings WHERE hevy_id = ${workout.id}`)[0].state).toBe("needs_review");
      const st = await strictStatus(sql);
      expect(st.recentMerges).toEqual([]);
      expect(st.reviewBindings.map((b) => b.hevyId)).toContain(workout.id);
      expect(st.firstSyncVerified).toBe(false);
      // Undone either way: the lists call it restored (audit H-05).
      expect([...(await restoredWorkoutIds(sql))]).toEqual([workout.id]);
      // The panel names the workout and its start, also without a ledger row (audit H-09).
      await db`DELETE FROM synced_workouts WHERE hevy_id = ${workout.id}`;
      await db`UPDATE strict_journal SET intended = intended - 'activityName'`;
      const [review] = (await strictStatus(sql)).reviewBindings;
      expect([review.title, review.startTime]).toEqual([workout.title, workout.start_time]);
    });

    it("the pages call an undone merge restored, do not count it, and offer only a heart rate that is there", async () => {
      expect((await run(false)).status).toBe("synced");
      vi.doMock("./db", () => ({ getDb: () => sql }));
      const pages = await Promise.all([import("../app/dashboard/page"), import("../app/history/page"), import("../app/workouts/page")]);
      const read = async () => (await Promise.all(pages.map(async (p) => renderToStaticMarkup(await p.default())))).map((h) => h.replace(/<[^>]+>/g, "|"));
      const onGarmin = (html: string) => /On Garmin\|+(\d+)\|/.exec(html)?.[1];

      let [dash, history, workouts] = await read();
      expect(onGarmin(dash)).toBe("1");
      for (const page of [dash, history, workouts]) expect(page).not.toContain("Restored");
      expect(workouts).not.toContain(training.en.showHr);

      await db`INSERT INTO hr_cache (hevy_id, data) VALUES (${workout.id}, '[]')`;
      const { journalId } = (await strictStatus(sql)).recentMerges[0];
      expect((await strictRestore(sql, { journalId, source: "original", confirm: true }, async () => client, { verifyDelayMs: 0, rateLimit: FAST })).status).toBe("restored");
      [dash, history, workouts] = await read();
      await db`DELETE FROM hr_cache WHERE hevy_id = ${workout.id}`;
      expect(onGarmin(dash)).toBe("0");
      for (const page of [dash, history, workouts]) expect(page).toContain("Restored");
      expect(workouts).toContain(training.en.showHr);
      expect(history).toContain(training.en.resolved(0));
      expect(history).toContain(training.en.restoredCount(1));

      // The list and its heading count the same rows, also when the restored workout has none.
      await db`DELETE FROM synced_workouts WHERE hevy_id = ${workout.id}`;
      [, history] = await read();
      expect(history).toContain(training.en.resolved(0));
      expect(history).not.toContain(training.en.restoredCount(1));
    });

    /** The dashboard's two ways to ask for the next workout, on the engine's real answer. */
    const ask = async () => {
      const { result, passedOver } = await runStrictNext(sql, { dryRun: true, trigger: "manual", fetchWorkouts: async () => [workout] as never, garminClientFactory: async () => client, timing: { verifyDelayMs: 0, rateLimit: FAST } });
      const answer = JSON.parse(JSON.stringify({ ...strictView(result), passedOver: passedOver.map((r) => strictView(r)) }));
      return { result, state: stepLoop({ ...initialLoopState }, { httpStatus: 200, result: answer }).state, preview: strictPreview(answer, passedOver.length, "en") };
    };

    it("with everything merged, live sync and batch preview say so", async () => {
      expect((await run(false)).status).toBe("synced");
      const { result, state, preview } = await ask();
      expect(result.status).toBe("none");
      expect(result.reason).toBeTruthy(); // the clean end names a reason, which must not read as unfinished
      expect([state.done, state.stop, state.message]).toEqual([true, null, "All caught up."]);
      expect(preview).toBe(dashboard.en.nothingToSync);
      // Nor does the list on Workouts count the merged one as needing a person (audit N37).
      expect((await strictStatus(sql)).bindings).toMatchObject({ verified: 1 });
      expect(await strictNeedPerson(sql)).toBe(0);
    });

    it.each(["refused by Garmin", "undone"])("a workout %s is not \"all caught up\": both name it", async (how) => {
      if (how === "undone") {
        expect((await run(false)).status).toBe("synced");
        const { journalId } = (await strictStatus(sql)).recentMerges[0];
        expect((await strictRestore(sql, { journalId, source: "original", confirm: true }, async () => client, { verifyDelayMs: 0, rateLimit: FAST })).status).toBe("restored");
      } else {
        server.behaviour.refuseSets = true;
        expect((await run(false)).status).toBe("failed");
      }
      const listed = (await strictStatus(sql)).reviewBindings.length;
      expect(listed).toBe(1);
      expect(await strictNeedPerson(sql)).toBe(listed);
      const { state, preview } = await ask();
      expect(state.stop).toMatchObject({ kind: "passed_over", needPerson: listed });
      expect(state.message).toBeNull();
      expect(preview).toBe(`${dashboard.en.loopStop.passed_over} ${dashboard.en.needPerson(1, "1")}`);
    });

    it("a live manual sync names its workout and confirms its preview's plan, or nothing happens", async () => {
      const untargeted = await runStrictSync(sql, { dryRun: false, trigger: "manual", fetchWorkouts: async () => [workout] as never, garminClientFactory: async () => client, timing: { verifyDelayMs: 0, rateLimit: FAST } });
      expect(untargeted).toMatchObject({ status: "blocked", reason: STRICT_MANUAL_TARGET_REQUIRED, writes: 0 });
      expect(await once(false)).toMatchObject({ status: "blocked", reason: STRICT_MANUAL_PLAN_REQUIRED, writes: 0 });
      expect(await once(false, "not-a-plan-hash")).toMatchObject({ status: "blocked", reason: STRICT_MANUAL_PLAN_REQUIRED, writes: 0 });
      expect(server.requests).toEqual([]); // refused before any IO
      // Any live run that names a workout or resyncs needs the plan, whatever its trigger (audit R2).
      for (const t of ["batch", "cron", "webhook"] as const) {
        const r = await runStrictSync(sql, { dryRun: false, trigger: t, targetHevyId: workout.id, resync: true, fetchWorkouts: async () => [workout] as never, garminClientFactory: async () => client, timing: { verifyDelayMs: 0, rateLimit: FAST } });
        expect(r, t).toMatchObject({ status: "blocked", reason: STRICT_MANUAL_PLAN_REQUIRED, writes: 0 });
      }
      expect(server.requests).toEqual([]);
      const other = await once(false, "0".repeat(64));
      expect(other.status).toBe("blocked");
      expect(other.reason).toMatch(/plan differs from the previewed one/);
      expect(server.requests.filter((q) => q.method === "PUT")).toEqual([]);
      expect((await run(false)).status).toBe("synced");
    });

    type Verdict = { bundle: { verdict: { ok: boolean; expected: string; checks: Record<string, string> } } };
    const setsJournal = async () => String((await db`SELECT id FROM strict_journal WHERE step = 'exercise_sets' AND hevy_id = ${workout.id} ORDER BY id LIMIT 1`)[0].id);

    it("evidence: a failed name/description write is a review case, NOT OK (audit M2, ignoreMetadata)", async () => {
      server.behaviour.ignoreMetadata = true;
      await run(false);
      server.behaviour.ignoreMetadata = false;
      const ev = (await strictEvidence(sql, await setsJournal(), async () => client)) as Verdict;
      expect(ev.bundle.verdict).toMatchObject({ ok: false, expected: "review" });
    });

    it("evidence: a newer resync whose outcome is uncertain is not judged against the older verified merge (audit M2)", async () => {
      expect((await run(false)).status).toBe("synced");
      const first = await setsJournal();
      const edited = { ...workout, updated_at: "2026-02-02T20:00:00Z", exercises: [...workout.exercises, { title: "Plank", sets: [{ type: "normal", duration_seconds: 90 }] }] };
      const resync = (dryRun: boolean, expectPlanSha256?: string) =>
        runStrictSync(sql, {
          dryRun,
          trigger: "manual",
          targetHevyId: workout.id,
          resync: true,
          fetchWorkouts: async () => [edited] as never,
          garminClientFactory: async () => client,
          timing: { verifyDelayMs: 0, rateLimit: FAST },
          ...(expectPlanSha256 ? { expectPlanSha256 } : {}),
        });
      const plan = (await resync(true)).plan?.planSha256;
      expect(plan).toMatch(/^[0-9a-f]{64}$/);
      // The resync's PUT lands, its response is lost and the read-back fails.
      let sent = false;
      globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
        const u = String(input);
        if (u.endsWith("/exerciseSets") && init?.method === "POST") {
          await server.fetchImpl(input, init);
          sent = true;
          throw new Error("socket hang up");
        }
        if (sent && u.endsWith("/exerciseSets")) throw new Error("process killed before read-back");
        return server.fetchImpl(input, init);
      }) as typeof fetch;
      ensureStrictFirewall();
      expect((await resync(false, plan)).status).toBe("uncertain");
      globalThis.fetch = server.fetchImpl as typeof fetch;
      ensureStrictFirewall();
      const ev = (await strictEvidence(sql, first, async () => client)) as Verdict & { bundle: { verdict: { unsettled: Array<{ phase: string }> } } };
      expect(ev.bundle.verdict).toMatchObject({ ok: false, expected: "review" });
      expect(ev.bundle.verdict.unsettled.map((u) => u.phase)).toContain("uncertain");
    });

    it("evidence: a comparison that could not run is never a pass (Garmin answers without sets)", async () => {
      expect((await run(false)).status).toBe("synced");
      const noSets = { ...client, connectapi: async (p: string) => (p.endsWith("/exerciseSets") ? null : (client as unknown as { connectapi: (q: string) => Promise<unknown> }).connectapi(p)) } as unknown as GarminClient;
      const ev = (await strictEvidence(sql, await setsJournal(), async () => noSets)) as Verdict;
      expect(ev.bundle.verdict.ok).toBe(false);
      expect(Object.values(ev.bundle.verdict.checks)).toContain("not_compared");
    });

    const insertRestore = async (phase: string) => {
      const intended = { activityId: 424242, exerciseSets: [] };
      const backupId = (await db`SELECT id FROM strict_backups WHERE garmin_activity_id = 424242 AND kind = 'original'`)[0].id;
      await db`INSERT INTO strict_journal (hevy_id, garmin_activity_id, step, phase, owner, intended_sha256, intended, backup_id, detail)
               VALUES (${workout.id}, 424242, 'restore', ${phase}, 'test', ${sha256Canonical(intended)}, ${db.json(intended)}, ${backupId}, ${db.json({ source: "original" })})`;
    };
    type Noted = { bundle: { verdict: { ok: boolean; expected: string; notes: string[]; unsettled: unknown[] } } };

    it.each(["aborted", "not_applied"])("evidence: a later restore that wrote nothing (%s) leaves the intact merge OK, with a note (audit R1)", async (phase) => {
      expect((await run(false)).status).toBe("synced");
      const id = await setsJournal();
      await insertRestore(phase);
      const ev = (await strictEvidence(sql, id, async () => client)) as Noted;
      expect(ev.bundle.verdict).toMatchObject({ ok: true, expected: "merged", unsettled: [] });
      expect(ev.bundle.verdict.notes.join(" ")).toMatch(/restore was attempted and not applied/);
    });

    it.each(["put_sent", "uncertain"])("evidence: a later restore that is still open (%s) makes it a review case (audit M2/R1)", async (phase) => {
      expect((await run(false)).status).toBe("synced");
      const id = await setsJournal();
      await insertRestore(phase);
      const ev = (await strictEvidence(sql, id, async () => client)) as Noted;
      expect(ev.bundle.verdict).toMatchObject({ ok: false, expected: "review" });
    });

    it("evidence: a restore that wrote nothing on a binding no longer verified stays a review case", async () => {
      expect((await run(false)).status).toBe("synced");
      const id = await setsJournal();
      await insertRestore("aborted");
      await db`UPDATE strict_bindings SET state = 'needs_review' WHERE hevy_id = ${workout.id}`;
      const ev = (await strictEvidence(sql, id, async () => client)) as Noted;
      expect(ev.bundle.verdict).toMatchObject({ ok: false, expected: "review" });
    });

    it("evidence: a merge whose binding is no longer verified is a review case (audit M2)", async () => {
      expect((await run(false)).status).toBe("synced");
      await db`UPDATE strict_bindings SET state = 'needs_review' WHERE hevy_id = ${workout.id}`;
      const ev = (await strictEvidence(sql, await setsJournal(), async () => client)) as Verdict;
      expect(ev.bundle.verdict).toMatchObject({ ok: false, expected: "review" });
    });

    it("evidence: a name changed on Garmin after the merge is NOT OK (the name/description check always runs)", async () => {
      expect((await run(false)).status).toBe("synced");
      server.activity.activityName = "Renamed on the watch";
      const ev = (await strictEvidence(sql, await setsJournal(), async () => client)) as Verdict;
      expect(ev.bundle.verdict.ok).toBe(false);
      expect(ev.bundle.verdict.checks.metadataAgainstIntended).toBe("failed");
    });

    it("evidence: restoring an activity that had no description is OK (original) (audit L2)", async () => {
      server.activity.description = null as unknown as string;
      expect((await run(false)).status).toBe("synced");
      const id = await setsJournal();
      const r = await strictRestore(sql, { journalId: id, source: "original", confirm: true }, async () => client, { verifyDelayMs: 0, rateLimit: FAST });
      expect(r.status).toBe("restored");
      const ev = (await strictEvidence(sql, id, async () => client)) as Verdict;
      expect(ev.bundle.verdict).toMatchObject({ ok: true, expected: "original" });
    });

    it("evidence of an unknown journal entry is refused without a Garmin call", async () => {
      expect(await strictEvidence(sql, "no-such-journal", async () => client)).toEqual({ refused: "no such journal entry" });
      expect(server.requests).toEqual([]);
    });
  });
});
