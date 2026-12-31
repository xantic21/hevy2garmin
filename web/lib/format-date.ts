/**
 * The one date formatter of the dashboard.
 *
 * Pages used to call `toLocaleString(undefined, …)` without a timezone, so the
 * server (UTC on Vercel) and the browser (the user's own zone and locale) wrote
 * the same instant differently: wrong times on the server-rendered pages, and a
 * hydration mismatch where a client component re-rendered them. Every date now
 * goes through here, with a selected locale and an explicit zone: the timezone
 * saved in the user's profile, or UTC (labelled as such) when none is saved.
 * The server and the browser therefore produce the same text for the same
 * instant. Server pages read the zone with `loadUserTimeZone` and pass it to
 * their client components as a prop.
 *
 * The clock is 24-hour on purpose: the AM/PM marker is spaced differently by
 * different ICU versions (a narrow no-break space in newer ones), which is
 * enough to make a server and a browser disagree again.
 */
import { normaliseTimeZone } from "./timezone";
import { DEFAULT_LANGUAGE, DISPLAY_LOCALE, type Language } from "./language";

/** English compatibility default; callers pass the same chosen language on server and browser. */
export const DATE_LOCALE = "en-US";
/** The zone used when the profile has no valid timezone. */
export const FALLBACK_TIME_ZONE = "UTC";

export type DateStyle = "dateTime" | "dateTimeYear" | "date";

const STYLES: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  /** "Oct 7, 10:56": lists of recent activity. */
  dateTime: { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  /** "Oct 7, 2026, 10:56": history and settings tables. */
  dateTimeYear: { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  /** "Oct 7, 2026": a day, no time. */
  date: { year: "numeric", month: "short", day: "numeric" },
};

/** The zone dates are shown in: the saved one in its canonical spelling, or UTC. */
export function displayTimeZone(saved: string | null | undefined): string {
  return (typeof saved === "string" && normaliseTimeZone(saved)) || FALLBACK_TIME_ZONE;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * `value` in the user's zone, or `empty` when there is no valid date. A time
 * shown in the UTC fallback says "UTC", so it is never mistaken for local time.
 */
export function formatDate(
  value: string | Date | null | undefined,
  timeZone: string | null | undefined,
  style: DateStyle = "dateTime",
  empty = "—",
  language: Language = DEFAULT_LANGUAGE,
): string {
  if (value === null || value === undefined || value === "") return empty;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return empty;
  const zone = displayTimeZone(timeZone);
  const key = `${language}|${style}|${zone}`;
  let f = formatters.get(key);
  if (!f) {
    const labelZone = zone === FALLBACK_TIME_ZONE && style !== "date";
    const options: Intl.DateTimeFormatOptions = language === "de"
      ? { ...STYLES[style], month: "2-digit", day: "2-digit" }
      : STYLES[style];
    f = new Intl.DateTimeFormat(DISPLAY_LOCALE[language], { ...options, timeZone: zone, ...(labelZone ? { timeZoneName: "short" } : {}) });
    formatters.set(key, f);
  }
  // The day stays on its month's line.
  if (language === "en") return f.format(d).replace(/^([A-Z][a-z]{2}) (?=\d)/, "$1\u00a0").replace(/ (?=UTC$)/, "\u00a0");
  // Explicit parts follow the German date convention with deterministic punctuation.
  const parts = Object.fromEntries(f.formatToParts(d).map(({ type, value }) => [type, value]));
  const day = `${parts.day}.${parts.month}.${style === "dateTime" ? "" : parts.year}`;
  if (style === "date") return day;
  return `${day}, ${parts.hour}:${parts.minute}${zone === FALLBACK_TIME_ZONE ? "\u00a0UTC" : ""}`;
}
