/**
 * The address of the shared font, for the page's own early request. The bundler gives this file and
 * the url() in styles/fonts/inter.css the same address, base path and content hash included.
 */
export const FONT_URL = new URL("../styles/fonts/Inter.woff2", import.meta.url).href;
