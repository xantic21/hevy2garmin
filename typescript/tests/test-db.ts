/**
 * The one way the engine's Postgres tests get a database. They create, empty and
 * drop tables, so they take only a throwaway one: a local server and a database
 * whose name ends in "_test", and they work in a schema of their own. In CI they
 * may not skip: a job without the database fails instead of passing with the
 * lock tests unrun.
 */
export function throwawayDatabase(env: Record<string, string | undefined>): string | undefined {
  const raw = env.H2G_TEST_DATABASE_URL;
  if (!raw) {
    if (env.CI && !["false", "0"].includes(env.CI)) throw new Error("H2G_TEST_DATABASE_URL is not set: CI must run the Postgres tests");
    return undefined;
  }
  const url = new URL(raw);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  // A host, hostaddr or dbname parameter would override what was just checked.
  const redirected = ["host", "hostaddr", "dbname", "database"].some((p) => url.searchParams.has(p));
  if (!local || redirected || !url.pathname.endsWith("_test")) {
    throw new Error("H2G_TEST_DATABASE_URL must name a local database ending in _test");
  }
  // "options" can set a search_path that wins over the test's own schema.
  if (!url.searchParams.has("options")) return raw;
  url.searchParams.delete("options");
  return url.toString();
}

/**
 * Stop unless unqualified table names resolve to the test's own schema, so that
 * no statement of the code under test can reach another schema's tables.
 */
export async function assertTestSchema(query: () => Promise<ReadonlyArray<object>>, schema: string): Promise<void> {
  const current = ((await query())[0] as { schema?: unknown } | undefined)?.schema;
  if (current !== schema) throw new Error(`the test connection works in schema ${String(current)}, not in ${schema}`);
}
