/** The colour mode: a stored choice is applied before the first paint, anything else follows the system. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseTheme, THEME_COLOR, themeScript } from "./theme";

afterEach(() => vi.unstubAllGlobals());

function run(stored: string | null) {
  const dataset: Record<string, string> = {};
  const meta = { content: "" };
  vi.stubGlobal("localStorage", { getItem: () => stored });
  vi.stubGlobal("document", { documentElement: { dataset }, querySelectorAll: () => [meta], addEventListener: () => {} });
  new Function(themeScript)();
  return { theme: dataset.theme, color: meta.content };
}

describe("themeScript", () => {
  it.each(["light", "dark"] as const)("applies a stored %s", (choice) => {
    expect(run(choice)).toEqual({ theme: choice, color: THEME_COLOR[choice] });
  });

  it.each([null, "auto", "sepia"])("leaves the system setting for %j", (stored) => {
    expect(run(stored)).toEqual({ theme: undefined, color: "" });
    expect(parseTheme(stored)).toBe("auto");
  });

  it("does nothing where storage is blocked", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); } });
    expect(() => new Function(themeScript)()).not.toThrow();
  });
});
