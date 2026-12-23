/**
 * The product's own dialog, in a real browser against synthetic staging: Escape,
 * Cancel and a wrong phrase send nothing, the focus returns to the button that
 * asked, and deleting a mapping happens only after the confirmation. Returns the
 * broken expectations.
 */
import { open } from "./browser-target.mjs";

export async function checkDialogs(page, base) {
  const broken = [];
  const expect = (ok, what) => ok || broken.push(what);
  const sent = [];
  page.on("request", (r) => r.method() === "POST" && /\/api\/(strict|mapping)/.test(r.url()) && sent.push(new URL(r.url()).pathname));
  const dialog = page.locator("dialog[open]");
  const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");

  /** Opens with `opener`, leaves by Escape, then by Cancel. */
  async function leaves(opener, label) {
    for (const way of ["Escape", "Cancel"]) {
      const before = sent.length;
      await opener.click();
      await dialog.waitFor();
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
    data.status.openJournal = [{ id: "999999", phase: "needs_review", step: "exercise_sets", activityId: 9100001, hevyId: "syn-legs", lastError: null }];
    await route.fulfill({ response, json: data });
  });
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
    const choice = page.getByRole("group", { name: /^Restore journal/ });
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
    if (!(await opener.count())) return;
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
    expect(box && box.y >= 0 && box.y + box.height <= page.viewportSize().height, `restore: the message is off the screen after the ${attempt} wrong phrase`);
    expect(sent.length === before, "restore: a wrong phrase sent a request");
  }

  await open(page, base, "/mappings", { waitUntil: "networkidle" });
  const name = "Dialog check (synthetic)";
  await page.getByLabel("Hevy exercise name (exact)").fill(name);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const remove = page.getByRole("button", { name: "Delete", exact: true }).first();
  await remove.waitFor();
  await leaves(remove, "delete mapping");
  const count = sent.length;
  await remove.click();
  await dialog.getByRole("button", { name: "Delete mapping" }).click();
  await remove.waitFor({ state: "detached" });
  expect(sent.length === count + 1, "delete mapping: confirming did not send exactly one request");
  return broken;
}
