# Agent development governance

Applies to all automated and human work in this repository. Owner-approved requirements, the migration contract and the security gates remain authoritative. This document cannot grant release or deployment authority and does not override platform or security constraints.

## Project boundary

hevy2garmin here is a public fork of [drkostas/hevy2garmin](https://github.com/drkostas/hevy2garmin) (MIT, upstream attribution preserved). The fork's own code change is the strict in-place merge migration ([docs/STRICT_MERGE_MIGRATION.md](docs/STRICT_MERGE_MIGRATION.md)), including what its contract requires of the inherited code (credential storage, item 7; the accessible dashboard, item 10), and the presentation and quality fixes the owner's portfolio standards require of the dashboard. It started on upstream `b44bdc7`; later upstream releases are ported through the strict contract (the table of ports is in that document). Everything else (application features, releases, PyPI packages) belongs to upstream.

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
- Known limits and accepted deviations are recorded in [docs/STRICT_OPERATIONS.md](docs/STRICT_OPERATIONS.md) §12; the production releases in [docs/OWNER_RUNBOOK.md](docs/OWNER_RUNBOOK.md) block D.

## Portfolio and brand (xantform)

- The portfolio governance lives in [xantic21/henning-hub](https://github.com/xantic21/henning-hub) (registers and handoffs on its issue #79). This repository keeps the name **hevy2garmin** (upstream fork).
- The brand assets (SVG, PNG) in `docs/brand/` are copies of the central masters in henning-hub [`docs/brand/xantform`](https://github.com/xantic21/henning-hub/blob/main/docs/brand/xantform/README.md); change them only there. The Markdown files in `docs/brand/` are this fork's own records. The README follows the [xantform README standard](https://github.com/xantic21/henning-hub/blob/main/docs/brand/xantform/README_STANDARD.md). The upstream favicon, license and copyright stay unchanged.

## Holistic quality (owner decision, 20 December 2026)
- The owner's holistic quality standard applies to all work in this repository: brand identity and every product asset including icons, design system, usability, device compatibility and accessibility, functional completeness, domain logic and data integrity, stability, error handling and automations, consistency of documentation, implementation, build, release and production, performance, resource use, running cost and maintainability, and reuse of existing software without overengineering. Green CI alone is not proof of product quality.
- Fix proven defects at their root cause and secure them with a regression test; prevent defect classes that recur across products through shared standards. Classify each finding as defect, agreed deviation (with its source), product-specific requirement or improvement. Record known deviations openly; never report an unchecked item as PASS.
- Prefer automated checks. Reuse valid evidence where identity and scope are unchanged, and do not re-check unchanged, qualified areas without cause. Bundle changes and approvals, and non-critical improvements into pending work. No extra release, full requalification or owner approval because of this decision alone; continue authorized work without needless waits.
- Product-specific differences stay, including the different release models of Android apps, Garmin apps, web apps, private server deployments and public forks. The canonical text and its mapping to the existing D5, PES and EES checks are in the [acceptance policy](https://github.com/xantic21/henning-hub/blob/main/docs/governance/ACCEPTANCE_POLICY.md#holistic-product-quality-owner-policy-decision-of-20122026). This section adds no gate, audit program or approval level, and grants no production, deployment, signing, publication, data-deletion or secret-rotation authority.

## Repository lifecycle (owner decision, 23 December 2026)
- Every repository of this account follows one versioned standard from its creation to its archiving. henning-hub holds it: the list of repositories, the rules, the check and the templates are in [`docs/governance/lifecycle`](https://github.com/xantic21/henning-hub/blob/main/docs/governance/lifecycle/LIFECYCLE.md).
- A new repository is created from the templates or adapted to them, entered in the list, and qualified before its first release. A repository that ends goes through the offboarding steps before it is archived.
- Central files (shared sections of this document, shared tools, brand masters) are changed only in henning-hub and arrive here as a pull request. Do not edit the copies. Product-specific rules belong in this repository's own sections.
- A deviation from the standard is either corrected or recorded there as an exception with its reason, source and end date. An open point is never reported as met.
- This section adds no gate, audit program or approval level. Existing owner approvals for merges, signing, publication, deployment, permissions, security settings and deletions stay as they are. Secret values are never copied between repositories.

## Working mode (owner order, 25 December 2026)
- Carry out authorized work without being asked, as fast as possible, at full quality and with few resources. Run independent tasks in parallel. Nothing is put off without a stated reason.
- Check what a change touches, and reuse checks, evidence and approvals that are still valid. Collect corrections into one push. Combine pull requests, documents and records where no rule keeps them apart; gate, audit and workflow changes keep their own pull requests.
- Settle questions with the other projects, governance and ChatGPT directly. The owner is asked only for what no one else can decide or do, in one request with everything it needs, and hears about finished results, real risks and those requests, not about steps in between.
- Report a step that improves neither quality, security nor evidence to governance, which drops it for everyone; no session drops one of its own controls. Governance is measured by its results and by how little time it takes, not by the number of its steps.
- Security, privacy, quality and every required approval stay in full. This section adds no gate and grants no new authority. Source and the steps already dropped: [acceptance policy](https://github.com/xantic21/henning-hub/blob/main/docs/governance/ACCEPTANCE_POLICY.md#working-mode-owner-order-of-25122026).

## Order of work (owner order, 30 December 2026)
- Functional work starts only when every step before it is proven: a free innovation audit, the comparison with all given references, a check of the current sources, one rated list of all findings, and a complete product concept. Then follow one bundled implementation, an independent overall review with the real device, and the final qualification of one finished version. No step is skipped, shortened or dated back.
- Before work is assigned, and each time it is taken up again, governance checks which step is the first one without proof. Work begins there. What cannot be read blocks.
- Corrections of faults and security work go on, one by one and without a feature in them. A mixed package waits as a draft.
- A draft becomes ready only for the exact commit that governance has admitted. Green checks and an up-to-date branch are no admission, and an admission is no approval of a merge or a release.
- Before a package starts, its one writer and its independent checker are named; whoever wrote a part of it does not check it. How all assistants work together and keep their use low is part of the standard named under "Repository lifecycle".
- Running data jobs and maintenance go on unchanged. A public repository carries no link to a private issue or pull request.
