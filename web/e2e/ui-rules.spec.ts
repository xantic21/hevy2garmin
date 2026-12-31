/**
 * Audit H-16 and H-07: faults the text matrix never saw. Each rule is run on the
 * real pages and, as its negative control, on a page with that fault planted.
 */
import { expect, test, type Page } from "@playwright/test";
import { dashboard } from "../lib/i18n/dashboard";
import { settings } from "../lib/i18n/settings";
import { checkControls, checkText, keepsTyping, setText, TEXT_FIELDS } from "../scripts/ui-text/check.mjs";

const PAGES = ["/dashboard", "/workouts", "/settings", "/setup"];
/** The widest gap a page leaves between two of its blocks. */
const MAX_GAP = 64;

/** `lang` and the heading follow the reader's language. */
async function language(page: Page, lang: "de" | "en"): Promise<string[]> {
  const found: string[] = [];
  const actual = await page.evaluate(() => document.documentElement.lang);
  if (actual !== lang) found.push(`lang="${actual}" on a ${lang} page`);
  if (new URL(page.url()).pathname === "/dashboard") {
    const heading = (await page.locator("h1").first().innerText()).trim();
    if (heading !== dashboard[lang].title) found.push(`heading "${heading}" on a ${lang} page`);
  }
  return found;
}

/** Every icon of the header and the navigation takes up room. */
function icons(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    let seen = 0;
    for (const bar of document.querySelectorAll("nav, header")) {
      if (bar.getBoundingClientRect().height === 0) continue;
      for (const icon of bar.querySelectorAll("svg, img")) {
        seen++;
        const box = icon.getBoundingClientRect();
        if (box.width < 1 || box.height < 1 || getComputedStyle(icon).visibility === "hidden") found.push("an icon of a bar is not shown");
      }
    }
    if (!seen) found.push("no icon in any bar");
    return found;
  });
}

/** No empty stretch between two blocks of a page. */
function gaps(page: Page): Promise<string[]> {
  return page.evaluate((max) => {
    const boxes = [...document.querySelectorAll("main > *")]
      .map((e) => ({ e, box: e.getBoundingClientRect() }))
      .filter(({ e, box }) => box.height > 0 && getComputedStyle(e).position !== "fixed");
    return boxes.slice(1).flatMap(({ box }, i) => {
      const gap = Math.round(box.top - boxes[i].box.bottom);
      return gap > max ? [`${gap}px of nothing between two blocks`] : [];
    });
  }, MAX_GAP);
}

/** Tabbing shows where the focus is, and never behind a bar that holds the edge. */
async function focus(page: Page): Promise<string[]> {
  const found: string[] = [];
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const fault = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || el.closest("nav, header, nextjs-portal")) return null;
      const style = getComputedStyle(el);
      const name = (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30);
      // Text fields mark focus with their border colour; everything else wears a ring.
      const field = el.matches("input:not([type=checkbox]):not([type=radio]), select, textarea");
      if (!field && (style.outlineStyle === "none" || parseFloat(style.outlineWidth) === 0) && style.boxShadow === "none") return `no focus ring on "${name}"`;
      const box = el.getBoundingClientRect();
      for (const bar of document.querySelectorAll("nav, header")) {
        const b = bar.getBoundingClientRect();
        const position = getComputedStyle(bar).position;
        if (b.height === 0 || (position !== "fixed" && position !== "sticky")) continue;
        if (box.bottom > b.top + 1 && box.top < b.bottom - 1) return `"${name}" has the focus behind a bar`;
      }
      return null;
    });
    if (fault) found.push(fault);
  }
  return found;
}

test("focus ring, bar icons, spacing and language hold, and each fault is noticed", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "the runs set their own window sizes");
  test.setTimeout(300_000);
  const found: string[] = [];
  for (const [locale, lang] of [["de-DE", "de"], ["en-US", "en"]] as const) {
    for (const viewport of [{ width: 384, height: 832 }, { width: 1280, height: 900 }]) {
      const context = await browser.newContext({ baseURL, locale, viewport });
      expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
      const page = await context.newPage();
      for (const path of PAGES) {
        await page.goto(path, { waitUntil: "networkidle" });
        const here = [...(await language(page, lang)), ...(await icons(page)), ...(await gaps(page)), ...(await focus(page))];
        found.push(...here.map((f) => `${locale} ${viewport.width} ${path}: ${f}`));
      }
      await context.close();
    }
  }
  expect(found).toEqual([]);

  // Negative controls: the same rules, one planted fault each.
  const context = await browser.newContext({ baseURL, locale: "de-DE", viewport: { width: 384, height: 832 } });
  await context.request.post("/api/login", { data: { password: "test-pw" } });
  const page = await context.newPage();
  const planted = async (css: string, check: () => Promise<string[]>) => {
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    if (css) await page.addStyleTag({ content: css });
    expect(await check(), css).not.toEqual([]);
  };
  await planted("*:focus-visible { outline: none !important; box-shadow: none !important }", () => focus(page));
  await planted("nav svg, header img { display: none !important }", () => icons(page));
  await planted("main > * + * { margin-top: 260px !important }", () => gaps(page));
  await planted("", async () => {
    await page.evaluate(() => { document.documentElement.lang = "fr"; });
    return language(page, "de");
  });
  await planted("", async () => {
    await page.locator("h1").first().evaluate((h) => { h.textContent = "Sync status"; });
    return language(page, "de");
  });
  await context.close();
});

