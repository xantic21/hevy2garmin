/** Audit H-02: an old sync must not make a rejected or missing login read "Connected". */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/db", () => {
  const sql = (strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes("platform = 'hevy'")) return Promise.resolve([{ status: "disconnected", connected_at: null, has_key: true }]);
    if (q.includes("ORDER BY synced_at DESC")) {
      return Promise.resolve([{ hevy_id: "w1", title: "Push", synced_at: "2026-12-01T10:00:00Z", garmin_activity_id: "77", status: "success", sync_method: "upload" }]);
    }
    if (q.includes("DISTINCT ON (j.hevy_id)")) return Promise.resolve([{ hevy_id: "w1" }]);
    return Promise.resolve([]);
  };
  return { getDb: () => sql };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

import DashboardPage from "./page";

describe("Dashboard connection badges", () => {
  it("shows both as not connected and offers to connect, despite an old sync", async () => {
    vi.stubEnv("HEVY_API_KEY", "");
    const text = renderToStaticMarkup(await DashboardPage()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    vi.unstubAllEnvs();
    expect(text).toContain("Hevy Not connected");
    expect(text).toContain("Garmin Connect Not connected");
    expect(text).toContain("Connect Hevy and Garmin to start syncing.");
  });

  it("calls a restored workout restored, not uploaded (audit H-05)", async () => {
    const text = renderToStaticMarkup(await DashboardPage()).replace(/<[^>]+>/g, " ");
    expect(text).toContain("Restored");
    expect(text).not.toContain("Uploaded");
  });
});
