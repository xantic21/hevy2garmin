/** What still holds "Sync all" and automatic runs back. Here, not in the panel, so server pages can call it. */
import { strict } from "@/lib/i18n/strict";
import { DEFAULT_LANGUAGE, type Language } from "@/lib/language";

export interface GoLiveState {
  firstSyncVerified?: boolean;
  syncStartDate?: string | null;
  automaticEnabled: boolean;
}

/** In go-live order. Pure; exported for tests. */
export function goLiveSteps(s: GoLiveState, language: Language = DEFAULT_LANGUAGE): string[] {
  const t = strict[language];
  const steps: string[] = [];
  if (!s.firstSyncVerified) steps.push(t.stepFirstSync);
  if (!s.syncStartDate) steps.push(t.stepStartDate);
  if (!s.automaticEnabled) steps.push(t.stepAutomaticFlag);
  return steps;
}
