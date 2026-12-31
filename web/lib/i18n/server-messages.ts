/**
 * German for the English sentences that API routes, lib functions and the
 * engine send back. DISPLAY ONLY: call `serverMessage` in a component, right
 * before a person reads the text. The English text stays the real value: logic
 * compares it (lib/sync-loop.ts classifyError, lib/strict-routes.ts), so a
 * translated string must never be fed back.
 *
 * English returns the input unchanged. German knows exact sentences and
 * anchored patterns (interpolated values are kept as they are, reasons inside a
 * sentence are translated again). An unknown English sentence is shown
 * unchanged and marked as external. server-messages.test.ts reads the source
 * files and fails when one of their sentences has no German here.
 */
import type { Language } from "../language";

export const UNTRANSLATED_MARK = "Meldung auf Englisch: ";

/** Feature names inside "… is disabled in strict in-place mode". */
const FEATURE: Record<string, string> = {
  "Updating this fork from upstream": "Das Aktualisieren dieses Forks aus dem Upstream",
  "Toggling GitHub Actions auto-sync": "Das Umschalten des automatischen Syncs über GitHub Actions",
  "Setting up GitHub Actions sync": "Das Einrichten des Syncs über GitHub Actions",
  "Changing GitHub Actions sync": "Das Ändern des Syncs über GitHub Actions",
  "Dispatching a sync to GitHub Actions": "Das Auslösen eines Syncs über GitHub Actions",
  "Unsync": "Das Aufheben des Syncs",
  "Unsync all": "Das Aufheben aller Syncs",
  "Retrying a legacy pending upload": "Das Wiederholen eines alten ausstehenden Uploads",
  "Abandoning a legacy pending upload": "Das Verwerfen eines alten ausstehenden Uploads",
  "Finalizing a legacy pending upload": "Das Abschließen eines alten ausstehenden Uploads",
  "Unscheduling a routine on Garmin": "Das Entfernen eines Routinen-Termins bei Garmin",
  "Scheduling a routine on Garmin": "Das Planen einer Routine bei Garmin",
  "Syncing a routine to Garmin": "Das Synchronisieren einer Routine mit Garmin",
  "Syncing routines to Garmin": "Das Synchronisieren von Routinen mit Garmin",
  "Removing a routine from Garmin": "Das Entfernen einer Routine von Garmin",
  "Reconciling routine workouts on Garmin": "Das Abgleichen der Routinen-Workouts bei Garmin",
  "Marking a workout synced by hand": "Das manuelle Markieren eines Workouts als synchronisiert",
  "Deleting a Garmin object": "Das Löschen eines Garmin-Objekts",
  "Deleting a Garmin workout": "Das Löschen eines Garmin-Workouts",
  "The legacy upload engine": "Die alte Upload-Engine",
  "This action": "Diese Aktion",
  "Connecting an account": "Das Verbinden eines Kontos",
};
const feature = (name: string) => FEATURE[name] ?? name;

/** Status codes shown where a word is better (reconcile/restore results). */
const STATUS_WORD: Record<string, [en: string, de: string]> = {
  verified: ["verified", "geprüft"],
  not_applied: ["not applied", "nicht angewendet"],
  uncertain: ["uncertain", "unklar"],
  needs_review: ["needs review", "Prüfung erforderlich"],
  aborted: ["aborted, nothing was sent", "abgebrochen, nichts gesendet"],
  refused: ["refused", "abgelehnt"],
  not_open: ["not open", "nicht offen"],
  restored: ["restored", "zurückgeholt"],
  failed: ["failed", "fehlgeschlagen"],
};

/** Evidence verdict: the state the check expected. */
const EXPECTED: Record<string, string> = { merged: "vereint", original: "Original", untouched: "unberührt", review: "Prüfung erforderlich" };

/** Duplicate audit finding kinds. English keeps the code without underscores. */
const FINDING_KIND: Record<string, string> = {
  native_and_upload: "Uhrenaufzeichnung und Upload",
  multiple_uploads: "mehrere Uploads",
  multiple_native: "mehrere Uhrenaufzeichnungen",
  ledger_missing_activity: "Aktivität aus dem Ledger fehlt",
  ledger_shared_activity: "Aktivität im Ledger doppelt belegt",
  binding_ledger_mismatch: "Bindung und Ledger widersprechen sich",
  orphan_upload: "Upload ohne Workout",
};

export const statusWord = (code: string, language: Language): string =>
  Object.hasOwn(STATUS_WORD, code) ? STATUS_WORD[code][language === "de" ? 1 : 0] : code.replace(/_/g, " ");
export const expectedWord = (code: string, language: Language): string => (language === "de" ? (EXPECTED[code] ?? code) : code);
export const findingKind = (code: string, language: Language): string => (language === "de" && Object.hasOwn(FINDING_KIND, code) ? FINDING_KIND[code] : code.replace(/_/g, " "));

