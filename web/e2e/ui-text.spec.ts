import { expect, test } from "@playwright/test";
import { DB_DOWN_PORT } from "../playwright.config";
import { baseMatrix, checkText, setText, STATE_RUNS } from "../scripts/ui-text/check.mjs";

/**
 * The text rules on the states the synthetic staging scan never shows: no
 * database (every page's empty state) and an unknown address. Same probe and
 * matrix as scripts/a11y-scan.mjs.
 */
test("empty states keep whole, growing text across the matrix", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "the matrix sets its own window sizes");
  test.setTimeout(600_000);
  const login = await browser.newContext({ baseURL });
  const signIn = await login.request.post("/api/login", { data: { password: "test-pw" } });
  expect(signIn.ok()).toBe(true);
  const session = await login.storageState();
  await login.close();

  const found: string[] = [];
  const reference: Record<string, unknown> = {};
  for (const run of baseMatrix) {
    const context = await browser.newContext({
      baseURL,
      storageState: session,
      viewport: { width: run.width, height: run.height },
      colorScheme: run.dark ? "dark" : "light",
    });
    await context.addInitScript(setText, { percent: run.text, wide: Boolean(run.wide) });
    const page = await context.newPage();
    for (const path of ["/dashboard", "/workouts", "/history", "/mappings", "/routines", "/settings", "/setup", "/no-such-page"]) {
      await page.goto(path, { waitUntil: "networkidle" });
      const key = `${run.width}x${run.height}${run.wide ? " wide" : ""}${run.dark ? " dark" : ""} ${path}`;
      const result = await checkText(page, run.text, reference[key]);
      if (run.text === 100) reference[key] = result.sizes;
      found.push(...result.found.map((f) => `${key}@${run.text} ${f.rule} "${f.text}" (${f.detail})`));
    }
    await context.close();
  }
  expect(found).toEqual([]);
});

/** A database that cannot be reached: the error every page shows then. */
test("database-down pages keep whole text", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "the runs set their own window sizes");
  test.setTimeout(600_000);
  const down = baseURL!.replace(/\d+$/, DB_DOWN_PORT);
  const found: string[] = [];
  for (const run of STATE_RUNS) {
    const context = await browser.newContext({
      baseURL: down,
      viewport: { width: run.width, height: run.height },
      colorScheme: run.dark ? "dark" : "light",
    });
    expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
    await context.addInitScript(setText, { percent: run.text, wide: Boolean(run.wide) });
    const page = await context.newPage();
    for (const path of ["/dashboard", "/workouts", "/history", "/mappings", "/routines", "/settings", "/setup"]) {
      // The bar lets go of the edge only once the page is running.
      await page.goto(path, { waitUntil: "networkidle" });
      const result = await checkText(page, 100);
      found.push(...result.found.map((f) => `${path} ${run.width}@${run.text}${run.wide ? " wide" : ""} ${f.rule} "${f.text}" (${f.detail})`));
    }
    await context.close();
  }
  expect(found).toEqual([]);
});

test("on a phone the search field ends where the cards end", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the run sets its own window size");
  await page.setViewportSize({ width: 384, height: 832 });
  expect((await page.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
  await page.goto("/mappings", { waitUntil: "networkidle" });
  const field = (await page.getByRole("searchbox").boundingBox())!;
  const card = (await page.locator("#mapping-form > div").boundingBox())!;
  expect(Math.round(field.x + field.width)).toBe(Math.round(card.x + card.width));
});

/**
 * A low window (a phone held sideways): the bar stands in the page instead of
 * holding the edge, and even there takes at most a third of the height.
 */
test("a low window keeps the navigation out of the way", async ({ browser, baseURL, playwright }, info) => {
  test.skip(info.project.name !== "desktop", "the runs set their own window sizes");
  test.setTimeout(120_000);
  const found: string[] = [];
  // Large text as a reader sets it: the browser's own size, which media queries follow.
  const large = await playwright.chromium.launch({
    ...info.project.use.launchOptions,
    args: [...(info.project.use.launchOptions?.args ?? []), "--blink-settings=defaultFontSize=32"],
  });
  for (const locale of ["de-DE", "en-US"]) {
    for (const [width, height] of [[568, 320], [640, 360], [768, 480], [768, 600], [839, 480], [840, 480], [915, 412], [1280, 580], [1280, 720]]) {
      for (const percent of [100, 200]) {
        // From tablet width on, the large run uses the real setting instead of the page's root size.
        const real = percent === 200 && width >= 768;
        const context = await (real ? large : browser).newContext({ baseURL, locale, viewport: { width, height } });
        expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
        // Once more with a wider font: other machines measure the same words wider (CI did).
        if (!real) await context.addInitScript(setText, { percent, wide: percent === 100 });
        const page = await context.newPage();
        await page.goto("/dashboard", { waitUntil: "networkidle" });
        const bars = await page.locator("nav").evaluateAll((navs) =>
          navs
            .map((nav) => ({ height: Math.round(nav.getBoundingClientRect().height), position: getComputedStyle(nav).position }))
            .filter((bar) => bar.height > 0),
        );
        const at = `${locale} ${width}x${height}@${percent}`;
        if (bars.length !== 1) found.push(`${at}: ${bars.length} bars`);
        const top = await page.locator("nav").first().isVisible();
        if (width >= 840 && height >= 480 && percent === 100 && !top) found.push(`${at}: no top bar`);
        for (const bar of bars) {
          const holds = bar.position === "fixed" || bar.position === "sticky";
          if (holds && height < 480) found.push(`${at}: the bar holds the edge`);
          if (bar.height > height / (holds ? 4 : 3)) found.push(`${at}: the bar is ${bar.height}px of ${height}`);
        }
        await context.close();
      }
    }
  }
  // Narrow and short at large text, as in a split screen: the bar stands in the page, at most a third.
  for (const locale of ["de-DE", "en-US"]) {
    for (const [width, height] of [[320, 480], [360, 480], [412, 480], [480, 480], [320, 737], [412, 737]]) {
      const context = await large.newContext({ baseURL, locale, viewport: { width, height } });
      expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
      const page = await context.newPage();
      await page.goto("/dashboard", { waitUntil: "networkidle" });
      const tall = await page.locator("nav").evaluateAll((navs) =>
        navs.map((nav) => Math.round(nav.getBoundingClientRect().height)).filter((h) => h > 0),
      );
      for (const h of tall) if (h > height / 3) found.push(`${locale} ${width}x${height}@200 real: the bar is ${h}px of ${height}`);
      await context.close();
    }
  }
  // Audit H-18: a wide font at real 200 % on an upright phone; the bar takes at most a quarter.
  for (const locale of ["de-DE", "en-US"]) {
    for (const [width, height] of [[360, 740], [600, 740]]) {
      const context = await large.newContext({ baseURL, locale, viewport: { width, height } });
      expect((await context.request.post("/api/login", { data: { password: "test-pw" } })).ok()).toBe(true);
      await context.addInitScript(setText, { percent: 100, wide: true });
      const page = await context.newPage();
      await page.goto("/dashboard", { waitUntil: "networkidle" });
      const tall = await page.locator("nav").evaluateAll((navs) =>
        navs.map((nav) => Math.round(nav.getBoundingClientRect().height)).filter((h) => h > 0),
      );
      for (const h of tall) if (h > height / 4) found.push(`${locale} ${width}x${height}@200 wide: the bar is ${h}px of ${height}`);
      await context.close();
    }
  }
  await large.close();
  expect(found).toEqual([]);
});
