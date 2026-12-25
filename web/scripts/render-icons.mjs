/**
 * Renders the web app's icon set from the unchanged brand master docs/brand/icon.svg.
 * Only the motif is scaled (about the canvas centre); tile, canvas and colours stay.
 * Run from web/: node scripts/render-icons.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const MOTIF_SCALE = 0.76;
const offset = +(54 * (1 - MOTIF_SCALE)).toFixed(2);

const publicDir = new URL("../public/icons/", import.meta.url);
const master = readFileSync(new URL("../../docs/brand/icon.svg", import.meta.url), "utf8");
const parts = master.match(/^(<svg [^>]*>)(<path [^>]*\/>)([\s\S]*)<\/svg>\n?$/);
if (!parts) throw new Error("unexpected shape of the brand master");
const [, open, tile, motif] = parts;
const group = `<g transform="translate(${offset} ${offset}) scale(${MOTIF_SCALE})">${motif}</g>`;
const tileColour = tile.match(/fill="(#[0-9A-Fa-f]{6})"/)[1];

const rounded = `${open}${tile}${group}</svg>\n`;
const fullBleed = `${open}<rect width="108" height="108" fill="${tileColour}"/>${group}</svg>\n`;
writeFileSync(new URL("favicon.svg", publicDir), rounded);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage();
for (const [file, size, svg] of [
  ["favicon-32.png", 32, rounded],
  ["pwa-192.png", 192, rounded],
  ["pwa-512.png", 512, rounded],
  ["apple-touch-icon-180.png", 180, fullBleed],
  ["maskable-512.png", 512, fullBleed],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  writeFileSync(new URL(file, publicDir), await page.screenshot({ omitBackground: true }));
}
await browser.close();
