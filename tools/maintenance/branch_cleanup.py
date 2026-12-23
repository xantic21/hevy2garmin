#!/usr/bin/env python3
"""Conservative, repository-local post-merge branch cleanup and the weekly report on what stays."""

import argparse
import json
import os
import re
import subprocess
from datetime import datetime, timedelta, timezone

GRACE = timedelta(days=14)
ALLOWED = (
    "feat/",
    "fix/",
    "chore/",
    "docs/",
    "dependabot/",
    "ci/",
    "build/",
    "brand/",
    "deps/",
    "test/",
    "tools/",
    "governance/",
)
RESERVED = (
    "release",
    "sign",
    "approval",
    "evidence",
    "cert",
    "candidate",
    "audit",
    "rollback",
    "revert",
    "integration",
    "backup",
    "publish",
    "hacc",
    "device",
    "prod",
    "promote",
    "tag",
    "record",
    "handover",
)
MAX_REMOVALS = 25
# One-time list, reviewed in the pull request that adds it: "<sha>\t<branch>" per line and one end date.
REVIEWED = os.path.join(os.path.dirname(os.path.abspath(__file__)), "reviewed_branches.tsv")
# Branches that no rule removes, because records name them. "<branch>\t<reason>".
KEPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kept_branches.tsv")
MAX_REVIEWED = 200
BATCH = 25


def safe_name(branch):
    """Only trivial work branches, never release/signing/evidence refs."""
    if not isinstance(branch, str) or not re.fullmatch(r"[A-Za-z0-9._/-]+", branch):
        return False
    if ".." in branch or "//" in branch or branch.endswith(("/", ".")):
        return False
    lower = branch.lower()
    return lower.startswith(ALLOWED) and not any(x in lower for x in RESERVED)


def utc_time(value):
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


def in_use(name, prs, repository):
    """An open pull request from or into this branch: deleting it would close that request."""
    return any(
        pr.get("state") == "open"
        and (
            (pr.get("base") or {}).get("ref") == name
            or (
                (pr.get("head") or {}).get("ref") == name
                and ((pr.get("head") or {}).get("repo") or {}).get("full_name") == repository
            )
        )
        for pr in prs
    )


def reviewed_entries(text):
    """(branch, SHA) per line of the reviewed list; one malformed line stops the whole run."""
    entries = []
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        sha, _, name = line.partition("\t")
        if (
            not re.fullmatch(r"[a-f0-9]{40}", sha)
            or not re.fullmatch(r"[A-Za-z0-9._/-]+", name)
            or ".." in name
            or name in ("main", "master")
        ):
            raise SystemExit("Reviewed list is malformed; no changes")
        entries.append((name, sha))
    if len(entries) > MAX_REVIEWED or len({name for name, _ in entries}) != len(entries):
        raise SystemExit("Reviewed list is too long or names a branch twice; no changes")
    return entries


def reviewed_expired(text, now):
    """The list ends on its own date, so a branch restored later is not removed again."""
    ends = re.findall(r"^# valid-until: (\d{4}-\d{2}-\d{2})$", text, re.MULTILINE)
    if len(ends) != 1:
        raise SystemExit("Reviewed list needs exactly one end date; no changes")
    return now.date().isoformat() > ends[0]


def kept_names(text):
    """Names on the kept list; a line without a reason stops the whole run."""
    names = set()
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        name, _, reason = line.partition("\t")
        if not re.fullmatch(r"[A-Za-z0-9._/-]+", name) or not reason.strip():
            raise SystemExit("Kept list is malformed; no changes")
        names.add(name)
    if not names:  # an emptied file must not release every branch that it held
        raise SystemExit("Kept list is empty; no changes")
    return names


def reviewed_ok(name, sha, branches, prs, repository, in_main):
    """A reviewed branch goes only with an unchanged tip that GitHub keeps without it."""
    branch = next((b for b in branches if b.get("name") == name), None)
    if (
        not branch
        or branch.get("protected") is not False
        or (branch.get("commit") or {}).get("sha") != sha
        or in_use(name, prs, repository)
    ):
        return False
    # refs/pull/<n>/head keeps the head of every pull request; main keeps its own history.
    return any((pr.get("head") or {}).get("sha") == sha for pr in prs) or in_main(sha)


