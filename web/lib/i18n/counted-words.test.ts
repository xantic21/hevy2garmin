/** A count of one takes the singular, in both languages; a missing count is left out. */
import { describe, expect, it } from "vitest";
import { dashboard } from "./dashboard";
import { serverMessage } from "./server-messages";
import { strict } from "./strict";
import { training } from "./training";

const ones = () => {
  const out: string[] = [];
  for (const language of ["en", "de"] as const) {
    const d = dashboard[language];
    const t = training[language];
    const s = strict[language];
    out.push(
      t.scheduledWeekly(1),
      t.exercises(1),
      t.rounds(1),
      t.weeksUnit(1),
      d.exercises(1, "1"),
      d.sets(1, "1"),
      d.pausedAfter(1, "1"),
      d.batchSummary("0", "0", null, "1"),
      s.auditFinished(1, 1),
      s.encryptDone(1),
    );
  }
  return out;
};

describe("counted words", () => {
  it("are singular for one", () => {
    const plural = /\b1\s(?:weekly sessions|exercises|sets|rounds|weeks|workouts|errors|findings|cleanup candidates|stored credentials|wöchentliche Termine|Übungen|Sätze|Runden|Wochen|Workouts|Befunde|Kandidaten)\b|\(s\)/;
    expect(ones().filter((text) => plural.test(text))).toEqual([]);
    expect(training.de.scheduledWeekly(1)).toBe("1\u00a0wöchentlicher Termin geplant.");
    expect(training.en.scheduledWeekly(1)).toBe("Scheduled 1\u00a0weekly session.");
  });

  it("leave out a count that is missing", () => {
    for (const language of ["en", "de"] as const) expect(training[language].scheduledWeekly(undefined)).not.toMatch(/undefined|NaN/);
  });

  it("are numbers in German writing", () => {
    expect(serverMessage("3 × Warm-up 8 reps\u00a0· 62.5 kg", "de")).toContain("62,5 kg");
    expect(serverMessage("5 reps\u00a0· -12.5 kg", "de")).toContain("\u221212,5 kg");
    expect(serverMessage("weight -2.5 kg is outside 0..1000", "de")).toContain("Gewicht \u22122,5 kg");
  });
});
