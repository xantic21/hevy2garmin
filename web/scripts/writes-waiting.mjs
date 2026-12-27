import { holdRereads, open, signIn } from "./browser-target.mjs";
import { checkText, setText } from "./ui-text/check.mjs";

export async function writesWaiting(browser, base, password) {
  // Audit H-10: the German panel with a write waiting, which no rehearsed page shows. No word breaks.
  const context = await browser.newContext({ locale: "de-DE", viewport: { width: 360, height: 740 } });
  await context.addInitScript(setText, { percent: 100, wide: true });
  const page = await context.newPage();
  await page.route("**/api/strict/status", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.status.openJournal = [{ id: "999999", phase: "needs_review", step: "exercise_sets", activityId: 9100001, hevyId: "syn-legs", lastError: null }];
    await route.fulfill({ response, json: data });
  });
  await holdRereads(page);
  await open(page, base, "/login", { waitUntil: "networkidle" });
  await signIn(page, base, password);
  await open(page, base, "/dashboard", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Nachweis" }).first().click();
  await page.getByRole("button", { name: "Zurück zur Sicherung…" }).first().waitFor();
  const found = [];
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 740 });
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    await page.waitForTimeout(300);
    found.push(...(await checkText(page, 100)).found.map((f) => `${width}px: ${f.rule} "${f.text.slice(0, 40)}"`));
    await page.evaluate(() => (document.documentElement.style.fontSize = ""));
  }
  console.log(found.length ? `FAIL  writes waiting (German)  ${found.join("; ")}` : "PASS  writes waiting (German)");
  await context.close();
  return found.length;
}