const EXACT: Record<string, string> = {
  // the feature names on their own (the argument of strictGuard and its relatives)
  ...FEATURE,

  // browser
  "Failed to fetch": "Der Server war nicht erreichbar.",

  // requests and access
  "Unauthorized": "Nicht angemeldet.",
  "Unauthorized.": "Nicht angemeldet.",
  "Incorrect password": "Falsches Passwort",
  "Invalid JSON body.": "Ungültige Anfrage (kein gültiges JSON).",
  "The body must be JSON (Content-Type: application/json).": "Die Anfrage muss JSON sein (Content-Type: application/json).",
  "Cross-origin request refused.": "Anfrage von einer anderen Herkunft abgelehnt.",
  "Not found.": "Nicht gefunden.",
  "Read-only in demo mode": "Im Demo-Modus nur lesend",
  "sync is disabled in demo mode": "Im Demo-Modus ist der Sync aus",
  "Auth is not configured: set H2G_PASSWORD (or H2G_PASSWORD_HASH) and redeploy": "Die Anmeldung ist nicht eingerichtet: Setze H2G_PASSWORD (oder H2G_PASSWORD_HASH) und deploye neu",
  "Disabled in strict in-place mode.": "Im strikten Modus deaktiviert.",
  "Unauthorized: a live sync requires a session.": "Nicht angemeldet: Ein echter Sync braucht eine Anmeldung.",
  "Unauthorized: a live batch sync requires a session.": "Nicht angemeldet: Ein echter Sammel-Sync braucht eine Anmeldung.",
  "Unauthorized: a live batch sync requires a session or CRON_SECRET.": "Nicht angemeldet: Ein echter Sammel-Sync braucht eine Anmeldung oder CRON_SECRET.",
  "Unauthorized: a live upload requires a session or CRON_SECRET.": "Nicht angemeldet: Ein echter Upload braucht eine Anmeldung oder CRON_SECRET.",
  "Unauthorized: a retry upload requires a session or CRON_SECRET.": "Nicht angemeldet: Ein wiederholter Upload braucht eine Anmeldung oder CRON_SECRET.",
  "Unauthorized: unscheduling requires a session or CRON_SECRET.": "Nicht angemeldet: Einen Termin zu entfernen braucht eine Anmeldung oder CRON_SECRET.",
  "Unauthorized: scheduling requires a session or CRON_SECRET.": "Nicht angemeldet: Das Planen braucht eine Anmeldung oder CRON_SECRET.",
  "Unauthorized: syncing a routine requires a session or CRON_SECRET.": "Nicht angemeldet: Eine Routine zu synchronisieren braucht eine Anmeldung oder CRON_SECRET.",
  "Unauthorized: removing a routine requires a session or CRON_SECRET.": "Nicht angemeldet: Eine Routine zu entfernen braucht eine Anmeldung oder CRON_SECRET.",
  "CRON_SECRET is unset.": "CRON_SECRET ist nicht gesetzt.",
  "Webhook not configured: CRON_SECRET is unset.": "Webhook nicht eingerichtet: CRON_SECRET ist nicht gesetzt.",

  // database and input
  "The database is not answering. Try again later.": "Die Datenbank antwortet nicht. Versuche es später erneut.",
  "DATABASE_URL not configured.": "DATABASE_URL ist nicht eingerichtet.",
  "DATABASE_URL not set": "DATABASE_URL ist nicht gesetzt",
  "DATABASE_URL not set (cannot load Garmin tokens)": "DATABASE_URL ist nicht gesetzt (die Garmin-Tokens können nicht geladen werden)",
  "DATABASE_URL is not configured; cannot store the session.": "DATABASE_URL ist nicht eingerichtet; die Sitzung kann nicht gespeichert werden.",
  "hevyId is required.": "hevyId fehlt.",
  "hevy_name is required.": "hevy_name fehlt.",
  "category must be an integer.": "category muss eine ganze Zahl sein.",
  "subcategory must be an integer.": "subcategory muss eine ganze Zahl sein.",
  "No editable config provided.": "Es wurde keine änderbare Einstellung übergeben.",
  "Failed to save settings.": "Die Optionen konnten nicht gespeichert werden.",
  "Failed to read HR.": "Die Herzfrequenz konnte nicht gelesen werden.",
  "Send confirm=RESET to proceed": "Sende confirm=RESET, um fortzufahren",
  'Send { "action": "read" } or { "action": "keep" }.': 'Sende { "action": "read" } oder { "action": "keep" }.',
  "A scheduleId is required.": "Eine scheduleId fehlt.",
  "A date (YYYY-MM-DD) is required.": "Ein Datum (JJJJ-MM-TT) fehlt.",
  "Recurring needs start_date (YYYY-MM-DD), weekday (0-6), and weeks.": "Wiederholen braucht start_date (JJJJ-MM-TT), weekday (0–6) und weeks.",
  "No valid dates to schedule.": "Keine gültigen Termine zum Planen.",
  "Sync this routine to Garmin before scheduling it.": "Synchronisiere diese Routine mit Garmin, bevor du sie planst.",
  "Routine not found on Hevy.": "Die Routine wurde in Hevy nicht gefunden.",
  "Workout not found on Hevy.": "Das Workout wurde in Hevy nicht gefunden.",
  "No pending operation.": "Kein ausstehender Vorgang.",
  "Explicit confirmation required.": "Eine ausdrückliche Bestätigung fehlt.",
  "Stored workout payload is unavailable.": "Die gespeicherten Workout-Daten sind nicht verfügbar.",
  "Failed to trigger the sync workflow.": "Der Workflow für den Sync konnte nicht gestartet werden.",
  "A sync is already running. Wait for it to finish, or try again in a few minutes.": "Es läuft bereits ein Sync. Warte, bis er fertig ist, oder versuche es in ein paar Minuten erneut.",
  "another sync is running": "ein anderer Sync läuft",
  "This workout has no stored Garmin activity to resync into.": "Zu diesem Workout ist keine Garmin-Aktivität gespeichert, in die erneut synchronisiert werden könnte.",
  "This engine version does not support resync yet. Nothing was changed.": "Diese Engine-Version kann noch nicht erneut synchronisieren. Es wurde nichts geändert.",
  "In strict in-place mode only an untouched workout can be skipped; this one has a pending, synced or bound record.":
    "Im strikten Modus kann nur ein unberührtes Workout übersprungen werden; zu diesem gibt es einen ausstehenden, synchronisierten oder gebundenen Eintrag.",
  "This deployment is not in strict in-place mode.": "Dieses Deployment läuft nicht im strikten Modus.",

  // Hevy, GitHub, Garmin sign-in
  "A Hevy API key is required.": "Ein Hevy-API-Schlüssel fehlt.",
  "That Hevy API key was rejected by Hevy.": "Hevy hat diesen API-Schlüssel abgelehnt.",
  "No Hevy API key available.": "Kein Hevy-API-Schlüssel vorhanden.",
  "No Hevy API key available (arg, HEVY_API_KEY, or platform_credentials).": "Kein Hevy-API-Schlüssel vorhanden. Trage ihn unter Einrichtung ein.",
  "Auto-sync needs a GitHub token. Add one in Settings, then turn auto-sync on.":
    "Der automatische Sync braucht ein GitHub-Token. Trage eines in den Optionen ein und schalte ihn dann ein.",
  "GitHub token not set": "Kein GitHub-Token gesetzt",
  "Not deployed via Vercel (missing repo info)": "Nicht über Vercel deployt (Angaben zum Repository fehlen)",
  "There is no fork update to check here.": "Hier gibt es kein Fork-Update zu prüfen.",
  "Update now works on a Vercel deployment of a fork. Update this server the way you installed it.":
    "„Jetzt aktualisieren“ funktioniert auf einem Vercel-Deployment eines Forks. Aktualisiere diesen Server so, wie du ihn installiert hast.",
  "Save a GitHub token in Settings to update from here.": "Speichere ein GitHub-Token in den Optionen, um von hier aus zu aktualisieren.",
  "The saved GitHub token can't sync your fork. It needs the repo scope, and the workflow scope when the update changes .github/workflows/.":
    "Das gespeicherte GitHub-Token kann deinen Fork nicht synchronisieren. Es braucht den Scope repo und zusätzlich workflow, wenn das Update .github/workflows/ ändert.",
  "GitHub didn't start the update.": "GitHub hat das Update nicht gestartet.",
  "tokens must include di_token, di_refresh_token, and di_client_id.": "tokens muss di_token, di_refresh_token und di_client_id enthalten.",
  "Missing or malformed ticket.": "Das Ticket fehlt oder ist fehlerhaft.",
  "That ticket could not be exchanged.": "Dieses Ticket konnte nicht eingetauscht werden.",
  "Email and password are required.": "E-Mail-Adresse und Passwort fehlen.",
  "A session and verification code are required.": "Sitzung und Bestätigungscode fehlen.",
  "Login succeeded but no DI tokens were returned.": "Die Anmeldung hat geklappt, aber es kamen keine DI-Tokens zurück.",
  "No Garmin sign-in service is configured. Set H2G_DIRECT_GARMIN_LOGIN=1 (self-hosted) or GARMIN_LOGIN_WORKER_URL to your own Worker. Credentials are never sent to a shared third-party service.":
    "Es ist kein Garmin-Anmeldedienst eingerichtet. Setze H2G_DIRECT_GARMIN_LOGIN=1 (selbst gehostet) oder GARMIN_LOGIN_WORKER_URL auf deinen eigenen Worker. Zugangsdaten werden nie an einen geteilten Drittdienst gesendet.",
  "Garmin asked for a captcha, which this sign-in cannot answer. Sign in on Garmin's own page instead.":
    "Garmin verlangt ein Captcha, das diese Anmeldung nicht beantworten kann. Melde dich stattdessen auf Garmins eigener Seite an.",
  "Incorrect Garmin email or password.": "Falsche Garmin-E-Mail-Adresse oder falsches Passwort.",
  "Garmin did not accept that code. Check it and try again, or ask for a new one.": "Garmin hat diesen Code nicht akzeptiert. Prüfe ihn und versuche es erneut, oder fordere einen neuen an.",
  "Garmin is limiting sign-ins for this account. Try again later.": "Garmin begrenzt die Anmeldungen für dieses Konto. Versuche es später erneut.",
  "Garmin sign-in failed.": "Die Garmin-Anmeldung ist fehlgeschlagen.",
  "Garmin returned no profile fields.": "Garmin hat keine Profilangaben geliefert.",
  "Garmin workout listing returned a non-list body; treating as unknown": "Garmin hat statt der Workout-Liste etwas anderes geliefert; wird als unbekannt behandelt",

  // dashboard sync loop (lib/sync-loop.ts)
  "Sign in to sync.": "Melde dich an, um zu synchronisieren.",
  "Sync error.": "Fehler beim Sync.",
  "Another sync is already running.": "Es läuft bereits ein anderer Sync.",
  "All caught up.": "Alles ist auf dem Stand.",
  "Garmin needs upload consent. Enable third-party uploads in your Garmin Connect settings, then retry.":
    "Garmin braucht deine Zustimmung zum Upload. Erlaube in den Einstellungen von Garmin Connect Uploads durch Drittanbieter und versuche es erneut.",
  "Your Hevy API key looks expired. Update it on Setup, then retry.": "Dein Hevy-API-Schlüssel scheint abgelaufen zu sein. Aktualisiere ihn unter „Einrichtung“ und versuche es erneut.",
  "Garmin sign-in expired. Reconnect Garmin on Setup, then retry.": "Die Garmin-Anmeldung ist abgelaufen. Verbinde Garmin unter „Einrichtung“ neu und versuche es erneut.",
  "Sign in to run a sync.": "Melde dich an, um einen Sync zu starten.",
  "Something went wrong during the sync.": "Beim Sync ist etwas schiefgelaufen.",

  // resync row
  "Resync failed.": "Der erneute Sync ist fehlgeschlagen.",
  "Resynced from Hevy.": "Erneut aus Hevy synchronisiert.",
  "This activity is no longer on Garmin, so nothing was changed.": "Diese Aktivität ist nicht mehr bei Garmin, deshalb wurde nichts geändert.",
  "The source workout is unavailable for formatting its weight units.": "Das Ausgangs-Workout ist nicht verfügbar, um seine Gewichtseinheiten zu formatieren.",

  // strict preview
  "the watch activity is not there yet": "die Aktivität von der Uhr ist noch nicht da",
  "it has to wait": "es muss noch warten",
  "it was refused": "es wurde abgelehnt",
  "all writes are stopped; lift the stop first": "alle Schreibvorgänge sind gestoppt; hebe zuerst den Stopp auf",
  "writing is switched off on this server": "das Schreiben ist auf diesem Server abgeschaltet",
  "an earlier write is not verified yet; check it first": "ein früherer Schreibvorgang ist noch nicht geprüft; prüfe ihn zuerst",
  "this sync is still locked; the details name the open step": "dieser Sync ist noch gesperrt; die technischen Angaben nennen den offenen Schritt",
  "the database is not ready for writing; the details say what is missing": "die Datenbank ist noch nicht bereit zum Schreiben; die technischen Angaben nennen, was fehlt",
  "it needs a preview first; preview the workout, then confirm it": "es braucht zuerst eine Vorschau; sieh dir die Vorschau des Workouts an und bestätige sie dann",
  "something changed after the preview, so nothing was written; preview the workout again":
    "seit der Vorschau hat sich etwas geändert, deshalb wurde nichts geschrieben; sieh dir die Vorschau des Workouts noch einmal an",
  "another run may still be working on this workout; try again in a few minutes":
    "ein anderer Lauf arbeitet möglicherweise noch an diesem Workout; versuche es in ein paar Minuten erneut",
  "the workout or its activity changed during the sync, so nothing was written; try again":
    "das Workout oder seine Aktivität hat sich während des Syncs geändert, deshalb wurde nichts geschrieben; versuche es erneut",
  "an old upload of this workout is still open and is never sent from here; check in Garmin Connect whether its activity exists":
    "zu diesem Workout ist noch ein alter Upload offen, der von hier aus nie gesendet wird; prüfe in Garmin Connect, ob es die Aktivität gibt",
  "the sets are on Garmin and verified, the name and description are not; preview the workout again and confirm it":
    "die Sätze sind bei Garmin und geprüft, Name und Beschreibung noch nicht; sieh dir die Vorschau des Workouts noch einmal an und bestätige sie",
  "it is on Garmin and verified, but not recorded here yet; preview the workout again and confirm it":
    "es ist bei Garmin und geprüft, aber hier noch nicht vermerkt; sieh dir die Vorschau des Workouts noch einmal an und bestätige sie",
  "Garmin could not be read; try again later": "Garmin war nicht lesbar; versuche es später erneut",
  "Garmin no longer lists the watch activity of this workout; check it in Garmin Connect":
    "Garmin führt die Aktivität dieses Workouts nicht mehr auf; prüfe sie in Garmin Connect",
  "this workout needs a person": "dieses Workout musst du selbst prüfen",
  "the merge failed": "das Vereinen ist fehlgeschlagen",
  "the result of the write is unknown": "das Ergebnis des Schreibvorgangs ist unbekannt",
  "Garmin could not be read": "Garmin war nicht lesbar",
  "already merged and verified": "bereits vereint und geprüft",
  "nothing to merge": "nichts zu vereinen",
  "no answer from the server": "keine Antwort vom Server",
  "no answer": "keine Antwort",

  // strict routes, app sync
  "time budget of this request spent; the next run continues": "Das Zeitbudget dieser Anfrage ist aufgebraucht; der nächste Lauf macht weiter",
  "H2G_STRICT_STOP is set: live strict writes are stopped for this deployment": "H2G_STRICT_STOP ist gesetzt: Echtes striktes Schreiben ist für dieses Deployment gestoppt",
  "H2G_STRICT_STOP is set: every Garmin write is refused": "H2G_STRICT_STOP ist gesetzt: Jeder Schreibvorgang zu Garmin wird abgelehnt",
  "H2G_STRICT_STOP is set: every Garmin write is refused, restores included": "H2G_STRICT_STOP ist gesetzt: Jeder Schreibvorgang zu Garmin wird abgelehnt, auch das Zurückholen",
  "set a sync start date in Settings first: automatic and batch syncs never sweep the whole history":
    "setze zuerst in den Optionen ein Startdatum für den Sync: automatische und Sammel-Syncs gehen nie den ganzen Verlauf durch",
  "batch sync stays off until the owner enables automatic sync (H2G_STRICT_AUTOMATIC)": "Der Sammel-Sync bleibt aus, bis der Eigentümer den automatischen Sync freischaltet (H2G_STRICT_AUTOMATIC)",
  "a live manual sync names its workout: preview that workout, then confirm it": "ein echter manueller Sync nennt sein Workout: Sieh dir die Vorschau dieses Workouts an und bestätige dann",
  "a live manual sync needs the plan from its preview: preview the workout, then confirm it": "ein echter manueller Sync braucht den Plan aus seiner Vorschau: Sieh dir die Vorschau des Workouts an und bestätige dann",
  "no such journal entry": "diesen Schreibvorgang gibt es nicht",
  "a second way of naming the method": "die Methode wird auf einem zweiten Weg genannt",
  "encoded path separator or path parameter": "kodiertes Trennzeichen oder Zusatz im Pfad",
  "stopped from the dashboard": "von der Übersicht aus gestoppt",
  "confirm must be ENCRYPT": "die Bestätigung muss ENCRYPT lauten",
  "confirm must be UNFREEZE": "die Bestätigung muss UNFREEZE lauten",
  "confirm must be SEED": "die Bestätigung muss SEED lauten",
  "frozen must be true or false": "frozen muss true oder false sein",
  "journalId and a note are required": "journalId und eine Notiz fehlen",
  "journalId and source are required": "journalId und source fehlen",
  "journalId is required": "journalId fehlt",

  // engine: strict sync
  "automatic and batch syncs start only after a first verified manual sync": "Automatische und Sammel-Syncs starten erst nach einem ersten geprüften manuellen Sync",
  "automatic strict sync is off until the owner activates it": "der strikte automatische Sync ist aus, bis der Eigentümer ihn aktiviert",
  "a resync needs an explicit workout id": "ein erneuter Sync braucht eine ausdrückliche Workout-ID",
  "Hevy does not list this workout": "Hevy führt dieses Workout nicht auf",
  "a legacy pending upload exists for this workout; it is quarantined and never replayed": "zu diesem Workout gibt es einen alten ausstehenden Upload; er ist in Quarantäne und wird nie wiederholt",
  "binding needs review": "die Bindung muss geprüft werden",
  "this workout was synced before strict mode (legacy ledger); strict mode does not rewrite it automatically":
    "dieses Workout wurde vor dem strikten Modus synchronisiert (altes Ledger); der strikte Modus schreibt es nicht automatisch neu",
  "no unsynced finished workout": "kein beendetes, noch nicht synchronisiertes Workout",
  "the Hevy workout has not finished yet": "das Hevy-Workout ist noch nicht beendet",
  "workout has no usable interval": "das Workout hat keinen verwendbaren Zeitraum",
  "Garmin returned an unreadable activity listing": "Garmin hat eine unlesbare Aktivitätsliste geliefert",
  "Garmin listing may be truncated; refusing to decide": "die Garmin-Liste ist möglicherweise abgeschnitten; es wird nichts entschieden",
  "the activity is no longer on Garmin": "die Aktivität ist nicht mehr bei Garmin",
  "activity detail does not confirm a native Garmin strength activity": "die Aktivitätsdetails bestätigen keine von Garmin selbst aufgezeichnete Krafttraining-Aktivität",
  "existing exercise sets are unreadable": "die vorhandenen Übungssätze sind unlesbar",
  "description left unchanged: it would exceed Garmin's length limit": "Beschreibung unverändert gelassen: Sie würde Garmins Längengrenze überschreiten",
  "the plan differs from the previewed one (mappings, settings, the Hevy workout or the watch data changed); nothing was written: preview again":
    "der Plan weicht von der Vorschau ab (Zuordnungen, Optionen, das Hevy-Workout oder die Daten der Uhr haben sich geändert); es wurde nichts geschrieben: Sieh dir die Vorschau erneut an",
  "the activity lock lapsed (lease expired or another operation took the activity); nothing more is sent":
    "die Sperre der Aktivität ist erloschen (Frist abgelaufen oder ein anderer Vorgang hat die Aktivität übernommen); es wird nichts weiter gesendet",
  "the activity lock lapsed (lease expired or another operation took the activity); nothing was sent":
    "die Sperre der Aktivität ist erloschen (Frist abgelaufen oder ein anderer Vorgang hat die Aktivität übernommen); es wurde nichts gesendet",
  "the writes were verified but are not recorded yet; a manual sync records them": "die Schreibvorgänge wurden geprüft, sind aber noch nicht vermerkt; ein manueller Sync vermerkt sie",
  "the workout's binding changed after this run read it (a restore or a review happened meanwhile); nothing was written":
    "die Bindung des Workouts hat sich geändert, nachdem dieser Lauf sie gelesen hat (inzwischen wurde etwas zurückgeholt oder geprüft); es wurde nichts geschrieben",
  "the activity changed after this run read it (another operation finished in between); nothing was written; run the sync again":
    "die Aktivität hat sich geändert, nachdem dieser Lauf sie gelesen hat (dazwischen wurde ein anderer Vorgang fertig); es wurde nichts geschrieben; starte den Sync erneut",
  "backup could not be verified; nothing was written": "die Sicherung konnte nicht geprüft werden; es wurde nichts geschrieben",
  "journal could not be advanced; nothing was sent": "der Schreibvorgang konnte nicht fortgeschrieben werden; es wurde nichts gesendet",
  "the writer may still be running; try again after its lease": "der schreibende Vorgang läuft vielleicht noch; versuche es nach Ablauf seiner Sperrfrist erneut",
  "the writer still holds its lease; try again after it finishes or the lease expires": "der schreibende Vorgang hält seine Sperre noch; versuche es erneut, wenn er fertig oder die Frist abgelaufen ist",
  "backup missing or corrupt": "Sicherung fehlt oder ist beschädigt",
  "restore reconciled as verified; review before syncing again": "Zurückholen durch Zurücklesen als geprüft abgeglichen; prüfe vor dem nächsten Sync",
  "read-back mismatch found by reconcile": "Abweichung beim Zurücklesen während des Abgleichs gefunden",
  "a restore must be confirmed explicitly": "das Zurückholen muss ausdrücklich bestätigt werden",
  "backup missing, for another activity, or failed its integrity check": "die Sicherung fehlt, gehört zu einer anderen Aktivität oder hat die Integritätsprüfung nicht bestanden",
  "backup holds no set list to restore": "die Sicherung enthält keine Satzliste zum Zurückholen",
  "Garmin's answer does not identify the activity; nothing was written": "Garmins Antwort weist die Aktivität nicht eindeutig aus; es wurde nichts geschrieben",
  "pre-restore backup could not be verified; nothing was written": "die Sicherung vor dem Zurückholen konnte nicht geprüft werden; es wurde nichts geschrieben",
  "restore journal could not be advanced; nothing was sent": "der Schreibvorgang zum Zurückholen konnte nicht fortgeschrieben werden; es wurde nichts gesendet",
  "intent → put_sent was refused": "der Schritt intent → put_sent wurde abgelehnt",
  "activity lock lapsed before sending": "die Sperre der Aktivität erlosch vor dem Senden",
  "H2G_STRICT_STOP set before sending": "H2G_STRICT_STOP wurde vor dem Senden gesetzt",

  "no reason recorded": "kein Grund vermerkt",
  "stopped by the operator": "manuell gestoppt",
  "stale intent; no request was sent": "veraltete Absicht; es wurde keine Anfrage gesendet",
  "description differs from what was written": "die Beschreibung weicht vom Geschriebenen ab",
  "capability requires a valid activity id": "die Berechtigung braucht eine gültige Aktivitäts-ID",

  // engine: merge policy
  "invalid or unfinished Hevy interval": "ungültiger oder noch nicht beendeter Zeitraum in Hevy",
  "invalid Garmin activity listing": "ungültige Aktivitätsliste von Garmin",
  "unusable native strength activity": "nicht verwendbare Krafttraining-Aktivität der Uhr",
  "native Garmin provenance not established": "die Herkunft aus einer Garmin-Uhr ist nicht belegt",
  "no qualifying original activity": "keine passende ursprüngliche Aktivität",
  "ambiguous activity candidates": "mehrere mögliche Aktivitäten, nicht eindeutig",
  "Invalid original activity ID": "Ungültige ID der ursprünglichen Aktivität",

  // engine: intent
  "Hevy workout has no id": "das Hevy-Workout hat keine ID",
  "Hevy start and end must be explicit UTC instants; no timezone is guessed": "Beginn und Ende in Hevy müssen eindeutige UTC-Zeitpunkte sein; eine Zeitzone wird nicht geraten",
  "Hevy end is not after its start": "das Ende in Hevy liegt nicht nach dem Beginn",
  "Garmin strength sets have no distance; it is kept in the journal and description only": "Garmin-Kraftsätze haben keine Distanz; sie bleibt nur im Protokoll des Schreibvorgangs und in der Beschreibung",
  "set has no reps, weight, duration or distance": "der Satz hat weder Wiederholungen noch Gewicht, Dauer oder Distanz",
  "warm-up set left out by setting": "Aufwärmsatz laut Einstellung weggelassen",
  "workout has no sets to write": "das Workout hat keine Sätze zum Schreiben",

  // engine: firewall
  "request target is not inspectable": "das Ziel der Anfrage lässt sich nicht prüfen",
  "invalid activity id": "ungültige Aktivitäts-ID",
  "write body is not inspectable JSON": "der Inhalt des Schreibzugriffs ist kein prüfbares JSON",
  "Hevy is only read in strict mode": "Hevy wird im strikten Modus nur gelesen",
  "request headers are not inspectable": "die Kopfzeilen der Anfrage lassen sich nicht prüfen",
  "encoded path separator": "kodiertes Trennzeichen im Pfad",
  "Set and rest times cannot be negative.": "Satz- und Pausenzeiten dürfen nicht negativ sein.",
  "Set and rest times cannot be longer than 3600 seconds.": "Satz- und Pausenzeiten dürfen höchstens 3600 Sekunden lang sein.",
  "The sync start date must be text: YYYY-MM-DD, or empty.": "Das Startdatum für den Sync muss ein Text sein: JJJJ-MM-TT oder leer.",
  "body activityId does not match the path": "die activityId im Inhalt passt nicht zum Pfad",
  "writes go only to Garmin's API host over https": "geschrieben wird nur an Garmins API-Adresse und nur über https",
  "the body names another activity": "der Inhalt nennt eine andere Aktivität",

  // engine: duplicate audit
  "several watch recordings overlap as well; decide by hand": "es überschneiden sich außerdem mehrere Uhrenaufzeichnungen; entscheide von Hand",
  "the ledger names none of them; decide by hand": "das Ledger nennt keine davon; entscheide von Hand",
  "strict mode will not merge into either until a person decides; nothing to delete automatically":
    "der strikte Modus vereint mit keiner davon, bis jemand von Hand entscheidet; nichts wird automatisch gelöscht",
  "the activity was deleted or never existed; review the ledger row, do not re-upload automatically":
    "die Aktivität wurde gelöscht oder hat nie existiert; prüfe den Ledger-Eintrag und lade nicht automatisch erneut hoch",
  "only one workout can own an activity; strict mode keeps both out until resolved": "nur ein Workout kann zu einer Aktivität gehören; der strikte Modus lässt beide außen vor, bis das geklärt ist",
  "review both activities before any further write": "prüfe beide Aktivitäten vor jedem weiteren Schreibvorgang",
  "possibly an upload of a workout since deleted in Hevy; informational only": "möglicherweise ein Upload eines inzwischen in Hevy gelöschten Workouts; nur zur Information",
  "uploaded copy of a session the watch recorded": "hochgeladene Kopie einer Einheit, die die Uhr aufgezeichnet hat",
  "second upload of the same workout": "zweiter Upload desselben Workouts",

  // legacy pending uploads (shown on a workout row)
  "replacement equals watch activity; deletion blocked": "die Ersatz-Aktivität ist die Aktivität der Uhr; Löschen blockiert",
  "no upload attempt checkpoint; refusing snapshot adoption": "kein Prüfpunkt für den Upload-Versuch; der Schnappschuss wird nicht übernommen",
  "reconcile: no matching Garmin activity": "Abgleich: keine passende Garmin-Aktivität",
  "rename": "Umbenennen",
  "description": "Beschreibung",
  "delete": "Löschen",

  // configuration
  "synthetic staging must never run as a Vercel production deployment": "synthetisches Staging darf nie als Produktions-Deployment auf Vercel laufen",
  "a preview of this migration candidate runs only as synthetic staging (H2G_STAGING=synthetic)": "eine Vorschau dieses Migrationsstands läuft nur als synthetisches Staging (H2G_STAGING=synthetic)",
  "this deployment is quarantined: its build did not find the owner's GO Deploy comment for its commit":
    "dieses Deployment ist in Quarantäne: Beim Bauen wurde für seinen Commit kein „GO Deploy“-Kommentar des Eigentümers gefunden",
  "this deployment is quarantined: a production deployment needs the owner's go-live cutover (H2G_PRODUCTION_CUTOVER=approved-by-owner)":
    "dieses Deployment ist in Quarantäne: Ein Produktions-Deployment braucht die Umstellung zum Go-live durch den Eigentümer (H2G_PRODUCTION_CUTOVER=approved-by-owner)",
  "this deployment is quarantined: it runs on Vercel, but VERCEL_ENV is neither production nor preview":
    "dieses Deployment ist in Quarantäne: Es läuft auf Vercel, aber VERCEL_ENV ist weder production noch preview",
  "a Vercel build whose VERCEL_ENV is neither production nor preview": "ein Vercel-Build, dessen VERCEL_ENV weder production noch preview ist",
  "synthetic staging never stores a credential": "synthetisches Staging speichert nie Zugangsdaten",

  // set and rest texts (lib/routine-plan.ts)
  "open set": "offener Satz",
  "Exercise": "Übung",
};

