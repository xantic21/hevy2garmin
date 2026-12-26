import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The portfolio's text probe is copied unchanged; a new edition brings a new hash here. */
describe("scripts/ui-text/text-probe.js", () => {
  it("is the pinned central file, byte for byte", () => {
    const bytes = readFileSync(new URL("../scripts/ui-text/text-probe.js", import.meta.url));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("5d7713144dd48393a255f3f249c3ce406fc37470a313a547a087726172faa3f0");
  });
});
