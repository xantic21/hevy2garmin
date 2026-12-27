"use client";

import { useState } from "react";
import { ErrorView } from "@/components/error-view";
import { system } from "@/lib/i18n/system";
import { DEFAULT_LANGUAGE, type Language } from "@/lib/language";
import "./globals.css";

/**
 * The root layout itself failed. This replaces the whole document, so it brings
 * its own html, body and styles; without it Next shows its built-in page, which
 * follows the OS colour scheme although this dashboard is light-only.
 */
/** What the failed document said it was written in; the server has no document. */
function documentLanguage(): Language {
  return typeof document !== "undefined" && document.documentElement.lang === "de" ? "de" : DEFAULT_LANGUAGE;
}

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  // Read once, before this page's own <html> takes the place of the failed one.
  const [language] = useState(documentLanguage);
  return (
    <html lang={language}>
      <body className="bg-canvas text-text min-h-screen antialiased">
        <title>{`${system[language].errorTitle} · hevy2garmin`}</title>
        <ErrorView error={error} retry={retry} language={language} />
      </body>
    </html>
  );
}
