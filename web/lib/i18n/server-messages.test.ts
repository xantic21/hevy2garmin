/**
 * Reads the sources whose sentences reach a person and fails when one has no
 * German in server-messages.ts. A sentence that is not for people goes on the
 * allow-list below, with the reason.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { routinePlan } from "../routine-plan";
import { germanFor, serverMessage, UNTRANSLATED_MARK } from "./server-messages";

const web = path.resolve(__dirname, "../..");
const routes = (readdirSync(path.join(web, "app/api"), { recursive: true }) as string[]).filter((f) => f.endsWith("route.ts")).map((f) => `app/api/${f}`);
const SOURCES = [
  ...routes,
  "proxy.ts",
  ...["sync-loop", "strict-preview", "strict-routes", "strict-ops-route", "strict-mode", "strict-sync", "strict-evidence", "github", "garmin-login-response", "garmin-login-worker", "resync-row", "routine-plan", "db-down", "deploy-quarantine"].map((f) => `lib/${f}.ts`),
  ...["sign-in", "strict-merge-policy", "strict/strict-sync", "strict/firewall", "strict/intent", "strict/duplicate-audit"].map((f) => `../typescript/src/${f}.ts`),
];

const MESSAGE_NAME = /^(reason|error|message|evidence|recommendation|refused|lastError|sendError)$/;

/** True when the literal is the value of a message field, argument or variable. */
function inMessagePosition(node: ts.Node): boolean {
  let child = node;
  let parent = node.parent;
  while (ts.isParenthesizedExpression(parent) || (ts.isConditionalExpression(parent) && parent.condition !== child) || ts.isBinaryExpression(parent)) {
    if (ts.isBinaryExpression(parent) && !["??", "||", "+"].includes(parent.operatorToken.getText())) return false;
    child = parent;
    parent = parent.parent;
  }
  if (ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent)) return MESSAGE_NAME.test(parent.name.getText());
  if (ts.isNewExpression(parent)) return /Error$|Violation$/.test(parent.expression.getText());
  if (ts.isCallExpression(parent)) return parent.expression.getText() === "refuse" || (parent.expression.getText().endsWith("setBindingState") && parent.arguments.indexOf(child as ts.Expression) === 2);
  return false;
}

/** Every literal that reads like a sentence, or sits where a message goes; `${…}` becomes 7. */
function sentences(source: string, fileName = "x.ts"): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    // SQL, imports and types are never shown to anyone.
    if (ts.isTaggedTemplateExpression(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression)) return; // "use client"
    if (ts.isCallExpression(node) && node.expression.getText().startsWith("console.")) return; // server log
    let text: string | null = null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
    else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((s) => `7${s.literal.text}`).join("");
    if (text !== null && /[A-Za-z]/.test(text) && (/[A-Za-z]{2,} [a-z]{2,} /.test(text) || (inMessagePosition(node) && /^[A-Z]| /.test(text)))) out.push(text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true));
  return out;
}

