# Strict in-place merge: migration contract and record

> **Status, 29.11.2026: live.** The migration went into the owner's production through gate G ([STRICT_OPERATIONS.md](STRICT_OPERATIONS.md) §3). The inputs, the contract and the gates below are kept as approved. Their quarantine wording describes the state before the go-live; this record is not rewritten.

## Immutable inputs
- Previous fork main: `5e3656637b601c002659602efff82bb3428c9a35` (historical Python package 0.5.17).
- Upstream source: `drkostas/hevy2garmin@b44bdc7c3a34a40fac77c5ec5dd18209f02f6d21`; TypeScript source package 0.15.0, Next.js dashboard.
- The migration candidate preserves the original license and source attribution; fork-specific branding, security policy, safe branch cleanup, portfolio workflows and upstream-only PyPI guard are carried forward. The upstream README is preserved byte-for-byte in docs/brand/UPSTREAM_README_MIGRATION_SNAPSHOT.md.
- Upstream is AGPL-3.0-only from commit `bbc6ce9` (engine 0.26.0, 27 December 2026) on; everything before it stays MIT. Ports stop at that commit unless the owner decides about the license first.
- Upstream automation that publishes packages or acts on upstream repositories is not imported. CI is SHA-pinned, read-only and uses lockfile installs. Old required SQLite/Postgres checks are preserved.
- Vercel auto-deployment is disabled at both candidate root directories, cron removed, Next config blocks Vercel target builds. These are candidate quarantine controls, not evidence about the external Vercel project or the live deployment. No production merge or activation until isolation is verified. *Since the go-live (29.11.2026):* `web/vercel.json` defines one daily cron (`/api/cron/sync`, 04:17 UTC), which the strict owner gate releases. Vercel's Git auto-deployment stays disabled, and a production build runs only with the cutover (`H2G_PRODUCTION_CUTOVER`).

## Strict mode acceptance contract
The initial pure matching and capability helpers are NOT wired into any live path. No sync is approved. The completed mode must:
1. Use one unambiguous original Garmin strength activity (positive native provenance, UTC start, finite timing, no heuristic date-only fallback); preserve the activity ID, HR and native metrics. Unknown/no match, ambiguity, unreadable state or API errors defer rather than upload.
2. Enforce an exclusive durable Hevy-to-Garmin binding and atomic cross-process claims for both IDs. Treat an old pending upload/replace as quarantined, never replay it automatically. Never automatically create a FIT activity or delete an activity in strict mode, including manual/batch/cron/webhook/retry/reconcile/resync/unsync paths and any other runtime entry point. Guard at the actual network boundary, not just UI or mergeOnly.
3. Before any mutation, persist and verify an immutable original-set backup and validated exercise mapping/units. Never overwrite the original with a partially merged copy. After PUT, read back every required field (exercise identifiers, order, sets, reps, weight, units); verify activity ID and preserved metrics. On uncertain outcome, retain backup/journal and block subsequent writes until reconciled. Use readback and controlled recovery instead of blindly retrying. Preserve native timing and existing user notes where appropriate; no misleading estimated HR/calories in descriptions. Distinguish zero/missing and warmups/failure/drop/cardio sets.
4. Ensure the dashboard consumes the exact qualified fork engine bytes, not a different registry build. The pinned upstream web package currently references hevy2garmin ^0.14.0; local 0.15.0 source modifications alone would not reach it. Solve with a reproducible local package dependency and consistent lockfiles, no publication of the upstream npm name.
5. Disable destructive routes and alternate Python/Expo/CLI paths in this deployment unless independently qualified. Strict mode does not silently revert to Replace/Describe/Upload. Dry-run is zero writes including DB and does not claim success. Every automatic path remains off until owner acceptance.
6. Read-only historical duplicate audit; never automatically remove old activities. Separate exact-ID approval and backup are needed for cleanup.
7. Qualify auth, credential storage, scoped tokens, no third-party telemetry by default, database schema/backup/restore, migration and rollback on synthetic data. Verify the fresh-empty DB, existing legacy DB, cron authentication, no live credentials in CI or previews. Review the upstream CUTOVER.md blockers #473 and #475 against current code/tests. Do not copy real data into this public repo.
8. Test adversarially: repeated/out-of-order/concurrent calls, delayed Garmin sync, no watch activity, unknown provenance, duplicate timestamps, same-day workouts, UTC/DST, API 401/429/5xx/timeouts, lost response after PUT, failed backup, incorrect/partial readback, process crash/restart, legacy pending records, cross-user/isolation boundaries. Assert zero upload/delete calls. CI must include required existing checks plus the exact runtime's TypeScript/web tests, synthetic Postgres and integration tests.
9. Verify complete candidate on isolated staging with synthetic data; later one explicitly approved real activity test with before/after evidence and no deletion. Only then activate automatic sync via separate owner gate. Preserve rollback and stop switch.
10. Follow-up: mapping coverage, clear pending/review/error history, accessible mobile dashboard, dependency updates, optional read-only downstream integration.

