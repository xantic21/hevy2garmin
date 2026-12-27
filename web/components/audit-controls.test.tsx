/**
 * Controls are pressed here: components run as plain functions with their own
 * hooks, so a click reaches the handler and the next render shows its effect.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";

const state = vi.hoisted(() => ({ slots: [] as unknown[], at: 0 }));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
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
    useEffect: () => {},
    useCallback: <T,>(f: T) => f,
    useMemo: <T,>(f: () => T) => f(),
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("./language-provider", () => ({ useLanguage: () => "en" }));
vi.mock("@/components/language-provider", () => ({ useLanguage: () => "en" }));

import { BatchSync } from "./batch-sync";
import { StrictPanel, type StrictStatusView } from "./strict-panel";
import { dashboard } from "@/lib/i18n/dashboard";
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

let calls: Array<{ path: string; body: Record<string, unknown> }>;
beforeEach(() => {
  state.slots = [];
  calls = [];
  router.refresh.mockClear();
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    calls.push({ path: String(path), body: init?.body ? JSON.parse(String(init.body)) : {} });
    return new Response(JSON.stringify({ status: "none", strict: { status: "none" } }), { status: 200 });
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

describe("copy the audit asked for", () => {
  it("uses plain words for the workouts intro", () => {
    expect(training.en.workoutsIntro).not.toMatch(/terminal|in-flight/i);
  });

  it("says a batch preview looks at one workout", () => {
    expect(dashboard.en.batchStrict).not.toMatch(/count/i);
    expect(dashboard.de.batchStrict).not.toMatch(/zählt/i);
  });
});
