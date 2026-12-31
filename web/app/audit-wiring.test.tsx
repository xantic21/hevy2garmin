/** Page wiring the audit asked to see: restored workouts, folded sections, staging's accounts. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ledgerSql } from "@/lib/test-ledger-sql";

const db = vi.hoisted(() => ({ sql: null as unknown }));
vi.mock("@/lib/db", () => ({ getDb: () => db.sql }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

import HistoryPage from "./history/page";
import WorkoutsPage from "./workouts/page";
import { StrictPanel, type StrictStatusView } from "@/components/strict-panel";
import { loadGarminConnection, loadHevyConnection } from "@/lib/connections";
import { strict } from "@/lib/i18n/strict";
import type { Sql } from "@/lib/pending-store";

afterEach(() => vi.unstubAllEnvs());

const ledgerRow = { hevy_id: "w1", title: "Push", synced_at: new Date("2026-10-07T10:56:00Z"), resynced_at: null, calories: 1, avg_hr: 1, garmin_activity_id: "4242", status: "success" };

/** One merged workout in the ledger, which the journal says was restored. */
function restoredDatabase() {
  const l = ledgerSql([ledgerRow]);
  db.sql = Object.assign((strings: TemplateStringsArray, ...values: unknown[]) => {
    const q = strings.join("?");
    if (q.includes("FROM strict_journal")) return Promise.resolve([{ hevy_id: "w1" }]);
    if (q.includes("count(*)")) return Promise.resolve([{ total: 0, restored: 1 }]);
    return (l.sql as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>)(strings, ...values);
  }, l.sql);
}

describe("a restored workout reads as restored", () => {
  it("in History, with its own mark and counted apart", async () => {
    restoredDatabase();
    const html = renderToStaticMarkup(await HistoryPage());
    expect(html).toContain("1\u00a0restored");
    expect(html).not.toContain("20 6 9 17 4 12"); // the check mark means done
  });

  it("in Workouts", async () => {
    restoredDatabase();
    expect(renderToStaticMarkup(await WorkoutsPage())).toMatch(/Restored/);
  });
});

const hevyId = "3f2b1c0a-1111-4222-8333-944455556666";
const view: StrictStatusView = {
  mode: "strict_inplace",
  automaticEnabled: false,
  firewall: { installed: true, blocked: 0, recent: [] },
  schema: { ready: true, missing: [] },
  writeBlock: { blocked: true, reason: "open journal entry (uncertain)" },
  control: { frozen: false, reason: null, updatedAt: null },
  openJournal: [],
  bindings: { needs_review: 1 },
  reviewBindings: [{ hevyId, activityId: 1, state: "needs_review", lastError: null, updatedAt: "2026-10-09T08:00:00Z" }],
  credentials: { configured: true, currentKid: "k1", rows: 2, encryptedCurrent: 2, encryptedPrevious: 0, plaintext: 0, unreadable: [] },
};

describe("strict panel main lines", () => {
  const html = () => renderToStaticMarkup(<StrictPanel initial={view} connected />);

  it("marks every folded section with an arrow", () => {
    const summaries = html().match(/<summary[\s\S]*?<\/summary>/g) ?? [];
    expect(summaries.length).toBeGreaterThanOrEqual(2);
    for (const s of summaries) expect(s).toMatch(/<svg aria-hidden="true"[^>]* group-open\/\w+:rotate-90"><path/);
  });

  it("says why writing is blocked in plain words and folds the engine's text", () => {
    const main = html().replace(/<details[\s\S]*?<\/details>/g, "");
    expect(main).toContain(strict.en.blockedOpen);
    expect(main).not.toContain("journal");
  });

  it("tells two nameless workouts apart by their ID", () => {
    expect(html().replace(/<details[\s\S]*?<\/details>/g, "")).toContain(`${strict.en.workoutLabel} ${hevyId}`);
  });
});

describe("synthetic staging", () => {
  it("counts its simulated accounts as connected, without a database read", async () => {
    vi.stubEnv("H2G_STAGING", "synthetic");
    const none = (() => Promise.reject(new Error("not asked"))) as unknown as Sql;
    expect([(await loadGarminConnection(none)).connected, (await loadHevyConnection(none)).connected]).toEqual([true, true]);
  });
});