/** Sentences whose interpolated values are words, not numbers: the values they really take. */
const AUDIT_LABEL = '"Push" (2026-09-01T17:00:00Z)';
const SAMPLES: Record<string, string[]> = {
  "Rest 7 s after each 7": ["Rest 90 s after each set", "Rest 90 s after each round"],
  "Rest 7 s after the 7": ["Rest 90 s after the set", "Rest 90 s after the round"],
  "Drop set ": ["Drop set 8 reps"],
  "Failure set ": ["2 × Failure set open set"],
  "7; the writes were verified but are not recorded yet; a manual sync records them": [
    "the activity lock lapsed (lease expired or another operation took the activity); nothing more is sent; the writes were verified but are not recorded yet; a manual sync records them",
  ],
  "Garmin did not apply the 7 write7; the activity is unchanged": [
    "Garmin did not apply the restore write; the activity is unchanged",
    "Garmin did not apply the exercise_sets write: Invalid JSON body.; the activity is unchanged",
  ],
  "Garmin did not apply the metadata write7; the name and description are unchanged": [
    "Garmin did not apply the metadata write; the name and description are unchanged",
    "Garmin did not apply the metadata write: Invalid JSON body.; the name and description are unchanged",
  ],
  "7: watch recording 7 and uploaded copy 7 cover the same session": [`${AUDIT_LABEL}: watch recording 1 and uploaded copy 2, 3 cover the same session`],
  "7: 7 uploaded activities cover the same session": [`${AUDIT_LABEL}: 2 uploaded activities cover the same session`],
  "7: 7 watch recordings overlap (watch started twice?)": [`${AUDIT_LABEL}: 2 watch recordings overlap (watch started twice?)`],
  "7: the ledger records activity 7, which Garmin no longer lists for that day": [`${AUDIT_LABEL}: the ledger records activity 5, which Garmin no longer lists for that day`],
  "7 journal entr7 still open": ["1 journal entry is still open", "2 journal entries are still open"],
  "a restore was attempted and not applied (journal 7, 7); the merge is unchanged": ["a restore was attempted and not applied (journal 12, aborted); the merge is unchanged"],
  "activity is locked by a 7 operation; nothing was written": ["activity is locked by a sync operation; nothing was written", "activity is locked by a restore operation; nothing was written"],
  "activity 7 is locked by a 7 operation": ["activity 7 is locked by a reconcile operation"],
  "restored to the 7 backup by an operator; review before syncing again": [
    "restored to the original backup by an operator; review before syncing again",
    "restored to the pre_write backup by an operator; review before syncing again",
  ],
  "Auto-sync enabled! Workouts will sync every 7.": ["Auto-sync enabled! Workouts will sync every 2 hours.", "Auto-sync enabled! Workouts will sync every 30 minutes."],
  "7 is disabled in strict in-place mode. It can create, delete or replay Garmin data outside the verified merge path.": [
    "Unsync is disabled in strict in-place mode. It can create, delete or replay Garmin data outside the verified merge path.",
  ],
  "Would merge 7.": ["Would merge 3 sets\u00a0· into Garmin activity 7\u00a0· set timing synthesized\u00a0· rename to “Push”\u00a0· description updated.", "Would merge sets already on Garmin\u00a0· into Garmin activity 7."],
  "Garmin is limiting sign-ins for this account. Try again in 7. Signing in again before then makes the wait longer.": [
    "Garmin is limiting sign-ins for this account. Try again in about 1h 45m. Signing in again before then makes the wait longer.",
  ],
};

/** Literals that no person reads on the dashboard. */
const part = "a part of the preview sentence; the whole sentence is checked with the sample of 'Would merge 7.'";
const github = "written into the GitHub workflow or commit, not shown on the dashboard";
const ALLOWED: Record<string, string> = {
  "no auth secret": "thrown and caught inside proxy.ts",
  "sets already on Garmin": part,
  "into Garmin activity 7": part,
  "set timing synthesized": part,
  "rename to “7”": part,
  "nothing to do": "a sync log outcome code; lib/status-labels.ts words the sync log",
  '        run: pip install ".[cloud]"\n': github,
  "feat: auto-sync every 7": github,
  "disable auto-sync": github,
};

const missing = (texts: string[]) => texts.filter((t) => !(t in ALLOWED) && !(SAMPLES[t] ?? [t]).every((s) => germanFor(s) !== null));

