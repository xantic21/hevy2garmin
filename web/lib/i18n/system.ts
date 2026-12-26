/** Texts of the states any page can end in (database down, error, not found) and of shared parts. */
const en = {
  databaseDown:
    "The database is not answering, so this page cannot show your data right now. Nothing is shown rather than an empty account. Try again in a few minutes.",
  errorTitle: "Something went wrong",
  errorHeading: "This page could not be loaded",
  errorText: "The database or a connected service may be unavailable for a moment. Nothing was changed. Try again, or come back in a few minutes.",
  errorReference: (digest: string) => `Reference for the server log: ${digest}`,
  retry: "Try again",
  notFoundTitle: "Page not found",
  notFoundText: "There is no page at this address. Nothing was changed.",
  toDashboard: "Go to the dashboard",
  valueToCopy: "Value to copy",
};

const de: typeof en = {
  databaseDown:
    "Die Datenbank antwortet nicht, deshalb kann diese Seite deine Daten gerade nicht anzeigen. Lieber wird nichts angezeigt als ein leeres Konto. Versuche es in ein paar Minuten erneut.",
  errorTitle: "Etwas ist schiefgelaufen",
  errorHeading: "Diese Seite konnte nicht geladen werden",
  errorText: "Die Datenbank oder ein verbundener Dienst ist möglicherweise kurz nicht erreichbar. Es wurde nichts geändert. Versuche es erneut oder komm in ein paar Minuten wieder.",
  errorReference: (digest) => `Referenz für das Server-Protokoll: ${digest}`,
  retry: "Erneut versuchen",
  notFoundTitle: "Seite nicht gefunden",
  notFoundText: "Unter dieser Adresse gibt es keine Seite. Es wurde nichts geändert.",
  toDashboard: "Zur Übersicht",
  valueToCopy: "Wert zum Kopieren",
};

export const system = { en, de };