def candidate(branch, prs, repository, now, protected_shas, any_name=False):
    name = branch.get("name")
    sha = (branch.get("commit") or {}).get("sha")
    if (
        not (any_name or safe_name(name))
        or branch.get("protected") is not False
        or not isinstance(sha, str)
        or not re.fullmatch(r"[a-fA-F0-9]{40}", sha)
        or sha in protected_shas
    ):
        return None
    related = [
        pr
        for pr in prs
        if (pr.get("head") or {}).get("ref") == name
        and ((pr.get("head") or {}).get("repo") or {}).get("full_name") == repository
    ]
    if not related or in_use(name, prs, repository):
        return None
    # A reused branch with a newer unmerged or too-recent PR is never removed.
    last = max(related, key=lambda pr: pr.get("number", 0))
    merged_at = utc_time(last.get("merged_at"))
    if (
        not merged_at
        or now - merged_at < GRACE
        or now < merged_at
        or (last.get("base") or {}).get("ref") != "main"
        or (last.get("head") or {}).get("sha") != sha
    ):
        return None
    return {"branch": name, "sha": sha, "pr": last["number"], "merged_at": merged_at}


def gh_items(path):
    raw = subprocess.check_output(
        ["gh", "api", "--paginate", "--jq", ".[] | @json", path], text=True, stderr=subprocess.PIPE
    )
    return [json.loads(line) for line in raw.splitlines() if line.strip()]


def git_heads():
    raw = subprocess.check_output(["git", "ls-remote", "--heads", "origin"], text=True)
    return {
        ref.strip(): sha.strip()
        for sha, ref in (line.split("\t", 1) for line in raw.splitlines() if "\t" in line)
    }


def git_tag_shas():
    raw = subprocess.check_output(["git", "ls-remote", "--tags", "origin"], text=True)
    return {line.split("\t", 1)[0].strip() for line in raw.splitlines() if "\t" in line}


def sha_in_main(repository):
    def check(sha):
        result = subprocess.run(
            ["gh", "api", f"repos/{repository}/compare/main...{sha}", "--jq", ".status"],
            text=True,
            capture_output=True,
            check=False,
        )
        return result.returncode == 0 and result.stdout.strip() in ("behind", "identical")

    return check


def used_upstream(repository):
    """In a fork, an open pull request into the parent repository also needs its branch."""
    command = ["gh", "api", f"repos/{repository}", "--jq", ".parent.full_name // empty"]
    parent = subprocess.check_output(command, text=True).strip()
    owner = repository.partition("/")[0]
    return lambda name: bool(
        parent and gh_items(f"repos/{parent}/pulls?state=open&head={owner}:{name}")
    )


