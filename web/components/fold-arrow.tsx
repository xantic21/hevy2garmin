/**
 * The arrow in front of something that folds open: drawn, not typed, because the shared font has no
 * such character. The caller turns it (`rotate-90`) once the part is open.
 */
export function FoldArrow({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`inline-block size-[1.25em] shrink-0 ${className}`}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}
