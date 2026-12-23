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

  it("is kg when the table does not exist yet", async () => {
    const fresh = (async () => { throw Object.assign(new Error("no such table"), { code: "42P01" }); }) as unknown as Sql;
    expect(await readWeightUnit(fresh)).toBe("kg");
  });
});
