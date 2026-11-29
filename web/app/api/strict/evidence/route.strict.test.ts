/**
 * POST /api/strict/evidence makes Garmin calls for the signed-in user, so it
 * follows the operator routes' rule (audit M4): another origin and a body that
 * is not JSON are refused before anything is read.
 */
import { describe, expect, it, vi } from "vitest";

const evidence = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/strict-evidence", () => ({ strictEvidence: (...a: unknown[]) => evidence(...a) }));

import { POST } from "./route";

const req = (headers: Record<string, string>, body = '{"journalId":"1"}') =>
  new Request("http://localhost:8096/api/strict/evidence", { method: "POST", headers: { host: "localhost:8096", ...headers }, body });

describe("POST /api/strict/evidence: same origin, JSON only", () => {
  it("refuses another origin", async () => {
    const res = await POST(req({ origin: "https://evil.example", "content-type": "application/json" }));
    expect(res.status).toBe(403);
    expect(evidence).not.toHaveBeenCalled();
  });
  it("refuses a body that is not JSON", async () => {
    const res = await POST(req({ origin: "http://localhost:8096", "content-type": "text/plain" }));
    expect(res.status).toBe(415);
    expect(evidence).not.toHaveBeenCalled();
  });
});
