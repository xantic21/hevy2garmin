import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { claimAttempt, clearFailures, lockoutRemaining } from "./login-ratelimit";
import { SCHEMA_STATEMENTS } from "./schema";

/**
 * The login limiter against a real Postgres, because what is under test is
 * whether parallel requests can slip past it, and only a real database with
 * real concurrent connections can answer that. Before the compare-and-swap
 * claim, a burst of parallel wrong passwords all passed the lockout check and
 * most of their failures were lost in a read-modify-write race.
 *
 * Runs only when TEST_DATABASE_URL names a database it may write to; it
 * creates the schema there and deletes only the keys it made (the global
 * counter only if it did not exist before).
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("login limiter against Postgres", () => {
  let db: ReturnType<typeof postgres>;
  let sql: Parameters<typeof claimAttempt>[0];
  const run = `t${Date.now()}`;
  const keys: string[] = [];
  let globalExisted = true;

  beforeAll(async () => {
    db = postgres(url!, { prepare: false, onnotice: () => {}, max: 20 });
    for (const s of SCHEMA_STATEMENTS) await db.unsafe(s);
    globalExisted = (await db`SELECT 1 FROM app_cache WHERE key = 'login_fail:__global__'`).length > 0;
    const tag = ((strings: TemplateStringsArray, ...values: unknown[]) =>
      (db as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown[]>)(strings, ...values).then((r) =>
        Array.from(r),
      )) as unknown as typeof sql;
    (tag as unknown as { json: (v: unknown) => unknown }).json = (v) => (db as unknown as { json: (v: unknown) => unknown }).json(v);
    sql = tag;
  });

  afterAll(async () => {
    if (keys.length) await db`DELETE FROM app_cache WHERE key IN ${db(keys.map((k) => "login_fail:" + k))}`;
    if (!globalExisted) await db`DELETE FROM app_cache WHERE key = 'login_fail:__global__'`;
    await db.end();
  });

  it("lets at most 5 of 40 parallel attempts from one client go ahead, each counted before it goes", async () => {
    const ip = `${run}-burst`;
    keys.push(ip);
    const results = await Promise.all(Array.from({ length: 40 }, () => claimAttempt(sql, ip)));
    const allowed = results.filter(Boolean).length;
    const [row] = await db`SELECT value FROM app_cache WHERE key = ${"login_fail:" + ip}`;
    const fails = (row.value as { fails: number }).fails;
    // Every attempt that went ahead was counted first; none went ahead past the fifth.
    expect(allowed).toBeGreaterThan(0);
    expect(allowed).toBeLessThanOrEqual(fails);
    expect(fails).toBeLessThanOrEqual(5);
    if (fails === 5) expect(await lockoutRemaining(sql, ip)).toBeGreaterThan(55);
  });

  it("a cleared client starts again from zero", async () => {
    const ip = `${run}-clear`;
    keys.push(ip);
    await clearFailures(sql, ip);
    expect(await claimAttempt(sql, ip)).toBe(true);
    const [row] = await db`SELECT value FROM app_cache WHERE key = ${"login_fail:" + ip}`;
    expect((row.value as { fails: number }).fails).toBe(1);
  });
});
