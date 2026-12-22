/** The duplicate audit reads Garmin inside a 60 s route, so it backs off within the route's budget, not the engine's 90 s. */
import { describe, expect, it, vi } from "vitest";

const port = vi.fn();
vi.mock("hevy2garmin", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  strictGarminPort: (...a: unknown[]) => {
    port(...a);
    throw new Error("stop here");
  },
}));

import { STRICT_ROUTE_RATE_LIMIT, strictDuplicateAudit } from "./strict-sync";

describe("strictDuplicateAudit", () => {
  it("gives Garmin the route's rate-limit budget", async () => {
    await expect(strictDuplicateAudit({} as never, 30, { garminClientFactory: async () => ({}) as never })).rejects.toThrow("stop here");
    expect(port).toHaveBeenCalledWith({}, STRICT_ROUTE_RATE_LIMIT);
  });
});
