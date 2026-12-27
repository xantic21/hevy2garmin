/** Audit H-02: an old sync must not make a rejected or missing login read "Connected". */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const account = vi.hoisted(() => ({ connected: false, only: null as string | null, status: {} as Record<string, unknown> }));
vi.mock("@/lib/db", () => {
  const sql = (strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes("platform = 'hevy'")) return Promise.resolve([{ status: account.connected || account.only === "Hevy" ? "active" : "disconnected", connected_at: null, has_key: true }]);
    if (q.includes("platform = 'garmin_tokens'")) return Promise.resolve(account.connected || account.only === "Garmin Connect" ? [{ connected_at: null, has_token: true }] : []);
    if (q.includes("ORDER BY synced_at DESC")) {
      return Promise.resolve([{ hevy_id: "w1", title: "Push", synced_at: "2026-12-01T10:00:00Z", garmin_activity_id: "77", status: "success", sync_method: "upload" }]);
    }
    if (q.includes("AS marked")) return Promise.resolve([{ total: 11, week: 12, marked: 13, skipped: 14 }]);
    if (q.includes("FROM pending_uploads")) return Promise.resolve([{ n: 15 }]);
    if (q.includes("FROM synced_routines")) return Promise.resolve([{ total: 16, scheduled: 9 }]);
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

vi.mock("@/lib/strict-sync", () => ({
  strictStatus: async () => ({
    mode: "strict_inplace", automaticEnabled: false, firewall: { installed: true, blocked: 0, recent: [] }, schema: { ready: true, missing: [] },
    writeBlock: { blocked: false, reason: null }, control: { frozen: false, reason: null, updatedAt: null }, openJournal: [], bindings: {}, reviewBindings: [],
    ...account.status,
  }),
}));

import { dashboard } from "@/lib/i18n/dashboard";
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

  it.each([["Hevy", "Garmin Connect"], ["Garmin Connect", "Hevy"]])("marks only %s as connected when only it is", async (on, off) => {
    vi.stubEnv("HEVY_API_KEY", "");
    account.only = on;
    const text = renderToStaticMarkup(await DashboardPage()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    account.only = null;
    vi.unstubAllEnvs();
    expect(text).toContain(`${on} ${dashboard.en.connected}`);
    expect(text).toContain(`${off} ${dashboard.en.notConnected}`);
  });

  it("calls a restored workout restored, not uploaded (audit H-05)", async () => {
    const text = renderToStaticMarkup(await DashboardPage()).replace(/<[^>]+>/g, " ");
    expect(text).toContain("Restored");
    expect(text).not.toContain("Uploaded");
  });
});

describe("Dashboard batch buttons (audit H-25)", () => {
  const render = async () => {
    vi.stubEnv("H2G_SYNC_MODE", ""); // strict, as deployed
    const html = renderToStaticMarkup(await DashboardPage());
    vi.unstubAllEnvs();
    return html;
  };
  const button = (html: string, label: string) => new RegExp(`<button[^>]*>${label}</button>`).exec(html)?.[0];

  it("are off, with the reason once, while the go-live steps are open", async () => {
    account.connected = true;
    const html = await render();
    account.connected = false;
    expect(html.match(/Not possible yet\. Still open:/g)).toHaveLength(1);
    // Steps contain commas, so they are told apart by semicolons.
    expect(html).toContain("; a sync start date in Settings; ");
    for (const label of [dashboard.en.syncAll, dashboard.en.syncAllNow]) {
      expect(button(html, label), label).toContain("disabled");
      expect(button(html, label), label).toContain('aria-describedby="sync-held"');
    }
  });

  it.each([
    ["stopped", { control: { frozen: true, reason: "x", updatedAt: null } }, dashboard.en.heldStopped],
    ["blocked", { writeBlock: { blocked: true, reason: "x" } }, dashboard.en.heldBlocked],
  ])("are off while writing is %s, and on once nothing is in the way", async (_name, status, reason) => {
    account.connected = true;
    const ready = { firstSyncVerified: true, syncStartDate: "2026-12-01", automaticEnabled: true };
    account.status = { ...ready, ...status };
    const held = await render();
    account.status = ready;
    const free = await render();
    Object.assign(account, { connected: false, status: {} });
    expect(held).toContain(renderToStaticMarkup(reason));
    expect(free).not.toContain('id="sync-held"');
    for (const label of [dashboard.en.syncAll, dashboard.en.syncAllNow]) {
      expect(button(held, label), label).toContain("disabled");
      expect(button(free, label), label).toBeDefined();
      expect(button(free, label), label).not.toContain("disabled");
    }
  });

  it("show on screen why they are off while nothing is connected", async () => {
    const html = await render();
    expect(html).toMatch(new RegExp(`<p id="sync-held"[^>]*>${dashboard.en.connectFirst}</p>`));
  });
});

describe("Dashboard order (audit H-17)", () => {
  it("puts the single sync before the protection panel", async () => {
    vi.stubEnv("H2G_SYNC_MODE", "");
    const html = renderToStaticMarkup(await DashboardPage());
    vi.unstubAllEnvs();
    expect(html.indexOf(dashboard.en.runSync)).toBeGreaterThan(-1);
    expect(html.indexOf(dashboard.en.runSync)).toBeLessThan(html.indexOf('id="strict-heading"'));
    expect(html).toContain("Protection details");
  });
});

describe("Dashboard protection panel (audit H-04, H-11)", () => {
  const render = async (connected: boolean) => {
    vi.stubEnv("H2G_SYNC_MODE", "");
    Object.assign(account, { connected, status: { credentials: { configured: true, currentKid: "k1", rows: 2, encryptedCurrent: 2, encryptedPrevious: 0, plaintext: 0, unreadable: [] } } });
    const html = renderToStaticMarkup(await DashboardPage());
    Object.assign(account, { connected: false, status: {} });
    vi.unstubAllEnvs();
    return { pill: /class="oui-pill[^"]*">([^<]*)</.exec(html.slice(html.indexOf('id="strict-heading"')))?.[1], details: /<details( open="")? class="group\/protection"|<details class="group\/protection"( open="")?/.exec(html)?.[0] };
  };
  it("is ready and folded with both accounts, not ready and open without", async () => {
    const well = await render(true);
    expect(well.pill).toBe("Ready");
    expect(well.details).toBeDefined();
    expect(well.details).not.toContain("open");
    const unwell = await render(false);
    expect(unwell.pill).toBe("Not ready");
    expect(unwell.details).toContain("open");
  });
});

describe("Dashboard tiles", () => {
  it("each shows its own number", async () => {
    const text = renderToStaticMarkup(await DashboardPage()).replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
    const t = dashboard.en;
    for (const [label, value] of [[t.onGarmin, 11], [t.syncedThisWeek, 12], [t.markedSynced, 13], [t.skipped, 14], [t.pending, 15], [t.routinesSynced, 16]]) {
      expect(text).toContain(`|${label}|${value}|`);
    }
  });

  it("fit as many per row as the width holds, never a fixed number", async () => {
    const html = renderToStaticMarkup(await DashboardPage());
    const tiles = html.slice(0, html.indexOf(dashboard.en.onGarmin)).match(/<section class="[^"]*"/g)!.at(-1);
    expect(tiles).toContain("auto-fit");
  });
});
