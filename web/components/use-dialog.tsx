"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { strict } from "@/lib/i18n/strict";

/** A date such as 2026-01-01 (with or without its time) stays on one line. */
export function keepDates(text: string): React.ReactNode {
  return text.split(/(\d{4}-\d\d-\d\d(?:T[\d:.]+Z?)?)/).map((part, i) =>
    i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : <Fragment key={i}>{part}</Fragment>,
  );
}

export interface DialogRequest {
  title: string;
  text: string;
  confirmLabel: string;
  /** With a field label the dialog asks for text and returns it. */
  field?: string;
  danger?: boolean;
  /** A name a person or another system wrote: shown on its own line, where it may wrap inside a word if nothing else fits. */
  name?: string;
}

/**
 * The product's own dialog in place of window.confirm and window.prompt. `ask`
 * resolves with the typed text ("" without a field) on confirm, and null on
 * Cancel or Escape. What the text must be stays with the caller.
 */
export function useDialog(): [React.ReactNode, (request: DialogRequest) => Promise<string | null>] {
  const [request, setRequest] = useState<DialogRequest | null>(null);
  const answer = useRef<((value: string | null) => void) | null>(null);

  const ask = useCallback((next: DialogRequest) => {
    answer.current?.(null);
    setRequest(next);
    return new Promise<string | null>((resolve) => {
      answer.current = resolve;
    });
  }, []);

  const close = useCallback((value: string | null) => {
    answer.current?.(value);
    answer.current = null;
    setRequest(null);
  }, []);

  return [request ? <Dialog key={request.title} request={request} onClose={close} /> : null, ask];
}

export function Dialog({ request, onClose }: { request: DialogRequest; onClose: (value: string | null) => void }) {
  const t = strict[useLanguage()];
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState("");

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    // Audit H-23: at large text the focused field sits below; the title stays in view.
    if (dialog) dialog.scrollTop = 0;
    return () => {
      dialog?.close();
      // No scroll: what the answer caused (a message) may just have been brought into view.
      opener?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="oui-dialog"
      aria-labelledby="dialog-title"
      aria-describedby="dialog-text"
      onCancel={(e) => {
        e.preventDefault();
        onClose(null);
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onClose(value);
        }}
      >
        <h2 id="dialog-title" className="t-headline text-text">{request.title}</h2>
        <p id="dialog-text" className="mt-2 whitespace-pre-line break-words text-base text-text-secondary">
          {keepDates(request.text)}
          {request.name && <span className="block" data-outside-text>{request.name}</span>}
        </p>
        {request.field && (
          <label className="mt-4 block text-sm font-semibold text-text">
            {request.field}
            <input
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="mt-1 w-full border border-border-input bg-surface px-3 font-normal text-text"
            />
          </label>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" className="oui-button oui-button-text" onClick={() => onClose(null)}>
            {t.cancel}
          </button>
          <button type="submit" className={`oui-button ${request.danger ? "oui-button-danger" : "oui-button-primary"}`}>
            {request.confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
