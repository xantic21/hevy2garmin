"use client";

import { ErrorView } from "@/components/error-view";

/** A page that failed to render: a retry, never the error's message or stack. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} />;
}
