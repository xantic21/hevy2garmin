import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The portfolio's text probe is copied unchanged; a new edition brings a new hash here. */
describe("scripts/ui-text/text-probe.js", () => {
  it("is the pinned central file, byte for byte", () => {
    const bytes = readFileSync(new URL("../scripts/ui-text/text-probe.js", import.meta.url));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("eccc1afa7e37a078b9f1b14c53c133a9293879e8d2396c43d17bf95caaa09a7b");
  });
});
