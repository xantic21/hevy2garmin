import { describe, expect, it } from "vitest";
import { formatDisplayNumber, languageFromHeader, languageFromPreferences, parseLanguageChoice, resolveLanguage } from "./language";
import { formatDate } from "./format-date";
import { ledgerStatusLabel, syncResultLabel, syncTriggerLabel } from "./status-labels";

describe("display language", () => {
  it("uses explicit choice before browser negotiation", () => {
    expect(resolveLanguage("de", "en-US")).toBe("de");
    expect(resolveLanguage("en", "de-DE")).toBe("en");
    expect(resolveLanguage("auto", "fr-FR, de-AT;q=0.9, en;q=0.2")).toBe("de");
    expect(parseLanguageChoice("de-DE")).toBe("auto");
    expect(parseLanguageChoice(null)).toBe("auto");
  });
  it("selects supported language families in valid preference order", () => {
    expect(languageFromHeader("de-DE;q=0.3,en-US;q=0.9")).toBe("en");
    expect(languageFromHeader("de;q=0,en;q=0.1")).toBe("en");
    // Alone, too: a ruled-out German must not win for lack of another entry.
    expect(languageFromHeader("de;q=0")).toBe("en");
    expect(languageFromHeader("de;q=2,en;q=0.5")).toBe("en");
    expect(languageFromHeader("DE-ch, en;q=0.8")).toBe("de");
    expect(languageFromHeader(null)).toBe("en");
    expect(languageFromPreferences(["fr-FR", "de-CH", "en-US"])).toBe("de");
    expect(languageFromPreferences(["ja-JP"])).toBe("en");
  });
  it("keeps numbers display-only and uses explicit locales", () => {
    const v = 1234.5;
    expect(formatDisplayNumber(v, "de")).toBe("1.234,5");
    expect(formatDisplayNumber(v, "en")).toBe("1,234.5");
    expect(v).toBe(1234.5);
  });
  it("preserves strict status semantics while translating known labels", () => {
    expect(ledgerStatusLabel("success", "strict_inplace", "de")).toBe("Vereint");
    expect(ledgerStatusLabel("success", "upload", "de")).toBe("Hochgeladen");
    expect(ledgerStatusLabel("success", "strict_inplace")).toBe("Merged");
    expect(syncResultLabel("synced", true, "de")).toBe("Vereint");
    expect(syncResultLabel("processing", true, "de")).toBe("Ergebnis unklar");
    expect(syncTriggerLabel("cron · merged", "de")).toBe("Geplant\u00a0· vereint");
    expect(syncTriggerLabel("cron · merged")).toBe("Scheduled\u00a0· merged");
  });
  it("formats dates in the saved zone with separate locale caches", () => {
    const instant = "2026-10-07T23:30:00Z";
    expect(formatDate(instant, "Europe/Berlin")).toBe("Oct\u00a08, 01:30");
    expect(formatDate(instant, "Europe/Berlin", "dateTime", "—", "de")).toBe("08.10., 01:30");
    expect(formatDate(instant, "Europe/Berlin", "dateTimeYear", "—", "de")).toBe("08.10.2026, 01:30");
    expect(formatDate(instant, "Europe/Berlin", "date", "—", "de")).toBe("08.10.2026");
    expect(formatDate(instant, null, "dateTime", "—", "de")).toBe("07.10., 23:30\u00a0UTC");
    expect(formatDate(instant, "Europe/Berlin")).toBe("Oct\u00a08, 01:30");
    expect(formatDate("invalid", "Europe/Berlin", "date", "—", "de")).toBe("—");
    expect(formatDate("2026-10-07T00:05:00Z", "UTC", "dateTime", "—", "de")).toBe("07.10., 00:05\u00a0UTC");
  });
  it("follows the change from summer to winter time in both languages", () => {
    // Europe/Berlin leaves summer time on 25 October 2026 at 01:00 UTC.
    for (const [instant, en, de] of [
      ["2026-10-25T00:30:00Z", "Oct\u00a025, 02:30", "25.10., 02:30"],
      ["2026-10-25T01:30:00Z", "Oct\u00a025, 02:30", "25.10., 02:30"],
      ["2026-10-25T02:30:00Z", "Oct\u00a025, 03:30", "25.10., 03:30"],
    ]) {
      expect(formatDate(instant, "Europe/Berlin")).toBe(en);
      expect(formatDate(instant, "Europe/Berlin", "dateTime", "—", "de")).toBe(de);
    }
  });
});
