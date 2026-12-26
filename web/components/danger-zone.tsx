"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { useLanguage } from "@/components/language-provider";
import { settings } from "@/lib/i18n/settings";
import { formatDisplayNumber } from "@/lib/language";
import { serverMessage } from "@/lib/i18n/server-messages";

/**
 * Destructive maintenance actions for the settings page.
 *
 * "Unsync all" clears every terminal synced_workouts row (DB-only — it does NOT
 * delete Garmin activities) so every workout becomes a sync candidate again. It
 * is guarded behind an inline confirmation because it affects all records.
 */
export function DangerZone({ syncedCount }: { syncedCount: number }) {
  const router = useRouter();
  const language = useLanguage();
  const t = settings[language];
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);

  async function unsyncAll() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/unsync-all"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "RESET" }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; count?: number; error?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      setDone(d.count ?? 0);
      setConfirming(false);
      router.refresh();
    } catch (err) {
      setError(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-danger/40 bg-danger/5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-danger">{t.unsyncTitle}</h3>
          <p className="mt-0.5 text-xs text-text-muted">
            {t.unsyncHint(syncedCount, formatDisplayNumber(syncedCount, language))}
          </p>
        </div>
        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={busy || syncedCount === 0}
            title={syncedCount === 0 ? t.nothingSynced : undefined}
            className="oui-button oui-button-danger"
          >
            {t.unsyncAll}
          </button>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={unsyncAll}
              disabled={busy}
              className="oui-button oui-button-danger"
            >
              {busy ? t.clearing : t.confirmUnsync(formatDisplayNumber(syncedCount, language))}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="oui-button oui-button-tonal"
            >
              {t.cancel}
            </button>
          </span>
        )}
      </div>
      {done != null && (
        <p className="mt-2 text-xs text-success">{t.unsynced(done, formatDisplayNumber(done, language))}</p>
      )}
      {error && (
        <p className="mt-2 text-xs text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
