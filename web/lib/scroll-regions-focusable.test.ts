/**
 * Every scrollable wrapper in the dashboard can be reached by keyboard and is named
 * (axe scrollable-region-focusable, WCAG 2.1.1). Gate E's axe scan only sees the
 * regions its synthetic data makes scrollable; this source check covers every one,
 * whatever the data. Found when the Sync log first rendered in the rehearsal
 * (IIOA-HEVY2GARMIN-01, #22); the same wrapper existed without focus in three more
 * places.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");
const SCROLLABLE = /overflow-(?:x-|y-)?auto/;
const SCROLLABLE_ALL = /overflow-(?:x-|y-)?auto/g;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" ? [] : sources(full);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [full] : [];
  });
}

/** The JSX opening tags whose className makes them scrollable. */
function scrollableTags(text: string): string[] {
  const tags: string[] = [];
  for (const m of text.matchAll(/<[A-Za-z][^<>]*?className="[^"]*"[^<>]*>/g)) {
    const className = /className="([^"]*)"/.exec(m[0])?.[1] ?? "";
    if (SCROLLABLE.test(className)) tags.push(m[0]);
  }
  return tags;
}

describe("scrollable regions are keyboard-focusable and named", () => {
  const files = ["app", "components"].flatMap((d) => sources(path.join(ROOT, d)));

  it("finds the dashboard's scrollable wrappers (the check is not vacuous)", () => {
    const all = files.flatMap((f) => scrollableTags(readFileSync(f, "utf8")));
    expect(all.length).toBeGreaterThanOrEqual(6);
  });

  it.each(files.map((f) => [path.relative(ROOT, f), f]))("%s", (_rel, file) => {
    const text = readFileSync(file, "utf8");
    // Fail closed: every overflow-*auto in the file must sit in a className="…" this check
    // parses. A form it cannot read (a template string, cn(), a style object) fails here
    // instead of passing unchecked.
    const parsed = scrollableTags(text).reduce((n, tag) => n + (tag.match(SCROLLABLE_ALL)?.length ?? 0), 0);
    expect(parsed).toBe(text.match(SCROLLABLE_ALL)?.length ?? 0);
    for (const tag of scrollableTags(text)) {
      expect(tag).toContain("tabIndex={0}");
      expect(tag).toContain('role="region"');
      expect(tag).toMatch(/aria-label="[^"]+"/);
    }
  });

  it("flags a wrapper without focus", () => {
    expect(scrollableTags('<div className="overflow-x-auto rounded">')).toHaveLength(1);
    expect(scrollableTags('<div className="rounded">')).toHaveLength(0);
  });

  it("does not parse other forms, so they fail the per-file count instead of passing unchecked", () => {
    const unparsed = "<div className={`overflow-x-auto ${x}`}>";
    expect(scrollableTags(unparsed)).toHaveLength(0);
    expect(unparsed.match(SCROLLABLE_ALL)).toHaveLength(1);
  });
});
