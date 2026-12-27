/** Audit H-21: the basic response headers, on every path. */
import { describe, expect, it } from "vitest";
import config from "./next.config";

describe("next.config response headers", () => {
  it("sends nosniff, no referrer to others and no foreign frame, without naming the framework", async () => {
    const rules = await config.headers!();
    const all = rules.find((r) => r.source === "/:path*")!.headers;
    expect(Object.fromEntries(all.map((h) => [h.key, h.value]))).toEqual({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy": "frame-ancestors 'self'",
    });
    expect(config.poweredByHeader).toBe(false);
  });
});
