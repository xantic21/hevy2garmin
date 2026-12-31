import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => ({ push: () => {}, refresh: () => {} }) }));

import { common } from "@/lib/i18n/common";
import { LABEL_ROOM, NavBar } from "./nav-bar";

/**
 * History: on a 320 px phone the bottom bar held seven destinations plus Log out, eight
 * items of at least 44 px: 360 px in a 320 px bar, so Log out was clipped off
 * the right edge (measured with Playwright, December 2026). Log out now sits in
 * a slim mobile top bar and the bottom bar carries destinations only.
 */
const render = (authEnabled: boolean, strictMode = true) => renderToStaticMarkup(<NavBar authEnabled={authEnabled} strictMode={strictMode} />);
const navs = (html: string) => [...html.matchAll(/<nav\b[^>]*>[\s\S]*?<\/nav>/g)].map((m) => m[0]);
const mobileHeader = (html: string) => /<header class="tall-md:hidden[^"]*">[\s\S]*?<\/header>/.exec(html)?.[0] ?? "";

describe("NavBar on a phone", () => {
  it("keeps the bottom bar to five destinations with an icon each, and no Log out in it", () => {
    for (const auth of [true, false]) {
      const bottom = navs(render(auth)).find((n) => n.includes("tall-md:hidden"))!;
      expect(bottom.match(/<a\b/g)).toHaveLength(5);
      expect(bottom.match(/<svg aria-hidden="true"/g)).toHaveLength(5);
      expect(bottom).not.toContain("<button");
      expect(bottom).not.toContain("Log out");
      for (const moved of ["/mappings", "/setup"]) expect(bottom).not.toContain(`href="${moved}"`);
    }
  });

  it("fits the bottom bar into 320 px and wraps instead of cutting larger labels", () => {
    const bottom = navs(render(true)).find((n) => n.includes("tall-md:hidden"))!;
    expect(bottom.match(/min-h-12 min-w-12/g)).toHaveLength(5); // 5 x 48 px = 240 px
    expect(bottom).toContain("flex-wrap");
    expect(bottom).not.toMatch(/text-\[\d+px\]/);
  });

  it("puts Log out in the mobile top bar when sign-in is on, and nowhere when it is off", () => {
    const header = mobileHeader(render(true));
    expect(header).toMatch(/<button type="button" class="oui-button oui-button-text"><span[^>]*>Log out<\/span><\/button>/);
    expect(render(false)).not.toContain("Log out");
    expect(mobileHeader(render(false))).toContain("hevy2garmin");
  });

  it("shows the strict mode in the mobile top bar, named in full for screen readers", () => {
    expect(mobileHeader(render(true))).toMatch(/<span data-room="" aria-hidden="true"[^>]*>Strict<\/span><span class="sr-only">Strict in-place<\/span>/);
    expect(mobileHeader(render(true, false))).not.toContain("Strict");
  });

  it("keeps Log out in the desktop bar", () => {
    const desktop = navs(render(true)).find((n) => n.includes("hidden tall-md:flex"))!;
    expect(desktop).toContain("Log out");
  });

  // Measured in Inter and in both fonts that stand in for it, whichever is widest, in em, at 500 (the name
  // and "Log out" at 600). A label with less room makes a bar wrap in another place when the font arrives (audit N44).
  const NEEDS: Record<string, number> = {
    hevy2garmin: 6.054, // set tight: 6.329 less 11 × 0.025
    Dashboard: 5.216, "Übersicht": 4.661,
    Workouts: 4.559, Training: 3.852,
    Routines: 4.192, Routinen: 4.252,
    Mappings: 4.73, Zuordnungen: 6.417,
    History: 3.463, Verlauf: 3.398,
    Settings: 3.974, Optionen: 4.39, Mehr: 2.471,
    Setup: 2.814, Einrichtung: 5.433,
    Strict: 2.588, Strikt: 2.577,
    "Strict in-place": 6.753, "Strikter Modus": 7.064,
    "Log out": 3.71, Abmelden: 4.944,
  };
  it("the room of a label is what it needs, and hardly more", () => {
    expect(Object.keys(LABEL_ROOM).sort()).toEqual(Object.keys(NEEDS).sort());
    for (const [text, em] of Object.entries(NEEDS)) {
      expect(LABEL_ROOM[text], text).toBeGreaterThanOrEqual(em);
      expect(LABEL_ROOM[text], text).toBeLessThan(em + 0.1);
    }
  });

  it("gives every label of the bars its room, in both languages", () => {
    const html = render(true);
    expect([...html.matchAll(/data-room=""/g)]).toHaveLength(7 + 5 + 2 + 2 + 2); // links, app name, mode, Log out
    expect(html).not.toContain("min-width:undefined");
    for (const t of [common.en, common.de])
      for (const text of [t.dashboard, t.workouts, t.routines, t.mappings, t.history, t.settings, t.settingsPhone, t.setup, t.logOut, t.strictPill, t.strictShort])
        expect(LABEL_ROOM[text], text).toBeGreaterThan(2);
  });
});
