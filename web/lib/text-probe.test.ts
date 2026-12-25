import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The portfolio's text probe is copied unchanged; a new edition brings a new hash here. */
describe("scripts/ui-text/text-probe.js", () => {
  it("is the pinned central file, byte for byte", () => {
    const bytes = readFileSync(new URL("../scripts/ui-text/text-probe.js", import.meta.url));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("1442b7886cd9ccd00625cd5ee45947816641adc54071e46a5a9ecb394ad9de1a");
  });
});
