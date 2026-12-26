"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { useLanguage } from "@/components/language-provider";
import { training } from "@/lib/i18n/training";
import { serverMessage } from "@/lib/i18n/server-messages";

/**
 * Remove a synced routine (#733): POSTs to /api/routines/[id]/remove, which
 * deletes its planned workout on Garmin (and with it the calendar entries) and
 * the rows here. Asks first, because the Garmin side cannot be undone.
 */
export function RoutineRemove({ hevyRoutineId, title }: { hevyRoutineId: string; title: string }) {
  const router = useRouter();
  const language = useLanguage();
  const t = training[language];
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath(`/api/routines/${encodeURIComponent(hevyRoutineId)}/remove`), { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      router.refresh();
    } catch (err) {
      setError(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      {!confirming ? (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={busy}
          title={t.removeTitle(title)}
          className="oui-button oui-button-danger"
        >
          {t.remove}
        </button>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="text-xs text-text-muted">{t.deleteOnGarmin}</span>
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="oui-button oui-button-danger"
          >
            {busy ? t.removing : t.remove}
          </button>
          <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="oui-button oui-button-text">
            {t.cancel}
          </button>
        </div>
      )}
      {error && (
        <span className="text-xs text-danger" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
