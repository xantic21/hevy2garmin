"use client";

import { Fragment, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { categoryName } from "@/lib/garmin-categories";
import { useLanguage } from "@/components/language-provider";
import { mappings } from "@/lib/i18n/mappings";
import { formatDisplayNumber } from "@/lib/language";

interface Entry {
  name: string;
  category: number;
  subcategory: number;
  source: "custom" | "built-in";
}

/**
 * The full exercise-mapping table — ports the Python mappings table: every
 * built-in AND custom mapping (a custom entry overrides the built-in for the
 * same Hevy name and is marked "custom"), a live search filter, and rows that
 * expand to a detail panel. Replaces the previous 12-row built-in sample.
 * The exercise name is a real button (aria-expanded), so the detail panel opens
 * from the keyboard too; a click anywhere on the row still toggles it.
 */
export function MappingsTable({
  builtin,
  custom,
}: {
  builtin: Array<{ name: string; category: number; subcategory: number }>;
  custom: Array<{ name: string; category: number; subcategory: number }>;
}) {
  const router = useRouter();
  const language = useLanguage();
  const t = mappings[language];
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const detailIdBase = useId();

  function override(e: Entry) {
    router.replace(
      `/mappings?edit=${encodeURIComponent(e.name)}&cat=${e.category}&sub=${e.subcategory}`,
    );
    if (typeof document !== "undefined") {
      document.getElementById("mapping-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  const entries = useMemo<Entry[]>(() => {
    const byName = new Map<string, Entry>();
    for (const b of builtin) byName.set(b.name, { ...b, source: "built-in" });
    for (const c of custom) byName.set(c.name, { ...c, source: "custom" }); // custom overrides
    return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [builtin, custom]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) => e.name.toLowerCase().includes(q) || categoryName(e.category).toLowerCase().includes(q),
    );
  }, [entries, query]);

  /** The exercise name as the button that opens its details; the custom badge stands beside it. */
  function nameButton(e: Entry, detailId: string) {
    const isOpen = open === e.name;
    return (
      <>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={isOpen ? detailId : undefined}
          onClick={(ev) => {
            ev.stopPropagation();
            setOpen(isOpen ? null : e.name);
          }}
          className="max-w-full cursor-pointer rounded text-left text-base font-medium text-text [overflow-wrap:anywhere]"
          data-user-title data-outside-text
        >
          {e.name}
        </button>
        {e.source === "custom" && (
          <span className="ml-2 rounded-full bg-teal/15 px-1.5 py-0.5 text-xs font-medium text-on-teal-bg">
            {t.customBadge}
          </span>
        )}
      </>
    );
  }

  function details(e: Entry) {
    return (
      <>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-x-6 gap-y-1 text-xs">
          <div>
            <dt className="text-text-muted">{t.hevyName}</dt>
            <dd className="text-text" data-user-title>{e.name}</dd>
          </div>
          <div>
            <dt className="text-text-muted">{t.fitCategory}</dt>
            <dd className="text-text">{categoryName(e.category)}&nbsp;({e.category})</dd>
          </div>
          <div>
            <dt className="text-text-muted">{t.fitSubCategory}</dt>
            <dd className="text-text">{e.subcategory}</dd>
          </div>
          <div>
            <dt className="text-text-muted">{t.source}</dt>
            <dd className="text-text">{e.source === "custom" ? t.custom : t.builtIn}</dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-text-muted">{e.source === "custom" ? t.customNote : t.builtInNote}</p>
        <button type="button" onClick={() => override(e)} className="mt-2 oui-button oui-button-tonal">
          {e.source === "custom" ? t.edit : t.override}
        </button>
      </>
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <label className="block w-full text-sm font-semibold text-text sm:w-auto">
        {t.search}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.searchPlaceholder}
          className="mt-1 w-full sm:max-w-xs font-normal rounded-lg border border-border-input bg-surface px-3 py-2 text-sm text-text focus:border-teal focus:outline-none"
        />
        </label>
        <span className="text-xs text-text-muted tabular-nums">
          {t.count(formatDisplayNumber(filtered.length, language), formatDisplayNumber(entries.length, language))}
        </span>
      </div>
      <div className="@container">
      {/* A narrow box lists the exercises: four columns do not fit there. */}
      <ul aria-label={t.tableLabel} className="divide-y divide-border rounded-xl border border-border bg-surface-elevated text-sm @[36rem]:hidden">
        {filtered.length === 0 && <li className="px-3 py-6 text-center text-text-muted">{t.noMatch(query)}</li>}
        {filtered.map((e, i) => {
          const isOpen = open === e.name;
          const detailId = `${detailIdBase}-list-${i}`;
          return (
            <li key={e.name} className="px-3 py-2">
              {nameButton(e, detailId)}
              <div className="text-text-secondary">{categoryName(e.category)}</div>
              <div className="text-text-muted tabular-nums">{t.codes(e.category, e.subcategory)}</div>
              {isOpen && <div id={detailId} className="mt-3">{details(e)}</div>}
            </li>
          );
        })}
      </ul>
      <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface-elevated @[36rem]:block" tabIndex={0} role="region" aria-label={t.tableLabel}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-muted">
              <th className="px-4 py-2 font-medium">{t.hevyExercise}</th>
              <th className="px-4 py-2 font-medium">{t.garminCategory}</th>
              <th className="px-4 py-2 text-right font-medium">{t.cat}</th>
              <th className="px-4 py-2 text-right font-medium">{t.sub}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-sm text-text-muted">
                  {t.noMatch(query)}
                </td>
              </tr>
            ) : (
              filtered.map((e, i) => {
                const isOpen = open === e.name;
                const detailId = `${detailIdBase}-${i}`;
                const toggle = () => setOpen(isOpen ? null : e.name);
                return (
                  <Fragment key={e.name}>
                    <tr onClick={toggle} className="cursor-pointer hover:bg-surface-active/40">
                      <td className="px-4 py-2 font-medium text-text">{nameButton(e, detailId)}</td>
                      <td className="px-4 py-2 text-text-secondary">{categoryName(e.category)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-text-muted">{e.category}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-text-muted">{e.subcategory}</td>
                    </tr>
                    {isOpen && (
                      <tr id={detailId} className="bg-surface/60">
                        <td colSpan={4} className="px-4 py-3">
                          {details(e)}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      </div>
    </div>
  );
}
