/**
 * The main pages rendered in German, as a fresh install with empty tables (the
 * form of pages-db-down.test.tsx: no demo data). German headings are there and
 * no English interface word is left, in the text or in a label.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/db", () => ({ getDb: () => () => Promise.resolve([]) }));
vi.mock("@/lib/i18n/server", () => ({ requestLanguage: async () => "de", requestLanguageChoice: async () => "de" }));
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
import HistoryPage from "./history/page";
import LoginPage from "./login/page";
import MappingsPage from "./mappings/page";
import RoutinesPage from "./routines/page";
import SettingsPage from "./settings/page";
import SetupPage from "./setup/page";
import WorkoutsPage from "./workouts/page";
import { LanguageProvider } from "@/components/language-provider";

/** English interface words that German never uses. "Workout", "Sync fork" and product names are German usage too. */
const ENGLISH =
  /(?<![\w-])(the|your|you|and|with|of|not|are|yet|Save|Cancel|Delete|Loading|Settings|History|Mappings|Dashboard|Routines|Preview|Search|Sign in|Connect your|Synced|Recent|Connected|Disconnected|Enabled|Disabled|Status unavailable|Remove)(?![\w-])/g;

/** What a person reads or hears: text and labels, without the user's and Hevy's own names. */
function words(html: string): string {
  const labels = [...html.matchAll(/(?:aria-label|title|placeholder|alt)="([^"]*)"/g)].map((m) => m[1]);
  const text = html
    .replace(/<(style|script)[\s\S]*?<\/\1>/g, " ")
    .replace(/<(\w+)[^>]*data-(?:user-title|outside-text)[^>]*>[^<]*<\/\1>/g, " ")
    .replace(/<option[^>]*>[^<]*<\/option>/g, " ")
    .replace(/<code[^>]*>[^<]*<\/code>/g, " ")
    .replace(/<[^>]+>/g, " ");
  // The menu path inside the Hevy app, which is in English there.
  return [text, ...labels].join(" | ").replace("Settings\u00a0→ API", " ");
}

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("H2G_PASSWORD", "synthetic-setup-password");
  vi.stubEnv("DEMO_MODE", "");
});
afterEach(() => vi.unstubAllEnvs());

const render = async (page: () => React.ReactNode | Promise<React.ReactNode>) => renderToStaticMarkup(<LanguageProvider language="de">{await page()}</LanguageProvider>);

describe.each([
  ["Dashboard", () => DashboardPage(), "Letzte Workouts"],
  ["Workouts", () => WorkoutsPage(), "Zu synchronisieren"],
  ["Routines", () => RoutinesPage(), "Synchronisierte Routinen"],
  ["History", () => HistoryPage(), "Synchronisierungsverlauf"],
  ["Mappings", () => MappingsPage(), "Zuordnungen"],
  ["Settings", () => SettingsPage(), "Einstellungen"],
  ["Setup", () => SetupPage(), "Einrichtung"],
  ["Login", () => <LoginPage />, "Anmelden"],
] as const)("%s in German", (_name, page, heading) => {
  it("has its German heading and no English interface words", async () => {
    const shown = words(await render(page));
    expect(shown).toContain(heading);
    expect([...shown.matchAll(ENGLISH)].map((m) => shown.slice(Math.max(0, m.index - 40), m.index + 40))).toEqual([]);
  });
});

it("negative control: an English word is found", () => {
  expect(words('<p>Save your settings</p><button aria-label="Cancel">x</button>').match(ENGLISH)).toEqual(["Save", "your", "Cancel"]);
});
