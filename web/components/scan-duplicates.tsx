"use client";

import { useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { useLanguage } from "@/components/language-provider";
import { training } from "@/lib/i18n/training";
import { serverMessage } from "@/lib/i18n/server-messages";

/**
 * "Scan for duplicates" maintenance action for the settings page. Posts to
 * /api/scan-duplicates (read-only — it reports, never deletes) and shows the
 * count of tool+watch duplicate Garmin activity pairs from a past sync race.
 */
export function ScanDuplicates() {
  const language = useLanguage();
  const t = training[language];
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function scan() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch(withBasePath("/api/scan-duplicates"), { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; count?: number; error?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      const n = d.count ?? 0;
      setResult(n === 0 ? t.noDuplicates : t.duplicatesFound(n));
    } catch (err) {
      setError(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-surface-elevated p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-text">{t.scanHeading}</h3>
          <p className="mt-0.5 text-xs text-text-muted">
            {t.scanHelp}
          </p>
        </div>
        <button
          type="button"
          onClick={scan}
          disabled={busy}
          className="oui-button oui-button-tonal"
        >
          {busy ? t.scanning : t.scan}
        </button>
      </div>
      {result && <p className="mt-2 text-xs text-text-secondary">{result}</p>}
      {error && (
        <p className="mt-2 text-xs text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
