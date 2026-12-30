#!/usr/bin/env node
/**
 * Accessibility gate: axe-core (WCAG 2.0/2.1 A and AA) over every dashboard
 * page, desktop and mobile, against a running deployment (CI: the synthetic
 * staging build after its rehearsal, so the pages hold data), in light and dark,
 * with the UI rules' text and target sizes, and reflow at 320 CSS px with 100 %
 * and 200 % text (WCAG 1.4.10: no horizontal page scroll; wide tables scroll
 * inside their own focusable region).
 *
 *   H2G_A11Y_URL=http://127.0.0.1:8120 H2G_A11Y_PASSWORD=… node scripts/a11y-scan.mjs
 *
 * Optional: H2G_A11Y_PAGES (comma separated, default every page), H2G_A11Y_REPORT
 * (JSON path), H2G_A11Y_CHROMIUM (a Chromium binary, where Playwright's own is not
 * installed). Exit 1 on any WCAG A/AA violation or a page that did not load
 * (HTTP 200 on the requested path); axe "best-practice" findings and the nodes
 * axe could not decide ("incomplete", e.g. text over a gradient) are reported
 * but do not fail. Automated checks of each page's initial state: dialogs,
 * forms after input and messages after an action are not covered, except the
 * dialogs in dialog-checks.mjs. In the reflow views, words stay whole, no text
 * is shortened and a fixed bar takes at most a fifth of the height. There, the
 * elements that show a user's own names (data-user-title) get an extreme
 * invented name first: staging names are too short to show a cut.
 * Refuses a deployment that is not synthetic staging (browser-target.mjs).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "@playwright/test";
import { open, signIn } from "./browser-target.mjs";
import { checkDialogs } from "./dialog-checks.mjs";
import { writesWaiting } from "./writes-waiting.mjs";
import { selectsCentred, selectsClear, tablesReachable } from "./layout-checks.mjs";
import { checkControls, checkFixtures, checkLateFont, checkStates, checkText, keepsTyping, matrix, REAL_WIDTHS, setText, TEXT_FIELDS } from "./ui-text/check.mjs";

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const axeVersion = () => JSON.parse(readFileSync(require.resolve("axe-core/package.json"), "utf8")).version;
const base = (process.env.H2G_A11Y_URL ?? "").replace(/\/+$/, "");
const password = process.env.H2G_A11Y_PASSWORD ?? "";
if (!base || !password) {
  console.error("usage: H2G_A11Y_URL=… H2G_A11Y_PASSWORD=… node scripts/a11y-scan.mjs");
  process.exit(2);
}
const pages = (process.env.H2G_A11Y_PAGES ?? "/dashboard,/workouts,/history,/mappings,/routines,/settings,/setup").split(",").map((p) => p.trim()).filter(Boolean);
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const viewports = [
  { name: "desktop", viewport: { width: 1280, height: 900 } },
  { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  // Not isMobile: mobile emulation widens the layout viewport to fit oversized
  // content, which would hide exactly the overflow this check looks for.
  { name: "reflow-320", viewport: { width: 320, height: 640 }, reflowOnly: true },
  { name: "reflow-320-text-150", viewport: { width: 320, height: 640 }, reflowOnly: true, textPercent: 150 },
  { name: "reflow-320-text-200", viewport: { width: 320, height: 640 }, reflowOnly: true, textPercent: 200 },
  { name: "reflow-384", viewport: { width: 384, height: 824 }, reflowOnly: true },
  { name: "reflow-384-text-200", viewport: { width: 384, height: 824 }, reflowOnly: true, textPercent: 200 },
  { name: "desktop-text-200", viewport: { width: 1280, height: 900 }, reflowOnly: true, textPercent: 200 },
  { name: "desktop-dark", viewport: { width: 1280, height: 900 }, colorScheme: "dark" },
  { name: "mobile-dark", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "dark" },
];

// Invented: long words and many of them, ending in what tells two apart.
const EXTREME_NAME = "Synthetic Extraordinarily Longwinded Posterior Chain Session With Supersetted Accessories Variant B";

/** WCAG 1.4.10: at 320 CSS px the page itself must not scroll sideways. */
async function reflow(page) {
  const r = await page.evaluate((extreme) => {
    for (const el of document.querySelectorAll("[data-user-title]")) el.textContent = extreme;
    const width = document.documentElement.scrollWidth;
    // A word cut in the middle: its letters sit on two lines. Words wider than
    // most of the screen (long identifiers) have to break.
    const cut = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || el.ownerSVGElement || ["SCRIPT", "STYLE", "OPTION", "TITLE"].includes(el.tagName)) continue;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || getComputedStyle(el).visibility === "hidden") continue;
      for (const m of n.textContent.matchAll(/\p{L}{2,}/gu)) {
        // An identifier (A_SETTING_NAME, hevy2garmin), a path or raw JSON may break.
        const around = n.textContent.slice(0, m.index).split(/\s/).pop() + n.textContent.slice(m.index).split(/\s/)[0];
        if (/[_{}/=0-9]/.test(around)) continue;
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const rects = [...range.getClientRects()].filter((x) => x.width > 0);
        const wordWidth = rects.reduce((sum, x) => sum + x.width, 0);
        // A word of a user's own name that is wider than its column has to break.
        if (el.closest("[data-user-title]") && wordWidth > box.width) continue;
        if (new Set(rects.map((x) => Math.round(x.top))).size > 1 && wordWidth < window.innerWidth * 0.8) cut.add(`${m[0]} in "${n.textContent.trim().slice(0, 40)}" (${Math.round(box.width)} px)`);
      }
    }
    // Text the page hides: cut off at the edge of its box (with or without "…").
    const short = new Set();
    for (const el of document.body.querySelectorAll("*")) {
      const s = getComputedStyle(el);
      if (el.clientWidth <= 1 || s.visibility === "hidden" || !el.textContent.trim()) continue;
      const hidesX = ["hidden", "clip"].includes(s.overflowX) && el.scrollWidth > el.clientWidth + 1;
      const clamped = s.webkitLineClamp !== "none" && el.scrollHeight > el.clientHeight + 1;
      if (hidesX || clamped) short.add(`<${el.tagName.toLowerCase()}> "${el.textContent.trim().slice(0, 40)}" (${el.clientWidth} of ${el.scrollWidth} px)`);
    }
    // A closed selection hides what does not fit, without any overflow to read:
    // its value is measured in its own font. Where it may wrap (base-select) the
    // longest word has to fit, otherwise the whole value and the native arrow.
    const pen = document.createElement("canvas").getContext("2d");
    for (const el of document.querySelectorAll("select")) {
      const s = getComputedStyle(el);
      if (!el.options.length || el.clientWidth <= 1 || s.visibility === "hidden") continue;
      pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const wraps = s.appearance === "base-select" && s.whiteSpace !== "nowrap";
      const room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - (s.appearance === "base-select" ? 0 : parseFloat(s.fontSize));
      // Every value one can choose, not only the chosen one. A soft hyphen is a
      // place to split, and the part before it then ends in a hyphen.
      for (const option of el.options) {
        const value = option.textContent.trim();
        const parts = wraps ? value.split(/\s+/).flatMap((w) => w.split("\u00ad").map((t, i, all) => (i < all.length - 1 ? `${t}-` : t))) : [value];
        const need = Math.max(...parts.map((t) => pen.measureText(t).width));
        if (need > room + 1) short.add(`<select> "${value.slice(0, 40)}" (${Math.round(room)} of ${Math.round(need)} px)`);
      }
      if (el.scrollHeight > el.clientHeight + 1) short.add(`<select> "${el.selectedOptions[0]?.textContent.trim().slice(0, 40)}" (higher than its box)`);
    }
    const bars = [...document.querySelectorAll("nav, header")]
      .filter((el) => ["fixed", "sticky"].includes(getComputedStyle(el).position))
      .map((el) => el.getBoundingClientRect().height / window.innerHeight)
      .filter((share) => share > 0.205)
      .map((share) => `a fixed bar takes ${Math.round(share * 100)} % of the height`);
    return { width, viewport: window.innerWidth, cut: [...cut].slice(0, 8), short: [...short].slice(0, 8), bars };
  }, EXTREME_NAME);
  const violation = (id, help, nodes) => (nodes.length ? [{ id, impact: "serious", wcag: true, help, nodes }] : []);
  return {
    incomplete: [],
    violations: [
      ...violation("reflow-1.4.10", "Content must reflow", r.width > r.viewport + 1 ? [`page is ${r.width} px wide in a ${r.viewport} px viewport`] : []),
      ...violation("ui-whole-words", "Words are not cut at large text", r.cut),
      ...violation("ui-full-text", "No text is shortened", r.short),
      ...violation("ui-bar-height", "A fixed bar leaves the page readable", r.bars),
    ],
  };
}

