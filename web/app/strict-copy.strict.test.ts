/**
 * In a strict deployment no sentence may promise something this mode does not
 * do, and the two places that state automatic sync must agree with what the
 * server observes: off, switched on but still locked, on, or unreadable.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

const h = vi.hoisted(() => ({ language: "en" as "en" | "de", status: null as null | Record<string, unknown> }));
vi.mock("@/lib/db", () => ({ getDb: () => () => Promise.resolve([]) }));
vi.mock("@/lib/strict-sync", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/strict-sync")>()),
  strictStatus: async () => {
    if (!h.status) throw new Error("synthetic: the status cannot be read");
    return h.status;
  },
}));
vi.mock("@/lib/i18n/server", () => ({ requestLanguage: async () => h.language, requestLanguageChoice: async () => h.language }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, replace: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

import DashboardPage from "./dashboard/page";
import RoutinesPage from "./routines/page";
import SettingsPage from "./settings/page";
import SetupPage from "./setup/page";
import WorkoutsPage from "./workouts/page";
import { LanguageProvider } from "@/components/language-provider";

const status = (over: Record<string, unknown>) => ({
  automaticEnabled: false,
  firstSyncVerified: true,
  syncStartDate: "2026-12-01",
  envStop: false,
  writeBlock: { blocked: false, reason: null },
  schema: { ready: true, missing: [] },
  firewall: { installed: true, blocked: 0, recent: [] },
  control: { frozen: false, reason: null, updatedAt: null },
  openJournal: [],
  bindings: {},
  reviewBindings: [],
  recentMerges: [],
  ...over,
});

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("H2G_PASSWORD", "synthetic-setup-password");
  vi.stubEnv("DEMO_MODE", "");
  vi.stubEnv("DATABASE_URL", "postgres://synthetic@localhost/none");
});
afterEach(() => vi.unstubAllEnvs());

/** The page's visible text, without the client-side strict panel's own wording of the state. */
const text = async (page: () => React.ReactNode | Promise<React.ReactNode>) =>
  renderToStaticMarkup(createElement(LanguageProvider as React.FC<React.PropsWithChildren<{ language: "en" | "de" }>>, { language: h.language }, await page()))
    .replace(/<wbr\/?>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .replace(/_ /g, "_");

const STATES = [
  ["off", status({}), { en: "Off. Scheduled and webhook runs stay locked", de: "Aus. Geplante" }],
  ["on but locked", status({ automaticEnabled: true, firstSyncVerified: false }), { en: "Enabled by the owner, still locked", de: "Vom Eigentümer aktiviert, noch gesperrt" }],
  ["on", status({ automaticEnabled: true }), { en: "Enabled by the owner: scheduled and webhook runs", de: "Vom Eigentümer aktiviert:" }],
  ["unreadable", null, { en: "could not be read", de: "konnte gerade nicht gelesen werden" }],
] as const;

describe.each(["en", "de"] as const)("strict mode copy, %s", (language) => {
  beforeEach(() => {
    h.language = language;
  });

  it.each(STATES)("dashboard and settings state automatic sync alike: %s", async (_name, observed, sentence) => {
    h.status = observed;
    for (const page of [DashboardPage, SettingsPage]) {
      const shown = await text(() => page());
      expect(shown).toContain(sentence[language]);
      for (const [, , other] of STATES) if (other[language] !== sentence[language]) expect(shown).not.toContain(other[language]);
    }
    expect(await text(() => SettingsPage())).toContain("H2G_STRICT_AUTOMATIC");
  });

  it("routines: the intro does not say they are synced", async () => {
    const shown = await text(() => RoutinesPage());
    expect(shown).toContain(language === "en" ? "Your Hevy routines, to look at." : "Deine Hevy-Routinen zum Ansehen.");
    expect(shown).not.toContain(language === "en" ? "Hevy routines synced to Garmin as planned workouts." : "die als geplante Workouts mit Garmin synchronisiert werden");
  });

  it("dashboard and workouts promise neither a flow nor actions this mode refuses", async () => {
    h.status = status({});
    expect(await text(() => DashboardPage())).not.toContain(language === "en" ? "workouts flowing into Garmin" : "auf dem Weg zu Garmin");
    const workouts = await text(() => WorkoutsPage());
    expect(workouts).not.toContain(language === "en" ? "Mark as synced" : "Als synchronisiert markieren");
  });

  it("neither time zone text says the zone goes to Garmin or Strava", async () => {
    h.status = status({});
    const want = language === "en" ? "In strict mode it is not sent to Garmin." : "Im strikten Modus wird sie nicht an Garmin gesendet.";
    for (const page of [SettingsPage, SetupPage]) {
      const shown = await text(() => page());
      expect(shown).toContain(want);
      expect(shown).not.toContain("Strava");
    }
  });

  it("settings say which options this mode does not use", async () => {
    h.status = status({});
    const shown = await text(() => SettingsPage());
    const want =
      language === "en"
        ? ["Not used in strict mode: the watch activity keeps its own heart rate.", "calories and heart rate are your watch's own"]
        : ["Im strikten Modus ohne Wirkung: Die Uhr-Aktivität behält ihre eigene Herzfrequenz.", "Kalorien und Herzfrequenz stammen von deiner Uhr"];
    for (const s of want) expect(shown).toContain(s);
    expect(shown).not.toContain(language === "en" ? "Pull heart-rate from a matched Garmin activity" : "Übernimmt die Herzfrequenz");
  });
});
