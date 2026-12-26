"use client";

import { Fragment } from "react";
import { useLanguage } from "@/components/language-provider";
import { system } from "@/lib/i18n/system";

/** A setting name such as H2G_STRICT_AUTOMATIC or H2G_DIRECT_GARMIN_LOGIN=1. */
const IDENTIFIER = /\b([A-Z0-9]+(?:_[A-Z0-9]+)+(?:=1)?)/;

/** A value that must not be divided, in its own field: it scrolls if need be. */
export function Identifier({ value }: { value: string }) {
  const t = system[useLanguage()];
  return (
    <code role="region" aria-label={t.valueToCopy} tabIndex={0} className="inline-block max-w-full overflow-x-auto whitespace-nowrap align-bottom">
      {value}
    </code>
  );
}

/**
 * Shows the setting names of a sentence unbroken: each stands in its own field,
 * which takes its own line when it has to and scrolls when even that is too
 * narrow, so it can always be read and copied whole.
 */
export function withIdentifiers(text: string) {
  return text.split(IDENTIFIER).map((part, i) =>
    i % 2 ? (
      <Identifier key={i} value={part} />
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}
