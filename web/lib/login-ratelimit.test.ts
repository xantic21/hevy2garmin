import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  lockoutRemaining,
  claimAttempt,
  clearFailures,
  formatCooldown,
} from "./login-ratelimit";

/**
 * In-memory app_cache stub with the sql tag shape lib/db exposes. Handles the
 * statements the limiter uses: the SELECT, the insert-if-absent and the
 * compare-and-swap UPDATE of a claim, and clearFailures' upsert. Every call
 * yields to the event loop first, so parallel claims really interleave.
 */
function fakeSql() {
  const store = new Map<string, unknown>();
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
      return [{ key }];
    }
    if (q.startsWith("UPDATE app_cache SET value")) {
      const [value, key, expected] = values as [unknown, string, unknown];
      if (!store.has(key) || !same(store.get(key), expected)) return [];
      store.set(key, value);
      return [{ key }];
    }
    if (q.includes("INSERT INTO app_cache")) {
      const [key, value] = values as [string, unknown];
      store.set(key, value);
      return [];
    }
    throw new Error("unexpected query: " + q);
  }) as unknown as ReturnType<typeof import("./db").getDb>;
  (tag as unknown as { json: <T>(v: T) => T }).json = (v) => structuredClone(v);
  return { tag, store };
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

  it("never throws when storage fails (best-effort)", async () => {
    const broken = (async () => {
      throw new Error("db down");
    }) as unknown as ReturnType<typeof import("./db").getDb>;
    (broken as unknown as { json: <T>(v: T) => T }).json = (v) => v;
    await expect(claimAttempt(broken, IP)).resolves.toBe(true);
    expect(await lockoutRemaining(broken, IP)).toBe(0);
  });
});

describe("formatCooldown", () => {
  it("formats minutes and seconds", () => {
    expect(formatCooldown(0)).toBe("0 sec");
    expect(formatCooldown(45)).toBe("45 sec");
    expect(formatCooldown(60)).toBe("1 min");
    expect(formatCooldown(90)).toBe("1 min 30 sec");
  });
});