## Gates
A: snapshot and quarantine; B: end-to-end strict mode; C: synthetic migration and full CI; D: independent review; E: isolated staging; F: one owner-accepted activity; G: separate production activation. No live credentials, paid resources, package publishing or real workout data in this public repository. No production deployment until all relevant gates pass.

**Owner amendment, 28.11.2026.** Gate F is no longer a separate phase with its own local setup. The one explicitly approved real activity of item 9 is the first manual sync after the production cutover (gate G step 1). It has the same before/after evidence, no deletion and the same undo. Automatic sync stays a separate owner gate (gate G step 2), which the code releases only after a verified manual merge. Requirements 1–10 are unchanged.

## Implementation status (qualified on synthetic data; item 9 also records the go-live)

Recorded by the single writer of `migration/strict-inplace-20261127`. The inputs and contract above are unchanged. Details and evidence: [STRICT_OPERATIONS.md](STRICT_OPERATIONS.md); independent review: [STRICT_REAUDIT.md](STRICT_REAUDIT.md).

| Item | Status | Where |
| --- | --- | --- |
| 1 one unambiguous native original, defer otherwise | implemented | `typescript/src/strict/strict-sync.ts`, `strict-merge-policy.ts` |
| 2 exclusive binding, atomic claims, no upload/delete on any path, guard at the network boundary | implemented | `strict/ledger.ts`, `web/lib/strict-ledger-store.ts`, `strict/firewall.ts`, `web/instrumentation.ts`, `web/proxy.ts`, route guards, `src/hevy2garmin/strict_mode.py` |
| 3 verified immutable backup, journal, full read-back, block on uncertainty, controlled recovery | implemented | `strict/strict-sync.ts` (reconcile, confirmed restore), `strict_backups` triggers |
| 4 dashboard runs the exact local engine | implemented | `file:../typescript` copy install, `web/scripts/verify-engine.mjs`, CI |
| 5 destructive routes and alternate paths off; dry run zero writes; automatic off | implemented; dry run: zero Garmin activity writes and zero sync-state/credential changes, with two residuals that cannot be removed without losing the login (Garmin token rotation/rejection) plus the schema bootstrap on the first query of a process — listed exactly in STRICT_OPERATIONS.md §12a | 423 routes and proxy, library guards, Python guard, owner gate; whole-database dry-run test |
| 7a credentials encrypted at rest, separate key, migration, rotation, encrypted backups (review round 2) | implemented, qualified on synthetic data | `web/lib/credential-vault.ts`, `encrypted-token-store.ts`, `/api/strict/credentials`, `web/scripts/backup-crypt.mjs`, STRICT_OPERATIONS.md §13 |
| 7b review round 2 and independent re-audit #2 (lock coverage and fencing, restore reconcile, full fidelity, runtime quarantine, synthetic staging) | closed; 137 negative controls (59 round 2, 2 gate E, 4 kept from gate F for the plan hash and the evidence, 4 config file rights, 9 quality controls Q01–Q09, 3 upstream port controls U01–U03, 2 kept-sets controls K01–K02, 4 restore controls V01–V04, 44 go-live and operations N01–N44, 6 older gaps C01–C06). Of the 108 on the go-live candidate, 107 were caught and 1 is a documented equivalent. N34–N38 came after the go-live with #13 and #14, and N39–N44 with the automatic-run record (IIOA-HEVY2GARMIN-01); each was caught. The controls of the removed gate F code and launcher went with it. The final independent audit of the gate F candidate is closed ([STRICT_GATE_F.md](STRICT_GATE_F.md) §4a). The independent audit of the go-live candidate and its re-audit are closed (STRICT_OPERATIONS.md §8) | [STRICT_REAUDIT_ROUND2.md](STRICT_REAUDIT_ROUND2.md), [STRICT_GATE_F.md](STRICT_GATE_F.md), `tools/maintenance/strict_mutations.py` |
| 6 read-only duplicate audit | implemented | `strict/duplicate-audit.ts`, `/api/strict/duplicate-audit` |
| 7 auth, credentials, schema, backup/restore, migration, rollback on synthetic data; #473/#475 | qualified on synthetic data; the Python CLI's `config.json` (Hevy key, Garmin credentials) is written owner-only and atomically (PES HEVY2GARMIN-F04) | `web/lib/db-qualification.db.test.ts`, login hardening, CI production checks, `src/hevy2garmin/config.py` with `tests/test_config.py` and controls P01–P04 |
| 8 adversarial tests, CI incl. exact runtime, synthetic Postgres and integration | implemented | `typescript/tests/strict/*`, `web/**/*.strict.test.ts`, `*.db.test.ts` |
| 9 isolated staging, one approved real activity, separate activation | E **done** (synthetic, separate Vercel Hobby project with its own Neon project; re-rehearsed 38/38 on every code candidate; isolation verified independently; production unchanged). F **retired** by owner amendment (28.11.2026): the approved real activity is the first manual sync after the cutover. G **done** (29.11.2026). Step 1, cutover with manual sync only: the first manual merge was accepted by the owner. Step 2, automatic sync: enabled by the owner's separate GO, released in code only after a verified manual merge | STRICT_OPERATIONS.md §7a, §8, §14; [OWNER_RUNBOOK.md](OWNER_RUNBOOK.md); history [STRICT_GATE_F.md](STRICT_GATE_F.md) |
| 10 follow-ups | partly | dashboard redesign done; accessible mobile dashboard: automated axe WCAG 2.1 A/AA checks of every page's initial state and 320 px reflow, 0 violations, gated in CI ([PES_EVIDENCE.md](PES_EVIDENCE.md)); a manual screen-reader pass by the owner is recorded for the production build `f408c5f` ([#11](https://github.com/xantic21/hevy2garmin/pull/11#issuecomment-7561483572)); each rebuilt surface needs a new one from the owner; custom mappings are kept in the dashboard under Settings |

