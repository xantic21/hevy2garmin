/**
 * IIOA-HEVY2GARMIN-01: every authorised automatic run (cron, webhook) leaves one
 * sync_log row and one log line: a fixed outcome category and three counts, never
 * workout data. Before this, a run that merged nothing left no trace once the
 * platform's runtime logs had expired (first scheduled run, 30.11.2026).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StrictSyncResult } from "hevy2garmin";

const run = vi.fn();
const inserts: Array<{ text: string; values: unknown[] }> = [];
let failInsert = false;
const sql = Object.assign(
  vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?");
    if (failInsert && text.includes("INSERT INTO sync_log")) throw new Error("db down");
    inserts.push({ text, values });
    return [];
  }),
  { json: (v: unknown) => v },
);
const getDb = vi.fn(() => sql);
vi.mock("./db", () => ({ getDb: () => getDb() }));
vi.mock("./strict-sync", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runStrictSync: (...a: unknown[]) => run(...a),
}));

import { automaticOutcome, automaticTally, strictAutomaticRoute } from "./strict-routes";

// A workout fixture whose identifying values must never reach the record or the log.
const SECRET = { hevyId: "hevy-secret-123", title: "Secret Leg Day", activityId: 987654321 };
const result = (status: StrictSyncResult["status"], reason: string | null = null) => ({
  status, reason, trigger: "cron", dryRun: false, ...SECRET, journalIds: [], writes: 0, plan: null, issues: [],
});
const call = (trigger: "cron" | "webhook" = "cron", bearer = "s3cret-cron") =>
  strictAutomaticRoute(new Request(`http://h/api/cron/${trigger === "cron" ? "sync" : "webhook"}`, { headers: { authorization: `Bearer ${bearer}` } }), trigger);
const syncLogRows = () => inserts.filter((i) => i.text.includes("INSERT INTO sync_log")).map((i) => i.values);

let info: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  run.mockReset();
  getDb.mockClear();
  inserts.length = 0;
  failInsert = false;
  process.env.CRON_SECRET = "s3cret-cron";
  info = vi.spyOn(console, "info").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  delete process.env.CRON_SECRET;
  info.mockRestore();
  error.mockRestore();
});

describe("automatic run record: one sync_log row per authorised run", () => {
  it.each([
    ["synced", 200, [1, 0, 0, "cron · merged"]],
    ["already_synced", 200, [0, 0, 0, "cron · nothing to do"]],
    ["none", 200, [0, 0, 0, "cron · nothing to do"]],
    ["blocked", 200, [0, 0, 0, "cron · refused"]],
    ["failed", 200, [0, 0, 1, "cron · failed"]],
    ["uncertain", 200, [0, 0, 1, "cron · failed"]],
  ] as const)("engine status %s → HTTP %i and the row %j", async (status, http, row) => {
    run.mockResolvedValue(result(status, status === "blocked" ? "strict writes are frozen: stopped from the dashboard" : null));
    const res = await call();
    expect(res.status).toBe(http);
    expect(syncLogRows()).toEqual([row]);
  });

  it("the go-live lock (423) is recorded as locked", async () => {
    run.mockResolvedValue(result("blocked", "automatic strict sync is off until the owner activates it"));
    const res = await call();
    expect(res.status).toBe(423);
    expect(syncLogRows()).toEqual([[0, 0, 0, "cron · locked"]]);
  });

  it("workouts passed over count as skipped; a final waiting or needs-review workout too", async () => {
    run.mockResolvedValueOnce({ ...result("pending"), hevyId: "a" }).mockResolvedValueOnce({ ...result("needs_review"), hevyId: "b" }).mockResolvedValueOnce(result("synced"));
    await call();
    expect(syncLogRows()).toEqual([[1, 2, 0, "cron · merged"]]);
  });

  it.each([
    ["pending", "cron · waiting"],
    ["needs_review", "cron · needs review"],
  ] as const)("a final %s result (no further candidate) counts itself as skipped too", async (status, label) => {
    // A result without a workout id ends the candidate loop, so it is the final answer.
    run.mockResolvedValueOnce({ ...result("pending"), hevyId: "a" }).mockResolvedValueOnce({ ...result(status, "x"), hevyId: null });
    await call();
    expect(syncLogRows()).toEqual([[0, 2, 0, label]]);
  });

  it("an engine exception (500) is recorded as failed", async () => {
    run.mockRejectedValue(new Error("boom"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(syncLogRows()).toEqual([[0, 0, 1, "cron · failed"]]);
  });

  it("the webhook is recorded under its own trigger", async () => {
    run.mockResolvedValue(result("synced"));
    await call("webhook");
    expect(syncLogRows()).toEqual([[1, 0, 0, "webhook · merged"]]);
  });

  it("a wrong bearer or a missing secret records nothing and never opens the database", async () => {
    expect((await call("cron", "nope")).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await call()).status).toBe(503);
    expect(getDb).not.toHaveBeenCalled();
    expect(syncLogRows()).toEqual([]);
    expect(info).not.toHaveBeenCalled();
  });

  it("a failed record never changes the answer", async () => {
    failInsert = true;
    run.mockResolvedValue(result("synced"));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
    expect(error).toHaveBeenCalledWith("[strict] automatic run: sync_log row not written (trigger=cron)");
  });
});

describe("automatic run record: no workout data", () => {
  it("neither the row nor the log line carries a workout id, title or activity", async () => {
    run.mockResolvedValue(result("synced"));
    await call();
    const written = JSON.stringify([syncLogRows(), info.mock.calls, error.mock.calls]);
    for (const value of Object.values(SECRET)) expect(written).not.toContain(String(value));
    expect(info).toHaveBeenCalledWith('[strict] automatic run: trigger=cron outcome="merged" synced=1 skipped=0 failed=0');
  });

  it("no log line or row carries CRON_SECRET, the bearer or the engine's reason, on any path", async () => {
    const reason = "reason-with-private-detail-42";
    for (const [status, why] of [["blocked", reason], ["failed", reason], ["blocked", "automatic strict sync is off until the owner activates it"]] as const) {
      run.mockResolvedValueOnce(result(status, why));
      await call();
    }
    run.mockRejectedValueOnce(new Error(reason));
    await call();
    failInsert = true;
    run.mockResolvedValueOnce(result("failed", reason));
    await call();
    const logged = JSON.stringify([info.mock.calls, error.mock.calls, syncLogRows()]);
    for (const secret of ["s3cret-cron", "Bearer s3cret-cron", reason, "owner activates"]) expect(logged).not.toContain(secret);
    expect(info).toHaveBeenCalledTimes(5);
  });
});

describe("automatic run record: the category map", () => {
  it("maps every engine status, and anything else to unknown (counted as failed)", () => {
    expect(["dry_run", "synced", "already_synced", "none", "pending", "needs_review", "blocked", "failed", "uncertain"].map(automaticOutcome))
      .toEqual(["unknown", "merged", "nothing to do", "nothing to do", "waiting", "needs review", "refused", "failed", "failed"]);
    for (const odd of ["", "bogus", "constructor", "__proto__", "toString"]) expect(automaticOutcome(odd)).toBe("unknown");
    expect(automaticTally("unknown", 0)).toEqual({ synced: 0, skipped: 0, failed: 1 });
    expect(automaticTally("locked", 3)).toEqual({ synced: 0, skipped: 3, failed: 0 });
  });
});
