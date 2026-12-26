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

const WIDTHS = [320, 360, 390, 412, 600, 840, 1280];
/**
 * One run per line: the first text size of a size group is the 100 % reference for growth.
 * @type {{ width: number, height: number, text: number, wide?: boolean, dark?: boolean }[]}
 */
export const matrix = [
  ...WIDTHS.flatMap((width) => [100, 150, 200].map((text) => ({ width, height: 900, text }))),
  ...[100, 200].map((text) => ({ width: 640, height: 360, text })),
  ...[320, 360].flatMap((width) => [100, 200].map((text) => ({ width, height: 900, text, wide: true }))),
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
  return { sizes, found };
}

/** Narrow at large text, dark, and a low window: where a state's text breaks first. */
export const STATE_RUNS = [
  { width: 320, height: 900, text: 200 },
  { width: 360, height: 900, text: 100, dark: true },
  { width: 640, height: 360, text: 200 },
];
/** What the server does to every request the page sends. */
const STATES = {
  loading: () => {},
  "server error": (route) => route.fulfill({ status: 500, json: { ok: false, error: "The server could not finish this request (synthetic)." } }),
  offline: (route) => route.abort("internetdisconnected"),
};

/**
 * The states a page only shows after it asked for something: every button in the
 * page is pressed while the answer never comes, fails, or cannot be fetched, and
 * the page (with any dialog it opens) is measured after each press. No request
 * reaches the server, so nothing is written.
 */
export async function checkStates(browser, base, session, pages, locale) {
  const found = new Set();
  let views = 0;
  for (const run of STATE_RUNS) {
    for (const [state, answer] of Object.entries(STATES)) {
      const context = await browser.newContext({ locale, viewport: { width: run.width, height: run.height }, colorScheme: run.dark ? "dark" : "light", storageState: session });
      await context.addInitScript((percent) => {
        document.addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = `${percent}%`));
      }, run.text);
      await context.route("**/api/**", answer);
      const page = await context.newPage();
      for (const path of pages) {
        const measure = async () => {
          views += 1;
          const result = await checkText(page, 100);
          for (const f of result.found) found.add(`${state} ${run.width}x${run.height}@${run.text} ${path} ${f.rule} "${f.text.slice(0, 40)}" (${f.detail})`);
        };
        await page.goto(`${base}${path}`, { waitUntil: "load" });
        await page.waitForTimeout(400);
        await measure();
        const buttons = page.locator("main button:visible");
        for (let i = 0; i < (await buttons.count()); i++) {
          const button = buttons.nth(i);
          if (!(await button.isEnabled().catch(() => false))) continue;
          await button.click({ timeout: 1000 }).catch(() => {});
          await page.waitForTimeout(150);
          if (!page.url().endsWith(path)) break;
          await measure();
          await page.keyboard.press("Escape");
        }
      }
      await context.close();
    }
  }
  return { found: [...found], views };
}
