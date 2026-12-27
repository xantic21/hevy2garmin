import { expect, test, type Page } from "@playwright/test";
import { checkText } from "../scripts/ui-text/check.mjs";

/**
 * The shared font on the running pages. That every text uses it is part of the text matrix
 * (ui-text.spec.ts); here is how it arrives, and that its absence is noticed.
 */
const FONT = "**/_next/static/media/*.woff2";
const PAGES = ["/login", "/dashboard", "/settings", "/no-such-page"];

test.beforeEach(async ({ page }) => {
  expect((await page.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
});

/**
 * Whether the heading is really drawn: its picture differs from the same place with the letters
 * transparent. Taken over the protocol, because Playwright's own screenshot waits for the fonts.
 */
async function headingDrawn(page: Page): Promise<boolean> {
  const heading = page.locator("h1").first();
  const box = (await heading.boundingBox())!;
  const session = await page.context().newCDPSession(page);
  const picture = async () => (await session.send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 1 } })).data;
  const drawn = await picture();
  await heading.evaluate((h) => (h.style.color = "transparent"));
  const empty = await picture();
  await heading.evaluate((h) => (h.style.color = ""));
  await session.detach();
  return drawn !== empty;
}

/** Where every text stands. */
const words = (page: Page) =>
  page.evaluate(() => {
    const out: { text: string; x: number; y: number }[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(n);
      const box = range.getBoundingClientRect();
      if (n.textContent!.trim() && box.height > 0) out.push({ text: n.textContent!.trim().slice(0, 40), x: box.x, y: box.y });
    }
    return out;
  });

test("the font is asked for once, early, from this server, and kept", async ({ page, baseURL }) => {
  for (const path of PAGES) {
    const fonts: string[] = [];
    const note = (r: { url(): string; resourceType(): string }) => r.resourceType() === "font" && fonts.push(r.url());
    page.on("request", note);
    const answer = page.waitForResponse(FONT);
    await page.goto(path, { waitUntil: "networkidle" });
    const response = await answer;
    page.off("request", note);
    expect(fonts, path).toEqual([response.url()]);
    expect(response.url().startsWith(`${baseURL}/`)).toBe(true);
    expect(response.headers()["cache-control"]).toContain("immutable");
    expect(await page.locator('link[rel="preload"][as="font"]').getAttribute("href")).toBe(new URL(response.url()).pathname);
  }
});

test("text stands before the font and does not move when it arrives", async ({ page }) => {
  for (const path of PAGES) {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(FONT, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(700);
    expect(await headingDrawn(page), `${path}: text before the font`).toBe(true);
    const before = await words(page);
    expect(before.length).toBeGreaterThan(0);
    await page.evaluate(() => {
      const w = window as unknown as { shift: number };
      w.shift = 0;
      new PerformanceObserver((list) => list.getEntries().forEach((e) => (w.shift += (e as unknown as { value: number }).value))).observe({ type: "layout-shift" });
    });
    release();
    await page.evaluate(() => document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))));
    await page.waitForTimeout(200);
    const after = await words(page);
    expect(after.map((w) => w.text), path).toEqual(before.map((w) => w.text));
    const moved = after.filter((w, i) => Math.abs(w.y - before[i].y) > 2).map((w) => w.text);
    expect(moved, `${path}: moved up or down`).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift), `${path}: layout shift`).toBeLessThan(0.01);
    await page.unroute(FONT);
  }
});

test("a missing font file is noticed, and the text stays readable", async ({ page }) => {
  await page.route(FONT, (route) => route.abort());
  await page.goto("/dashboard", { waitUntil: "networkidle" });
  const { found } = await checkText(page, 100, undefined);
  expect(found.map((f) => f.detail)).toEqual(["no font file named Inter is loaded"]);
  expect((await words(page)).length).toBeGreaterThan(0);
});
