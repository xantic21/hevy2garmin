/**
 * Every scrollable wrapper in the dashboard can be reached by keyboard and is named
 * (axe scrollable-region-focusable, WCAG 2.1.1). Gate E's axe scan only sees the
 * regions its synthetic data makes scrollable; this source check covers every one,
 * whatever the data. Found when the Sync log first rendered in the rehearsal
 * (IIOA-HEVY2GARMIN-01, #22); the same wrapper existed without focus in three more
 * places.
 *
 * The same reasoning covers two more rules that only show while something runs or
 * a panel is open, which the axe scan does not reach: every progress bar has an
 * accessible name (axe aria-progressbar-name, WCAG 4.1.2), and every <label> is
 * tied to its control, by htmlFor matching an id in the same file or by wrapping it
 * (WCAG 1.3.1, 4.1.2). Found on the Sync all and routine progress bars and the
 * routine schedule date field (UX review, December 2026).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");
const SCROLLABLE = /overflow-(?:x-|y-)?(?:auto|scroll)/;
const SCROLLABLE_ALL = /overflow-(?:x-|y-)?(?:auto|scroll)/g;
// Every inline overflow, overflowX or overflowY property and its value, up to a comma, brace
// or line end. Only a literal non-scrolling value is readable; anything else fails.
const STYLE_OVERFLOW_ALL = /overflow[XY]?\s*:\s*([^,}\n]+)/g;
const NON_SCROLLING = /^(["'`])(?:hidden|visible|clip)\1$/;
// The shorthand property `{ overflow }` or `{ overflowX, … }` takes its value from a variable,
// which this check cannot read, so it fails too. A style spread from another module stays a
// per-file limit; gate E's axe scan covers that case at runtime. The pattern also hits code
// that is not a style, such as `const { overflow } = props`: rename that identifier.
const STYLE_OVERFLOW_SHORTHAND_ALL = /[{,]\s*overflow[XY]?\s*(?=[,}])/g;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" ? [] : sources(full);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [full] : [];
  });
}

/** The JSX opening tags whose className="…" makes them scrollable. */
function scrollableTags(text: string): string[] {
  const tags: string[] = [];
  for (const m of text.matchAll(/<[A-Za-z][^<>]*?className="[^"]*"[^<>]*>/g)) {
    const className = /className="([^"]*)"/.exec(m[0])?.[1] ?? "";
    if (SCROLLABLE.test(className)) tags.push(m[0]);
  }
  return tags;
}

/**
 * Everything in one source file that breaks the rule, fail-closed:
 * - an overflow-*auto/scroll class outside a className="…" this check parses
 *   (a template string, cn(), clsx()) cannot be checked, so it is a violation;
 * - an inline overflow style whose value is not a literal hidden, visible or clip
 *   (auto, scroll, overlay, a ternary, a variable) is a violation;
 * - a parsed scrollable tag needs tabIndex={0}, role="region" and an aria-label.
 */
export function violations(text: string): string[] {
  const out: string[] = [];
  const tags = scrollableTags(text);
  const parsed = tags.reduce((n, tag) => n + (tag.match(SCROLLABLE_ALL)?.length ?? 0), 0);
  const raw = text.match(SCROLLABLE_ALL)?.length ?? 0;
  if (parsed !== raw) out.push(`unparsed scrollable class (${raw - parsed} of ${raw})`);
  for (const m of text.matchAll(STYLE_OVERFLOW_ALL)) {
    if (!NON_SCROLLING.test(m[1].trim())) out.push(`inline overflow style: ${m[0].trim()}`);
  }
  for (const m of text.matchAll(STYLE_OVERFLOW_SHORTHAND_ALL)) {
    out.push(`inline overflow shorthand: ${m[0].replace(/^[{,]\s*/, "").trim()}`);
  }
  for (const tag of tags) {
    if (!tag.includes("tabIndex={0}")) out.push(`no tabIndex={0}: ${tag}`);
    if (!tag.includes('role="region"')) out.push(`no role="region": ${tag}`);
    if (!/\baria-label=(?:"[^"]+"|\{[^}]+\})/.test(tag)) out.push(`no aria-label: ${tag}`);
  }
  return out;
}

const PROGRESSBAR = /role=["'{]+progressbar\b|<progress\b/;
const PROGRESSBAR_ALL = new RegExp(PROGRESSBAR.source, "g");
const NAMED = /\baria-label(?:ledby)?=(?:"[^"]+"|\{[^}]+\})/;

/**
 * Progress bars without an accessible name, fail-closed: a role="progressbar" or
 * <progress> that is not inside a single opening tag this check can read (one with
 * an arrow function or a nested tag in it) cannot be checked, so it is a violation.
 */
export function unnamedProgressbars(text: string): string[] {
  const out: string[] = [];
  const tags = [...text.matchAll(/<[A-Za-z][^<>]*>/g)].map((m) => m[0]).filter((t) => PROGRESSBAR.test(t));
  const raw = text.match(PROGRESSBAR_ALL)?.length ?? 0;
  const parsed = tags.reduce((n, tag) => n + (tag.match(PROGRESSBAR_ALL)?.length ?? 0), 0);
  if (parsed !== raw) out.push(`unparsed progress bar (${raw - parsed} of ${raw})`);
  for (const tag of tags) if (!NAMED.test(tag)) out.push(`progress bar without aria-label: ${tag.replace(/\s+/g, " ")}`);
  return out;
}

/**
 * Labels not tied to a control: a <label> needs htmlFor whose value is some
 * element's id in the same file, or must wrap the <input>, <select> or <textarea>
 * it names. A label beside its field (the routine schedule's Date) names nothing.
 */
export function orphanLabels(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/<label\b[^<>]*>/g)) {
    const htmlFor = /\bhtmlFor=("[^"]*"|\{[^}]*\})/.exec(m[0])?.[1];
    if (htmlFor) {
      if (!text.includes(`id=${htmlFor}`)) out.push(`label htmlFor=${htmlFor} matches no id`);
      continue;
    }
    const end = text.indexOf("</label>", m.index);
    const inner = end < 0 ? "" : text.slice(m.index + m[0].length, end);
    if (!/<(?:input|select|textarea)\b/.test(inner)) out.push(`label without a control: ${m[0]}${inner.trim().slice(0, 40)}`);
  }
  return out;
}

