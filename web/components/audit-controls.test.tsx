/**
 * Controls are pressed here: components run as plain functions with their own
 * hooks, so a click reaches the handler and the next render shows its effect.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";

const state = vi.hoisted(() => ({ slots: [] as unknown[], at: 0 }));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const page = vi.hoisted(() => ({ language: "en", effects: [] as Array<() => unknown> }));
vi.mock("react", async (importOriginal) => {
  const real = await importOriginal<typeof import("react")>();
  const slot = <T,>(initial: () => T): [T, (v: T) => void] => {
    const i = state.at++;
    if (i >= state.slots.length) state.slots[i] = initial();
    return [state.slots[i] as T, (v: T) => (state.slots[i] = typeof v === "function" ? (v as (p: T) => T)(state.slots[i] as T) : v)];
  };
  return {
    ...real,
    useState: <T,>(v: T | (() => T)) => slot(() => (typeof v === "function" ? (v as () => T)() : v)),
    useRef: <T,>(v: T) => slot(() => ({ current: v }))[0],
    useEffect: (f: () => unknown) => void page.effects.push(f),
    useCallback: <T,>(f: T) => f,
    useMemo: <T,>(f: () => T) => f(),
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("./language-provider", () => ({ useLanguage: () => page.language }));
vi.mock("@/components/language-provider", () => ({ useLanguage: () => page.language }));

import { BatchSync } from "./batch-sync";
import { CandidateRow, CandidatesList } from "./candidates-list";
import { SettingsForm } from "./settings-form";
import { SyncLoop } from "./sync-loop";
import { StrictPanel, type StrictStatusView } from "./strict-panel";
import { SyncPanel } from "./sync-panel";
import { EngineReason, TechnicalDetails } from "./technical-details";
import { dashboard } from "@/lib/i18n/dashboard";
import { settings } from "@/lib/i18n/settings";
import { strict } from "@/lib/i18n/strict";
import { training } from "@/lib/i18n/training";

type Node = ReactElement<Record<string, unknown>>;
const render = <P,>(component: (p: P) => ReactNode, props: P) => {
  state.at = 0;
  return component(props);
};
const all = (node: ReactNode): Node[] => {
  if (Array.isArray(node)) return node.flatMap(all);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as Node;
  return [el, ...all(el.props.children as ReactNode)];
};
const text = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return node && typeof node === "object" && "props" in node ? text((node as Node).props.children as ReactNode) : "";
};
const button = (tree: ReactNode, label: string) => all(tree).find((el) => el.type === "button" && text(el) === label);
const press = async (tree: ReactNode, label: string) => {
  const b = button(tree, label);
  expect(b, label).toBeDefined();
  await (b!.props.onClick as () => unknown)();
  await new Promise((r) => setTimeout(r, 0));
};

/** What stands outside every folded section. */
const main = (node: ReactNode): string => {
  if (Array.isArray(node)) return node.map(main).join("");
  if (node && typeof node === "object" && "props" in node) return ([TechnicalDetails, EngineReason] as unknown[]).includes((node as Node).type) ? "" : main((node as Node).props.children as ReactNode);
  return text(node);
};
const folded = (tree: ReactNode) => all(tree).map((el) => (el.type === EngineReason ? String(el.props.text) : el.type === TechnicalDetails ? text(el) : "")).join("");

let answer: Record<string, unknown>;
let calls: Array<{ path: string; body: Record<string, unknown> }>;
beforeEach(() => {
  state.slots = [];
  page.language = "en";
  page.effects = [];
  calls = [];
  answer = { status: "none", strict: { status: "none" } };
  router.refresh.mockClear();
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    calls.push({ path: String(path), body: init?.body ? JSON.parse(String(init.body)) : {} });
    return new Response(JSON.stringify(answer), { status: 200 });
  });
});

