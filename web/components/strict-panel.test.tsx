/** Audit H-04 (pill) and H-09 (no raw ids in the main line). */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { automaticSyncSentence } from "@/lib/automatic-sync-state";
import { goLiveSteps, StrictPanel, type StrictStatusView } from "./strict-panel";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const hevyId = "3f2b1c0a-1111-4222-8333-944455556666";
const base: StrictStatusView = {
  mode: "strict_inplace",
  automaticEnabled: false,
  firewall: { installed: true, blocked: 0, recent: [] },
  schema: { ready: true, missing: [] },
  writeBlock: { blocked: false, reason: null },
  control: { frozen: false, reason: null, updatedAt: null },
  openJournal: [],
  bindings: {},
  reviewBindings: [],
  credentials: { configured: true, currentKid: "k1", rows: 2, encryptedCurrent: 2, encryptedPrevious: 0, plaintext: 0, unreadable: [] },
};

const pill = (over: Partial<StrictStatusView>, connected = true) =>
  /<span role="status"[^>]*>([^<]*)<\/span>/.exec(renderToStaticMarkup(<StrictPanel initial={{ ...base, ...over }} connected={connected} />))?.[1];

describe("StrictPanel pill", () => {
  it("is Ready only when a write could happen", () => {
    expect(pill({})).toBe("Ready");
    expect(pill({}, false)).toBe("Not ready");
    expect(pill({ schema: { ready: false, missing: ["strict_journal"] } })).toBe("Not ready");
    expect(pill({ credentials: { ...base.credentials!, configured: false } })).toBe("Not ready");
    expect(pill({ control: { frozen: true, reason: "x", updatedAt: null } })).toBe("Writes stopped");
  });
});

describe("StrictPanel lists", () => {
  it("names workouts by title and keeps the ids in the details", () => {
    const html = renderToStaticMarkup(
      <StrictPanel
        initial={{
          ...base,
          bindings: { needs_review: 1 },
          openJournal: [{ id: "7", hevyId, activityId: 9100002, step: "exercise_sets", phase: "needs_review", updatedAt: "2026-12-01T10:00:00Z", title: "Push day" }],
          reviewBindings: [{ hevyId, activityId: 9100002, state: "needs_review", lastError: "PUT exerciseSets 9100002 → 400", title: "Push day", updatedAt: "2026-12-01T10:00:00Z" }],
        }}
      />,
    );
    const main = html.replace(/<details[\s\S]*?<\/details>/g, "").replace(/<[^>]+>/g, " ");
    expect(main).toContain("Push day");
    expect(main).not.toContain(hevyId);
    expect(main).not.toContain("9100002");
    expect(main).not.toMatch(/PUT |_API_KEY|platform_credentials/);
    expect(html).toContain(hevyId); // still there, in the details
  });
});

it("the open go-live steps are told apart by semicolons, here and in the sentence about automatic sync", () => {
  const steps = goLiveSteps(base, "en");
  expect(steps.length).toBeGreaterThan(1);
  const text = renderToStaticMarkup(<StrictPanel initial={base} />).replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");
  expect(text).toContain(steps.join("; "));
  const automatic = { ...base, automaticEnabled: true };
  expect(automaticSyncSentence(automatic, "en")).toContain(goLiveSteps(automatic, "en").join("; "));
});