describe("scrollable regions are keyboard-focusable and named", () => {
  const files = ["app", "components"].flatMap((d) => sources(path.join(ROOT, d)));

  it("finds the dashboard's scrollable wrappers (the check is not vacuous)", () => {
    const all = files.flatMap((f) => scrollableTags(readFileSync(f, "utf8")));
    expect(all.length).toBeGreaterThanOrEqual(6);
  });

  it.each(files.map((f) => [path.relative(ROOT, f), f]))("%s", (_rel, file) => {
    expect(violations(readFileSync(file, "utf8"))).toEqual([]);
  });
});

describe("the rule itself (positive and negative cases)", () => {
  const ok = '<div className="overflow-x-auto rounded" tabIndex={0} role="region" aria-label="Log">';

  it("accepts a focusable, named wrapper and a non-scrolling style", () => {
    expect(violations(ok)).toEqual([]);
    expect(violations('<div className="overflow-y-scroll" tabIndex={0} role="region" aria-label="X">')).toEqual([]);
    for (const style of ['style={{ overflow: "hidden" }}', "style={{overflowX:'visible'}}", "style={{ overflowY: `clip` }}"]) {
      expect(violations(style)).toEqual([]);
    }
    expect(violations('<div className="overflow-hidden rounded">')).toEqual([]);
  });

  it("flags a wrapper without focus, role or name", () => {
    expect(violations('<div className="overflow-x-auto rounded">')).toHaveLength(3);
    expect(violations('<div className="overflow-x-auto" tabIndex={0} role="region">')).toEqual([
      'no aria-label: <div className="overflow-x-auto" tabIndex={0} role="region">',
    ]);
  });

  it("flags scrollable classes it cannot parse", () => {
    for (const form of [
      "<div className={`overflow-x-auto ${x}`}>",
      '<div className={cn("overflow-y-scroll", x)}>',
      '<div className={clsx("rounded", "overflow-auto")}>',
    ]) {
      expect(form.match(SCROLLABLE_ALL)).toHaveLength(1);
      expect(violations(form)).toEqual(["unparsed scrollable class (1 of 1)"]);
    }
  });

  it("flags every inline overflow style that is not a literal hidden, visible or clip", () => {
    for (const style of [
      'style={{ overflow: "auto" }}',
      "style={{overflowX:'scroll'}}",
      'style={{ overflowY: "overlay" }}',
      'style={{ overflow: wide ? "auto" : "hidden" }}',
      "style={{ overflow: mode }}",
      "style={{ overflow }}",
      "style={{ color, overflowX }}",
      "style={{ overflowY, color }}",
    ]) {
      expect(violations(style)).toHaveLength(1);
    }
  });
});

describe("progress bars are named and labels name their control", () => {
  const files = ["app", "components"].flatMap((d) => sources(path.join(ROOT, d)));

  it("finds the progress bars and labels (the check is not vacuous)", () => {
    const texts = files.map((f) => readFileSync(f, "utf8"));
    expect(texts.reduce((n, t) => n + (t.match(PROGRESSBAR_ALL)?.length ?? 0), 0)).toBeGreaterThanOrEqual(2);
    expect(texts.reduce((n, t) => n + (t.match(/<label\b/g)?.length ?? 0), 0)).toBeGreaterThanOrEqual(20);
  });

  it.each(files.map((f) => [path.relative(ROOT, f), f]))("%s", (_rel, file) => {
    const text = readFileSync(file, "utf8");
    expect([...unnamedProgressbars(text), ...orphanLabels(text)]).toEqual([]);
  });

  it("accepts a named progress bar and flags an unnamed or unreadable one", () => {
    expect(unnamedProgressbars('<div role="progressbar" aria-label="Sync progress" aria-valuenow={pct} />')).toEqual([]);
    expect(unnamedProgressbars('<div\n  role="progressbar"\n  aria-labelledby="h"\n/>')).toEqual([]);
    expect(unnamedProgressbars('<progress aria-label={name} value={1} />')).toEqual([]);
    expect(unnamedProgressbars('<div style={{ width: `${pct}%` }} role="progressbar" aria-valuenow={pct} />')).toHaveLength(1);
    expect(unnamedProgressbars("<progress value={1} />")).toHaveLength(1);
    expect(unnamedProgressbars('<div role="progressbar" aria-label="" />')).toHaveLength(1);
    expect(unnamedProgressbars('<div onClick={() => x} role="progressbar" aria-label="P" />')).toEqual(["unparsed progress bar (1 of 1)"]);
  });

  it("accepts a label tied by htmlFor or by wrapping, and flags one beside its field", () => {
    expect(orphanLabels('<label htmlFor={dateId}>Date</label><input id={dateId} type="date" />')).toEqual([]);
    expect(orphanLabels('<label htmlFor="tz">Zone</label><select id="tz" />')).toEqual([]);
    expect(orphanLabels('<label className="x"><input type="checkbox" /> Repeat</label>')).toEqual([]);
    expect(orphanLabels('<label className="x">Date</label><input type="date" />')).toHaveLength(1);
    expect(orphanLabels('<label htmlFor={dateId}>Date</label><input type="date" />')).toEqual(["label htmlFor={dateId} matches no id"]);
  });
});
