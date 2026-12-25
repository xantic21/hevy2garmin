import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const publicDir = new URL("../public/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.webmanifest", publicDir), "utf8")) as {
  start_url: string;
  scope: string;
  icons: { src: string; sizes: string; type: string; purpose: string }[];
};

describe("web app icon distribution", () => {
  it.each(["/", "/tools/hevy2garmin/"])("resolves the manifest entirely within %s", (prefix) => {
    const base = new URL(prefix, "https://example.test");
    const manifestUrl = new URL("manifest.webmanifest", base);
    expect(new URL(manifest.start_url, manifestUrl).href).toBe(base.href);
    expect(new URL(manifest.scope, manifestUrl).href).toBe(base.href);
    for (const icon of manifest.icons) {
      expect(new URL(icon.src, manifestUrl).href).toBe(new URL(icon.src, base).href);
      expect(new URL(icon.src, manifestUrl).href.startsWith(base.href + "icons/")).toBe(true);
    }
  });

  it("shows the central brand mark unchanged, with only the motif scaled about the centre", () => {
    const master = readFileSync(new URL("../../docs/brand/icon.svg", import.meta.url), "utf8");
    const shipped = readFileSync(new URL("icons/favicon.svg", publicDir), "utf8");
    const group = shipped.match(/<g transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)">/);
    expect(group).not.toBeNull();
    const [open, x, y, scale] = group!;
    expect(Number(scale)).toBe(0.76);
    expect([Number(x), Number(y)]).toEqual([12.96, 12.96]);
    // Without the group the file is the master, byte for byte: same tile, paths and colours.
    expect(shipped.replace(open, "").replace("</g></svg>", "</svg>")).toBe(master);
  });

  it("contains real PNGs with the declared icon dimensions", () => {
    const expected = [
      ...manifest.icons.map((icon) => [icon.src, Number(icon.sizes.split("x")[0])] as const),
      ["icons/favicon-32.png", 32] as const,
      ["icons/apple-touch-icon-180.png", 180] as const,
    ];
    for (const [path, size] of expected) {
      const png = readFileSync(new URL(path, publicDir));
      expect(png.subarray(0, 8).toString("hex"), path).toBe("89504e470d0a1a0a");
      expect(png.subarray(12, 16).toString("ascii"), path).toBe("IHDR");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], path).toEqual([size, size]);
    }
  });
});
