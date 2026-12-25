/**
 * The Routines page in a strict deployment (no mode variables). Strict mode
 * refuses every routine write (sync, schedule, unschedule, remove: 423 in the
 * proxy and in each route, see strict-route-matrix), so the page must not offer
 * them as working controls: it lists routines read-only and says why.
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
// connection() throws outside a request scope (#863).
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("@/lib/db", () => {
  const sql = (strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes("FROM synced_routines")) {
      return Promise.resolve([{ hevy_routine_id: "r1", title: "Push", status: "success", garmin_workout_id: "77", scheduled_date: null, synced_at: "2026-12-01T10:00:00Z" }]);
    }
    if (q.includes("FROM routine_schedules")) return Promise.resolve([{ hevy_routine_id: "r1", schedule_id: "9", scheduled_date: "2026-12-24" }]);
    return Promise.resolve([]);
  };
  return { getDb: () => sql };
});

import RoutinesPage from "./page";
import { HevyRoutinesList, RoutineRow } from "@/components/hevy-routines-list";
import { RoutineSchedules } from "@/components/routine-schedules";

describe("Routines in strict mode: read-only", () => {
  it("lists the synced routine and its date, without Remove or Unschedule", async () => {
    const html = renderToStaticMarkup(await RoutinesPage());
    expect(html).toContain("Push");
    expect(html).toContain("2026-12-24");
    expect(html).toContain("Strict in-place mode");
    expect(html).not.toMatch(/>Remove</);
    expect(html).not.toContain('aria-label="Remove"');
    expect(html).not.toContain("Unschedule");
    expect(html).not.toContain("Sync a Hevy routine to Garmin");
  });

  it("hands the Hevy list the read-only flag", async () => {
    const find = (node: unknown): { readOnly?: boolean } | null => {
      if (Array.isArray(node)) return node.map(find).find(Boolean) ?? null;
      const el = node as { type?: unknown; props?: { children?: unknown; readOnly?: boolean } } | null;
      if (!el?.props) return null;
      return el.type === HevyRoutinesList ? el.props : find(el.props.children);
    };
    process.env.DATABASE_URL = "postgres://synthetic@localhost/none";
    try {
      expect(find(await RoutinesPage())?.readOnly).toBe(true);
    } finally {
      delete process.env.DATABASE_URL;
    }
  });

  it("a routine row offers neither Sync nor Schedule when read-only", () => {
    const r = { id: "r1", title: "Push", exercises: 1 };
    const row = (readOnly: boolean) => renderToStaticMarkup(createElement(RoutineRow, { r, onGarmin: false, readOnly }));
    expect(row(true)).not.toContain("<button");
    expect(row(false)).toContain("Sync to Garmin");
    expect(row(false)).toContain("Schedule");
    // The whole title, also at large text: it wraps and is never cut off.
    expect(row(true)).toContain('class="break-words text-sm font-medium text-text" data-outside-text="true">Push<');
  });

  it("the Hevy list offers no Sync all and says why", () => {
    const html = renderToStaticMarkup(createElement(HevyRoutinesList, { readOnly: true }));
    expect(html).toContain("Read-only: strict in-place mode refuses routine syncs and schedules.");
    expect(html).not.toContain("Sync all");
  });

  it("schedules keep their unschedule control only outside strict mode", () => {
    const entries = [{ scheduleId: "9", date: "2026-12-24" }];
    expect(renderToStaticMarkup(createElement(RoutineSchedules, { hevyRoutineId: "r1", entries, readOnly: true }))).not.toContain("Unschedule");
    expect(renderToStaticMarkup(createElement(RoutineSchedules, { hevyRoutineId: "r1", entries }))).toContain('aria-label="Unschedule 2026-12-24"');
  });
});
