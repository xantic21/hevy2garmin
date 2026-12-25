"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";

/**
 * Connect-Hevy form for the setup page. Sends the entered API key to
 * /api/connect-hevy, which validates it against Hevy (read-only) and, only if
 * valid, stores it. The key is never echoed back — on success the field clears.
 */
export function ConnectHevy({ connected }: { connected: boolean }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOkMsg(null);
    const trimmed = key.trim();
    if (!trimmed) {
      setError("Enter your Hevy API key.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(withBasePath("/api/connect-hevy"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: trimmed }),
      });
      const d = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        valid?: boolean;
        workout_count?: number;
        error?: string;
      };
      if (!res.ok || !d.ok) {
        setError(d.error ?? `Request failed (${res.status}).`);
        return;
      }
      setKey("");
      setOkMsg(
        `Connected\u00a0— Hevy reports ${d.workout_count ?? 0} workout${d.workout_count === 1 ? "" : "s"}.`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-xs text-text-muted">
        {connected
          ? "Hevy is connected. Enter a new key to replace it."
          : "Paste your Hevy API key. Find it in the Hevy app under Settings → API."}
      </p>
      <label className="block text-sm font-semibold text-text">
        Hevy API key
        <input
        type="password"
        autoComplete="off"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        className="mt-1 w-full rounded-lg border border-border-input bg-surface px-3 py-2 font-normal text-text focus:border-teal focus:outline-none"
      />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className="oui-button oui-button-primary"
        >
          {busy ? "Validating…" : "Validate & save"}
        </button>
        {okMsg && <span className="text-xs text-success">{okMsg}</span>}
        {error && (
          <span className="text-xs text-danger" role="alert">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}
