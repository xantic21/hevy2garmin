import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const { search } = vi.hoisted(() => ({ search: { value: "" } }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.value),
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
}));

import { MappingForm } from "./mapping-form";
import { GENERIC_SUBCATEGORY } from "@/lib/garmin-categories";

const categories = [{ id: 0, name: "Bench Press" }];

describe("mapping subcategory defaults", () => {
  it("uses the FIT unset sentinel, not the first named exercise, for new mappings", () => {
    search.value = "";
    expect(GENERIC_SUBCATEGORY).toBe(65535);
    const html = renderToStaticMarkup(<MappingForm categories={categories} />);
    expect(html).toMatch(/id="mf-sub"[^>]*value="65535"/);
  });

  it("preserves an explicit zero when an existing named exercise is overridden", () => {
    search.value = "edit=Synthetic&cat=0&sub=0";
    const html = renderToStaticMarkup(<MappingForm categories={categories} />);
    expect(html).toMatch(/id="mf-sub"[^>]*value="0"/);
  });
});
