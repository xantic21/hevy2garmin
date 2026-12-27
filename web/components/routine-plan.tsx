import type { PlannedExercise, PlannedUnit } from "@/lib/routine-plan";
import { useLanguage } from "@/components/language-provider";
import { training } from "@/lib/i18n/training";
import { serverMessage } from "@/lib/i18n/server-messages";

function Exercise({ e, lang }: { e: PlannedExercise; lang?: string }) {
  const language = useLanguage();
  const t = training[language];
  return (
    <>
      <span lang={e.builtIn ? undefined : lang} className="break-words font-medium text-text" data-outside-text>{e.name === "Exercise" ? serverMessage(e.name, language) : e.name}</span>
      <span className="block tabular-nums text-text-secondary">{e.sets.map((set) => serverMessage(set, language)).join(", ") || t.noSets}</span>
    </>
  );
}

/** A routine's planned order, closed until asked for. A superset is one group. */
export function RoutinePlan({ plan, title, lang }: { plan: PlannedUnit[]; title: string; lang?: string }) {
  const language = useLanguage();
  const t = training[language];
  return (
    <details className="mt-1">
      <summary className="inline-flex min-h-12 cursor-pointer items-center gap-1 text-base font-semibold text-teal">
        {t.plannedExercises}<span className="sr-only">{t.plannedOf(title)}</span>
      </summary>
      <ol className="space-y-2 text-xs [overflow-wrap:anywhere]">
        {plan.map((unit, i) =>
          unit.superset ? (
            <li key={i} className="rounded-lg border border-border bg-surface p-3">
              <span className="oui-pill bg-teal-bg text-on-teal-bg">
                {t.superset}{unit.rounds != null ? `\u00a0· ${t.rounds(unit.rounds)}` : unit.uneven ? `\u00a0· ${t.roundsDiffer}` : ""}
              </span>
              <ul className="mt-2 space-y-1.5 border-l-2 border-teal pl-3" aria-label={t.supersetLabel}>
                {unit.exercises.map((e, j) => (
                  <li key={j}>
                    <Exercise e={e} lang={lang} />
                  </li>
                ))}
              </ul>
              {unit.rest && <p className="mt-2 text-text-secondary">{serverMessage(unit.rest, language)}</p>}
            </li>
          ) : (
            <li key={i} className="px-3">
              <Exercise e={unit.exercises[0]} lang={lang} />
              {unit.rest && <span className="block text-text-muted">{serverMessage(unit.rest, language)}</span>}
            </li>
          ),
        )}
      </ol>
    </details>
  );
}
