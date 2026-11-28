# Owner checklist: from here to production

The only steps left are ones that need you personally. Everything else is done
and recorded: code, tests, rehearsals, the independent audits and the read-only
checks ([STRICT_OPERATIONS.md](STRICT_OPERATIONS.md)). Claude does every step
marked **Claude** after your GO, and checks each result read-only.

This document approves nothing. Each block starts only when you decide.

**Process change (owner decision, 28.11.2026).** The former gate F, a real
activity on a separate local setup, is retired: no local launcher, no Docker,
no Codespace, no extra test environment. Its first real write is now the first
manual sync after the go-live, on the existing fork, Vercel project and Neon
database. Every strict safeguard stays in place.

| Block | What | Your time | Unlocks |
| --- | --- | --- | --- |
| A | Production hardening | **done** (28.11.2026, owner attestation; step 7 waived; read-back below) | B |
| B | Go-live: merge, cutover, first manual sync | about 30 min | C |
| C | Automatic sync | about 5 min, a separate GO after B | — |

## A — Production hardening (done)

You confirmed all eight steps on 28.11.2026 (PR #11 comments 7238714843 and 7238742921).
Claude read back what the available read-only access shows on 28.11.2026:

| # | Step | State | Read-back |
| --- | --- | --- | --- |
| 1 | Disable the Vercel cron jobs | done (owner) | not readable with Claude's tools |
| 2 | Database variables to Production only | done | all 18 Neon variables target Production only |
| 3 | Delete `GITHUB_PAT`, `GARMIN_EMAIL`, `GARMIN_PASSWORD`; `HEVY_API_KEY` Production only | done | gone; `HEVY_API_KEY` Production only |
| 4 | Delete old deployments | done | one deployment left: `dpl_4HByTtU3rQTNzMYgQCvnWkieSJe5` (production, main `5e36566`, redeployed 28.11. 11:21 UTC); no preview |
| 5 | Revoke the GitHub token | done (owner) | not readable |
| 6 | Delete the `DATABASE_URL` repository secret, rotate the Neon credential (O-12) | done (owner) | not readable; the Neon variables were re-issued at 11:36 UTC |
| 7 | Change the Garmin password | **waived, owner risk acceptance**, not a rotation | see below |
| 8 | Regenerate the Hevy API key | done (owner) | not readable |

**Step 7, owner risk acceptance (28.11.2026).** You decided not to rotate the
Garmin password and accepted the remaining risk (PR #11 comment 7238714843).
This is recorded as an exception for step 7 only, not as a passed rotation.

- **Remaining risk:** the earlier password was stored readable in up to 40
  deployment snapshots. Deleting them, removing the variable and MFA reduce the
  exposure. They do not invalidate a copy that may already exist, or a session
  that is still open.
- **What stays binding:** every other control. The go-live does not depend on
  the rotation: the dashboard signs in to Garmin with MFA and seals the tokens
  in its vault.
- **If there is any sign of misuse,** change the password at once.

## B — Go-live with manual sync only

**Before you start:** Claude's last comment on PR #11 names the qualified head:
every check green, the synthetic staging rehearsal passed, the independent
audit closed.

| # | Who | Where | What |
| --- | --- | --- | --- |
| 1 | you | Vercel → hevy2garmin → Storage → the Neon database → **Open in Neon** → Branches → **Create branch** | Name `before-golive`, parent `main`, current point in time. This is the restore point for the whole database. It costs nothing on the free plan |
| 2 | you | Vercel → hevy2garmin → Settings → Environment Variables | Add two variables, Production only, Sensitive. `H2G_PASSWORD`: a new dashboard password from your password manager. `H2G_CREDENTIALS_KEY`: open any browser, press F12 → Console (Chrome first asks you to type `allow pasting`), run `btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))` and paste the result. Store both in your password manager. Secrets are set by you so that they never pass through Claude. If the key were ever lost, you would only connect Hevy and Garmin again |
| 3 | you | GitHub → PR #11 | **Ready for review**, approve it if the ruleset asks you to, then merge with **Create a merge commit**, not squash or rebase, so upstream history and attribution stay. Merging deploys nothing: Git deployments are off |
| 4 | you | GitHub → PR #11 | Comment `GO Inbetriebnahme`. That authorizes exactly steps 5–7 |
| 5 | Claude | Vercel → hevy2garmin | Settings: framework Next.js, Root Directory `web` (files outside it included), Node 22.x. Production variables without secrets: `H2G_PRODUCTION_CUTOVER=approved-by-owner`, `H2G_DIRECT_GARMIN_LOGIN=1`, `H2G_UPDATE_CHECK=off`. Not set: `H2G_STRICT_AUTOMATIC` |
| 6 | Claude | Vercel | Creates the production deployment of the merge commit. Then checks read-only: the build was allowed by the cutover, `/api/version` reports the merge commit, the runtime log shows the Garmin firewall installed. The daily cron call stays refused (no `CRON_SECRET` yet, and automatic sync locked) |
| 7 | Claude | Vercel | Deletes the legacy deployment `dpl_4HByTtU3rQTNzMYgQCvnWkieSJe5`, so no rollback to the uploading app remains, and reports "live" |
| 8 | you | the production URL | Sign in. The strict panel must show: firewall on, schema ready, automatic sync locked. If it reports stored plaintext credentials, click **Encrypt stored credentials** |
| 9 | you | Setup | Connect **Hevy** and **Garmin** (email, password, MFA; if Garmin refuses the sign-in from Vercel, use the manual ticket sign-in it offers) |
| 10 | you | Workouts | Pick one strength workout that the watch recorded and Hevy logged, both visible in their apps. **Preview** it: check the activity, the set count, timing and name. Then **Sync** it and expect "synced" |
| 11 | you | Strict panel → Recent merges → **Evidence** | Expect "verdict OK (merged)". In Garmin Connect (web and phone), heart-rate graph, calories, training effect and duration must be unchanged; exercises, reps and weights must match Hevy. Exercise names may read "Unknown": a known Garmin display limit on watch recordings (upstream #325), not a data fault |
| 12 | you | Strict panel | Not accepted? **Restore original…** (typed `RESTORE <journal id>`), expect "restored", then **Evidence** → "verdict OK (original)". If anything is refused or not OK: **Stop all writes**, and tell Claude |
| 13 | you | Claude | "Erste Synchronisierung: OK" (or what you saw). From then on you can sync single workouts by hand as you like |

Until block C, the code itself refuses every live "Sync all", cron and webhook
run.

## C — Automatic sync (separate GO, after B)

The code releases automatic runs only when all three hold:

- at least one verified manual merge;
- a sync start date;
- `H2G_STRICT_AUTOMATIC=enabled-by-owner`.

Older workouts are never touched automatically.

| # | Who | What |
| --- | --- | --- |
| 1 | you | Dashboard → Settings → **Sync start date**: from when on workouts are merged automatically, for example the day of your first sync |
| 2 | you | Vercel → Environment Variables: add `CRON_SECRET` (Production, Sensitive), a random string of at least 32 characters from your password manager. Vercel's daily cron sends it; nobody else needs it |
| 3 | you | Comment `GO Auto-Sync` on PR #11 |
| 4 | Claude | Sets `H2G_STRICT_AUTOMATIC=enabled-by-owner` for Production and redeploys. After the next daily run (04:17 UTC) it checks the runtime log read-only and reports |

## Stop and roll back (any time)

- **Stop writes now:** dashboard **Stop all writes**. If the dashboard is unreachable, tell Claude to set `H2G_STRICT_STOP=1` and redeploy.
- **Stop automatic sync only:** remove `H2G_STRICT_AUTOMATIC` and redeploy.
- **Undo a merge:** Strict panel → Recent merges → **Restore original…**.
- **Undo the database:** restore the Neon branch `before-golive`. Everything written since is lost.
- **Never** redeploy the legacy app or set legacy mode: both upload and delete.

No fork release, package or signing step exists: releases and PyPI packages stay upstream.