// The xantform design rules, edition 1.4. That every page follows them is part of the text matrix
// (checkText); here every rule is shown to notice its fault on a real page.
test("weight, role, motion and surface: with less motion nothing moves, and each fault is noticed", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "one window is enough");
  test.setTimeout(120_000);
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce" });
  expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
  const page = await context.newPage();
  const look = async () => (await checkText(page, 100, undefined)).found;
  for (const path of PAGES) {
    await page.goto(path, { waitUntil: "networkidle" });
    expect(await look(), path).toEqual([]);
  }
  const moving = await page.evaluate(() => [...document.querySelectorAll(".oui-button")].map((b) => getComputedStyle(b).transitionDuration));
  expect(new Set(moving)).toEqual(new Set(["0s"]));
  await page.addStyleTag({ content: ".oui-button { transition: opacity 150ms cubic-bezier(0.22, 0.25, 0, 1) !important }" });
  expect((await look()).map((f) => f.detail)).toEqual(expect.arrayContaining([expect.stringMatching(/^moves for 150 ms although/)]));

  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const [css, rule, detail] of [
    ["h1 { font-weight: 700 !important }", "weight", /^title drawn in the weight 700$/],
    ["h2 { font-weight: 500 !important }", "weight", /^title drawn in the weight 500$/],
    ["p { font-weight: 450 !important }", "weight", /^drawn in the weight 450$/],
    ['p { font-variation-settings: "wght" 680 !important }', "weight", /font-variation-settings/],
    [".oui-button { font-weight: 500 !important }", "role", /^a button at 500$/],
    ["label { font-weight: 400 !important }", "role", /^a label at 400$/],
    ["nav a { font-weight: 600 !important }", "role", /^a label at 600$/],
    ["input { font-weight: 500 !important }", "role", /^a field at 500$/],
    ["nav [aria-current] { background: none !important }", "role", /^the active entry has no container$/],
    [".oui-button { transition-duration: 400ms !important }", "motion", /^moves for 0\.4s/],
    [".oui-button { transition-timing-function: cubic-bezier(0.22, 0.25, 0, 1), ease !important }", "motion", /^moves with .*, ease$/],
    [".oui-button { transition-delay: 100ms !important }", "motion", /^waits 0\.1s/],
    ["@keyframes on { to { opacity: 0.5 } } h1 { animation: on 1s infinite }", "motion", /^the animation on$/],
    ["html { scroll-behavior: smooth !important }", "motion", /^scrolls smoothly$/],
    ["nav { background: rgb(255 255 255 / 0.9) !important }", "surface", /^a bar or dialog without a surface/],
    [".oui-card { background: rgb(255 255 255 / 0.7) !important }", "surface", /^see-through/],
    ["nav { backdrop-filter: blur(8px) }", "surface", /^blur\(8px\)/],
    [".oui-card { background-image: linear-gradient(red, blue) !important }", "surface", /^a gradient$/],
    [".oui-card { box-shadow: 0 0 12px red !important }", "surface", /^a glow/],
  ] as const) {
    await page.goto("/settings", { waitUntil: "networkidle" });
    expect(await look(), "before the fault").toEqual([]);
    await page.addStyleTag({ content: css });
    // A weight that changes runs through its own transition first.
    await page.waitForTimeout(250);
    expect((await look()).filter((f) => f.rule === rule && detail.test(f.detail)), css).not.toEqual([]);
  }
  await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<svg width="9" height="9"><circle r="3"><animateMotion dur="1s" repeatCount="indefinite" path="M0,0 L9,9"/></circle></svg>'));
  expect((await look()).map((f) => f.detail)).toContain("<animateMotion>");
  // Where a low window hides the icons of the bottom bar, the active entry keeps a container.
  await page.setViewportSize({ width: 400, height: 420 });
  await page.goto("/settings", { waitUntil: "networkidle" });
  expect(await look()).toEqual([]);
  await page.addStyleTag({ content: "nav [aria-current] { background: none !important }" });
  expect((await look()).map((f) => f.detail)).toContain("the active entry has no container");
  await context.close();
});