def run_reviewed(mode, repository, kept, now, upstream):
    """The one-time list: same SHA lease as the weekly rule, in batches, each on fresh data."""
    if not os.path.exists(REVIEWED):
        return
    with open(REVIEWED, encoding="utf-8") as handle:
        text = handle.read()
    entries = reviewed_entries(text)
    if reviewed_expired(text, now):
        print("Reviewed list has ended; nothing taken from it")
        return
    in_main = sha_in_main(repository)
    deleted = 0
    for start in range(0, len(entries), BATCH):
        branches = gh_items(f"repos/{repository}/branches?per_page=100")
        prs = gh_items(f"repos/{repository}/pulls?state=all&per_page=100")
        batch = [
            (name, sha)
            for name, sha in entries[start : start + BATCH]
            if name not in kept
            and reviewed_ok(name, sha, branches, prs, repository, in_main)
            and not upstream(name)
        ]
        if mode == "audit" or not batch:
            for name, sha in batch:
                print(f"REVIEWED only: {name} (SHA {sha[:12]})")
            continue
        # Per ref compare-and-delete: a concurrent push makes the lease of that ref fail.
        leases = [f"--force-with-lease=refs/heads/{name}:{sha}" for name, sha in batch]
        refs = [f":refs/heads/{name}" for name, _ in batch]
        result = subprocess.run(
            ["git", "push", *leases, "origin", *refs], text=True, capture_output=True, check=False
        )
        # Which ref Git refused, and why.
        refused = [x.strip() for x in result.stderr.splitlines() if x.startswith(" ! ")]
        for line in refused:
            print(line)
        left = git_heads()
        for name, sha in batch:
            gone = "refs/heads/" + name not in left
            deleted += gone
            state = "DELETED" if gone else "KEPT, Git refused"
            print(f"{state} {name} (reviewed, SHA {sha[:12]})")
        if result.returncode and not refused:
            raise SystemExit("The push failed as a whole: " + result.stderr[-500:])
    print(f"Reviewed={len(entries)}; deleted={deleted}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=("audit", "apply"), default="audit")
    parser.add_argument("--repository", required=True)
    args = parser.parse_args()
    repository = args.repository
    if repository != os.getenv("GITHUB_REPOSITORY") or repository not in {
        "xantic21/coffee-lab",
        "xantic21/nfl-pulse",
        "xantic21/henning-hub",
        "xantic21/stride",
        "xantic21/garmin-chatgpt-cockpit",
        "xantic21/hevy2garmin",
        "xantic21/xantic21",
    }:
        raise SystemExit("Repository identity does not match allowlist; no changes")
    if os.getenv("GITHUB_REF") != "refs/heads/main":
        raise SystemExit("Not running on main; no changes")
    if args.mode == "apply" and os.getenv("GITHUB_EVENT_NAME") != "schedule":
        raise SystemExit("Only the scheduled main-branch workflow can delete refs")
    now = datetime.now(timezone.utc)
    with open(KEPT, encoding="utf-8") as handle:
        kept = kept_names(handle.read())
    upstream = used_upstream(repository)
    run_reviewed(args.mode, repository, kept, now, upstream)
    branches = gh_items(f"repos/{repository}/branches?per_page=100")
    prs = gh_items(f"repos/{repository}/pulls?state=all&per_page=100")
    ref_snapshot = git_heads()
    tags = git_tag_shas()
    protected_shas = {
        b["commit"]["sha"] for b in branches if b.get("protected") or not safe_name(b.get("name"))
    }
    eligible = []
    for branch in branches:
        if branch.get("name") in kept:
            continue
        found = candidate(branch, prs, repository, now, protected_shas | tags)
        if found and ref_snapshot.get("refs/heads/" + found["branch"]) == found["sha"]:
            eligible.append(found)
    eligible.sort(key=lambda x: (x["merged_at"], x["branch"]))
    # Merged work that stays: reported with the reason, never removed here (a reviewed list can take it).
    taken = {item["branch"] for item in eligible}
    for branch in branches:
        name = branch.get("name")
        found = name not in taken and candidate(branch, prs, repository, now, set(), any_name=True)
        if found:
            reason = (
                "KEPT by the kept list"
                if name in kept
                else "KEPT by its name"
                if not safe_name(name)
                else "KEPT by a tag or a protected branch on the same commit, or a tip that moved"
            )
            print(f"{reason}: {name} (PR #{found['pr']}, SHA {found['sha'][:12]})")
    print(
        f"Mode={args.mode}; repository={repository}; branches={len(branches)}; eligible={len(eligible)}; max_deletions={MAX_REMOVALS}"
    )
    if len(eligible) > MAX_REMOVALS:
        print(f"Only first {MAX_REMOVALS} eligible refs handled per weekly run")
    deleted = 0
    for item in eligible[:MAX_REMOVALS]:
        name = item["branch"]
        sha = item["sha"]
        if args.mode == "audit":
            print(f"ELIGIBLE only: {name} (PR #{item['pr']}, SHA {sha[:12]})")
            continue
        # Re-read PRs before each deletion; any new open PR vetoes removal.
        current_prs = gh_items(f"repos/{repository}/pulls?state=all&per_page=100")
        original_branch = next((b for b in branches if b["name"] == name), None)
        if (
            not original_branch
            or candidate(original_branch, current_prs, repository, now, protected_shas | tags)
            != item
        ):
            print(f"SKIP changed PR state: {name}")
            continue
        if upstream(name):
            print(f"SKIP open upstream pull request: {name}")
            continue
        # Atomic SHA compare-and-delete: a concurrent push makes the lease fail.
        remote_ref = "refs/heads/" + name
        if git_heads().get(remote_ref) != sha:
            print(f"SKIP moved ref: {name}")
            continue
        result = subprocess.run(
            ["git", "push", f"--force-with-lease={remote_ref}:{sha}", "origin", ":" + remote_ref],
            text=True,
            capture_output=True,
            check=False,
        )
        if result.returncode:
            if not any(line.startswith(" ! ") for line in result.stderr.splitlines()):
                raise SystemExit("The push failed as a whole: " + result.stderr[-500:])
            # Never retry without the lease, and never force-delete a moved ref.
            print(f"SKIP Git rejected leased deletion: {name}: {result.stderr[-500:]}")
            continue
        deleted += 1
        print(f"DELETED {name} (merged PR #{item['pr']}, SHA {sha[:12]})")
    print(f"Eligible={len(eligible)}; deleted={deleted}; retained={len(branches) - deleted}")


if __name__ == "__main__":
    main()
