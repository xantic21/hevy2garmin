/** No smaller type as a cure for lack of room: a query for a narrow box sets no font size. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const web = path.resolve(__dirname, "..");

/** The font sizes set inside `@media`/`@container` blocks that apply up to a width. */
function narrowSizes(css: string): string[] {
  const out: string[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const query of text.matchAll(/@(?:media|container)[^{]*(?:max-width|max-inline-size|width\s*<)[^{]*\{/g)) {
    let depth = 1;
    let end = query.index + query[0].length;
    for (; end < text.length && depth; end++) depth += text[end] === "{" ? 1 : text[end] === "}" ? -1 : 0;
    out.push(...(text.slice(query.index, end).match(/(?<![-\w])font(?:-size)?\s*:[^;}]+/g) ?? []));
  }
  return out;
}

/** Tailwind's way to the same: `max-sm:text-xs`, `max-[379px]:text-sm`. */
const NARROW_CLASS = /(?<![\w-])@?max-(?:\[[^\]]*\]|[a-z0-9]+):text-(?:xs|sm|base|lg|xl|\[\d)/g;

describe("type size", () => {
  it("is not lowered by a query for a narrow screen", () => {
    expect(narrowSizes(readFileSync(path.join(web, "styles/xantform.css"), "utf8"))).toEqual([]);
    const sources = ["app", "components"].flatMap((dir) =>
      (readdirSync(path.join(web, dir), { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx")).map((f) => path.join(web, dir, f)),
    );
    expect(sources.flatMap((f) => readFileSync(f, "utf8").match(NARROW_CLASS) ?? [])).toEqual([]);
  });

  it("negative control: a smaller size in a narrow query is reported", () => {
    expect(narrowSizes("@media (max-width: 379px) { .a { font-size: 0.875rem; } } @media (min-width: 9px) { .b { font-size: 2rem } }")).toEqual(["font-size: 0.875rem"]);
    expect("max-sm:text-xs".match(NARROW_CLASS)).not.toBeNull();
  });
});