test("a motion that is interrupted ends where the last change points, at once", async ({ page }) => {
  await page.goto("/login", { waitUntil: "networkidle" });
  const button = page.locator("main .oui-button").first();
  const at = async (ms: number, ...states: string[]) => {
    await button.evaluate((el, all) => all.reduce((before, value) => before.then(() => { el.style.opacity = value; return new Promise((next) => setTimeout(next, 40)); }), Promise.resolve() as Promise<unknown>), states);
    await page.waitForTimeout(ms);
    return button.evaluate((el) => getComputedStyle(el).opacity);
  };
  // Four changes, 40 ms apart: queued, they would need 600 ms. The last one is there after its own 150 ms.
  expect(await at(170, "0.2", "0.9", "0.1", "0.5")).toBe("0.5");
  // The planted fault: a motion that takes as long as all four together.
  await page.addStyleTag({ content: ".oui-button { transition-duration: 600ms !important }" });
  expect(await at(170, "0.2", "0.9", "0.1", "0.7")).not.toBe("0.7");
});

test("each kind of control shows its focus and its press, and each fault is noticed", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "the rehearsed pages are checked on a phone, in both looks");
  test.setTimeout(120_000);
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
  const page = await context.newPage();
  const kinds = new Set<string>();
  for (const path of PAGES) {
    await page.goto(path, { waitUntil: "networkidle" });
    expect(await checkControls(page, kinds), path).toEqual([]);
  }
  expect([...kinds]).toEqual(expect.arrayContaining(["a navigation selected", "a navigation", "button oui-button-text", "input password"]));
  for (const [css, fault] of [
    [":focus-visible { outline: none !important }", /the focus ring has 0\.00 : 1/],
    ["nav a:focus-visible { outline-width: 8px !important }", /the focus ring is cut off by the window$/],
    [":focus-visible { outline-color: rgb(230 243 238) !important }", /the focus ring has 1\.\d\d : 1/],
    ["a:active { background: none !important; color: inherit !important } a { color: inherit !important }", /^a navigation.*: a press changes nothing$/],
    [".oui-button:active { color: rgb(216 236 227) !important }", /pressed, its text has 1\.\d\d : 1/],
    [".oui-button:active { padding: 2rem !important }", /at rest, .* pressed$/],
  ] as const) {
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.addStyleTag({ content: css });
    expect((await checkControls(page)).filter((f) => fault.test(f)), css).not.toEqual([]);
  }
  await context.close();
});

test("whoever types keeps the field, the text, the marked letters and the order, and each fault is noticed (L-13)", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "the run sets its own windows");
  test.setTimeout(180_000);
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
  const page = await context.newPage();
  let fields = 0;
  for (const path of ["/setup", "/settings"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    for (let i = 0; i < (await page.locator(TEXT_FIELDS).count()); i++, fields++) expect(await keepsTyping(page, page.locator(TEXT_FIELDS).nth(i)), `${path} field ${i + 1}`).toEqual([]);
  }
  expect(fields).toBeGreaterThan(1);

  const field = () => page.locator(TEXT_FIELDS).last();
  const planted: [RegExp, () => void][] = [
    [/the field lost the focus/, () => addEventListener("resize", () => { const el = document.activeElement as HTMLInputElement; if (el.matches("input, textarea")) el.replaceWith(el.cloneNode()); })],
    [/something typed or chosen changed/, () => addEventListener("resize", () => { (document.activeElement as HTMLInputElement).value = "Rud"; })],
    [/the marked letters changed/, () => addEventListener("resize", () => { const el = document.activeElement as HTMLInputElement; if (el.matches("input, textarea")) el.setSelectionRange(9, 9); })],
    [/the order of the controls changed/, () => addEventListener("resize", () => { const all = document.querySelectorAll("main button"); if (innerWidth > 1000) all[0].before(all[all.length - 1]); })],
    [/something typed or chosen changed/, () => matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { (document.activeElement as HTMLInputElement).value = ""; })],
    // Without the component that follows the field.
    [/the field is off the screen or behind a bar/, () => { Element.prototype.scrollIntoView = () => {}; }],
  ];
  for (const [fault, plant] of planted) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/setup", { waitUntil: "networkidle" });
    expect((await keepsTyping(page, field(), plant)).filter((f) => fault.test(f)), String(fault)).not.toEqual([]);
  }

  // A field that the person has scrolled away from stays away.
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto("/setup", { waitUntil: "networkidle" });
  await field().focus();
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(100);
  await page.evaluate(() => { document.documentElement.style.fontSize = "150%"; });
  await page.waitForTimeout(350);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await context.close();
});

