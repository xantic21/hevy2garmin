"""Negative controls for the strict review round 2 findings (mutation checks).

Each entry breaks one safeguard on purpose, runs the tests that must notice,
and restores the file. A mutation that SURVIVES means a safeguard no test
proves. Synthetic data only; needs TEST_DATABASE_URL (a Postgres it may create
scratch databases on) for the database-backed checks.

    TEST_DATABASE_URL=postgres://... python3 tools/maintenance/strict_mutations.py [prefix ...]

Results: docs/STRICT_REAUDIT_ROUND2.md. R1e is an equivalent mutant (a redundant
dashboard check above the engine's own, which R1b proves). The gate F and
Windows launcher controls (G01–G25, G27, G28, G30, G31, G34–G37, W01–W09) were
removed with the code they targeted when the owner retired gate F (28.11.2026);
G26, G29, G32 and G33 guard code that stays and remain.
"""

import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ENV = dict(os.environ)

ENG = ("typescript", ["npx", "vitest", "run", "tests/strict"])
PY_CONFIG = (
    ".",
    [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests/test_config.py"],
)


def web(*files, project="strict"):
    return ("web", ["npx", "vitest", "run", "--project", project, *files])


M = [
    (
        "V01 a lost restore answer is trusted without comparing the sets",
        "typescript/src/strict/strict-sync.ts",
        "        if (compareSetSequences(setsPayload, now, { activityId, absentMeansNull: true }).length) return false;\n",
        "",
        ENG,
    ),
    (
        "V02 a lost restore answer writes on although the lock lapsed",
        "typescript/src/strict/strict-sync.ts",
        "        return !strictHardStopActive() && Boolean(await fenced());",
        "        return !strictHardStopActive();",
        ENG,
    ),
    (
        "V03 a lost restore answer writes on although H2G_STRICT_STOP was set",
        "typescript/src/strict/strict-sync.ts",
        "        return !strictHardStopActive() && Boolean(await fenced());",
        "        return Boolean(await fenced());",
        ENG,
    ),
    (
        "V04 an explicit refusal of the restore counts as a lost answer",
        "typescript/src/strict/strict-sync.ts",
        "      if (status >= 400 && status < 500 && status !== 408) return false;\n",
        "",
        ENG,
    ),
    # finding 1: hard stop
    (
        "R1a firewall ignores H2G_STRICT_STOP",
        "typescript/src/strict/firewall.ts",
        'if (strictHardStopActive()) return block(input, init, "H2G_STRICT_STOP is set: every Garmin write is refused");',
        "",
        ENG,
    ),
    (
        "R1b engine restore ignores H2G_STRICT_STOP",
        "typescript/src/strict/strict-sync.ts",
        'if (strictHardStopActive()) return refuse("H2G_STRICT_STOP is set: every Garmin write is refused, restores included");',
        "",
        ENG,
    ),
    (
        "R1c engine write path ignores H2G_STRICT_STOP set during the run",
        "typescript/src/strict/strict-sync.ts",
        '  if (strictHardStopActive()) return { status: "blocked", code: "server_stop", reason: "H2G_STRICT_STOP is set: every Garmin write is refused", journalId: null, sent: false };',
        "",
        ENG,
    ),
    (
        "R1d DB freeze also blocks restore",
        "typescript/src/strict/strict-sync.ts",
        "  const first = await ledger.getJournal(input.journalId);\n  if (!first)",
        '  if ((await ledger.getControl()).frozen) return refuse("frozen");\n  const first = await ledger.getJournal(input.journalId);\n  if (!first)',
        ENG,
    ),
    (
        "R1e web restore ignores H2G_STRICT_STOP (engine and firewall still refuse)",
        "web/lib/strict-sync.ts",
        '  if (strictEnvStop()) {\n    return { status: "refused" as const',
        '  if (false) {\n    return { status: "refused" as const',
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "R1f web live sync ignores H2G_STRICT_STOP (engine still blocks the write)",
        "web/lib/strict-sync.ts",
        "  if (!o.dryRun && strictEnvStop()) {",
        "  if (false) {",
        web("lib/staging.db.strict.test.ts"),
    ),
    # finding 2: exclusive recovery
    (
        "R2a memory lock admits every caller",
        "typescript/src/strict/ledger.ts",
        "if (held && held.owner !== owner && Date.parse(held.leaseUntil) > now.getTime()) return { ok: false, heldBy: clone(held) };",
        "",
        ENG,
    ),
    (
        "R2b Postgres lock ignores a live lease",
        "web/lib/strict-ledger-store.ts",
        "WHERE strict_activity_locks.lease_until <= ${now} OR strict_activity_locks.owner = EXCLUDED.owner",
        "WHERE true",
        web(
            "lib/strict-ledger-store.db.test.ts",
            "lib/strict-e2e.db.strict.test.ts",
            project="upstream",
        ),
    ),
    (
        "R2c no in-flight unique index",
        "web/lib/schema.ts",
        "`CREATE UNIQUE INDEX IF NOT EXISTS strict_journal_one_in_flight ON strict_journal (garmin_activity_id)\n     WHERE phase IN ('intent', 'put_sent', 'put_acknowledged', 'uncertain')`,",
        "`SELECT 1`,",
        web("lib/strict-ledger-store.db.test.ts", project="upstream"),
    ),
    (
        "R2d restore sends although intent→put_sent was refused",
        "typescript/src/strict/strict-sync.ts",
        '    if (!(await ledger.advanceJournal(restoreEntry.id, ["intent"], "put_sent"))) {',
        '    if (!(await ledger.advanceJournal(restoreEntry.id, ["intent"], "put_sent")) && false) {',
        ENG,
    ),
    (
        "R2e reconcile takes no activity lock",
        "typescript/src/strict/strict-sync.ts",
        '  if (!lock.ok) {\n    return { status: "refused", reason: `activity is locked by a ${lock.heldBy?.purpose ?? "concurrent"} operation`, journalId, writes: 0 };',
        '  if (false) {\n    return { status: "refused", reason: `activity is locked by a ${lock.heldBy?.purpose ?? "concurrent"} operation`, journalId, writes: 0 };',
        ENG,
    ),
    (
        "R2f restore takes no activity lock",
        "typescript/src/strict/strict-sync.ts",
        '  if (!lock.ok) return refuse(`activity ${activityId} is locked by a ${lock.heldBy?.purpose ?? "concurrent"} operation`);',
        "",
        ENG,
    ),
    (
        "R2g restore ignores an in-flight journal conflict",
        "typescript/src/strict/strict-sync.ts",
        "      if (isJournalConflict(e)) return refuse((e as Error).message, entry.id);\n      throw e;",
        "      throw e;",
        ENG,
    ),
    # finding 3: full verification
    (
        "R3a REST sets not compared",
        "typescript/src/strict/verify.ts",
        '    compareValue(out, i, "setType", x.setType ?? null, y, "setType");',
        '    if (x.setType !== "ACTIVE") continue;\n    compareValue(out, i, "setType", x.setType ?? null, y, "setType");',
        ENG,
    ),
    (
        "R3b a missing value passes",
        "typescript/src/strict/verify.ts",
        "  if (!present || actual === null || !eq(intended, actual)) out.push",
        "  if (present && actual !== null && !eq(intended, actual)) out.push",
        ENG,
    ),
    (
        "R3c probability not compared",
        "typescript/src/strict/verify.ts",
        '      compareValue(out, i, "probability", v(ex[j] ?? {}, "probability"), ey[j] ?? {}, "probability", numEq(0));',
        "",
        ENG,
    ),
    (
        "R3d read-back identity not checked",
        "typescript/src/strict/verify.ts",
        "    if (Number(got) !== opts.activityId) out.push",
        "    if (false) out.push",
        ENG,
    ),
    (
        "R3e required metrics never missing",
        "typescript/src/strict/verify.ts",
        "  return REQUIRED_PRESERVED_METRICS.filter((p) => !(p in have));",
        "  return [];",
        ENG,
    ),
    (
        "R3f duration tolerance 60 s",
        "typescript/src/strict/verify.ts",
        "Object.freeze({ durationS: 0.5, startMs: 1000 })",
        "Object.freeze({ durationS: 60, startMs: 1000 })",
        ENG,
    ),
    # finding 4: sealed credentials and backups
    (
        "R4a migration without compare-and-set",
        "web/lib/credential-vault.ts",
        "      AND (credentials = ${sql.json(previous)}::jsonb OR credentials = ${sql.json(parse(previous))}::jsonb)",
        "",
        web("lib/credential-vault.db.strict.test.ts"),
    ),
    (
        "R4b AAD not bound to the platform",
        "web/lib/credential-vault.ts",
        'const aad = (platform: string) => Buffer.from(`h2g-credentials:v1:${platform}`, "utf8");',
        'const aad = (_platform: string) => Buffer.from("h2g-credentials:v1", "utf8");',
        web("lib/credential-vault.strict.test.ts", "lib/credential-vault.db.strict.test.ts"),
    ),
    (
        "R4c strict mode uses a plaintext credential",
        "web/lib/credential-vault.ts",
        "  if (strictModeActive(env) && Object.keys(value).length) {",
        "  if (false) {",
        web("lib/credential-vault.db.strict.test.ts"),
    ),
    (
        "R4d key may equal another secret",
        "web/lib/credential-vault.ts",
        '    assertSeparate("H2G_CREDENTIALS_KEY", currentRaw, key, env);',
        "",
        web("lib/credential-vault.strict.test.ts"),
    ),
    (
        "R4e plaintext stored without a key",
        "web/lib/credential-vault.ts",
        '  else if (encryptionRequired(env)) throw new CredentialVaultError("H2G_CREDENTIALS_KEY is not set; refusing to store a credential in plaintext");',
        "",
        web("lib/credential-vault.db.strict.test.ts"),
    ),
    (
        "R4f rotation skipped",
        "web/lib/credential-vault.ts",
        "        if (v.kid === ring.current.kid) {",
        "        if (true) {",
        web("lib/credential-vault.db.strict.test.ts"),
    ),
    (
        "R4g sign-in proceeds without a key",
        "web/app/api/garmin-login/route.ts",
        "    assertVaultWritable();",
        "    void 0;",
        web("app/api/credential-routes.strict.test.ts"),
    ),
    (
        "R4h Hevy key probed without a key",
        "web/app/api/connect-hevy/route.ts",
        "    assertVaultWritable();",
        "    void 0;",
        web("app/api/credential-routes.strict.test.ts"),
    ),
    (
        "R4i backup header not authenticated",
        "web/scripts/backup-crypt.mjs",
        "  decipher.setAAD(Buffer.concat([MAGIC, headerBuf]));",
        "  decipher.setAAD(MAGIC);",
        ("web", ["npx", "vitest", "run", "scripts/backup-crypt.test.ts"]),
    ),
    # finding 5: dry-run side effects
    (
        "R5a unchanged tokens rewritten on every client build",
        "web/lib/encrypted-token-store.ts",
        'rows[0].status === "active" && unchanged(current)) return;',
        'rows[0].status === "active" && false) return;',
        web("lib/credential-vault.db.strict.test.ts"),
    ),
    (
        "R5b rotated tokens not saved",
        "web/lib/encrypted-token-store.ts",
        'rows[0].status === "active" && unchanged(current)) return;',
        'rows[0].status === "active" && true) return;',
        web("lib/credential-vault.db.strict.test.ts"),
    ),
    # finding 6: staging
    (
        "R6a staging transport never installed",
        "web/lib/staging-simulator.ts",
        "  if (!stagingMode()) return false;",
        "  return false;",
        web("lib/staging.db.strict.test.ts"),
    ),
    (
        "R6b staging guard accepts credentials",
        "web/lib/staging-guard.ts",
        "  if (credentials > 0) {",
        "  if (false) {",
        web("lib/staging.db.strict.test.ts"),
    ),
    (
        "R6c proxy lets credentials into staging",
        "web/proxy.ts",
        '  if (stagingMode() && stagingCredentialPath(pathname, req.method)) return stagingRefusal("Connecting an account");',
        "",
        ("web", ["npx", "vitest", "run", "proxy.test.ts"]),
    ),
    (
        "R6d vault stores credentials in staging",
        "web/lib/credential-vault.ts",
        '  if (stagingMode(env)) throw new CredentialVaultError("synthetic staging never stores a credential");',
        "",
        web("lib/staging.db.strict.test.ts"),
    ),
    (
        "R6e staging reads the real token store",
        "web/lib/garmin-upload.ts",
        "  if (stagingMode()) return stagingGarminClient();",
        "",
        web("lib/staging.db.strict.test.ts"),
    ),
    (
        "R6f ignored build step lets production build",
        "web/scripts/vercel-ignore.mjs",
        'if (env === "preview" && staging) {',
        "if (staging) {",
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "R6g next.config lets production build",
        "web/next.config.ts",
        '(vercelEnv === "preview" && staging)',
        "(staging)",
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "R6h firewall forwards to the network despite a transport",
        "typescript/src/strict/firewall.ts",
        '      case "auth":\n        return (shared.transport ?? base)(input, init);',
        '      case "auth":\n        return base(input, init);',
        ENG,
    ),
    # re-audit #2 (closing round): each fix broken on purpose
    (
        "A01 no re-check of the activity under the lock",
        "typescript/src/strict/strict-sync.ts",
        "  if (!unchanged) {",
        "  if (false) {",
        ENG,
    ),
    (
        "A02 no re-check of the binding under the lock",
        "typescript/src/strict/strict-sync.ts",
        '  if (!bindingNow || bindingNow.leaseOwner !== owner || bindingNow.state === "needs_review") {',
        "  if (!bindingNow) {",
        ENG,
    ),
    (
        "A03 lease fencing always passes",
        "typescript/src/strict/strict-sync.ts",
        "    (await ledger.renewActivityLock({ activityId, owner, acquiredAt, now: clock(), leaseMs }))\n      ? null",
        "    true\n      ? null",
        ENG,
    ),
    (
        "A04 an expired lease is revived",
        "typescript/src/strict/ledger.ts",
        "held.acquiredAt !== acquiredAt || Date.parse(held.leaseUntil) <= now.getTime()) return false;",
        "held.acquiredAt !== acquiredAt) return false;",
        ENG,
    ),
    (
        "A05 a writer's release lifts a review",
        "typescript/src/strict/ledger.ts",
        '      if (b.state === "needs_review" && p.state !== undefined) delete p.state;',
        "",
        ENG,
    ),
    (
        "A06 reconcile treats a restore like a sync",
        "typescript/src/strict/strict-sync.ts",
        '  if (entry.step === "restore") {',
        "  if (false) {",
        ENG,
    ),
    (
        "A07 metadata step does not re-check the sets",
        "typescript/src/strict/strict-sync.ts",
        "  const guard = spec.expectSets != null ? compareSetSequences(spec.expectSets, readSets, { activityId: spec.activityId }) : [];",
        "  const guard: ReturnType<typeof compareSetSequences> = [];",
        ENG,
    ),
    (
        "A08 restore leaves absent fields unchecked",
        "typescript/src/strict/verify.ts",
        "(o[k] === undefined && opts.absentMeansNull ? null : o[k])",
        "(o[k])",
        ENG,
    ),
    (
        "A09 hard stop parses permissively again",
        "typescript/src/strict/firewall.ts",
        '  return v !== "" && !/^(0|false|no|off)$/i.test(v);',
        "  return /^(1|true|yes|on)$/i.test(v);",
        ENG,
    ),
    (
        "A10 batch ignores its time budget",
        "web/lib/strict-routes.ts",
        "      if (Date.now() - started > budgetMs) {",
        "      if (false) {",
        web("app/api/strict-route-matrix.strict.test.ts"),
    ),
    (
        "A11 backup accepts an empty input",
        "web/scripts/backup-crypt.mjs",
        "      if (seen === 0) return cb(new BackupError(`${what} is empty`));",
        "",
        ("web", ["npx", "vitest", "run", "scripts/backup-crypt.test.ts"]),
    ),
    (
        "A12 vault accepts a shortened GCM tag",
        "web/lib/credential-vault.ts",
        '    if (iv.length !== 12 || tag.length !== 16) throw new Error("malformed envelope");\n    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });',
        '    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: tag.length });',
        web("lib/credential-vault.strict.test.ts"),
    ),
    (
        "A13 key reuse compared as text only",
        "web/lib/credential-vault.ts",
        "      if (value === raw || (decoded && decoded.equals(key))) {",
        "      if (value === raw) {",
        web("lib/credential-vault.strict.test.ts"),
    ),
    (
        "A14 migration seals non-credential rows",
        "web/lib/credential-vault.ts",
        "  // Only credential rows; anything else in the table (Python's auto_sync settings) is not a secret and stays as it is.\n  const rows = all.filter((row) => CREDENTIAL_PLATFORMS.includes(row.platform));",
        "  const rows = all;",
        web("lib/credential-vault.db.strict.test.ts"),
    ),
    (
        "A15 ticket exchange without the vault precheck",
        "web/app/api/garmin-ticket-exchange/route.ts",
        "    assertVaultWritable();",
        "    void 0;",
        web("app/api/credential-routes.strict.test.ts"),
    ),
    (
        "A16 staging lets credential GETs through",
        "web/lib/staging-mode.ts",
        '  if (method.toUpperCase() === "GET" && /^\\/api\\/strict\\/credentials\\/?$/.test(pathname)) return false;',
        '  if (method.toUpperCase() === "GET") return false;',
        ("web", ["npx", "vitest", "run", "proxy.test.ts"]),
    ),
    (
        "A17 staging ignores real-credential variables",
        "web/lib/deploy-quarantine.ts",
        '    const present = STAGING_FORBIDDEN_ENV.filter((k) => (env[k] ?? "").trim() !== "");',
        "    const present: string[] = [];",
        ("web", ["npx", "vitest", "run", "proxy.test.ts", "deploy-quarantine.test.ts"]),
    ),
    (
        "A18 production runs without the cutover",
        "web/lib/deploy-quarantine.ts",
        '  if (vercelEnv === "production") {',
        "  if (false) {",
        ("web", ["npx", "vitest", "run", "proxy.test.ts", "deploy-quarantine.test.ts"]),
    ),
    (
        "A19 staging guard accepts an unmarked database with rows",
        "web/lib/staging-guard.ts",
        "    for (const t of USER_TABLES) rows += await count(client, t);",
        "",
        web("lib/staging.db.strict.test.ts"),
    ),
    (
        "A20 staging passes any own-origin URL to the network",
        "web/lib/staging-simulator.ts",
        '    if (ownHost(host) && effective === "GET" && /\\/api\\/session-epoch\\/?$/.test(url.pathname)) return network(input, init);',
        "    if (ownHost(host)) return network(input, init);",
        web("lib/staging.db.strict.test.ts"),
    ),
    (
        "A21 server starts despite the quarantine",
        "web/instrumentation.ts",
        "  if (violation) throw new Error(`[quarantine] ${violation}`);",
        "",
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "E01 staging accepts an intervals.icu key (gate E audit)",
        "web/lib/deploy-quarantine.ts",
        '  "INTERVALS_API_KEY",\n',
        "",
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "E02 drift guard: a credential read by the dashboard is on neither list",
        "web/lib/deploy-quarantine.ts",
        '"H2G_PASSWORD_HASH", "H2G_SECRET", ',
        '"H2G_PASSWORD_HASH", ',
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "G26 engine ignores the previewed plan",
        "typescript/src/strict/strict-sync.ts",
        "  if (options.expectPlanSha256 !== undefined && options.expectPlanSha256 !== plan.planSha256) {",
        "  if (false) {",
        ENG,
    ),
    (
        "G29 evidence skips name/description",
        "web/lib/strict-evidence.ts",
        "      metaIntended && after.detail\n        ? [",
        "      false\n        ? [",
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "G32 cross-origin operator request accepted",
        "web/lib/strict-ops-route.ts",
        '      return NextResponse.json({ ok: false, error: "Cross-origin request refused." }, { status: 403 });\n',
        "",
        ("web", ["npx", "vitest", "run", "lib/strict-ops-route.test.ts"]),
    ),
    (
        "G33 non-JSON operator request accepted",
        "web/lib/strict-ops-route.ts",
        '  if (hasBody && !type.startsWith("application/json")) {',
        "  if (false) {",
        ("web", ["npx", "vitest", "run", "lib/strict-ops-route.test.ts"]),
    ),
    # go-live order (owner order 28.11.2026: gate F retired, manual first in production)
    (
        "N01 engine lets a live batch/cron run without a verified manual sync",
        "typescript/src/strict/strict-sync.ts",
        "  if (!dryRun && FIRST_SYNC_GATED.has(trigger) && !(await strictFirstSyncVerified(ledger))) {",
        "  if (false) {",
        ENG,
    ),
    (
        "N02 a claimed or review binding counts as the first verified sync",
        "typescript/src/strict/strict-sync.ts",
        '  return (await ledger.listBindings()).some((b) => b.state === "verified");',
        "  return (await ledger.listBindings()).length > 0;",
        ENG,
    ),
    (
        "N03 dashboard lets a live batch/automatic run without a sync start date",
        "web/lib/strict-sync.ts",
        '    if (!startDate) return blockedResult(o, "not_released", STRICT_START_DATE_REQUIRED);',
        "",
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N04 dashboard checks the start date before the first verified sync",
        "web/lib/strict-sync.ts",
        '    if (!(await strictFirstSyncVerified(postgresStrictLedger(sql)).catch(() => false))) return blockedResult(o, "not_released", STRICT_FIRST_SYNC_REQUIRED);',
        "",
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N05 cron answers 200 instead of 423 while the go-live order holds it back",
        "web/lib/strict-routes.ts",
        " || result.reason === STRICT_FIRST_SYNC_REQUIRED || result.reason === STRICT_START_DATE_REQUIRED",
        "",
        web("lib/strict-cron-golive.strict.test.ts"),
    ),
    (
        "N06 a review case is listed as a merge (and offered for restore)",
        "web/lib/strict-sync.ts",
        '    if (b.state === "needs_review" && !restoredToOriginal) continue; // a review case, listed under "needs a person"\n',
        "",
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N07 evidence passes without the fresh read-back",
        "web/lib/strict-evidence.ts",
        '    ok: after.error === null && (expected === "merged" || expected === "original") && Object.values(checks).every((c) => c === "passed"),',
        '    ok: expected === "merged" || expected === "original",',
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N08 ignored build step lets production build without the cutover",
        "web/scripts/vercel-ignore.mjs",
        'if (env === "production" && cutover && !staging && legacy.length === 0) {',
        'if (env === "production" && !staging && legacy.length === 0) {',
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "N09 next.config lets production build without the cutover",
        "web/next.config.ts",
        '(vercelEnv === "production" && cutover && !staging && !legacy)',
        '(vercelEnv === "production" && !staging && !legacy)',
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "N10 go-live notice hides a missing first sync",
        "web/lib/go-live-steps.ts",
        "  if (!s.firstSyncVerified) steps.push(t.stepFirstSync);",
        "",
        ("web", ["npx", "vitest", "run", "components/strict-panel-golive.test.ts"]),
    ),
    # round 2 of the go-live audit (M1–M4, L2), and safeguards that had no control yet (C01–C06)
    (
        "N11 ignored build step lets production build with a legacy-mode variable",
        "web/scripts/vercel-ignore.mjs",
        'if (env === "production" && cutover && !staging && legacy.length === 0) {',
        'if (env === "production" && cutover && !staging) {',
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "N12 next.config lets production build with a legacy-mode variable",
        "web/next.config.ts",
        '(vercelEnv === "production" && cutover && !staging && !legacy)',
        '(vercelEnv === "production" && cutover && !staging)',
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "N13 production serves with a legacy-mode variable",
        "web/lib/deploy-quarantine.ts",
        '    if (legacy.length) return `a production deployment runs strict in-place only: unset ${legacy.join(", ")}`;\n',
        "",
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "N14 a live manual sync without a workout id runs",
        "web/lib/strict-sync.ts",
        '    if (!o.targetHevyId) return blockedResult(o, "preview_needed", STRICT_MANUAL_TARGET_REQUIRED);\n',
        "",
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N15 a live manual sync without its preview's plan runs",
        "web/lib/strict-sync.ts",
        '    if (!PLAN_SHA256.test(o.expectPlanSha256 ?? "")) return blockedResult(o, "preview_needed", STRICT_MANUAL_PLAN_REQUIRED);\n',
        "",
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N16 the single-sync route drops the preview's plan",
        "web/lib/strict-routes.ts",
        "        ...(live && planSha256 !== undefined ? { expectPlanSha256: planSha256 } : {}),\n",
        "",
        web("lib/strict-sync-route-plan.strict.test.ts"),
    ),
    (
        "N17 evidence ignores an unsettled entry after the verified merge",
        "web/lib/strict-evidence.ts",
        'journal.length === 0 ? "untouched" : unsettled.length > 0 ? "review" : restoredToOriginal',
        'journal.length === 0 ? "untouched" : restoredToOriginal',
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N18 evidence ignores a binding that is no longer verified",
        "web/lib/strict-evidence.ts",
        '    binding?.state === "verified";\n',
        "    true;\n",
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N19 evidence drops the name/description check",
        "web/lib/strict-evidence.ts",
        '.filter((k) => !(k === "metadataAgainstIntended" && metaEntry === null))',
        '.filter((k) => k !== "metadataAgainstIntended")',
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N20 evidence counts a comparison that did not run as passed",
        "web/lib/strict-evidence.ts",
        'return [k, v === null ? "not_compared" :',
        'return [k, v === null ? "passed" :',
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N21 evidence treats a missing description as different from an empty one",
        "web/lib/strict-evidence.ts",
        '...field("description", before.description ?? "", descriptionNow ?? "")]',
        '...field("description", before.description ?? null, descriptionNow)]',
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N22 engine runs cron/webhook without the owner's flag",
        "typescript/src/strict/strict-sync.ts",
        "  if (AUTOMATIC.has(trigger) && !options.automaticEnabled) {",
        "  if (false) {",
        ENG,
    ),
    (
        "N23 cron answers 200 while the owner's flag is unset",
        "web/lib/strict-routes.ts",
        '(/owner activates/.test(result.reason ?? "") || ',
        "(",
        web("lib/strict-cron-golive.strict.test.ts"),
    ),
    (
        "N24 evidence route without the operator routes' same-origin JSON rule",
        "web/app/api/strict/evidence/route.ts",
        "    { mutating: true },",
        "    { mutating: false },",
        web("app/api/strict/evidence/route.strict.test.ts"),
    ),
    (
        "C01 backups can be deleted (insert-only trigger)",
        "web/lib/schema.ts",
        "CREATE TRIGGER strict_backups_insert_only BEFORE UPDATE OR DELETE ON strict_backups",
        "CREATE TRIGGER strict_backups_insert_only BEFORE UPDATE ON strict_backups",
        web("lib/strict-ledger-store.db.test.ts", project="upstream"),
    ),
    (
        "C02 firewall lets a DELETE through",
        "typescript/src/strict/firewall.ts",
        '  if (isRead) return AUTH_HOSTS.test(host) ? { kind: "auth" } : { kind: "read" };',
        '  if (isRead || method === "DELETE") return { kind: "read" };',
        ENG,
    ),
    (
        "H19a a header given twice or in a container is read past",
        "typescript/src/strict/firewall.ts",
        "    return new Headers(headers as ConstructorParameters<typeof Headers>[0]).get(name);",
        "    return (headers as Record<string, string>)[name] ?? null;",
        ENG,
    ),
    (
        "C03 firewall lets a FIT upload through",
        "typescript/src/strict/firewall.ts",
        '  if (isRead) return AUTH_HOSTS.test(host) ? { kind: "auth" } : { kind: "read" };',
        '  if (isRead || url.pathname.startsWith("/upload-service/")) return { kind: "read" };',
        ENG,
    ),
    (
        "C04 a put_sent entry no longer stops live syncs",
        "typescript/src/strict/ledger.ts",
        'new Set(["put_sent", "put_acknowledged", "uncertain", "needs_review"])',
        'new Set(["put_acknowledged", "uncertain", "needs_review"])',
        ENG,
    ),
    (
        "C05 an uncertain entry no longer stops live syncs",
        "typescript/src/strict/ledger.ts",
        'new Set(["put_sent", "put_acknowledged", "uncertain", "needs_review"])',
        'new Set(["put_sent", "put_acknowledged", "needs_review"])',
        ENG,
    ),
    (
        "C06 the Python CLI no longer refuses in strict mode",
        "src/hevy2garmin/strict_mode.py",
        '    if strict_mode_active():\n        raise StrictModeViolation(\n            f"{feature} is disabled',
        '    if False:\n        raise StrictModeViolation(\n            f"{feature} is disabled',
        (
            ".",
            [
                sys.executable,
                "-m",
                "pytest",
                "-q",
                "-p",
                "no:cacheprovider",
                "tests/test_strict_mode.py",
            ],
        ),
    ),
    # round 3 of the go-live audit (R1, R2, R4)
    (
        "N25 the targeted route runs a named workout as a batch",
        "web/lib/strict-routes.ts",
        '!target && flag(request, body, "batch") ? "batch" : "manual"',
        'flag(request, body, "batch") ? "batch" : "manual"',
        web("lib/strict-sync-route-plan.strict.test.ts"),
    ),
    (
        "N26 a targeted or resync live run with another trigger skips the plan rule",
        "web/lib/strict-sync.ts",
        '  if (!o.dryRun && (o.trigger === "manual" || targeted)) {',
        '  if (!o.dryRun && o.trigger === "manual") {',
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N27 a restore that wrote nothing still marks the intact merge for review",
        "web/lib/strict-evidence.ts",
        ".filter((e) => !SETTLED.has(e.phase) && !restoreWroteNothing(e));",
        ".filter((e) => !SETTLED.has(e.phase));",
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N28 an open restore counts as one that wrote nothing",
        "web/lib/strict-evidence.ts",
        '(e.phase === "aborted" || e.phase === "not_applied")',
        '(e.phase !== "verified")',
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N29 the dashboard confirms a preview without a plan",
        "web/lib/strict-preview.ts",
        'PLAN_SHA256.test(p.planSha256) && p.strict.status === "dry_run"',
        "true",
        ("web", ["npx", "vitest", "run", "lib/strict-preview.test.ts"]),
    ),
    # round 4 of the go-live audit (D1, the resync preview)
    (
        "N30 a live Sync all runs without the owner's automatic enable",
        "web/lib/strict-sync.ts",
        '    if (o.trigger === "batch" && !strictAutomaticEnabled()) return blockedResult(o, "not_released", STRICT_BATCH_AUTOMATIC_REQUIRED);\n',
        "",
        web("lib/strict-e2e.db.strict.test.ts"),
    ),
    (
        "N31 a failed preview is confirmable",
        "web/lib/strict-preview.ts",
        '  if (opts.ok === false) return { refusal: `The preview failed: ${errorOf(p) ?? "no answer from the server"}.` };\n',
        "",
        ("web", ["npx", "vitest", "run", "lib/strict-preview.test.ts"]),
    ),
    (
        "N32 in strict mode an answer without a strict field counts as legacy",
        "web/lib/strict-preview.ts",
        '    if (opts.strict) return { refusal: `Nothing to confirm: the preview gave no strict answer${errorOf(p) ? ` (${errorOf(p)})` : ""}.` };\n',
        "",
        ("web", ["npx", "vitest", "run", "lib/strict-preview.test.ts"]),
    ),
    (
        "N33 cron answers 200 for the Sync all owner-enable refusal",
        "web/lib/strict-routes.ts",
        " || result.reason === STRICT_BATCH_AUTOMATIC_REQUIRED",
        "",
        web("lib/strict-cron-golive.strict.test.ts"),
    ),
    # governance P3-1 before block C: no CRON_SECRET, no automatic run
    (
        "N34 the automatic route goes on without CRON_SECRET",
        "web/lib/strict-routes.ts",
        '  if (!secret) return NextResponse.json({ ok: false, error: "CRON_SECRET is unset." }, { status: 503 });\n',
        "",
        web("lib/strict-cron-golive.strict.test.ts"),
    ),
    # governance D5 nits on P3-1 (P3-a, P3-b, P3-c)
    (
        "N35 the cron route opens the database before it delegates",
        "web/app/api/cron/sync/route.ts",
        '  if (strictModeActive()) return strictAutomaticRoute(request, "cron");\n',
        '  getDb();\n  if (strictModeActive()) return strictAutomaticRoute(request, "cron");\n',
        web("app/api/strict-route-matrix.strict.test.ts"),
    ),
    (
        "N36 the legacy webhook secret check answers before the strict handler",
        "web/app/api/cron/webhook/route.ts",
        '  if (strictModeActive()) return strictAutomaticRoute(request, "webhook");\n',
        '  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "Webhook not configured: CRON_SECRET is unset." }, { status: 503 });\n  if (strictModeActive()) return strictAutomaticRoute(request, "webhook");\n',
        web("app/api/strict-route-matrix.strict.test.ts"),
    ),
    (
        "N37 the automatic route opens the database before the bearer check",
        "web/lib/strict-routes.ts",
        '  if (!bearerMatches(request.headers.get("authorization"), secret)) {\n    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });\n  }\n  const sql = db();\n',
        '  const sql = db();\n  if (!bearerMatches(request.headers.get("authorization"), secret)) {\n    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });\n  }\n',
        web("lib/strict-cron-golive.strict.test.ts"),
    ),
    (
        "N38 a whitespace-only CRON_SECRET skips the bearer check",
        "web/lib/strict-routes.ts",
        '  if (!bearerMatches(request.headers.get("authorization"), secret)) {\n',
        '  if (secret.trim() && !bearerMatches(request.headers.get("authorization"), secret)) {\n',
        web("app/api/strict-route-matrix.strict.test.ts"),
    ),
    # IIOA-HEVY2GARMIN-01: every authorised automatic run leaves a record, never workout data
    (
        "N39 a completed automatic run is not recorded",
        "web/lib/strict-routes.ts",
        "    await recordAutomaticRun(sql, trigger, runOutcome(result), passedOver.length);\n",
        "",
        web("lib/strict-automatic-record.strict.test.ts"),
    ),
    (
        "N40 the go-live lock is not recorded",
        "web/lib/strict-routes.ts",
        '      await recordAutomaticRun(sql, trigger, "locked", passedOver.length);\n',
        "",
        web("lib/strict-automatic-record.strict.test.ts"),
    ),
    (
        "N41 an engine exception is not recorded",
        "web/lib/strict-routes.ts",
        '    await recordAutomaticRun(sql, trigger, "failed", 0);\n',
        "",
        web("lib/strict-automatic-record.strict.test.ts"),
    ),
    (
        "N42 the log line carries the workout title",
        "web/lib/strict-routes.ts",
        "    await recordAutomaticRun(sql, trigger, runOutcome(result), passedOver.length);\n",
        '    await recordAutomaticRun(sql, trigger, runOutcome(result), passedOver.length);\n    console.info(`[strict] automatic run: ${result.title ?? ""}`);\n',
        web("lib/strict-automatic-record.strict.test.ts"),
    ),
    (
        "N43 an unexpected engine status reads as fine",
        "web/lib/strict-routes.ts",
        '  return Object.hasOwn(AUTOMATIC_OUTCOME, status) ? AUTOMATIC_OUTCOME[status as StrictSyncResult["status"]] : "unknown";\n',
        '  return Object.hasOwn(AUTOMATIC_OUTCOME, status) ? AUTOMATIC_OUTCOME[status as StrictSyncResult["status"]] : "nothing to do";\n',
        web("lib/strict-automatic-record.strict.test.ts"),
    ),
    (
        "N44 merged is counted as nothing to do",
        "web/lib/strict-routes.ts",
        '  synced: "merged",\n',
        '  synced: "nothing to do",\n',
        web("lib/strict-automatic-record.strict.test.ts"),
    ),
    # PES HEVY2GARMIN-F04: the config file holds the Hevy key and Garmin credentials
    (
        "P01 config written with default file rights",
        "src/hevy2garmin/config.py",
        "        _write_private(CONFIG_FILE, json.dumps(config, indent=2))\n",
        "        CONFIG_DIR.mkdir(parents=True, exist_ok=True)\n        CONFIG_FILE.write_text(json.dumps(config, indent=2))\n",
        PY_CONFIG,
    ),
    (
        "P02 the in-place fallback leaves the file readable by others",
        "src/hevy2garmin/config.py",
        "    try:\n        os.chmod(path, 0o600)\n    except OSError:\n",
        "    try:\n        pass\n    except OSError:\n",
        PY_CONFIG,
    ),
    (
        "P03 config folder created with default rights",
        "src/hevy2garmin/config.py",
        "    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)",
        "    path.parent.mkdir(parents=True, exist_ok=True)",
        PY_CONFIG,
    ),
    (
        "P04 a failed config write leaves its temporary file behind",
        "src/hevy2garmin/config.py",
        "            with contextlib.suppress(OSError):\n                os.unlink(tmp)\n",
        "            pass\n",
        PY_CONFIG,
    ),
    # holistic quality review (owner order 20.12.2026)
    (
        "Q01 login next is not resolved the way a browser resolves it",
        "web/lib/safe-next.ts",
        "    return new URL(raw, PLACEHOLDER_ORIGIN).origin === PLACEHOLDER_ORIGIN ? raw : SAFE_NEXT_DEFAULT;",
        '    return raw.startsWith("//") ? SAFE_NEXT_DEFAULT : raw;',
        web("lib/safe-next.test.ts", project="upstream"),
    ),
    (
        "Q02 login attempt counted without compare-and-swap (parallel attempts lost)",
        "web/lib/login-ratelimit.ts",
        "              WHERE key = ${key} AND value = ${sql.json(current)}::jsonb RETURNING key`;",
        "              WHERE key = ${key} AND ${sql.json(current)}::jsonb IS NOT NULL RETURNING key`;",
        web("lib/login-ratelimit.db.test.ts", project="upstream"),
    ),
    (
        "Q03 login checks the password before the attempt is counted",
        "web/app/api/login/route.ts",
        "    if (remaining > 0 || !(await claimAttempt(sql, key))) {",
        "    if (remaining > 0) {",
        web("app/api/login/route.test.ts", project="upstream"),
    ),
    (
        "Q04 superset sets matched in Hevy's per-exercise order",
        "typescript/src/strict/payload.ts",
        "      ex.supersetId == null\n        ? [exIdx]",
        "      true\n        ? [exIdx]",
        ENG,
    ),
    (
        "Q05 a duration Hevy recorded is scaled with the estimated sets",
        "typescript/src/strict/payload.ts",
        "    const dur = p.recorded ? p.setDur : Math.round(p.setDur * scale * 1000) / 1000;",
        "    const dur = Math.round(p.setDur * scale * 1000) / 1000;",
        ENG,
    ),
    (
        "Q06 every candidate of a request reads the Hevy history again",
        "web/lib/strict-routes.ts",
        "    const r = await runStrictSync(sql, { ...o, fetchWorkouts, excludeHevyIds: tried });",
        "    const r = await runStrictSync(sql, { ...o, fetchWorkouts: () => (o.fetchWorkouts as () => Promise<never>)(), excludeHevyIds: tried });",
        web("lib/strict-next-budget.strict.test.ts"),
    ),
    (
        "Q07 the automatic run ignores its time budget",
        "web/lib/strict-routes.ts",
        "    if (i > 0 && Date.now() - started > budgetMs) {",
        "    if (false) {",
        web("lib/strict-next-budget.strict.test.ts"),
    ),
    (
        "Q08 a write route runs without an explicit time limit",
        "web/app/api/cron/webhook/route.ts",
        "export const maxDuration = 60;\n",
        "",
        web("lib/route-limits.test.ts", project="upstream"),
    ),
    (
        "Q09 a read-only operator route relies on the proxy alone for its session",
        "web/lib/strict-ops-route.ts",
        "  if (!(await strictAuthorized(request, { allowCron: false }))) {\n",
        "  if (opts.mutating && !(await strictAuthorized(request, { allowCron: false }))) {\n",
        web(
            "app/api/strict/status/route.strict.test.ts",
            "app/api/strict/candidates/route.strict.test.ts",
            "app/api/strict/duplicate-audit/route.strict.test.ts",
        ),
    ),
    # upstream port of engine 0.19 to 0.24
    (
        "U01 a list paged back to the start date answers a caller that needs all of it",
        "web/lib/strict-sync.ts",
        "    const key = stopBefore?.getTime() ?? null;\n",
        "    const key = null;\n",
        web("lib/strict-history-deadline.strict.test.ts"),
    ),
    (
        "U02 paging back to the start date ignores the live run's deadline",
        "web/lib/hevy-sync.ts",
        "    if (Date.now() >= until) throw new Error(`Hevy history not read in time (stopped before page ${page})`);\n",
        "",
        web("lib/hevy-fetch-window.test.ts", project="upstream"),
    ),
    (
        "U03 the password sign-in ignores Garmin's cooldown",
        "web/app/api/garmin-login/route.ts",
        "const result = await signInWithCooldown(getDb(), () => workerLogin(email, password));",
        "const result = await workerLogin(email, password);",
        web("app/api/garmin-login/route.test.ts", project="upstream"),
    ),
    (
        "K01 kept sets are on without the user turning them on",
        "web/lib/workout-sets.ts",
        "    enabled: v.enabled === true,",
        "    enabled: v.enabled !== false,",
        web("lib/workout-sets.db.test.ts", project="upstream"),
    ),
    (
        "K02 the write itself no longer asks for the setting",
        "web/lib/workout-sets.ts",
        "AND value->>'enabled' = 'true')",
        "AND value->>'enabled' = 'true' OR true)",
        web("lib/workout-sets.db.test.ts", project="upstream"),
    ),
    (
        "H12a the runtime serves on Vercel without a clear VERCEL_ENV",
        "web/lib/deploy-quarantine.ts",
        '  if (onVercel && vercelEnv !== "production" && vercelEnv !== "preview") {',
        "  if (false) {",
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "H12b next.config builds on Vercel without a clear VERCEL_ENV",
        "web/next.config.ts",
        "  if (onVercel && !allowed) {",
        "  if (vercelEnv && !allowed) {",
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "H12c the build gate lets an unclear Vercel build through",
        "web/scripts/go-deploy.mjs",
        '      need(!onVercel || vercelEnv === "production" || vercelEnv === "preview",',
        '      need(true || vercelEnv === "preview",',
        ("web", ["npx", "vitest", "run", "go-deploy.test.ts"]),
    ),
    (
        "GD1 the call stops checking the other push runs",
        "web/scripts/go-deploy.mjs",
        "  for (const run of await requireGreenCI(commit, get)) requireGreenRun(run, commit);",
        "  await requireGreenCI(commit, get);",
        ("web", ["npx", "vitest", "run", "go-deploy.test.ts"]),
    ),
    (
        "N22a any POST on a sign-in host counts as signing in",
        "typescript/src/strict/firewall.ts",
        '  if (method === "POST" && override == null && AUTH_ENDPOINTS.some(([h, path]) => h.test(host) && url.pathname === path)) {',
        '  if (method === "POST" && override == null && AUTH_ENDPOINTS.some(([h]) => h.test(host))) {',
        ENG,
    ),
    (
        "N22b a second way of naming the method is let through",
        "typescript/src/strict/firewall.ts",
        '  if (headerOf(headers, "X-HTTP-Method") != null || headerOf(headers, "X-Method-Override") != null || url.searchParams.has("_method")) {\n',
        '  if (false && (headerOf(headers, "X-HTTP-Method") != null || headerOf(headers, "X-Method-Override") != null || url.searchParams.has("_method"))) {\n',
        ENG,
    ),
    (
        "H19b an encoded separator in the path is let through",
        "typescript/src/strict/firewall.ts",
        '  if (/%2f|%5c|%25|;/i.test(url.pathname)) return { kind: "forbidden", reason: "encoded path separator or path parameter" };\n',
        "",
        ENG,
    ),
    (
        "H23 the sign-in setting drops the frame rule",
        "web/proxy.ts",
        "`${always}; ${DIRECT_LOGIN_CSP}`",
        "DIRECT_LOGIN_CSP",
        web("lib/worker-block.test.ts", project="upstream"),
    ),
    (
        "G2 an unrelated VERCEL_ variable counts as running on Vercel",
        "web/lib/deploy-quarantine.ts",
        'vercelMarkers.some((k) => (env[k] ?? "").trim() !== "")',
        'Object.keys(env).some((k) => k.startsWith("VERCEL") && (env[k] ?? "").trim() !== "")',
        ("web", ["npx", "vitest", "run", "deploy-quarantine.test.ts"]),
    ),
    (
        "H23b a font from any server is allowed",
        "web/proxy.ts",
        "; font-src 'self'\"",
        '"',
        web("lib/worker-block.test.ts", project="upstream"),
    ),
    (
        "W1 a write passes to any Garmin host",
        "typescript/src/strict/firewall.ts",
        " || !WRITE_HOST.test(url.host)) return",
        ") return",
        ENG,
    ),
    (
        "W2 a write passes without https",
        "typescript/src/strict/firewall.ts",
        'if (url.protocol !== "https:" || !WRITE_HOST',
        "if (!WRITE_HOST",
        ENG,
    ),
    (
        "W3 the body's activity id is compared loosely",
        "typescript/src/strict/firewall.ts",
        "=> value === id || value === String(id);",
        "=> Number(value) === id;",
        ENG,
    ),
    (
        "W4 the body may name another activity further down",
        "typescript/src/strict/firewall.ts",
        "      if (namesOtherActivity(body, id)) return",
        "      if (false && namesOtherActivity(body, id)) return",
        ENG,
    ),
    (
        "W5 a write follows a redirect",
        "typescript/src/strict/firewall.ts",
        '(input, { ...init, redirect: "error" });',
        "(input, init);",
        ENG,
    ),
    (
        "W6 a sign-in request may name another method in its header",
        "typescript/src/strict/firewall.ts",
        '  if (method === "POST" && override == null && AUTH_ENDPOINTS',
        '  if (method === "POST" && AUTH_ENDPOINTS',
        ENG,
    ),
    (
        "W8 a write to Hevy is let through",
        "typescript/src/strict/firewall.ts",
        '  if (hevy) return isRead ? { kind: "not_garmin" } : { kind: "forbidden", reason: "Hevy is only read in strict mode" };',
        '  if (hevy) return { kind: "not_garmin" };',
        ENG,
    ),
    (
        "W9 only the sets write refuses a redirect",
        "typescript/src/strict/firewall.ts",
        '(input, { ...init, redirect: "error" });',
        '(input, verdict.write === "metadata" ? init : { ...init, redirect: "error" });',
        ENG,
    ),
    (
        "W10 a sign-in path is compared as a prefix",
        "typescript/src/strict/firewall.ts",
        "&& url.pathname === path)",
        "&& url.pathname.startsWith(path))",
        ENG,
    ),
    (
        "W11 another activity spelled activity_id passes",
        "typescript/src/strict/firewall.ts",
        "/^activity_?id$/i.test(key)",
        "/^activityid$/i.test(key)",
        ENG,
    ),
    (
        "W13 a refusal after the first write reads as if nothing was written",
        "typescript/src/strict/strict-sync.ts",
        "code: landed() ?? o.code",
        "code: o.code",
        ENG,
    ),
    (
        "X01 a refused name reads as if nothing was written",
        "typescript/src/strict/strict-sync.ts",
        'return done({ status: "failed", code: landed(), ...rest });',
        'return done({ status: "failed", ...rest });',
        ENG,
    ),
    (
        "X02 a run that broke off after verified writes reads as if nothing was written",
        "typescript/src/strict/strict-sync.ts",
        '{ status: "failed", code: landed(), reason });',
        '{ status: "failed", reason });',
        ENG,
    ),
    (
        "X03 a refused first write counts as written",
        "typescript/src/strict/strict-sync.ts",
        "const landed = () => (!setsVerified ? undefined",
        "const landed = () => (!setsVerified && writes === 0 ? undefined",
        ENG,
    ),
    (
        "X04 a run that broke off while a write was on its way is certain",
        "typescript/src/strict/strict-sync.ts",
        'done(unsettled ? { status: "uncertain", reason } : ',
        'done(false ? { status: "uncertain", reason } : ',
        ENG,
    ),
    (
        "X05 a binding is verified before the workout is recorded",
        "typescript/src/strict/strict-sync.ts",
        "    // The binding last: until it is verified, one more manual sync records what is missing.\n",
        '    await ledger.releaseBinding(hevyId, owner, { state: "verified", lastError: null, lastJournalId: null });\n',
        ENG,
    ),
    (
        "X06 a deleted activity reads as not there yet",
        "typescript/src/strict/strict-sync.ts",
        'if (decision.status === "pending" && ownBinding && ',
        "if (false && ownBinding && ",
        ENG,
    ),
    (
        "X07 an unknown result reads Not merged",
        "web/lib/strict-preview.ts",
        '(unclear ? "Unclear" : "Not merged")',
        '"Not merged"',
        web("lib/strict-landed.strict.test.ts"),
    ),
    (
        "X08 after a failed confirm Preview goes on to the next workout",
        "web/components/sync-panel.tsx",
        "setAgain(live && !isMerged(d) ? target : undefined);",
        "setAgain(undefined);",
        web("components/audit-controls.test.tsx", project="upstream"),
    ),
    (
        "X09 the self-test tries one side only",
        "typescript/src/strict/firewall.ts",
        ", `https://${FIREWALL_SELFTEST_HEVY_HOST}/v1/workouts`]",
        "]",
        ENG,
    ),
    (
        "W12 headers that cannot be read count as no override",
        "typescript/src/strict/firewall.ts",
        '  if (overrideRaw === undefined) return { kind: "forbidden", reason: "request headers are not inspectable" };\n',
        "",
        ENG,
    ),
    (
        "W7 a workout left out for a person is not reported",
        "typescript/src/strict/strict-sync.ts",
        "...(needPerson ? { needPerson } : {})",
        "",
        ENG,
    ),
]


def missing_targets() -> list[str]:
    """Controls whose target text no longer stands exactly once: they would test nothing."""
    out = []
    for name, f, old, _new, _cmd in M:
        path = os.path.join(ROOT, f)
        if not os.path.isfile(path):
            out.append(f"{name}: {f} (no such file)")
            continue
        with open(path, encoding="utf-8") as fh:
            if fh.read().count(old) != 1:
                out.append(f"{name}: {f}")
    return out


def main() -> int:
    if sys.argv[1:] == ["--targets"]:
        missing = missing_targets()
        print("\n".join(missing) or f"all {len(M)} controls find their target")
        return 1 if missing else 0
    if not ENV.get("TEST_DATABASE_URL"):
        print("TEST_DATABASE_URL is required", file=sys.stderr)
        return 2
    only = sys.argv[1:]
    out = []
    for name, f, old, new, (d, cmd) in M:
        if only and not any(name.startswith(o) for o in only):
            continue
        p = os.path.join(ROOT, f)
        if not os.path.isfile(p):
            out.append((name, "TARGET NOT FOUND", ""))
            print(name, "TARGET NOT FOUND (no such file)", flush=True)
            continue
        with open(p, encoding="utf-8") as fh:
            src = fh.read()
        if src.count(old) != 1:
            out.append((name, "TARGET NOT FOUND", ""))
            print(name, "TARGET NOT FOUND", flush=True)
            continue
        with open(p, "w", encoding="utf-8") as fh:
            fh.write(src.replace(old, new))
        try:
            if f.startswith("typescript/") and d == "web":
                subprocess.run(
                    ["npm", "run", "build"],
                    cwd=os.path.join(ROOT, "typescript"),
                    capture_output=True,
                    check=False,
                )
            r = subprocess.run(
                cmd,
                cwd=os.path.join(ROOT, d),
                capture_output=True,
                text=True,
                env=ENV,
                timeout=900,
                check=False,
            )
            txt = r.stdout + r.stderr
            m = re.search(r"Tests\s+(.*)", txt)
            # pytest must report a failing test: a missing pytest or a collection
            # error is no proof that a test noticed the mutation.
            noticed = r.returncode != 0 and (
                "pytest" not in cmd or re.search(r"\b\d+ failed\b", txt)
            )
            verdict = "CAUGHT" if noticed else "SURVIVED"
            detail = m.group(1).strip() if m else txt[-200:]
            out.append((name, verdict, detail))
            print(name, "->", verdict, "|", detail, flush=True)
        finally:
            with open(p, "w", encoding="utf-8") as fh:
                fh.write(src)

    print(json.dumps({"caught": sum(1 for o in out if o[1] == "CAUGHT"), "total": len(out)}))
    return 0 if all(o[1] == "CAUGHT" or o[0].startswith("R1e") for o in out) else 1


if __name__ == "__main__":
    sys.exit(main())
