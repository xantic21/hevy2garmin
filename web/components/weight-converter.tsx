"use client";
import { useState } from "react";
import { convertWeightEntry, type WeightUnit } from "@/lib/weight-units";
import { useLanguage } from "@/components/language-provider";
import { settings } from "@/lib/i18n/settings";

export function WeightConverter() {
  const [entry, setEntry] = useState<{ value: string; unit: WeightUnit }>({ value: "100", unit: "lb" });
  const t = settings[useLanguage()];
  return (
    <div className="mt-6 rounded-xl border border-border bg-surface-elevated p-4">
      <h3 className="text-sm font-semibold text-text">{t.converter}</h3>
      <p className="mt-1 text-xs text-text-muted">{t.converterHint}</p>
      <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-3">
        {(["lb", "kg"] as const).map((unit) => (
          <label key={unit} className="block text-xs text-text-muted">
            {unit === "lb" ? t.pounds : t.kilograms}
            <input aria-label={unit === "lb" ? t.poundsToConvert : t.kilogramsToConvert} type="text" inputMode="decimal" autoComplete="off" value={convertWeightEntry(entry, unit)} onChange={(e) => setEntry({ value: e.target.value, unit })} className="w-full rounded-lg border border-border-input bg-surface px-3 py-2 text-sm text-text focus:border-teal focus:outline-none" />
          </label>
        ))}
      </div>
    </div>
  );
}
