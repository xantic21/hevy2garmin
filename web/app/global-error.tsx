"use client";

import { ErrorView } from "@/components/error-view";
import "./globals.css";

/**
 * The root layout itself failed. This replaces the whole document, so it brings
 * its own html, body and styles; without it Next shows its built-in page, which
 * follows the OS colour scheme although this dashboard is light-only.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body className="bg-canvas text-text min-h-screen antialiased">
        <title>Something went wrong · hevy2garmin</title>
        <ErrorView error={error} retry={retry} />
      </body>
    </html>
  );
}
