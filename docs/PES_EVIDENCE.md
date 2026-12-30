# PES 1.0 evidence for the fork's own code (prepared for the re-baseline)

> **Historical record.** The re-baseline it prepared has happened: the
> register now audits the go-live code `7f90810`. The present-tense statements
> below describe the state before that.

This pack prepares the governance lane's re-baseline of
[`products/hevy2garmin.json`](https://github.com/xantic21/henning-hub/blob/main/docs/governance/pes/products/hevy2garmin.json)
once PR #11 is merged. Today that record audits `main` at `5e36566`. There, every
application criterion is N/A, because the code was upstream's. After the merge
the fork ships its own strict engine and dashboard, so those criteria apply.

This document does not change the register; the governance lane is its single
writer.

- **Candidate:** all results hold for code commit **dbb24df** (the go-live
  candidate), measured locally on its production build and in CI.
- **Data:** synthetic only. Nothing here is a real device or real-data result.
- **Qualification:** [STRICT_OPERATIONS.md](STRICT_OPERATIONS.md) §3 and §8; the gate F history in [STRICT_GATE_F.md](STRICT_GATE_F.md).
- **CI and Vercel:** their results are on PR #11.

## Thresholds, fixed before measuring

| Label | Method | Threshold | Why |
| --- | --- | --- | --- |
| PES-04 page response | `web/scripts/perf-probe.mjs`: production build, local Postgres, synthetic staging data after the rehearsal, Chromium desktop, signed in, 20 warm loads per page after one warm-up; then one first visit per page with an empty cache on a slow phone line (what it transfers, first text, layout shift), reported without a limit | TTFB median ≤ 300 ms and p95 ≤ 800 ms; DOMContentLoaded p95 ≤ 1500 ms, on every page | single-user operator dashboard whose pages read the database and nothing else: slower points to a query regression |
| PES-04 cold start | `next start` to the first `200` on `/login` | ≤ 15 s (measured locally; CI only waits up to 40 s, it does not gate this) | a cold serverless start must not time out the first request |
| PES-04 call volume | the synthetic rehearsal's simulator log | Garmin: 0 uploads, 0 deletes, writes only on the bound activity; Hevy: reads only | the contract (in place only) |
| PES-07 accessibility | `web/scripts/a11y-scan.mjs`: axe-core 4.14.1, WCAG 2.0/2.1 A and AA, each page's initial state, desktop 1280 px, mobile 390 px, reflow 320 px | 0 violations; every page answers 200 on its own path; no horizontal page scroll at 320 px (WCAG 1.4.10) | WCAG 2.1 AA is the portfolio bar |
| PES-07 weight, motion, surface | on every view of the scan and of the text matrix: the shared probe (weights, titles) and `standard()` in `web/scripts/ui-text/check.mjs` (the weight of each role, motion, surface); `web/lib/ui-standard.test.ts` for the source and the tokens; `web/e2e/ui-rules.spec.ts` with less motion and one planted fault per rule | every visible text 400, 500 or 600: titles and buttons 600, form labels, table heads, badges and navigation 500, fields 400; the active entry of a bar has a container; one curve, cubic-bezier(0.22, 0.25, 0, 1), and only the lengths 150, 160, 200, 240, 280 and 300 ms, without a delay; an interrupted motion ends where the last change points; no transition and no animation with reduced motion; nothing runs on; every surface opaque, no blur, gradient or glow | xantform design rules, edition 1.4 |
| PES-07 controls and typing | `checkControls()` and `keepsTyping()` in `web/scripts/ui-text/check.mjs`: in the scan on every page with data, in `web/e2e/ui-rules.spec.ts` with their planted faults | each kind of control shows its focus (ring at least 3 : 1, cut off by nothing) and its press, a pressed text has at least 4.5 : 1, and neither changes its size, in both looks; while someone types and the window, the text size or the look change (seven changes), the focus, the text, the marked letters, every choice and the order of the controls stay, and the field stays on the screen and clear of the bars. Selected, locked and busy states are part of the scan's own states and were looked at in pictures | the same edition, L-13 and section 7 |
| PES-07 text size and layout | the same scan, `web/scripts/ui-text/` (xantform design rules, edition 1.4, shared text probe): widths 320–1280 px, text 100/150/200 %, light and dark, a low window, a wide fallback font; `web/e2e/ui-text.spec.ts` for the states without a database and the unknown address; `web/e2e/ui-font.spec.ts` for how the font arrives; the scan holds the font file back on every page with data, in both languages, at 320, 360, 375, 412 and 1280 px; `web/lib/late-font.test.ts` for the limits, the widths and the letter widths of that check. Every browser run uses real letter widths, locally and in CI (the headless shell rounds them to whole pixels otherwise) | no divided, cut or covered word; text grows with the system size; Inter from the dashboard's own file in every text and control, asked for early; text is readable before it arrives, and when it arrives late, at 100, 150 and 200 %, no text gains or loses more than one line, the page shifts by less than 0.1 and no label of the bars changes its width; a raised limit, a missing width or a label room that is too small turns a test red; the header is one row from 360 px on in English and from 375 px on in German; the words of the bottom bar stand at least 6 px apart from 320 px on, also in a wide font; a selection's value stands clear of its arrow; each probe rule turns red on its deliberate error | Owner orders of 25.12.2026 and 27.12.2026 |

## Results by dimension (candidate dbb24df)

| PES | Register criteria today | Proposed after the merge | Result | Evidence |
| --- | --- | --- | --- | --- |
| 01 Visual | V03 N/A | the dashboard's design system, contrast, consistent names and icons | PASS (light only, by design) | xantform DS 2.0, light (One UI 9.5): `web/styles/xantform.css`, every text token ≥ 4.5:1 computed in its header, axe contrast 0 violations. There is no dark theme: the owner-approved design is light only, so "dark" is N/A rather than open (superseded on 23.12.2026: the dashboard has light, dark and automatic by the UI rules). Real-device screenshots belong to the owner's first sync after the go-live |
| 02 Interaction | I01 N/A | navigation, empty, error and loading states | PASS | Playwright smoke 6/6: every page renders its "no database" state, desktop and mobile. The synthetic rehearsal (52/52, including the go-live path) shows every error scenario. Bottom navigation within thumb reach, 44 px targets |
| 03 Functional | F01–F03 | contract items 1–10 | PASS | engine 597, dashboard 1036, Python 484 / 491 tests; 108 negative controls (107 caught, 1 documented equivalent); the synthetic rehearsal 52/52 over HTTP, locally, in CI and on the Vercel staging preview; the independent audits, the final gate F audit and the go-live audit with its re-audit, all closed |
| 04 Performance | P01, P02 N/A | page response, cold start, call volume, sync latency, rate limits | PASS | thresholds gated in CI on every head (values in the CI log of the head's accessibility and performance step). On 7b63cbf: worst page `/dashboard`, TTFB median 50 ms, p95 65 ms; worst DOMContentLoaded p95 96 ms. Cold start 0.9 s (on 7b63cbf; the page set is unchanged apart from the removed gate F panel). One manual merge: 2 Garmin writes (sets PUT, name/description PUT), 0 uploads, 0 deletes. Rate limits: Garmin 401/429/5xx/timeouts on reads defer without a write (`typescript/tests/strict/strict-sync.test.ts`); Hevy 429 tolerated (`web/lib/hevy-routines.test.ts`). Real sync latency against Garmin is not measured (the owner's first sync) |
| 05 Energy | E01 N/A, E02 PASS | — | N/A | server-side web app: no client background work; one daily Vercel Cron, answered 423 until the owner's automatic enable (gate G step 2) |
| 06 Data | D01–D03 | provenance, freshness, units, time zones | PASS | one unambiguous native activity with UTC start and finite timing, otherwise defer; units and zero vs. missing sets verified by full read-back (contract items 1, 3; engine tests). Licence and attribution unchanged |
| 07 Accessibility | A01 PASS, A02 N/A | app accessibility | PASS for automated checks | 0 WCAG A/AA violations on 24 page views (the 6 views of the removed gate F panel are gone), gated in CI. Axe left 66 nodes undecided: 49 icon-only elements with no text, and 17 navigation labels under the translucent bar, which compute to 7.25:1 and 5.57:1 against the darkest possible background. Labelled, focusable scroll regions; visible focus outline. Not covered: dialogs, forms after input and messages after an action, and a manual screen-reader pass |
| 08 Reliability | R01–R03 | recovery, fail-closed, migration, backup and restore | PASS | write-ahead journal, verified backups, reconcile by read-back, confirmed restore (from the strict panel's Recent merges, with Evidence), hard stop and freeze; schema bootstrap non-destructive; pg_dump/pg_restore drill in the tests; the atomic config write never leaves an empty file |
| 09 Personalization | U01, U02 N/A | persistence, safe defaults | PASS | settings in the database and in `config.json` (owner-only, atomic); safe defaults: strict mode, automatic sync off, dry run without writes, live manual runs bound to their preview, batch and automatic runs locked until a verified manual merge and a start date |
| 10 Privacy | X01, X02 PASS; X03 NOT_TESTED; X04 FAIL | — | X03 owner; X04 PASS | X03 (F02): runbook step 6 (owner). X04 (F04): the legacy server is removed on #11; `config.json` is written 0600 in a 0700 folder, atomically; credentials sealed with AES-256-GCM in the dashboard; no telemetry by default; synthetic data only in CI and staging |

## Findings map

| Register finding | State on #11 | Evidence |
| --- | --- | --- |
| HEVY2GARMIN-F02 (old `DATABASE_URL` secret) | owner | [OWNER_RUNBOOK.md](OWNER_RUNBOOK.md) step 6 |
| HEVY2GARMIN-F04 (legacy dashboard, `config.json` rights) | fixed on the branch, closes on merge | `src/hevy2garmin/server.py` removed; `src/hevy2garmin/config.py` with `tests/test_config.py`, controls P01–P04. The register's proposed fix was docs-only; the code change is recorded under contract item 7 |
| HEVY2GARMIN-F05 (no governance contract) | fixed on the branch, closes on merge | [`AGENTS.md`](../AGENTS.md), [`CLAUDE.md`](../CLAUDE.md) |
| HEVY2GARMIN-F06 / F-H2G-01 (Dependabot #1, vitest < 3.2.6) | closes on merge | `typescript/package.json` vitest ^5 with `typescript/package-lock.json` |
| `LANE_PENDING` exemption (`docs/brand/ICON_PROVENANCE.md:5`) | governance, after the merge | henning-hub `audit_portfolio.py` |
