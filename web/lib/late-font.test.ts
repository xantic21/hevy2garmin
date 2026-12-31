/**
 * The limits of the late-font check themselves (portfolio rule T-3): a text may gain or lose one
 * line, the page may shift by less than 0.1, a label of the bars not at all. Raising one of them
 * turns this red, not the pages (audit N34). So does a view that is left out, and a browser that
 * rounds the letters (audit N44).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import playwright from "../playwright.config";
import { checkLateFont, LATE_WIDTHS, moved, REAL_WIDTHS } from "../scripts/ui-text/check.mjs";

const page = (lines: number, width = 50, texts = 1) => ({ texts: Array.from({ length: texts }, () => ({ text: "Text", lines })), rooms: [{ text: "Log out", width }] });

describe("what a late font may move", () => {
  it("nothing, one line, and any shift below 0.1", () => {
    expect(moved(page(3), page(3), 0)).toEqual([]);
    expect(moved(page(3), page(4), 0.099)).toEqual([]);
    expect(moved(page(4), page(3), 0.0999)).toEqual([]);
  });

  it.each([
    ["two lines more", page(3), page(5), 0, /"Text" goes from 3 to 5 lines/],
    ["two lines less, also of a long text", page(14), page(12), 0, /goes from 14 to 12 lines/],
    ["a shift of 0.1", page(3), page(3), 0.1, /shifts by 0\.100/],
    ["a shift nobody measured", page(3), page(3), NaN, /shifts by NaN/],
    ["a label that grows by a pixel", page(3), page(3, 51), 0, /the bar's "Log out" goes from 50\.0 to 51\.0 px/],
    ["a text that appears", page(3), page(3, 50, 2), 0, /1 texts before the font, 2 after it/],
  ])("not %s", (_name, before, after, shift, finding) => {
    expect(moved(before, after, shift)).toEqual([expect.stringMatching(finding)]);
  });

  it("is measured on every page, on the narrowest phones too, at each text size", async () => {
    expect(LATE_WIDTHS).toEqual([320, 360, 375, 412, 1280]);
    const seen: string[] = [];
    const browser = {
      newContext: async ({ viewport }: { viewport: { width: number } }) => {
        let percent = 0;
        return {
          addInitScript: async (_run: unknown, text: { percent: number }) => void (percent = text.percent),
          newPage: async () => ({ at: () => `${viewport.width}@${percent}`, close: async () => {} }),
          close: async () => {},
        };
      },
    };
    const look = async (page: { at: () => string }, url: string) => {
      seen.push(`${page.at()} ${url}`);
      return { found: url.endsWith("/b") && page.at() === "360@150" ? ["moved"] : [], standIn: "Arial" };
    };
    const late = await checkLateFont(browser, "http://x", undefined, ["/a", "/b"], "de-DE", look as never);
    expect(seen.sort()).toEqual([320, 360, 375, 412, 1280].flatMap((w) => [100, 150, 200].flatMap((p) => [`${w}@${p} http://x/a`, `${w}@${p} http://x/b`])).sort());
    expect(late).toEqual({ found: ["360@150 /b: moved"], views: 30, widths: [320, 360, 375, 412, 1280], standIn: "Arial" });
  });

  it("is measured with the letter widths of a real browser: the scan, the speed probe and the browser tests", () => {
    expect(REAL_WIDTHS).toBe("--font-render-hinting=none");
    expect(playwright.use?.launchOptions?.args).toContain(REAL_WIDTHS);
    for (const script of ["a11y-scan.mjs", "perf-probe.mjs"]) {
      const launches = readFileSync(path.resolve(__dirname, "../scripts", script), "utf8").match(/\.launch\w*\(.{0,40}/g) ?? [];
      expect(launches.length, script).toBeGreaterThan(0);
      for (const launch of launches) expect(launch, script).toMatch(/^\.launch\(\{ args: \[REAL_WIDTHS\]/);
    }
  });
});
