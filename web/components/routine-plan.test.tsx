import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RoutinePlan } from "./routine-plan";

const html = renderToStaticMarkup(
  <RoutinePlan
    title="Push Pull"
    plan={[
      { superset: true, rounds: 3, uneven: false, rest: "Rest 60 s after each round", exercises: [{ name: "Bench", sets: ["10 reps"] }, { name: "Row", sets: ["8 reps"] }] },
      { superset: true, rounds: null, uneven: true, rest: null, exercises: [{ name: "Curl", sets: ["10 reps"] }, { name: "Dip", sets: [] }] },
      { superset: false, rounds: null, uneven: false, rest: "Rest 45 s after the set", exercises: [{ name: "Plank", sets: ["60 s"] }] },
    ]}
  />,
);

describe("RoutinePlan", () => {
  it("marks only the exercise names with the device's language, for hyphenation", () => {
    const de = renderToStaticMarkup(
      <RoutinePlan title="Push" lang="de-DE" plan={[{ superset: true, rounds: null, uneven: false, rest: null, exercises: [{ name: "Schulterdrücken", sets: ["8 reps"] }, { name: "Bench Press (Barbell)", builtIn: true, sets: [] }] }]} />,
    );
    expect(de).toContain('<span lang="de-DE" class="break-words font-medium text-text" data-outside-text="true">Schulterdrücken</span>');
    expect(de).toContain('<span class="break-words font-medium text-text" data-outside-text="true">Bench Press (Barbell)</span>');
    expect(de.match(/lang=/g)).toHaveLength(1);
  });

  it("groups a superset and names its rounds only when they are all the same", () => {
    expect(html).toContain("Superset\u00a0· 3 rounds</span>");
    expect(html).toContain("Superset\u00a0· rounds differ</span>");
    expect(html).toContain("Rest 60 s after each round");
    expect(html).toContain("Rest 45 s after the set");
    expect(html.match(/aria-label="Superset, done back to back"/g)).toHaveLength(2);
  });

  it("is closed until asked for, with a named 48 px control", () => {
    expect(html).not.toContain("<details open");
    expect(html).toMatch(/<summary class="[^"]*min-h-12/);
    expect(html).toContain('<span class="sr-only"> of Push Pull</span>');
    expect(html).toContain("no sets");
  });
});
