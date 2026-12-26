"""The GO Deploy gate (runbook block D, step 2): one planted fault per condition."""

from __future__ import annotations

import copy
import importlib.util
from pathlib import Path

import pytest

_PATH = Path(__file__).resolve().parents[1] / "tools" / "maintenance" / "check_go_deploy.py"
_spec = importlib.util.spec_from_file_location("check_go_deploy", _PATH)
gate = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gate)

SHA = "a" * 40
R = gate.REPO
PULL = f"repos/{R}/pulls/7"
COMMENT = f"repos/{R}/issues/comments/99"
MAIN = f"repos/{R}/git/ref/heads/main"
RUNS = f"repos/{R}/actions/runs?head_sha={SHA}&branch=main&event=push&per_page=100"
DEPLOYMENTS = f"repos/{R}/deployments?sha={SHA}&environment=Production&per_page=100"


def good() -> dict:
    return {
        PULL: {
            "number": 7,
            "base": {"ref": "main", "repo": {"full_name": R}},
            "merged": True,
            "merge_commit_sha": SHA,
            "merged_at": "2026-01-01T10:00:00Z",
        },
        COMMENT: {
            "id": 99,
            "issue_url": f"https://api.github.com/repos/{R}/issues/7",
            "user": {"login": gate.OWNER, "type": "User"},
            "author_association": "OWNER",
            "performed_via_github_app": None,
            "created_at": "2026-01-01T11:00:00Z",
            "updated_at": "2026-01-01T11:00:00Z",
            "body": f"GO Deploy {SHA}",
        },
        MAIN: {"object": {"sha": SHA}},
        RUNS: {
            "total_count": 1,
            "workflow_runs": [
                {"head_sha": SHA, "status": "completed", "conclusion": "success", "run_attempt": 1}
            ],
        },
        DEPLOYMENTS: [],
    }


def run(answers: dict, commit: str = SHA) -> int:
    def get(path: str):
        if path not in answers:
            raise gate.Refused(f"cannot read {path}")
        return answers[path]

    return gate.main(["--pr", "7", "--comment", "99", "--commit", commit], get)


def test_the_owners_go_passes_and_prints_nothing(capsys):
    assert run(good()) == 0
    assert capsys.readouterr() == ("", "")


DROP = object()
FAULTS = [
    (PULL, ("number",), 8),
    (PULL, ("base", "repo", "full_name"), "someone/fork"),
    (PULL, ("base", "ref"), "other"),
    (PULL, ("merged",), False),
    (PULL, ("merge_commit_sha",), "b" * 40),
    (PULL, ("merged_at",), None),
    (COMMENT, ("id",), 98),
    (COMMENT, ("issue_url",), f"https://api.github.com/repos/{R}/issues/17"),
    (COMMENT, ("user", "login"), "someone"),
    (COMMENT, ("user", "type"), "Bot"),
    (COMMENT, ("author_association",), "COLLABORATOR"),
    (COMMENT, ("performed_via_github_app",), {"slug": "an-app"}),
    (COMMENT, ("performed_via_github_app",), DROP),
    (COMMENT, ("updated_at",), "2026-01-01T11:00:01Z"),
    (COMMENT, ("created_at",), DROP),
    (COMMENT, ("body",), f"GO Deploy {SHA} please"),
    (COMMENT, ("body",), f"GO Deploy {SHA}\n"),
    (COMMENT, ("body",), f"GO Deploy {'b' * 40}"),
    (MAIN, ("object", "sha"), "b" * 40),
    (RUNS, ("workflow_runs", 0, "head_sha"), "b" * 40),
    (RUNS, ("workflow_runs", 0, "status"), "in_progress"),
    (RUNS, ("workflow_runs", 0, "conclusion"), "failure"),
    (RUNS, ("workflow_runs", 0, "run_attempt"), 2),
    (RUNS, ("total_count",), 101),
]


@pytest.mark.parametrize(("path", "keys", "value"), FAULTS)
def test_one_planted_fault_refuses(path, keys, value, capsys):
    answers = copy.deepcopy(good())
    target = answers[path]
    for key in keys[:-1]:
        target = target[key]
    if value is DROP:
        del target[keys[-1]]
    else:
        target[keys[-1]] = value
    assert run(answers) == 1
    out, err = capsys.readouterr()
    assert out == "" and err.startswith("refused: ") and err.count("\n") == 1


def test_a_comment_from_before_the_merge_refuses():
    answers = good()
    answers[COMMENT]["created_at"] = answers[COMMENT]["updated_at"] = "2026-01-01T09:00:00Z"
    assert run(answers) == 1


def test_no_ci_run_refuses():
    answers = good()
    answers[RUNS] = {"total_count": 0, "workflow_runs": []}
    assert run(answers) == 1


def test_github_is_the_only_host(monkeypatch):
    seen = []

    class Done:
        returncode = 0
        stdout = "{}"

    monkeypatch.setattr(gate.subprocess, "run", lambda args, **_: seen.append(args) or Done())
    gate.gh_get("repos/x")
    assert seen == [["gh", "api", "--hostname", "github.com", "--method", "GET", "repos/x"]]


def test_an_existing_production_deployment_refuses():
    answers = good()
    answers[DEPLOYMENTS] = [{"id": 1}]
    assert run(answers) == 1


@pytest.mark.parametrize("path", [PULL, COMMENT, MAIN, RUNS, DEPLOYMENTS])
def test_an_unreadable_answer_refuses(path):
    answers = good()
    del answers[path]
    assert run(answers) == 1


@pytest.mark.parametrize("commit", ["a" * 39, "A" * 40, "main"])
def test_a_short_or_odd_commit_refuses(commit):
    assert run(good(), commit) == 1