describe("server messages", () => {
  const found = SOURCES.flatMap((file) => sentences(readFileSync(path.join(web, file), "utf8"), file));

  it("has German for every sentence in the sources", () => {
    expect(found.length).toBeGreaterThan(150);
    expect([...new Set(missing(found))]).toEqual([]);
  });

  it("has no stale allow-list or sample entry", () => {
    expect([...Object.keys(ALLOWED), ...Object.keys(SAMPLES)].filter((k) => !found.includes(k))).toEqual([]);
  });

  it("negative control: a new sentence in a source is reported", () => {
    const added = 'const x = { reason: "the moon is full today" }; const y = () => refuse(`activity ${id} is shy`); throw new Error("Nope");';
    expect(missing(sentences(added))).toEqual(["the moon is full today", "activity 7 is shy", "Nope"]);
  });

  it("has German for every set and rest text of a routine plan", () => {
    const set = (extra: object) => ({ type: "normal", reps: null, weight_kg: null, duration_seconds: null, ...extra });
    const exercise = (superset_id: number | null, sets: object[]) => ({ title: "X", superset_id, rest_seconds: 90, sets });
    const marks = ["warmup", "dropset", "failure"].map((type) => set({ type, reps: 5 }));
    const targets = [set({ reps: 8, weight_kg: 40.5 }), set({ rep_range: { start: 8, end: 12 } }), set({ duration_seconds: 30, distance_meters: 400 }), set({})];
    const routines = [
      [exercise(null, [...marks, ...targets]), exercise(null, targets), exercise(null, [set({ reps: 1 })]), exercise(null, targets)],
      [exercise(1, targets), exercise(1, targets), exercise(null, targets)],
      [exercise(1, targets), exercise(1, targets)],
    ];
    const texts = (["kg", "lb"] as const).flatMap((unit) =>
      routines.flatMap((exercises) => routinePlan({ exercises } as never, unit).flatMap((u) => [u.rest, ...u.exercises.flatMap((e) => e.sets)])),
    );
    const shown = texts.filter((t): t is string => t !== null);
    expect(shown.length).toBeGreaterThan(30);
    expect(shown.filter((t) => germanFor(t) === null)).toEqual([]);
    expect(shown.map((t) => germanFor(t)!).filter((t) => /\breps\b|\bRest\b|open set|Warm-up|Drop set|Failure/.test(t))).toEqual([]);
  });

  it("leaves English untouched and marks only unknown English", () => {
    expect(serverMessage("Invalid JSON body.", "en")).toBe("Invalid JSON body.");
    expect(serverMessage("connectapi returned an odd thing", "de")).toBe(`${UNTRANSLATED_MARK}connectapi returned an odd thing`);
    for (const own of ["Die Anfrage ist fehlgeschlagen.", "lease_held", "H2G_STRICT_STOP"]) expect(serverMessage(own, "de")).toBe(own);
  });

  it("marks an English error that holds a word German also has", () => {
    expect(serverMessage("the worker did die in the middle", "de")).toBe(`${UNTRANSLATED_MARK}the worker did die in the middle`);
  });

  it("translates the parts of composed sentences and keeps the values", () => {
    expect(serverMessage("Not merged: Garmin listing unavailable: DB unavailable: odd driver words here.", "de")).toBe(
      `Nicht vereint: Garmin-Liste nicht verfügbar: Datenbank nicht verfügbar: ${UNTRANSLATED_MARK}odd driver words here.`,
    );
    expect(serverMessage('Hevy start and end must be explicit UTC instants; no timezone is guessed; set type "x" is not known', "de")).toBe(
      'Beginn und Ende in Hevy müssen eindeutige UTC-Zeitpunkte sein; eine Zeitzone wird nicht geraten; der Satztyp „x“ ist unbekannt',
    );
    expect(serverMessage("journal 5 (uncertain) on activity 42 must be reconciled first", "de")).toBe(
      "Schreibvorgang 5 (unklar) zu Aktivität 42 muss zuerst durch Zurücklesen abgeglichen werden",
    );
    expect(serverMessage("3 × Warm-up 8 to 12 reps\u00a0· 40.5 kg", "de")).toBe("3 × Aufwärmsatz: 8 bis 12 Wdh.\u00a0· 40,5 kg");
    expect(serverMessage("Nothing to confirm: the watch activity is not there yet.", "de")).toBe("Nichts zu bestätigen: die Aktivität von der Uhr ist noch nicht da.");
  });
});
