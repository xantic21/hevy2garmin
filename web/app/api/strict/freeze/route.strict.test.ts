/**
 * POST /api/strict/freeze: the stop switch. Engaging it is always allowed to a
 * signed-in operator; lifting it needs the exact phrase UNFREEZE and no open
 * journal entry, because lifting re-enables live writes to Garmin.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ setFrozen: vi.fn(), status: vi.fn(), sql: { tag: "synthetic-sql" } }));
vi.mock("@/lib/db", () => ({ getDb: () => Object.assign(async () => [], h.sql) }));
vi.mock("@/lib/strict-sync", async (orig) => ({ ...(await orig<object>()), strictSetFrozen: h.setFrozen, strictStatus: h.status }));
vi.mock("next/headers", async () => {
  const { cookieJar } = await import("@/lib/test-strict-route");
  return { cookies: async () => ({ get: (n: string) => (n === "h2g_session" && cookieJar.value ? { value: cookieJar.value } : undefined) }) };
});

import { POST } from "./route";
import { legacyMode, operatorPost, resetOperatorEnv, signIn } from "@/lib/test-strict-route";

const freeze = (body: unknown, headers?: Record<string, string>) => POST(operatorPost("/api/strict/freeze", body, headers));
const journal = (phase: string, id = "j1") => ({ id, hevyId: "h1", activityId: 9, step: "exercise_sets", phase, updatedAt: "2026-12-01T00:00:00Z" });

beforeEach(async () => {
  vi.resetAllMocks();
  resetOperatorEnv();
  h.setFrozen.mockResolvedValue(undefined);
  h.status.mockResolvedValue({ openJournal: [] });
  await signIn();
});

describe("POST /api/strict/freeze", () => {
  it("refuses an unauthenticated request, to stop and to lift alike", async () => {
    const { cookieJar } = await import("@/lib/test-strict-route");
    cookieJar.value = undefined;
    for (const body of [{ frozen: false, confirm: "UNFREEZE" }, { frozen: true }]) {
      const res = await freeze(body);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ ok: false, error: "Unauthorized." });
    }
    cookieJar.value = "v2.1.0.00000000000000000000000000000000"; // a forged cookie is not a session
    expect((await freeze({ frozen: false, confirm: "UNFREEZE" })).status).toBe(401);
    expect(h.setFrozen).not.toHaveBeenCalled();
    expect(h.status).not.toHaveBeenCalled();
  });

  it("refuses another origin and a body that is not JSON, before anything is read", async () => {
    expect((await freeze({ frozen: false, confirm: "UNFREEZE" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await freeze("frozen=false", { "content-type": "text/plain" })).status).toBe(415);
    expect((await freeze("{not json")).status).toBe(400);
    expect(h.setFrozen).not.toHaveBeenCalled();
  });

  it.each(["unfreeze", "UNFREEZE ", " UNFREEZE", "", "RESTORE", null, true])("a wrong phrase (%j) keeps writes stopped", async (confirm) => {
    const res = await freeze({ frozen: false, confirm });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, frozen: true, reason: "confirm must be UNFREEZE" });
    expect(h.setFrozen).not.toHaveBeenCalled();
  });

  it("a missing phrase keeps writes stopped", async () => {
    expect(await (await freeze({ frozen: false })).json()).toMatchObject({ frozen: true, reason: "confirm must be UNFREEZE" });
    expect(h.setFrozen).not.toHaveBeenCalled();
  });

  it("an open journal entry refuses lifting the stop, even with the exact phrase", async () => {
    h.status.mockResolvedValue({ openJournal: [journal("put_sent")] });
    expect(await (await freeze({ frozen: false, confirm: "UNFREEZE" })).json()).toEqual({ ok: true, frozen: true, reason: "1 journal entry is still open" });
    h.status.mockResolvedValue({ openJournal: [journal("put_acknowledged"), journal("needs_review", "j2")] });
    expect(await (await freeze({ frozen: false, confirm: "UNFREEZE" })).json()).toMatchObject({ frozen: true, reason: "2 journal entries are still open" });
    expect(h.setFrozen).not.toHaveBeenCalled();
  });

  it("an entry only recorded as intent (nothing sent to Garmin) does not block", async () => {
    h.status.mockResolvedValue({ openJournal: [journal("intent")] });
    expect(await (await freeze({ frozen: false, confirm: "UNFREEZE" })).json()).toEqual({ ok: true, frozen: false });
    expect(h.setFrozen).toHaveBeenCalledWith(expect.anything(), false, null);
  });

  it("the exact phrase UNFREEZE lifts it", async () => {
    const res = await freeze({ frozen: false, confirm: "UNFREEZE" });
    expect(await res.json()).toEqual({ ok: true, frozen: false });
    expect(h.setFrozen).toHaveBeenCalledTimes(1);
    expect(h.setFrozen).toHaveBeenCalledWith(expect.objectContaining({ tag: "synthetic-sql" }), false, null);
  });

  it("engaging the stop needs no phrase and keeps the reason", async () => {
    expect(await (await freeze({ frozen: true, reason: "  checking an activity  " })).json()).toEqual({ ok: true, frozen: true });
    expect(h.setFrozen).toHaveBeenCalledWith(expect.anything(), true, "checking an activity");
    await freeze({ frozen: true });
    expect(h.setFrozen).toHaveBeenLastCalledWith(expect.anything(), true, "stopped by the operator");
  });

  it.each([undefined, "false", 0, null])("anything but true or false (%j) changes nothing", async (frozen) => {
    expect(await (await freeze({ frozen, confirm: "UNFREEZE" })).json()).toEqual({ ok: true, frozen: null, reason: "frozen must be true or false" });
    expect(h.setFrozen).not.toHaveBeenCalled();
  });

  it("does not exist outside strict mode (409)", async () => {
    legacyMode();
    expect((await freeze({ frozen: false, confirm: "UNFREEZE" })).status).toBe(409);
    expect(h.setFrozen).not.toHaveBeenCalled();
  });
});
