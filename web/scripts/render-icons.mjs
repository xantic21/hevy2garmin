/**
 * Renders the four home screen icons from the scaled source (icon-source.mjs) and the
 * 32 px tab icon from the unscaled master. favicon.svg is an exact copy of the master.
 * Run from web/: node scripts/render-icons.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { HOME_SCREEN_ICONS, scaledIcon } from "./icon-source.mjs";

const master = readFileSync(new URL("../../docs/brand/icon.svg", import.meta.url), "utf8");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage();
/** @type {[string, number, string][]} */
const icons = [
  ...HOME_SCREEN_ICONS.map(([file, size, fullBleed]) => [file, size, scaledIcon(master, fullBleed)]),
  ["favicon-32.png", 32, master],
];
for (const [file, size, svg] of icons) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  writeFileSync(new URL(`../public/icons/${file}`, import.meta.url), await page.screenshot({ omitBackground: true }));
}
await browser.close();
