"use client";

import { useEffect, useState, type RefObject } from "react";

/** Share of the screen a bar may hold on to; a taller one scrolls with the page. */
export const BAR_SHARE = 0.2;
/** A window lower than this (a phone held sideways) keeps no bar on its edge. */
export const LOW_WINDOW = 480;

/**
 * Whether the bar is small enough to stay on screen (large text makes it wrap).
 * With `space`, that CSS variable holds the room the page leaves under it.
 */
export function useFitsAsBar(ref: RefObject<HTMLElement | null>, pathname: string, space?: string): boolean {
  const [fits, setFits] = useState(true);
  useEffect(() => {
    const bar = ref.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      // Audit H-18: judged in its full layout; a bar that does not fit takes the compact one.
      bar.removeAttribute("data-compact");
      const height = bar.getBoundingClientRect().height;
      // The layout viewport: it stays put when a phone hides its address bar.
      const view = document.documentElement.clientHeight;
      const next = window.innerHeight >= LOW_WINDOW && height <= view * BAR_SHARE;
      setFits(next);
      if (height && !next) bar.setAttribute("data-compact", "");
      // Height 0: the bar belongs to the other breakpoint.
      if (space && height) document.documentElement.style.setProperty(space, next ? `${height + 16}px` : "0px");
    };
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [ref, pathname, space]);
  return fits;
}
