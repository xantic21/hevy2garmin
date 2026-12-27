import { afterEach, describe, expect, it, vi } from "vitest";

const asked = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => (asked(), { get: () => ({ value: "de" }) }),
  headers: async () => (asked(), { get: () => "de-DE" }),
}));

import { requestLanguage, requestLanguageChoice } from "./server";

const demo = process.env.DEMO_MODE;
afterEach(() => {
  process.env.DEMO_MODE = demo;
  asked.mockClear();
});

describe("the language of a request", () => {
  it("follows the browser's choice off the demo", async () => {
    delete process.env.DEMO_MODE;
    expect(await requestLanguage()).toBe("de");
    expect(await requestLanguageChoice()).toBe("de");
  });

  // The demo's pages are one cached copy for every visitor: no preference may shape one.
  it("never reads the request for a cached demo page", async () => {
    process.env.DEMO_MODE = "true";
    expect(await requestLanguage()).toBe("en");
    expect(await requestLanguageChoice()).toBe("auto");
    expect(asked).not.toHaveBeenCalled();
  });
});
