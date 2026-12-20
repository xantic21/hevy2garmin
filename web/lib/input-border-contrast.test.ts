/**
 * Form fields show where they are only by their edge, so that edge needs 3:1
 * against the surface it sits on (WCAG 1.4.11 non-text contrast). The hairline
 * token --color-border (#d6e1dc, 1.34:1 on white) is right for dividers and
 * card edges and wrong for a field; fields use --color-border-input instead.
 *
 * Two checks: the token's contrast is computed from styles/xantform.css itself,
 * so retuning the palette cannot silently break it; and every bordered
 * <input>, <select> and <textarea> in app/ and components/ uses that token,
 * fail-closed (a className this check cannot resolve is a violation).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");
const CSS = readFileSync(path.join(ROOT, "styles/xantform.css"), "utf8");

export function token(name: string, css = CSS): string {
  const m = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css);
  if (!m) throw new Error(`--color-${name} not found`);
  return m[1].toLowerCase();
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

// The surfaces a field or its card sits on.
const SURFACES = ["surface", "surface-elevated", "base", "surface-hover", "surface-active", "teal-bg", "warm-bg"];

describe("the input-border token", () => {
  it.each(SURFACES)("has 3:1 or more against --color-%s", (surface) => {
    expect(contrast(token("border-input"), token(surface))).toBeGreaterThanOrEqual(3);
  });

  it("leaves the divider hairline as it is (and it would fail as a field edge)", () => {
    expect(token("border")).toBe("#d6e1dc");
    expect(contrast(token("border"), token("surface"))).toBeLessThan(3);
  });

  it("computes contrast the WCAG way (known pairs)", () => {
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

// app/login is owned by a parallel change (December 2026) and keeps the hairline
// for now; this entry must be removed once the login field uses the token, and
// the test below fails when the exception is no longer needed.
const KNOWN = new Set(["app/login/page.tsx"]);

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
