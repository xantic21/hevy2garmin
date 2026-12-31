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
 * Run in the page: what the xantform design rules, edition 1.4, ask of roles, motion and surface and the
 * shared probe does not measure. The weight each role has; the container of the active entry; one curve
 * and six lengths, none of them with reduced motion, nothing that waits or runs on; every surface opaque,
 * no blur, no gradient, no glow.
 */
export function standard() {
  const found = [], seen = new Set();
  const add = (rule, el, detail) => {
    const text = (el.textContent || el.localName || "").trim().slice(0, 40), key = `${rule}|${text}|${detail}`;
    if (!seen.has(key)) found.push({ rule, text, where: el.localName, detail });
    seen.add(key);
  };
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const roles = [["button", ".oui-button", "600"], ["label", "label, th, .oui-pill, b, strong, nav a:not(:has(img))", "500"], ["field", "input, select, textarea", "400"]];
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const written = [...document.querySelectorAll("input, select, textarea")];
  for (let node = texts.nextNode(); node; node = texts.nextNode()) if (node.data.trim() && !node.parentElement.closest("style, script, nextjs-portal")) written.push(node.parentElement);
  for (const el of written) {
    const role = shown(el) && roles.find(([name, selector]) => (name === "field" ? el.matches(selector) : el.closest(selector) && !el.matches("input, select, textarea, option")));
    if (role && getComputedStyle(el).fontWeight !== role[2]) add("role", el, `a ${role[0]} at ${getComputedStyle(el).fontWeight}`);
  }
  // The active entry of a bar has a container of its own, not only another colour or weight.
  const fill = (el) => getComputedStyle(el).backgroundColor;
  for (const entry of document.querySelectorAll("nav [aria-current=page]:not(:has(img))")) {
    if (shown(entry) && ![entry, ...entry.querySelectorAll("*")].some((el) => shown(el) && /^rgb\(/.test(fill(el)) && fill(el) !== fill(entry.closest("nav")))) add("role", entry, "the active entry has no container");
  }

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ms = (list) => list.split(", ").map((time) => Math.round(parseFloat(time) * (time.endsWith("ms") ? 1 : 1000)));
  for (const el of document.querySelectorAll("html, body, body *")) {
    if (el.closest("nextjs-portal")) continue;
    for (const part of [undefined, "::before", "::after"]) {
      const style = getComputedStyle(el, part);
      const times = style.transitionProperty === "none" ? [] : ms(style.transitionDuration).filter(Boolean);
      if (times.length) {
        if (still) add("motion", el, `moves for ${times[0]} ms although less motion is asked for`);
        if (times.some((time) => ![150, 160, 200, 240, 280, 300].includes(time))) add("motion", el, `moves for ${style.transitionDuration}`);
        if (style.transitionTimingFunction.split(/, (?=[a-z])/).some((curve) => curve !== "cubic-bezier(0.22, 0.25, 0, 1)")) add("motion", el, `moves with ${style.transitionTimingFunction}`);
        if (ms(style.transitionDelay).some(Boolean)) add("motion", el, `waits ${style.transitionDelay} before it moves`);
      }
      if (style.animationName !== "none") add("motion", el, `the animation ${style.animationName}`);
      if (style.scrollBehavior === "smooth") add("motion", el, "scrolls smoothly");
      if (style.backdropFilter !== "none" || /blur|drop-shadow/.test(style.filter)) add("surface", el, `${style.backdropFilter} ${style.filter}`);
      if (/gradient\(/.test(style.backgroundImage)) add("surface", el, "a gradient");
      if (/ 0px 0px [1-9][\d.]*px/.test(style.boxShadow)) add("surface", el, `a glow, ${style.boxShadow}`);
      const alpha = /^rgba\(.*, ([\d.]+)\)$|^.*\/ ([\d.]+)\)$/.exec(style.backgroundColor);
      if (alpha && Number(alpha[1] ?? alpha[2]) > 0) add("surface", el, `see-through: ${style.backgroundColor}`);
    }
    if (/^(animate|animateMotion|animateTransform)$/.test(el.localName)) add("motion", el, `<${el.localName}>`);
    if (el.matches("nav, dialog, header:not(main header)") && shown(el) && !/^rgb\(/.test(fill(el))) add("surface", el, `a bar or dialog without a surface: ${fill(el)}`);
  }
  return found;
}

/**
 * Each kind of control on the page once focused and pressed: the focus and the press can be seen, a
 * pressed text has 4.5 : 1 on its surface, and nothing changes its size. The selected state is part of
 * standard() (navigation) and of the browser's own controls, the busy one of checkStates. No click
 * reaches the page. `kinds` collects what was looked at.
 */
export async function checkControls(page, kinds = new Set()) {
  const found = [], selector = "button, a[href], input:not([type=hidden]), select, textarea, summary";
  await page.evaluate(() => addEventListener("click", (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, { capture: true }));
  await page.keyboard.press("Shift");
  found.push(...(await page.evaluate(cutRings, selector)));
  for (const control of await page.$$(selector)) {
    const kind = await control.evaluate((el) => {
      if (!el.checkVisibility() || el.matches(":disabled")) return "";
      const family = /oui-button-\w+/.exec(el.className)?.[0] ?? (el.closest("nav") && !el.querySelector("img") ? "navigation" : "");
      const selected = el.checked || el.getAttribute("aria-current") || el.getAttribute("aria-pressed") === "true";
      return [el.localName, el.localName === "input" ? el.type : "", family, selected ? "selected" : ""].filter(Boolean).join(" ");
    });
    if (!kind || kinds.has(kind)) continue;
    await control.scrollIntoViewIfNeeded();
    const box = await control.boundingBox();
    if (!box) continue;
    kinds.add(kind);
    const rest = await control.evaluate(controlLook);
    await page.keyboard.press("Shift");
    await control.focus();
    const focused = await control.evaluate(controlLook);
    if (focused.ring < 3) found.push(`${kind}: the focus ring has ${focused.ring.toFixed(2)} : 1`);
    await control.evaluate((el) => el.blur());
    let pressed = rest;
    // The browser opens its own list for a selection field.
    if (!kind.startsWith("select")) {
      await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 24));
      await page.mouse.down();
      await page.waitForTimeout(200);
      pressed = await control.evaluate(controlLook);
      await page.mouse.move(0, 0);
      await page.mouse.up();
      if (pressed.paint === rest.paint && !pressed.drawn) found.push(`${kind}: a press changes nothing`);
      if (pressed.least < 4.5) found.push(`${kind}: pressed, its text has ${pressed.least.toFixed(2)} : 1`);
    }
    if (new Set([rest.size, focused.size, pressed.size]).size > 1) found.push(`${kind}: ${rest.size} at rest, ${focused.size} focused, ${pressed.size} pressed`);
    await control.evaluate((el) => el.blur());
  }
  return found;
}

/** Run in the page: every control whose focus ring reaches beyond the window or beyond a box that cuts it off. */
function cutRings(selector) {
  const found = [], top = scrollY;
  for (const el of document.querySelectorAll(selector)) {
    if (!el.checkVisibility() || el.matches(":disabled")) continue;
    el.focus({ preventScroll: true });
    const style = getComputedStyle(el), box = el.getBoundingClientRect();
    const reach = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
    const cut = [box.left - reach < -0.5 || box.right + reach > document.documentElement.clientWidth + 0.5 ? "the window" : ""];
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const own = getComputedStyle(e), edge = e.getBoundingClientRect();
      const wide = box.left - reach < edge.left - 0.5 || box.right + reach > edge.right + 0.5;
      const tall = box.top - reach < edge.top - 0.5 || box.bottom + reach > edge.bottom + 0.5;
      if ((own.overflowX !== "visible" && wide) || (["hidden", "clip"].includes(own.overflowY) && tall)) cut.push(`a box (${e.localName})`);
    }
    const by = cut.find(Boolean);
    if (by) found.push(`${el.localName} "${(el.textContent || el.getAttribute("aria-label") || el.id).trim().slice(0, 30)}": the focus ring is cut off by ${by}`);
    el.blur();
  }
  scrollTo(0, top);
  return found;
}

