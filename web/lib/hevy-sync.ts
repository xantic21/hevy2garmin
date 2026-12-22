/**
 * Hevy READ wrappers — the SAFE half of the sync engine.
 *
 * This module ONLY reads from the Hevy API (workout count + full workout list).
 * It never writes to Hevy, never touches Garmin, and never uploads a FIT. The
 * upload half of the pipeline (generateFit / uploadFit / rename / delete) lives
 * elsewhere and is deliberately excluded here — a bad Garmin upload creates a
 * duplicate Garmin/Strava activity, a hard user constraint, so the read side is
 * kept isolated and testable.
 *
 * The Hevy API key is resolved (in order):
 *   1. the `key` argument, if given;
 *   2. process.env.HEVY_API_KEY;
 *   3. the `platform_credentials` row where platform='hevy' (credentials.api_key),
 *      matching how the Python config.py resolves it.
 */
import { HevyClient, HevyAuthError } from "hevy2garmin";
import { getDb } from "./db";
import { CredentialVaultError, readCredentials } from "./credential-vault";
import { stagingMode } from "./staging-mode";
import { STAGING_HEVY_KEY } from "./staging-simulator";
import { ensureStrictFirewall } from "./strict-sync";

/**
 * Read the stored Hevy API key from platform_credentials (platform='hevy'),
 * decrypted by the credential vault. A database that is unreachable or has no
 * table yet means "no key"; a vault refusal (plaintext in strict mode, a
 * missing or wrong key, a tampered row) is reported as itself.
 */
async function keyFromDb(): Promise<string | null> {
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return null;
  }
  let creds: Record<string, unknown> | null;
  try {
    creds = await readCredentials(sql, "hevy");
  } catch (err) {
    if (err instanceof CredentialVaultError) throw err;
    return null;
  }
  const apiKey = creds?.api_key;
  return typeof apiKey === "string" && apiKey.trim() ? apiKey.trim() : null;
}

/** Resolve the Hevy API key (arg → env → DB), or null. Exposed for raw calls. */
export async function resolveHevyKey(key?: string | null): Promise<string | null> {
  // Synthetic staging: a placeholder key the simulator answers; no real key is ever read.
  if (stagingMode()) return STAGING_HEVY_KEY;
  const explicit = key?.trim();
  const fromEnv = process.env.HEVY_API_KEY?.trim();
  return explicit || fromEnv || (await keyFromDb());
}

/**
 * Build a HevyClient. Resolves the API key from the argument, then the
 * HEVY_API_KEY env var, then the platform_credentials table. Throws when no key
 * can be found so callers can surface a clear "connect Hevy first" error.
 */
export async function getHevyClient(key?: string | null): Promise<HevyClient> {
  if (stagingMode()) {
    ensureStrictFirewall(); // routes Hevy traffic to the simulator
    return new HevyClient(STAGING_HEVY_KEY);
  }
  const explicit = key?.trim();
  const fromEnv = process.env.HEVY_API_KEY?.trim();
  const apiKey = explicit || fromEnv || (await keyFromDb());
  if (!apiKey) {
    throw new Error("No Hevy API key available (arg, HEVY_API_KEY, or platform_credentials).");
  }
  return new HevyClient(apiKey);
}

/** READ-only: total number of workouts Hevy reports for this account. */
export async function fetchWorkoutCount(key?: string | null): Promise<number> {
  const client = await getHevyClient(key);
  return client.getWorkoutCount();
}

/**
 * READ-only: fetch the full paginated workout history from Hevy.
 * Thin passthrough to HevyClient.getAllWorkouts, which walks every page.
 */
export async function fetchAllWorkouts(key?: string | null, until?: number): Promise<HevyWorkout[]> {
  const client = await getHevyClient(key);
  return withKeyStatus(async () => (await client.getAllWorkouts(1, 10, until)) as HevyWorkout[]);
}

/**
 * The same list WITHOUT recording the key's status. For strict-mode dry runs
 * and the read-only duplicate audit, which must not write sync bookkeeping.
 */
export async function fetchAllWorkoutsReadOnly(key?: string | null): Promise<HevyWorkout[]> {
  const client = await getHevyClient(key);
  return (await client.getAllWorkouts()) as HevyWorkout[];
}

/**
 * Record whether Hevy accepted the key, so a revoked one stops being invisible.
 *
 * When a key expires or is revoked, the scheduled sync keeps firing and every
 * run fails the same way, with nothing on the dashboard saying the key is the
 * reason. The user sees syncing stop and has no way to learn why (#605).
 *
 * Marking the credential disconnected puts that on the dashboard, in the place
 * that already shows whether Hevy is connected, with no new concept for the
 * user to learn.
 *
 * It does NOT turn auto-sync off, which is what the issue originally proposed,
 * borrowed from a Python code path that has not run since #514. Disabling is a
 * decision taken on the user's behalf from a single signal, and it does not
 * undo itself: a key fixed later would leave the schedule off until the user
 * noticed, which is the same silent failure in the other direction. This status
 * clears itself on the next successful call.
 */
async function withKeyStatus<T>(run: () => Promise<T>): Promise<T> {
  try {
    const out = await run();
    await setHevyKeyStatus("active");
    return out;
  } catch (err) {
    if (err instanceof HevyAuthError) await setHevyKeyStatus("disconnected");
    throw err;
  }
}

/** Best-effort: a status write must never fail the sync it is reporting on. */
async function setHevyKeyStatus(status: "active" | "disconnected"): Promise<void> {
  try {
    const sql = getDb();
    // RETURNING, not the driver's row count: getDb() hands back a plain array,
    // so a `count` property never survives to here.
    const updated = await sql`
      UPDATE platform_credentials SET status = ${status} WHERE platform = 'hevy'
      RETURNING platform
    `;
    // A key from HEVY_API_KEY has no row to mark, so a rejected one would stay
    // invisible. Write a row that holds only the status, never the key.
    if (updated.length === 0 && process.env.HEVY_API_KEY?.trim()) {
      await sql`
        INSERT INTO platform_credentials (platform, auth_type, credentials, status)
        VALUES ('hevy', 'api_key', '{}'::jsonb, ${status})
        ON CONFLICT (platform) DO NOTHING
      `;
    }
  } catch {
    // No database, or no row yet. Either way the sync's own outcome stands.
  }
}

/**
 * The subset of a raw Hevy workout the SAFE sync side reads. Hevy returns many
 * more fields; only `id` is required for dedup, the rest are best-effort display.
 */
export interface HevyWorkout {
  id: string;
  title?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  updated_at?: string | null;
  // Hevy payloads carry additional fields we don't type here.
  [key: string]: unknown;
}
