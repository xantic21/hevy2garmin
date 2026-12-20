import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every route that can run a sync or a Garmin write states its own time limit.
 * Without it the route gets the project's default, which is not what the
 * request budget and the rate-limit cap in lib/strict-sync.ts are sized for:
 * a run cut off after its write leaves the deployment blocked until reconciled.
 */
const WRITE_PATHS = /strictSyncRoute|strictBatchRoute|strictAutomaticRoute|strictRestore|strictReconcile|runStrictSync|syncOneWorkout/;

function routes(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return routes(p);
    return name === "route.ts" ? [p] : [];
  });
}

describe("route time limits", () => {
  const all = routes(join(__dirname, "..", "app", "api"));
  const writing = all.filter((p) => WRITE_PATHS.test(readFileSync(p, "utf8")));

  it("finds the sync and recovery routes", () => {
    expect(writing.length).toBeGreaterThanOrEqual(6);
  });

  it.each(writing.map((p) => [p.split("app/api/")[1], p]))("%s declares maxDuration = 60", (_name, p) => {
    expect(readFileSync(p, "utf8")).toMatch(/^export const maxDuration = 60;$/m);
  });
});
