/**
 * POST /api/strict/reconcile: read-back of one journal entry against Garmin.
 * Never writes, but it calls Garmin, so it is a signed-in operator action.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ reconcile: vi.fn(), dbDown: false, sql: { tag: "synthetic-sql" } }));
vi.mock("@/lib/db", () => ({
  getDb: () => {
    if (h.dbDown) throw new Error("synthetic outage");
    return Object.assign(async () => [], h.sql);
  },
}));
vi.mock("@/lib/strict-sync", async (orig) => ({ ...(await orig<object>()), strictReconcile: h.reconcile }));
vi.mock("next/headers", async () => {
  const { cookieJar } = await import("@/lib/test-strict-route");
  return { cookies: async () => ({ get: (n: string) => (n === "h2g_session" && cookieJar.value ? { value: cookieJar.value } : undefined) }) };
});

import { POST } from "./route";
import { cookieJar, legacyMode, operatorPost, resetOperatorEnv, signIn } from "@/lib/test-strict-route";

const reconcile = (body: unknown, headers?: Record<string, string>) => POST(operatorPost("/api/strict/reconcile", body, headers));

beforeEach(async () => {
  vi.resetAllMocks();
  h.dbDown = false;
  resetOperatorEnv();
  h.reconcile.mockResolvedValue({ status: "verified" });
  await signIn();
});

describe("POST /api/strict/reconcile", () => {
  it("refuses an unauthenticated request and never reaches the engine", async () => {
    cookieJar.value = undefined;
    expect((await reconcile({ journalId: "j1" })).status).toBe(401);
    expect(h.reconcile).not.toHaveBeenCalled();
  });

  it("refuses another origin, a non-JSON body and broken JSON", async () => {
    expect((await reconcile({ journalId: "j1" }, { origin: "http://localhost:9999" })).status).toBe(403);
    expect((await reconcile('{"journalId":"j1"}', { "content-type": "text/plain" })).status).toBe(415);
    expect((await reconcile("not json")).status).toBe(400);
    expect(h.reconcile).not.toHaveBeenCalled();
  });

  it.each([[{}], [{ journalId: "" }], [{ journalId: "   " }], [{ journalId: 42 }], [{ journalId: ["j1"] }]])(
    "rejects a missing or invalid journal id (%j)",
    async (body) => {
      expect(await (await reconcile(body)).json()).toEqual({ ok: true, result: { status: "refused", reason: "journalId is required" } });
      expect(h.reconcile).not.toHaveBeenCalled();
    },
  );

  it("reconciles the named entry (trimmed) and returns the engine's answer", async () => {
    expect(await (await reconcile({ journalId: " j1 " })).json()).toEqual({ ok: true, result: { status: "verified" } });
    expect(h.reconcile).toHaveBeenCalledWith(expect.objectContaining({ tag: "synthetic-sql" }), "j1");
  });

  it("a database outage is a 503 and does not exist outside strict mode (409)", async () => {
    h.dbDown = true;
    expect((await reconcile({ journalId: "j1" })).status).toBe(503);
    h.dbDown = false;
    legacyMode();
    expect((await reconcile({ journalId: "j1" })).status).toBe(409);
    expect(h.reconcile).not.toHaveBeenCalled();
  });
});
