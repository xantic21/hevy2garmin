import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { SettingsForm } from "./settings-form";

/** The Settings form's note on the weight unit (upstream's tests, without the photo toggle). */
const props = (): Parameters<typeof SettingsForm>[0] => ({
  autoSyncEnabled: false,
  autoSyncInterval: 120,
  hrFusionEnabled: true,
  mergeWatchStrategy: "merge",
  weightKg: null,
  birthYear: null,
  sex: null,
  vo2max: null,
  timezone: null,
  mergeMode: true,
  descriptionEnabled: true,
  mergeOverlapPct: null,
  mergeMaxDriftMin: null,
  mergeActivityTypes: ["strength_training"],
  workingSetSeconds: null,
  warmupSetSeconds: null,
  restBetweenSetsSeconds: null,
  restBetweenExercisesSeconds: null,
  syncStartDate: null,
});

describe("SettingsForm: weight units", () => {
  const note = "Scheduled syncs through GitHub Actions still write kilograms.";

  it("says GitHub Actions syncs still write kilograms", () => {
    expect(renderToStaticMarkup(<SettingsForm {...props()} />)).toContain(note);
  });

  it("leaves the note out when the server runs its own schedule", () => {
    expect(renderToStaticMarkup(<SettingsForm {...props()} serverSchedule="every 2 hours" />)).not.toContain(note);
  });

  it("leaves it out in strict mode, where GitHub Actions does not sync", () => {
    expect(renderToStaticMarkup(<SettingsForm {...props()} strict />)).not.toContain(note);
  });
});
