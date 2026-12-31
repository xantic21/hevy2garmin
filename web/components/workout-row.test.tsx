import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { WorkoutRow, type WorkoutItem } from "./workout-row";
import { formatDate } from "@/lib/format-date";

/**
 * The row's date line (#709). A resynced row keeps its original sync date and
 * adds when it was resynced: inline after the date on a wide screen, and on a
 * line of its own on a narrow one, so the longer line wraps cleanly instead of
 * crowding the buttons beside it.
 */
const item = (over: Partial<WorkoutItem> = {}): WorkoutItem => ({
  hevy_id: "w1",
  title: "Push",
  when: "2026-10-07T10:56:00Z",
  garmin_activity_id: "4242",
  kind: "terminal",
  state: "success",
  ...over,
});
const render = (i: WorkoutItem, timeZone: string | null = null) => renderToStaticMarkup(<WorkoutRow item={i} timeZone={timeZone} />);

describe("WorkoutRow: resynced", () => {
  it("shows no resynced note on a row that was never resynced", () => {
    expect(render(item())).not.toMatch(/resynced/);
    expect(render(item({ resynced_at: null }))).not.toMatch(/resynced/);
  });

  it("shows the note, keeping the original date first", () => {
    const html = render(item({ resynced_at: "2026-10-09T14:52:00Z" }));
    expect(html).toMatch(/resynced/);
    const original = formatDate("2026-10-07T10:56:00Z", null);
    expect(original).toBe("Oct\u00a07, 10:56\u00a0UTC");
    expect(html.indexOf(original)).toBeLessThan(html.indexOf("resynced"));
  });

  it("puts it inline on wide screens and on its own line on narrow ones", () => {
    const html = render(item({ resynced_at: "2026-10-09T14:52:00Z" }));
    expect(html).toMatch(/<span class="[^"]*\bhidden sm:inline\b[^"]*">\u00a0· <span class="whitespace-nowrap">resynced /);
    expect(html).toMatch(/<div class="[^"]*\bsm:hidden\b[^"]*"><span class="whitespace-nowrap">resynced /);
  });
});

describe("WorkoutRow: dates in the saved timezone", () => {
  it("writes the date in the zone the page passes, the same way the server does", () => {
    // 23:30 UTC is already the next day in Berlin: the row follows the zone, not the host.
    const late = item({ when: "2026-10-07T23:30:00Z" });
    expect(render(late, "Europe/Berlin")).toContain("Oct\u00a08, 01:30");
    expect(render(late, "America/New_York")).toContain("Oct\u00a07, 19:30");
    expect(render(late)).toContain("Oct\u00a07, 23:30\u00a0UTC");
  });
});

describe("WorkoutRow: the status pill names how the workout reached Garmin", () => {
  it("a strict in-place sync is a merge, not an upload", () => {
    expect(render(item({ sync_method: "strict_inplace" }))).toContain(">Merged<");
    expect(render(item({ sync_method: "strict_inplace" }))).not.toContain("Uploaded");
    expect(render(item({ sync_method: "upload" }))).toContain(">Uploaded<");
    expect(render(item({ state: "manual" }))).toContain(">Marked as synced<");
  });
});

// Audit H-11 and H-27: strict mode stores no heart rate and never resyncs an old upload.
describe("WorkoutRow in strict mode", () => {
  const strictRow = (over: Partial<WorkoutItem>) => renderToStaticMarkup(<WorkoutRow item={item(over)} timeZone={null} strict />);

  it("offers heart rate only for a row that has a cached one", () => {
    expect(strictRow({ sync_method: "strict_inplace" })).not.toContain(">HR<");
    expect(strictRow({ sync_method: "strict_inplace", hasHr: true })).toContain(">HR<");
    expect(render(item())).toContain(">HR<");
  });

  it("offers Resync for a strict merge, not for an old upload", () => {
    expect(strictRow({ sync_method: "strict_inplace" })).toContain(">Resync<");
    expect(strictRow({ sync_method: null })).not.toContain(">Resync<");
    expect(render(item({ sync_method: null }))).toContain(">Resync<");
  });
});

describe("WorkoutRow: actions", () => {
  it("keeps one right edge when they wrap, and the Garmin link in one piece", () => {
    const html = render(item());
    expect(html).toMatch(/class="ml-auto flex flex-wrap items-center justify-end gap-2"/);
    expect(html).toContain('<span class="whitespace-nowrap"><a href="https://connect.garmin.com');
  });
});
