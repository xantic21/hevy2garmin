/**
 * The scaled source of the home screen icons: the path data of the brand master
 * docs/brand/icon.svg, only the motif wrapped in one group. 0.775 gives the motif
 * the reach of the other portfolio icons; the shift of -0.9 / +0.8 units moves
 * half of the arrow's surplus weight back to the centre.
 */
export const MOTIF_TRANSFORM = "translate(53.1 54.8) scale(0.775) translate(-54 -54)";

/** File name, size in px and whether the background is opaque to the edges. */
/** @type {[string, number, boolean][]} */
export const HOME_SCREEN_ICONS = [
  ["apple-touch-icon-180.png", 180, true],
  ["maskable-512.png", 512, true],
  ["pwa-192.png", 192, false],
  ["pwa-512.png", 512, false],
];

/** @param {string} master @param {boolean} fullBleed */
export function scaledIcon(master, fullBleed) {
  const parts = master.match(/^(<svg [^>]*>)(<path [^>]*\/>)([\s\S]*)<\/svg>\n?$/);
  if (!parts) throw new Error("unexpected shape of the brand master");
  const [, open, tile, motif] = parts;
  const colour = /fill="(#[0-9A-Fa-f]{6})"/.exec(tile)?.[1];
  const background = fullBleed ? `<rect width="108" height="108" fill="${colour}"/>` : tile;
  return `${open}${background}<g transform="${MOTIF_TRANSFORM}">${motif}</g></svg>\n`;
}