/**
 * The UI rules' own thresholds, on what is actually rendered: no text below
 * 12 px, and on a touch screen no control below 48 x 48 (a link inside a
 * sentence is exempt, as in WCAG 2.5.8; a checkbox is measured with its label).
 */
async function sizes(page, touch) {
  return page.evaluate((touch) => {
    const seen = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.clipPath === "none";
    };
    const name = (el) => `<${el.tagName.toLowerCase()}> "${(el.getAttribute("aria-label") || el.textContent || el.getAttribute("type") || "").trim().slice(0, 40)}"`;
    const small = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!n.textContent.trim() || !el || ["SCRIPT", "STYLE", "OPTION", "TITLE"].includes(el.tagName.toUpperCase()) || !seen(el)) continue;
      const scale = el.ownerSVGElement ? (el.getScreenCTM()?.a ?? 1) : 1;
      const px = parseFloat(getComputedStyle(el).fontSize) * scale;
      if (px < 11.95) small.add(`${px.toFixed(1)}px ${name(el)}`);
    }
    const targets = new Set();
    if (touch) {
      for (const el of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, summary")) {
        const box = el.matches("input[type=checkbox], input[type=radio]") ? (el.closest("label") ?? el) : el;
        if (!seen(box) || (el.tagName === "A" && getComputedStyle(el).display === "inline")) continue;
        const r = box.getBoundingClientRect();
        if (r.width < 47.5 || r.height < 47.5) targets.add(`${Math.round(r.width)}x${Math.round(r.height)} ${name(el)}`);
      }
    }
    const violation = (id, help, nodes) => (nodes.size ? [{ id, impact: "serious", wcag: true, help, nodes: [...nodes].slice(0, 8) }] : []);
    return [...violation("ui-text-12px", "No text below 12 px", small), ...violation("ui-target-48px", "Touch targets at least 48 x 48", targets)];
  }, touch);
}

