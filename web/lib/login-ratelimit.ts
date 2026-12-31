/**
 * Dashboard login rate-limiting with exponential backoff — port of the Python
 * hevy2garmin.login_ratelimit. Protects POST /api/login from brute-force
 * guessing: tracks failed attempts per client IP (plus a global counter that
 * blunts distributed guessing) and enforces a short lockout that backs off
 * exponentially. State lives in the app_cache key-value table so it survives
 * serverless restarts.
 *
 * Tuned for a single human admin: 5 tries per IP, minute-scale lockouts capped
 * at 15 min. Every attempt is counted atomically before its password is checked
 * (claimAttempt), so parallel requests cannot slip past the limit. All
 * functions are BEST-EFFORT — a storage failure NEVER throws and NEVER locks the
 * admin out (same guarantee as the Python module).
 */
import type { getDb } from "./db";

type Sql = ReturnType<typeof getDb>;

const PREFIX = "login_fail:";
const GLOBAL_KEY = PREFIX + "__global__";

const MAX_FAILS = 5; // per-IP failures before the first lockout
const BASE_SECONDS = 60; // first lockout: 1 minute
const MAX_SECONDS = 15 * 60; // cap per-IP lockout at 15 minutes
const GLOBAL_MAX_FAILS = 50; // aggregate failures (all IPs) before a soft global lockout
const GLOBAL_SECONDS = 15 * 60; // global soft lockout window
const WINDOW_SECONDS = 15 * 60; // counters reset if the last failure is older than this
/**
 * How long a row means anything after its last write. Past it the lockout is over (no lockout is
 * longer than this) and the counter starts again from zero, so the row reads the same as no row.
 */
const EXPIRY_SECONDS = Math.max(WINDOW_SECONDS, MAX_SECONDS, GLOBAL_SECONDS);

interface FailState {
  fails?: number;
  until?: string | null;
  ts?: string | null;
}

async function readState(sql: Sql, key: string): Promise<FailState> {
  try {
    const rows = (await sql`SELECT value FROM app_cache WHERE key = ${key} LIMIT 1`) as Array<{
      value: unknown;
    }>;
    const v = rows[0]?.value;
    return v && typeof v === "object" ? (v as FailState) : {};
  } catch {
    return {};
  }
}

function secondsUntil(iso: string | null | undefined): number {
  if (!iso) return 0;
  const until = Date.parse(iso);
  if (Number.isNaN(until)) return 0;
  const remaining = Math.floor((until - Date.now()) / 1000);
  return remaining > 0 ? remaining : 0;
}

/** Seconds left in this key's lockout, or 0. Best-effort → 0 on any error. */
async function remaining(sql: Sql, key: string): Promise<number> {
  const state = await readState(sql, key);
  return secondsUntil(state.until);
}

/** The state after one more attempt: rolling window + exponential backoff. */
function afterAttempt(state: FailState, now: number, maxFails: number, base: number, cap: number): FailState {
  let fails = Number(state.fails ?? 0);
  if (!state.ts) fails = 0;
  else {
    const last = Date.parse(state.ts);
    if (!Number.isNaN(last) && (now - last) / 1000 > WINDOW_SECONDS) fails = 0;
  }
  fails += 1;
  let untilIso: string | null = null;
  if (fails >= maxFails) {
    const over = fails - maxFails; // 0 on first lockout, grows on repeats
    untilIso = new Date(now + Math.min(base * 2 ** over, cap) * 1000).toISOString();
  }
  return { fails, until: untilIso, ts: new Date(now).toISOString() };
}

/** Compare-and-swap rounds before a contended claim is refused. */
const CLAIM_TRIES = 8;

