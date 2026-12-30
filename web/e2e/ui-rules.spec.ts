/**
 * Audit H-16 and H-07: faults the text matrix never saw. Each rule is run on the
 * real pages and, as its negative control, on a page with that fault planted.
 */
import { expect, test, type Page } from "@playwright/test";
import { dashboard } from "../lib/i18n/dashboard";
import { settings } from "../lib/i18n/settings";
import { setText } from "../scripts/ui-text/check.mjs";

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

test("the header is one row in English from 360 px, and a gap that is too wide is noticed (audit N42)", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "the runs set their own window sizes");
  const context = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 360, height: 844 } });
  expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
  const page = await context.newPage();
  await page.goto("/dashboard", { waitUntil: "networkidle" });
  for (const width of [360, 375, 412]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await headerRows(page), `${width} px`).toEqual([]);
  }
  await page.setViewportSize({ width: 360, height: 844 });
  await page.addStyleTag({ content: "header { column-gap: 8px !important }" });
  expect(await headerRows(page), "the planted fault").not.toEqual([]);
  await context.close();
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