type Tr = (text: string) => string;
type Rule = [RegExp, (m: string[], tr: Tr) => string | null];

const SET_MARK: Record<string, string> = { "Warm-up ": "Aufwärmsatz: ", "Drop set ": "Dropsatz: ", "Failure set ": "Satz bis zum Muskelversagen: " };

/** The audit names a workout as "title" (start): German quotation marks around the title. */
const quoted = (label: string) => label.replace(/^"([\s\S]*)"/, "„$1“");

/** A number as German writes it: decimal comma, and a real minus sign. */
const de = (number: string) => number.replace(".", ",").replace(/^-/, "\u2212");

/** One piece of a set text; null when it is not one. */
function setPart(part: string): string | null {
  let m: RegExpExecArray | null;
  if ((m = /^(\d+) to (\d+) reps$/.exec(part))) return `${m[1]} bis ${m[2]} Wdh.`;
  if ((m = /^(\d+(?:\.\d+)?) reps$/.exec(part))) return `${de(m[1])} Wdh.`;
  if (part === "open set") return "offener Satz";
  return (m = /^(-?\d+(?:\.\d+)?)( (?:s|m|kg|lbs))$/.exec(part)) ? `${de(m[1])}${m[2]}` : null;
}

function setLine(text: string): string | null {
  const m = /^(\d+ × )?(Warm-up |Drop set |Failure set )?(.+)$/.exec(text);
  if (!m) return null;
  const parts = m[3].split("\u00a0· ").map(setPart);
  return parts.includes(null) ? null : `${m[1] ?? ""}${m[2] ? SET_MARK[m[2]] : ""}${parts.join("\u00a0· ")}`;
}

