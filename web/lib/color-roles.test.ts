/**
 * The colour roles of styles/xantform.css, measured in both modes: text 4.5:1,
 * field edges and focus 3:1 (WCAG 1.4.3 and 1.4.11). A field shows where it is
 * only by its edge, so every bordered <input>, <select> and <textarea> uses the
 * input-border token, fail-closed. No colour value lives outside the token set.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");
const CSS = readFileSync(path.join(ROOT, "styles/xantform.css"), "utf8");

export type Mode = "light" | "dark";
export const MODES: Mode[] = ["light", "dark"];

export function token(name: string, mode: Mode = "light", css = CSS): string {
  const m = new RegExp(`--color-${name}:\\s*light-dark\\((#[0-9a-fA-F]{6}),\\s*(#[0-9a-fA-F]{6})\\)\\s*;`).exec(css);
  if (!m) throw new Error(`--color-${name} not found`);
  return m[mode === "light" ? 1 : 2].toLowerCase();
}

/** WCAG 2.x relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ["surface", "surface-elevated", "surface-subtle", "canvas", "surface-hover", "surface-active", "teal-bg", "warm-bg"];
const TEXT = ["text", "text-secondary", "text-muted", "text-faint", "teal", "success", "warning", "danger", "warm", "indigo", "lime"];
/** Text on its own area, and the filled buttons. */
const PAIRS: [string, string][] = [
  ["on-accent", "teal"],
  ["on-accent", "teal-light"],
  // C-7: text on the accent container is "on container", never the accent itself.
  ["on-teal-bg", "teal-bg"],
  ["on-teal-bg", "teal-hover"],
  // Pressed.
  ["on-accent", "on-teal-bg"],
  ["on-teal-bg", "teal-dim"],
  ["surface", "danger"],
  ["success", "success-bg"],
  ["warning", "warning-bg"],
  ["warning", "warm-bg"],
  ["warm", "warm-bg"],
  ["text-muted", "warm-bg"],
  ["danger", "danger-bg"],
];

