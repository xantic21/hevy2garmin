/** A live run bounds the Hevy history from its start; a dry run, which writes nothing, does not. */
import { afterEach, describe, expect, it, vi } from "vitest";

const live = vi.fn(async () => []);
const readOnly = vi.fn(async () => []);
vi.mock("./hevy-sync", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllWorkouts: (...a: unknown[]) => live(...(a as [])),
  fetchAllWorkoutsReadOnly: (...a: unknown[]) => readOnly(...(a as [])),
}));

import { hevyWorkoutsOnce } from "./strict-sync";

afterEach(() => {
  vi.useRealTimers();
});

describe("hevyWorkoutsOnce", () => {
  it("gives a live run until 40 s after its start", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = Date.now();
    const fetch = hevyWorkoutsOnce({ dryRun: false });
    vi.setSystemTime(start + 5_000); // the list is read later; the limit does not move
    await fetch();
    expect(live).toHaveBeenCalledWith(undefined, { until: start + 40_000, stopBefore: null });
  });

  it("sets no limit for a dry run", async () => {
    await hevyWorkoutsOnce({ dryRun: true })();
    expect(readOnly).toHaveBeenCalledWith(undefined, { stopBefore: null });
  });

  it("a list paged back to a start date never answers a caller that needs the whole history", async () => {
    live.mockClear();
    const fetch = hevyWorkoutsOnce({ dryRun: false });
    const start = new Date("2026-12-01T00:00:00Z");
    await fetch(start);
    await fetch(start);
    await fetch();
    await fetch(null);
    expect(live.mock.calls.map((c) => (c as unknown as [unknown, { stopBefore: Date | null }])[1].stopBefore)).toEqual([start, null]);
  });
});
