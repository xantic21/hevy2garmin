"use client";

import { Fragment, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { categoryName } from "@/lib/garmin-categories";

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

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <label className="block text-sm font-semibold text-text">
        Search exercises
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search"
          className="mt-1 w-full max-w-xs font-normal rounded-lg border border-border-input bg-surface px-3 py-2 text-sm text-text focus:border-teal focus:outline-none"
        />
        </label>
        <span className="text-xs text-text-muted tabular-nums">
          {filtered.length} of {entries.length}
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-surface-elevated" tabIndex={0} role="region" aria-label="Exercise mappings">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-muted">
              <th className="px-4 py-2 font-medium">Hevy exercise</th>
              <th className="px-4 py-2 font-medium">Garmin category</th>
              <th className="px-4 py-2 text-right font-medium">Cat</th>
              <th className="px-4 py-2 text-right font-medium">Sub</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-sm text-text-muted">
                  No exercises match “{query}”.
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
                      <td className="px-4 py-2 font-medium text-text">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-controls={isOpen ? detailId : undefined}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            toggle();
                          }}
                          className="cursor-pointer rounded text-left font-medium text-text"
                          data-user-title data-outside-text
                        >
                          {e.name}
                        </button>
                        {e.source === "custom" && (
                          <span className="ml-2 rounded-full bg-teal/15 px-1.5 py-0.5 text-xs font-medium text-teal">
                            custom
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-text-secondary">{categoryName(e.category)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-text-muted">{e.category}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-text-muted">{e.subcategory}</td>
                    </tr>
                    {isOpen && (
                      <tr id={detailId} className="bg-surface/60">
                        <td colSpan={4} className="px-4 py-3">
                          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
                            <div>
                              <dt className="text-text-muted">Hevy name</dt>
                              <dd className="text-text" data-user-title>{e.name}</dd>
                            </div>
                            <div>
                              <dt className="text-text-muted">FIT category</dt>
                              <dd className="text-text">{categoryName(e.category)} ({e.category})</dd>
                            </div>
                            <div>
                              <dt className="text-text-muted">FIT sub-category</dt>
                              <dd className="text-text">{e.subcategory}</dd>
                            </div>
                            <div>
                              <dt className="text-text-muted">Source</dt>
                              <dd className="text-text">{e.source === "custom" ? "Custom" : "Built-in"}</dd>
                            </div>
                          </dl>
                          <p className="mt-2 text-xs text-text-muted">
                            {e.source === "custom"
                              ? "This custom mapping overrides the built-in map for this exact Hevy exercise name."
                              : "Built-in mapping. Add a custom mapping above to override it."}
                          </p>
                          <button
                            type="button"
                            onClick={() => override(e)}
                            className="mt-2 oui-button oui-button-tonal"
                          >
                            {e.source === "custom" ? "Edit" : "Override"}
                          </button>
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
  );
}
