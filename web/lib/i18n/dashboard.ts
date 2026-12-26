/** The dashboard and its panels. Plurals and interpolation are functions; `\u00a0` keeps a number with its unit. */
const en = {
  title: "Sync status",
  intro: "Your Hevy workouts flowing into Garmin Connect.",
  noDatabase: "No database is configured (DATABASE_URL is unset). Showing empty state.",
  connected: "Connected",
  notConnected: "Not connected",
  connectBoth: "Connect Hevy and Garmin to start syncing.",
  garminMissing: (strict: boolean) =>
    `Garmin isn't connected\u00a0— connect it to ${strict ? "merge workouts into your watch activities" : "upload workouts"}.`,
  hevyMissing: "Hevy isn't connected\u00a0— connect it to pull workouts.",
  connectGarmin: "Connect Garmin\u00a0→",
  connectHevy: "Connect Hevy\u00a0→",
  onGarmin: "On Garmin",
  markedSynced: "Marked synced",
  skipped: "Skipped",
  pending: "Pending",
  routinesSynced: "Routines synced",
  syncedThisWeek: "Synced this week",
  routines: "Routines",
  routinesSummary: (synced: string, scheduled: string) => `${synced}\u00a0synced\u00a0· ${scheduled}\u00a0scheduled`,
  manage: "Manage\u00a0→",
  automaticSync: "Automatic sync",
  automaticOn: "Enabled by the owner: scheduled and webhook runs use the strict merge only.",
  automaticOff:
    "Off. Scheduled and webhook runs stay locked until a first manual sync is verified, a sync start date is set and the owner enables them deliberately.",
  recentWorkouts: "Recent workouts",
  all: "All\u00a0→",
  noWorkouts: "No synced workouts yet.",
  untitled: "Untitled workout",
  kcal: (n: string) => `${n}\u00a0kcal`,
  bpmAvg: (n: string) => `${n}\u00a0bpm\u00a0avg`,
  syncLog: "Sync log",
  noRuns: "No sync runs recorded yet.",
  synced: "Synced",
  failed: "Failed",
  when: "When",
  trigger: "Trigger",

  // Shared by the sync controls
  connectFirst: "Connect Hevy and Garmin first",
  cancel: "Cancel",
  requestFailed: (status: number) => `Request failed (${status}).`,

  // Sync one
  runSync: "Run a sync",
  runSyncStrict:
    "Preview shows which watch activity the next workout would merge into. Nothing is written until you choose Sync now, and then only the sets, name and description, each verified.",
  runSyncUpload: "Preview shows what the next sync would do. Nothing is uploaded until you choose Sync now.",
  previewing: "Previewing…",
  preview: "Preview",
  previewFirst: "Preview first: Sync now confirms exactly the previewed workout",
  syncNow: "Sync now",
  syncing: "Syncing…",
  confirmMerge: "Confirm merge",
  confirmUpload: "Confirm upload",
  warnMergeOne:
    "This merges the previewed workout's sets, name and description into its watch activity on Garmin Connect: a real write to that activity, after a verified backup and checked by read-back. Nothing is uploaded or deleted.",
  warnUploadOne:
    "This uploads the next workout to Garmin Connect. It runs the same duplicate-safety checks as the automatic sync, but it is a real upload.",
  decisions: {
    would_upload: "A new Garmin activity would be uploaded",
    already_synced: "Already synced\u00a0— skipped",
    existing_garmin_activity: "Garmin already has this\u00a0— it will be matched, not re-uploaded",
    claim_lost: "Another sync is already handling this workout",
    no_candidates: "Nothing to sync\u00a0— every workout is already handled",
    no_start_time: "The next workout has no start time, so it can't be matched safely",
  } as Record<string, string>,
  duration: (h: number, m: number) => (h === 0 ? `${m}\u00a0min` : `${h}h\u00a0${m}m`),
  exercises: (n: number, shown: string) => `${shown}\u00a0exercises`,
  sets: (n: number, shown: string) => `${shown}\u00a0sets`,
  garminActivity: (id: number, matched: boolean) => `Garmin activity\u00a0${id}${matched ? " (matched existing)" : ""}`,
  leftToConsider: (n: number, shown: string) => `${shown}\u00a0workout${n === 1 ? "" : "s"} left to consider`,

  // Batch
  syncEverything: "Sync everything",
  batchStrict:
    "Preview all counts what would merge. Sync all merges every unsynced workout now, on this server, and stops at the first write that needs review.",
  batchUpload: (onServer: boolean) =>
    `Preview all counts what would sync. Sync all uploads every pending workout${onServer ? " now, on this server" : " (via the scheduled job when deployed)"}.`,
  checking: "Checking…",
  previewAll: "Preview all",
  syncAll: "Sync all",
  starting: "Starting…",
  confirmSyncAll: "Confirm sync all",
  warnMergeAll:
    "This merges every unsynced workout into its watch activity on Garmin Connect, one at a time. Each merge is backed up first and checked by read-back, and the run stops at the first write that needs review. Nothing is uploaded or deleted.",
  warnUploadAll:
    "This syncs every pending workout to Garmin Connect. Each upload runs the same duplicate-safety checks as the automatic sync.",
  nothingToSync: "Nothing to sync\u00a0— every workout is already handled.",
  wouldSync: (n: number, shown: string) => `${shown}\u00a0workout${n === 1 ? "" : "s"} would sync.`,
  dispatched: "Sync triggered. Workouts will appear in a few minutes.",
  batchSummary: (synced: string, skipped: string, deferred: string | null, errors: string | null) =>
    `Synced\u00a0${synced}, skipped\u00a0${skipped}${deferred ? `, deferred\u00a0${deferred}` : ""}${errors ? `, ${errors}\u00a0error(s)` : ""}.`,

  // Live loop
  loopStrict: "Merge every unsynced workout into its watch activity, one at a time, with live progress. Workouts without a watch activity are passed over.",
  loopUpload: "Upload every pending Hevy workout to Garmin, one at a time, with live progress.",
  stop: "Stop",
  syncAllNow: "Sync all now",
  askMergeAll: "Merge every unsynced workout into its watch activity?",
  askUploadAll: "Upload all pending to Garmin?",
  start: "Start",
  pausedAfter: (n: number, shown: string) => `Paused after ${shown}\u00a0workout(s).`,
  networkError: "Network error.",
  progress: "Sync progress",
  onGarminCount: "On Garmin:",
  pendingCount: "Pending:",
  syncedCount: "Synced:",
  skippedCount: "Skipped:",

  // Auto-sync
  autoSync: "Auto-sync",
  interval: (m: number) => {
    if (m < 60) return `${m}\u00a0min`;
    const h = m / 60;
    return h === 1 ? "1\u00a0hour" : h < 24 ? `${h}\u00a0hours` : "1\u00a0day";
  },
  autoSyncOn: (m: number): string => `On\u00a0— new workouts sync every ${en.interval(m)}.`,
  autoSyncOff: "Off\u00a0— sync only when you run it.",
  autoSyncInterval: "Auto-sync interval",
  on: "On",
  serverSchedule: (schedule: string) =>
    `This server syncs ${schedule}, and the Hevy webhook syncs each workout shortly after you finish it. The schedule is part of the server's deployment, not a setting here.`,

  // Update banner
  updateAvailable: (n: number, shown: string) => `Update available: ${shown} new ${n === 1 ? "change" : "changes"} since your version.`,
  rewrittenIntro:
    "An update is available. Your fork was made before this project's history was rewritten, so update it on GitHub: ",
  rewrittenOpenFork: "open your fork",
  andFollow: " and follow ",
  updateSteps: "the update steps",
  updatingReload: "Updating… your dashboard will reload with the new version in about a minute.",
  upToDate: "Your fork is already up to date (a new deployment may still be on its way).",
  cannotMerge: "GitHub can't update your fork automatically. ",
  cannotMergeOpenFork: "Open your fork",
  tokenBeforeRepo: "The saved GitHub token can't sync your fork. It needs the ",
  tokenBeforeWorkflow: " scope, and ",
  tokenBeforePath: " when the update changes ",
  tokenBeforeSettings: ". Replace it in ",
  settings: "Settings",
  updateFailed: "The update didn't start. Try again, or use Sync fork on ",
  yourFork: "your fork",
  updating: "Updating…",
  updateNow: "Update now",
  whatsNew: "See what's new",
  dismiss: "Dismiss",

  // Pipeline diagram
  pipeline: "Pipeline",
  pipelineSubtitle: "— how a workout reaches Garmin",
  pipelineRegion: "Pipeline diagram",
  pipelineDescription:
    "Hevy fetches the workout, exercises are mapped to Garmin FIT categories, a FIT file is generated with heart-rate and calories, and it is uploaded to Garmin. In a loop, Garmin's daily heart-rate is matched to the workout and its calories are computed, feeding back into the FIT.",
  stageFetch: "Fetch your workout",
  stageMap: "Map exercises",
  mappings: (n: string) => `${n}\u00a0mappings`,
  stageFit: "Generate FIT",
  stageFitSub: "sets\u00a0· reps\u00a0· HR\u00a0· calories",
  stageUpload: "Upload activity",
  fetchHr: "Fetch HR data",
  dailyMonitoring: "Daily watch monitoring",
  matchHr: "Match HR & calories",
  fallback: "~90\u00a0bpm fallback",
  legendData: "Workout data",
  legendHr: "Heart-rate enrichment",
  runsWhen: "Runs when HR fusion is on\u00a0— toggle it in ",

  version: (label: string) => `Version: ${label}`,
  unknownVersion: "unknown",
};