/**
 * Count one attempt on this key BEFORE the password is compared, atomically.
 *
 * Counting a failure after the comparison let parallel requests all pass the
 * lockout check before any of them was counted, and the read-modify-write
 * lost most of the increments: one burst of requests was one burst of
 * guesses. Here each attempt is a compare-and-swap on the stored value, so
 * every attempt is counted exactly once and none starts while a lockout is in
 * force. Returns false when the attempt must not go ahead: a lockout is in
 * force, or the counter stayed contended (someone is guessing right now). A
 * storage failure still never locks the admin out.
 */
async function claim(sql: Sql, key: string, maxFails: number, base: number, cap: number): Promise<boolean> {
  for (let i = 0; i < CLAIM_TRIES; i++) {
    let current: unknown;
    try {
      const rows = (await sql`SELECT value FROM app_cache WHERE key = ${key} LIMIT 1`) as Array<{ value: unknown }>;
      current = rows[0]?.value;
    } catch {
      return true;
    }
    const state = current && typeof current === "object" ? (current as FailState) : {};
    if (secondsUntil(state.until) > 0) return false;
    const next = afterAttempt(state, Date.now(), maxFails, base, cap);
    try {
      const swapped =
        current === undefined
          ? await sql`
              INSERT INTO app_cache (key, value, updated_at) VALUES (${key}, ${sql.json(next)}, NOW())
              ON CONFLICT (key) DO NOTHING RETURNING key`
          : await sql`
              UPDATE app_cache SET value = ${sql.json(next)}, updated_at = NOW()
              WHERE key = ${key} AND value = ${sql.json(current)}::jsonb RETURNING key`;
      if (swapped.length) return true;
    } catch {
      return true;
    }
  }
  return false;
}

/** Seconds this client must wait before another attempt (0 = allowed). */
export async function lockoutRemaining(sql: Sql, clientKey: string): Promise<number> {
  const perIp = await remaining(sql, PREFIX + clientKey);
  const global = await remaining(sql, GLOBAL_KEY);
  return Math.max(perIp, global);
}

/**
 * Remove the limiter's rows that no longer mean anything, and `alsoKey` whatever its age. A row's
 * key holds the visitor's IP address, so it is kept only as long as the limiter needs it (#884).
 * Best-effort like every other statement here.
 */
async function removeExpired(sql: Sql, alsoKey: string | null = null): Promise<void> {
  try {
    await sql`
      DELETE FROM app_cache
      WHERE key = ${alsoKey}
         OR (left(key, ${PREFIX.length}) = ${PREFIX}
             AND updated_at < NOW() - make_interval(secs => ${EXPIRY_SECONDS}))
    `;
  } catch {
    /* best-effort: a row that stays is removed at the next attempt */
  }
}

/**
 * Count this attempt for the client and for all clients together, before the
 * password is checked. False = refuse the attempt (429) without checking it.
 * A success then clears the client's counter; the global counter counts
 * attempts, which a single admin never comes near.
 * A claim is the only thing that adds a row, so it also removes the rows that
 * no longer mean anything.
 */
export async function claimAttempt(sql: Sql, clientKey: string): Promise<boolean> {
  const allowed =
    (await claim(sql, PREFIX + clientKey, MAX_FAILS, BASE_SECONDS, MAX_SECONDS)) &&
    (await claim(sql, GLOBAL_KEY, GLOBAL_MAX_FAILS, GLOBAL_SECONDS, GLOBAL_SECONDS));
  await removeExpired(sql);
  return allowed;
}

/** Forget this client after a successful login: its row is removed, not set to zero. */
export async function clearFailures(sql: Sql, clientKey: string): Promise<void> {
  await removeExpired(sql, PREFIX + clientKey);
}

/** Human "1 min 30 sec" style cooldown label, as the Python format_cooldown gives it; a number stays with its unit. */
export function formatCooldown(seconds: number): string {
  if (seconds <= 0) return "0\u00a0sec";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m && s) return `${m}\u00a0min ${s}\u00a0sec`;
  if (m) return `${m}\u00a0min`;
  return `${s}\u00a0sec`;
}
