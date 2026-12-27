import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {} }) }));

import { MappingsTable } from "./mappings-table";

/**
 * Each mapping row opens its detail panel. That used to be a click handler on
 * the <tr> alone, which a keyboard cannot reach; the exercise name is now a
 * button that says whether its panel is open.
 */
const html = renderToStaticMarkup(
  <MappingsTable
    builtin={[{ name: "Bench Press (Barbell)", category: 0, subcategory: 1 }, { name: "Squat (Barbell)", category: 28, subcategory: 0 }]}
    custom={[{ name: "Squat (Barbell)", category: 28, subcategory: 6 }]}
  />,
);

describe("MappingsTable rows open from the keyboard", () => {
  it("puts a collapsed button with the exercise name in every row, of the list and of the table", () => {
    const buttons = [...html.matchAll(/<button type="button" aria-expanded="false"[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);
    const names = ["Bench Press (Barbell)", "Squat (Barbell)"];
    expect(buttons).toEqual([...names, ...names]);
  });

  it("starts with every detail panel closed and points at none", () => {
    expect(html).not.toContain("Hevy name");
    expect(html).not.toContain("aria-controls");
  });

  it("keeps the custom badge outside the button, so the name is the button's whole label", () => {
    expect(html).toMatch(/Squat \(Barbell\)<\/button><span[^>]*>custom<\/span>/);
  });
});
