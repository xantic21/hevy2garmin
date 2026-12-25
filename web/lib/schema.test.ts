import { describe, it, expect, beforeEach, vi } from "vitest";
import { ensureSchema, resetSchemaForTests, SCHEMA_LOCK, SCHEMA_STATEMENTS, SCHEMA_TABLES } from "./schema";
import { STRICT_SCHEMA_TABLES } from "./strict-ledger-store";

function runner(failOn?: string) {
  const ran: string[] = [];
  return {
    ran,
    db: {
      unsafe: vi.fn(async (text: string) => {
        ran.push(text);
        if (failOn && text.includes(failOn)) throw new Error(`boom on ${failOn}`);
        return [];
      }),
    },
  };
}

beforeEach(() => resetSchemaForTests());

describe("ensureSchema (#475)", () => {
  it("creates the nine Python tables, hevy_workouts and the strict ledger tables, every statement idempotent", () => {
    const creates = SCHEMA_STATEMENTS.filter((s) => s.startsWith("CREATE TABLE"));
    expect(creates).toHaveLength(10 + STRICT_SCHEMA_TABLES.length);
    // The retired gate F mode's record is no longer created.
    expect(creates.some((s) => s.includes("strict_gate_f"))).toBe(false);
    for (const t of [...SCHEMA_TABLES, ...STRICT_SCHEMA_TABLES]) {
      expect(creates.some((s) => s.includes(`IF NOT EXISTS ${t} (`))).toBe(true);
    }
    for (const s of SCHEMA_STATEMENTS) expect(s).toMatch(/IF NOT EXISTS|CREATE OR REPLACE FUNCTION/);
  });

  it("strict additions only ever add: no DROP, no ALTER of an existing upstream table", () => {
    const strictPart = SCHEMA_STATEMENTS.slice(SCHEMA_STATEMENTS.findIndex((s) => s.includes("strict_bindings")));
    for (const s of strictPart) {
      expect(s).not.toMatch(/\bDROP\b|\bTRUNCATE TABLE\b|ALTER TABLE (synced_workouts|pending_uploads|app_cache)/);
    }
  });

  it("runs every statement in order, once", async () => {
    const { db, ran } = runner();
    expect(await ensureSchema(db)).toBe(true);
    expect(ran).toEqual(SCHEMA_STATEMENTS.map((s) => `${SCHEMA_LOCK};\n${s}`));
  });

  it("is memoised per process: concurrent and later callers share one run", async () => {
    const { db } = runner();
    await Promise.all([ensureSchema(db), ensureSchema(db), ensureSchema(db)]);
    await ensureSchema(db);
    expect(db.unsafe).toHaveBeenCalledTimes(SCHEMA_STATEMENTS.length);
  });

  it("never rejects: a failing statement logs, resolves false, and does not block queries", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = runner("app_cache");
    await expect(ensureSchema(db)).resolves.toBe(false);
    expect(spy).toHaveBeenCalledOnce();
    expect(String(spy.mock.calls[0][0])).toContain("app_cache");
    spy.mockRestore();
  });
});