/** Run in the page: the size, the colours, the least contrast of the text and that of the focus ring of one control. */
function controlLook(el) {
  const rgb = (value) => /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value)?.slice(1).map(Number);
  const light = (c) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => {
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const surface = (from) => {
    for (let e = from; e; e = e.parentElement) {
      const c = rgb(getComputedStyle(e).backgroundColor);
      if (c) return c;
    }
    return [255, 255, 255];
  };
  const style = getComputedStyle(el), box = el.getBoundingClientRect(), ring = rgb(style.outlineColor);
  const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let least = 21;
  for (let node = text.nextNode(); node; node = text.nextNode()) {
    const own = node.data.trim() && rgb(getComputedStyle(node.parentElement).color);
    if (own) least = Math.min(least, contrast(own, surface(node.parentElement)));
  }
  return {
    size: `${Math.round(box.width)}x${Math.round(box.height)}`,
    least,
    paint: [style.backgroundColor, style.color, style.borderColor].join(" "),
    ring: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2 && ring ? contrast(ring, surface(el.parentElement)) : 0,
    // The browser draws the press on a tick box itself.
    drawn: el.matches("input[type=checkbox], input[type=radio]"),
  };
}

/** The fields a person types letters or numbers into. */
export const TEXT_FIELDS = "main :is(input:not([type=checkbox], [type=radio], [type=hidden], [type=date]), textarea):visible:enabled";

