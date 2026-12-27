import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";

/** The components run as plain functions; this keeps their state between calls. No DOM. */
const hooks = vi.hoisted(() => ({ cells: [] as unknown[], next: 0 }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const i = hooks.next++;
    if (!(i in hooks.cells)) hooks.cells[i] = initial;
    return [hooks.cells[i], (value: unknown) => { hooks.cells[i] = value; }];
  },
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
}));

// No renderer here, so no context: the components are called as plain functions.
vi.mock("@/components/language-provider", () => ({ useLanguage: () => "en" }));

import { MappingFields } from "./mapping-form";
import { UnmappedRow } from "./unmapped-card";

type Props = Record<string, never> & { [key: string]: unknown };

function find(node: ReactNode, match: (el: ReactElement<Props>) => boolean): ReactElement<Props> | undefined {
  if (Array.isArray(node)) return node.map((child) => find(child, match)).find(Boolean);
  if (!node || typeof node !== "object" || !("props" in node)) return undefined;
  const el = node as ReactElement<Props>;
  return match(el) ? el : find(el.props.children as ReactNode, match);
}

function mount(component: () => ReactNode) {
  hooks.cells = [];
  return (match: (el: ReactElement<Props>) => boolean) => {
    hooks.next = 0;
    return find(component(), match)!;
  };
}

function capturePosts() {
  const bodies: { subcategory: number }[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return Response.json({ ok: true });
  });
  return bodies;
}

const categories = [{ id: 0, name: "Bench Press" }];
const change = (value: string) => ({ target: { value } });
const call = (fn: unknown, arg?: unknown) => (fn as (a?: unknown) => unknown)(arg);

afterEach(() => vi.unstubAllGlobals());

describe("category-only value in the mapping forms", () => {
  it("sends 65535 for an emptied field and resets to it after saving", async () => {
    const bodies = capturePosts();
    const get = mount(() => MappingFields({ categories, editName: null, initialCategory: 0, initialSubcategory: "65535" }));
    call(get((el) => el.props.id === "mf-name").props.onChange, change("Synthetic"));
    call(get((el) => el.props.id === "mf-sub").props.onChange, change(""));
    await call(get((el) => el.type === "form").props.onSubmit, { preventDefault: () => {} });
    expect(bodies.map((b) => b.subcategory)).toEqual([65535]);
    expect(get((el) => el.props.id === "mf-sub").props.value).toBe("65535");
  });

  it("starts the quick mapping at 65535 and sends it for an emptied field", async () => {
    const bodies = capturePosts();
    const get = mount(() => UnmappedRow({ item: { name: "Synthetic", count: 1 }, categories, onMapped: () => {} }));
    const input = () => get((el) => el.type === "input");
    const button = () => get((el) => el.type === "button");
    expect(input().props.value).toBe("65535");
    call(input().props.onChange, change(""));
    await call(button().props.onClick);
    expect(bodies.map((b) => b.subcategory)).toEqual([65535]);
  });
});