async function scan(page) {
  await page.addScriptTag({ content: axeSource });
  return page.evaluate(async (wcag) => {
    const r = await window.axe.run(document, { runOnly: { type: "tag", values: [...wcag, "best-practice"] } });
    const incomplete = r.incomplete
      .filter((v) => v.tags.some((t) => wcag.includes(t)))
      .flatMap((v) => v.nodes.map((n) => ({ id: v.id, target: n.target.join(" "), why: (n.any[0]?.message ?? n.failureSummary ?? "").slice(0, 160) })));
    return { incomplete, violations: r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      wcag: v.tags.some((t) => wcag.includes(t)),
      help: v.help,
      nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(" ")}: ${(n.failureSummary ?? "").split("\n").slice(0, 2).join(" ")}`),
    })) };
  }, WCAG);
}

/**
 * The UI rules' text matrix (ui-text/check.mjs): every page, one browser, once per
 * language. The browser's language (Accept-Language) picks the dashboard's.
 */
/**
 * Every kind of control focused and pressed, in both looks, and every text field while the window, the
 * text size and the look change (design rules, edition 1.4, section 7 and L-13).
 */
async function controlsAndTyping(browser) {
  const found = [];
  let fields = 0;
  const kinds = { light: new Set(), dark: new Set() };
  for (const colorScheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme });
    const page = await context.newPage();
    await open(page, base, "/login", { waitUntil: "networkidle" });
    await signIn(page, base, password);
    for (const path of pages) {
      await open(page, base, path, { waitUntil: "networkidle" });
      if (colorScheme === "light") {
        const count = await page.locator(TEXT_FIELDS).count();
        for (let i = 0; i < count; i++, fields++) found.push(...(await keepsTyping(page, page.locator(TEXT_FIELDS).nth(i))).map((f) => `${path} field ${i + 1}: ${f}`));
        // What was typed above is no state a person comes back to.
        if (count) await open(page, base, path, { waitUntil: "networkidle" });
      }
      found.push(...(await checkControls(page, kinds[colorScheme])).map((f) => `${colorScheme} ${path}: ${f}`));
    }
    await context.close();
  }
  // The kinds and fields the rehearsed pages have: fewer means that a page did not show them.
  if (Math.min(kinds.light.size, kinds.dark.size) < 20) found.push(`only ${kinds.light.size} and ${kinds.dark.size} kinds of control`);
  if (fields < 8) found.push(`only ${fields} text fields`);
  console.log(found.length ? `FAIL  controls and typing  ${found.join("; ")}` : `PASS  controls and typing (${kinds.light.size} kinds of control in two looks, ${fields} text fields through 7 changes)`);
  return found.length;
}

async function textMatrix(browser, locale) {
  const fixtures = await checkFixtures(browser);
  console.log(fixtures.failed.length ? `FAIL  ${locale} text probe negative tests: ${fixtures.failed.join("; ")}` : `PASS  ${locale} text probe turns red on each of its deliberate errors (${fixtures.count} pages)`);
  const found = new Map();
  const reference = {};
  // Signed in once; every view reuses the session (sign-ins are rate limited).
  const first = await browser.newContext({ locale });
  const firstPage = await first.newPage();
  await signIn(firstPage, base, password);
  const session = await first.storageState();
  await first.close();
  // One window and face after another at its three sizes (100 % first: the others are measured
  // against it), four such series at a time, so that the scan fits the time limit of the CI job.
  const series = Object.values(Object.groupBy(matrix, (run) => `${run.width}x${run.height} ${Boolean(run.wide)} ${Boolean(run.dark)}`));
  const view = async (run) => {
    const context = await browser.newContext({ locale, viewport: { width: run.width, height: run.height }, colorScheme: run.dark ? "dark" : "light" });
    await context.addInitScript(setText, { percent: run.text, wide: Boolean(run.wide) });
    await context.route("**/api/unmapped-exercises", (route) =>
      route.fulfill({ json: { unmapped: [{ name: "Single Arm Landmine Rotational Press (synthetic)", count: 3 }] } }),
    );
    const page = await context.newPage();
    const measure = async (path) => {
      await page.waitForTimeout(200);
      const key = `${run.width}x${run.height}${run.wide ? " wide" : ""}${run.dark ? " dark" : ""} ${path}`;
      const result = await checkText(page, run.text, reference[key]);
      if (run.text === 100) reference[key] = result.sizes;
      for (const f of result.found) {
        const id = `${f.rule} ${path} "${f.text.slice(0, 40)}" (${f.detail})`;
        if (!found.has(id)) found.set(id, []);
        found.get(id).push(`${run.width}x${run.height}@${run.text}${run.wide ? " wide" : ""}${run.dark ? " dark" : ""}`);
      }
    };
    await open(page, base, "/login", { waitUntil: "networkidle" });
    await measure("/login");
    await context.addCookies(session.cookies);
    for (const path of pages) {
      await open(page, base, path, { waitUntil: "networkidle" });
      await measure(path);
    }
    await context.close();
  };
  const worker = async () => {
    for (let runs = series.shift(); runs; runs = series.shift()) for (const run of runs) await view(run);
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  // The loading, error and offline states, in both languages.
  const states = await checkStates(browser, base, session, pages, locale);
  if (states.views) console.log(states.found.length ? `FAIL  ${locale} text in loading, error and offline states: ${states.found.length} finding(s)` : `PASS  ${locale} text in loading, error and offline states (${states.views} views)`);
  for (const line of states.found) console.log(`        ${line}`);
  const late = await checkLateFont(browser, base, session, pages, locale);
  console.log(late.found.length ? `FAIL  ${locale} late font: ${late.found.length} finding(s)` : `PASS  ${locale} late font: readable before it, no jump when it arrives (${late.views} views at ${late.widths.join(", ")} px, stand-in ${late.standIn})`);
  for (const line of late.found) console.log(`        ${line}`);
  report.results.text = { ...report.results.text, [locale]: [...found].map(([id, at]) => ({ id, at })) };
  console.log(found.size ? `FAIL  ${locale} text matrix: ${found.size} finding(s)` : `PASS  ${locale} text matrix (${matrix.length} views of ${pages.length + 1} pages)`);
  for (const [id, at] of [...found].sort()) console.log(`        ${id}  [${at.length}× ${at.slice(0, 4).join(", ")}]`);
  return found.size + fixtures.failed.length + states.found.length + late.found.length;
}

const report = { target: base, at: new Date().toISOString(), axe: axeVersion(), results: {}, incomplete: {} };
let failures = 0;
let undecided = 0;
const browser = await chromium.launch({ args: [REAL_WIDTHS], ...(process.env.H2G_A11Y_CHROMIUM ? { executablePath: process.env.H2G_A11Y_CHROMIUM } : {}) });
try {
  for (const vp of viewports) {
    const context = await browser.newContext({ viewport: vp.viewport, isMobile: vp.isMobile, hasTouch: vp.hasTouch, colorScheme: vp.colorScheme ?? "light" });
    // The user's larger system text: the root size grows, px sizes do not.
    // Set in a wide face, so that what fits here also fits a device's own font.
    if (vp.textPercent) {
      await context.addInitScript((percent) => {
        document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${percent}%`; const w = document.createElement("style"); w.textContent = '* { font-family: "DejaVu Sans" !important }'; document.head.append(w); });
      }, vp.textPercent);
    }
    // The staging data has no unmapped exercise; the card they show is part of /mappings.
    await context.route("**/api/unmapped-exercises", (route) =>
      route.fulfill({ json: { unmapped: [{ name: "Single Arm Landmine Rotational Press (synthetic)", count: 3 }] } }),
    );
    const page = await context.newPage();
    const record = (key, { violations, incomplete }) => {
      report.results[key] = violations;
      report.incomplete[key] = incomplete;
      undecided += incomplete.length;
      const wcag = violations.filter((v) => v.wcag);
      failures += wcag.length;
      console.log(`${wcag.length ? "FAIL" : "PASS"}  ${key}${violations.length ? `  ${violations.map((v) => `${v.id}${v.wcag ? "" : " (best practice)"}`).join(", ")}` : ""}`);
      for (const v of wcag) for (const n of v.nodes) console.log(`        ${v.id}: ${n}`);
    };
    const check = async (p) => {
      const result = vp.reflowOnly ? await reflow(p) : await scan(p);
      if (!vp.reflowOnly) result.violations.push(...(await sizes(p, Boolean(vp.hasTouch))));
      const layout = async (id, help, nodes) => nodes.length && result.violations.push({ id, impact: "serious", wcag: true, help, nodes: nodes.slice(0, 8) });
      await layout("ui-columns-reachable", "No column is reached only by scrolling sideways", await tablesReachable(p));
      await layout("ui-select-centred", "A selection's value stands in the middle of its box", await selectsCentred(p));
      await layout("ui-select-arrow", "A selection's value stands clear of its arrow", await selectsClear(p));
      return result;
    };
    await open(page, base, "/login", { waitUntil: "networkidle" });
    record(`${vp.name} /login`, await check(page));
    await signIn(page, base, password);
    // The staging data has no custom mapping; its row on /mappings shows a name
    // beside a button. Never written where the staging check was switched off.
    if (process.env.H2G_BROWSER_ALLOW_REAL !== "1") {
      const saved = await page.request.post(`${base}/api/mapping`, { data: { hevy_name: EXTREME_NAME, category: 0, subcategory: 1 } });
      if (!saved.ok()) throw new Error(`could not add the synthetic mapping: HTTP ${saved.status()}`);
    }
    for (const path of pages) {
      await open(page, base, path, { waitUntil: "networkidle" });
      await page.waitForTimeout(500);
      record(`${vp.name} ${path}`, await check(page));
    }
    // Removed again: the dialog checks expect no mapping of anyone else.
    if (process.env.H2G_BROWSER_ALLOW_REAL !== "1") {
      const removed = await page.request.post(`${base}/api/mapping/delete`, { data: { hevy_name: EXTREME_NAME } });
      if (!removed.ok()) throw new Error(`could not remove the synthetic mapping: HTTP ${removed.status()}`);
    }
    await context.close();
  }
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await open(page, base, "/login", { waitUntil: "networkidle" });
  await signIn(page, base, password);
  // Every dialog is also measured narrow at twice the text size.
  const inDialog = async (label) => {
    await page.setViewportSize({ width: 320, height: 900 });
    // First as the page stands, in the shared font; then in the same wide face as the large-text views.
    const own = (await checkText(page, 100)).found;
    const wide = await page.addStyleTag({ content: '* { font-family: "DejaVu Sans" !important }' });
    await page.evaluate(() => (document.documentElement.dataset.wideFace = ""));
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    // The bar lets go of the edge a moment after the text has grown.
    await page.waitForTimeout(250);
    const found = [...own, ...(await checkText(page, 100)).found];
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (sideways > 1) found.push({ rule: "reflow", text: "page", detail: `${sideways} px wider than the screen` });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
      delete document.documentElement.dataset.wideFace;
    });
    await wide.evaluate((node) => node.remove());
    await page.setViewportSize({ width: 390, height: 844 });
    return found.map((f) => `${label} dialog: ${f.rule} "${f.text.slice(0, 40)}" (${f.detail})`);
  };
  const broken = await checkDialogs(page, base, inDialog);
  report.results.dialogs = broken;
  failures += broken.length;
  console.log(broken.length ? `FAIL  dialogs  ${broken.join("; ")}` : "PASS  dialogs");
  // The Routines search field ends where the list below it ends (audit H-06).
  const apart = [];
  for (const width of [360, 412, 600]) {
    await page.setViewportSize({ width, height: 832 });
    await open(page, base, "/routines", { waitUntil: "networkidle" });
    const field = await page.getByRole("searchbox").first().boundingBox();
    const main = await page.locator("main").evaluate((m) => m.getBoundingClientRect().right - parseFloat(getComputedStyle(m).paddingRight));
    if (!field) apart.push(`${width}: no search field`);
    else if (Math.abs(field.x + field.width - main) > 1) apart.push(`${width}: the field ends at ${Math.round(field.x + field.width)}, the list at ${Math.round(main)}`);
  }
  failures += apart.length;
  console.log(apart.length ? `FAIL  routines search  ${apart.join("; ")}` : "PASS  routines search");
  await context.close();
  failures += await controlsAndTyping(browser);
  failures += await writesWaiting(browser, base, password);
  for (const locale of ["en-US", "de-DE"]) failures += await textMatrix(browser, locale);
} finally {
  await browser.close();
}
if (process.env.H2G_A11Y_REPORT) writeFileSync(process.env.H2G_A11Y_REPORT, JSON.stringify(report, null, 2));
console.log(`\n${failures ? `${failures} WCAG violation(s)` : "no WCAG A/AA violation"} on ${Object.keys(report.results).length} page views (axe ${report.axe}; ${undecided} node(s) axe could not decide, listed in the report)`);
process.exit(failures ? 1 : 0);
