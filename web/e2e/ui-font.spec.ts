import { expect, test } from "@playwright/test";
import { checkText, FONT_REQUEST, lateFont, setText } from "../scripts/ui-text/check.mjs";

/**
 * The shared font on the running pages. That every text uses it is part of the text matrix
 * (ui-text.spec.ts); here is how it arrives, and that its absence is noticed. The staging scan
 * measures the late font on the pages with data (scripts/a11y-scan.mjs).
 */
const PAGES = ["/login", "/dashboard", "/settings", "/setup", "/no-such-page"];

test.beforeEach(async ({ page }) => {
  expect((await page.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
});

test("the font is asked for once, early, from this server, and kept", async ({ page, baseURL }) => {
  for (const path of PAGES) {
    const fonts: string[] = [];
    const note = (r: { url(): string; resourceType(): string }) => r.resourceType() === "font" && fonts.push(r.url());
    page.on("request", note);
    const answer = page.waitForResponse(FONT_REQUEST);
    await page.goto(path, { waitUntil: "networkidle" });
    const response = await answer;
    page.off("request", note);
    expect(fonts, path).toEqual([response.url()]);
    expect(response.url().startsWith(`${baseURL}/`)).toBe(true);
    expect(response.headers()["cache-control"]).toContain("immutable");
    expect(await page.locator('link[rel="preload"][as="font"]').getAttribute("href")).toBe(new URL(response.url()).pathname);
  }
});

for (const percent of [100, 150, 200]) {
  test(`text is readable before a late font and does not jump when it arrives, at ${percent} %`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(setText, { percent, wide: false });
    for (const path of PAGES) expect(await lateFont(page, path), path).toEqual([]);
  });
}

test("a stand-in of another width, and one that hides the text, are noticed", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addInitScript(setText, { percent: 200, wide: false });
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = ':root { --xf-font: Inter, "DejaVu Sans Mono", monospace !important }';
      document.head.append(style);
    });
  });
  const wide = await lateFont(page, "/settings");
  expect(wide.filter((f) => /goes from|shifts by/.test(f)).length, wide.join("; ")).toBeGreaterThan(0);

  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "h1 { color: transparent !important }";
      document.head.append(style);
    });
  });
  expect(await lateFont(page, "/settings")).toContain("no text before the font");
});

test("a missing font file is noticed, and the text stays readable", async ({ page }) => {
  await page.route(FONT_REQUEST, (route) => route.abort());
  await page.goto("/dashboard", { waitUntil: "networkidle" });
  const { found } = await checkText(page, 100, undefined);
  expect(found.map((f) => f.detail)).toEqual(["no font file named Inter is loaded"]);
  await expect(page.locator("h1").first()).toBeVisible();
});
