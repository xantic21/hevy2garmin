import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RoutinePlan } from "./routine-plan";

const html = renderToStaticMarkup(
  <RoutinePlan
    title="Push Pull"
    plan={[
      { superset: true, rounds: 3, exercises: [{ name: "Bench", sets: ["3 × 10 reps"] }, { name: "Row", sets: ["3 × 8 reps"] }] },
      { superset: true, rounds: null, exercises: [{ name: "Curl", sets: ["10 reps"] }, { name: "Dip", sets: [] }] },
      { superset: false, rounds: null, exercises: [{ name: "Plank", sets: ["60 s"] }] },
    ]}
  />,
);

describe("RoutinePlan", () => {
  it("groups a superset and names its rounds only when they are all the same", () => {
    expect(html).toContain("Superset · 3 rounds</span>");
    expect(html).toContain("Superset</span>");
    expect(html.match(/aria-label="Superset, done back to back"/g)).toHaveLength(2);
  });

  it("is closed until asked for, with a named 48 px control", () => {
    expect(html).not.toContain("<details open");
    expect(html).toMatch(/<summary class="[^"]*min-h-12/);
    expect(html).toContain('<span class="sr-only"> of Push Pull</span>');
    expect(html).toContain("no sets");
  });
});
