#!/usr/bin/env python3
"""Read-only gate of runbook block D, step 2: is this the owner's `GO Deploy` comment?

Exit 0 only when every condition holds. Otherwise exit 1 and print the reason, nothing else.
Reads GitHub through `gh api` (GET only); it deploys and writes nothing.

  python3 tools/maintenance/check_go_deploy.py --pr N --comment ID --commit FULL_SHA
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from collections.abc import Callable
from datetime import datetime

REPO = "xantic21/hevy2garmin"
OWNER = REPO.split("/")[0]


class Refused(Exception):
    """A condition of the gate does not hold."""


def gh_get(path: str) -> object:
    done = subprocess.run(
        ["gh", "api", "--hostname", "github.com", "--method", "GET", path],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    if done.returncode != 0:
        raise Refused(f"cannot read {path}")
    return json.loads(done.stdout)


def _require(holds: bool, reason: str) -> None:
    if not holds:
        raise Refused(reason)


def _time(value: object) -> datetime:
    _require(isinstance(value, str), "a timestamp is missing")
    return datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def check(pr: int, comment_id: int, commit: str, get: Callable[[str], object] = gh_get) -> None:
    """Raise Refused unless every condition holds."""
    _require(re.fullmatch(r"[0-9a-f]{40}", commit) is not None, "the commit is not a full SHA")

    pull = get(f"repos/{REPO}/pulls/{pr}")
    _require(pull["number"] == pr, "another pull request was returned")
    _require(pull["base"]["repo"]["full_name"] == REPO, "the pull request is in another repository")
    _require(pull["base"]["ref"] == "main", "the pull request does not target main")
    _require(pull["merged"] is True, "the pull request is not merged")
    _require(pull["merge_commit_sha"] == commit, "the commit is not this pull request's merge")

    comment = get(f"repos/{REPO}/issues/comments/{comment_id}")
    _require(comment["id"] == comment_id, "another comment was returned")
    _require(
        comment["issue_url"].endswith(f"/repos/{REPO}/issues/{pr}"),
        "the comment is on another pull request",
    )
    _require(comment["user"]["login"] == OWNER, "the author is not the repository owner")
    _require(comment["user"]["type"] == "User", "the author is not a user")
    _require(comment["author_association"] == "OWNER", "the association is not OWNER")
    _require("performed_via_github_app" in comment, "the app field is missing")
    _require(comment["performed_via_github_app"] is None, "the comment was posted through an app")
    _require(comment["created_at"] == comment["updated_at"], "the comment was edited")
    _require(
        _time(comment["created_at"]) > _time(pull["merged_at"]),
        "the comment was not written after the merge",
    )
    _require(comment["body"] == f"GO Deploy {commit}", "the text is not exactly the GO")

    head = get(f"repos/{REPO}/git/ref/heads/main")
    _require(head["object"]["sha"] == commit, "the commit is not the current main")

    runs = get(f"repos/{REPO}/actions/runs?head_sha={commit}&branch=main&event=push&per_page=100")
    _require(runs["total_count"] == len(runs["workflow_runs"]), "not all CI runs were returned")
    _require(len(runs["workflow_runs"]) > 0, "no CI run of this commit on main")
    for run in runs["workflow_runs"]:
        _require(run["head_sha"] == commit, "a CI run of another commit was returned")
        _require(run["status"] == "completed", "a CI run on main is not finished")
        _require(run["conclusion"] == "success", "a CI run on main did not succeed")
        _require(run["run_attempt"] == 1, "a CI run on main is not a first attempt")

    deployments = get(f"repos/{REPO}/deployments?sha={commit}&environment=Production&per_page=100")
    _require(deployments == [], "a production deployment of this commit already exists")


def main(argv: list[str] | None = None, get: Callable[[str], object] = gh_get) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pr", type=int, required=True)
    parser.add_argument("--comment", type=int, required=True)
    parser.add_argument("--commit", required=True)
    args = parser.parse_args(argv)
    try:
        check(args.pr, args.comment, args.commit, get)
    except Refused as refusal:
        print(f"refused: {refusal}", file=sys.stderr)
        return 1
    except Exception as error:  # noqa: BLE001 - fail closed: anything unreadable refuses
        print(f"refused: unreadable answer ({type(error).__name__})", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
