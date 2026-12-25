/**
 * The portfolio's text rules (no divided, cut or covered word; text that really
 * grows; heading line height; navigation height) over every page, measured with
 * the shared probe (text-probe.js) across widths, text sizes, both looks, a low
 * window and a wide fallback font. Part of a11y-scan.mjs: same browser, same
 * synthetic staging deployment.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

// Both callers (a11y-scan.mjs and the browser tests) run from web/.
export const probe = readFileSync(path.resolve("scripts/ui-text/text-probe.js"), "utf8");

const WIDTHS = [320, 360, 412, 600, 840, 1280];
/**
 * One run per line: the first text size of a size group is the 100 % reference for growth.
 * @type {{ width: number, height: number, text: number, wide?: boolean, dark?: boolean }[]}
 */
export const matrix = [
  ...WIDTHS.flatMap((width) => [100, 150, 200].map((text) => ({ width, height: 900, text }))),
  ...[100, 200].map((text) => ({ width: 640, height: 360, text })),
  ...[100, 200].map((text) => ({ width: 320, height: 900, text, wide: true })),
  ...[100, 200].map((text) => ({ width: 360, height: 900, text, dark: true })),
];

/** Every probe rule must turn red on its deliberate error, and stay quiet on the sound page. */
export async function checkFixtures(browser) {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
  const failed = [];
  try {
    await page.setContent("<!doctype html><title>x</title>");
    await page.evaluate(probe);
    const fixtures = await page.evaluate(() => globalThis.xfText.fixtures);
    for (const fixture of fixtures) {
      await page.setContent(fixture.html);
      await page.evaluate(probe);
      const found = await page.evaluate(() => [...globalThis.xfText.check(), ...globalThis.xfText.covered()]);
      if (fixture.rule === "growth") {
        const small = await page.evaluate(() => globalThis.xfText.sizes());
        await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
        const large = await page.evaluate(() => globalThis.xfText.sizes());
        found.push(...(await page.evaluate(([a, b]) => globalThis.xfText.growth(a, b, 2), [small, large])));
      }
      const ok = fixture.rule === "ok" ? found.length === 0 : found.some((f) => f.rule === fixture.rule);
      if (!ok) failed.push(`${fixture.name}: expected ${fixture.rule}, got ${found.map((f) => f.rule).join(", ") || "nothing"}`);
    }
    return { count: fixtures.length, failed };
  } finally {
    await page.close();
  }
}

/**
 * The findings of the page as it stands. `reference` holds the sizes at 100 %.
 * @returns {Promise<{ sizes: unknown, found: { rule: string, text: string, where: string, detail: string }[] }>}
 */
export async function checkText(page, text, reference) {
  await page.evaluate(probe);
  const found = await page.evaluate(() => [...globalThis.xfText.check(), ...globalThis.xfText.covered()]);
  const sizes = await page.evaluate(() => globalThis.xfText.sizes());
  if (text !== 100) found.push(...(await page.evaluate(([a, b, f]) => globalThis.xfText.growth(a, b, f), [reference, sizes, text / 100])));
  // A closed selection that wraps shows its whole value on several lines; the
  // probe measures it as one line. a11y-scan checks such a selection itself.
  const wrapped = await page.evaluate(() =>
    [...document.querySelectorAll("select")]
      .filter((s) => getComputedStyle(s).appearance === "base-select" && getComputedStyle(s).whiteSpace !== "nowrap")
      .map((s) => s.selectedOptions[0]?.label ?? ""),
  );
  return { sizes, found: found.filter((f) => !(f.rule === "cut" && f.detail.startsWith("needs ") && wrapped.includes(f.text))) };
}
