# Agent development governance

Applies to all automated and human work in this repository. Owner-approved requirements, the migration contract and the security gates remain authoritative. This document cannot grant release or deployment authority and does not override platform or security constraints.

## Project boundary

hevy2garmin here is a public fork of [drkostas/hevy2garmin](https://github.com/drkostas/hevy2garmin) (MIT, upstream attribution preserved). The fork carries one owner-approved code change: the strict in-place merge migration ([docs/STRICT_MERGE_MIGRATION.md](docs/STRICT_MERGE_MIGRATION.md)), based on upstream `b44bdc7`, including what its contract requires of the inherited code (credential storage, item 7; the accessible dashboard, item 10). Everything else (application features, releases, PyPI packages) belongs to upstream.

- Strict mode is the default everywhere. Never add or re-enable a path that uploads a FIT file, deletes a Garmin activity, replays a legacy pending upload, or writes outside the verified in-place merge. Never weaken the firewall, the journal, the backups, the read-back, the hard stop, the deployment quarantine or a test.
- Owner gates, in order: E isolated synthetic staging, then G, the controlled production go-live on the existing fork, Vercel and Neon. G has two steps that are never merged into one: (1) cutover with manual sync only, (2) automatic sync, which the code releases only after a first verified manual merge and which needs the owner's separate GO. The former gate F (one real activity on a separate local setup) was retired by the owner on 28.11.2026; its first real write is now the first manual sync of G. Status and evidence: [docs/STRICT_OPERATIONS.md](docs/STRICT_OPERATIONS.md) §3; the owner's remaining steps: [docs/OWNER_RUNBOOK.md](docs/OWNER_RUNBOOK.md).
- No real credentials, real workout data or production database access in development, CI, previews or staging. Synthetic data only; staging refuses anything else by design.

## Execution

- Inspect the actual branch, SHA, open pull requests, CI and the gate state before changes. One writer per branch; coordinate with other sessions and never overwrite concurrent edits or force-push a shared branch.
- Implement the complete agreed scope with a traceable requirement-to-evidence map. Every safeguard gets a test and a negative control in [tools/maintenance/strict_mutations.py](tools/maintenance/strict_mutations.py); a change to a safeguard re-runs its controls.
- A code candidate is qualified only as a whole: engine and dashboard tests including real Postgres, Python tests, lint, the synthetic HTTP rehearsals and CI on that exact code tree (CI runs on the pull request head; a later commit counts only when its diff to the candidate touches documentation alone). Reuse evidence only where that identity is proven. Never claim an unverified result.
- Never expose secrets, tokens, credentials or personal data. Do not grant broad permissions or add tokens to work around a blocker.
- No merge, production deployment, package publication, real Garmin or Hevy write, automation, change to the production Vercel project or database, or deletion without the owner's separate approval.
- Executable workflow changes are separate, qualified pull requests, never part of a documentation change.

## Quality and consistency (owner order, 20.12.2026)

- Check the product as a whole and independently: real inconsistencies, functional gaps, legacy, needless complexity, and drift between the agreed target and the actual state, including the seams between the development state, the build artifact, the released version and the app actually in use (production releases: [docs/OWNER_RUNBOOK.md](docs/OWNER_RUNBOOK.md) block D). Green CI alone is no evidence.
- Use the existing standards (this file, the contract, STRICT_OPERATIONS, xantform); create no parallel standard, register or audit structure.
- Fix at the cause, with a regression test, and a negative control for a safeguard. Classify every finding as a defect, an accepted deviation (recorded where the decision lives, e.g. STRICT_OPERATIONS §12), a product-specific requirement or an optimization.
- Critical findings at once, within existing authority; the rest bundled into pull requests that are due anyway. No forced extra releases, re-audits or device acceptances; do not interrupt running work.
- Work autonomously, automated and resource-efficiently; ask the owner only for decisions that are really theirs, bundled.
- Every security, privacy, integrity and qualification gate stays. These principles grant no production, signing, publication or deployment approval. The portfolio-wide wording is kept by the governance in henning-hub.

## Portfolio and brand (xantform)

- The portfolio governance lives in [xantic21/henning-hub](https://github.com/xantic21/henning-hub) (registers and handoffs on its issue #79). This repository keeps the name **hevy2garmin** (upstream fork).
- The brand assets (SVG, PNG) in `docs/brand/` are copies of the central masters in henning-hub [`docs/brand/xantform`](https://github.com/xantic21/henning-hub/blob/main/docs/brand/xantform/README.md); change them only there. The Markdown files in `docs/brand/` are this fork's own records. The README follows the [xantform README standard](https://github.com/xantic21/henning-hub/blob/main/docs/brand/xantform/README_STANDARD.md). The upstream favicon, license and copyright stay unchanged.
