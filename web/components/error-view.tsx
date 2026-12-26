"use client";

import { useLanguage } from "@/components/language-provider";
import { system } from "@/lib/i18n/system";
import type { Language } from "@/lib/language";

/**
 * What a page that failed to render shows (app/error.tsx, app/global-error.tsx),
 * in place of Next's bare error screen. It never shows the error itself: in
 * production a server error carries only a generic message and a digest, and a
 * client error's message could hold anything, so only the digest is shown,
 * which matches the server log. "Try again" re-fetches and re-renders the page.
 */
export function ErrorView({ error, retry, language }: {
  error: unknown;
  retry: () => void;
  /** Only for app/global-error.tsx, which renders outside the language provider. */
  language?: Language;
}) {
  const provided = useLanguage();
  const t = system[language ?? provided];
  const digest = (error as { digest?: unknown } | null)?.digest;
  return (
    <main className="oui-page max-w-3xl">
      <header className="mb-6">
        <h1 className="oui-title">{t.errorTitle}</h1>
      </header>
      <section role="alert" aria-labelledby="error-heading" className="oui-card flex flex-col items-start gap-3">
        <h2 id="error-heading" className="t-title text-text">{t.errorHeading}</h2>
        <p className="text-sm text-text-secondary">
          {t.errorText}
        </p>
        {typeof digest === "string" && digest && (
          <p className="t-caption text-text-muted">{t.errorReference(digest)}</p>
        )}
        <button type="button" onClick={() => retry()} className="oui-button oui-button-primary">
          {t.retry}
        </button>
      </section>
    </main>
  );
}
