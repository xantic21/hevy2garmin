import { describe, expect, it } from "vitest";
import { loadWeightUnit, readWeightUnit } from "./weight-unit-settings";
import type { Sql } from "./pending-store";

const down = (async () => { throw new Error("database is down"); }) as unknown as Sql;

describe("the saved weight unit", () => {
  it("is shown as kg when the database cannot answer", async () => {
    expect(await loadWeightUnit(down)).toBe("kg");
  });

  it("is an error, not kg, for a write to Garmin", async () => {
    await expect(readWeightUnit(down)).rejects.toThrow("database is down");
  });
});