/** "5 min 3 sec" and "about 1h 45m": the numbers stay, the words change. */
const wait = (text: string) => text.replace(/\babout\b/, "etwa").replace(/\bsec\b/g, "s");
const stop = (text: string) => text.replace(/\.$/, "");

const RULES: Rule[] = [
  [/^DB unavailable: ([\s\S]*)$/, (m, tr) => `Datenbank nicht verfügbar: ${tr(m[1])}`],
  [/^DB read failed: ([\s\S]*)$/, (m, tr) => `Lesen aus der Datenbank fehlgeschlagen: ${tr(m[1])}`],
  [/^Hevy read failed: ([\s\S]*)$/, (m, tr) => `Lesen aus Hevy fehlgeschlagen: ${tr(m[1])}`],
  [/^Hevy routines unavailable: ([\s\S]*)$/, (m, tr) => `Hevy-Routinen nicht verfügbar: ${tr(m[1])}`],
  [/^Hevy history not read in time \(stopped before page (\d+)\)$/, (m) => `Der Hevy-Verlauf wurde nicht rechtzeitig gelesen (vor Seite ${m[1]} angehalten)`],
  [/^Could not save the key: ([\s\S]*)$/, (m, tr) => `Der Schlüssel konnte nicht gespeichert werden: ${tr(m[1])}`],
  [/^Could not sign out everywhere: ([\s\S]*)$/, (m, tr) => `Die Abmeldung auf allen Geräten ist fehlgeschlagen: ${tr(m[1])}`],
  [/^Garmin profile pull failed: ([\s\S]*)$/, (m, tr) => `Das Garmin-Profil konnte nicht abgerufen werden: ${tr(m[1])}`],
  [/^Too many attempts\. Try again in (.+)\.$/, (m) => `Zu viele Versuche. Versuche es in ${wait(m[1])} erneut.`],
  [/^Garmin is limiting sign-ins for this account\. Try again in (.+)\. Signing in again before then makes the wait longer\.$/, (m) =>
    `Garmin begrenzt die Anmeldungen für dieses Konto. Versuche es in ${wait(m[1])} erneut. Wenn du dich vorher anmeldest, wird die Wartezeit länger.`],
  [/^(.+) is not a date\. Use YYYY-MM-DD, for example (\S+)\.$/, (m) => `${m[1]} ist kein Datum. Verwende JJJJ-MM-TT, zum Beispiel ${m[2]}.`],
  [/^(.+) is not a timezone\. Use an IANA name such as (\S+)\.$/, (m) => `${m[1]} ist keine Zeitzone. Verwende einen IANA-Namen wie ${m[2]}.`],

  // strict mode and staging refusals
  [/^(.+) is disabled in strict in-place mode\. It can create, delete or replay Garmin data outside the verified merge path\.$/, (m) =>
    `${feature(m[1])} ist im strikten Modus deaktiviert. Dabei könnten Garmin-Daten außerhalb des geprüften Wegs zum Vereinen angelegt, gelöscht oder erneut gesendet werden.`],
  [/^(.+) is disabled in strict in-place mode$/, (m) => `${feature(m[1])} ist im strikten Modus deaktiviert`],
  [/^(.+) is disabled in the synthetic staging deployment: it never accepts or stores real credentials\.$/, (m) =>
    `${feature(m[1])} ist im synthetischen Staging deaktiviert: Es nimmt nie echte Zugangsdaten an und speichert keine.`],
  [/^a production deployment runs strict in-place only: unset (.+)$/, (m) => `ein Produktions-Deployment läuft nur im strikten Modus: Entferne ${m[1]}`],
  [/^synthetic staging refuses to run with (.+) set$/, (m) => `synthetisches Staging läuft nicht, solange ${m[1]} gesetzt ist`],
  [/^(Garmin|Hevy) request refused by strict mode firewall: ([\s\S]*)$/, (m, tr) => `${m[1]}-Anfrage von der Firewall des strikten Modus abgelehnt: ${tr(m[2])}`],
  [/^(\S+) (\S+) is not allowed in strict mode$/, (m) => `${m[1]} ${m[2]} ist im strikten Modus nicht erlaubt`],
  [/^activity fields not allowed: (.+)$/, (m) => `nicht erlaubte Aktivitätsfelder: ${m[1]}`],
  [/^(\S+) write outside a capability scope$/, (m) => `Schreibzugriff ${m[1]} ohne erteilte Berechtigung`],
  [/^capability is for activity (\S+), not (\S+)$/, (m) => `die Berechtigung gilt für Aktivität ${m[1]}, nicht für ${m[2]}`],
  [/^(\S+) not granted by capability$/, (m) => `${m[1]} ist durch die Berechtigung nicht erlaubt`],

  // GitHub
  [/^Failed to enable Actions: HTTP (\d+)$/, (m) => `Actions konnten nicht aktiviert werden: HTTP ${m[1]}`],
  [/^Failed to get repo public key: HTTP (\d+)$/, (m) => `Der öffentliche Schlüssel des Repositorys konnte nicht gelesen werden: HTTP ${m[1]}`],
  [/^Failed to set DATABASE_URL secret: HTTP (\d+)$/, (m) => `Das Secret DATABASE_URL konnte nicht gesetzt werden: HTTP ${m[1]}`],
  [/^Auto-sync enabled! Workouts will sync every (\d+) (minutes|hour|hours)\.$/, (m) =>
    `Automatischer Sync aktiviert! Workouts werden alle ${m[1] === "1" && m[2] === "hour" ? "60 Minuten" : `${m[1]} ${m[2] === "minutes" ? "Minuten" : "Stunden"}`} synchronisiert.`],
  [/^Failed to set up auto-sync: ([\s\S]*)$/, (m, tr) => `Der automatische Sync konnte nicht eingerichtet werden: ${tr(m[1])}`],

  // lib/sync-loop.ts, lib/resync-row.ts
  [/^Sync failed \((\d+)\)\.$/, (m) => `Sync fehlgeschlagen (${m[1]}).`],
  [/^Something went wrong during the sync\. ([\s\S]+)$/, (m, tr) => `Beim Sync ist etwas schiefgelaufen. ${tr(m[1])}`],
  [/^Resync did not complete \((.*)\)\.$/, (m) => `Der erneute Sync wurde nicht abgeschlossen (${m[1] === "no status" ? "kein Status" : m[1]}).`],

  // lib/strict-preview.ts
  [/^The preview failed: ([\s\S]*)\.$/, (m, tr) => `Die Vorschau ist fehlgeschlagen: ${stop(tr(m[1]))}.`],
  [/^Nothing to confirm: the preview gave no strict answer(?: \(([\s\S]*)\))?\.$/, (m, tr) => `Nichts zu bestätigen: Die Vorschau hat keine strikte Antwort geliefert${m[1] ? ` (${tr(m[1])})` : ""}.`],
  [/^Nothing to confirm: ([\s\S]*)\.$/, (m, tr) => `Nichts zu bestätigen: ${stop(tr(m[1]))}.`],
  [/^Not merged: ([\s\S]*)\.$/, (m, tr) => `Nicht vereint: ${stop(tr(m[1]))}.`],
  [/^Unclear: ([\s\S]*)\.$/, (m, tr) => `Unklar: ${stop(tr(m[1]))}.`],
  [/^Partly merged: ([\s\S]*)\.$/, (m, tr) => `Teilweise vereint: ${stop(tr(m[1]))}.`],
  [/^Merged, not finished: ([\s\S]*)\.$/, (m, tr) => `Vereint, noch nicht abgeschlossen: ${stop(tr(m[1]))}.`],
  [/^Stopped: ([\s\S]*)\.$/, (m, tr) => `Angehalten: ${stop(tr(m[1]))}.`],
  [/^Merged and verified into Garmin activity (\S+)\.$/, (m) => `Vereint und geprüft in Garmin-Aktivität ${m[1]}.`],
  [/^Would merge (?:(\d+) sets|sets already on Garmin)\u00a0· into Garmin activity (\S+?)(\u00a0· set timing synthesized)?(?:\u00a0· rename to “([\s\S]*)”)?(\u00a0· description updated)?\.$/, (m) =>
    `Würde vereinen: ${[
      m[1] === undefined ? "Sätze bereits bei Garmin" : `${m[1]} ${m[1] === "1" ? "Satz" : "Sätze"}`,
      `in Garmin-Aktivität ${m[2]}`,
      m[3] ? "Satzzeiten berechnet" : null,
      m[4] === undefined ? null : `umbenennen in „${m[4]}“`,
      m[5] ? "Beschreibung aktualisiert" : null,
    ].filter(Boolean).join("\u00a0· ")}.`],

  // lib/strict-routes.ts, lib/strict-sync.ts, app/api/strict
  [/^no actionable workout among the next (\d+)$/, (m) => `unter den nächsten ${m[1]} ist kein bearbeitbares Workout`],
  [/^strict ledger schema is incomplete \((.*)\); live writes stay off$/, (m) => `das strikte Ledger-Schema ist unvollständig (${m[1]}); echtes Schreiben bleibt aus`],
  [/^(\d+) journal entr(?:y is|ies are) still open$/, (m) => `${m[1]} ${m[1] === "1" ? "Schreibvorgang ist" : "Schreibvorgänge sind"} noch offen`],

  // lib/strict-evidence.ts
  [/^a restore was attempted and not applied \(journal (\S+), (\S+)\); the merge is unchanged$/, (m) =>
    `ein Zurückholen wurde versucht und nicht angewendet (Schreibvorgang ${m[1]}, ${m[2]}); das Vereinte ist unverändert`],

  // engine: strict sync
  [/^strict writes are frozen: ([\s\S]*)$/, (m, tr) => `striktes Schreiben ist gesperrt: ${m[1] === "no reason recorded" ? "kein Grund vermerkt" : tr(m[1])}`],
  [/^journal (\S+) \((\S+)\) on activity (\S+) must be reconciled first$/, (m) => `Schreibvorgang ${m[1]} (${statusWord(m[2], "de")}) zu Aktivität ${m[3]} muss zuerst durch Zurücklesen abgeglichen werden`],
  [/^Garmin listing unavailable: ([\s\S]*)$/, (m, tr) => `Garmin-Liste nicht verfügbar: ${tr(m[1])}`],
  [/^Garmin activity unreadable under the lock: ([\s\S]*); nothing was written$/, (m, tr) => `Garmin-Aktivität unter der Sperre nicht lesbar: ${tr(m[1])}; es wurde nichts geschrieben`],
  [/^Garmin activity unreadable: ([\s\S]*)$/, (m, tr) => `Garmin-Aktivität nicht lesbar: ${tr(m[1])}`],
  [/^Hevy workout (\S+) matches the same Garmin activity$/, (m) => `Hevy-Workout ${m[1]} passt zur selben Garmin-Aktivität`],
  [/^activity is already bound to Hevy workout (\S+)$/, (m) => `die Aktivität ist bereits an Hevy-Workout ${m[1]} gebunden`],
  [/^workout is already bound to activity (\S+)$/, (m) => `das Workout ist bereits an Aktivität ${m[1]} gebunden`],
  [/^activity detail lacks required values \((.*)\); nothing to verify against$/, (m) => `den Aktivitätsdetails fehlen nötige Werte (${m[1]}); es gibt nichts, wogegen geprüft werden kann`],
  [/^activity detail lacks required values \((.*)\)$/, (m) => `den Aktivitätsdetails fehlen nötige Werte (${m[1]})`],
  [/^could not lay the sets out: ([\s\S]*)$/, (m, tr) => `die Sätze konnten nicht angeordnet werden: ${tr(m[1])}`],
  [/^binding refused: (\w+)$/, (m) =>
    `Bindung abgelehnt: ${({ hevy_bound_elsewhere: "das Workout ist anderswo gebunden", activity_bound_elsewhere: "die Aktivität ist anderswo gebunden", lease_held: "ein anderer Vorgang hält die Sperre", needs_review: "Prüfung erforderlich" } as Record<string, string>)[m[1]] ?? m[1]}`],
  [/^activity is locked by a (\w+) operation(; nothing was written)?$/, (m) =>
    `die Aktivität ist durch ${({ sync: "einen Sync", restore: "ein Zurückholen", reconcile: "einen Abgleich", concurrent: "einen gleichzeitigen Vorgang" } as Record<string, string>)[m[1]] ?? `einen Vorgang (${m[1]})`} gesperrt${m[2] ? "; es wurde nichts geschrieben" : ""}`],
  [/^activity (\S+) is locked by a (\w+) operation$/, (m, tr) => `Aktivität ${m[1]}: ${tr(`activity is locked by a ${m[2]} operation`)}`],
  [/^activity (\S+) already has a write in flight; only one at a time$/, (m) => `für Aktivität ${m[1]} läuft bereits ein Schreibvorgang; immer nur einer`],
  [/^read-back failed \(([\s\S]*)\); strict writes stay blocked until journal (\S+) is reconciled$/, (m, tr) =>
    `Zurücklesen fehlgeschlagen (${tr(m[1])}); striktes Schreiben bleibt blockiert, bis Schreibvorgang ${m[2]} abgeglichen ist`],
  [/^activity (\S+) is gone after the write$/, (m) => `Aktivität ${m[1]} ist nach dem Schreiben verschwunden`],
  [/^read-back names activity (\S+|\(none\)), not (\S+)$/, (m) => `das Zurücklesen nennt Aktivität ${m[1] === "(none)" ? "(keine)" : m[1]}, nicht ${m[2]}`],
  [/^journal (\S+) changed while its read-back ran; strict writes are frozen for review$/, (m) => `Schreibvorgang ${m[1]} hat sich während des Zurücklesens geändert; striktes Schreiben ist zur Prüfung gesperrt`],
  [/^Garmin no longer lists activity (\S+), which this workout is bound to$/, (m) => `Garmin führt Aktivität ${m[1]} nicht mehr auf, an die dieses Workout gebunden ist`],
  [/^Garmin did not apply the metadata write(?:: ([\s\S]*))?; the name and description are unchanged$/, (m, tr) =>
    `Garmin hat Name und Beschreibung nicht übernommen${m[1] ? `: ${tr(m[1])}` : ""}; sie sind unverändert`],
  [/^Garmin did not apply the (\S+) write(?:: ([\s\S]*))?; the activity is unchanged$/, (m, tr) =>
    `Garmin hat den Schreibvorgang ${m[1]} nicht angewendet${m[2] ? `: ${tr(m[2])}` : ""}; die Aktivität ist unverändert`],
  [/^read-back does not match the (\S+) write; strict writes are frozen until a person reviews journal (\S+)$/, (m) =>
    `das Zurücklesen passt nicht zum Schreibvorgang ${m[1]}; striktes Schreiben ist gesperrt, bis jemand Schreibvorgang ${m[2]} von Hand prüft`],
  [/^read-back mismatch on activity (\S+) \(journal (\S+)\)$/, (m) => `Abweichung beim Zurücklesen an Aktivität ${m[1]} (Schreibvorgang ${m[2]})`],
  [/^journal is (\S+)$/, (m) => `der Schreibvorgang steht auf ${m[1]}`],
  [/^journal moved to (\S+) meanwhile; look again$/, (m) => `der Schreibvorgang steht inzwischen auf ${m[1] === "nothing" ? "nichts" : m[1]}; sieh noch einmal nach`],
  [/^backup for journal (\S+) missing or corrupt$/, (m) => `Sicherung zu Schreibvorgang ${m[1]} fehlt oder ist beschädigt`],
  [/^journal (\S+) changed while its restore was reconciled$/, (m) => `Schreibvorgang ${m[1]} hat sich beim Abgleich seines Zurückholens geändert`],
  [/^restore reconciled as (\w+); review the activity$/, (m) => `Zurückholen abgeglichen: ${statusWord(m[1], "de")}; prüfe die Aktivität`],
  [/^reconciled as (\w+); run a manual sync to finish$/, (m) => `abgeglichen: ${statusWord(m[1], "de")}; starte zum Abschluss einen manuellen Sync`],
  [/^cannot restore from a (\S+) entry; reconcile it first$/, (m) => `aus einem Eintrag im Stand ${m[1] === "missing" ? "fehlend" : m[1]} kann nichts zurückgeholt werden; gleiche ihn zuerst durch Zurücklesen ab`],
  [/^could not read the activity: ([\s\S]*)$/, (m, tr) => `die Aktivität konnte nicht gelesen werden: ${tr(m[1])}`],
  [/^restore journal (\S+) changed during its write$/, (m) => `der Schreibvorgang ${m[1]} zum Zurückholen hat sich während des Schreibens geändert`],
  [/^journal (\S+) changed while it was being restored$/, (m) => `Schreibvorgang ${m[1]} hat sich während des Zurückholens geändert`],
  [/^journal (\S+) changed during the restore; frozen for review$/, (m) => `Schreibvorgang ${m[1]} hat sich während des Zurückholens geändert; zur Prüfung gesperrt`],
  [/^restored to the (original|pre_write) backup by an operator; review before syncing again$/, (m) =>
    `manuell auf ${m[1] === "original" ? "die Original-Sicherung" : "die Sicherung von vor dem Schreiben"} zurückgeholt; prüfe vor dem nächsten Sync`],

  // engine: intent
  [/^exercise (\d+) has no title$/, (m) => `Übung ${m[1]} hat keinen Titel`],
  [/^"([\s\S]*)" has no Garmin mapping; add one on the Mappings page \(strict mode never guesses\)$/, (m) =>
    `„${m[1]}“ hat keine Garmin-Zuordnung; lege eine auf der Seite „Zuordnungen“ an (der strikte Modus rät nie)`],
  [/^"([\s\S]*)" maps to an unknown Garmin category (\S+)$/, (m) => `„${m[1]}“ ist einer unbekannten Garmin-Kategorie ${m[2]} zugeordnet`],
  [/^"([\s\S]*)" is written under (\S+) without a specific exercise name$/, (m) => `„${m[1]}“ wird unter ${m[2]} ohne genauen Übungsnamen geschrieben`],
  [/^set type "(.*)" is not known$/, (m) => `der Satztyp „${m[1]}“ ist unbekannt`],
  [/^reps (.+) is not a whole number 0\.\.(\d+)$/, (m) => `Wiederholungen ${de(m[1])} sind keine ganze Zahl 0..${m[2]}`],
  [/^weight (.+) kg is outside 0\.\.(\d+)$/, (m) => `Gewicht ${de(m[1])} kg liegt außerhalb von 0..${m[2]}`],
  [/^duration (.+) s is invalid$/, (m) => `die Dauer ${de(m[1])} s ist ungültig`],
  [/^distance (.+) m is invalid$/, (m) => `die Distanz ${de(m[1])} m ist ungültig`],
  [/^more than (\d+) sets$/, (m) => `mehr als ${m[1]} Sätze`],

  // engine: duplicate audit
  [/^("[\s\S]*" \(.*?\)): watch recording (.+) and uploaded copy (.+) cover the same session$/, (m) => `${quoted(m[1])}: Uhrenaufzeichnung ${m[2]} und hochgeladene Kopie ${m[3]} decken dieselbe Einheit ab`],
  [/^("[\s\S]*" \(.*?\)): (\d+) uploaded activities cover the same session$/, (m) => `${quoted(m[1])}: ${m[2]} hochgeladene Aktivitäten decken dieselbe Einheit ab`],
  [/^("[\s\S]*" \(.*?\)): (\d+) watch recordings overlap \(watch started twice\?\)$/, (m) => `${quoted(m[1])}: ${m[2]} Uhrenaufzeichnungen überschneiden sich (Uhr zweimal gestartet?)`],
  [/^("[\s\S]*" \(.*?\)): the ledger records activity (\S+), which Garmin no longer lists for that day$/, (m) => `${quoted(m[1])}: Das Ledger nennt Aktivität ${m[2]}, die Garmin für diesen Tag nicht mehr aufführt`],
  [/^keep the watch recording (\S+) \(heart rate, native metrics\); the upload is a cleanup candidate after separate approval and backup$/, (m) =>
    `behalte die Uhrenaufzeichnung ${m[1]} (Herzfrequenz, eigene Messwerte); der Upload ist nach gesonderter Freigabe und Sicherung ein Kandidat zum Bereinigen`],
  [/^keep (\S+), the one the ledger records; the others are cleanup candidates after separate approval$/, (m) =>
    `behalte ${m[1]}, die im Ledger vermerkte; die anderen sind nach gesonderter Freigabe Kandidaten zum Bereinigen`],
  [/^(\d+) workouts are recorded against the same Garmin activity (\S+)$/, (m) => `${m[1]} Workouts sind zur selben Garmin-Aktivität ${m[2]} vermerkt`],
  [/^strict binding names activity (\S+), the dashboard ledger (\S+)$/, (m) => `die strikte Bindung nennt Aktivität ${m[1]}, das Ledger der Übersicht ${m[2]}`],
  [/^uploaded activity (\S+) \(([\s\S]*), (\S+)\) matches no Hevy workout in the window$/, (m) =>
    `die hochgeladene Aktivität ${m[1]} (${m[2] === "unnamed" ? "ohne Namen" : m[2]}, ${m[3]}) passt zu keinem Hevy-Workout im Zeitraum`],
  [/^(\d+) unverified snapshot candidate\(s\)$/, (m) => `${m[1]} ungeprüfte Kandidaten aus dem Schnappschuss`],

  // stored credentials
  [/^(\S+) must be base64 of exactly 32 random bytes$/, (m) => `${m[1]} muss Base64 von genau 32 Zufallsbytes sein`],
  [/^(\S+) must be its own secret, not the same value as (\S+)$/, (m) => `${m[1]} muss ein eigenes Secret sein, nicht derselbe Wert wie ${m[2]}`],
  [/^H2G_CREDENTIALS_KEY is not set; credentials cannot be stored$/, () => "H2G_CREDENTIALS_KEY ist nicht gesetzt; Zugangsdaten können nicht gespeichert werden"],
  [/^H2G_CREDENTIALS_KEY is not set; refusing to store a credential in plaintext$/, () => "H2G_CREDENTIALS_KEY ist nicht gesetzt; Zugangsdaten werden nicht im Klartext gespeichert"],
  [/^H2G_CREDENTIALS_KEY is not set; nothing can be encrypted$/, () => "H2G_CREDENTIALS_KEY ist nicht gesetzt; nichts kann verschlüsselt werden"],
  [/^no key for credential key id (\S+); add it to H2G_CREDENTIALS_KEYS_PREVIOUS$/, (m) => `kein Schlüssel für die Schlüssel-ID ${m[1]}; trage ihn in H2G_CREDENTIALS_KEYS_PREVIOUS ein`],
  [/^credential for (\S+) failed authentication \(wrong key, wrong row or tampered\)$/, (m) => `die Zugangsdaten für ${m[1]} haben die Echtheitsprüfung nicht bestanden (falscher Schlüssel, falsche Zeile oder verändert)`],

  // duplicate-audit title fallback and set texts
  [/^Rest (\d+) s between (round|set)s$/, (m) => `${m[1]} s Pause zwischen den ${m[2] === "round" ? "Runden" : "Sätzen"}`],
  [/^Rest (\d+) s after each (round|set)$/, (m) => `${m[1]} s Pause nach ${m[2] === "round" ? "jeder Runde" : "jedem Satz"}`],
  [/^Rest (\d+) s after the (round|set)$/, (m) => `${m[1]} s Pause nach ${m[2] === "round" ? "der Runde" : "dem Satz"}`],
];