/** The least distance between two words of the bottom bar that stand beside each other. */
const MIN_WORD_GAP = 6;
const barWordGaps = (page: Page): Promise<string[]> =>
  page.evaluate((min) => {
    const words = [...document.querySelectorAll("nav:last-of-type a > span[data-room]")].map((word) => {
      const range = document.createRange();
      range.selectNodeContents(word);
      return { text: word.textContent, box: range.getBoundingClientRect() };
    });
    if (words.length < 5) return ["the bottom bar has no words"];
    return words.slice(1).flatMap((word, i) => {
      const gap = word.box.left - words[i].box.right;
      return Math.abs(word.box.top - words[i].box.top) < 3 && gap < min ? [`"${words[i].text}" and "${word.text}" are ${gap.toFixed(1)} px apart`] : [];
    });
  }, MIN_WORD_GAP);

test("the words of the bottom bar stand apart on every phone, and a missing gap is noticed (audit N38)", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "the runs set their own window sizes");
  test.setTimeout(120_000);
  const found: string[] = [];
  for (const locale of ["de-DE", "en-US"]) {
    for (const wide of [false, true]) {
      for (const percent of [100, 130, 200]) {
        const context = await browser.newContext({ baseURL, locale, viewport: { width: 320, height: 844 } });
        expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
        await context.addInitScript(setText, { percent, wide });
        const page = await context.newPage();
        await page.goto("/dashboard", { waitUntil: "networkidle" });
        for (const width of [320, 360, 384, 412]) {
          await page.setViewportSize({ width, height: 844 });
          found.push(...(await barWordGaps(page)).map((f) => `${locale} ${width}@${percent}${wide ? " wide" : ""}: ${f}`));
        }
        if (locale === "en-US" && !wide && percent === 100) {
          await page.setViewportSize({ width: 320, height: 844 });
          await page.addStyleTag({ content: "nav { justify-content: center !important; column-gap: 0 !important } nav a { flex: none !important; min-width: 0 !important; padding-inline: 0 !important } nav a > span:first-child { width: 20px !important }" });
          expect(await barWordGaps(page), "the planted fault").not.toEqual([]);
        }
        await context.close();
      }
    }
  }
  expect(found).toEqual([]);
});

/** The phone's header: the name, the mode and "Log out" on one line. */
const headerRows = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const middles = [...document.querySelectorAll("header a, header .oui-pill, header button")].map((e) => e.getBoundingClientRect()).map((r) => (r.top + r.bottom) / 2);
    if (middles.length !== 3) return [`${middles.length} of 3 parts in the header`];
    return Math.max(...middles) - Math.min(...middles) > 12 ? [`the header has a second row and is ${Math.round(document.querySelector("header")!.getBoundingClientRect().height)} px high`] : [];
  });

test("the header is one row from 360 px in English and from 375 px in German, and a gap that is too wide is noticed (audit N42)", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "the runs set their own window sizes");
  for (const [locale, widths] of [["en-US", [412, 375, 360]], ["de-DE", [412, 375]]] as const) {
    const context = await browser.newContext({ baseURL, locale, viewport: { width: 412, height: 844 } });
    expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
    const page = await context.newPage();
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      expect(await headerRows(page), `${locale} ${width} px`).toEqual([]);
    }
    await page.addStyleTag({ content: "header { column-gap: 16px !important }" });
    expect(await headerRows(page), `${locale}: the planted fault`).not.toEqual([]);
    await context.close();
  }
});

test("number fields have digits of one width, and Advanced says whether it is open (audit N37)", async ({ page }) => {
  expect((await page.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
  await page.goto("/settings", { waitUntil: "networkidle" });
  const advanced = page.getByRole("button", { name: settings.en.advanced });
  await expect(advanced).toHaveAttribute("aria-expanded", "false");
  await advanced.click();
  await expect(advanced).toHaveAttribute("aria-expanded", "true");
  const fields = page.locator("input[type=number]");
  expect(await fields.count()).toBeGreaterThan(3);
  // Measured in the font and with the settings of each field: "1111" is as wide as "0000".
  const widths = await fields.evaluateAll((inputs) =>
    inputs.map((input) => {
      const style = getComputedStyle(input);
      const probe = document.createElement("span");
      Object.assign(probe.style, { position: "absolute", whiteSpace: "pre", font: style.font, fontVariantNumeric: style.fontVariantNumeric });
      document.body.append(probe);
      const [ones, zeros] = ["1111", "0000"].map((text) => ((probe.textContent = text), probe.getBoundingClientRect().width));
      probe.style.fontVariantNumeric = "normal";
      probe.textContent = "1111";
      const plain = probe.getBoundingClientRect().width;
      probe.remove();
      return { id: input.id, even: ones > 0 && Math.abs(ones - zeros) < 0.1, control: Math.abs(plain - zeros) > 1 };
    }),
  );
  expect(widths).toEqual(widths.map(({ id }) => ({ id, even: true, control: true })));
  await advanced.click();
  await expect(advanced).toHaveAttribute("aria-expanded", "false");
});
