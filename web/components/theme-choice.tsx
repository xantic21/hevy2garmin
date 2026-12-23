"use client";

import { useSyncExternalStore } from "react";
import { applyTheme, parseTheme, THEME_KEY, type ThemeChoice } from "@/lib/theme";

const CHOICES: [ThemeChoice, string][] = [
  ["auto", "Automatic"],
  ["light", "Light"],
  ["dark", "Dark"],
];

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The mode in force: what the document carries (set before paint, or by a choice here). */
const current = (): ThemeChoice => parseTheme(document.documentElement.dataset.theme);

/** Appearance of this browser; stored here only, nothing is sent to the server. */
export function ThemeChoiceField() {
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
    <fieldset className="oui-card mb-8">
      <legend className="sr-only">Appearance</legend>
      <h2 className="t-title text-text" aria-hidden="true">Appearance</h2>
      <p className="mt-1 text-sm text-text-secondary">Automatic follows the setting of this device.</p>
      <div className="mt-2 flex flex-wrap gap-x-6">
        {CHOICES.map(([value, label]) => (
          <label key={value} className="flex gap-2 text-base text-text">
            <input type="radio" name="theme" value={value} checked={choice === value} onChange={() => choose(value)} className="accent-teal" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
