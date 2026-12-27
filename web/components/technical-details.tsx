import { withIdentifiers } from "@/components/identifiers";

/** Technical text of one entry or message (ids, the engine's own reason), folded away (audit H-09). */
export function TechnicalDetails({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="group/ids t-caption text-text-muted">
      <summary className="flex min-h-12 cursor-pointer items-center gap-1">
        <span aria-hidden="true" className="inline-block size-[1.5em] shrink-0 text-center leading-[1.5em] group-open/ids:rotate-90">▸</span>
        {label}
      </summary>
      <p className="break-words">{children}</p>
    </details>
  );
}

/** A reason from a route or the engine as a sentence of its own: capital first, full stop last. */
export function sentence(text: string): string {
  // A short journal number stays with its word; a long one may take the next line.
  const s = (text.charAt(0).toUpperCase() + text.slice(1)).replace(/\b([Jj]ournal) (?=\d{1,4}\b)/g, "$1\u00a0");
  return /[.!?…]$/.test(s) ? s : `${s}.`;
}

/** The engine's own reason (already in the page's language), folded under the plain sentence that says what happened. */
export function EngineReason({ label, text }: { label: string; text: string }) {
  return (
    <TechnicalDetails label={label}>
      <span data-outside-text>{withIdentifiers(sentence(text))}</span>
    </TechnicalDetails>
  );
}