const de: typeof en = {
  title: "Sync-Status",
  intro: "Deine Hevy-Workouts auf dem Weg zu Garmin Connect.",
  noDatabase: "Es ist keine Datenbank eingerichtet (DATABASE_URL ist nicht gesetzt). Es wird der leere Zustand angezeigt.",
  connected: "Verbunden",
  notConnected: "Nicht verbunden",
  connectBoth: "Verbinde Hevy und Garmin, um mit der Synchronisierung zu beginnen.",
  garminMissing: (strict) =>
    `Garmin ist nicht verbunden\u00a0– verbinde es, um ${strict ? "Workouts in deine Aktivitäten von der Uhr zusammenzuführen" : "Workouts hochzuladen"}.`,
  hevyMissing: "Hevy ist nicht verbunden\u00a0– verbinde es, um Workouts abzurufen.",
  connectGarmin: "Garmin verbinden\u00a0→",
  connectHevy: "Hevy verbinden\u00a0→",
  onGarmin: "Auf Garmin",
  markedSynced: "Als synchronisiert markiert",
  skipped: "Übersprungen",
  pending: "Ausstehend",
  routinesSynced: "Synchronisierte Routinen",
  syncedThisWeek: "Diese Woche synchronisiert",
  routines: "Routinen",
  routinesSummary: (synced, scheduled) => `${synced}\u00a0synchronisiert\u00a0· ${scheduled}\u00a0geplant`,
  manage: "Verwalten\u00a0→",
  automaticSync: "Automatische Synchronisierung",
  automaticOn: "Vom Inhaber aktiviert: Geplante Läufe und Webhook-Läufe nutzen nur das strikte Zusammenführen.",
  automaticOff:
    "Aus. Geplante Läufe und Webhook-Läufe bleiben gesperrt, bis eine erste manuelle Synchronisierung geprüft wurde, ein Startdatum für die Synchronisierung gesetzt ist und der Inhaber sie bewusst aktiviert.",
  recentWorkouts: "Letzte Workouts",
  all: "Alle\u00a0→",
  noWorkouts: "Noch keine synchronisierten Workouts.",
  untitled: "Workout ohne Titel",
  kcal: (n) => `${n}\u00a0kcal`,
  bpmAvg: (n) => `Ø\u00a0${n}\u00a0bpm`,
  syncLog: "Synchronisierungsprotokoll",
  noRuns: "Noch keine Synchronisierungsläufe aufgezeichnet.",
  synced: "Synchronisiert",
  failed: "Fehlgeschlagen",
  when: "Wann",
  trigger: "Auslöser",

  connectFirst: "Verbinde zuerst Hevy und Garmin",
  cancel: "Abbrechen",
  requestFailed: (status) => `Anfrage fehlgeschlagen (${status}).`,

  runSync: "Synchronisierung starten",
  runSyncStrict:
    "Die Vorschau zeigt, in welche Aktivität von der Uhr das nächste Workout zusammengeführt würde. Geschrieben wird erst, wenn du „Jetzt synchronisieren“ wählst, und dann nur die Sätze, der Name und die Beschreibung, jeweils geprüft.",
  runSyncUpload: "Die Vorschau zeigt, was die nächste Synchronisierung tun würde. Hochgeladen wird erst, wenn du „Jetzt synchronisieren“ wählst.",
  previewing: "Vorschau läuft…",
  preview: "Vorschau",
  previewFirst: "Zuerst die Vorschau: „Jetzt synchronisieren“ bestätigt genau das Workout aus der Vorschau",
  syncNow: "Jetzt synchronisieren",
  syncing: "Synchronisierung läuft…",
  confirmMerge: "Zusammenführen bestätigen",
  confirmUpload: "Hochladen bestätigen",
  warnMergeOne:
    "Dies führt die Sätze, den Namen und die Beschreibung des Workouts aus der Vorschau in seine Aktivität von der Uhr auf Garmin Connect zusammen: ein echter Schreibvorgang an dieser Aktivität, nach einer geprüften Sicherung und kontrolliert durch Zurücklesen. Nichts wird hochgeladen oder gelöscht.",
  warnUploadOne:
    "Dies lädt das nächste Workout zu Garmin Connect hoch. Es laufen dieselben Prüfungen gegen Duplikate wie bei der automatischen Synchronisierung, aber es ist ein echter Upload.",
  decisions: {
    would_upload: "Eine neue Garmin-Aktivität würde hochgeladen",
    already_synced: "Bereits synchronisiert\u00a0– übersprungen",
    existing_garmin_activity: "Garmin hat dieses Workout schon\u00a0– es wird zugeordnet, nicht erneut hochgeladen",
    claim_lost: "Eine andere Synchronisierung bearbeitet dieses Workout bereits",
    no_candidates: "Nichts zu synchronisieren\u00a0– alle Workouts sind bereits erledigt",
    no_start_time: "Das nächste Workout hat keine Startzeit und kann deshalb nicht sicher zugeordnet werden",
  },
  duration: (h, m) => (h === 0 ? `${m}\u00a0Min.` : `${h}\u00a0Std.\u00a0${m}\u00a0Min.`),
  exercises: (n, shown) => `${shown}\u00a0${n === 1 ? "Übung" : "Übungen"}`,
  sets: (n, shown) => `${shown}\u00a0${n === 1 ? "Satz" : "Sätze"}`,
  garminActivity: (id, matched) => `Garmin-Aktivität\u00a0${id}${matched ? " (vorhandene zugeordnet)" : ""}`,
  leftToConsider: (n, shown) => `Noch ${shown}\u00a0${n === 1 ? "Workout" : "Workouts"} zu prüfen`,

  syncEverything: "Alles synchronisieren",
  batchStrict:
    "„Vorschau für alle“ zählt, was zusammengeführt würde. „Alle synchronisieren“ führt jetzt jedes nicht synchronisierte Workout auf diesem Server zusammen und stoppt beim ersten Schreibvorgang, der geprüft werden muss.",
  batchUpload: (onServer) =>
    `„Vorschau für alle“ zählt, was synchronisiert würde. „Alle synchronisieren“ lädt jedes ausstehende Workout ${onServer ? "jetzt auf diesem Server hoch" : "hoch (im Deployment über den geplanten Job)"}.`,
  checking: "Prüfung läuft…",
  previewAll: "Vorschau für alle",
  syncAll: "Alle synchronisieren",
  starting: "Wird gestartet…",
  confirmSyncAll: "Alle synchronisieren bestätigen",
  warnMergeAll:
    "Dies führt jedes nicht synchronisierte Workout nacheinander in seine Aktivität von der Uhr auf Garmin Connect zusammen. Vor jedem Zusammenführen wird eine Sicherung erstellt und durch Zurücklesen geprüft, und der Lauf stoppt beim ersten Schreibvorgang, der geprüft werden muss. Nichts wird hochgeladen oder gelöscht.",
  warnUploadAll:
    "Dies synchronisiert jedes ausstehende Workout zu Garmin Connect. Bei jedem Upload laufen dieselben Prüfungen gegen Duplikate wie bei der automatischen Synchronisierung.",
  nothingToSync: "Nichts zu synchronisieren\u00a0– alle Workouts sind bereits erledigt.",
  wouldSync: (n, shown) => `${shown}\u00a0${n === 1 ? "Workout würde" : "Workouts würden"} synchronisiert.`,
  dispatched: "Synchronisierung ausgelöst. Die Workouts erscheinen in ein paar Minuten.",
  batchSummary: (synced, skipped, deferred, errors) =>
    `Synchronisiert:\u00a0${synced}, übersprungen:\u00a0${skipped}${deferred ? `, zurückgestellt:\u00a0${deferred}` : ""}${errors ? `, Fehler:\u00a0${errors}` : ""}.`,

  loopStrict: "Führt jedes nicht synchronisierte Workout nacheinander in seine Aktivität von der Uhr zusammen, mit Live-Fortschritt. Workouts ohne Aktivität von der Uhr werden übergangen.",
  loopUpload: "Lädt jedes ausstehende Hevy-Workout nacheinander zu Garmin hoch, mit Live-Fortschritt.",
  stop: "Anhalten",
  syncAllNow: "Jetzt alle synchronisieren",
  askMergeAll: "Jedes nicht synchronisierte Workout in seine Aktivität von der Uhr zusammenführen?",
  askUploadAll: "Alle ausstehenden zu Garmin hochladen?",
  start: "Starten",
  pausedAfter: (n, shown) => `Nach ${shown}\u00a0${n === 1 ? "Workout" : "Workouts"} pausiert.`,
  networkError: "Netzwerkfehler.",
  progress: "Fortschritt der Synchronisierung",
  onGarminCount: "Auf Garmin:",
  pendingCount: "Ausstehend:",
  syncedCount: "Synchronisiert:",
  skippedCount: "Übersprungen:",

  autoSync: "Automatische Synchronisierung",
  interval: (m) => {
    if (m < 60) return `${m}\u00a0Min.`;
    const h = m / 60;
    return h === 1 ? "1\u00a0Stunde" : h < 24 ? `${h}\u00a0Stunden` : "1\u00a0Tag";
  },
  autoSyncOn: (m) => {
    const every = m === 60 ? "jede Stunde" : m === 1440 ? "jeden Tag" : `alle ${de.interval(m)}`;
    return `An\u00a0– neue Workouts werden ${every} synchronisiert.`;
  },
  autoSyncOff: "Aus\u00a0– synchronisiert wird nur, wenn du es startest.",
  autoSyncInterval: "Intervall der automatischen Synchronisierung",
  on: "An",
  serverSchedule: (schedule) =>
    `Dieser Server synchronisiert nach dem Zeitplan „${schedule}“, und der Hevy-Webhook synchronisiert jedes Workout kurz nachdem du es beendet hast. Der Zeitplan gehört zum Deployment des Servers und ist hier keine Einstellung.`,

  updateAvailable: (n, shown) => `Update verfügbar: ${shown} ${n === 1 ? "neue Änderung" : "neue Änderungen"} seit deiner Version.`,
  rewrittenIntro:
    "Ein Update ist verfügbar. Dein Fork wurde erstellt, bevor der Verlauf dieses Projekts neu geschrieben wurde. Aktualisiere ihn deshalb auf GitHub: ",
  rewrittenOpenFork: "öffne deinen Fork",
  andFollow: " und folge ",
  updateSteps: "den Update-Schritten",
  updatingReload: "Update läuft… deine Übersicht lädt in etwa einer Minute mit der neuen Version neu.",
  upToDate: "Dein Fork ist bereits aktuell (ein neues Deployment ist vielleicht noch unterwegs).",
  cannotMerge: "GitHub kann deinen Fork nicht automatisch aktualisieren. ",
  cannotMergeOpenFork: "Öffne deinen Fork",
  tokenBeforeRepo: "Der gespeicherte GitHub-Token kann deinen Fork nicht synchronisieren. Er braucht den Scope ",
  tokenBeforeWorkflow: " und zusätzlich ",
  tokenBeforePath: ", wenn das Update ",
  tokenBeforeSettings: " ändert. Ersetze ihn unter ",
  settings: "Einstellungen",
  updateFailed: "Das Update wurde nicht gestartet. Versuche es erneut oder nutze „Sync fork“ auf ",
  yourFork: "deinem Fork",
  updating: "Update läuft…",
  updateNow: "Jetzt aktualisieren",
  whatsNew: "Neuerungen ansehen",
  dismiss: "Ausblenden",

  pipeline: "Ablauf",
  pipelineSubtitle: "– wie ein Workout zu Garmin kommt",
  pipelineRegion: "Ablaufdiagramm",
  pipelineDescription:
    "Hevy ruft das Workout ab, die Übungen werden Garmin-FIT-Kategorien zugeordnet, eine FIT-Datei mit Herzfrequenz und Kalorien wird erzeugt und zu Garmin hochgeladen. In einer Schleife wird die tägliche Herzfrequenz von Garmin dem Workout zugeordnet, die Kalorien werden berechnet und fließen in die FIT-Datei zurück.",
  stageFetch: "Workout abrufen",
  stageMap: "Übungen zuordnen",
  mappings: (n) => `${n}\u00a0Zuordnungen`,
  stageFit: "FIT erzeugen",
  stageFitSub: "Sätze\u00a0· Wdh.\u00a0· HF\u00a0· Kalorien",
  stageUpload: "Aktivität hochladen",
  fetchHr: "HF-Daten abrufen",
  dailyMonitoring: "Tagesmessung der Uhr",
  matchHr: "HF & Kalorien zuordnen",
  fallback: "Ersatzwert ~90\u00a0bpm",
  legendData: "Workout-Daten",
  legendHr: "Ergänzung der Herzfrequenz",
  runsWhen: "Läuft, wenn die HF-Fusion aktiv ist\u00a0– umschalten kannst du sie in den ",

  version: (label) => `Version: ${label}`,
  unknownVersion: "unbekannt",
};

export const dashboard = { en, de };
