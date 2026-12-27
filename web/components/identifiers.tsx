import { Fragment } from "react";

/** A setting name such as H2G_STRICT_AUTOMATIC or H2G_DIRECT_GARMIN_LOGIN=1, with the marks that cling to it. */
const IDENTIFIER = /(\(?\b[A-Z0-9]+(?:_[A-Z0-9]+)+(?:=1)?[).,;:!?]*)/;
/** Where a long name or address may go on: after "_", "/", ".", "?" or "=". */
const PIECES = /(?<=[_/.?=])(?![_/.?=).,;:!?]|$)/;

/**
 * A setting name or address that is read or copied. Too long for a narrow line
 * at large text, it wraps between its parts: each part is a box of its own, so
 * no invisible character gets into a copied value and no part is divided.
 */
export function Identifier({ value, className }: { value: string; className?: string }) {
  return (
    <code className={className ? `inline-block max-w-full ${className}` : "inline-block max-w-full"}>
      {value.split(PIECES).map((piece, i) => (
        <span key={i} className="inline-block max-w-full">
          {piece}
        </span>
      ))}
    </code>
  );
}

/** Shows the setting names of a sentence so that they wrap between their parts only. */
export function withIdentifiers(text: string) {
  return text.split(IDENTIFIER).map((part, i) =>
    i % 2 ? (
      <Identifier key={i} value={part} />
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}
