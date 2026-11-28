/**
 * Strict in-place merge, end to end in the dashboard's own runtime:
 * the real routes' strict engine binding, real Postgres (schema bootstrap,
 * ledgers, insert-only backups), the real network firewall on the process
 * fetch, and a Garmin Connect simulated at the HTTP level. Hevy is a fixture.
 *
 * Synthetic data only. Runs with TEST_DATABASE_URL (CI: the empty-database
 * job's Postgres); skipped otherwise.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { deleteActivity, StrictModeViolation, uploadFit } from "hevy2garmin";
import type { GarminClient } from "garmin-auth";
import { SCHEMA_STATEMENTS } from "./schema";
import type { Sql } from "./pending-store";
import { createScratchDatabase } from "./test-scratch-db";
import { ensureStrictFirewall, runStrictSync, strictReconcile, strictRestore, strictStatus, STRICT_START_DATE_REQUIRED } from "./strict-sync";
import { strictEvidence } from "./strict-evidence";
import { STRICT_FIRST_SYNC_REQUIRED } from "hevy2garmin";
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
  const behaviour = { dropNames: false };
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
      const sent = (JSON.parse(String(init?.body)) as { exerciseSets: Array<Record<string, unknown>> }).exerciseSets;
      activity.sets = behaviour.dropNames
        ? sent.map((x) => ({ ...x, exercises: ((x.exercises as Array<Record<string, unknown>>) ?? []).map((e) => ({ ...e, name: null })) }))
        : sent;
      return new Response(null, { status: 204 });
    }
    if (u.pathname === `/activity-service/activity/${activity.activityId}` && effective === "PUT") {
      const b = JSON.parse(String(init?.body)) as { activityName?: string; description?: string };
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

  const run = (dryRun: boolean) =>
    runStrictSync(sql, {
      dryRun,
      trigger: "manual",
      targetHevyId: workout.id,
      fetchWorkouts: async () => [workout] as never,
      garminClientFactory: async () => client,
      timing: { verifyDelayMs: 0, rateLimit: FAST },
    });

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

    // Repeated: nothing more is written.
    expect((await run(false)).status).toBe("already_synced");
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
      expect((await strictStatus(sql)).control.frozen).toBe(true);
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

    it("batch and automatic runs wait for a start date and a verified manual sync; Garmin is never touched", async () => {
      process.env.H2G_STRICT_AUTOMATIC = "enabled-by-owner";
      try {
        await db`DELETE FROM app_cache WHERE key = 'sync_window'`;
        for (const t of ["batch", "cron", "webhook"] as const) {
          const r = await live(t);
          expect(r.status, t).toBe("blocked");
          expect(r.reason, t).toBe(STRICT_START_DATE_REQUIRED);
        }
        await db`INSERT INTO app_cache (key, value) VALUES ('sync_window', ${db.json({ start_date: "2026-02-01" })}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
        for (const t of ["batch", "cron", "webhook"] as const) {
          const r = await live(t);
          expect(r.status, t).toBe("blocked");
          expect(r.reason, t).toBe(STRICT_FIRST_SYNC_REQUIRED);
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
        await db`DELETE FROM app_cache WHERE key = 'sync_window'`;
      }
    });

    it("after the manual merge: listed with its sets journal, evidence OK (merged), restore original, evidence OK (original)", async () => {
      expect((await run(false)).status).toBe("synced");
      const st = await strictStatus(sql);
      expect(st.firstSyncVerified).toBe(true);
      expect(st.recentMerges).toHaveLength(1);
      const m = st.recentMerges[0];
      expect(m).toMatchObject({ hevyId: workout.id, activityId: 424242, restoredToOriginal: false });
      const sets = (await db`SELECT step FROM strict_journal WHERE id = ${m.journalId}`)[0];
      expect(sets.step).toBe("exercise_sets");

      const writesBefore = puts();
      const e1 = await strictEvidence(sql, m.journalId, async () => client);
      type Evidence = { bundle: { verdict: { ok: boolean; expected: string } }; bundleSha256: string };
      expect((e1 as Evidence).bundle.verdict).toMatchObject({ ok: true, expected: "merged" });
      expect((e1 as Evidence).bundleSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(puts()).toBe(writesBefore); // evidence reads only

      const r = await strictRestore(sql, { journalId: m.journalId, source: "original", confirm: true }, async () => client, { verifyDelayMs: 0, rateLimit: FAST });
      expect(r.status).toBe("restored");
      const e2 = await strictEvidence(sql, m.journalId, async () => client);
      expect((e2 as Evidence).bundle.verdict).toMatchObject({ ok: true, expected: "original" });
      expect(server.activity.sets).toEqual([]);
      expect(server.activity.description).toBe("my own note");
      const after = await strictStatus(sql);
      expect(after.recentMerges[0]?.restoredToOriginal ?? true).toBe(true);
    });

    it("evidence of an unknown journal entry is refused without a Garmin call", async () => {
      expect(await strictEvidence(sql, "no-such-journal", async () => client)).toEqual({ refused: "no such journal entry" });
      expect(server.requests).toEqual([]);
    });
  });
});
