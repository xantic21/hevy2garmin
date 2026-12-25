import { afterEach, describe, expect, it, vi } from "vitest";
import { register } from "../instrumentation";

describe("register()", () => {
  const original = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = original;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  // The edge runtime returns right after the block, so nothing else of the start-up runs here.
  it("installs the Worker block at start while direct sign-in is on", async () => {
    vi.stubEnv("H2G_DIRECT_GARMIN_LOGIN", "true");
    vi.stubEnv("NEXT_RUNTIME", "edge");
    vi.spyOn(console, "log").mockImplementation(() => {});
    await register();
    await expect(fetch("https://anything.example.workers.dev/")).rejects.toThrow(/H2G_DIRECT_GARMIN_LOGIN blocks/);
  });
});
