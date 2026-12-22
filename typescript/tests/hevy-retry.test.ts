import { afterEach, describe, expect, it, vi } from "vitest";
import { HevyClient, HEVY_GET_BUDGET_MS } from "../src/hevy";

const ok = () => new Response(JSON.stringify({ workout_count: 3 }), { status: 200 });
const client = (fetchImpl: typeof fetch, retryBackoffMs = 0) =>
  new HevyClient("key", undefined, { fetchImpl, callDelayMs: 0, retryBackoffMs });

afterEach(() => vi.useRealTimers());

describe("Hevy reads retry within bounds", () => {
  it("retries a network failure and carries on", async () => {
    const f = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("fetch failed")).mockImplementation(async () => ok());
    await expect(client(f).getWorkoutCount()).resolves.toBe(3);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("gives up after five attempts and says why", async () => {
    const f = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed"));
    await expect(client(f).getWorkoutCount()).rejects.toThrow("Hevy GET /workouts/count failed: fetch failed");
    expect(f).toHaveBeenCalledTimes(5);
  });

  it("gives every request a timeout", async () => {
    const f = vi.fn<typeof fetch>().mockImplementation(async () => ok());
    await client(f).getWorkoutCount();
    expect(f.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("does not wait when Hevy asks for longer than the budget allows", async () => {
    const retryAfter = String(HEVY_GET_BUDGET_MS / 1000 + 1);
    const f = vi.fn<typeof fetch>().mockImplementation(async () => new Response("", { status: 429, headers: { "retry-after": retryAfter } }));
    await expect(client(f).getWorkoutCount()).rejects.toThrow("→ 429");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("does not sleep after its last attempt", async () => {
    vi.useFakeTimers();
    const f = vi.fn<typeof fetch>().mockImplementation(async () => new Response("", { status: 503 }));
    const started = Date.now();
    const done = client(f, 1000).getWorkoutCount().catch((e: Error) => [e.message, Date.now() - started]);
    await vi.runAllTimersAsync();
    // Four waits of 1, 2, 3 and 4 s between five attempts, none after the fifth.
    await expect(done).resolves.toEqual(["Hevy GET /workouts/count → 503", 10_000]);
  });

  it("retries when the connection breaks while the body arrives", async () => {
    const broken = () => ({ ok: true, status: 200, json: () => Promise.reject(new TypeError("terminated")) }) as unknown as Response;
    const f = vi.fn<typeof fetch>().mockImplementationOnce(async () => broken()).mockImplementation(async () => ok());
    await expect(client(f).getWorkoutCount()).resolves.toBe(3);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("bounds the whole list, not only each page", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const f = vi.fn<typeof fetch>().mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 15_000); // each page takes 15 s
      return new Response(JSON.stringify({ workouts: [{}], page_count: 9 }), { status: 200 });
    });
    await expect(client(f).getAllWorkouts(1, 10, Date.now() + 40_000)).rejects.toThrow("not read in time");
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("lets no page wait past the list's own limit", async () => {
    const f = vi.fn<typeof fetch>().mockImplementation(async () => new Response("", { status: 429, headers: { "retry-after": "10" } }));
    await expect(client(f).getAllWorkouts(1, 10, Date.now() + 5_000)).rejects.toThrow("429");
    expect(f).toHaveBeenCalledTimes(1); // waiting 10 s would end after the limit
  });

  it("never retries a rejected key", async () => {
    const f = vi.fn<typeof fetch>().mockImplementation(async () => new Response("", { status: 401 }));
    await expect(client(f).getWorkoutCount()).rejects.toThrow("API key invalid");
    expect(f).toHaveBeenCalledTimes(1);
  });
});