/** The German sentence, or null when this file does not know the text. */
export function germanFor(text: string): string | null {
  if (Object.hasOwn(EXACT, text)) return EXACT[text];
  const tr: Tr = (inner) => serverMessage(inner, "de");
  for (const [pattern, render] of RULES) {
    const m = pattern.exec(text);
    if (m) {
      const out = render(m, tr);
      if (out !== null) return out;
    }
  }
  return setLine(text) ?? joined(text);
}

/** Several reasons in one string ("a; b"): translated only when every part is known. */
function joined(text: string): string | null {
  const parts = text.split("; ");
  // Longest known start first: a reason may itself hold "; ".
  for (let i = parts.length - 1; i > 0; i--) {
    const head = germanFor(parts.slice(0, i).join("; "));
    if (head === null) continue;
    const tail = germanFor(parts.slice(i).join("; "));
    if (tail !== null) return `${head}; ${tail}`;
  }
  return null;
}

/** Text that needs no mark: a name or code (one word), or already German. */
function needsNoMark(text: string): boolean {
  if (!/\s/.test(text.trim()) || !/[A-Za-z]/.test(text)) return true;
  // Quoted names are the user's words and say nothing about the sentence's language.
  const own = text.replace(/"[^"]*"|“[^”]*”/g, "");
  return /[äöüÄÖÜß„]|\b(?:nicht|und|der|das|ist|wurde|wird|kein|keine|mit|für|zu|fehlgeschlagen|Meldung|Anfrage|Netzwerkfehler)\b/.test(own);
}

/** A message from a route, a lib function or the engine, in the viewer's language. */
/** The interface calls a journal entry a write (audit H-29); the engine's own word stays in code and logs. */
function oneName(text: string): string {
  return text.replace(/\bjournal entr(y|ies)\b/gi, (_, end: string) => (end === "y" ? "write" : "writes")).replace(/\bjournal\b/gi, "write");
}

export function serverMessage(text: string, language: Language): string {
  if (!text) return text;
  if (language !== "de") return oneName(text);
  return germanFor(text) ?? (needsNoMark(text) ? text : `${UNTRANSLATED_MARK}${oneName(text)}`);
}
