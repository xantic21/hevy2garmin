import { describe, expect, it } from "vitest";
import { safeNext, SAFE_NEXT_DEFAULT } from "./safe-next";

describe("safeNext", () => {
  it.each(["/dashboard", "/settings", "/workouts?page=2", "/history#top", "/a/b%2Fc"])("keeps the same-site path %s", (p) => {
    expect(safeNext(p)).toBe(p);
  });

  it.each([
    null,
    undefined,
    "",
    "dashboard",
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "/\\/evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "\\\\evil.example",
    "/\\\\evil.example",
  ])("refuses %j", (p) => {
    expect(safeNext(p as string | null | undefined)).toBe(SAFE_NEXT_DEFAULT);
  });

  it("refuses every value a browser would resolve to another origin", () => {
    // What a browser does with the value after the login: resolve it against the site.
    for (const p of ["/\\evil.example", "/\t/evil.example", "/\\/x", "/\r\n/evil.example"]) {
      expect(new URL(p, "https://site.example").origin).not.toBe("https://site.example");
      expect(safeNext(p)).toBe(SAFE_NEXT_DEFAULT);
    }
  });
});