describe("batch sync asks twice", () => {
  const props = { ready: true, held: null };
  const draw = () => render(BatchSync, props);

  it("sends nothing on the first press and one live batch on the second", async () => {
    await press(draw(), dashboard.en.syncAll);
    expect(calls).toEqual([]);
    expect(text(draw())).toContain(dashboard.en.confirmSyncAll);
    await press(draw(), dashboard.en.confirmSyncAll);
    expect(calls.map((c) => [c.path, c.body])).toEqual([[expect.stringContaining("/api/sync?live=1"), { live: 1, exclude: [] }]]);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("sends nothing after Cancel, and the preview is a dry run", async () => {
    await press(draw(), dashboard.en.syncAll);
    await press(draw(), dashboard.en.cancel);
    expect(calls).toEqual([]);
    await press(draw(), dashboard.en.previewAll);
    expect(calls.map((c) => [c.path, c.body])).toEqual([[expect.stringMatching(/\/api\/sync$/), {}]]);
  });

  it("is off while a go-live step is open", () => {
    const off = render(BatchSync, { ready: true, held: "open step" });
    expect(button(off, dashboard.en.syncAll)!.props.disabled).toBe(true);
  });
});

const status: StrictStatusView = {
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

describe("strict panel: a stop reaches the rest of the page", () => {
  const stopped = { ...status, control: { frozen: true, reason: "x", updatedAt: null } };

  it("reads the page again after the stop", async () => {
    await press(render(StrictPanel, { initial: status, connected: true }), strict.en.stopAll);
    expect(calls[0].path).toContain("/api/strict/");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("offers the lift, not a second stop, while stopped", () => {
    const tree = render(StrictPanel, { initial: stopped, connected: true });
    expect(button(tree, strict.en.liftButton)).toBeDefined();
    expect(button(tree, strict.en.stopAll)).toBeUndefined();
  });
});

describe("why a sync stopped: plain words, the engine's text folded", () => {
  const RAW = "synthetic engine reason";

  it.each(["failed", "uncertain", "needs_review", "blocked"] as const)("live sync: %s", async (kind) => {
    answer = { status: "failed", workout: { title: "Push" }, passedOver: [{ strict: { status: "pending", writes: 0 } }], error: RAW, strict: { status: kind, reason: RAW, writes: 0 } };
    const draw = () => render(SyncLoop, { ready: true, strict: true });
    await press(draw(), dashboard.en.syncAllNow);
    expect(calls).toEqual([]);
    await press(draw(), dashboard.en.start);
    const tree = draw();
    expect(main(tree)).toContain(dashboard.en.loopStop[kind]);
    expect(main(tree)).toContain(dashboard.en.loopPassedOver(1, "1"));
    expect(main(tree)).not.toContain(RAW);
    expect(folded(tree)).toContain(RAW);
    // One row in the sync log: refused is not failed (audit N15).
    expect(calls.at(-1)).toEqual({ path: "/api/sync-run", body: { synced: 0, skipped: 0, failed: kind === "blocked" ? 0 : 1, refused: kind === "blocked" } });
  });

  it("batch sync and its preview", async () => {
    const draw = () => render(BatchSync, { ready: true, strict: true });
    answer = { mode: "inline", dryRun: false, runs: [{ status: "deferred", error: RAW }] };
    await press(draw(), dashboard.en.syncAll);
    await press(draw(), dashboard.en.confirmSyncAll);
    expect(main(draw())).toContain(dashboard.en.batchStopped);
    expect(main(draw())).not.toContain(RAW);
    expect(folded(draw())).toContain(RAW);

    answer = { mode: "preview", dryRun: true, passed: 0, preview: { strict: { status: "blocked", reason: RAW } } };
    await press(draw(), dashboard.en.previewAll);
    expect(main(draw())).not.toContain(RAW);
    expect(folded(draw())).toContain(RAW);
  });
});

describe("one workout: plain words, the engine's text folded, and the page read again", () => {
  const RAW = "synthetic engine reason";
  const row = () => render(CandidateRow, { c: { hevy_id: "syn-1", title: "Push", start_time: null }, onSynced: () => {}, timeZone: null });
  const panel = () => render(SyncPanel, { ready: true, strict: true });
  const plan = { status: "dry_run", dryRun: true, planSha256: "b".repeat(64), workout: { hevy_id: "syn-1", title: "Push" }, strict: { status: "dry_run", activityId: 1, plan: { activeSets: 1 } } };
  const failed = { status: "failed", dryRun: false, workout: null, strict: { status: "failed", reason: RAW } };

  it.each([
    ["the row on Workouts", row, strict.en.sync, strict.en.confirm],
    ["the single sync", panel, dashboard.en.syncNow, dashboard.en.confirmMerge],
  ])("%s", async (_name, draw, start, confirm) => {
    answer = { ...failed, dryRun: true };
    await press(draw(), "Preview");
    expect(main(draw())).toContain("Nothing to confirm: the merge failed.");
    expect(main(draw())).not.toContain(RAW);
    expect(folded(draw())).toContain(RAW);

    answer = plan;
    await press(draw(), "Preview");
    await press(draw(), start);
    expect(router.refresh).not.toHaveBeenCalled(); // previews change nothing
    answer = failed;
    await press(draw(), confirm);
    expect(main(draw())).toContain("Not merged: the merge failed.");
    expect(main(draw())).not.toContain(RAW);
    expect(folded(draw())).toContain(RAW);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});

describe("a confirm that is refused because the plan changed (audit N33)", () => {
  const RAW = "the plan differs from the previewed one";
  const PLAN = "b".repeat(64);
  const plan = { status: "dry_run", dryRun: true, planSha256: PLAN, workout: { hevy_id: "syn-1", title: "Push" }, strict: { status: "dry_run", activityId: 1, plan: { activeSets: 1 } } };
  // The refusal carries the NEW plan's hash; it was never shown, so it must not be confirmable.
  const refused = { status: "deferred", dryRun: false, planSha256: "c".repeat(64), workout: plan.workout, strict: { status: "blocked", code: "plan_changed", reason: RAW } };

  it("the row on Workouts says so, and the next Sync previews again before it can be confirmed", async () => {
    const draw = () => render(CandidateRow, { c: { hevy_id: "syn-1", title: "Push", start_time: null }, timeZone: null });
    answer = plan;
    await press(draw(), strict.en.sync);
    answer = refused;
    await press(draw(), strict.en.confirm);
    expect(calls.at(-1)).toEqual({ path: "/api/sync/syn-1?live=1", body: { live: 1, planSha256: PLAN } });
    expect(main(draw())).toContain("Not merged: something changed after the preview, so nothing was written; preview the workout again.");
    expect(main(draw())).not.toContain("blocked");
    expect(folded(draw())).toContain(RAW);
    expect(button(draw(), strict.en.confirm)).toBeUndefined();

    answer = { ...plan, planSha256: "d".repeat(64) };
    const before = calls.length;
    await press(draw(), strict.en.sync);
    expect(calls.slice(before)).toEqual([{ path: "/api/sync/syn-1", body: {} }]);
    await press(draw(), strict.en.confirm);
    expect(calls.at(-1)).toEqual({ path: "/api/sync/syn-1?live=1", body: { live: 1, planSha256: "d".repeat(64) } });
  });

  it("the single sync says so and previews the same workout again, then the next one", async () => {
    const draw = () => render(SyncPanel, { ready: true, strict: true });
    answer = plan;
    await press(draw(), dashboard.en.preview);
    expect(calls.at(-1)!.path).toBe("/api/sync-one");
    await press(draw(), dashboard.en.syncNow);
    answer = refused;
    await press(draw(), dashboard.en.confirmMerge);
    expect(main(draw())).toContain("Not merged: something changed after the preview, so nothing was written; preview the workout again.");
    expect(button(draw(), dashboard.en.syncNow)!.props.disabled).toBe(true);
    answer = plan;
    await press(draw(), dashboard.en.preview);
    expect(calls.at(-1)).toEqual({ path: "/api/sync/syn-1", body: {} });
    await press(draw(), dashboard.en.preview);
    expect(calls.at(-1)!.path).toBe("/api/sync-one");
  });

  // Audit N39: an answer without a code or a workout, and none at all, went on to the next workout.
  it.each<[string, () => void, string | null]>([
    ["a failure", () => (answer = { ...refused, status: "failed", strict: { status: "failed", writes: 1, reason: RAW } }), "Not merged: the merge failed."],
    ["an unknown result", () => (answer = { ...refused, status: "processing", strict: { status: "uncertain", writes: 1, reason: RAW } }), "Unclear: the result of the write is unknown."],
    ["a refusal that names no workout", () => (answer = { ...refused, workout: null, strict: { status: "blocked", code: "stopped", reason: RAW } }), "Not merged: all writes are stopped; lift the stop first."],
    ["no answer", () => vi.stubGlobal("fetch", async () => new Response("{}", { status: 504 })), null],
  ])("the single sync previews the same workout again after %s", async (_name, happens, says) => {
    const draw = () => render(SyncPanel, { ready: true, strict: true });
    const send = globalThis.fetch;
    answer = plan;
    await press(draw(), dashboard.en.preview);
    await press(draw(), dashboard.en.syncNow);
    happens();
    await press(draw(), dashboard.en.confirmMerge);
    if (says) expect(main(draw())).toContain(says);
    vi.stubGlobal("fetch", send);
    answer = plan;
    for (const next of ["/api/sync/syn-1", "/api/sync-one"]) {
      await press(draw(), dashboard.en.preview);
      expect(calls.at(-1)!.path).toBe(next);
    }
  });

  it("after a merge the single sync goes on to the next workout", async () => {
    const draw = () => render(SyncPanel, { ready: true, strict: true });
    answer = plan;
    await press(draw(), dashboard.en.preview);
    await press(draw(), dashboard.en.syncNow);
    answer = { status: "synced", dryRun: false, workout: plan.workout, strict: { status: "synced", activityId: 1 } };
    await press(draw(), dashboard.en.confirmMerge);
    answer = plan;
    await press(draw(), dashboard.en.preview);
    expect(calls.at(-1)!.path).toBe("/api/sync-one");
  });

  it("a merge that is half done is called that, in the pill, the sentence and the loop", async () => {
    answer = { status: "failed", dryRun: false, workout: plan.workout, strict: { status: "failed", code: "partly_written", writes: 2, reason: RAW } };
    const panel = () => render(SyncPanel, { ready: true, strict: true });
    await press(panel(), dashboard.en.preview); // any live answer is drawn the same way
    expect(main(panel())).toContain("Not finished");
    expect(main(panel())).toContain("Partly merged: the sets are on Garmin and verified, the name and description are not; preview the workout again and confirm it.");
    expect(main(panel())).not.toMatch(/Failed|Not merged/);
    state.slots = [];
    const loop = () => render(SyncLoop, { ready: true, strict: true });
    await press(loop(), dashboard.en.syncAllNow);
    await press(loop(), dashboard.en.start);
    expect(main(loop())).toContain("Partly merged: the sets are on Garmin and verified");
    expect(main(loop())).not.toContain(dashboard.en.loopStop.failed);
  });

  it("the loop names the reason too", async () => {
    answer = { status: "deferred", workout: plan.workout, strict: { status: "blocked", code: "busy", reason: RAW, writes: 0 } };
    const draw = () => render(SyncLoop, { ready: true, strict: true });
    await press(draw(), dashboard.en.syncAllNow);
    await press(draw(), dashboard.en.start);
    expect(main(draw())).toContain("Stopped: another run may still be working on this workout; try again in a few minutes.");
    expect(main(draw())).not.toContain(dashboard.en.loopStop.blocked);
  });

  it.each([["claimed", 1], ["needs_review", 0]])("the strict panel and Preview and Sync for a workout that is %s: %i", (state, rows) => {
    const entry = { hevyId: "syn-1", activityId: 1, state: "claimed", title: "Push", startTime: null, updatedAt: "2026-03-10T10:00:00Z", lastError: null };
    const tree = render(StrictPanel, { initial: { ...status, bindings: { [state]: 1 }, reviewBindings: [{ ...entry, state }] }, connected: true });
    expect(text(tree)).toContain(strict.en.needPerson);
    expect(all(tree).filter((el) => el.type === CandidateRow).map((el) => el.props.c)).toEqual(Array(rows).fill({ hevy_id: "syn-1", title: "Push", start_time: null }));
  });
});

describe("after a run that stopped itself the page is read again (audit N27)", () => {
  it.each([["live sync", SyncLoop, dashboard.en.syncAllNow, dashboard.en.start], ["batch sync", BatchSync, dashboard.en.syncAll, dashboard.en.confirmSyncAll]] as const)("%s", async (_name, component, start, confirm) => {
    answer = { status: "failed", strict: { status: "failed", reason: "x" }, mode: "inline", runs: [{ status: "failed" }] };
    const draw = () => render(component, { ready: true, strict: true });
    await press(draw(), start);
    expect(router.refresh).not.toHaveBeenCalled();
    await press(draw(), confirm);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("the protection panel takes over the newer state", () => {
    const pill = (initial: StrictStatusView) => {
      render(StrictPanel, { initial });
      return text(all(render(StrictPanel, { initial })).find((el) => el.props.role === "status"));
    };
    expect(pill(status)).toBe(strict.en.ready);
    expect(pill({ ...status, writeBlock: { blocked: true, reason: "x" } })).toBe(strict.en.writesBlocked);
    expect(pill({ ...status })).toBe(strict.en.ready);
  });
});

describe("a workout that needs a person is never \"everything is done\" (audit N26)", () => {
  const left = `${dashboard.en.loopStop.passed_over} ${dashboard.en.needPerson(2, "2")}`;
  const none = { status: "none", dryRun: true, workout: null, strict: { status: "none", reason: "no unsynced finished workout", needPerson: 2 } };

  it("live sync, batch sync, the single preview", async () => {
    answer = none;
    const loop = () => render(SyncLoop, { ready: true, strict: true });
    await press(loop(), dashboard.en.syncAllNow);
    await press(loop(), dashboard.en.start);
    expect(main(loop())).toContain(left);
    // Also beside workouts that were passed over (audit N37).
    state.slots = [];
    answer = { ...none, passedOver: [{ strict: { status: "pending", writes: 0 } }] };
    await press(loop(), dashboard.en.syncAllNow);
    await press(loop(), dashboard.en.start);
    expect(main(loop())).toContain(dashboard.en.loopPassedOver(1, "1"));
    expect(main(loop())).toContain(dashboard.en.needPerson(2, "2"));

    state.slots = [];
    const batch = () => render(BatchSync, { ready: true, strict: true });
    answer = { mode: "preview", dryRun: true, passed: 0, preview: none };
    await press(batch(), dashboard.en.previewAll);
    expect(main(batch())).toContain(left);
    answer = { mode: "inline", dryRun: false, runs: [], needPerson: 2 };
    await press(batch(), dashboard.en.syncAll);
    await press(batch(), dashboard.en.confirmSyncAll);
    expect(main(batch())).toContain(dashboard.en.needPerson(2, "2"));

    state.slots = [];
    answer = none;
    await press(render(SyncPanel, { ready: true, strict: true }), dashboard.en.preview);
    expect(main(render(SyncPanel, { ready: true, strict: true }))).toContain(left);
  });

  it.each([[2, left], [undefined, strict.en.allSynced]])("the list on Workouts, left out: %s", async (needPerson, expected) => {
    answer = { candidates: [], needPerson };
    render(CandidatesList, {});
    page.effects.forEach((run) => run());
    await new Promise((r) => setTimeout(r, 0));
    expect(text(render(CandidatesList, {}))).toContain(expected);
  });
});

describe("German pages show German dates and one word for the stop (audit N21, N29)", () => {
  it("the audit's days and times", async () => {
    page.language = "de";
    const draw = () => render(StrictPanel, { initial: status, timeZone: "Europe/Berlin" });
    answer = {
      ok: true,
      report: {
        window: { start: "2026-09-28", end: "2026-12-27" }, summary: {}, cleanupCandidates: [], truncatedDays: ["2026-12-07"], reportSha256: "a".repeat(64), deleted: 0,
        findings: [{ kind: "x", severity: "note", evidence: "uploaded activity 1 (Push, 2026-12-18T17:00:00Z) on 2026-12-18", recommendation: "y", activityIds: [1] }],
      },
    };
    await press(draw(), strict.de.auditButton);
    const shown = text(draw());
    for (const date of ["28.09.2026", "27.12.2026", "07.12.2026", "(Push, 18.12.2026, 18:00)", "18.12.2026"]) expect(shown).toContain(date);
    expect(shown).not.toMatch(/\d{4}-\d\d-\d\d/);
  });

  it("the stop switch", () => {
    const t = strict.de;
    for (const words of [t.liftTitle, t.liftText, t.liftConfirm, t.stopLifted, t.liftButton, t.blockedStopped]) {
      expect(words).toContain("Stopp");
      expect(words).not.toMatch(/sperre/i);
    }
  });
});

describe("matching rules strict mode does not use (audit H-26)", () => {
  const props = { autoSyncEnabled: false, autoSyncInterval: 120, hrFusionEnabled: true, mergeWatchStrategy: "merge", mergeMode: true, descriptionEnabled: true, mergeActivityTypes: [] };
  it.each([[true, true], [false, false]])("strict %s: locked %s", async (isStrict, locked) => {
    const draw = () => render(SettingsForm, { ...props, strict: isStrict } as unknown as Parameters<typeof SettingsForm>[0]);
    await press(draw(), settings.en.advanced);
    const rules = all(draw()).find((el) => el.type === "fieldset" && all(el).some((x) => x.props.id === "sf-overlap"))!;
    expect(Boolean(rules.props.disabled)).toBe(locked);
  });
});

describe("copy the audit asked for", () => {
  it("uses plain words for the workouts intro", () => {
    expect(training.en.workoutsIntro).not.toMatch(/terminal|in-flight/i);
  });

  it("says a batch preview looks at one workout", () => {
    expect(dashboard.en.batchStrict).not.toMatch(/count/i);
    expect(dashboard.de.batchStrict).not.toMatch(/zählt/i);
  });
});
