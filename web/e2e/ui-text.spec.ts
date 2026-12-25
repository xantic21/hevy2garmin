import { expect, test } from "@playwright/test";
import { checkText, matrix } from "../scripts/ui-text/check.mjs";

/**
 * The text rules on the states the synthetic staging scan never shows: no
 * database (every page's empty state) and an unknown address. Same probe and
 * matrix as scripts/a11y-scan.mjs.
 */
test("empty states keep whole, growing text across the matrix", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "the matrix sets its own window sizes");
  test.setTimeout(240_000);
  const login = await browser.newContext({ baseURL });
  const signIn = await login.request.post("/api/login", { data: { password: "test-pw" } });
  expect(signIn.ok()).toBe(true);
  const session = await login.storageState();
  await login.close();

  const found: string[] = [];
  const reference: Record<string, unknown> = {};
  for (const run of matrix) {
    const context = await browser.newContext({
      baseURL,
      storageState: session,
      viewport: { width: run.width, height: run.height },
      colorScheme: run.dark ? "dark" : "light",
    });
    await context.addInitScript(({ percent, wide }) => {
      document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.style.fontSize = `${percent}%`;
        if (!wide) return;
        const style = document.createElement("style");
        style.textContent = '* { font-family: "DejaVu Sans", Verdana, sans-serif !important }';
        document.head.append(style);
      });
    }, { percent: run.text, wide: Boolean(run.wide) });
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