## Upstream ports

Rhythm (owner decision of 04.12.2026): at most one qualified port a month, which
bundles all upstream engine releases since the last one and is filtered by the
strict contract. The owner lifted that rhythm once on 23.12.2026 for the port of
engine releases 0.19 to 0.24, planned for January.

| Port | Upstream up to | Left out |
| --- | --- | --- |
| 04.12.2026, engine 0.18.0 | `43d6572` | Hevy photo upload (#237), a new Garmin write class |
| 23.12.2026, engine 0.24.0 | `c953107` | Hevy photo upload; `universal/`; upstream's workflows and README |
| 25.12.2026, engine 0.25.0 (owner order of 25.12.2026) | `56d9179` | the demo's try-it routes (#909), which sign a visitor in and upload; upstream's logo (#900), phone app, app pictures, footer link to soma and npm release; its own date formatting (the fork already shows every date in the saved time zone) and the database browser test built on it; workflow and README changes. Deliberately different: keeping sets (#918) is off until the owner turns it on in Settings. The port is complete up to `56d9179`; upstream's later redesign of the web pages is left to the weekly comparison and needs its own strict review |

Ported code that writes planned workouts, calendar entries or a resent activity
is library code here: the network boundary refuses those writes in strict mode
(`typescript/tests/strict/port-boundary.test.ts`), and the routine routes answer
423 as before.

Way back (checked on synthetic data for the port of 23.12.2026): the port adds no
table and changes none. After the new version had run the staging rehearsal and
saved a weight unit, the build of `fa994c1c` started on the same database, listed
both unrestored merges and restored the clean one. The other, whose simulated
sets answer is lost, ends in `needs_review` with writes frozen: the old version
does the same with data it wrote itself. Since then the new version reads back and
finishes such a restore when the restored sets are there.

The engine's Postgres tests take only a local database whose name ends in `_test`
and fail in CI without one (`typescript/tests/test-db.ts`).

This fork does not carry the Expo app in `universal/` (removed on 23.12.2026;
upstream keeps it, and it stays in this repository's history). A port therefore
leaves out every upstream change to that directory:

```sh
git cherry-pick <upstream commit>        # stops with "deleted by us" for universal/
git rm -r -q --ignore-unmatch universal  # keep it removed
git cherry-pick --continue               # or: git cherry-pick --skip, if nothing is left
```

The same two steps apply to a merge. `GET /api/hevy/status`, `/api/mappings` and
`/api/workouts` were read by the app and stay: they are part of the web dashboard.
The root `LICENSE` and the upstream attribution are unchanged.

