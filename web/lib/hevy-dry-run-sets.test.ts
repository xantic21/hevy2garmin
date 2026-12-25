import { beforeEach, describe, expect, it, vi } from "vitest";

const rememberList = vi.fn(async () => {});
const workouts = [{ id: "w-1", start_time: "2026-12-01T10:00:00Z", exercises: [] }];

vi.mock("./workout-sets", () => ({ rememberList }));
vi.mock("./db", () => ({ getDb: () => (async () => []) as unknown }));
vi.mock("hevy2garmin", async (original) => ({
  ...(await original<typeof import("hevy2garmin")>()),
  HevyClient: class {
    async getAllWorkouts() {
      return workouts;
    }
  },
}));

const { fetchAllWorkouts, fetchAllWorkoutsReadOnly } = await import("./hevy-sync");

describe("kept sets and dry runs (#918)", () => {
  beforeEach(() => rememberList.mockClear());

  it("a dry run reads the list and keeps no sets", async () => {
    expect(await fetchAllWorkoutsReadOnly("synthetic-key")).toHaveLength(1);
    expect(rememberList).not.toHaveBeenCalled();
  });

  // The counterpart, so that the test above cannot pass because nothing is ever remembered.
  it("a live read hands the list to the store", async () => {
    await fetchAllWorkouts("synthetic-key");
    expect(rememberList).toHaveBeenCalledTimes(1);
  });
});
