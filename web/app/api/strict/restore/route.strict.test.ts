/**
 * POST /api/strict/restore: the controlled recovery, a real write to Garmin.
 * Signed-in operator only; the confirmation must name the exact journal entry,
 * so a replayed or mistyped request cannot restore another one.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ restore: vi.fn(), dbDown: false, sql: { tag: "synthetic-sql" } }));
vi.mock("@/lib/db", () => ({
  getDb: () => {
    if (h.dbDown) throw new Error("synthetic outage");
    return Object.assign(async () => [], h.sql);
  },
}));
vi.mock("@/lib/strict-sync", async (orig) => ({ ...(await orig<object>()), strictRestore: h.restore }));
vi.mock("next/headers", async () => {
  const { cookieJar } = await import("@/lib/test-strict-route");
  return { cookies: async () => ({ get: (n: string) => (n === "h2g_session" && cookieJar.value ? { value: cookieJar.value } : undefined) }) };
});

import { POST } from "./route";
import { cookieJar, legacyMode, operatorPost, resetOperatorEnv, signIn } from "@/lib/test-strict-route";

const restore = (body: unknown, headers?: Record<string, string>) => POST(operatorPost("/api/strict/restore", body, headers));

beforeEach(async () => {
  vi.resetAllMocks();
  h.dbDown = false;
  resetOperatorEnv();
  h.restore.mockResolvedValue({ status: "restored" });
  await signIn();
});

describe("POST /api/strict/restore", () => {
  it("refuses an unauthenticated request and never reaches the engine", async () => {
    cookieJar.value = undefined;
    const res = await restore({ journalId: "j1", source: "original", confirm: "RESTORE j1" });
    expect(res.status).toBe(401);
    expect(h.restore).not.toHaveBeenCalled();
  });

  it("refuses another origin, a non-JSON body and broken JSON", async () => {
    const ok = { journalId: "j1", source: "original", confirm: "RESTORE j1" };
    expect((await restore(ok, { origin: "https://evil.example" })).status).toBe(403);
    expect((await restore(JSON.stringify(ok), { "content-type": "text/plain" })).status).toBe(415);
    expect((await restore("{")).status).toBe(400);
    expect(h.restore).not.toHaveBeenCalled();
  });

  it.each([
    [{ source: "original", confirm: "RESTORE j1" }],
    [{ journalId: "  ", source: "original" }],
    [{ journalId: 7, source: "original" }],
    [{ journalId: "j1" }],
    [{ journalId: "j1", source: "both" }],
    [{ journalId: "j1", source: "ORIGINAL" }],
  ])("rejects a missing or invalid journal id or source (%j)", async (body) => {
    const res = await restore(body);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, result: { status: "refused", reason: "journalId and source are required" } });
    expect(h.restore).not.toHaveBeenCalled();
  });

  it.each([undefined, "", "RESTORE", "RESTORE j2", "restore j1", "RESTORE  j1", "RESTORE j1 "])(
    "a confirmation (%j) that does not name the entry exactly is passed on as not confirmed",
    async (confirm) => {
      await restore({ journalId: "j1", source: "pre_write", confirm });
      expect(h.restore).toHaveBeenCalledWith(expect.anything(), { journalId: "j1", source: "pre_write", confirm: false });
    },
  );

  it("the exact phrase confirms, for either source, and the engine's answer is returned", async () => {
    const res = await restore({ journalId: " j1 ", source: "original", confirm: "RESTORE j1" });
    expect(await res.json()).toEqual({ ok: true, result: { status: "restored" } });
    expect(h.restore).toHaveBeenCalledWith(expect.objectContaining({ tag: "synthetic-sql" }), { journalId: "j1", source: "original", confirm: true });
    await restore({ journalId: "j1", source: "pre_write", confirm: "RESTORE j1" });
    expect(h.restore).toHaveBeenLastCalledWith(expect.anything(), { journalId: "j1", source: "pre_write", confirm: true });
  });

  it("a database outage is a 503, an engine error a 500", async () => {
    h.dbDown = true;
    expect((await restore({ journalId: "j1", source: "original", confirm: "RESTORE j1" })).status).toBe(503);
    expect(h.restore).not.toHaveBeenCalled();
    h.dbDown = false;
    h.restore.mockRejectedValue(new Error("synthetic engine failure"));
    expect((await restore({ journalId: "j1", source: "original", confirm: "RESTORE j1" })).status).toBe(500);
  });

  it("does not exist outside strict mode (409)", async () => {
    legacyMode();
    expect((await restore({ journalId: "j1", source: "original", confirm: "RESTORE j1" })).status).toBe(409);
    expect(h.restore).not.toHaveBeenCalled();
  });
});
