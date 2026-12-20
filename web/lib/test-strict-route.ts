/**
 * Requests for the /api/strict/* operator route tests. A mutating operator
 * route needs the same origin, a JSON body and a signed-in session
 * (lib/strict-ops-route.ts); these build exactly that, so each test changes
 * only the one thing it is about. Synthetic values only.
 *
 * The session is a real cookie signed with the test's own synthetic
 * H2G_PASSWORD, checked by the real strictAuthorized, so "unauthenticated is
 * refused" exercises the production check rather than a mock of it. The tests
 * mock `next/headers` to hand the cookie over (`cookieJar.value`).
 */
import { vi } from "vitest";
import { signSession } from "./auth";

export const TEST_ORIGIN = "http://localhost:8096";
export const TEST_PASSWORD = "synthetic-operator-password";

/** The cookie the mocked next/headers hands to strictAuthorized; undefined = not signed in. */
export const cookieJar: { value: string | undefined } = { value: undefined };

/** Auth on with a synthetic password, strict mode (no mode variables), not signed in. */
export function resetOperatorEnv(): void {
  vi.unstubAllEnvs();
  for (const k of ["H2G_SYNC_MODE", "H2G_LEGACY_UPSTREAM_ACK", "HEVY2GARMIN_SECRET", "H2G_SECRET", "H2G_PASSWORD_HASH", "VERCEL", "CRON_SECRET"]) vi.stubEnv(k, "");
  vi.stubEnv("H2G_PASSWORD", TEST_PASSWORD);
  vi.stubEnv("NODE_ENV", "test");
  cookieJar.value = undefined;
}

/** Sign in: a valid session cookie for the synthetic password (epoch 0). */
export async function signIn(): Promise<void> {
  cookieJar.value = await signSession(0);
}

/** The legacy upstream mode, in which the operator routes do not exist (409). */
export function legacyMode(): void {
  vi.stubEnv("H2G_SYNC_MODE", "legacy_upstream");
  vi.stubEnv("H2G_LEGACY_UPSTREAM_ACK", "uploads-and-deletes-allowed");
}

/** A same-origin JSON POST, as the dashboard sends it. */
export function operatorPost(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${TEST_ORIGIN}${path}`, {
    method: "POST",
    headers: { host: "localhost:8096", origin: TEST_ORIGIN, "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** A same-origin GET. */
export function operatorGet(path: string): Request {
  return new Request(`${TEST_ORIGIN}${path}`, { headers: { host: "localhost:8096" } });
}
