/** Display language only; do not use in sync, mapping or API contracts. */
export type Language = "en" | "de";
export type LanguageChoice = "auto" | Language;
export const LANGUAGE_COOKIE = "h2g-language";
export const DEFAULT_LANGUAGE: Language = "en";
export const DISPLAY_LOCALE: Record<Language, "en-US" | "de-DE"> = { en: "en-US", de: "de-DE" };

export function parseLanguageChoice(value: unknown): LanguageChoice {
  return value === "de" || value === "en" ? value : "auto";
}
function supported(tag: string): Language | null {
  const match = /^(en|de)(?:-[a-z0-9]{1,8})*$/i.exec(tag.trim());
  return match ? match[1].toLowerCase() as Language : null;
}
export function languageFromPreferences(preferences: readonly string[]): Language {
  for (const tag of preferences) {
    const language = supported(tag);
    if (language) return language;
  }
  return DEFAULT_LANGUAGE;
}
/** Honour Accept-Language priorities; reject malformed quality values and q=0. */
export function languageFromHeader(header: string | null | undefined): Language {
  const candidates = (header ?? "").split(",").flatMap((entry, order) => {
    const [tag, ...params] = entry.trim().split(";");
    const language = supported(tag);
    if (!language) return [];
    let quality = 1;
    if (params.length) {
      const match = params.length === 1 && /^\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/i.exec(params[0]);
      if (!match) return [];
      quality = Number(match[1]);
    }
    return quality > 0 ? [{ language, quality, order }] : [];
  });
  candidates.sort((a, b) => b.quality - a.quality || a.order - b.order);
  return candidates[0]?.language ?? DEFAULT_LANGUAGE;
}
export function resolveLanguage(choice: unknown, acceptLanguage: string | null | undefined): Language {
  const selected = parseLanguageChoice(choice);
  return selected === "auto" ? languageFromHeader(acceptLanguage) : selected;
}
/** For display, not IDs, API payloads, form parsing or calculations. */
export function formatDisplayNumber(value: number, language: Language, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(DISPLAY_LOCALE[language], options).format(value);
}
