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
| B | Go-live: B1 one commissioning approval, B2 one real manual activity | **done** (29.11.2026; B2 7/7 accepted) | C |
| C | Automatic sync: your separate enable | **done** (29.11.2026, `dpl_DGYvczAdV9nu73LCMRfc4Cp944PZ`). Vercel Cron Jobs re-enabled by you on 29.11.2026. Evidence digest supplied by you (PR #11 comment 7256599798; F-H2G-04 closed). First scheduled run: invoked 30.11.2026 at 04:51 UTC, no warning or error logged (PR #11 comment 7269527254). Its HTTP status shows in Vercel → hevy2garmin → Logs | — |
| D | Releasing a runtime change: one `GO Deploy <sha>` | one comment per release. Releases so far: `ae98a12` on 04.12.2026 (`dpl_A1uiJZUs3sK7bi78ss9Xz1NQ8tij`, #26 comment 7424368147), `a74f231` on 13.12.2026 (`dpl_HAbsGVV535qm4PoucC81qZc4vrmY`, #32 comment 7681556223), `b9eae32` on 20.12.2026 (`dpl_3cCvkCAa5AnBPnG8aAHhoVVpiUAG`, #37 comment 7883146327), `fa994c1` on 23.12.2026 (`dpl_7hvZdMsrBXeoCyhQHdCHsgug8MjJ`, #44 comment 7981448674; report 7981602848), `589d15f` on 23.12.2026 (`dpl_WZMYvboMnRwGUhi17dA3TqsrsxE3`, #52 comment 8008893767; report 8009280744; device acceptance 8009357659) and `ca6e055` on 24.12.2026 (`dpl_4ujoGgs9tpaoHWtMMzSjinqK5Wcv`, #55 comment 8040856007; report 8041040988; device acceptance 8042984853), `8434659e` on 25.12.2026 (`dpl_FLnHNAuaF1SrRmp6bz469L8Qo6vf`, #57 comment 8060263580; report 8060575048; icon size not accepted on the phone) and `645f15fa` on 25.12.2026 (`dpl_Bx5aHjgfk5LBMwytofV75T1SAmTL`, #58 comment 8062407093; report 8062501271; icon size accepted) and `72a03d28` on 26.12.2026 (`dpl_Q8R1a2tYTNGXHitgkqahD7AYemRF`, #60 comment 8078809451; report 8079223162; device acceptance 8084981422) and `2a5ffda3` on 26.12.2026 (`dpl_8BWJ2dwyHsxNY9W7sSrGCC656u1N`, #63 comment 8089203470; report 8089481367). Production runs `2a5ffda3` | — |

## Production and development

**Production** is the web dashboard on Vercel at `2a5ffda3` (26.12.2026,
`dpl_8BWJ2dwyHsxNY9W7sSrGCC656u1N`,
[deployment report](https://github.com/xantic21/hevy2garmin/pull/63#issuecomment-8089481367)).
The five read-backs passed, including the Garmin network firewall and the block
on Cloudflare Workers. Still outstanding for this build: the next eligible
regular sync (no sync was triggered by the deployment; the new mappings count as
confirmed only after a regular run that writes a workout with `failed=0`) and the
owner's device check.
Nothing on `main` reaches production without a `GO Deploy` (block D).
The Python package is not deployed.

The device acceptance of the earlier build `72a03d28` on 26.12.2026
([acceptance](https://github.com/xantic21/hevy2garmin/pull/60#issuecomment-8084981422))
is historical and does not apply to `2a5ffda3`.

**On `main`** (26.12.2026): the standard exercise mappings (#63) are deployed
with `2a5ffda3`. The German/English interface is not deployed. The table
`hevy_workouts` stays empty unless you turn keeping on in Settings; then it holds
the exercises and sets read from Hevy. The previous build ignores it.
Way back: `72a03d28` (`dpl_Q8R1a2tYTNGXHitgkqahD7AYemRF`), accepted by the owner.
If these lines and GitHub disagree, the newest deployment report on the pull
request of the last `GO Deploy` is authoritative for production and way back.

Changes to documentation and CI need no deployment.
Update this section with each release and each merge that changes the web runtime.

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

Browser only: GitHub, Vercel, Neon and Garmin Connect. Nothing is installed,
no developer tools are needed, and nothing bypasses your computer's security
software.

**B1, your one commissioning approval.** Claude's last comment on PR #11
names it. The approval covers:

- the exact candidate commit, with all checks green and the synthetic hosted rehearsal passed, including this go-live path;
- the deployment plan (steps 3–5);
- the rollback (below).

| # | Who | What |
| --- | --- | --- |
| 1 | you | Vercel → hevy2garmin → Settings → Environment Variables. Add two variables, Production only, Sensitive. `H2G_PASSWORD`: a new dashboard password. `H2G_CREDENTIALS_KEY`: in your password manager, generate a password of **43 characters, letters and digits only**, and add `=` at the end (44 characters in total). Keep both in your password manager. You set the secrets so that they never pass through Claude. If the key were ever lost, you would only connect Hevy and Garmin again |
| 2 | you | PR #11: comment `GO Inbetriebnahme <commit>`, with the commit Claude named. That authorizes exactly steps 3–5 |
| 3 | Claude | Merges PR #11 with a merge commit (upstream history and attribution stay). If GitHub asks for your approval, it shows it on the PR: click it, then merge. Merging deploys nothing, because Git deployments are off |
| 4 | Claude | Vercel → hevy2garmin. Settings: framework Next.js, Root Directory `web` (files outside it included), Node 22.x. Variables without secrets: `H2G_PRODUCTION_CUTOVER=approved-by-owner`, `H2G_DIRECT_GARMIN_LOGIN=1`, `H2G_UPDATE_CHECK=off`. `H2G_STRICT_AUTOMATIC` stays unset. It deletes `HEVY_API_KEY` from the project: that variable would win over the key you save in Setup, and it sits outside the dashboard's vault. Then the production deployment of the merge commit. Checked read-only: the build was allowed by the cutover; `/api/version` reports the merge commit; the runtime log shows the Garmin firewall installed |
| 5 | Claude | Deletes the legacy deployment `dpl_4HByTtU3rQTNzMYgQCvnWkieSJe5`, so no rollback to the uploading app remains, and reports "live" with the URL |

**B2, your one real manual activity.**

| # | Who | What |
| --- | --- | --- |
| 6 | you | Open the URL and sign in. The strict panel must show: firewall on, schema ready, automatic sync locked. If it reports stored plaintext credentials, click **Encrypt stored credentials** |
| 7 | you | Setup: connect **Hevy** (your current API key from Hevy's settings) and **Garmin** (email, password, MFA; if Garmin refuses the sign-in from Vercel, use the manual ticket sign-in it offers) |
| 8 | you | Workouts: pick one strength workout that the watch recorded and Hevy logged, both visible in their apps. **Preview** it and check the target Garmin activity, the number of sets and the new name (timing is mentioned only when it has to be synthesized). Then **Sync** it and expect "Merged and verified into Garmin activity …"; the workout then leaves the list and appears under Protection details → Recent merges |
| 9 | you | Strict panel → Protection details → Recent merges → **Evidence**: expect "verdict OK (merged)". In Garmin Connect, heart-rate graph, calories, training effect and duration must be unchanged; exercises, reps and weights must match Hevy. Exercise names may read "Unknown": a known Garmin display limit on watch recordings (upstream #325), not a data fault |
| 10 | you | Not accepted? **Restore original…** (typed `RESTORE <journal id>`), expect "restored", then **Evidence** → "verdict OK (original)". If anything is refused or not OK: **Stop all writes**, and tell Claude. A restored workout stays marked for review and is not merged again; block C then needs a verified merge of another workout |
| 11 | you | PR #11: comment `Erste Synchronisierung: OK` (or what you saw). From then on you can sync single workouts by hand |

Until block C, the code itself refuses every live batch sync, cron and webhook
run.

## C — Automatic sync (your separate enable, after B2)

The code releases automatic runs only when all three hold:

- a verified manual merge;
- a sync start date;
- `H2G_STRICT_AUTOMATIC=enabled-by-owner`.

Older workouts are never touched automatically.

| # | Who | What |
| --- | --- | --- |
| 1 | you | Dashboard → Settings → **Sync start date**: from when on workouts are merged automatically, for example the day of your first sync. In Vercel, add `CRON_SECRET` (Production, Sensitive): a random password of at least 32 characters. Vercel's daily cron sends it. If block A step 1 disabled them, re-enable Settings → Cron Jobs (done 29.11.2026) |
| 2 | you | PR #11: comment `GO Auto-Sync` |
| 3 | Claude | Sets `H2G_STRICT_AUTOMATIC=enabled-by-owner` and redeploys. After the next daily run (04:17 UTC) it checks the runtime log read-only and reports. The first run was on 30.11.2026 at 04:51 UTC. Once IIOA-HEVY2GARMIN-01 is deployed, every run also shows in the dashboard's Sync log as `cron · <outcome>`, and you can read it there instead of in Vercel |

## D — Releasing a runtime change: one step

A merge to `main` changes no production deployment, because Vercel's Git deployments are off (`web/vercel.json`). A change reaches production only through this step (IIOA-HEVY2GARMIN-04).

| # | Who | What |
| --- | --- | --- |
| 1 | you | After the merge, type the comment `GO Deploy <sha>` yourself on the merged pull request, in the GitHub **web interface**. `<sha>` is the full 40-character merge commit on `main`, and the comment holds nothing else. Do not post it through the mobile app, an agent or a connector, and do not edit it afterwards. The check cannot tell this apart from a comment written with a personal access token or an OAuth app in your name (GitHub marks only GitHub Apps), so give no tool such a token with the right to comment. A deploy is an owner act of form (a) (henning-hub `ACCEPTANCE_POLICY.md`, rule 1); a GO given in a chat does not count. Each GO is used once: a failed read-back or a later re-deploy needs a new GO. For a code-only release nothing else is needed. If a release also needs a variable, secret or setting change, its pull request names it, and that change stays a separate step of yours |
| 2 | Claude | **Before** the deployment, it refuses if any of these fails. **First the script**, run again directly before the call of step 3; the call is made only on exit 0: `node web/scripts/go-deploy.mjs --pr <number> --comment <id> --commit <sha> && echo GO` (read-only; it checks author, app field, edits, text, pull request, merge time, current `main`, green first-attempt CI runs of the push to `main` and that no production deployment of `<sha>` exists). The rest of this step stays. **The GO comment, read through REST, fail-closed:** login `xantic21`, type `User`, `author_association` `OWNER`; `performed_via_github_app` present and `null`; `updated_at` equal to `created_at`; the body exactly `GO Deploy ` followed by 40 lowercase hex characters, and that sha is the one being deployed; the comment is on the pull request whose merge commit is that sha and was posted after the merge; no earlier deployment report names this comment. Then: `<sha>` is on `main` and every job of main CI on it is green; the production variables, read by name only, are as you left them (the cutover set, no legacy-mode variable, `H2G_STRICT_STOP` unchanged); the current production deployment is recorded as the rollback candidate |
| 3 | Claude | One production deployment of exactly `<sha>` |
| 4 | Claude | **Fixed read-back**, read-only. A failure means stop and report, with no further step: (1) the deployment is READY, on `<sha>`, target production, and the production URL points to it; (2) the build log shows the build allowed by the cutover; (3) `GET /api/version` reports `<sha>` and `env` `production`; (4) the runtime log shows `[strict] Garmin network firewall installed`; (5) `GET /api/cron/sync` without a bearer answers 401, so no sync is triggered. Checks (3) and (5) may need a temporary Vercel share link on the production URL (it bypasses Deployment Protection); Claude revokes it right after the read-back, confirms that the alias has no protection bypass left, and says so in the report of step 5 |
| 5 | Claude | One comment on the pull request with the five results, the rollback candidate, the GO comment's id, `performed_via_github_app`, `created_at`, `updated_at` and `body_sha256` (the SHA-256 of the body read in step 2), and the build it actually executed: the commit and the deployment id (henning-hub `ACCEPTANCE_POLICY.md`, rule 4) |

Rolling back works as described in the next section: in Vercel, promote the recorded rollback candidate.

### What enforces the GO without Claude

The same script decides inside the build and at runtime:

| Way to production | What happens without your valid GO comment |
| --- | --- |
| New deployment or redeploy (Vercel dashboard, CLI, API) | `npm run build` refuses, also without green first-attempt CI of the commit on `main`, and when GitHub cannot be read (it is read without a sign-in, 60 requests an hour per address; try again later) |
| Build command overridden, `--prebuilt` upload, local build | The server does not serve: the build left no stamp for its commit |
| Redeploy for an emergency stop | Passes with the commit's existing GO comment and CI, even after `main` moved on. If GitHub cannot be read, use **Stop all writes** in the dashboard |
| Promote or Instant Rollback to an older deployment | **Not checked:** Vercel runs no build. A deployment built with this gate had a GO when it was built; one built before it never had the check |

Not covered: someone who changes the code or writes the stamp file by hand before uploading their own build. The build does not check that a GO is used only once or that the commit is still the current `main`; that stays with step 2.

### After a deployment: your check on the device

**Scope by change class.** A change of documentation, tests or CI only leaves
every deployed byte as it is: nothing is deployed, so there is no device check.
Every change that is deployed gets all five steps; there is no shortened list.

1. Open the dashboard on your phone and sign in.
2. **Status:** the Strict panel says **Ready**, and the pages load without an error.
3. **One sync,** if a workout is waiting: **Preview**, then **Sync now**, and look at the activity in Garmin Connect.
4. **One refused action:** Protection details → Recent merges → **Restore original…**, type a wrong text and confirm. Nothing is sent, and the dashboard says so.
   After a change to texts or layout, look at the pages once in German and once in English (Settings → **Sprache / Language**).
5. **Result:** your own comment on the merged pull request, for example "checked on the device: ok".

## Stop and roll back (any time)

- **Stop writes now:** dashboard **Stop all writes**. If the dashboard is unreachable, tell Claude to set `H2G_STRICT_STOP=1` and redeploy.
- **Stop automatic sync and batch sync:** remove `H2G_STRICT_AUTOMATIC` and redeploy. Single manual syncs keep working.
- **Undo a merge:** Strict panel → Protection details → Recent merges → **Restore original…**.
- **The database:** the go-live changes no existing row. It only adds the strict tables, which older code ignores, so it needs no database rollback. Neon's own point-in-time restore (Neon console → Backup & Restore, within your plan's restore window) remains the last resort; everything written since would be lost.
- **The code:** a later deployment can be rolled back in Vercel to an earlier strict deployment.
- **Never** redeploy the legacy app or set legacy mode: both upload and delete.

No fork release, package or signing step exists: releases and PyPI packages stay upstream.
