/**
 * GET /api/strict/candidates: unsynced workouts strict mode would consider.
 * Read-only, but it reads Hevy and Garmin, so it is not public.
 * The route itself has no session check (mutating: false): the proxy's
 * session gate is what keeps it private, so that is tested here too.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ engine: vi.fn(), dbDown: false, sql: { tag: "synthetic-sql" } }));
vi.mock("@/lib/db", () => ({
  getDb: () => {
    if (h.dbDown) throw new Error("synthetic outage");
    return Object.assign(async () => [], h.sql);
  },
}));
vi.mock("@/lib/strict-sync", async (orig) => ({ ...(await orig<object>()), strictCandidates: h.engine }));

import { GET } from "./route";
import { proxy } from "@/proxy";
import { cookieJar, legacyMode, operatorGet, resetOperatorEnv, signIn, TEST_ORIGIN } from "@/lib/test-strict-route";

const PATH = "/api/strict/candidates";
const viaProxy = (cookie?: string) =>
  proxy(new NextRequest(`${TEST_ORIGIN}${PATH}`, { headers: cookie ? { cookie: `h2g_session=${cookie}` } : {} }));

beforeEach(() => {
  vi.resetAllMocks();
  h.dbDown = false;
  resetOperatorEnv();
  h.engine.mockResolvedValue([{ hevyId: "h1" }]);
  // The proxy reads the session epoch over HTTP; stubbed so nothing leaves the test.
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ n: 0 }), { status: 200 })));
});
afterEach(() => vi.unstubAllGlobals());

describe("GET candidates", () => {
  it("the proxy refuses it without a session and lets a signed-in operator through", async () => {
    const refused = await viaProxy();
    expect(refused.status).toBe(401);
    expect(await refused.text()).toBe("Unauthorized");
    expect((await viaProxy("v2.0.forged.signature")).status).toBe(401);
    await signIn();
    const passed = await viaProxy(cookieJar.value);
    expect(passed.headers.get("x-middleware-next")).toBe("1");
  });

  it("returns the engine's answer", async () => {
    const res = await GET(operatorGet(PATH));
    expect(await res.json()).toEqual({ ok: true, candidates: [{ hevyId: "h1" }] });
    expect(h.engine).toHaveBeenCalledWith(expect.objectContaining({ tag: "synthetic-sql" }));
  });

  it("a database outage is a 503, an engine error a 500", async () => {
    h.dbDown = true;
    expect((await GET(operatorGet(PATH))).status).toBe(503);
    expect(h.engine).not.toHaveBeenCalled();
    h.dbDown = false;
    h.engine.mockRejectedValue(new Error("synthetic failure"));
    expect((await GET(operatorGet(PATH))).status).toBe(500);
  });

  it("does not exist outside strict mode (409)", async () => {
    legacyMode();
    expect((await GET(operatorGet(PATH))).status).toBe(409);
    expect(h.engine).not.toHaveBeenCalled();
  });
});
