# GitHub-only branch retention: 14-day minimum · 24 November 2026

**Owner-authorized.** This is a repository-local GitHub Actions job, not an automation in ChatGPT, Claude, Cloudflare or HACC. The 14-day period is a **minimum**, and deletion is attempted only at the next weekly run.

**Schedule:** Sunday 04:43 UTC (`43 4 * * 0`). A manually triggered `workflow_dispatch` is **audit-only**; a pull request triggers read-only policy tests. Only the scheduled `main` cleanup job has `contents: write`.

**Report:** both modes also name the merged branches that stay, with the reason (`KEPT by its name`, the kept list, or a tag or protected branch on the same commit). The rule never removes them; the reviewed list below can take them. Not named are protected branches and branches that an open or a later pull request uses.

**Conditions before deleting a branch:**
- A closed pull request from **this same repository** was merged to `main` at least 14 full days earlier.
- The **most recent PR using that branch** is the qualifying merge; no open PR comes from the branch or goes into it, also not in the parent repository of a fork, and its current SHA exactly matches the merged PR head SHA.
- Only the work prefixes `feat/`, `fix/`, `chore/`, `docs/`, `dependabot/`, `ci/`, `build/`, `brand/`, `deps/`, `test/`, `tools/` and `governance/`; sensitive names with release, signing, approval, evidence, certification, audit, rollback, integration, backup, publishing, HACC, device, production, promotion, tags, records, or handover are denied.
- Default `main`, protected branches and branch tips matching any remote release tag or protected/retained ref SHA are excluded.
- Immediately before deletion, the job rechecks pull requests and the remote branch tip. It uses an atomic `--force-with-lease` Git push with the **expected exact SHA**, never an unguarded deletion or forced retry.
- No more than **25** verified deletions per repository per weekly execution under this rule (five until 22 December 2026). Missing or contradictory information prevents deletion.

## Reviewed one-time list and kept list

**Owner order, 22 December 2026:** a controlled cleanup of all repositories. The scheduled job also works off `tools/maintenance/reviewed_branches.tsv`, one line per branch with its full tip SHA. The list is reviewed in the pull request that adds it. The name, age and merge rules do not apply to it, all others do: a branch goes only if its tip is unchanged, it is not protected, no open pull request uses it, and GitHub keeps the commit without it (in the history of `main`, or as the head of a pull request under `refs/pull/<n>/head`). The deletion uses the same SHA lease. The list ends on its `valid-until` date, and the file is removed once its branches are gone. At most 200 lines.

`tools/maintenance/kept_branches.tsv` names the branches that neither rule removes, each with a reason. A branch that a record refers to, or that somebody restores, belongs there. Without this file, with an empty one, or with a malformed line in either file, the run stops before it deletes anything. If Git refuses a whole push, the job fails and names the reason.

A deleted branch can be restored from its pull request page, or with its SHA from the list.

## Repository-specific safeguards

Upstream authorship and license remain intact. The public fork's upstream-only PyPI publish guard remains unchanged. The default protected main ruleset and all tags remain out of scope; ordinary CI continues.

## Operational boundaries

The script and unit tests live at `tools/maintenance/`; the workflow lives at `.github/workflows/safe-branch-cleanup.yml`. If the GitHub Actions token cannot delete branches under GitHub's own repository rules, the workflow must fail closed; do not broaden secrets, change repository visibility or bypass rulesets. No tags, releases, application code, private data, deployed Workers or signing keys are modified. No GitHub Pro subscription or paid service is needed.

The three preexisting deployments in Coffee Lab, NFL Pulse and Henning Hub continue to use the same 14-day and SHA lease rules. HACC itself remains fully read-only.
