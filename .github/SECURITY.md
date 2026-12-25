# Security policy

hevy2garmin here is a **public fork** of [drkostas/hevy2garmin](https://github.com/drkostas/hevy2garmin) held by `xantic21`. The application code, its releases and its security fixes come from the upstream project.

## Reporting a vulnerability

- **In the upstream application** (anything that also exists in [drkostas/hevy2garmin](https://github.com/drkostas/hevy2garmin)): report it to the upstream maintainer through the upstream repository's private channel (a GitHub security advisory there, if enabled), not through a public issue.
- **Specific to this fork**: this repository has no private reporting channel at present. GitHub private vulnerability reporting is not enabled here, and issues and discussions are off. Do not put vulnerability details into a public pull request or comment. Fork-specific are the strict in-place merge (`typescript/src/strict/`, the strict parts of `web/`, `src/hevy2garmin/strict_mode.py`), the owner-only config file write (`src/hevy2garmin/config.py`), the credential vault, the deployment quarantine and go-live gates, the synthetic staging, the presentation files and the fork-only maintenance workflows.
- Never paste Hevy or Garmin credentials, API keys, session tokens or personal workout data into issues, pull requests or chats.

## Supported versions

For your own deployment, use the current upstream release. This fork's code is the strict in-place merge, with upstream's `main` ported up to `56d9179`. It has run in the owner's own production since the controlled go-live on 29.11.2026 (gate G, [docs/STRICT_OPERATIONS.md](../docs/STRICT_OPERATIONS.md) §3) and is not offered as a release. Security fixes to it are made on `main`. The fork does not publish packages; the inherited PyPI workflow runs only in the upstream repository. Design and threat model of the fork's safeguards: [docs/STRICT_OPERATIONS.md](../docs/STRICT_OPERATIONS.md) §1, §9, §13.
