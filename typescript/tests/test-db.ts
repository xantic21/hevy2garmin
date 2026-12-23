/**
 * The one way the engine's Postgres tests get a database. They create and drop
 * schemas, so they take only a throwaway one: a local server and a database
 * whose name ends in "_test". In CI they may not skip: a job without the
 * database fails instead of passing with the lock tests unrun.
 */
export function throwawayDatabase(env: Record<string, string | undefined>): string | undefined {
  const url = env.H2G_TEST_DATABASE_URL;
  if (!url) {
    if (env.CI) throw new Error("H2G_TEST_DATABASE_URL is not set: CI must run the Postgres tests");
    return undefined;
  }
  const { hostname, pathname, searchParams } = new URL(url);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  // A host, hostaddr or dbname parameter would override what was just checked.
  const redirected = ["host", "hostaddr", "dbname", "database"].some((p) => searchParams.has(p));
  if (!local || redirected || !pathname.endsWith("_test")) {
    throw new Error("H2G_TEST_DATABASE_URL must name a local database ending in _test");
  }
  return url;
}
