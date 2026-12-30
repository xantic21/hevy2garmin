"use client";

import { useEffect } from "react";

/** The field that has the focus. */
const active = (): HTMLElement | null => {
  const el = document.activeElement;
  return el instanceof HTMLElement && el.matches("input, select, textarea") ? el : null;
};

/** Whether it stands clear of the edges and of the bars, whose height is the page's scroll padding. */
function clear(el: HTMLElement): boolean {
  const box = el.getBoundingClientRect();
  const page = getComputedStyle(document.documentElement);
  return box.top >= (parseFloat(page.scrollPaddingTop) || 0) && box.bottom <= window.innerHeight - (parseFloat(page.scrollPaddingBottom) || 0);
}

/**
 * Edition 1.4 of the design rules, L-13: whoever types keeps their place. When the window turns or the
 * text grows, the lines above the field take more room and push it off the screen; the browser leaves it
 * there. The page then follows, at once and by no more than needed. A field that the person had scrolled
 * away from stays away.
 */
export function KeepFieldInView() {
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    let shown: HTMLElement | null = active();
    const measure = () => `${window.innerWidth} ${window.innerHeight} ${document.body.offsetWidth} ${document.body.offsetHeight}`;
    let layout = measure();
    const focused = () => {
      shown = active();
    };
    const follow = () => {
      layout = measure();
      const el = active();
      if (el && el === shown && !clear(el)) el.scrollIntoView({ block: "nearest" });
    };
    const scrolled = () => {
      // A new layout scrolls the page as well, before the observer below hears of it. That is no person.
      if (measure() !== layout) return follow();
      const el = active();
      const box = el?.getBoundingClientRect();
      shown = box && box.bottom > 0 && box.top < window.innerHeight ? el : null;
    };
    const observer = new ResizeObserver(follow);
    observer.observe(document.body);
    window.addEventListener("resize", follow);
    document.addEventListener("focusin", focused);
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", follow);
      document.removeEventListener("focusin", focused);
      window.removeEventListener("scroll", scrolled);
    };
  }, []);
  return null;
}
