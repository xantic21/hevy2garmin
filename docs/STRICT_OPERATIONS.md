# Strict in-place merge — operations and qualification dossier

Status: **live in the owner's production since 29.11.2026** (gate G, §3). A
merge to `main` deploys nothing. A runtime change reaches production only
through one owner `GO Deploy <sha>` ([OWNER_RUNBOOK.md](OWNER_RUNBOOK.md) block D),
and each deployment is recorded there. Contract:
[STRICT_MERGE_MIGRATION.md](STRICT_MERGE_MIGRATION.md); its quarantine wording,
like the qualification records below, describes the state before the go-live.
Nothing here authorizes a deployment, a live sync, a package publication or a
change to real Garmin or Hevy data. Each of those needs the owner's separate
approval.

## 1. What strict mode guarantees, and where each guarantee is enforced

| Guarantee | Enforced by (outermost first) | Evidence |
| --- | --- | --- |
| No FIT upload, no activity delete, no workout/calendar/gear write | 1. process `fetch` firewall (`typescript/src/strict/firewall.ts`, installed by `web/instrumentation.ts` and before every Garmin client); 2. 423 in `web/proxy.ts`; 3. 423 in each route; 4. library guards (`assertLegacyGarminWrites`); 5. the strict engine's Garmin port has no upload/delete at all | `tests/strict/firewall.test.ts`, `web/app/api/strict-route-matrix.strict.test.ts`, `web/lib/strict-e2e.db.strict.test.ts`, CI "Web against an empty database" (production server: firewall self-test, 423s) |
| Only sets and name/description of ONE activity, only inside a capability scope for that id | firewall classifier + AsyncLocalStorage scope shared process-wide | firewall tests incl. two engine copies in one process |
| One unambiguous native original; defer otherwise | `selectStrictMergeMatch` + reverse match against other Hevy workouts + listing-truncation check + detail re-check | `tests/strict/strict-sync.test.ts` "matching" |
| Exclusive durable binding, atomic claims | `strict_bindings` (both ids UNIQUE), single-statement claim, leases | ledger contract on memory and Postgres |
| One operation per activity, uninterrupted (sync, restore, reconcile) | `strict_activity_locks`; under the lock the binding and the activity are re-read and must equal what was planned from; every write first renews the lock only if held without interruption (fencing); one in-flight journal entry per activity (partial unique index); a writer's release never lifts a review | ledger contract (fencing), `tests/strict/review-round2b.test.ts`, `strict-e2e` (3 concurrent restores → 1 PUT); STRICT_REAUDIT_ROUND2.md |
| Immutable original backup, verified before any write | `strict_backups` insert-only triggers, one `original` per activity, SHA-256 read back before the PUT | contract + DB tests (UPDATE/DELETE/TRUNCATE refused, also after restore) |
| Write-ahead journal; uncertain ⇒ blocked; no blind retry | `put_sent` durable before the request; read-back decides `verified` / `not_applied` / `needs_review` (+ freeze) | strict-sync tests: lost response, timeout, partial read-back, crash after `put_sent`, concurrent runs |
| Native timing, HR and metrics preserved; user notes kept; no estimated HR/kcal in text | payload overlays watch timing when set counts match; 19 native metric paths compared after every write; description block appended between markers | model tests, e2e test |
| Dry run: no Garmin activity write, no sync state, no credential change unless Garmin rotates the tokens | default `dryRun: true`; plan from reads only; Hevy read without key-status bookkeeping; credential reads issue SELECT only; unchanged Garmin tokens are not re-saved. **Not zero-write in every case** — the exact residuals are listed in §12a | e2e dry-run test (every table's rows byte-identical), `credential-vault.db.strict.test.ts` (SELECT-only reads, client build leaves the row identical); re-audit #7, round 2 #5 |
| Stored credentials encrypted at rest | AES-256-GCM envelope per row (`web/lib/credential-vault.ts`), AAD bound to the platform, key id per row, separate key `H2G_CREDENTIALS_KEY`; strict mode refuses to store or use plaintext | `credential-vault.strict.test.ts`, `credential-vault.db.strict.test.ts`, `credential-routes.strict.test.ts`, `db-qualification.db.test.ts` (pg_dump holds no secret) |
| Automatic paths off | `H2G_STRICT_AUTOMATIC=enabled-by-owner` required; otherwise 423 | route matrix, CI production check |
| Legacy pending uploads quarantined | strict engine refuses them; retry/abandon/finalize routes 423; skip only for untouched workouts | strict-sync + matrix tests; re-audit #8 |
| Python CLI cannot write | `refuse_if_strict` at every sync-engine entry point and ledger-changing CLI command, and before every Garmin/intervals.icu write | `tests/test_strict_mode.py`; re-audit #1 |

## 2. Configuration

Strict mode needs **no** variable. Every variable below exists to be set
deliberately, and a missing or misspelled one keeps the safe state.

| Variable | Effect |
| --- | --- |
| *(none)* | strict in-place merge, firewall on, automatic runs locked |
| `H2G_STRICT_AUTOMATIC=enabled-by-owner` | gate G step 2: cron, webhook and batch sync may run the strict merge. They still need a verified manual merge in the ledger and a sync start date (§8). Without it only single, preview-bound manual syncs write |
| `H2G_STRICT_STOP=1` | stop switch at deployment level: every live strict write and every restore refused; a live sync before DB, Hevy or Garmin are touched. Fail-closed: any value except empty/`0`/`false`/`no`/`off` counts as set. It stops Garmin **writes**; sign-in and token refresh (authentication, not activity data) are not writes and are not stopped |
| `H2G_SYNC_MODE=legacy_upstream` **and** `H2G_LEGACY_UPSTREAM_ACK=uploads-and-deletes-allowed` | upstream behavior (uploads, replace = delete). Both, exactly. Never for this deployment |
| `H2G_DIRECT_GARMIN_LOGIN=1` or `GARMIN_LOGIN_WORKER_URL=<your own Worker>` | how Garmin sign-in runs. With neither, sign-in is refused; credentials are never sent to the shared upstream Worker |
| `H2G_UPDATE_CHECK=off` | recommended: no calls to the GitHub API for the update banner (the banner is hidden in strict mode anyway) |
| `H2G_CREDENTIALS_KEY` | **required in strict mode** to store or use a Garmin token, Hevy key or GitHub token: base64 of 32 random bytes (`openssl rand -base64 32`). Its own secret: equal to `HEVY2GARMIN_SECRET`, `H2G_SECRET`, `CRON_SECRET`, `H2G_PASSWORD` or `H2G_BACKUP_KEY` is refused. One key per environment (staging ≠ production) |
| `H2G_CREDENTIALS_KEYS_PREVIOUS` | comma-separated previous keys, decrypt only, during a rotation (§13) |
| `H2G_BACKUP_KEY` | **not a deployment variable**: lives on the operator's machine / password manager and encrypts database backups (§5) |
| `H2G_STAGING=synthetic` | gate E only: synthetic staging (§7). Hevy and Garmin simulated in-process, no external network, no credential accepted or stored, refuses a database with any real data; refuses to run as a Vercel production deployment or with a real-credential variable set |
| `H2G_PRODUCTION_CUTOVER=approved-by-owner` | gate G step 1: the owner's approved cutover. Without it Vercel does not build a **production** deployment, and one built anyway refuses every request (runtime quarantine, §4) |
| `H2G_BATCH_BUDGET_MS` | optional, default 20000: a live batch sync request starts no new workout after this long; the dashboard calls again for the rest |

## 3. Gates (contract § Gates)

| Gate | State | Evidence / what remains |
| --- | --- | --- |
| A snapshot and quarantine | done | `vercel.json` (both roots) deployment off, `next.config.ts` refuses Vercel builds, no publish path, `typescript/` private with `prepublishOnly` refusal |
| B end-to-end strict mode | done (synthetic) | engine 597 tests, web 1059 tests incl. real Postgres, e2e through firewall + Postgres, 137 negative controls: the 108 of the go-live candidate (107 caught, 1 documented equivalent; STRICT_REAUDIT_ROUND2.md, §8) plus N34–N38 from #13 and #14 and N39–N44 for the automatic-run record (IIOA-HEVY2GARMIN-01), Q01–Q09, the upstream port controls U01–U03 the restore controls V01–V04 and the kept-sets controls K01–K02, each caught; the synthetic rehearsal of the go-live path (52 checks), automated accessibility checks (axe WCAG 2.1 A/AA, reflow) and page timing gated in CI (PES_EVIDENCE.md) |
| C synthetic migration and full CI | done | `web/lib/db-qualification.db.test.ts` (fresh DB, previous fork-main schema, pg_dump/restore); all CI jobs |
| D independent review | done: round 1 9/9 closed (`docs/STRICT_REAUDIT.md`); round 2 owner findings 1–7 and independent re-audit #2 closed (`docs/STRICT_REAUDIT_ROUND2.md`) | no upload/delete path found |
| E isolated staging | **done (synthetic, on Vercel)**: separate project `hevy2garmin-staging` with its own Neon project; every code candidate rehearsed 38/38 on its protected preview (up to a1e9a2d here; the final candidate 7b63cbf in the PR #11 evidence comment); isolation verified independently; production project unchanged | §7a; the owner may click through the preview (§7 step 5) |
| F one owner-accepted real activity | **retired** by owner decision (28.11.2026): no separate local phase; its first real write is the first manual sync of G | audit record `docs/STRICT_GATE_F.md`; §8 |
| G production go-live | **done, 29.11.2026.** Step 1: merge `7f90810`, deployment `dpl_DBkmyCnqCBtiE3z9Ky4AxtvZiBxV`, first manual merge accepted by the owner (B2 7/7). Step 2: `H2G_STRICT_AUTOMATIC` set, deployment `dpl_DGYvczAdV9nu73LCMRfc4Cp944PZ` on `f408c5f` (the runtime is identical to `7f90810`; only a test and a negative control were added) | PR #11 comments 7255069066 and 7256137060. Vercel Cron Jobs: re-enabled by the owner on 29.11.2026 (owner attestation; the project's settings changed at 13:27:58 UTC, after the step-2 deployment). Evidence digest of the first merge (F-H2G-04): closed by the owner's read-back, PR #11 comment 7256599798 (bundleSha256 `0e603d7d…6efa4f43`, owner-attested; the bundle stays private and was not rehashed). First scheduled run (schedule 04:17 UTC): `GET /api/cron/sync` invoked on 30.11.2026 at 04:51:00 UTC on `dpl_DGYvczAdV9nu73LCMRfc4Cp944PZ`. It was a cold start with the firewall installed and no warning or error in the runtime log. Its HTTP status is not part of Hobby runtime logs (PR #11 comment 7269527254) |

## 4. Deployment path (cost-neutral; production quarantined until the cutover)

The simplest permanently available setup that costs nothing and uses what
already exists:

| Part | Where | Cost | Notes |
| --- | --- | --- | --- |
| Dashboard + API | **Vercel Hobby**, Root Directory `web`, "Include files outside the Root Directory" on. Two projects: production (`hevy2garmin`, quarantined until the cutover; today still framework FastAPI at the repository root for the legacy app, switched to Next.js at Root Directory `web` and Node 22.x at the cutover) and staging (`hevy2garmin-staging`, synthetic previews only, §7a) | free (personal use) | `web/vercel.json` installs and builds the engine first (`installCommand`), automatic Git deployments off (each production deployment is created explicitly, after the owner's `GO Deploy <sha>`, typed by the owner as a GitHub comment and checked through REST before the deployment, and with a fixed read-back: OWNER_RUNBOOK.md block D), one daily Vercel Cron |
| Database | **Neon free plan**: production = the existing database; staging = a **separate Neon project** (`green-smoke-61642188`), connected only to the staging project, Preview only | free | never a branch of production (it would copy credentials; the staging guard refuses it anyway) |
| Garmin sign-in (production only) | `H2G_DIRECT_GARMIN_LOGIN=1`: the sign-in runs in the dashboard's own function, with the manual ticket sign-in as fallback. An own Cloudflare Worker (`GARMIN_LOGIN_WORKER_URL`) only if Garmin refuses both from Vercel | free | credentials never go to the shared upstream Worker; staging needs neither |
| Scheduler | **Vercel Cron** (`web/vercel.json`): `GET /api/cron/sync` daily at 04:17 UTC with `Authorization: Bearer $CRON_SECRET` | free (Hobby: daily) | answered 423 until gate G step 2 (§8); more frequent runs would need an outside scheduler, which is not set up |
| Backups | Neon's point-in-time restore (within the plan's window); Garmin originals in `strict_backups`; optional encrypted dumps from an operator machine (§5) | free | the strict tables are never deleted |

**What Vercel may build and run.** A *preview* only with
`H2G_STAGING=synthetic`; a *production* deployment only with
`H2G_PRODUCTION_CUTOVER=approved-by-owner` (and never as synthetic staging). Enforced at build time
twice — `web/scripts/vercel-ignore.mjs` (Ignored Build Step) and
`web/next.config.ts` — and at **runtime** twice, because a build gate can be
bypassed (`vercel build` without `VERCEL_ENV`, then `vercel deploy --prebuilt
--prod`): `web/lib/deploy-quarantine.ts` stops the server at start
(`instrumentation.ts`) and answers 503 to every request (`proxy.ts`) for a
production deployment without `H2G_PRODUCTION_CUTOVER=approved-by-owner` and
for any preview that is not synthetic staging. The owner lifts it for
production with the cutover variable (gate G step 1, §8). Long routes declare
`maxDuration = 60`; a live batch sync is split into requests that each start
no new workout after 20 s (`H2G_BATCH_BUDGET_MS`), so the platform never cuts
a write off mid-flight.

**Container (self-hosting alternative).** `docker build -f web/Dockerfile -t
hevy2garmin-web .` from the repository root; the image compiles the engine and
fails unless `verify-engine.mjs` proves it is this commit's build. At start the
log shows `[strict] Garmin network firewall installed`; `GET /api/strict/status`
must report `firewall.installed: true`, `schema.ready: true`,
`automaticEnabled: false`.

## 5. Database

- Additive bootstrap (`web/lib/schema.ts`): five strict tables
  (`strict_bindings`, `strict_backups`, `strict_journal`,
  `strict_activity_locks`, `strict_control`), two insert-only triggers on
  `strict_backups`, and two partial unique indexes (one `original` backup per
  activity; one in-flight journal entry per activity). Idempotent; never drops
  or alters an upstream table. Live strict writes are blocked unless
  `strictSchemaReady` confirms the tables, the triggers and both indexes.
- **Backup, encrypted** (from the operator's machine, client tools of the
  **same major version as the server** — CI found that pg_dump 18 output
  cannot be restored into Postgres 16):

  ```bash
  set -o pipefail; F="h2g-$(date +%F).dump.h2gbak"; pg_dump --format=custom --no-owner "$DATABASE_URL" | node web/scripts/backup-crypt.mjs encrypt - "$F" || { rm -f "$F"; echo "BACKUP FAILED"; }
  ```

  AES-256-GCM with `H2G_BACKUP_KEY`; magic and header are authenticated
  (AAD), the 128-bit tag is checked before the output exists. The tool
  refuses an empty input and anything that is not a pg_dump custom archive
  (`PGDMP`; `--raw` for other files); `pipefail` matters because a pg_dump
  that fails part-way still produced a valid-looking prefix. `verify` checks a
  file without writing anything, including that a pg_dump archive is inside;
  `pg_restore --list` on the decrypted file is the final check. Credentials inside the dump are additionally
  sealed with `H2G_CREDENTIALS_KEY`, so a leaked backup needs both keys.
- **Restore** into an empty database:

  ```bash
  node web/scripts/backup-crypt.mjs decrypt h2g.dump.h2gbak h2g.dump && pg_restore --no-owner --exit-on-error --dbname="$TARGET" h2g.dump
  ```

  A wrong key, a changed byte or a truncated file fails and leaves no output;
  delete the decrypted `h2g.dump` after the restore.
  then check `GET /api/strict/status` → `schema.ready` and that
  `DELETE FROM strict_backups` is refused. Qualified on synthetic data, the
  stop switch state survives the round-trip.
- Never delete strict tables: they hold the only copy of the original sets.

## 6. Rollback and stop

- **Stop now**: dashboard "Stop all writes" (or `POST /api/strict/freeze {frozen:true}`);
  if the database is unreachable, set `H2G_STRICT_STOP=1` and restart.
- **Lift** only when no journal entry is open: dashboard "Lift stop…" (typed `UNFREEZE`).
- **Reconcile** ("Check by read-back") is refused while the writer still holds its lease;
  it never writes to Garmin. A mismatch it finds marks the workout for review.
- **Code rollback**: redeploy the previous *strict-qualified* image with the
  stop switch on. Never roll back to an upstream image or set legacy mode: that
  re-enables uploads and deletes. The strict tables are additive; older code
  ignores them, and the migration test proves no legacy column is lost.
- **Undo a verified merge**: dashboard → "Protection details" → "Recent merges" →
  "Restore original…" at the workout → type `RESTORE <id>`. One sets PUT and, if
  needed, one name/description PUT, both read back. A write that is still open and
  needs review has "Restore backup…" in its own entry instead, with the choice
  between the original and the state before that write.
  If Garmin's answer to the sets PUT is lost, the restore reads the activity
  back and writes the name and description only when it shows the restored sets.

## 7. Isolated staging with synthetic data (gate E)

**What it is.** The production build with `H2G_STAGING=synthetic`
(`web/lib/staging-mode.ts`): the real strict engine, ledger, firewall and
dashboard; Hevy and Garmin Connect simulated in-process at the HTTP level
(`web/lib/staging-simulator.ts`), installed as the firewall's transport so
every request meets the production firewall first and nothing leaves the
process. Credential routes answer 423 for every method (a key can travel in a
GET query) before anything is read, the vault refuses every write, staging
refuses to run with any real-credential variable set (`HEVY_API_KEY`,
`GITHUB_PAT`, `GARMIN_*`, `GARMIN_LOGIN_WORKER_URL`, `H2G_CREDENTIALS_KEY`,
`COLLECTOR_*`, `H2G_STRICT_AUTOMATIC`), and the database guard
(`web/lib/staging-guard.ts`) refuses — before even the schema bootstrap — a
database that holds a credential, or, unless it is already marked as staging,
any row at all; a marked staging database may only ever hold synthetic
(`syn-…`) workouts. Its own-origin passthrough is limited to the proxy's
session-epoch read. A banner on every page says it is synthetic.

**Scenarios** (`web/lib/staging-fixtures.ts`, ids `syn-*`, activities 9100001–9100010):
clean merge · read-back mismatch → needs review → restore · lost response →
read-back verifies · lost response + 60 s outage → uncertain → reconcile ·
synthesized timing (plank, set-count mismatch) · two candidates → needs review ·
no recording → waits · rejected write → not applied · legacy upload → audit
duplicate, strict leaves it alone.

**Qualified in CI** (job "Synthetic staging rehearsal (gate E)"): the
production server in staging mode is driven over HTTP by
`web/scripts/staging-rehearsal.mjs` (38 checks), and pointed at a database with
a credential it refuses every query and creates nothing. On Postgres:
`web/lib/staging.db.strict.test.ts` (the process network replaced by a
tripwire that no request reaches).

**On Vercel** (no new resources):

1. Neon: an empty database for staging that the staging connection string
   **cannot** reach production with: ideally a separate Neon project; within
   the same project, a dedicated role that can connect only to the staging
   database (`CREATE ROLE h2g_staging LOGIN PASSWORD …; GRANT CONNECT,
   CREATE ON DATABASE h2g_staging TO h2g_staging; REVOKE CONNECT ON DATABASE
   <production> FROM PUBLIC;` and grant production only to its own role).
   Never the default owner role, never a branch of production.
2. Vercel project (Root Directory `web`): environment variables scoped to
   **Preview**, ideally to the branch `migration/strict-inplace-20261127`:
   `H2G_STAGING=synthetic`, `DATABASE_URL=<staging database>`,
   `H2G_PASSWORD=<staging-only password>`, `HEVY2GARMIN_SECRET=<random>`,
   `CRON_SECRET=<random>`. Make sure no Preview-scoped `POSTGRES_URL` /
   `DATABASE_URL` of production applies to that branch (a branch-specific value
   wins; the guard refuses a production database regardless). Never set Garmin
   or Hevy credentials, `H2G_STRICT_AUTOMATIC` or `GARMIN_LOGIN_WORKER_URL` there.
3. Create a preview deployment of the branch (Git deployments are off, so it is
   created explicitly: dashboard "Redeploy"/CLI `vercel deploy`/API). Keep
   Vercel Deployment Protection on.
4. Run the rehearsal against it:
   `H2G_REHEARSAL_URL=https://<preview> H2G_REHEARSAL_PASSWORD=<staging password> node web/scripts/staging-rehearsal.mjs`
   (add `H2G_REHEARSAL_BYPASS` when Deployment Protection is on). It refuses to
   run unless the target reports itself as synthetic staging.
5. Click through the dashboard: the banner, Preview, Sync now, the strict panel
   (stop, lift, reconcile, restore), the duplicate audit. The simulated accounts
   show as connected. Live sync and batch sync stay held, because staging refuses
   `H2G_STRICT_AUTOMATIC`; the two-step batch confirmation is covered by
   `web/components/audit-controls.test.tsx`. `GET /api/staging/status` shows
   every simulated request.

## 7a. Gate E as set up and qualified on Vercel (2026-11-27)

Synthetic data only. No real credential was entered or read, nothing reached
Garmin or Hevy, and the production project and its database were not changed.

**Setup** (team `xantic21s-projects`, Hobby plan, no new paid resource):

| Item | State |
| --- | --- |
| Vercel project | `hevy2garmin-staging` (`prj_ZEpBc7oLBgJ2pl619AgyExNypDKa`), separate from production. **No Git repository linked**, so no branch is ever deployed automatically; each preview is created explicitly from a commit. Root Directory `web`, files outside the root included, install/build as `web/vercel.json`, Ignored Build Step `node scripts/vercel-ignore.mjs`, Node 22.x |
| Protection | Vercel Authentication on every deployment (`all_except_custom_domains`; no custom domain). No automation bypass left (the one used for the rehearsal was revoked afterwards) |
| Variables (Preview only; nothing for Production or Development) | `H2G_STAGING=synthetic`, `H2G_UPDATE_CHECK=off`; `H2G_PASSWORD`, `HEVY2GARMIN_SECRET`, `CRON_SECRET` as Sensitive, staging-only random values; the 18 Neon variables of store `store_Q12dNmiooBZRWrIP`, Sensitive. No Garmin/Hevy/GitHub variable, no `H2G_CREDENTIALS_KEY`, no `H2G_STRICT_AUTOMATIC`, nothing from production |
| Database | Neon project `green-smoke-61642188` (free plan, `fra1`) — a separate Neon project, so its roles and connection strings cannot reach the production project `muddy-block-72846077`. Connected to the staging project only, for Preview only |
| Production | `hevy2garmin` (`prj_3avsQM6o1KUXOvgDU2MZYFRKAPS7`) unchanged against the baseline taken before any staging work: `updatedAt` 1795749432375, latest deployment `dpl_3xaUyy9uvxcNnJQPUYHnjeFJibjA` (main 5e36566), the same 22 variable ids and timestamps; its Neon store is still connected to it alone. No deployment of this branch exists there |

**Deployments of the staging project.**

| Deployment | What happened |
| --- | --- |
| `dpl_6boDf6wGSETyLveAmsaRJYeXMoB4` | Vercel creates the *first* deployment of a project without a Git link as **production**, whatever the request says. The Ignored Build Step refused it (`[quarantine] build skipped … VERCEL_ENV=production, H2G_STAGING=unset`): canceled after about a second, nothing built, nothing served. Proof that the build quarantine works on Vercel itself |
| `dpl_BBHBisAVcjvfw8gDCYdD99dN9B3N` | preview of 37c16b1 built before the database was connected; READY, not used |
| `dpl_4JR3unrcMBQjGdngW2VLdFGyKQUr` | preview of 37c16b1 (code = candidate 73e134a) with the database: build log `[quarantine] synthetic staging preview: building`, engine digest `ea30e153…4cbe3c`, "Engine identity verified"; rehearsal 38/38 |
| `dpl_CQ5z44kWf9gLa35rM4RPLLQUVWsp` | preview of 0a32304 (the deny-list fix from the independent isolation audit): `/api/version` reports 0a32304; rehearsal 38/38 |
| `dpl_9dYbb1TKXSgMQF655d3XYHMKmfgD` | preview of 6dd7002 (gate F mode, first candidate): rehearsal 38/38 |
| `dpl_31VrTq6riv2Q1Lijz1qqUzA12B93` | **the current qualified preview, 8ebd30d** (gate F after re-audit #3): `/api/version` reports 8ebd30d; rehearsal 38/38; same-origin check verified behind Vercel's proxy with a real session (own origin 200, other origins 403, non-JSON 415). Branch alias `hevy2garmin-staging-git-migration-str-9ef2d5-xantic21s-projects.vercel.app` pointed here until the next one |
| `dpl_F2aSPGjMVpJ7mMBMtdJBFZSgadMb` | preview of 18d5243 (documentation head of code a1e9a2d): `/api/version` reports 18d5243; rehearsal 38/38. Later previews are recorded on PR #11 |

**Results.**

| Check | Result |
| --- | --- |
| Without Vercel sign-in | `/`, `/api/staging/status`, `/api/session-epoch`, `/api/strict/credentials`, `/api/cron/sync` and `POST /api/staging/seed` all end at Vercel Authentication (302 to the SSO page); the app is never reached. The revoked bypass token also gets 302 |
| Rehearsal (`staging-rehearsal.mjs`, temporary automation bypass, one per run, each revoked right after) | **38/38** on every code candidate: 37c16b1, 0a32304, 6dd7002, 8ebd30d, a1e9a2d (same staging database, marker unchanged): credential routes 423 (POST and GET), destructive routes 423, every scenario, outage → uncertain → reconcile without a write, mismatch → freeze → restore, read-only duplicate audit |
| Database was empty and is staging-only | the guard accepted it only because it held no row in any app table, and marked it at the first request (`2026-11-27T21:42:30Z`); 0 credential rows; automatic sync off |
| Network | 90 simulated requests, only to the in-process `api.hevyapp.com` / `connectapi.garmin.com`; 0 to any other host; every write a sets or name/description PUT on a synthetic activity 91000xx |
| Firewall | enforcement self-test passes through the global `fetch`. It reports `outermost: false` on Vercel: Next.js 16 patches the global `fetch` once per process after instrumentation installed the firewall, so the firewall sits inside Next's wrapper (still on every request's path); `ensureStrictFirewall` wraps once more on top before any Garmin client is built. Expected, no action |
| Independent isolation check | separate read-only agent: staging isolated, production unchanged; 15/16 claims confirmed from Vercel's records, the 16th (no bypass left) verified directly. One LOW finding fixed (0a32304), one MEDIUM production-configuration finding left to the owner (below). Details `docs/STRICT_REAUDIT_ROUND2.md` §5 |

**Owner notes.**

- To click through: open the branch alias above, sign in with Vercel, then
  the dashboard asks for the staging `H2G_PASSWORD`. It is stored as
  Sensitive and cannot be read back from Vercel; set a new Preview value in
  the staging project's settings and redeploy if needed.
- A new preview after code changes: create it explicitly from the commit (no
  Git link). Never give the staging project production variables.
- In the production project, `GARMIN_PASSWORD` is stored as type
  "encrypted" (readable in the dashboard; Vercel flags it `readable-secret`),
  unlike its other secrets (Sensitive). Not changed here (production
  untouched); the owner may re-create it as Sensitive. The dashboard never
  reads it (staging only names it, to refuse it).
- **Recommended (production, owner)**: the production project hands
  `HEVY_API_KEY`, `GARMIN_*`, `GITHUB_PAT` and the production database to
  **Preview** builds too, so every branch of main gets a preview with real
  credentials. This branch is kept out only by its root `vercel.json`
  (pinned by a test). Scope those variables to Production only, or turn
  preview deployments off in that project.
- When gate E is no longer needed, delete the staging project and its Neon
  store; nothing else depends on them.

## 8. Production go-live (gate G) and the retired gate F

**Owner decision, 28.11.2026.** Gate F, one real activity on a separate local
setup (launcher, container or a new Neon database on the owner's computer), is
retired. Its first real write is now the first manual sync of the go-live, on
the existing fork, Vercel project and Neon database. The gate F mode, its
Windows launcher, its container script, its CI jobs and its negative controls
were removed with it. The engine, the dashboard and every strict safeguard
stay as qualified; gate F's audit record stays in
[STRICT_GATE_F.md](STRICT_GATE_F.md).

Gate G has two steps, never merged into one:

| | Step 1: cutover, manual sync only | Step 2: automatic sync |
| --- | --- | --- |
| Owner act | one commissioning approval (`H2G_PASSWORD`, `H2G_CREDENTIALS_KEY`, `GO Inbetriebnahme <commit>`), then one real manual activity and its confirmation | sync start date, `CRON_SECRET`, `GO Auto-Sync`, only after a verified read-back |
| Switch | `H2G_PRODUCTION_CUTOVER=approved-by-owner` lifts the build gate (`web/scripts/vercel-ignore.mjs`, `web/next.config.ts`) and the runtime quarantine for the Vercel production deployment | `H2G_STRICT_AUTOMATIC=enabled-by-owner` |
| What may write | single workouts, by hand: a live run names the workout and carries the plan hash of its preview. Without either, it is refused before any read. With a plan that no longer matches the preview, it is refused after the reads and before any write | additionally the daily Vercel Cron (`web/vercel.json`, 04:17 UTC), the webhook and batch sync |
| Enforced in code | live batch sync, cron and webhook runs are refused until the ledger holds a verified merge (engine), a sync start date is set (dashboard) and the owner flag is set; until step 2 only single workouts can be merged | same checks on every run |
| Check after a merge | strict panel → Protection details → Recent merges → **Evidence**: original backup, journaled intent and a fresh read-back compared; verdict OK only when every comparison ran and passed | same |
| Undo | strict panel → Protection details → Recent merges → **Restore original…** (typed `RESTORE <journal id>`), read back | same |

**Automatic run record** (IIOA-HEVY2GARMIN-01).

- **What is recorded.** Every authorized cron or webhook run that reaches the database writes one row to the dashboard's Sync log and one log line with the same fields (a run whose database is unreachable answers 503 and writes no row; a row whose write fails is logged as not written):
  - the label `cron · <outcome>` (or `webhook · <outcome>`);
  - the outcome is one of: locked, merged, nothing to do, waiting, needs review, refused, failed or unknown;
  - its synced, skipped and failed counts.
- **What is never recorded.** Neither the row nor the line carries a workout id, title, activity or Garmin value. An engine status the code does not know reads "unknown" and counts as failed.
- **Unauthorised requests.** A request without `CRON_SECRET` or with a wrong bearer writes nothing, because it never opens the database.
- **Failures.** A failed record never changes the answer.
- **Why.** Before this, a run that merged nothing left no trace once Vercel Hobby's one-hour runtime logs had expired (first scheduled run, 30.11.2026).
- **When it applies.** It takes effect in production with the next deployment.

**Migration.** The production database is the one the legacy app used. The
first request of the new deployment runs the additive bootstrap (§5): new
strict tables, triggers and indexes; no upstream table is dropped or altered,
and no row is changed. Stored credentials are not migrated implicitly: strict
mode refuses plaintext ones until the owner clicks **Encrypt stored
credentials**, or reconnects. `web/lib/db-qualification.db.test.ts` proves
this on the previous fork main's exact schema with synthetic rows: legacy
rows are byte-identical afterwards, a second run changes nothing, the columns
an older build reads stay, and pg_dump/pg_restore round-trips everything. The
go-live therefore needs no database rollback; Neon's point-in-time restore
stays the last resort for the whole database.

**Qualification of the go-live candidate** (synthetic only). Unchanged in behavior: the
read-back, the backups, the journal, the vault and the staging isolation. The
engine gained the first-sync gate and lost the gate F pin. Everything was re-run
in full; the deployment, authentication and security delta was qualified anew.

| Check | Result |
| --- | --- |
| Engine / web incl. Postgres / pytest SQLite, Postgres / ruff, tsc, eslint | 597 / 1036 / 484, 491 / clean (candidate `dbb24df`) |
| Negative controls | 108: 107 caught, 1 documented equivalent (R1e) |
| Synthetic rehearsal of the go-live path, CI and the Vercel staging preview | 52/52: before the first verified merge "Sync all", the `batch=1` loop and an untargeted sync are refused; cron and webhook answer 423 for the missing owner flag (staging forbids it). The manual sync is bound to its preview; Evidence OK (merged); Restore original; Evidence OK (original). Without a start date "Sync all" is refused, and with one it is still refused without the owner flag |
| Vercel build gate on the staging project | production without `H2G_PRODUCTION_CUTOVER`: build skipped by the Ignored Build Step; with it: the Ignored Build Step and `next.config.ts` let the build pass (cancelled afterwards, so no production instance remains); the variable is set to `off` again |
| Independent audit (separate agent, read-only) | 4 MEDIUM and 5 LOW found and closed (legacy mode in production refused; evidence verdict computed from the latest entries; live manual runs bound to the preview's plan; missing controls added); the re-audit's 3 LOW leftovers closed; the final re-audit's "Sync all" gap closed (it now also needs the owner flag) and its wording findings corrected; no HIGH |

Not shown on Vercel: the production runtime start itself. The runtime
quarantine's unit tests cover it, not a running server, and it is checked
read-only right after the go-live. A real Garmin or Hevy account is not
shown either.

The step-by-step sequence is [OWNER_RUNBOOK.md](OWNER_RUNBOOK.md) blocks B and C.

## 9. Security notes

- Session: HMAC-signed cookie, 30-day TTL, "sign out everywhere" epoch; argon2
  password hash supported (`H2G_PASSWORD_HASH`, preferred over plain
  `H2G_PASSWORD`, whose comparison is constant-time but length-revealing).
  Login rate limit per IP (5 failures) and global (50).
- Cron/webhook: bearer `CRON_SECRET`, constant-time everywhere.
- Garmin tokens, the Hevy key and a GitHub token are sealed in
  `platform_credentials` (AES-256-GCM, §13). This protects against a leaked
  database, branch, dump or backup **without** the deployment's environment.
  It does not protect against a compromised deployment (the key and the
  database URL are both there): keep environment access to the owner.
- No third-party telemetry by default: the visit/error collector runs only
  when `COLLECTOR_URL` and `COLLECTOR_TOKEN` are both set.
- No live credentials in CI: every secret there is a synthetic placeholder.

## 10. Dependencies (npm audit / pip-audit, re-run 2026-11-27 on the gate F candidate, the dashboard again on 2026-11-28, `universal/` on 2026-11-29 on main `f09a4af`)

| Package set | Production | All | Note |
| --- | --- | --- | --- |
| `typescript/` engine | 0 | 0 | vitest 5.0.5; vite 8.4.4 (19.12, see below) |
| `web/` dashboard | 0 | 0 | vitest 4.1.12; axe-core 4.13.0 (development, accessibility gate); soma-style removed (it pulled react-native/metro/image-size) |
| Python (`requirements.txt`) | 0 | — | pip-audit |
| Expo app (`universal/`) | — | — | removed from this fork on 23.12.2026 (below) |

GitHub Dependabot, 29.11.2026:

- Alert #1 (critical, vitest < 3.2.6) closed when #11 reached main.
- Alerts #3 and #4 (image-size) and #6 (minimatch) closed with #15.
- Open: #5 (high) and #2 (medium), both decode-uri-component in `universal/`.
  They are RELEASE_CYCLE: they stay open and visible, are not dismissed, and
  are fixed by the compatible Expo SDK 58 upgrade, as in the table above. That
  upgrade also removes the minimatch override. `universal/` is not deployed and
  is never built or published by CI.

09.12.2026: Dependabot security PRs #27 to #31 merged one at a time, each after
green CI on its head and on main (main `89be7a5`, CI green). They are lockfile
only: in `web/` development tools only (minimatch, cross-spawn, unused optional
peers of vite removed), so the deployed runtime is unchanged; in `universal/`
ws, terser and cross-spawn, plus stray SDK 58 entries removed. Alerts #7 and
#9 to #17 closed. Alert #8 (minimatch 11.0.9 in `universal/`, low) could not be
updated by Dependabot because of the override above; the override and the
hoisted copy move to 11.0.10. Open afterwards: only #5 and #2 (RELEASE_CYCLE).

18.12.2026: alerts #18, #19 and #20 (css-what 6.2.2 in `universal/`, all
medium; fixed only in 8.1.0) are RELEASE_CYCLE as well.

- Why there is no compatible fix: the only path is `react-native-svg` 15.15.4
  (pinned by Expo SDK 57) → `css-select` 5.2.2 → `css-what` 6.2.2.
  - Every `react-native-svg` release up to 15.16.2, and its upstream `main`,
    still requires `css-select ^5.1.0`.
  - `css-select` 5.x requires `css-what ^6.1.0`, and there is no patched 6.x.
  - `react-native-svg` cannot be dropped: `soma-style` draws `Sparkline`,
    `Ring` and `TabBar` with it, and the app uses `Sparkline`.
  - A fix would need an override outside a declared range, which is not done.
- What Dependabot reports: the security update ends with
  `security_update_not_possible` (run 50006207009, 17.12.2026; latest
  installable 6.2.2). The conflicting dependencies are `react-native-svg@15.15.4`
  and `soma-style@1.3.0` (its `react-native-svg` peer), both via
  `css-select@5.2.2`.
- Why the vulnerable code is not reachable:
  - `css-select` is required only by `react-native-svg`'s `css` module
    (`lib/module/css/css.js`, `lib/commonjs/css/css.js`; the `SvgCss` and
    `SvgCssUri` components), which is published as the separate entry
    `react-native-svg/css`.
  - The package's main entry does not reference it, and no module outside
    `css/` imports it. This holds for `lib/module/index.js`,
    `lib/commonjs/index.js` and `src/index.ts`; Metro resolves the last one
    through the `react-native` field.
  - `soma-style` imports only the main entry (`Svg`, `Circle`, `Line`,
    `Polyline`).
  - No file in `universal/src` or `soma-style` imports `react-native-svg/css`,
    `SvgCss`, `css-select` or `css-what`, so Metro never bundles it.
  - `universal/` is not deployed.
- Next step: the alerts stay open and visible, are not dismissed, and are
  resolved by a compatible `react-native-svg` release on `css-select` ≥ 7
  (re-checked at the Expo SDK 58 upgrade).

19.12.2026: alerts #21 (`typescript/`) and #23 (`universal/`), both critical
(GHSA-p4f5-76q4-ffq7, a network-exposed Vite development server permits remote
code execution; vite ≥ 8.3.0 < 8.3.7), are fixed by a lockfile-only update.

- vite 8.3.5 → 8.4.4 with its own dependencies (rolldown 1.5.1, postcss
  8.5.35, @oxc-project/types 0.163.0, source-map-js 1.3.0, two new optional
  development entries). These are the same versions `web/` already has since
  #33 (alert #22).
- The update stays inside vitest's declared `^6 || ^7 || ^8` range, with no
  override and no `package.json` change.
- vite is a development dependency of vitest only, so the deployed runtime and
  `web/package-lock.json` are unchanged.
- npm audit afterwards: `typescript/` 0. In `universal/`, only the
  RELEASE_CYCLE chains above remain (decode-uri-component and css-what).

22.12.2026: one maintenance update for the open `npm audit` findings.

- `web/`: GHSA-rfgr-cjwv-66j6 (semver, range-parsing ReDoS) is fixed by a
  lockfile-only update, 6.3.1 → 6.3.2 (development tools) and 7.8.5 → 7.8.6.
  7.8.x is also in the production install, only as a dependency of `sharp`
  (optional dependency of Next.js). `sharp` passes it version strings from its
  own manifest, Node and libvips, never request data, so the finding was not
  reachable. npm audit afterwards: `web/` 0.
- `typescript/` (npm audit) and Python (`pip-audit -r requirements.txt`): 0.
- `universal/`: no dependency change. Its findings stay open and visible:
  - `decode-uri-component` and `css-what`: RELEASE_CYCLE as above, still
    without a compatible fix.
  - `plist` 3.1.1 (GHSA-rwwr-mcmf-whxp, recursion in the binary property-list
    parser; fixed only in 5.0.1): 3.1.1 has no binary parser (it parses XML
    only; the binary parser arrived in 5.0.0), so the reported code is absent.
    It comes from `expo-splash-screen` → `@expo/config-plugins` → `xcode` →
    `simple-plist`, which requires `plist ^3.0.5`; 5.x is ESM-only and outside
    that range, so no override is made. Re-check at the Expo SDK 58 upgrade.

22.12.2026: `universal/` is on Expo SDK 58 (`expo` 58.1.5, React 19.3.0,
React Native 0.88.2), the trigger recorded above (F-H2G-02).

- `decode-uri-component` is gone (`expo-router` 58 drops `query-string`), and so
  is the `postcss-selector-parser` finding. npm audit: 20 before, 16 after.
- The `minimatch` override stays. Without it `@expo/fingerprint` 0.22.0
  resolves to 10.2.6, which has two findings fixed only in 11.x.
- Still open, without a compatible fix (RELEASE_CYCLE):
  - `css-what` 6.2.2 and `domutils` 3.2.2: `react-native-svg` 15.16.0 still uses
    `css-select` 5, and the fixed versions (`css-what` 8.1.0, `domutils` 4.1.0)
    are outside its ranges. Both belong to the `css` entry of
    `react-native-svg`, which the app does not import; neither is in the
    Android bundle.
  - `plist` 3.1.1: as described above.
- React Native 0.88 no longer reports `unspecified` as a color scheme;
  `useTheme` now falls back to the light theme for no preference.
- Checked: typecheck, lint, tests, `expo export` for Android, iOS and web. No
  run on a device or simulator.

## 10a. Retries

- **Garmin writes are never resent.** After a request left, only a read-back
  decides (journal, `reconcile`).
- **Nothing sent, try again.** A workout whose attempt failed before anything was
  journaled keeps its claim, records why, and is tried again by a later
  untargeted run, after the workouts that were never tried; among several, the
  one tried longest ago goes first.
- **Garmin unreadable:** the result says `garminUnavailable`. At a rate limit,
  batch sync, cron and webhook stop instead of asking for the next workout; a
  failed listing stops them the second time. The sync log says "garmin
  unavailable" for an automatic run that ends on one.
- **Garmin reads** wait out a rate limit within 15 s per call in a route.
- **Hevy reads** make at most five attempts on 429, 5xx and network errors,
  within 25 s per request and 10 s per attempt. A rejected key is not retried.
- **Hevy history in a live run:** all pages within 40 s of its start, or the run
  ends with an error and writes nothing. At about ten workouts a second this
  covers about 300 workouts; beyond that, raise the page reading before relying on it.

23.12.2026: the owner decided to remove the unused Expo app (`universal/`) from
this fork. It was never deployed, built or published from here. Its ten open
advisories (css-what, domutils, plist) leave with its lockfile; the entries above
remain as the record. Upstream keeps the app; see
[STRICT_MERGE_MIGRATION.md](STRICT_MERGE_MIGRATION.md), "Upstream ports".

25.12.2026: every package is on its newest compatible minor or patch release, and
vitest 5 (tests only) and libsodium-wrappers 0.9 are taken. npm audit and
pip-audit report nothing. Major releases not taken, looked at again with the next
upstream port:

| Release | In daily use | Why not now |
| --- | --- | --- |
| eslint 10 | nothing, a development tool | the plugins inside `eslint-config-next` do not declare support for it, so it installs only over their peer ranges |
| TypeScript 7 | nothing, faster type checks in development | `typescript-eslint` supports TypeScript below 6.1 |
| postgres 4 (database driver) | no change known that the app needs | tests pass, but not against the pooled production database, under the strict ledger; 3.4 is still maintained (3.4.11, 08.12.2026) |
| garmin-auth 0.9 (sign-in library) | a list of sign-in statuses | otherwise it adds the Garmin photo upload, a write class this fork excludes |
| `@types/node` 26 | nothing | the types follow the Node 22 the app runs on |

## 11. Upstream cutover blockers

- **#475** (web never created its schema): fixed upstream by `web/lib/schema.ts`;
  proven by CI "Web against an empty database" (write round-trip, all ten
  bootstrap tables including `hevy_workouts`) and here extended to the strict
  tables and triggers.
- **#473** (auth middleware answered `/api/cron/*` with 401): `/api/cron` is a
  public path in `web/proxy.ts` with its own constant-time bearer check; the
  strict cron route answers 423 without the owner gate (CI-checked).

## 12a. Dry run: exact side effects (review round 2, finding 5)

A dry run ("Preview", `POST /api/sync` without `live`, the candidate list, the
duplicate audit) never writes to a Garmin activity and records no sync state
(bindings, backups, journal, locks, `synced_workouts`, `sync_log`, Hevy key
status). It is **not** free of every side effect:

| Side effect | When | Why it cannot be removed | Data at risk |
| --- | --- | --- | --- |
| Schema bootstrap DDL (`web/lib/schema.ts`) | first query of every process | `CREATE … IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION strict_backups_refuse_change` (rewrites the same definition in the catalog). On a complete schema no row changes; on an empty or older database the missing tables/columns are created — a migration, so run it deliberately (deploy step) before the first preview | none (additive, idempotent; migration test) |
| Garmin token check | when the Garmin client is built (once per process) | `GET /userprofile-service/socialProfile` (read); on a 401 a `POST diauth.garmin.com` token grant | none (authentication, not activity data) |
| Garmin token row write | (a) Garmin **rotated** the tokens during the run (refresh after a 401); (b) the row's `status` is not `active` (it is set back to `active`, with new ciphertext and `connected_at`). Unchanged tokens on an active row — nested or in the legacy flat shape — are never rewritten | (a) Garmin invalidates the old refresh token; not saving would lose the login. (b) upstream garmin-auth restores the status so a working login is not reported as disconnected | the credential row (sealed) |
| Garmin token row delete | when garmin-auth classifies the answer to its token check as a rejection: an authentication error with status 400, 401, 403 or none (`isTokenRejection`). A 403 can also come from a CDN or bot block rather than from Garmin's token check | upstream garmin-auth behavior: a rejected token is treated as stale | the credential row; re-login needed |

Closed in round 2: unchanged tokens are no longer re-saved (`EncryptedTokenStore.save`
compares first; previously every client build rewrote the row and
`connected_at`), credential reads never migrate or re-seal (explicit §13
action only), and the flat-row normalization does not run in strict mode.

## 12. Known limits

- If Garmin normalizes a missing weight/reps to 0 (or the reverse), read-back
  reports a mismatch, the write freezes for review and the backup can be
  restored. Fail-closed by design until the first real merges show Garmin's behavior.
- Warm-ups are written as ACTIVE sets (Garmin's set model has no warm-up flag;
  the watch records them too). Cardio distance is not representable in sets
  and is kept in the journal and description only.
- A Garmin listing of 50 activities for the search window is treated as
  possibly truncated and not decided on.
- The daily automatic run (Hobby allows one cron a day) merges at most one
  workout. A day with two workouts leaves the second for the next run, or for
  batch sync or a single manual sync. Each request reads the Hevy history once
  and starts no further workout after 20 s; Garmin's rate-limit backoff is
  capped at 15 s per call, so a request ends inside the 60 s function limit.
- The sync start date is the start of that day in UTC, compared with each
  workout's start time.
- Hevy supersets are assumed to be performed round by round (A1, B1, A2, B2),
  which is how Hevy runs them and the order the watch records. A superset
  performed in another order is labeled in that round order; the original
  watch sets stay in the backup and can be restored.

## 13. Credential vault: keys, migration, rotation

**Threat model.** Sealing protects the Garmin DI tokens, the Hevy API key and
a GitHub token against anyone who obtains the database without the
deployment's environment: a shared Neon branch, a leaked connection string, a
dump, a backup. Each row is an AES-256-GCM envelope
`{h2g_enc:"h2g-aesgcm-v1", kid, iv, tag, ct}` with a fresh 96-bit IV and the
AAD `h2g-credentials:v1:<platform>` (a row copied to another platform does not
open). Activity data, the ledger and the original backups are not encrypted
by this key; losing the key costs a Garmin re-login and re-entering the Hevy
key, never workout data.

**First setup / migration of existing plaintext credentials**

1. Generate a key on a trusted machine: `openssl rand -base64 32`. Store it in
   the password manager. Use a different key per environment.
2. Set it as a *sensitive* environment variable `H2G_CREDENTIALS_KEY` of that
   environment only (Vercel: Project → Settings → Environment Variables,
   scope "Production" or "Preview", never "All"). Redeploy.
3. Dashboard → Strict panel → "Stored credentials" shows the state. With
   plaintext rows it reads "*n* not encrypted" and strict mode does not use
   them; press "Encrypt stored credentials…" (typed `ENCRYPT`; the same as
   `POST /api/strict/credentials {"confirm":"ENCRYPT"}`). Each row is a
   compare-and-set, so a concurrent login is never overwritten; a row that
   cannot be opened is reported and left untouched.
4. The line must read "Encrypted". Take a new encrypted backup (§5) and
   delete every older, plaintext backup.

**Rotation** (yearly, or at once if the key may have leaked)

1. New key as `H2G_CREDENTIALS_KEY`, the old one appended to
   `H2G_CREDENTIALS_KEYS_PREVIOUS`; redeploy. Every row still opens; the line
   reads "*n* on old key".
2. "Encrypt stored credentials…" re-seals every row with the new key.
3. When the line reads "Encrypted", remove the old key from
   `H2G_CREDENTIALS_KEYS_PREVIOUS`, redeploy, take a new backup.
4. If the key leaked together with the database, rotation is not enough:
   also sign in to Garmin again (new tokens) and issue a new Hevy API key.

**Failure modes.** No key in strict mode: credentials are neither accepted
(sign-in, Hevy key and ticket routes answer 503 before anything is sent) nor
used. A key that opens no row ("Cannot open"): the previous key is missing
from `H2G_CREDENTIALS_KEYS_PREVIOUS`. A malformed key or one equal to another
secret (compared as text and as decoded key bytes, base64 and base64url
alike, previous keys and `H2G_PASSWORD_HASH` included): every use of the
vault throws rather than guess. Envelopes with a non-96-bit IV or a tag
shorter than 128 bits are refused. Migration seals only the credential
platforms (`hevy`, `garmin`, `garmin_tokens`, `github`); other rows (the Python
package's `auto_sync` settings) stay as they are, and a credential row that is
not an object is reported as unsupported, never replaced.

**Python package.** It is not part of this deployment and must not run
against its database: its token store would overwrite a sealed
`garmin_tokens` row with plaintext. It has no access to the key by design. It recognizes the
envelope, never mistakes it for a credential, and falls back to
`HEVY_API_KEY` / `GITHUB_PAT` (`credentials_sealed` in `config.py`). The
Python dashboard is not part of this deployment.

## 14. Production hardening (owner, before the go-live)

Read-only findings on the production project `hevy2garmin`
(`prj_3avsQM6o1KUXOvgDU2MZYFRKAPS7`) and main, 2026-11-27. Nothing was changed.

| # | Finding | Consequence |
| --- | --- | --- |
| H1 | main (the legacy Python app) declares a **Vercel Cron**: `GET /api/cron/sync` daily at 08:00 UTC, which runs the legacy one-workout sync (FIT upload). The project has no `CRON_SECRET`. Whether it succeeds today is not visible (Hobby keeps runtime logs for one hour) | it can upload the gate F workout as a second activity, and keeps the legacy upload path alive |
| H2 | All 22 variables target **Production and Preview**: the 18 Neon variables of the production database, `HEVY_API_KEY`, `GARMIN_EMAIL`, `GARMIN_PASSWORD` (stored readable, Vercel flags it `readable-secret`), `GITHUB_PAT` | every preview build gets the production database and real credentials |
| H3 | main's `vercel.json` has no `git.deploymentEnabled: false`, so **every branch pushed to the repository builds a preview** in this project with those credentials (26 previews from 25 branches exist). This branch is excluded only by its own root `vercel.json` (pinned by a test) | until H2 is fixed, push no new branch from main |
| H4 | 40 deployments (14 production, 26 preview), all created by the owner, all behind Vercel Authentication, none from a fork or Dependabot. **Each keeps the variables it was built with**: changing a variable's targets later does not remove them from existing deployments | old previews keep a working production database connection string |
| H5 | `GARMIN_PASSWORD`/`GARMIN_EMAIL` are read only by the legacy app (fallback password login; its setup also stores email and password in `platform_credentials`). The strict dashboard never reads them; gate F refuses to start with them set | not needed for gate F or G; no migration to Sensitive needed, delete them |
| H6 | `GITHUB_PAT` lets the legacy app write `.github/workflows/sync.yml` (repository write). In strict mode the routes that use it are locked | not needed; a write-capable token in 40 deployment snapshots |
| H7 | The legacy setup obtains Garmin tokens through the shared upstream Worker (`hevy2garmin-exchange-di.gkos.workers.dev`), which sees the tokens it issues. The production database may hold them and other credentials in plain text (not inspected: no database access was used) | the new dashboard signs in directly and refuses plaintext credentials. The password change is the strongest available step; whether it revokes tokens already issued is not verified, so also sign out of other sessions where Garmin offers it |

**Rotation: required** for `GITHUB_PAT` (revoke) and the **Garmin password**
(stored readable since July, present in 40 deployment snapshots, possibly in
plain text in the production database; changing it also cuts the legacy
app's fallback login). **Recommended** for the Hevy API key (regenerate; the
new key goes only into the sealed vault of the new dashboard). The production **Neon
password** needs rotating only if any old deployment is kept (step 4);
otherwise the database stays reachable only from the current production
deployment, which is retired at gate G. No compromise was found; the
rotation follows from secrets having been stored readable and copied into
immutable snapshots.

**Owner steps** (Vercel dashboard, about 15 minutes; each is reversible except
deletions and rotations):

1. **Stop the legacy sync**: project `hevy2garmin` → Settings → Cron Jobs →
   *Disable Cron Jobs*.
2. **Database to Production only**: Storage → `neon-champagne-mountain` →
   Projects → `hevy2garmin` → environments: only *Production* (all 18 variables
   at once).
3. **Credentials**: Settings → Environment Variables: delete `GITHUB_PAT`,
   `GARMIN_EMAIL`, `GARMIN_PASSWORD`; `HEVY_API_KEY` → *Production* only (or
   delete it; the legacy app keeps its own copy in its database). Should you
   ever keep a secret there, re-create it as *Sensitive*, Production only.
4. **Old deployments**: Deployments → select every deployment except the current
   production one (`dpl_3xaUyy9uvxcNnJQPUYHnjeFJibjA`, main 5e36566) → Delete.
   They are legacy builds; strict mode never rolls back to them.
5. **Rotate**: revoke the GitHub token used as `GITHUB_PAT`; change the Garmin
   account password (sign in again on the phone app if asked); regenerate the
   Hevy API key.
6. Tell Claude: it re-checks read-only (cron state, variable targets,
   deployment list, no new preview) and records the result here.

Until step 2–3 are done, do not push any branch other than
`migration/strict-inplace-20261127`.

**Outcome (28.11.2026).** The owner confirmed every step (PR #11 comments
7238714843 and 7238742921), with one exception: the **Garmin password was not
changed**.

That is an **owner risk acceptance** for step 7 only, recorded as an exception
and not as a passed rotation. The rotation this section classified as required
therefore did not happen. Every other control stays binding, and the go-live
has no rotation precondition: the dashboard signs in to Garmin with MFA and
seals the tokens in its vault.

Residual risk: a copy of the old password from a deleted snapshot, or a session
that is still open. Neither is invalidated. On any sign of misuse, the password
is changed at once.

Read back by Claude:

| Item | State |
| --- | --- |
| Deployments | one left, `dpl_4HByTtU3rQTNzMYgQCvnWkieSJe5` (production, main `5e36566`, redeployed 28.11. 11:21 UTC); no preview |
| Neon variables | all 18 target Production only, re-issued 11:36 UTC |
| `HEVY_API_KEY` | Production only |
| `GITHUB_PAT`, `GARMIN_EMAIL`, `GARMIN_PASSWORD` | deleted |
| Cron setting, token revocation, repository secret, Hevy key | not readable with the tools available; owner-attested |
