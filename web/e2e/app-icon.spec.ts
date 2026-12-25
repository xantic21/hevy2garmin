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
