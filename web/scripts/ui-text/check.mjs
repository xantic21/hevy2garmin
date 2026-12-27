/**
 * The portfolio's text rules (no divided, cut or covered word; text that really
 * grows; heading line height; navigation height) over every page, measured with
 * the shared probe (text-probe.js) across widths, text sizes, both looks, a low
 * window and a wide fallback font, and the shared font itself: its file is loaded,
 * and every text and control uses it. Part of a11y-scan.mjs: same browser, same
 * synthetic staging deployment.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

// Both callers (a11y-scan.mjs and the browser tests) run from web/.
export const probe = readFileSync(path.resolve("scripts/ui-text/text-probe.js"), "utf8");
const FONT_FILE = path.resolve("styles/fonts/Inter.woff2");

const WIDTHS = [320, 360, 390, 412, 600, 840, 1280];
/**
 * One run per line: the first text size of a size group is the 100 % reference for growth.
 * @type {{ width: number, height: number, text: number, wide?: boolean, dark?: boolean }[]}
 */
/**
 * What every page without data is measured in (the browser test, inside its CI job's time).
 * @type {{ width: number, height: number, text: number, wide?: boolean, dark?: boolean }[]}
 */
export const baseMatrix = [
  ...WIDTHS.flatMap((width) => [100, 150, 200].map((text) => ({ width, height: 900, text }))),
  ...[100, 200].map((text) => ({ width: 640, height: 360, text })),
  // The CI runner's face, wider than most: every phone width.
  ...[320, 360, 390, 412].flatMap((width) => [100, 200].map((text) => ({ width, height: 900, text, wide: true }))),
  ...[100, 200].map((text) => ({ width: 360, height: 900, text, dark: true })),
];

/**
 * The rehearsed pages also get the combinations the audit found missing. Dark
 * changes no size, so one run carries it together with the wide face. Each
 * window and face starts at 100 %, which the larger sizes are measured against.
 */
export const matrix = [
  ...baseMatrix,
  ...[412, 600, 840, 1280].flatMap((width) => [100, 200].map((text) => ({ width, height: 900, text, wide: true, dark: true }))),
  ...[100, 200].map((text) => ({ width: 640, height: 360, text, wide: true, dark: true })),
  ...[[360, 740], [600, 740]].flatMap(([width, height]) => [100, 200].map((text) => ({ width, height, text, wide: true }))),
  { width: 360, height: 900, text: 130 },
];

/** Every probe rule must turn red on its deliberate error, and stay quiet on the sound page. */
export async function checkFixtures(browser) {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
  const failed = [];
  try {
    await page.setContent("<!doctype html><title>x</title>");
    await page.evaluate(probe);
    const url = `data:font/woff2;base64,${readFileSync(FONT_FILE).toString("base64")}`;
    const fixtures = await page.evaluate((u) => [
      ...globalThis.xfText.fixtures,
      ...globalThis.xfText.fontFixtures(u).map((f) => ({ ...f, font: true })),
    ], url);
    for (const fixture of fixtures) {
      await page.setContent(fixture.html);
      await page.evaluate(probe);
      const found = await page.evaluate(async (font) => {
        await document.fonts.ready;
        return font ? globalThis.xfText.font() : [...globalThis.xfText.check(), ...globalThis.xfText.covered()];
      }, Boolean(fixture.font));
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
  const found = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...globalThis.xfText.check(), ...globalThis.xfText.covered(), ...("wideFace" in document.documentElement.dataset ? [] : globalThis.xfText.font())];
  });
  const sizes = await page.evaluate(() => globalThis.xfText.sizes());
  if (text !== 100) found.push(...(await page.evaluate(([a, b, f]) => globalThis.xfText.growth(a, b, f), [reference, sizes, text / 100])));
  return { sizes, found };
}

/**
 * Phones at large text in the CI runner's wide face, dark, and a low window: where a state's text breaks first.
 *
 * @type {Array<{width: number, height: number, text: number, wide?: boolean, dark?: boolean}>}
 */
export const STATE_RUNS = [
  ...[320, 360, 390, 412].map((width) => ({ width, height: 900, text: 200, wide: true })),
  { width: 360, height: 900, text: 100, dark: true },
  { width: 640, height: 360, text: 200 },
];

/** Run in the page before it paints: the text size, and the wide face where asked. */
export function setText({ percent, wide }) {
  document.addEventListener("DOMContentLoaded", () => {
    document.documentElement.style.fontSize = `${percent}%`;
    if (!wide) return;
    const style = document.createElement("style");
    style.textContent = '* { font-family: "DejaVu Sans", Verdana, sans-serif !important }';
    document.head.append(style);
    // It stands in for a device's own font, so checkText does not ask for the shared one here.
    document.documentElement.dataset.wideFace = "";
  });
}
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
  // Every run has its own context and every API answer is intercepted, so they do not touch each
  // other: four at a time, so that the runs fit the time limit of the CI job.
  const jobs = STATE_RUNS.flatMap((run) => Object.entries(STATES).map(([state, answer]) => ({ run, state, answer })));
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { run, state, answer } = job;
      const context = await browser.newContext({ locale, viewport: { width: run.width, height: run.height }, colorScheme: run.dark ? "dark" : "light", storageState: session });
      await context.addInitScript(setText, { percent: run.text, wide: Boolean(run.wide) });
      await context.route("**/api/**", answer);
      const page = await context.newPage();
      for (const path of pages) {
        const measure = async () => {
          views += 1;
          const result = await checkText(page, 100);
          for (const f of result.found) found.add(`${state} ${run.width}x${run.height}@${run.text}${run.wide ? " wide" : ""} ${path} ${f.rule} "${f.text.slice(0, 40)}" (${f.detail})`);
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
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { found: [...found].sort(), views };
}
