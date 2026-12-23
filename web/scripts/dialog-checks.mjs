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

  await open(page, base, "/dashboard", { waitUntil: "networkidle" });
  const original = page.getByRole("button", { name: "Restore original…" }).first();
  if (!(await original.count())) {
    const backup = page.getByRole("button", { name: "Restore backup…" }).first();
    expect((await backup.count()) > 0, "restore: no button to test with");
    if (broken.length) return broken;
    await backup.click();
  }
  await leaves(original, "restore");
  const before = sent.length;
  await original.click();
  await dialog.getByLabel("Confirmation").fill("RESTORE wrong");
  await dialog.getByRole("button", { name: "Restore" }).click();
  await page.getByText("Nothing was sent: the confirmation text did not match.").waitFor();
  expect(sent.length === before, "restore: a wrong phrase sent a request");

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
