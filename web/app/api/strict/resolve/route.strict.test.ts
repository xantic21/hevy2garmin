/**
 * POST /api/strict/resolve: close a reviewed journal entry with a note. Local
 * only, but closing an entry is what lets the stop switch lift, so it is a
 * signed-in operator action with a required note.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ resolve: vi.fn(), sql: { tag: "synthetic-sql" } }));
vi.mock("@/lib/db", () => ({ getDb: () => Object.assign(async () => [], h.sql) }));
vi.mock("@/lib/strict-sync", async (orig) => ({ ...(await orig<object>()), strictResolve: h.resolve }));
vi.mock("next/headers", async () => {
  const { cookieJar } = await import("@/lib/test-strict-route");
  return { cookies: async () => ({ get: (n: string) => (n === "h2g_session" && cookieJar.value ? { value: cookieJar.value } : undefined) }) };
});

import { POST } from "./route";
import { cookieJar, legacyMode, operatorPost, resetOperatorEnv, signIn } from "@/lib/test-strict-route";

const resolve = (body: unknown, headers?: Record<string, string>) => POST(operatorPost("/api/strict/resolve", body, headers));

beforeEach(async () => {
  vi.resetAllMocks();
  resetOperatorEnv();
  h.resolve.mockResolvedValue(true);
  await signIn();
});

describe("POST /api/strict/resolve", () => {
  it("refuses an unauthenticated request and never closes anything", async () => {
    cookieJar.value = undefined;
    expect((await resolve({ journalId: "j1", note: "checked on Garmin" })).status).toBe(401);
    expect(h.resolve).not.toHaveBeenCalled();
  });

  it("refuses another origin, a non-JSON body and broken JSON", async () => {
    expect((await resolve({ journalId: "j1", note: "n" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await resolve("journalId=j1", { "content-type": "application/x-www-form-urlencoded" })).status).toBe(415);
    expect((await resolve("{]")).status).toBe(400);
    expect(h.resolve).not.toHaveBeenCalled();
  });

  it.each([[{ note: "checked" }], [{ journalId: "j1" }], [{ journalId: "j1", note: "   " }], [{ journalId: "j1", note: 5 }], [{ journalId: null, note: "x" }]])(
    "rejects a missing journal id or note (%j)",
    async (body) => {
      expect(await (await resolve(body)).json()).toEqual({ ok: true, resolved: false, reason: "journalId and a note are required" });
      expect(h.resolve).not.toHaveBeenCalled();
    },
  );

  it("closes the named entry with the trimmed note", async () => {
    expect(await (await resolve({ journalId: "j1", note: "  checked on Garmin  " })).json()).toEqual({ ok: true, resolved: true });
    expect(h.resolve).toHaveBeenCalledWith(expect.objectContaining({ tag: "synthetic-sql" }), "j1", "checked on Garmin");
  });

  it("does not exist outside strict mode (409)", async () => {
    legacyMode();
    expect((await resolve({ journalId: "j1", note: "n" })).status).toBe(409);
    expect(h.resolve).not.toHaveBeenCalled();
  });
});
