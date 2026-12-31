/** Audit N21: a stored calendar day reads like every other date on the page. */
import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const page = vi.hoisted(() => ({ language: "de" }));
vi.mock("@/lib/db", () => ({
  getDb: () => (strings: TemplateStringsArray) =>
    Promise.resolve(strings.join("?").includes("FROM app_cache") ? [{ key: "sync_window", value: { start_date: "2026-12-07" }, updated_at: null }] : []),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/i18n/server", async (original) => ({ ...(await original<object>()), requestLanguage: async () => page.language, requestLanguageChoice: async () => page.language }));

import SettingsPage from "./page";

it.each([["de", "07.12.2026"], ["en", "Dec\u00a07, 2026"]])("%s", async (language, shown) => {
  page.language = language;
  const html = renderToStaticMarkup(await SettingsPage());
  expect(html).toContain(shown);
  // The date field itself needs the ISO form; nothing on screen does.
  expect(html.replace(/<[^>]+>/g, "|")).not.toContain("2026-12-07");
});
