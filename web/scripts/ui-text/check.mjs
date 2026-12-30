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
      const ok = fixture.rule === "ok" ? found.length === 0 : fixture.count === undefined ? found.some((f) => f.rule === fixture.rule) : found.length === fixture.count && found.every((f) => f.rule === fixture.rule);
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

/**
 * For a browser that measures how text moves: Chrome's headless shell rounds every letter to whole
 * pixels unless told otherwise, and the stand-in is then up to 12 % off the width of Inter. With the
 * widths of a real browser it is within 1.3 %.
 */
export const REAL_WIDTHS = "--font-render-hinting=none";

/** The font file as the page asks for it. */
export const FONT_REQUEST = "**/_next/static/media/*.woff2";

/**
 * Whether the heading is really drawn: its picture differs from the same place with the letters
 * transparent. Taken over the protocol, because Playwright's own screenshot waits for the fonts.
 */
async function headingDrawn(page) {
  const heading = page.locator("h1").first();
  const box = await heading.boundingBox();
  const session = await page.context().newCDPSession(page);
  const picture = async () => (await session.send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 1 } })).data;
  const drawn = await picture();
  await heading.evaluate((h) => (h.style.color = "transparent"));
  const empty = await picture();
  await heading.evaluate((h) => (h.style.color = ""));
  await session.detach();
  return drawn !== empty;
}

/** Every text of the page with the number of its lines. */
const textLines = (page) =>
  page.evaluate(() => {
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const lines = new Set([...range.getClientRects()].filter((r) => r.height > 0).map((r) => Math.round(r.top))).size;
      if (lines) out.push({ text: n.textContent.trim().slice(0, 40), lines });
    }
    return out;
  });

/** The labels that keep their width whatever the font (components/nav-bar.tsx). */
const labelRooms = (page) =>
  page.evaluate(() => [...document.querySelectorAll("[data-room]")].map((e) => ({ text: e.textContent, width: e.getBoundingClientRect().width })));

/**
 * What moved too much between two states of a page: a text that gains or loses more than one line, a
 * page that shifts by 0.1 or more (portfolio rule T-3), and a label of the bars that changes at all,
 * because one pixel more gives a bar a second row on every page.
 * @typedef {{ texts: {text: string, lines: number}[], rooms: {text: string, width: number}[] }} Layout
 * @param {Layout} before @param {Layout} after @param {number} shift
 * @returns {string[]}
 */
export function moved(before, after, shift) {
  const found = [];
  after.rooms.forEach(({ text, width }, i) => Math.abs(width - before.rooms[i].width) > 0.2 && found.push(`the bar's "${text}" goes from ${before.rooms[i].width.toFixed(1)} to ${width.toFixed(1)} px`));
  if (after.texts.length !== before.texts.length) found.push(`${before.texts.length} texts before the font, ${after.texts.length} after it`);
  else after.texts.forEach((t, i) => Math.abs(t.lines - before.texts[i].lines) > 1 && found.push(`"${t.text}" goes from ${before.texts[i].lines} to ${t.lines} lines`));
  if (!(shift < 0.1)) found.push(`the page shifts by ${shift.toFixed(3)}`);
  return found;
}

/**
 * A slow line: the font file is held back until the page stands. The text has to be readable by then,
 * and when the file arrives nothing moves more than moved() allows. The browser needs REAL_WIDTHS.
 * @returns {Promise<{found: string[], standIn: string}>} the findings, and the installed font that stood in
 */
export async function lateFont(page, url) {
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  const open = new Set();
  const start = (r) => r.resourceType() !== "font" && open.add(r);
  const end = (r) => open.delete(r);
  page.on("request", start).on("requestfinished", end).on("requestfailed", end);
  await page.route(FONT_REQUEST, async (route) => {
    await held;
    await route.continue();
  });
  try {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    // The lists that are fetched after the page, and the bar that lets go of the edge, come first.
    for (let quiet = 0, i = 0; quiet < 5 && i < 100; i++) {
      await page.waitForTimeout(150);
      quiet = open.size ? 0 : quiet + 1;
    }
    const before = { texts: await textLines(page), rooms: await labelRooms(page) };
    const found = [];
    if (await page.evaluate(() => [...document.fonts].some((f) => f.family === "Inter" && f.status === "loaded"))) found.push("the font was not held back");
    if (!before.texts.length || !(await headingDrawn(page))) found.push("no text before the font");
    await page.evaluate(() => {
      globalThis.fontShift = 0;
      new PerformanceObserver((list) => list.getEntries().forEach((e) => (globalThis.fontShift += e.value))).observe({ type: "layout-shift" });
    });
    const standIn = await page.evaluate(() => [...new Set([...document.fonts].filter((f) => / fallback /.test(f.family) && f.status === "loaded").map((f) => f.family.replace(/^.* fallback |"/g, "")))].join(", "));
    if (!standIn) found.push("no stand-in font: this machine has none of those that inter.css names");
    release();
    await page.evaluate(() => document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))));
    await page.waitForTimeout(200);
    const after = { texts: await textLines(page), rooms: await labelRooms(page) };
    found.push(...moved(before, after, await page.evaluate(() => globalThis.fontShift)));
    return { found, standIn };
  } finally {
    release();
    page.off("request", start).off("requestfinished", end).off("requestfailed", end);
    await page.unroute(FONT_REQUEST);
  }
}

/** The narrow windows first: there a line more costs the most. */
export const LATE_WIDTHS = [320, 360, 375, 412, 1280];

/** lateFont on every page at each text size, on phones and a desktop. `look` is replaced by the unit test alone. */
export async function checkLateFont(browser, base, session, pages, locale, look = lateFont) {
  const found = [], standIns = new Set(), widths = new Set();
  const jobs = LATE_WIDTHS.flatMap((width) => [100, 150, 200].map((percent) => ({ width, percent })));
  const views = jobs.length * pages.length;
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { width, percent } = job;
      const context = await browser.newContext({ locale, viewport: { width, height: 844 }, storageState: session });
      await context.addInitScript(setText, { percent, wide: false });
      for (const path of pages) {
        // A page of its own: the browser keeps a font that it has once.
        const page = await context.newPage();
        const late = await look(page, `${base}${path}`);
        widths.add(width);
        found.push(...late.found.map((f) => `${width}@${percent} ${path}: ${f}`));
        if (late.standIn) standIns.add(late.standIn);
        await page.close();
      }
      await context.close();
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { found: found.sort(), views, widths: [...widths].sort((a, b) => a - b), standIn: [...standIns].join(", ") };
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
