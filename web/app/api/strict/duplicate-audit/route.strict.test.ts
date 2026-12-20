/**
 * GET /api/strict/duplicate-audit?days=N: the read-only duplicate audit. It
 * reads Garmin and deletes nothing. The route itself has no session check
 * (mutating: false): the proxy's session gate keeps it private, so that is
 * tested here too, along with the one input, days.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ audit: vi.fn(), dbDown: false, sql: { tag: "synthetic-sql" } }));
vi.mock("@/lib/db", () => ({
  getDb: () => {
    if (h.dbDown) throw new Error("synthetic outage");
    return Object.assign(async () => [], h.sql);
  },
}));
vi.mock("@/lib/strict-sync", async (orig) => ({ ...(await orig<object>()), strictDuplicateAudit: h.audit }));

import { GET } from "./route";
import { proxy } from "@/proxy";
import { cookieJar, legacyMode, operatorGet, resetOperatorEnv, signIn, TEST_ORIGIN } from "@/lib/test-strict-route";

const PATH = "/api/strict/duplicate-audit";
const viaProxy = (cookie?: string) =>
  proxy(new NextRequest(`${TEST_ORIGIN}${PATH}?days=30`, { headers: cookie ? { cookie: `h2g_session=${cookie}` } : {} }));
const report = { deleted: 0, groups: [] };

beforeEach(() => {
  vi.resetAllMocks();
  h.dbDown = false;
  resetOperatorEnv();
  h.audit.mockResolvedValue(report);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ n: 0 }), { status: 200 })));
});
afterEach(() => vi.unstubAllGlobals());

describe("GET duplicate-audit", () => {
  it("the proxy refuses it without a session and lets a signed-in operator through", async () => {
    expect((await viaProxy()).status).toBe(401);
    expect((await viaProxy("v2.0.forged.signature")).status).toBe(401);
    await signIn();
    expect((await viaProxy(cookieJar.value)).headers.get("x-middleware-next")).toBe("1");
  });

  it("passes a numeric days value and returns the report", async () => {
    const res = await GET(operatorGet(`${PATH}?days=30`));
    expect(await res.json()).toEqual({ ok: true, report });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ tag: "synthetic-sql" }), 30);
  });

  it.each(["abc", "Infinity", "-Infinity", "NaN", "1e999"])("a non-finite days value (%s) falls back to 90", async (days) => {
    await GET(operatorGet(`${PATH}?days=${encodeURIComponent(days)}`));
    expect(h.audit).toHaveBeenCalledWith(expect.anything(), 90);
  });

  it("no days value means 90", async () => {
    await GET(operatorGet(PATH));
    expect(h.audit).toHaveBeenCalledWith(expect.anything(), 90);
  });

  it("a database outage is a 503 and it does not exist outside strict mode (409)", async () => {
    h.dbDown = true;
    expect((await GET(operatorGet(PATH))).status).toBe(503);
    h.dbDown = false;
    legacyMode();
    expect((await GET(operatorGet(PATH))).status).toBe(409);
    expect(h.audit).not.toHaveBeenCalled();
  });
});
