/** Audit H-08, H-22, H-23, H-29: rules that hold for every page. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => ({ push: () => {}, refresh: () => {} }) }));

import { BatchSync } from "./batch-sync";
import { CandidatesList } from "./candidates-list";
import { NavBar } from "./nav-bar";
import { SettingsForm } from "./settings-form";
import { SyncPanel } from "./sync-panel";

const source = (name: string) => readFileSync(join(__dirname, name), "utf8");

describe("results are announced (H-08)", () => {
  // The live region is on the page before the result: one added together with its text is not read.
  it("sync and batch sync carry their live region from the start", () => {
    for (const html of [renderToStaticMarkup(<SyncPanel ready strict />), renderToStaticMarkup(<BatchSync ready strict />)]) {
      expect(html).toContain('role="status"');
    }
  });

  it("the review list and the saved note of Settings do too", () => {
    for (const file of ["candidates-list.tsx", "settings-form.tsx"]) expect(source(file), file).toContain('role="status"');
    expect(CandidatesList).toBeTypeOf("function");
    expect(SettingsForm).toBeTypeOf("function");
  });
});

it("a screen reader hears the mode's whole name, not its visible short form with a tail (H-22)", () => {
  const html = renderToStaticMarkup(<NavBar authEnabled strictMode />);
  const heard = html.replace(/<(span|div)\b[^>]*aria-hidden="true"[^>]*>[^<]*<\/\1>/g, "");
  expect(html).toContain('aria-hidden="true">Strict<');
  expect(heard).toContain("Strict in-place");
  expect(heard).not.toMatch(/Strict<\/span><span class="sr-only">/);
});

it("a dialog opens at its title (H-23)", () => {
  const dialog = source("use-dialog.tsx");
  expect(dialog.indexOf("dialog.scrollTop = 0")).toBeGreaterThan(dialog.indexOf("showModal()"));
});

it("one name for one thing and no internal words in the interface (H-29)", async () => {
  const dir = join(__dirname, "..", "lib", "i18n");
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.includes("test") && !["index.ts", "server.ts", "server-messages.ts", "schedule.ts"].includes(f));
  const texts: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === "string") texts.push(value);
    // A sentence with a gap is read as written.
    else if (typeof value === "function") texts.push(String(value));
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  };
  for (const file of files) collect(await import(`../lib/i18n/${file.replace(/\.ts$/, "")}.ts`));
  expect(texts.length).toBeGreaterThan(200);
  // "Sync all" stays as the button of the upstream mode, which strict mode never shows.
  const banned = /\b(Auto-sync|Ledger|Journal|Deployment|Server-Deployments|Flag)\b|Workouts synchronisieren ab/i;
  expect(texts.filter((t) => banned.test(t))).toEqual([]);
});
