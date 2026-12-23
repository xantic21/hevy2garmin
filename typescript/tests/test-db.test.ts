import { describe, expect, it } from "vitest";
import { assertTestSchema, throwawayDatabase } from "./test-db";

const ok = "postgresql://t:t@localhost:5432/hevy2garmin_test";

describe("throwawayDatabase", () => {
  it("takes a local _test database, and skips outside CI without one", () => {
    expect(throwawayDatabase({ H2G_TEST_DATABASE_URL: ok, CI: "true" })).toBe(ok);
    expect(throwawayDatabase({})).toBeUndefined();
  });

  it("drops connection options, which could point a test at another schema", () => {
    expect(throwawayDatabase({ H2G_TEST_DATABASE_URL: `${ok}?options=-c%20search_path%3Dpublic&sslmode=disable` })).toBe(`${ok}?sslmode=disable`);
  });

  it("stops when unqualified names would not reach the test schema", async () => {
    await expect(assertTestSchema(async () => [{ schema: "h2g_x" }], "h2g_x")).resolves.toBeUndefined();
    await expect(assertTestSchema(async () => [{ schema: "public" }], "h2g_x")).rejects.toThrow(/schema public/);
    await expect(assertTestSchema(async () => [], "h2g_x")).rejects.toThrow(/not in h2g_x/);
  });

  it("fails in CI without a database, so the tests never skip there unnoticed", () => {
    expect(() => throwawayDatabase({ CI: "true" })).toThrow(/must run/);
  });

  it.each(["", "false", "0"])("does not take CI=%j for CI", (CI) => {
    expect(throwawayDatabase({ CI })).toBeUndefined();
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
