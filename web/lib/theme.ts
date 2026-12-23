/** The colour mode choice: "auto" follows the system, the other two override it. */
export type ThemeChoice = "auto" | "light" | "dark";

export const THEME_KEY = "h2g-theme";
/** Browser chrome colour per mode: the canvas of xantform.css. */
export const THEME_COLOR = { light: "#f3f6f5", dark: "#141b1b" } as const;

export function parseTheme(value: unknown): ThemeChoice {
  return value === "light" || value === "dark" ? value : "auto";
}

/** Set the mode on the document: CSS reads data-theme, the browser chrome the meta tags. */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === "auto") delete root.dataset.theme;
  else root.dataset.theme = choice;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const system = meta.media.includes("dark") ? "dark" : "light";
    meta.content = THEME_COLOR[choice === "auto" ? system : choice];
  }
}

/** A page change renders the theme-color tags anew: a forced mode is written again. */
export function keepThemeColor(): () => void {
  if (typeof MutationObserver === "undefined") return () => {};
  const apply = () => {
    const choice = parseTheme(document.documentElement.dataset.theme);
    if (choice === "auto") return;
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      if (meta.content !== THEME_COLOR[choice]) meta.content = THEME_COLOR[choice];
    }
  };
  const observer = new MutationObserver(apply);
  observer.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ["content"] });
  apply();
  return () => observer.disconnect();
}

/** Runs before the first paint, so a stored choice never flashes the other mode. */
export const themeScript = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t;var c=${JSON.stringify(THEME_COLOR)}[t];var m=function(){document.querySelectorAll('meta[name="theme-color"]').forEach(function(e){e.content=c})};m();document.addEventListener("DOMContentLoaded",m)}}catch(e){}`;
