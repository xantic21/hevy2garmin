"use client";

import Image from "next/image";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { withBasePath } from "@/lib/base-path";
import { safeNext } from "@/lib/safe-next";
import { useLanguage } from "@/components/language-provider";
import { access } from "@/lib/i18n/access";
import { serverMessage } from "@/lib/i18n/server-messages";

function LoginForm() {
  const language = useLanguage();
  const t = access[language];
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const params = useSearchParams();
  // No ?error= passthrough: nothing in this app sets it, and showing any text a
  // link carries on the sign-in page let a crafted link put its own message there.

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const next = safeNext(params.get("next"));
    try {
      const res = await fetch(withBasePath(`/api/login?next=${encodeURIComponent(next)}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; next?: string; error?: string };
      if (res.ok && data.ok) {
        router.push(safeNext(data.next ?? next));
        router.refresh();
      } else {
        // Server message covers both "Incorrect password" and the rate-limit
        // "Too many attempts. Try again in …" cooldown (HTTP 429).
        setError(data.error ? serverMessage(data.error, language) : t.incorrectPassword);
        setLoading(false);
      }
    } catch {
      setError(t.loginError);
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
      {/* The product name stands above the title: as the title it would not fit
          a narrow screen at large text without being divided. */}
      <p className="mb-1 flex items-center gap-2 text-base font-semibold text-text-secondary">
        <Image src={withBasePath("/icons/pwa-192.png")} alt="" width={40} height={40} unoptimized className="shrink-0 rounded-xl" />
        hevy2garmin
      </p>
      <h1 className="oui-title mb-1">{t.loginTitle}</h1>
      <p className="mb-6 text-sm text-text-secondary">{t.loginIntro}</p>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <label htmlFor="login-password" className="text-sm font-semibold text-text">
          {t.password}
        </label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          data-testid="login-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="rounded-lg border border-border-input bg-surface px-4 py-3 text-text outline-none focus:border-teal"
        />
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          data-testid="login-submit"
          disabled={loading || password.length === 0}
          className="oui-button oui-button-primary"
        >
          {loading ? t.signingIn : t.signIn}
        </button>
      </form>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
