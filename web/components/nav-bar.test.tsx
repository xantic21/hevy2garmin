import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => ({ push: () => {}, refresh: () => {} }) }));

import { NavBar } from "./nav-bar";

/**
 * On a 320 px phone the bottom bar held seven destinations plus Log out, eight
 * items of at least 44 px: 360 px in a 320 px bar, so Log out was clipped off
 * the right edge (measured with Playwright, December 2026). Log out now sits in
 * a slim mobile top bar and the bottom bar carries destinations only.
 */
const render = (authEnabled: boolean, strictMode = true) => renderToStaticMarkup(<NavBar authEnabled={authEnabled} strictMode={strictMode} />);
const navs = (html: string) => [...html.matchAll(/<nav\b[^>]*>[\s\S]*?<\/nav>/g)].map((m) => m[0]);
const mobileHeader = (html: string) => /<header class="md:hidden[^"]*">[\s\S]*?<\/header>/.exec(html)?.[0] ?? "";

describe("NavBar on a phone", () => {
  it("keeps the bottom bar to the seven destinations, with no Log out in it", () => {
    for (const auth of [true, false]) {
      const bottom = navs(render(auth)).find((n) => n.includes("md:hidden"))!;
      expect(bottom.match(/<a\b/g)).toHaveLength(7);
      expect(bottom).not.toContain("<button");
      expect(bottom).not.toContain("Log out");
    }
  });

  it("fits the bottom bar into 320 px: seven 44 px items and its side padding", () => {
    const bottom = navs(render(true)).find((n) => n.includes("md:hidden"))!;
    const items = bottom.match(/min-w-\[44px\]/g)?.length ?? 0;
    expect(items).toBe(7);
    const padding = bottom.includes(" px-0.5 ") ? 4 : bottom.includes(" px-1 ") ? 8 : Number.NaN;
    expect(items * 44 + padding).toBeLessThanOrEqual(320);
  });

  it("puts Log out in the mobile top bar when sign-in is on, and nowhere when it is off", () => {
    const header = mobileHeader(render(true));
    expect(header).toMatch(/<button type="button" class="min-h-\[44px\][^"]*">Log out<\/button>/);
    expect(render(false)).not.toContain("Log out");
    expect(mobileHeader(render(false))).toContain("hevy2garmin");
  });

  it("shows the strict mode in the mobile top bar, named in full for screen readers", () => {
    expect(mobileHeader(render(true))).toContain('Strict<span class="sr-only"> in-place</span>');
    expect(mobileHeader(render(true, false))).not.toContain("Strict");
  });

  it("keeps Log out in the desktop bar", () => {
    const desktop = navs(render(true)).find((n) => n.includes("hidden md:flex"))!;
    expect(desktop).toContain("Log out");
  });
});
