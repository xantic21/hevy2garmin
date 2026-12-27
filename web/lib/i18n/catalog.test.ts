/** Every catalog in this folder: German has exactly the English keys, the same kinds of values, and no empty text. */
import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const kind = (v: unknown) => (Array.isArray(v) ? "array" : typeof v);

/** Look-up tables for codes: English shows the code's own words, so only German lists them. */
const GERMAN_ONLY = ["settings.statusNames"];

/** German texts that rightly read like the English ones. */
const SAME_IN_BOTH = ["System", "Status", "VO₂max", "Ledger", "Workout", "Journal", "Sync", "Routine", "Sub"];

function problems(en: unknown, de: unknown, at: string): string[] {
  if (kind(en) !== kind(de)) return [`${at}: en is ${kind(en)}, de is ${kind(de)}`];
  if (typeof de === "string") {
    if (!de.trim()) return [`${at}: empty German text`];
    return de === en && /\p{L}{2}/u.test(de) && !SAME_IN_BOTH.includes(de) ? [`${at}: German equals English: ${de}`] : [];
  }
  if (typeof en !== "object" || en === null) return [];
  const a = en as Record<string, unknown>;
  const b = de as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((key) => {
    if (!Object.hasOwn(a, key)) {
      if (!GERMAN_ONLY.includes(at)) return [`${at}.${key}: missing in en`];
      return typeof b[key] === "string" && b[key].trim() ? [] : [`${at}.${key}: empty German text`];
    }
    if (!Object.hasOwn(b, key)) return [`${at}.${key}: missing in de`];
    return problems(a[key], b[key], `${at}.${key}`);
  });
}

const isCatalog = (v: unknown): v is { en: unknown; de: unknown } => typeof v === "object" && v !== null && "en" in v && "de" in v;
/** Files of this folder that hold no catalog. */
const NOT_CATALOGS = ["index.ts", "server.ts", "server-messages.ts", "schedule.ts"];
const files = readdirSync(__dirname).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !NOT_CATALOGS.includes(f));

describe("catalogs", () => {
  it.each(files)("%s is complete", async (file) => {
    const exported = (await import(/* @vite-ignore */ path.join(__dirname, file))) as Record<string, unknown>;
    const catalogs = Object.entries(exported).filter(([, v]) => isCatalog(v));
    expect(catalogs.length).toBeGreaterThan(0);
    for (const [name, v] of catalogs) {
      const { en, de } = v as { en: unknown; de: unknown };
      expect(problems(en, de, name)).toEqual([]);
    }
  });

  it("negative control: a broken catalog is reported", () => {
    const en = { a: "A", b: "B", c: (n: number) => `${n}`, d: { e: "E" }, f: "F", g: ["x", "y"], i: "Uncertain" };
    const de = { a: "", c: "7", d: {}, f: "F", g: ["x"], h: "H", i: "Uncertain" };
    expect(problems(en, de, "t")).toEqual([
      "t.a: empty German text",
      "t.b: missing in de",
      "t.c: en is function, de is string",
      "t.d.e: missing in de",
      "t.g.1: missing in de",
      "t.i: German equals English: Uncertain",
      "t.h: missing in en",
    ]);
  });
});
