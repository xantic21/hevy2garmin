import { createServer, request as httpRequest } from "node:http";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { test, expect } from "@playwright/test";
import { HOME_SCREEN_ICONS, scaledIcon } from "../scripts/icon-source.mjs";

test("the login page exposes only static same-origin installation assets; the launch still requires auth", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("crossorigin", "use-credentials");
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute("href", "/icons/favicon.svg");
  await expect(page.locator('link[rel="icon"][sizes="32x32"]')).toHaveAttribute("href", "/icons/favicon-32.png");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/icons/apple-touch-icon-180.png");

  const manifestResponse = await page.request.get("/manifest.webmanifest", { maxRedirects: 0 });
  expect(manifestResponse.status()).toBe(200);
  expect(manifestResponse.headers()["content-type"]).toMatch(/application\/(manifest\+json|json)\b/);
  const manifest = await manifestResponse.json();
  expect(manifest).toMatchObject({
    name: "hevy2garmin",
    short_name: "hevy2garmin",
    start_url: "./",
    scope: "./",
    display: "standalone",
    prefer_related_applications: false,
    icons: [
      { src: "icons/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "icons/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  });
  const expected = [
    ["/icons/favicon-32.png", 32],
    ["/icons/apple-touch-icon-180.png", 180],
    ["/icons/pwa-192.png", 192],
    ["/icons/pwa-512.png", 512],
    ["/icons/maskable-512.png", 512],
  ] as const;
  const svg = await page.request.get("/icons/favicon.svg", { maxRedirects: 0 });
  expect(svg.status()).toBe(200);
  expect(svg.headers()["content-type"]).toContain("image/svg+xml");
  for (const [path, size] of expected) {
    const response = await page.request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"], path).toContain("image/png");
    const dimensions = await page.evaluate(async (src) => {
      const icon = new Image();
      icon.src = src;
      await icon.decode();
      return [icon.naturalWidth, icon.naturalHeight];
    }, path);
    expect(dimensions, path).toEqual([size, size]);
  }

  // The installation start page is not an alternate way around session auth.
  const launch = new URL(manifest.start_url, manifestResponse.url());
  await page.goto(launch.href);
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  expect((await page.request.get("/api/settings", { maxRedirects: 0 })).status()).toBe(401);
  expect(await page.evaluate(async () =>
    "serviceWorker" in navigator ? (await navigator.serviceWorker.getRegistrations()).length : 0
  )).toBe(0);
});

test("the home screen icons come from the scaled source and keep the motif's size", async ({ page }) => {
  const master = readFileSync("../docs/brand/icon.svg", "utf8");
  await page.goto("/login");
  for (const [file, size, fullBleed] of HOME_SCREEN_ICONS) {
    const result = await page.evaluate(
      async ({ src, svg, size }) => {
        const pixels = async (url: string) => {
          const image = new Image();
          image.src = url;
          await image.decode();
          const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0, size, size);
          return context.getImageData(0, 0, size, size).data;
        };
        const shipped = await pixels(src);
        const source = await pixels("data:image/svg+xml," + encodeURIComponent(svg));
        const tile = [0xe6, 0xf3, 0xee];
        let [left, top, right, bottom, reach, differing] = [size, size, 0, 0, 0, 0];
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const i = (y * size + x) * 4;
            if ([0, 1, 2, 3].some((n) => Math.abs(shipped[i + n] - source[i + n]) > 48)) differing++;
            if (shipped[i + 3] <= 128 || tile.reduce((sum, c, n) => sum + Math.abs(shipped[i + n] - c), 0) <= 24) continue;
            [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
            reach = Math.max(reach, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / size);
          }
        }
        return {
          width: (right - left) / size,
          height: (bottom - top) / size,
          x: (left + right) / 2 / size,
          y: (top + bottom) / 2 / size,
          reach,
          differing: differing / (size * size),
        };
      },
      { src: `/icons/${file}`, svg: scaledIcon(master, fullBleed).replace("<svg ", `<svg width="${size}" height="${size}" `), size },
    );
    // 108-unit grid: box about 51 x 39, centre 53.1 / 54.8, farthest point 0.275 of the width.
    expect(result.width, file).toBeCloseTo(0.475, 1.5);
    expect(result.height, file).toBeCloseTo(0.362, 1.5);
    expect(result.x, file).toBeCloseTo(53.1 / 108, 2);
    expect(result.y, file).toBeCloseTo(54.8 / 108, 2);
    expect(result.reach, file).toBeGreaterThan(0.26);
    expect(result.reach, file).toBeLessThan(0.29);
    expect(result.differing, file).toBeLessThan(0.005);
  }
});

test("the manifest still loads with a cookie sign-in in front of the whole site", async ({ page, baseURL }) => {
  const upstream = new URL(baseURL!);
  const manifestCookies: string[] = [];
  const gate = createServer((incoming, outgoing) => {
    const cookie = incoming.headers.cookie ?? "";
    if (incoming.url === "/manifest.webmanifest") manifestCookies.push(cookie);
    if (!cookie.includes("gate=open")) {
      outgoing.writeHead(302, { location: "http://sign-in.invalid/" }).end();
      return;
    }
    const forward = httpRequest(
      { host: upstream.hostname, port: upstream.port, path: incoming.url, method: incoming.method, headers: incoming.headers },
      (answer) => {
        outgoing.writeHead(answer.statusCode!, answer.headers);
        answer.pipe(outgoing);
      },
    );
    incoming.pipe(forward);
  });
  await new Promise<void>((resolve) => gate.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${(gate.address() as AddressInfo).port}`;
    await page.context().addCookies([{ name: "gate", value: "open", url: origin }]);
    await page.goto(`${origin}/login`);
    const devtools = await page.context().newCDPSession(page);
    const manifest = await devtools.send("Page.getAppManifest");
    expect(manifest.data ?? "").toContain('"short_name": "hevy2garmin"');
    expect(manifestCookies.at(-1)).toContain("gate=open");
  } finally {
    gate.closeAllConnections();
    gate.close();
  }
});
