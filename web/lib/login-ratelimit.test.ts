import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { serverMessage } from "./i18n/server-messages";
import {
  lockoutRemaining,
  claimAttempt,
  clearFailures,
  formatCooldown,
} from "./login-ratelimit";

/**
 * In-memory app_cache stub with the sql tag shape lib/db exposes. Handles the
 * statements the limiter uses: SELECT value ... WHERE key = $, the
 * insert-if-absent and the compare-and-swap
 * UPDATE of a claim, and the DELETE of one key and of expired rows.
 * Every call yields to the event loop first, so parallel claims really interleave.
 * Each row keeps the time of its last write, as updated_at does. `json` is a passthrough.
 */
function fakeSql() {
  const store = new Map<string, unknown>();
  const writtenAt = new Map<string, number>();
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const tag = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    await new Promise((r) => setImmediate(r));
    const q = strings.join("?").replace(/\s+/g, " ").trim();
    if (q.startsWith("SELECT value FROM app_cache")) {
      const key = values[0] as string;
      return store.has(key) ? [{ value: store.get(key) }] : [];
    }
    if (q.includes("INSERT INTO app_cache") && q.includes("DO NOTHING")) {
      const [key, value] = values as [string, unknown];
      if (store.has(key)) return [];
      store.set(key, value);
      writtenAt.set(key, Date.now());
      return [{ key }];
    }
    if (q.startsWith("UPDATE app_cache SET value")) {
      const [value, key, expected] = values as [unknown, string, unknown];
      if (!store.has(key) || !same(store.get(key), expected)) return [];
      store.set(key, value);
      writtenAt.set(key, Date.now());
      return [{ key }];
    }
    if (q.includes("INSERT INTO app_cache")) {
      const [key, value] = values as [string, unknown];
      store.set(key, value);
      writtenAt.set(key, Date.now());
      return [];
    }
    if (q.includes("DELETE FROM app_cache")) {
      const [alsoKey, prefixLength, prefix, seconds] = values as [string | null, number, string, number];
      for (const key of [...store.keys()]) {
        const expired =
          key.slice(0, prefixLength) === prefix && (writtenAt.get(key) ?? 0) < Date.now() - seconds * 1000;
        if (key === alsoKey || expired) {
          store.delete(key);
          writtenAt.delete(key);
        }
      }
      return [];
    }
    throw new Error("unexpected query: " + q);
  }) as unknown as ReturnType<typeof import("./db").getDb>;
  (tag as unknown as { json: <T>(v: T) => T }).json = (v) => structuredClone(v);
  /** Put a row in as it was `ageSeconds` ago, for rows the limiter did not write in this test. */
  const seed = (key: string, value: unknown, ageSeconds: number) => {
    store.set(key, value);
    writtenAt.set(key, Date.now() - ageSeconds * 1000);
  };
  return { tag, store, seed };
}

/** One failed attempt as the route makes it: claimed first, then not cleared. */
const fail = (tag: ReturnType<typeof fakeSql>["tag"], ip = IP) => claimAttempt(tag, ip);

