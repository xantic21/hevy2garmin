"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { useLanguage } from "@/components/language-provider";
import { access } from "@/lib/i18n/access";
import { serverMessage } from "@/lib/i18n/server-messages";

/**
 * Sessions & Security card for the settings page. "Sign out everywhere" bumps
 * the server-side session epoch (POST /api/logout-all), which revokes every
 * outstanding cookie on all devices, then sends this device to /login. Guarded
 * by an inline confirmation.
 */
export function SessionsCard() {
  const language = useLanguage();
  const t = access[language];
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOutAll() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/logout-all"), { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        setError(d.error ? serverMessage(d.error, language) : t.requestFailed(res.status));
        return;
      }
      router.push("/login");
      router.refresh();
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
          <h3 className="text-sm font-semibold text-text">{t.sessionsTitle}</h3>
          <p className="mt-0.5 text-xs text-text-muted">
            {t.sessionsText}
          </p>
        </div>
        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="oui-button oui-button-tonal"
          >
            {t.signOutEverywhere}
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-text-muted">{t.signOutAllQuestion}</span>
            <button
              type="button"
              onClick={signOutAll}
              disabled={busy}
              className="oui-button oui-button-danger"
            >
              {busy ? t.signingOut : t.confirm}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="oui-button oui-button-text"
            >
              {t.cancel}
            </button>
          </div>
        )}
      </div>
      {error && (
        <p className="mt-2 text-xs text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