/** What a change of the window, the text size or the look must leave as it is while someone types. */
const CHANGES = [
  ["a phone held upright", { viewport: { width: 360, height: 740 } }],
  ["a phone held sideways", { viewport: { width: 740, height: 360 } }],
  ["a wide window", { viewport: { width: 1280, height: 900 } }],
  ["large text", { percent: 200 }],
  ["large text on a phone", { viewport: { width: 360, height: 740 } }],
  ["dark", { colorScheme: "dark" }],
  ["light and the usual text again", { percent: 100, colorScheme: "light" }],
];

/**
 * Edition 1.4, L-13: someone types into `field` while the window, the text size and the look change. The
 * focus stays in the same field, what is typed and chosen anywhere on the page stays, so do the marked
 * letters and the order of the controls, and the field stays on the screen and clear of the bars.
 * `fault` runs in the page before the first change (negative controls).
 */
export async function keepsTyping(page, field, fault) {
  const size = page.viewportSize(), found = [];
  await field.focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Rudern 12");
  // A field for an address or a number has no marked letters that a page can read.
  await field.evaluate((el) => {
    try { el.setSelectionRange(2, 5); } catch {}
    globalThis.kept = { el, all: [...document.querySelectorAll("main :is(input, select, textarea, button, summary, a[href])")] };
  });
  if (fault) await page.evaluate(fault);
  const read = () => field.page().evaluate(() => {
    const { el, all } = globalThis.kept;
    let marked = "";
    try { marked = `${el.selectionStart}-${el.selectionEnd}`; } catch {}
    const box = el.getBoundingClientRect();
    const bars = [...document.querySelectorAll("nav, header:not(main header)")].filter((bar) => /fixed|sticky/.test(getComputedStyle(bar).position)).map((bar) => bar.getBoundingClientRect()).filter((bar) => bar.height > 0);
    return {
      focus: document.activeElement === el && el.isConnected, marked,
      values: all.map((c) => `${c.value ?? ""}|${c.checked ?? ""}|${c.parentElement?.open ?? ""}`).join("\n"),
      order: JSON.stringify([...document.querySelectorAll("main :is(input, select, textarea, button, summary, a[href])")].map((c) => all.indexOf(c))),
      seen: box.top >= 0 && box.bottom <= innerHeight && !bars.some((bar) => box.bottom > bar.top + 1 && box.top < bar.bottom - 1),
    };
  });
  const before = await read();
  if (!before.focus || !before.values.includes("Rudern 12") && !before.values.includes("12")) found.push("nothing was typed");
  for (const [name, change] of CHANGES) {
    if (change.viewport) await page.setViewportSize(change.viewport);
    if (change.colorScheme) await page.emulateMedia({ colorScheme: change.colorScheme });
    if (change.percent) await page.evaluate((percent) => (document.documentElement.style.fontSize = `${percent}%`), change.percent);
    await page.waitForTimeout(350);
    const now = await read();
    if (!now.focus) found.push(`${name}: the field lost the focus`);
    for (const [what, words] of [["values", "something typed or chosen changed"], ["marked", "the marked letters changed"], ["order", "the order of the controls changed"]]) if (now[what] !== before[what]) found.push(`${name}: ${words}`);
    if (!now.seen) found.push(`${name}: the field is off the screen or behind a bar`);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ""));
  await page.setViewportSize(size);
  return found;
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
  found.push(...(await page.evaluate(standard)));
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
