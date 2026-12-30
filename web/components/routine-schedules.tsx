"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { useLanguage } from "@/components/language-provider";
import { training } from "@/lib/i18n/training";
import { formatDate } from "@/lib/format-date";
import { serverMessage } from "@/lib/i18n/server-messages";

interface Entry {
  scheduleId: string;
  date: string;
}

/**
 * The scheduled calendar dates for a synced routine, each with an unschedule
 * (×) control that POSTs to /api/routines/[id]/unschedule (removes the Garmin
 * calendar entry + the local record). `readOnly` (strict mode, which refuses
 * that route) lists the dates without the control.
 */
export function RoutineSchedules({
  hevyRoutineId,
  entries,
  readOnly = false,
}: {
  hevyRoutineId: string;
  entries: Entry[];
  readOnly?: boolean;
}) {
  const router = useRouter();
  const language = useLanguage();
  const t = training[language];
  // English keeps the stored YYYY-MM-DD; German reads it as a date.
  const shown = (date: string) => (language === "de" ? formatDate(date, "UTC", "date", date, language) : date);
  const [items, setItems] = useState(entries);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function unschedule(scheduleId: string) {
    setBusy(scheduleId);
    setError(null);
    try {
      const res = await fetch(withBasePath(`/api/routines/${encodeURIComponent(hevyRoutineId)}/unschedule`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleId }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      setItems((x) => x.filter((e) => e.scheduleId !== scheduleId));
      router.refresh();
    } catch (err) {
      setError(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setBusy(null);
    }
  }

  if (items.length === 0) {
    return <span className="text-xs text-text-muted">—</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map((e) => (
        <span
          key={e.scheduleId}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-teal-bg px-2 py-0.5 text-xs font-medium text-on-teal-bg"
        >
          {shown(e.date)}
          {!readOnly && (
            <button
              type="button"
              onClick={() => unschedule(e.scheduleId)}
              disabled={busy !== null}
              title={t.unschedule}
              aria-label={t.unscheduleDate(shown(e.date))}
              className="leading-none text-on-teal-bg transition-colors duration-feedback hover:text-danger disabled:opacity-50"
            >
              ×
            </button>
          )}
        </span>
      ))}
      {error && (
        <span className="text-xs text-danger" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
