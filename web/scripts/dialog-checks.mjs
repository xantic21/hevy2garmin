/**
 * The product's own dialog, in a real browser against synthetic staging: Escape,
 * Cancel and a wrong phrase send nothing, the focus returns to the button that
 * asked, and deleting a mapping happens only after the confirmation. Returns the
 * broken expectations.
 */
import { holdRereads, open } from "./browser-target.mjs";

export async function checkDialogs(page, base, inDialog) {
  const broken = [];
  const expect = (ok, what) => ok || broken.push(what);
  const sent = [];
  page.on("request", (r) => r.method() === "POST" && /\/api\/(strict|mapping)/.test(r.url()) && sent.push(new URL(r.url()).pathname));
  const dialog = page.locator("dialog[open]");
  const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");

  /** Opens with `opener`, leaves by Escape, then by Cancel. */
  async function leaves(opener, label) {
    // Audit H-23: opened at twice the text size on a phone, the title is in view.
    const size = page.viewportSize();
    await page.setViewportSize({ width: 384, height: 640 });
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    await opener.click();
    await dialog.waitFor();
    const title = await dialog.locator("h2").boundingBox();
    expect(title && title.y >= 0 && title.y + title.height <= 640, `${label}: the dialog opened with its title out of view`);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await page.evaluate(() => (document.documentElement.style.fontSize = ""));
    await page.setViewportSize(size);
    for (const way of ["Escape", "Cancel"]) {
      const before = sent.length;
      await opener.click();
      await dialog.waitFor();
      if (way === "Escape" && inDialog) broken.push(...(await inDialog(label)));
      if (way === "Escape") await page.keyboard.press("Escape");
      else await dialog.getByRole("button", { name: "Cancel" }).click();
      await dialog.waitFor({ state: "detached" });
      expect(sent.length === before, `${label}: ${way} sent a request`);
      expect((await focused()) === (await opener.textContent())?.trim(), `${label}: focus did not return after ${way}`);
    }
  }

  // The rehearsal leaves no write in review: the status read is given one, and
  // downloading one evidence file (read-only) makes the panel read it.
  await page.route("**/api/strict/status", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.status.credentials = { configured: true, currentKid: "k1", rows: 1, encryptedCurrent: 0, encryptedPrevious: 0, plaintext: 1, unreadable: [] };
    data.status.openJournal = [{ id: "999999", phase: "needs_review", step: "exercise_sets", activityId: 9100001, hevyId: "syn-legs", lastError: null }];
    await route.fulfill({ response, json: data });
  });
  await holdRereads(page);
  await open(page, base, "/dashboard", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Evidence" }).first().click();
  await page.getByText("Writes waiting for verification").waitFor();
  // Both ways to a restore: the choice behind "Restore backup…" (a write in
  // review) and the direct button (a recent merge).
  const backup = page.getByRole("button", { name: "Restore backup…" }).first();
  const original = page.getByRole("button", { name: "Restore original…" });
  expect((await backup.count()) > 0, "restore: no write in review to test with");
  if (await backup.count()) {
    await backup.click();
    const choice = page.getByRole("group", { name: /^Restore write/ });
    await leaves(choice.getByRole("button", { name: "Restore original…" }), "restore from a write in review");
    await choice.getByRole("button", { name: "Cancel" }).click();
    expect((await focused()) === "Restore backup…", "restore choice: focus did not return after Cancel");
  }
  expect((await original.count()) > 0, "restore: no recent merge to test with");
  if (!(await original.count())) return broken;
  await leaves(original.last(), "restore");

  /** A dialog with a field: left without a request, also on a wrong entry. */
  async function guarded(name, confirmLabel, label) {
    const opener = page.getByRole("button", { name }).first();
    // A button that is gone is a finding, not a skipped check.
    if (!(await opener.count())) return expect(false, `${label}: no button to test`);
    await leaves(opener, label);
    const sentBefore = sent.length;
    await opener.click();
    await dialog.getByRole("textbox").fill(label === "mark reviewed" ? "" : "wrong");
    await dialog.getByRole("button", { name: confirmLabel }).click();
    await dialog.waitFor({ state: "detached" });
    await page.waitForTimeout(300);
    expect(sent.length === sentBefore, `${label}: a wrong entry sent a request`);
  }
  await guarded("Mark reviewed…", "Mark reviewed", "mark reviewed");
  await guarded("Lift stop…", "Lift the stop", "lift");
  await guarded("Encrypt stored credentials…", "Encrypt", "encrypt");

  // The same wrong phrase twice: each time the message must be on the screen. On a
  // small phone and from the topmost entry, so that button and message are far apart.
  await page.setViewportSize({ width: 360, height: 640 });
  const message = page.getByText("Nothing was sent: the confirmation text did not match.");
  for (const attempt of ["first", "second"]) {
    const before = sent.length;
    await original.first().click();
    await dialog.getByLabel("Confirmation").fill("RESTORE wrong");
    await dialog.getByRole("button", { name: "Restore" }).click();
    await message.waitFor();
    await page.waitForTimeout(300);
    const box = await message.boundingBox();
    // The phone bar covers the bottom of the screen: the message must end above it.
    const below = await page.evaluate(() => Math.min(innerHeight, ...[...document.querySelectorAll("nav")].filter((n) => getComputedStyle(n).position === "fixed" && n.getBoundingClientRect().top > innerHeight / 2).map((n) => n.getBoundingClientRect().top)));
    expect(box && box.y >= 0 && box.y + box.height <= below, `restore: the message is off the screen or behind the bar after the ${attempt} wrong phrase`);
    expect(sent.length === before, "restore: a wrong phrase sent a request");
  }

  await open(page, base, "/mappings", { waitUntil: "networkidle" });
  // As long as the longest built-in names, with a bracketed long word and a spaced hyphen; marked synthetic.
  const name = "Back Extension (Weighted Hyperextension) - Behind the Back (synthetic)";
  await page.getByLabel("Hevy exercise name (exact)").fill(name);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const remove = page.getByRole("button", { name: "Delete", exact: true }).first();
  await remove.waitFor();
  await leaves(remove, "delete mapping");
  // The same name in the form that overrides it.
  // Not open(): its check compares the path only, without a query. A missing page shows as a missing text below.
  await page.goto(`${base}/mappings?edit=${encodeURIComponent(name)}`, { waitUntil: "networkidle" });
  await page.getByText("Overriding").waitFor();
  if (inDialog) broken.push(...(await inDialog("mapping override")));
  const count = sent.length;
  await remove.click();
  await dialog.getByRole("button", { name: "Delete mapping" }).click();
  await remove.waitFor({ state: "detached" });
  expect(sent.length === count + 1, "delete mapping: confirming did not send exactly one request");

  // The strict panel with a key that cannot be opened and a finished audit.
  await page.unroute("**/api/strict/status");
  await page.route("**/api/strict/status", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.status.credentials = { configured: true, currentKid: "k1", rows: 1, encryptedCurrent: 0, encryptedPrevious: 0, plaintext: 0, unreadable: ["hevy"] };
    await route.fulfill({ response, json: data });
  });
  await page.route("**/api/strict/duplicate-audit**", (route) =>
    route.fulfill({ json: { ok: true, report: { window: { start: "2026-01-01", end: "2026-03-31" }, deleted: 0, reportSha256: "0123456789ab".repeat(5), truncatedDays: ["2026-02-01"], cleanupCandidates: [],
      findings: [{ severity: "duplicate", kind: "two_activities_one_workout", evidence: "Activities 9100001 and 9100002 both start at 2026-02-01T10:00:00.000Z.", recommendation: "Compare both activities in Garmin Connect." }] } } }),
  );
  await open(page, base, "/dashboard", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Audit duplicates (read-only)" }).click();
  await page.getByText("The report ID starts with").waitFor();
  if (inDialog) broken.push(...(await inDialog("strict panel with audit and unreadable key")));
  await page.unroute("**/api/strict/status");
  await page.unroute("**/api/strict/duplicate-audit**");

  // Scrolled to the end, the last text of a long page stays above the phone bar:
  // measured on the screen, so that a lost padding shows.
  await open(page, base, "/dashboard", { waitUntil: "networkidle" });
  const end = await page.evaluate(() => {
    const bar = [...document.querySelectorAll("nav")].find((n) => getComputedStyle(n).position === "fixed" && n.getBoundingClientRect().top > innerHeight / 2);
    const main = document.querySelector("main");
    if (!bar || !main) return null;
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
    const range = document.createRange();
    const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    let text = 0;
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      if (!node.textContent.trim() || !node.parentElement.checkVisibility({ visibilityProperty: true })) continue;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1) text = Math.max(text, r.bottom);
    }
    return { text: Math.round(text), bar: Math.round(bar.getBoundingClientRect().top), scrolls: scrollY > 0 };
  });
  expect(end?.scrolls && end.text > 0 && end.text <= end.bar, `bar: the end of the page is covered or was not measured (${JSON.stringify(end)})`);

  // A forced mode also colours the browser's own bar, on the next page too.
  const colors = () => page.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content).join(","));
  await open(page, base, "/settings", { waitUntil: "networkidle" });
  await page.getByText("Dark", { exact: true }).click();
  expect((await colors()).split(",").every((c) => c === "#141b1b"), `theme-color: not dark after choosing dark (${await colors()})`);
  await page.locator('nav a[href$="/dashboard"]:visible').first().click();
  await page.waitForURL(/dashboard/);
  await page.waitForTimeout(500);
  expect((await colors()).split(",").every((c) => c === "#141b1b"), `theme-color: forced mode lost on the next page (${await colors()})`);
  await open(page, base, "/settings", { waitUntil: "networkidle" });
  await page.getByRole("group", { name: "Appearance" }).getByText("System", { exact: true }).click();

  // The two-step batch sync stays within a narrow screen at large text.
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, base, "/dashboard", { waitUntil: "networkidle" });
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  const syncAll = page.getByRole("button", { name: "Start batch sync", exact: true });
  if (await syncAll.isEnabled().catch(() => false)) {
    await syncAll.click();
    const confirm = page.getByRole("button", { name: "Confirm batch sync" });
    await confirm.waitFor();
    const box = await confirm.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 320, "batch sync: the confirmation is wider than the screen");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
  } else {
    // Audit H-25: held back (here by the missing automatic release) means visibly so, with its reason on screen.
    const reason = await page.getByText("Not possible now:").first().boundingBox().catch(() => null);
    expect((await syncAll.count()) === 1 && reason && reason.x >= 0 && reason.x + reason.width <= 320, "batch sync: held back without a reason on screen");
  }
  return broken;
}
