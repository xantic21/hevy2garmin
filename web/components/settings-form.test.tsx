import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { SettingsForm } from "./settings-form";
import { settings } from "@/lib/i18n/settings";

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
  // Every sync honours the saved unit now, the scheduled one too (#874).
  it("says the unit applies to future syncs, with no exception for a schedule", () => {
    const html = renderToStaticMarkup(<SettingsForm {...props()} />);
    expect(html).toContain("Save to apply to future syncs and resyncs.");
    expect(html).not.toContain("kilograms.");
  });
});

// Audit H-26: what strict mode does not use cannot be edited there.
describe("SettingsForm in strict mode", () => {
  it("locks heart-rate fusion, the profile and the matching rules, and offers no Garmin pull", () => {
    const html = renderToStaticMarkup(<SettingsForm {...props()} strict />);
    expect(html).not.toContain("Pull from Garmin");
    expect(html.match(/<fieldset disabled=""/g)?.length).toBeGreaterThan(0);
    expect(html).not.toContain("resyncs.");
    expect(html).toMatch(/<input type="checkbox" disabled=""/);
    const plain = renderToStaticMarkup(<SettingsForm {...props()} />);
    expect(plain).not.toContain('<fieldset disabled=""');
  });
});

describe("SettingsForm: locked profile fields (strict mode)", () => {
  const profile = (strict: boolean) => {
    const html = renderToStaticMarkup(<SettingsForm {...props()} strict={strict} />);
    return { html, block: html.slice(html.indexOf("<fieldset"), html.indexOf("</fieldset>")) };
  };
  it("look locked, with the reason above them", () => {
    const { html, block } = profile(true);
    expect(block.match(/opacity-60/g)).toHaveLength(4);
    expect(html.indexOf(settings.en.strictCalories)).toBeLessThan(html.indexOf('id="sf-weight"'));
    expect(profile(false).block).not.toContain("opacity-60");
  });
});
