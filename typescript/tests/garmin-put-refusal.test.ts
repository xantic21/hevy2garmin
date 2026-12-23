import { afterEach, describe, expect, it, vi } from "vitest";
import type { GarminClient } from "garmin-auth";
import { pushExerciseSets } from "../src/garmin";

afterEach(() => vi.unstubAllGlobals());

describe("a refused sets PUT", () => {
  it("still reports the 401 when the token refresh then fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401 })));
    const client = {
      domain: "garmin.com",
      di_token: "synthetic",
      refreshDiToken: async () => {
        throw Object.assign(new Error("DI refresh failed: 500"), { status: 500 });
      },
    } as unknown as GarminClient;
    await expect(pushExerciseSets(client, 1, {})).rejects.toMatchObject({ status: 401, message: expect.stringContaining("→ 401") });
  });
});