const IP = "1.2.3.4";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-08-31T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("login-ratelimit", () => {
  it("allows attempts until 5 failures, then locks out with backoff", async () => {
    const { tag } = fakeSql();
    expect(await lockoutRemaining(tag, IP)).toBe(0);
    for (let i = 0; i < 4; i++) await fail(tag);
    expect(await lockoutRemaining(tag, IP)).toBe(0); // 4 fails: still allowed
    await fail(tag); // 5th → first lockout (60s)
    const r = await lockoutRemaining(tag, IP);
    expect(r).toBeGreaterThan(0);
    expect(r).toBeLessThanOrEqual(60);
  });

  it("backs off exponentially on repeated lockouts, capped at 15 min", async () => {
    const { tag } = fakeSql();
    for (let i = 0; i < 5; i++) await fail(tag); // 5th → 60 s
    let t = Date.parse("2026-08-31T12:00:00Z");
    const after = async () => {
      t += ((await lockoutRemaining(tag, IP)) + 1) * 1000; // wait the lockout out
      vi.setSystemTime(new Date(t));
      expect(await fail(tag)).toBe(true); // allowed again, and fails again
      return lockoutRemaining(tag, IP);
    };
    expect(await after()).toBe(120);
    expect(await after()).toBe(240);
    expect(await after()).toBe(480);
    expect(await after()).toBe(15 * 60); // 960 s, capped at 15 min
  });

  it("clearFailures resets the counter", async () => {
    const { tag } = fakeSql();
    for (let i = 0; i < 5; i++) await fail(tag);
    expect(await lockoutRemaining(tag, IP)).toBeGreaterThan(0);
    await clearFailures(tag, IP);
    expect(await lockoutRemaining(tag, IP)).toBe(0);
  });

  it("the rolling window resets stale counters", async () => {
    const { tag } = fakeSql();
    for (let i = 0; i < 4; i++) await fail(tag);
    vi.setSystemTime(new Date("2026-08-31T12:20:00Z")); // 20 min later > 15 min window
    await fail(tag); // counts as the 1st in a fresh window
    expect(await lockoutRemaining(tag, IP)).toBe(0);
  });

  it("refuses an attempt while a lockout is in force, without counting it", async () => {
    const { tag, store } = fakeSql();
    for (let i = 0; i < 5; i++) expect(await fail(tag)).toBe(true);
    const before = JSON.stringify(store.get("login_fail:" + IP));
    expect(await claimAttempt(tag, IP)).toBe(false);
    expect(JSON.stringify(store.get("login_fail:" + IP))).toBe(before);
  });

  it("counts every one of many parallel attempts: at most 5 go ahead", async () => {
    const { tag, store } = fakeSql();
    const results = await Promise.all(Array.from({ length: 40 }, () => claimAttempt(tag, IP)));
    expect(results.filter(Boolean)).toHaveLength(5);
    expect((store.get("login_fail:" + IP) as { fails: number }).fails).toBe(5);
    expect(await lockoutRemaining(tag, IP)).toBeGreaterThan(0);
  });

  it("the global counter stops attempts spread over many clients", async () => {
    const { tag } = fakeSql();
    const ips = Array.from({ length: 60 }, (_, i) => `10.0.0.${i}`);
    let allowed = 0;
    for (const ip of ips) if (await claimAttempt(tag, ip)) allowed++;
    expect(allowed).toBe(50);
  });

  it("a successful login removes the visitor's row", async () => {
    const { tag, store } = fakeSql();
    await fail(tag);
    expect(store.has("login_fail:" + IP)).toBe(true);
    await clearFailures(tag, IP);
    expect(store.has("login_fail:" + IP)).toBe(false);
  });

  it("a row is removed once its window has passed, at the next failure", async () => {
    const { tag, store } = fakeSql();
    await fail(tag);
    vi.setSystemTime(new Date("2026-08-31T12:15:01Z")); // 15 min and 1 s later
    await fail(tag, "5.6.7.8");
    expect(store.has("login_fail:" + IP)).toBe(false);
    expect(store.has("login_fail:5.6.7.8")).toBe(true);
    expect(store.has("login_fail:__global__")).toBe(true);
  });

  it("a row inside its window stays, and so does its lockout", async () => {
    const { tag, store } = fakeSql();
    // The tenth failure after nine earlier ones locks for the longest time there is, 15 minutes.
    store.set("login_fail:" + IP, { fails: 9, until: null, ts: new Date().toISOString() });
    await fail(tag);
    expect(await lockoutRemaining(tag, IP)).toBe(15 * 60);
    vi.setSystemTime(new Date("2026-08-31T12:14:59Z")); // 1 s before the lockout ends
    await fail(tag, "5.6.7.8");
    await clearFailures(tag, "9.9.9.9");
    expect(store.has("login_fail:" + IP)).toBe(true);
    expect(await lockoutRemaining(tag, IP)).toBeGreaterThan(0);
  });

  it("removes only its own rows, whatever their age", async () => {
    const { tag, store, seed } = fakeSql();
    seed("user_profile", { timezone: "Europe/Berlin" }, 90 * 24 * 3600);
    seed("login_failures_report", { note: "another feature's key with a similar name" }, 90 * 24 * 3600);
    seed("login_fail:203.0.113.7", { fails: 0, until: null, ts: null }, 90 * 24 * 3600);
    await fail(tag);
    await clearFailures(tag, IP);
    expect([...store.keys()].sort()).toEqual(["login_fail:__global__", "login_failures_report", "user_profile"]);
  });

  it("never throws when storage fails (best-effort)", async () => {
    const broken = (async () => {
      throw new Error("db down");
    }) as unknown as ReturnType<typeof import("./db").getDb>;
    (broken as unknown as { json: <T>(v: T) => T }).json = (v) => v;
    await expect(claimAttempt(broken, IP)).resolves.toBe(true);
    await expect(clearFailures(broken, IP)).resolves.toBeUndefined();
    expect(await lockoutRemaining(broken, IP)).toBe(0);
  });
});

describe("formatCooldown", () => {
  it("formats minutes and seconds", () => {
    expect(formatCooldown(0)).toBe("0\u00a0sec");
    expect(formatCooldown(45)).toBe("45\u00a0sec");
    expect(formatCooldown(60)).toBe("1\u00a0min");
    expect(formatCooldown(90)).toBe("1\u00a0min 30\u00a0sec");
    // A number never stands alone at the end of a line, in German either.
    expect(serverMessage(`Too many attempts. Try again in ${formatCooldown(59)}.`, "de")).toBe("Zu viele Versuche. Versuche es in 59\u00a0s erneut.");
  });
});
