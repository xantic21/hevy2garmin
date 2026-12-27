/**
 * One date formatter for the server and the browser (lib/format-date.ts). The
 * pages formatted with the host's own zone and locale, so Vercel (UTC) and the
 * user's browser wrote the same instant differently.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { displayTimeZone, formatDate } from "./format-date";

const LATE = "2026-10-07T23:30:00Z";
const hostZone = process.env.TZ;

afterEach(() => {
  if (hostZone === undefined) delete process.env.TZ;
  else process.env.TZ = hostZone;
});

describe("formatDate", () => {
  it("renders one instant identically for a given zone, whatever the host's own zone", () => {
    process.env.TZ = "Pacific/Auckland";
    const fromAuckland = formatDate(LATE, "Europe/Berlin");
    process.env.TZ = "America/Los_Angeles";
    const fromLosAngeles = formatDate(new Date(LATE), "Europe/Berlin");
    expect(fromAuckland).toBe("Oct\u00a08, 01:30");
    expect(fromLosAngeles).toBe(fromAuckland);
  });

  it("differs between zones", () => {
    expect(formatDate(LATE, "Europe/Berlin")).toBe("Oct\u00a08, 01:30");
    expect(formatDate(LATE, "America/New_York")).toBe("Oct\u00a07, 19:30");
    expect(formatDate(LATE, "Europe/Berlin", "dateTimeYear")).toBe("Oct\u00a08, 2026, 01:30");
    expect(formatDate(LATE, "America/New_York", "date")).toBe("Oct\u00a07, 2026");
  });

  it("falls back to UTC, and says so, when no valid zone is saved", () => {
    for (const zone of [null, undefined, "", "  ", "Not/AZone"]) {
      expect(displayTimeZone(zone)).toBe("UTC");
      expect(formatDate(LATE, zone)).toBe("Oct\u00a07, 23:30\u00a0UTC");
    }
    expect(formatDate(LATE, null, "date")).toBe("Oct\u00a07, 2026");
  });

  it("accepts a saved zone in any spelling the runtime knows", () => {
    expect(displayTimeZone(" europe/berlin ")).toBe("Europe/Berlin");
    expect(formatDate(LATE, "europe/berlin")).toBe("Oct\u00a08, 01:30");
  });

  it("uses a 24-hour clock, so midnight is 00, not 24 or 12 AM", () => {
    expect(formatDate("2026-10-07T00:05:00Z", "UTC")).toBe("Oct\u00a07, 00:05\u00a0UTC");
  });

  it("answers the placeholder for a missing or invalid date", () => {
    expect(formatDate(null, "UTC")).toBe("—");
    expect(formatDate("", "UTC")).toBe("—");
    expect(formatDate("not a date", "UTC")).toBe("—");
    expect(formatDate(null, "UTC", "date", "")).toBe("");
  });
});

describe("no page formats a date with the host's locale and zone", () => {
  const ROOT = path.resolve(__dirname, "..");
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) return name === "node_modules" ? [] : sources(full);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
    });
  const HOST_FORMAT = /\.toLocale(?:Date|Time)String\(|\.toLocaleString\(\s*undefined/;

  it.each(["app", "components"].flatMap((d) => sources(path.join(ROOT, d))).map((f) => [path.relative(ROOT, f), f]))("%s", (_rel, file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(HOST_FORMAT);
  });
});