describe.each(MODES)("the colour roles, %s", (mode) => {
  it.each(SURFACES)("the field edge and the focus ring have 3:1 on --color-%s", (surface) => {
    expect(contrast(token("border-input", mode), token(surface, mode))).toBeGreaterThanOrEqual(3);
    expect(contrast(token("accent-signal", mode), token("surface", mode))).toBeGreaterThanOrEqual(3);
  });

  it.each(TEXT)("--color-%s reads as text (4.5:1) on canvas, card and quiet row", (role) => {
    for (const surface of ["canvas", "surface", "surface-subtle"]) expect(contrast(token(role, mode), token(surface, mode))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(PAIRS)("--color-%s reads on --color-%s", (text, area) => {
    expect(contrast(token(text, mode), token(area, mode))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("contrast", () => {
  it("is computed the WCAG way (known pairs)", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#d6e1dc", "#ffffff")).toBeCloseTo(1.34, 2);
    expect(contrast("#14201c", "#ffffff")).toBeCloseTo(16.8, 1);
  });
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" ? [] : sources(full);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [full] : [];
  });
}

/** Opening <input>, <select> and <textarea> tags, reading past `=>` and nested braces. */
function controlTags(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/<(?:input|select|textarea)\b/g)) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    out.push(text.slice(m.index, i + 1));
  }
  return out;
}

/** A tag's class list: a literal, a const in the same file, or a template of those; null if unreadable. */
function classesOf(tag: string, text: string): string | null {
  const lit = /className="([^"]*)"/.exec(tag);
  if (lit) return lit[1];
  const expr = /className=\{([\s\S]*?)\}\s*(?:\w+=|\/?>)/.exec(tag)?.[1].trim();
  if (expr === undefined) return "";
  const constant = (name: string) => new RegExp(`const ${name}\\s*=\\s*"([^"]*)"`).exec(text)?.[1] ?? null;
  if (/^\w+$/.test(expr)) return constant(expr);
  const tpl = /^`([^`]*)`$/.exec(expr);
  if (!tpl) return null;
  let unresolved = false;
  const out = tpl[1].replace(/\$\{(\w+)\}/g, (_, name: string) => constant(name) ?? ((unresolved = true), ""));
  return unresolved || /\$\{/.test(out) ? null : out;
}

/** Fields whose edge does not use the input-border token, fail-closed. */
export function fieldBorderViolations(text: string): string[] {
  const out: string[] = [];
  for (const tag of controlTags(text)) {
    const classes = classesOf(tag, text);
    const one = tag.replace(/\s+/g, " ").slice(0, 80);
    if (classes === null) {
      out.push(`unreadable className: ${one}`);
      continue;
    }
    const list = classes.split(/\s+/);
    if (!list.some((c) => /^border(?:-[0-9])?$/.test(c))) continue; // no edge drawn (checkbox, range)
    if (!list.includes("border-border-input") || list.includes("border-border")) out.push(`field edge is not border-border-input: ${one}`);
  }
  return out;
}

// Files allowed to keep the hairline on a field; the test below fails when an
// entry is no longer needed. None today.
const KNOWN = new Set<string>();

describe("every bordered form field uses the input-border token", () => {
  const files = ["app", "components"].flatMap((d) => sources(path.join(ROOT, d)));

  it("finds the fields (the check is not vacuous)", () => {
    expect(files.reduce((n, f) => n + controlTags(readFileSync(f, "utf8")).length, 0)).toBeGreaterThanOrEqual(30);
  });

  it.each(files.map((f) => [path.relative(ROOT, f), f]))("%s", (rel, file) => {
    const found = fieldBorderViolations(readFileSync(file, "utf8"));
    if (KNOWN.has(rel)) expect(found.length, "remove the exception: this file is fixed").toBeGreaterThan(0);
    else expect(found).toEqual([]);
  });

  it("the rule: flags the hairline and unreadable classes, accepts the token and borderless fields", () => {
    expect(fieldBorderViolations('<input className="rounded border border-border-input" />')).toEqual([]);
    expect(fieldBorderViolations('<input type="checkbox" onChange={(e) => x(e)} className="h-4 w-4 accent-teal" />')).toEqual([]);
    expect(fieldBorderViolations('const c =\n  "w-full border border-border-input";\n<select className={c} />')).toEqual([]);
    expect(fieldBorderViolations('const c = "border border-border-input";\n<select className={`${c} sm:w-48`} />')).toEqual([]);
    expect(fieldBorderViolations('<input className="rounded border border-border bg-surface" />')).toHaveLength(1);
    expect(fieldBorderViolations('<textarea onChange={(e) => x(e)} className="border border-border" />')).toHaveLength(1);
    expect(fieldBorderViolations("<input className={cn(a, b)} />")).toEqual(["unreadable className: <input className={cn(a, b)} />"]);
    expect(fieldBorderViolations("<input className={`${missing} border`} />")).toHaveLength(1);
  });
});

describe("the accent container carries its own text colour (C-7)", () => {
  /** One class list (a quoted string or one branch of a template) with the accent's container and the accent as text. */
  const clash = (code: string) =>
    (code.match(/"[^"\n]*"/g) ?? []).filter((s) => /\bbg-teal(-bg|\/\d+)(?![\w-])/.test(s) && /(^|[\s"])text-teal(?![\w/-])/.test(s));

  it.each(["app", "components"].flatMap((d) => sources(path.join(ROOT, d))).map((f) => [path.relative(ROOT, f), f]))("%s", (_rel, file) => {
    expect(clash(readFileSync(file, "utf8"))).toEqual([]);
  });

  it("the tonal button too", () => {
    const rule = /\.oui-button-tonal \{[^}]*\}/.exec(CSS)?.[0] ?? "";
    expect(rule).toContain("color: var(--color-on-teal-bg)");
  });

  it("the rule flags the pair and accepts the right one", () => {
    expect(clash('className="rounded bg-teal-bg text-teal"')).toHaveLength(1);
    expect(clash('"bg-teal/15 px-1 text-teal"')).toHaveLength(1);
    expect(clash('"bg-teal-bg text-on-teal-bg" + "text-teal hover:underline" + "bg-teal text-on-accent"')).toEqual([]);
  });
});

describe("app/ and components/ use roles, not values", () => {
  // Heart rate keeps its data colour (C-4 of the UI rules).
  const DATA = ["#ef4444", "rgba(239,68,68"];

  it.each(["app", "components"].flatMap((d) => sources(path.join(ROOT, d))).map((f) => [path.relative(ROOT, f), f]))("%s", (_rel, file) => {
    const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, " ").replace(/\s*,\s*/g, ",");
    const values = code.match(/#[0-9a-fA-F]{6}\b|\brgba?\(\d+,\d+,\d+/g) ?? [];
    expect(values.filter((v) => !DATA.includes(v.toLowerCase()))).toEqual([]);
  });

  it("no browser dialog: the product's own dialog asks", () => {
    for (const file of ["app", "components"].flatMap((d) => sources(path.join(ROOT, d)))) {
      const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, " ");
      expect(code, path.relative(ROOT, file)).not.toMatch(/\bwindow\.(alert|confirm|prompt)\b|(^|[^.\w])(alert|confirm|prompt)\(/m);
    }
  });
});
