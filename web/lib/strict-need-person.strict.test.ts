/** The list on Workouts counts what waits for a person: never a verified merge (audit N37). With Postgres: strict-e2e.db.strict.test.ts. */
import { expect, it, vi } from "vitest";

const bindings = vi.hoisted(() => ({ list: [] as Array<{ state: string }> }));
vi.mock("./strict-ledger-store", () => ({ postgresStrictLedger: () => ({ listBindings: async () => bindings.list }), strictSchemaReady: vi.fn() }));

import { strictNeedPerson } from "./strict-sync";

it.each([
  [[], 0],
  [["verified", "verified"], 0],
  [["verified", "claimed", "needs_review", "verified"], 2],
] as Array<[string[], number]>)("of %j it counts %i", async (states, expected) => {
  bindings.list = states.map((state) => ({ state }));
  expect(await strictNeedPerson({} as never)).toBe(expected);
});
