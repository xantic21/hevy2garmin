/**
 * Renders the four home screen icons from the scaled source (icon-source.mjs).
 * The two tab icons keep the master's size. Run from web/: node scripts/render-icons.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { HOME_SCREEN_ICONS, scaledIcon } from "./icon-source.mjs";

const master = readFileSync(new URL("../../docs/brand/icon.svg", import.meta.url), "utf8");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage();
for (const [file, size, fullBleed] of HOME_SCREEN_ICONS) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${scaledIcon(master, fullBleed)}`,
  );
  writeFileSync(new URL(`../public/icons/${file}`, import.meta.url), await page.screenshot({ omitBackground: true }));
}
await browser.close();
