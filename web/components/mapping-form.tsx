"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { GENERIC_SUBCATEGORY } from "@/lib/garmin-categories";
import { useDialog } from "@/components/use-dialog";
import { useLanguage } from "@/components/language-provider";
import { mappings } from "@/lib/i18n/mappings";
import { serverMessage } from "@/lib/i18n/server-messages";

interface CategoryOption {
  id: number;
  name: string;
}

/**
 * Inline add/edit form for a custom exercise mapping. Posts to /api/mapping and
 * refreshes the server-rendered mappings list on success. The category dropdown
 * is seeded from the server (which reads /api/garmin-categories' source map), so
 * this component does no fetching of its own.
 *
 * When the mappings table's Edit/Override button sets ?edit=name&cat=c&sub=s,
 * the form prefills those values so an existing (or built-in) mapping can be
 * overridden in place. Wrapped in Suspense because useSearchParams requires it.
 */
export function MappingForm({ categories }: { categories: CategoryOption[] }) {
  return (
    <Suspense fallback={<MappingFormInner categories={categories} />}>
      <MappingFormInner categories={categories} />
    </Suspense>
  );
}

function MappingFormInner({ categories }: { categories: CategoryOption[] }) {
  const params = useSearchParams();
  const editName = params.get("edit");
  // Prefill from the table's Edit/Override link as INITIAL state, remounting the fields when
  // the link changes (the key), instead of copying the params into state inside an effect.
  const cat = Number.parseInt(params.get("cat") ?? "", 10);
  const sub = params.get("sub");
  return (
    <MappingFields
      key={editName ?? ""}
      categories={categories}
      editName={editName}
      initialCategory={editName && Number.isFinite(cat) ? cat : (categories[0]?.id ?? 0)}
      initialSubcategory={editName && sub != null ? sub : String(GENERIC_SUBCATEGORY)}
    />
  );
}

export function MappingFields({
  categories,
  editName,
  initialCategory,
  initialSubcategory,
}: {
  categories: CategoryOption[];
  editName: string | null;
  initialCategory: number;
  initialSubcategory: string;
}) {
  const router = useRouter();
  const language = useLanguage();
  const t = mappings[language];
  const [hevyName, setHevyName] = useState(editName ?? "");
  const [category, setCategory] = useState(initialCategory);
  const [subcategory, setSubcategory] = useState(initialSubcategory);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const name = hevyName.trim();
    if (!name) {
      setError(t.enterName);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(withBasePath("/api/mapping"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hevy_name: name,
          category,
          subcategory: Number.parseInt(subcategory || String(GENERIC_SUBCATEGORY), 10),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ? serverMessage(data.error, language) : t.requestFailed(res.status));
        return;
      }
      setHevyName("");
      setSubcategory(String(GENERIC_SUBCATEGORY));
      if (editName) router.replace("/mappings"); // clear the edit param
      router.refresh();
    } catch (err) {
      setError(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {editName && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-teal">
          <span className="min-w-0 max-w-full">{t.overriding} <span className="font-medium" data-outside-text>{editName}</span></span>
          <button
            type="button"
            onClick={() => { setHevyName(""); setSubcategory(String(GENERIC_SUBCATEGORY)); setCategory(categories[0]?.id ?? 0); router.replace("/mappings"); }}
            className="underline hover:text-teal/80"
          >
            {t.clear}
          </button>
        </div>
      )}
      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      <div className="sm:min-w-48 sm:flex-1">
        <label className="mb-1 block text-xs text-text-muted" htmlFor="mf-name">
          {t.exactName}
        </label>
        {/* A textarea that grows: a long exercise name stays whole at large text. It holds one line of text. */}
        <textarea
          id="mf-name"
          rows={1}
          value={hevyName}
          data-outside-text
          onChange={(e) => setHevyName(e.target.value.replace(/[\r\n]+/g, " "))}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }}
          aria-describedby="mf-name-hint"
          className="field-sizing-content block min-h-12 w-full resize-none rounded-lg border border-border-input bg-surface px-3 py-3 text-sm text-text placeholder:text-text-muted focus:border-teal focus:outline-none"
        />
      </div>
      {/* Under the whole row on a wide screen, so that the fields stand on one line. */}
      <p id="mf-name-hint" className="-mt-2 text-xs text-text-muted sm:order-last sm:mt-0 sm:w-full">{t.nameExample}</p>
      <div>
        <label className="mb-1 block text-xs text-text-muted" htmlFor="mf-cat">
          {t.garminCategory}
        </label>
        <select
          id="mf-cat"
          value={category}
          onChange={(e) => setCategory(Number.parseInt(e.target.value, 10))}
          className="w-full rounded-lg border border-border-input bg-surface px-3 py-2 text-sm text-text focus:border-teal focus:outline-none sm:w-48"
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.id})
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="mb-1 block text-xs text-text-muted" htmlFor="mf-sub">
          {t.subId}
        </label>
        <input
          id="mf-sub"
          type="number"
          min={0}
          value={subcategory}
          onChange={(e) => setSubcategory(e.target.value)}
          className="w-full rounded-lg border border-border-input bg-surface px-3 py-2 text-sm text-text focus:border-teal focus:outline-none sm:w-[calc(6ch+4rem)]"
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="oui-button oui-button-primary"
      >
        {busy ? t.saving : t.save}
      </button>
        {error && (
          <p className="text-xs text-danger sm:self-center" role="alert">
            {error}
          </p>
        )}
      </form>
    </>
  );
}

/**
 * Delete button for a single custom mapping. Posts to /api/mapping/delete and
 * refreshes the list.
 */
export function DeleteMappingButton({ hevyName }: { hevyName: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [dialog, ask] = useDialog();
  const t = mappings[useLanguage()];

  async function remove() {
    const ok = await ask({ title: t.deleteTitle, text: t.deleteText, name: hevyName.replace(/ ([-–—/·]) /g, "\u00a0$1 "), confirmLabel: t.deleteConfirm, danger: true });
    if (ok === null) return;
    setBusy(true);
    try {
      await fetch(withBasePath("/api/mapping/delete"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hevy_name: hevyName }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {dialog}
      <button type="button" onClick={remove} disabled={busy} className="oui-button oui-button-danger">
        {busy ? "…" : t.delete}
      </button>
    </>
  );
}
