/**
 * The limits of the late-font check themselves (portfolio rule T-3): a text may gain or lose one
 * line, the page may shift by less than 0.1, a label of the bars not at all. Raising one of them
 * turns this red, not the pages (audit N34).
 */
import { describe, expect, it } from "vitest";
import { LATE_WIDTHS, moved } from "../scripts/ui-text/check.mjs";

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

  it("is measured on the narrowest phones too", () => {
    expect(LATE_WIDTHS).toEqual(expect.arrayContaining([320, 360, 375, 412, 1280]));
  });
});
