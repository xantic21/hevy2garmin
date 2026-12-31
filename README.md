<p align="center"><img src="docs/brand/hero.svg" alt="hevy2garmin — a community strength-training integration" width="100%"></p>

<p align="center"><img src="docs/brand/icon.svg" alt="hevy2garmin portfolio icon: dumbbell with a synchronization arrow" width="76"></p>

<p align="center"><strong>Strength training, connected to Garmin.</strong></p>

<p align="center">A community project for moving Hevy strength workouts into Garmin Connect, with structured sets, repetitions and exercise mapping.</p>

<p align="center"><strong>Public fork</strong> · Python + TypeScript · Hevy × Garmin Connect · Upstream maintained by <a href="https://github.com/drkostas/hevy2garmin">drkostas</a></p>

## What it offers

| From Hevy | Into Garmin Connect |
| --- | --- |
| Workouts, exercises, sets, weights and repetitions. | Structured activities with mapped exercise names. |
| Optional wearable heart-rate context (not in strict mode). | Better continuity across training records. |

## Project and attribution

This repository is an **independently held fork**, not an original xantform product and not a replacement for the upstream maintainer's instructions. Upstream's copyright and project license are preserved.

[Upstream project](https://github.com/drkostas/hevy2garmin) · [Original license](LICENSE) · [Project screenshots](docs/screenshots/)

**Code status:** strict in-place mode on upstream `main` up to `56d9179` (engine `0.25.0-xantform.strict.1`). In production since 29.11.2026, after the owner's controlled go-live (gate G): the cutover, a first manual merge accepted by the owner (B2 7/7), then the owner's automatic enable. The former gate F was retired by owner decision. See the [migration contract](docs/STRICT_MERGE_MIGRATION.md) and the [owner runbook](docs/OWNER_RUNBOOK.md). To use hevy2garmin today, install a current [upstream release](https://github.com/drkostas/hevy2garmin/releases).

**Strict in-place mode (this fork's default):** Hevy sets are written only into the one activity your watch recorded, after a verified backup and with a full read-back. No FIT uploads and no deletions. Automatic runs happen only after the owner's enable, a verified manual merge and a sync start date, and never for workouts dated before that start date. Operations, gates and evidence: [STRICT_OPERATIONS.md](docs/STRICT_OPERATIONS.md).

## Status, history and feedback

- **Current status:** production is commit `2a5ffda31cae42580c3a28b8b1f340ccc0e41084`, deployed on 26 December 2026 ([deployment report](https://github.com/xantic21/hevy2garmin/pull/63#issuecomment-8089481367)). The German/English interface is not deployed yet. The running commit is shown at the foot of the dashboard and at `/api/version`; the recorded production state, what is still outstanding and the way back are in [Production and development](docs/OWNER_RUNBOOK.md#production-and-development).
- **Version history:** this fork's changes are under "Unreleased" in the [changelog](CHANGELOG.md), with the upstream releases they take in; the numbered entries below it are the package releases taken over from upstream. Deployments of this fork are listed in the [owner checklist](docs/OWNER_RUNBOOK.md).
- **Feedback:** the owner reports problems through a private channel. Issues are switched off in this fork; problems with upstream behavior belong to the [upstream project](https://github.com/drkostas/hevy2garmin/issues).

## Getting started

This fork's web dashboard is available in English and German.

For requirements, setup, available deployments, maintenance and security guidance, start with the **current [upstream documentation](https://github.com/drkostas/hevy2garmin#readme)**. An older copy of upstream's detailed README is kept for historical reference under *Technical reference*. Do not rely on its legacy instructions for indefinitely valid broad-scope GitHub tokens; prefer current least-privilege, expiring credentials.

## Design

| Tonal light | Tonal dark |
| :---: | :---: |
| <img src="docs/brand/icon.svg" width="76" alt="hevy2garmin portfolio icon: dumbbell with a synchronization arrow"> | <img src="docs/brand/icon-dark.svg" width="76" alt="hevy2garmin portfolio icon, tonal dark variant"> |

The mint portfolio icon follows the xantform [Design System 2.0](https://github.com/xantic21/xantic21/blob/main/docs/xantform/DESIGN_SYSTEM.md) (palette: light `#E6F3EE` · medium `#A4C7B7` · ink `#1F5A4D` · dark `#253F38`; the arrow on the light tile uses `#608E7A`). It is used on GitHub, in this fork's web dashboard and in the dashboard's home screen shortcut. It is **not** the original upstream app icon and does not imply original authorship: the project, its name, copyright and [license](LICENSE) are upstream's ([drkostas/hevy2garmin](https://github.com/drkostas/hevy2garmin)). This fork ships no phone app of its own; the retired Python dashboard remains in the prior fork history.

## Technical reference

- [Archived upstream README](docs/brand/UPSTREAM_README_SNAPSHOT_20261122.md) — historical documentation; verify installation details with upstream.
- Source: [web dashboard](web/), [sync engine](typescript/), [Python command line](src/hevy2garmin/).
- [Portfolio icon and attribution](docs/brand/ICON_PROVENANCE.md) — where the icon is used, how it is built and who made it.
- [Fork publication policy](docs/brand/PYPI_FORK_PUBLISH_POLICY_20261124.md) — inherited upstream PyPI release workflow disabled for this fork.
- [Security policy](.github/SECURITY.md) — how to report issues to upstream or to the fork owner.
- [xantform README standard](https://github.com/xantic21/xantic21/blob/main/docs/xantform/README_STANDARD.md) — presentation rules only.
- [xantform Design System 2.0](https://github.com/xantic21/xantic21/blob/main/docs/xantform/DESIGN_SYSTEM.md) — names, palettes, icon variants and verification.

## License

The upstream project was licensed under the [MIT License](LICENSE) (copyright Konstantinos Georgiou) before commit `bbc6ce9`, and all upstream code in this fork is from before that commit. This fork keeps that license, attribution and upstream authorship unchanged; the xantform presentation files in `docs/brand/` are original portfolio artwork.

The dashboard's font, [Inter](https://github.com/rsms/inter) (copyright The Inter Project Authors), is served from this repository under the [SIL Open Font License 1.1](web/styles/fonts/OFL.txt).

On 27 December 2026 upstream changed its license: from commit `bbc6ce9` (engine 0.26.0) on, its code is AGPL-3.0-only. Everything before that commit stays MIT. Code from that commit on is not ported into this fork without a decision on the license.

---

<sub>Upstream attribution and original licensing remain authoritative. This fork's strict in-place migration runs in the owner's own production. It is not an official upstream release.</sub>
