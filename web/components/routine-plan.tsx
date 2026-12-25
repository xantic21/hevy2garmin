import type { PlannedExercise, PlannedUnit } from "@/lib/routine-plan";

function Exercise({ e, lang }: { e: PlannedExercise; lang?: string }) {
  return (
    <>
      <span lang={e.builtIn ? undefined : lang} className="break-words font-medium text-text" data-outside-text>{e.name}</span>
      <span className="block tabular-nums text-text-secondary">{e.sets.join(", ") || "no sets"}</span>
    </>
  );
}

/** A routine's planned order, closed until asked for. A superset is one group. */
export function RoutinePlan({ plan, title, lang }: { plan: PlannedUnit[]; title: string; lang?: string }) {
  return (
    <details className="mt-1">
      <summary className="inline-flex min-h-12 cursor-pointer items-center gap-1 text-base font-semibold text-teal">
        Planned exercises<span className="sr-only"> of {title}</span>
      </summary>
      <ol className="space-y-2 text-xs [overflow-wrap:anywhere]">
        {plan.map((unit, i) =>
          unit.superset ? (
            <li key={i} className="rounded-lg border border-border bg-surface p-3">
              <span className="oui-pill bg-teal-bg text-teal">
                Superset{unit.rounds != null ? `\u00a0· ${unit.rounds} rounds` : unit.uneven ? "\u00a0· rounds differ" : ""}
              </span>
              <ul className="mt-2 space-y-1.5 border-l-2 border-teal pl-3" aria-label="Superset, done back to back">
                {unit.exercises.map((e, j) => (
                  <li key={j}>
                    <Exercise e={e} lang={lang} />
                  </li>
                ))}
              </ul>
              {unit.rest && <p className="mt-2 text-text-secondary">{unit.rest}</p>}
            </li>
          ) : (
            <li key={i} className="px-3">
              <Exercise e={unit.exercises[0]} lang={lang} />
              {unit.rest && <span className="block text-text-muted">{unit.rest}</span>}
            </li>
          ),
        )}
      </ol>
    </details>
  );
}
