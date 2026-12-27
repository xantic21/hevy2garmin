"use client";

import { useSyncExternalStore } from "react";
import { ChoiceCard } from "@/components/choice-card";
import { useMessages } from "@/components/language-provider";
import { applyTheme, parseTheme, THEME_KEY, type ThemeChoice } from "@/lib/theme";

const CHOICES: ThemeChoice[] = ["auto", "light", "dark"];

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The mode in force: what the document carries (set before paint, or by a choice here). */
const current = (): ThemeChoice => parseTheme(document.documentElement.dataset.theme);

/** Appearance of this browser; stored here only, nothing is sent to the server. */
export function ThemeChoiceField() {
  const t = useMessages().appearance;
  const choice = useSyncExternalStore(subscribe, current, () => "auto" as const);

  function choose(next: ThemeChoice) {
    applyTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // storage blocked: the choice lasts until the next page load
    }
    listeners.forEach((l) => l());
  }

  return (
    <ChoiceCard
      name="theme"
      title={t.theme}
      hint={t.themeHint}
      choices={CHOICES.map((value) => [value, t[value]] as const)}
      value={choice}
      onChoose={(next) => choose(next as ThemeChoice)}
    />
  );
}
