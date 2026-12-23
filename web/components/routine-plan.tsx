import type { PlannedExercise, PlannedUnit } from "@/lib/routine-plan";

function Exercise({ e }: { e: PlannedExercise }) {
  return (
    <>
      <span className="font-medium text-text">{e.name}</span>
      <span className="block tabular-nums text-text-secondary">{e.sets.join(", ") || "no sets"}</span>
    </>
  );
}

/** A routine's planned order, closed until asked for. A superset is one group. */
export function RoutinePlan({ plan, title }: { plan: PlannedUnit[]; title: string }) {
  return (
    <details className="mt-1">
      <summary className="inline-flex min-h-12 cursor-pointer items-center gap-1 text-sm font-medium text-teal">
        Planned exercises<span className="sr-only"> of {title}</span>
      </summary>
      <ol className="space-y-2 text-xs [overflow-wrap:anywhere]">
        {plan.map((unit, i) =>
          unit.superset ? (
            <li key={i} className="rounded-lg border border-border bg-surface p-3">
              <span className="oui-pill bg-teal-bg text-teal">
                Superset{unit.rounds != null ? ` · ${unit.rounds} rounds` : ""}
              </span>
              <ul className="mt-2 space-y-1.5 border-l-2 border-teal pl-3" aria-label="Superset, done back to back">
                {unit.exercises.map((e, j) => (
                  <li key={j}>
                    <Exercise e={e} />
                  </li>
                ))}
              </ul>
            </li>
          ) : (
            <li key={i} className="px-3">
              <Exercise e={unit.exercises[0]} />
            </li>
          ),
        )}
      </ol>
    </details>
  );
}
