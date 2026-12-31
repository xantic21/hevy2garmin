import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url));

/** The portfolio's shared files are copied unchanged; a new edition brings new hashes here. */
describe("the shared design files", () => {
  it.each([
    ["scripts/ui-text/text-probe.js", "de8737f0053a0552a3c14e98eb5849fc7b43833b7512cec47cba719736d4390d"],
    ["styles/fonts/Inter.woff2", "fcdd8d3ab20df75b06745c841ccd1898133f5b913d20d6fdf2004c11d3b594ee"],
    ["styles/fonts/inter.css", "1c1f3d03f50018e925d0f504cf587e85fb5c904e7890199728f4806dd6c6a66b"],
    ["styles/fonts/OFL.txt", "bcd12439556d658ea9fabace61410ce95415275700f5de0e58c6a7b19e263e98"],
  ])("%s is the pinned central file, byte for byte", (path, sha256) => {
    expect(createHash("sha256").update(file(path)).digest("hex")).toBe(sha256);
  });

  it("names one font for everything, from the shared file", () => {
    const css = file("styles/xantform.css").toString();
    expect(css.match(/--font-(sans|mono): [^;]+;/g)).toEqual(["--font-sans: var(--xf-font);", "--font-mono: var(--xf-font);"]);
    expect(css.match(/font-family: [^;]+;/g)).toEqual(["font-family: var(--font-sans);"]);
  });

  // The browser checks see the texts a page shows; this sees every text there is.
  it("has every character of the dashboard's own texts", () => {
    const shared: number[][] = JSON.parse(/const SHARED = (\[\[.*?\]\]);/.exec(file("scripts/ui-text/text-probe.js").toString())![1]);
    const has = (c: number) => c < 32 || c === 0x2060 || c === 0xad || shared.some(([a, b = a]) => c >= a && c <= b);
    const cwd = new URL("..", import.meta.url).pathname;
    const missing = globSync("{app,components,lib}/**/*.{ts,tsx}", { cwd })
      .filter((path) => !path.includes(".test."))
      .flatMap((path) => {
        // Neither comments nor the pattern for "everything beyond ASCII" are shown; a \\uXXXX in a string is read as its character.
        const code = file(path).toString().replaceAll("[\u0080-\uffff]", "").replace(/\/\*[\s\S]*?\*\/|(?<![:"'])\/\/.*$/gm, "").replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
        return [...new Set(code)].filter((ch) => !has(ch.codePointAt(0)!)).map((ch) => `${path}: U+${ch.codePointAt(0)!.toString(16)}`);
      });
    expect(missing).toEqual([]);
  });
});
