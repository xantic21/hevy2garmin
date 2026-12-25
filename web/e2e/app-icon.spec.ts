import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { test, expect } from "@playwright/test";

test("the login page exposes only static same-origin installation assets; the launch still requires auth", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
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

test("the motif keeps the portfolio's optical size in every shipped PNG", async ({ page }) => {
  await page.goto("/login");
  for (const name of ["favicon-32", "apple-touch-icon-180", "pwa-192", "pwa-512", "maskable-512"]) {
    const box = await page.evaluate(async (src) => {
      const icon = new Image();
      icon.src = src;
      await icon.decode();
      const { naturalWidth: w, naturalHeight: h } = icon;
      const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
      const context = canvas.getContext("2d")!;
      context.drawImage(icon, 0, 0);
      const data = context.getImageData(0, 0, w, h).data;
      const tile = [0xe6, 0xf3, 0xee];
      let [left, top, right, bottom] = [w, h, 0, 0];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (data[i + 3] <= 128 || tile.reduce((sum, c, n) => sum + Math.abs(data[i + n] - c), 0) <= 24) continue;
          [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
        }
      }
      return { width: (right - left) / w, x: (left + right) / 2 / w, y: (top + bottom) / 2 / h };
    }, `/icons/${name}.png`);
    expect(box.width, name).toBeGreaterThan(0.44);
    expect(box.width, name).toBeLessThan(0.51);
    expect(Math.abs(box.x - 0.5), name).toBeLessThan(0.02);
    expect(Math.abs(box.y - 0.5), name).toBeLessThan(0.02);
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
