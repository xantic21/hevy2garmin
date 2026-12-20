"use client";

/**
 * What a page that failed to render shows (app/error.tsx, app/global-error.tsx),
 * in place of Next's bare error screen. It never shows the error itself: in
 * production a server error carries only a generic message and a digest, and a
 * client error's message could hold anything, so only the digest is shown,
 * which matches the server log. "Try again" re-fetches and re-renders the page.
 */
export function ErrorView({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return (
    <main className="oui-page max-w-3xl">
      <header className="mb-6">
        <h1 className="oui-title">Something went wrong</h1>
      </header>
      <section role="alert" aria-labelledby="error-heading" className="oui-card flex flex-col items-start gap-3">
        <h2 id="error-heading" className="t-title text-text">This page could not be loaded</h2>
        <p className="text-sm text-text-secondary">
          The database or a connected service may be unavailable for a moment. Nothing was changed. Try again, or come back
          in a few minutes.
        </p>
        {typeof digest === "string" && digest && (
          <p className="t-caption text-text-muted">Reference for the server log: {digest}</p>
        )}
        <button type="button" onClick={() => retry()} className="oui-button oui-button-primary">
          Try again
        </button>
      </section>
    </main>
  );
}
