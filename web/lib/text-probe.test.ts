import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The portfolio's text probe is copied unchanged; a new edition brings a new hash here. */
describe("scripts/ui-text/text-probe.js", () => {
  it("is the pinned central file, byte for byte", () => {
    const bytes = readFileSync(new URL("../scripts/ui-text/text-probe.js", import.meta.url));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("154c0e205efc830f1c49204aa59f67d678d238e4f5a1c309ebc042e8561a9287");
  });
});
