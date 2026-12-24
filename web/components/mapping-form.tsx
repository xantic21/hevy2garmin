"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { useDialog } from "@/components/use-dialog";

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
      initialSubcategory={editName && sub != null ? sub : "0"}
    />
  );
}

function MappingFields({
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
      setError("Enter the exact Hevy exercise name.");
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
          subcategory: Number.parseInt(subcategory || "0", 10),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? `Request failed (${res.status}).`);
        return;
      }
      setHevyName("");
      setSubcategory("0");
      if (editName) router.replace("/mappings"); // clear the edit param
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {editName && (
        <div className="mb-2 flex items-center gap-2 text-xs text-teal">
          <span>Overriding <span className="font-medium">{editName}</span></span>
          <button
            type="button"
            onClick={() => { setHevyName(""); setSubcategory("0"); setCategory(categories[0]?.id ?? 0); router.replace("/mappings"); }}
            className="underline hover:text-teal/80"
          >
            Clear
          </button>
        </div>
      )}
      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      <div className="sm:min-w-48 sm:flex-1">
        <label className="mb-1 block text-xs text-text-muted" htmlFor="mf-name">
          Hevy exercise name (exact)
        </label>
        <input
          id="mf-name"
          type="text"
          value={hevyName}
          onChange={(e) => setHevyName(e.target.value)}
          placeholder="e.g. Cable Lateral Raise"
          className="w-full rounded-lg border border-border-input bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:border-teal focus:outline-none"
        />
      </div>
      <div>
        <label className="mb-1 block text-xs text-text-muted" htmlFor="mf-cat">
          Garmin category
        </label>
        <select
          id="mf-cat"
          value={category}
          onChange={(e) => setCategory(Number.parseInt(e.target.value, 10))}
          className="w-full rounded-lg border border-border-input bg-surface px-3 py-2 text-sm text-text focus:border-teal focus:outline-none sm:w-48"
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {/* A soft hyphen, shown only where the word has to wrap. */}
              {c.name.replace("Hyperextension", "Hyper\u00adextension")} ({c.id})
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="mb-1 block text-xs text-text-muted" htmlFor="mf-sub">
          Sub ID
        </label>
        <input
          id="mf-sub"
          type="number"
          min={0}
          value={subcategory}
          onChange={(e) => setSubcategory(e.target.value)}
          className="w-full rounded-lg border border-border-input bg-surface px-3 py-2 text-sm text-text focus:border-teal focus:outline-none sm:w-20"
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="oui-button oui-button-primary"
      >
        {busy ? "Saving…" : "Save"}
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

  async function remove() {
    const ok = await ask({ title: "Delete mapping?", text: `Delete custom mapping for "${hevyName}"?`, confirmLabel: "Delete mapping", danger: true });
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
        {busy ? "…" : "Delete"}
      </button>
    </>
  );
}
