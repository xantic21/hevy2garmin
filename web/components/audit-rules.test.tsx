/** Audit H-08, H-22, H-23, H-28, H-29: rules that hold for every page. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => ({ push: () => {}, refresh: () => {} }) }));

import { BatchSync } from "./batch-sync";
import { CandidateRow } from "./candidates-list";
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

  it("a row of the review list and the saved note of Settings do too", () => {
    const row = renderToStaticMarkup(<CandidateRow c={{ hevy_id: "syn-1", title: "Push", start_time: "2026-01-01T10:00:00Z" } as never} onSynced={() => {}} timeZone={null} />);
    expect(row).toContain('role="status"');
    const settings = renderToStaticMarkup(<SettingsForm {...({ strict: true, mergeActivityTypes: ["strength_training"], mergeWatchStrategy: "merge" } as unknown as Parameters<typeof SettingsForm>[0])} />);
    expect(settings).toContain('role="status"');
  });
});

it("a screen reader hears the mode's whole name, not its visible short form with a tail (H-22)", () => {
  const html = renderToStaticMarkup(<NavBar authEnabled strictMode />);
  const heard = html.replace(/<(span|div)\b[^>]*aria-hidden="true"[^>]*>[^<]*<\/\1>/g, "");
  expect(html).toMatch(/aria-hidden="true"[^>]*>Strict</);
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
  // The server's messages: matched in the engine's words, shown with the interface's one name.
  expect(source("../lib/i18n/server-messages.ts").match(/\bJournal\b/g)).toBeNull();
  const { serverMessage } = await import("../lib/i18n/server-messages");
  const raw = "journal 6 (uncertain) on activity 42 must be reconciled first";
  expect(serverMessage(raw, "en")).toBe("write 6 (uncertain) on activity 42 must be reconciled first");
  expect(serverMessage("2 journal entries are still open", "en")).toBe("2 writes are still open");
  expect(serverMessage(raw, "de")).toMatch(/^Schreibvorgang 6 /);
});

it("the login shows the product, the second list has its heading, and no heading twice (H-28)", () => {
  expect(source("../app/login/page.tsx")).toContain('withBasePath("/icons/pwa-192.png")');
  expect(source("../app/workouts/page.tsx")).toContain("{t.recordedWorkouts}</h2>");
  expect(source("sessions-card.tsx")).not.toContain("sessionsTitle");
});
