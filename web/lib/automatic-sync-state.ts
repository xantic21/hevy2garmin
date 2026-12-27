/**
 * The one sentence about automatic sync in strict mode, for the dashboard card
 * and the settings page: both say what the server observes, never a saved value.
 */
import { goLiveSteps, type GoLiveState } from "@/lib/go-live-steps";
import { dashboard } from "@/lib/i18n/dashboard";
import type { Language } from "@/lib/language";

export function automaticSyncSentence(observed: GoLiveState | null, language: Language): string {
  const t = dashboard[language];
  if (!observed) return t.automaticUnknown;
  if (!observed.automaticEnabled) return t.automaticOff;
  const open = goLiveSteps(observed, language);
  return open.length ? t.automaticLocked(open.join("; ")) : t.automaticOn;
}
