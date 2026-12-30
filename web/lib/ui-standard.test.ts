/**
 * The xantform design rules, edition 1.4, in the source, for the places no browser run reaches (a state, a
 * dialog, the diagram without strict mode): three weights, one curve, nothing that waits for a motion or runs
 * on, every surface opaque. The running pages are measured by scripts/ui-text/check.mjs.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { PipelineDiagram } from "../components/pipeline-diagram";
import { THEME_COLOR } from "./theme";

const ROOT = path.resolve(__dirname, "..");
const CSS = readFileSync(path.join(ROOT, "styles/xantform.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const sources = (dir: string): string[] =>
  readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));

/** What the rules leave out, in a stylesheet or in a component. */
const FAULTS: [string, RegExp][] = [
  ["a weight that is not 400, 500 or 600", /\bfont-(thin|extralight|light|bold|extrabold|black)\b|\bfont-\[\d|font-?weight["':=\s{]+(?!(400|500|600)\b)(\d|bold|lighter)/i],
  ["a length or a curve of its own", /\bduration-(\d|\[)|\bease-(?!xf\b)[a-z[]|\bdelay-|transition(-duration)?:[^;]*\d(ms|s)\b/],
  ["an animation", /\banimate-|<animate|@keyframes|\banimation:(?! none)|\.animate\(/],
  ["smooth scrolling", /behavior:\s*["']smooth|scroll-smooth|scroll-behavior:\s*smooth/],
  ["something that waits for a motion", /transitionend|onTransitionEnd|animationend|onAnimationEnd|startViewTransition/],
  ["blur, glow or a gradient", /\bbackdrop-|\bblur\b|drop-shadow|gradient/],
  ["a see-through surface", /\bbg-[a-z-]+\/[\d[]/],
];
const faults = (text: string) => FAULTS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);

describe("the xantform design rules, edition 1.4, in the source", () => {
  it("no component and no helper leaves them", () => {
    // lib/ too: the classes of the status badges stand there.
    const files = [...sources("app"), ...sources("components"), ...sources("lib")];
    expect(files.length).toBeGreaterThan(40);
    expect(files.flatMap((file) => faults(readFileSync(path.join(ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")).map((f) => `${file}: ${f}`))).toEqual([]);
  });

  it("nor does the stylesheet", () => {
    // Without the tokens, which are compared below; a dialog's ::backdrop is a plain veil.
    expect(faults(CSS.replace(/^\s*--.*$/gm, "").replace("::backdrop", ""))).toEqual([]);
  });

  it.each([
    ['className="font-bold"', "a weight that is not 400, 500 or 600"],
    ['<text fontWeight="700">', "a weight that is not 400, 500 or 600"],
    ["b { font-weight: bold; }", "a weight that is not 400, 500 or 600"],
    ['className="transition-all duration-300"', "a length or a curve of its own"],
    ["a { transition: color 150ms ease; }", "a length or a curve of its own"],
    ['className="animate-spin"', "an animation"],
    ['<animateMotion dur="1.6s" />', "an animation"],
    ['scrollIntoView({ behavior: "smooth" })', "smooth scrolling"],
    ["<p onTransitionEnd={next}>", "something that waits for a motion"],
    ['className="bg-surface/80 backdrop-blur"', "blur, glow or a gradient"],
    ['className="bg-warm/10"', "a see-through surface"],
  ])("%s is noticed", (text, fault) => {
    expect(faults(text)).toContain(fault);
  });

  it("the tokens have the values of the rules, and less motion means none", () => {
    const token = (name: string) => new RegExp(`--${name.replace("*", "\\*")}:\\s*([^;]+);`).exec(CSS)?.[1];
    expect(["normal", "medium", "semibold"].map((w) => token(`font-weight-${w}`))).toEqual(["400", "500", "600"]);
    expect([token("ease-xf"), token("default-transition-timing-function")]).toEqual(Array(2).fill("cubic-bezier(0.22, 0.25, 0, 1)"));
    expect([token("transition-duration-feedback"), token("default-transition-duration"), token("transition-duration-value")]).toEqual(["150ms", "160ms", "200ms"]);
    // No other weight, curve or animation has a class.
    expect([token("font-weight-*"), token("ease-*"), token("animate-*")]).toEqual(Array(3).fill("initial"));
    expect(CSS).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*\*::before,\s*\*::after \{\s*transition: none !important;\s*animation: none !important;\s*\}\s*\}/);
  });

  it("the page is lightly tinted, cards are white, and the browser bar has the colour of the page", () => {
    const pair = (name: string) => new RegExp(`--color-${name}: light-dark\\((#\\w{6}), (#\\w{6})\\);`).exec(CSS)?.slice(1);
    expect(pair("canvas")).toEqual([THEME_COLOR.light, THEME_COLOR.dark]);
    expect(["canvas", "surface", "teal-bg", "on-teal-bg", "teal", "on-accent"].map((name) => pair(name)?.[0])).toEqual(["#f6fbf9", "#ffffff", "#e6f3ee", "#253f38", "#1f5a4d", "#ffffff"]);
  });

  it("the diagram of the pipeline stands still and shows the direction by arrows", () => {
    const html = renderToStaticMarkup(createElement(PipelineDiagram, { language: "en" }));
    expect(html).not.toMatch(/animat|keyframes|dashoffset/i);
    expect(html.match(/<use /g)).toHaveLength(6);
    expect(html.match(/ L\d+,\d+ L\d+,\d+"/g)).toHaveLength(6);
  });
});
