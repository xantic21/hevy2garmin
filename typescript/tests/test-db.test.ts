import { describe, expect, it } from "vitest";
import { throwawayDatabase } from "./test-db";

const ok = "postgresql://t:t@localhost:5432/hevy2garmin_test";

describe("throwawayDatabase", () => {
  it("takes a local _test database, and skips outside CI without one", () => {
    expect(throwawayDatabase({ H2G_TEST_DATABASE_URL: ok, CI: "true" })).toBe(ok);
    expect(throwawayDatabase({})).toBeUndefined();
  });

  it("fails in CI without a database, so the tests never skip there unnoticed", () => {
    expect(() => throwawayDatabase({ CI: "true" })).toThrow(/must run/);
  });

  it.each([
    "postgresql://t:t@db.example.com:5432/hevy2garmin_test",
    "postgresql://t:t@localhost:5432/neondb",
    "postgresql://t:t@localhost:5432/hevy2garmin_test?host=db.example.com",
    "postgresql://t:t@localhost:5432/hevy2garmin_test?dbname=neondb",
  ])("refuses %s", (url) => {
    expect(() => throwawayDatabase({ H2G_TEST_DATABASE_URL: url })).toThrow(/local database/);
  });
});
