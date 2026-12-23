"""Network-free tests for the portfolio GitHub-only monitoring control plane."""

import base64
import contextlib
import http.client
import io
import json
import os
import re
import tempfile
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import ops

NOW = datetime(2026, 12, 20, tzinfo=timezone.utc)
HUB = {"qa": ["hacc-quality.yml"], "schedules": {"safe-branch-cleanup.yml": 7}}
# A product with every kind of accepted path and entry; the repository's own policy.json is checked as well.
PROFILES = {
    "ci.yml": {
        "push main": {
            "full": ["classify", "build :: Real build"],
            "reuse": ["classify", "reuse", "@green pull request tree: gate"],
            "docs": [
                "classify",
                "build :: Nothing to build | Still nothing to build",
                r"@only files: guide/.+|\w+\.md",
            ],
        },
        "push release/*": {
            "release": ["classify", "build :: Real build", "authorize", "sign", "verify"]
        },
    },
    "deploy.yml": {"push main": {"deployment": ["deploy :: End-to-end check"]}},
    "launch.yml": {
        "push main": {
            "publication": ["gate", "publish"],
            "no publication": [
                "gate",
                "@title does not start with: release:",
                r"@no file: .*version\.json",
            ],
        },
        "workflow_dispatch main": {
            "signed": ["build", "sign", "notes (any result)"],
            "unsigned": ["build"],
        },
    },
}


KINDS = ("@green pull request tree", "@only files", "@no file", "@title does not start with")


@contextlib.contextmanager
def own_policy():
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "policy.json")
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(
                {
                    "repository": "stride",
                    "qa": ["stride-ci.yml"],
                    "schedules": {},
                    "run_profiles": PROFILES,
                },
                handle,
            )
        with patch.object(ops, "POLICY_FILE", path):
            yield


def run(conclusion="success", age=0, event="schedule"):
    date = (NOW - timedelta(days=age)).isoformat()
    return {
        "status": "completed",
        "conclusion": conclusion,
        "event": event,
        "created_at": date,
        "updated_at": date,
    }


class SafetyTests(unittest.TestCase):
    def test_two_failures_are_a_blocker(self):
        self.assertTrue(ops.failing_twice([run("failure"), run("timed_out", 1)], NOW))

    def test_one_failure_does_not_page(self):
        self.assertFalse(ops.failing_twice([run("failure"), run("success", 1)], NOW))
        self.assertFalse(ops.failing_twice([run("failure")], NOW))

    def test_cancelled_is_not_sustained_failure(self):
        self.assertFalse(ops.failing_twice([run("cancelled"), run("failure", 1)], NOW))
        self.assertFalse(ops.failing_twice([run("cancelled"), run("cancelled", 1)], NOW))

    def test_a_cancelled_run_does_not_hide_a_row_of_failures(self):
        row = [run("failure"), run("cancelled", 1), run("failure", 2)]
        self.assertTrue(ops.failing_twice(row, NOW))
        self.assertTrue(ops.failing_twice([run("cancelled"), *row], NOW))
        row[2] = run("success", 2)
        self.assertFalse(ops.failing_twice(row, NOW))

    def test_a_workflow_that_cannot_start_is_a_failure(self):
        self.assertTrue(ops.failing_twice([run("startup_failure"), run("startup_failure", 1)], NOW))
        self.assertFalse(
            ops.failing_twice([run("success"), run("failure", 1), run("failure", 2)], NOW)
        )

    def test_stale_results_do_not_page(self):
        self.assertFalse(ops.failing_twice([run("failure", 20), run("failure", 21)], NOW))

    def test_two_successes_confirm_recovery(self):
        self.assertTrue(ops.success_twice([run(), run(age=1)]))
        self.assertFalse(ops.success_twice([run("failure"), run()]))

    def test_disabled_schedule_detected(self):
        self.assertEqual(
            ops.schedule_problem("disabled_manually", [], 7, NOW), "inactive or disabled workflow"
        )

    def test_a_schedule_that_never_ran_is_a_problem(self):
        self.assertEqual(
            ops.schedule_problem("active", [], 7, NOW), "no scheduled execution observed"
        )

    def test_schedule_delay_and_transient_failure(self):
        self.assertEqual(
            ops.schedule_problem("active", [run(age=11)], 7, NOW), "scheduled execution overdue"
        )
        self.assertIsNone(ops.schedule_problem("active", [run("failure")], 7, NOW))
        self.assertEqual(
            ops.schedule_problem("active", [run("failure"), run("failure", 1)], 7, NOW),
            "two consecutive scheduled failures",
        )

    def test_ambiguous_does_not_close_issue(self):
        response = {"has_issues": True}
        current = [{"number": 15, "state": "open", "body": "<!-- portfolio-ops:qa:quality.yml -->"}]
        with patch.object(ops, "api", side_effect=[response, current, current]) as mocked:
            self.assertEqual(
                ops.issue_sync("xantic21/coffee-lab", {"qa:quality.yml": None}, NOW), []
            )
            self.assertEqual(mocked.call_count, 3)

    def test_confirmed_recovery_closes_existing_issue(self):
        response = {"has_issues": True}
        current = [{"number": 15, "state": "open", "body": "<!-- portfolio-ops:qa:quality.yml -->"}]
        with patch.object(
            ops, "api", side_effect=[response, current, current, {"state": "closed"}]
        ) as mocked:
            changes = ops.issue_sync("xantic21/coffee-lab", {"qa:quality.yml": False}, NOW)
            self.assertEqual(len(changes), 1)
            self.assertEqual(mocked.call_args.args[2], "PATCH")

    def test_api_failures_are_unknown_and_never_open_issues(self):
        policy = {"qa": ["ci.yml"], "schedules": {"safe-branch-cleanup.yml": 7}}
        for error in (
            ops.urllib.error.URLError("offline"),
            TimeoutError(),
            ValueError("bad json"),
            RuntimeError("Missing job-scoped GITHUB_TOKEN"),
            KeyError("workflow_runs"),
            # A truncated response (Content-Length or chunked): an HTTPException, not an OSError.
            http.client.IncompleteRead(b"{", 10),
        ):
            with self.subTest(error=type(error).__name__):
                with patch.object(ops, "api", side_effect=error):
                    found, rows = ops.checks("xantic21/hevy2garmin", policy, NOW)
                self.assertEqual(found, {})
                self.assertEqual(len(rows), 2)
                self.assertTrue(all("unknown; API error" in value for _, value in rows))

    def test_unexpected_defects_are_not_swallowed(self):
        policy = {"qa": ["ci.yml"], "schedules": {}}
        with (
            patch.object(ops, "api", side_effect=ZeroDivisionError()),
            self.assertRaises(ZeroDivisionError),
        ):
            ops.checks("xantic21/hevy2garmin", policy, NOW)

    def test_newest_marked_issue_is_selected(self):
        marker = "<!-- portfolio-ops:qa:ci.yml -->"
        current = [
            {"number": 4, "state": "closed", "body": marker},
            {"number": 9, "state": "closed", "body": marker},
        ]
        with patch.object(
            ops, "api", side_effect=[{"has_issues": True}, current, [], {"state": "open"}]
        ) as mocked:
            changes = ops.issue_sync("xantic21/hevy2garmin", {"qa:ci.yml": True}, NOW)
        self.assertEqual(changes, ["Reopened #9 for qa:ci.yml"])
        self.assertEqual(mocked.call_args.args[1], "issues/9")
        # An older own blocker that is still open already tracks the failure: nothing to reopen.
        current[0]["state"] = "open"
        with patch.object(ops, "api", side_effect=[{"has_issues": True}, current, []]) as mocked:
            self.assertEqual(ops.issue_sync("xantic21/hevy2garmin", {"qa:ci.yml": True}, NOW), [])
        self.assertEqual(mocked.call_count, 3)

    def test_policy_of_this_repository(self):
        with open(ops.POLICY_FILE, encoding="utf-8") as handle:
            policy = json.load(handle)
        self.assertEqual(set(policy), {"repository", "qa", "schedules", "run_profiles"})
        own = "xantic21/" + policy["repository"]
        self.assertEqual(os.environ.get("GITHUB_REPOSITORY", own), own)
        self.assertTrue(
            set(policy["qa"]) <= set(policy["run_profiles"]),
            "every monitored workflow on main has a profile",
        )
        workflows = os.path.join(
            os.path.dirname(ops.POLICY_FILE), "..", "..", ".github", "workflows"
        )
        for name in {*policy["qa"], *policy["schedules"], *policy["run_profiles"]}:
            self.assertTrue(os.path.exists(os.path.join(workflows, name)), name)
        for name, contexts in policy["run_profiles"].items():
            with open(os.path.join(workflows, name), encoding="utf-8") as handle:
                text = handle.read()
            for entry in (
                e
                for profiles in contexts.values()
                for entries in profiles.values()
                for e in entries
            ):
                if entry.startswith("@"):
                    continue
                job, _, steps = entry.partition(" :: ")
                for part in [re.sub(r" \(.*\)$", "", job), *(steps.split(" | ") if steps else [])]:
                    self.assertIn(part, text, name + " no longer has this job or step")


class ApiUrlTests(unittest.TestCase):
    """The repository resource has no trailing slash (HTTP 404, first Sunday readiness run)."""

    def urls(self, *paths):
        seen = []

        class Response(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        def fake_urlopen(request, timeout=None):
            seen.append(request.full_url)
            return Response(b"{}")

        with (
            patch.dict(os.environ, {"GH_TOKEN": "test-token"}),
            patch.object(ops.urllib.request, "urlopen", side_effect=fake_urlopen),
        ):
            for path in paths:
                ops.api("xantic21/hevy2garmin", path)
        return seen

    def test_repository_resource_has_no_trailing_slash(self):
        self.assertEqual(
            self.urls("", "/"), ["https://api.github.com/repos/xantic21/hevy2garmin"] * 2
        )

    def test_sub_resources_keep_one_separator(self):
        self.assertEqual(
            self.urls("branches/main", "/issues?state=all&per_page=100"),
            [
                "https://api.github.com/repos/xantic21/hevy2garmin/branches/main",
                "https://api.github.com/repos/xantic21/hevy2garmin/issues?state=all&per_page=100",
            ],
        )


class ReadinessTests(unittest.TestCase):
    REPO = "xantic21/hevy2garmin"

    def fake_api(self, refuse_pulls):
        def answer(repository, path, method="GET", payload=None):
            if path == "":
                return {"private": False}
            if path == "branches/main":
                return {"commit": {"sha": "a" * 40}}
            if path.startswith("pulls"):
                if refuse_pulls:
                    raise self.http(403)
                return [{"user": {"login": "dependabot[bot]"}}, {"user": {"login": "xantic21"}}]
            if path.startswith("releases"):
                return [{"tag_name": "v1.0.0", "draft": False}]
            if path.startswith("actions/artifacts"):
                return {"total_count": 3}
            return {
                "workflow_runs": [
                    {"status": "completed", "conclusion": "success", "head_sha": "a" * 40, "id": 1}
                ]
            }

        return answer

    def readiness_text(self, answer):
        with patch.object(ops, "api", side_effect=answer):
            return "\n".join(ops.readiness(self.REPO, HUB))

    def test_refused_pull_list_is_reported_unknown_not_zero(self):
        text = self.readiness_text(self.fake_api(refuse_pulls=True))
        self.assertIn("- Open pull requests: unknown (HTTP 403", text)
        self.assertIn("- Dependabot PRs: unknown (HTTP 403", text)
        self.assertNotIn("Open pull requests: 0", text)
        self.assertIn("- Main SHA: `" + "a" * 40 + "`", text)

    def test_listed_pull_requests_are_counted(self):
        text = self.readiness_text(self.fake_api(refuse_pulls=False))
        self.assertIn("- Open pull requests: 2", text)
        self.assertIn("- Dependabot PRs: 1", text)

    def failing_on(self, prefix, error):
        normal = self.fake_api(refuse_pulls=False)

        def answer(repository, path, method="GET", payload=None):
            if (path == "") if prefix == "" else path.startswith(prefix):
                raise error
            return normal(repository, path, method, payload)

        return answer

    @staticmethod
    def http(code, headers=None):
        return urllib.error.HTTPError("https://api.github.com/x", code, "x", headers or {}, None)

    def test_only_permission_statuses_on_pulls_become_unknown(self):
        for code in (403, 404):
            with self.subTest(code=code):
                text = self.readiness_text(self.failing_on("pulls", self.http(code)))
                self.assertIn("- Open pull requests: unknown (HTTP " + str(code), text)
        # Unlike checks(), readiness() is not wrapped in API_ERRORS: these fail the job.
        for error in (
            self.http(500),
            self.http(502),
            self.http(429),
            self.http(401),
            self.http(403, {"X-RateLimit-Remaining": "0"}),
            self.http(403, {"Retry-After": "60"}),
            urllib.error.URLError("timeout"),
        ):
            with self.subTest(error=repr(error)), self.assertRaises(type(error)):
                self.readiness_text(self.failing_on("pulls", error))

    def test_errors_outside_the_pull_listing_still_fail(self):
        # "" matches only the repository resource itself, the others their own sub-resource.
        for prefix in ("", "branches/main", "releases", "actions/artifacts", "actions/workflows"):
            with self.subTest(prefix=prefix), self.assertRaises(urllib.error.HTTPError):
                self.readiness_text(self.failing_on(prefix, self.http(404)))


class IssueSyncScopeTests(unittest.TestCase):
    MARKER = "<!-- portfolio-ops:qa:quality.yml -->"

    def issue(self, number, state, pr=False):
        item = {"number": number, "state": state, "body": self.MARKER}
        if pr:
            item["pull_request"] = {}
        return item

    def sync(self, answers, is_bad):
        with patch.object(ops, "api", side_effect=answers) as mocked:
            logs = ops.issue_sync("xantic21/coffee-lab", {"qa:quality.yml": is_bad}, NOW)
        return logs, mocked

    def test_issue_scan_covers_own_issues_and_all_open_issues(self):
        _, mocked = self.sync([{"has_issues": True}, [], []], None)
        own, open_scan = mocked.call_args_list[1].args[1], mocked.call_args_list[2].args[1]
        self.assertIn("creator=github-actions%5Bbot%5D", own)
        self.assertIn("state=all", own)
        self.assertIn("state=open", open_scan)
        self.assertNotIn("creator=", open_scan)

    def test_open_blocker_found_only_by_the_open_scan_is_not_duplicated(self):
        logs, mocked = self.sync([{"has_issues": True}, [], [self.issue(9, "open")]], True)
        self.assertEqual(logs, [])
        self.assertEqual(mocked.call_count, 3)

    def test_truncated_open_scan_never_opens_a_new_issue(self):
        full = [{"number": n, "state": "open", "body": "", "pull_request": {}} for n in range(100)]
        logs, mocked = self.sync([{"has_issues": True}, [], full], True)
        self.assertEqual(mocked.call_count, 3)
        self.assertTrue(logs and "truncated" in logs[0])

    def test_closed_own_blocker_is_reopened_newest_first(self):
        own = [self.issue(15, "closed"), self.issue(20, "closed")]
        logs, mocked = self.sync([{"has_issues": True}, own, [], {"state": "open"}], True)
        self.assertEqual(mocked.call_args.args[1:4], ("issues/20", "PATCH", {"state": "open"}))
        self.assertEqual(logs, ["Reopened #20 for qa:quality.yml"])

    def test_truncated_scan_still_reopens_and_closes_own_issues(self):
        full = [{"number": n, "state": "open", "body": ""} for n in range(100, 200)]
        _, mocked = self.sync([{"has_issues": True}, [self.issue(15, "closed")], full, {}], True)
        self.assertEqual(mocked.call_args.args[1:4], ("issues/15", "PATCH", {"state": "open"}))
        _, mocked = self.sync([{"has_issues": True}, [self.issue(15, "open")], full, {}], False)
        self.assertEqual(mocked.call_args.args[1:4], ("issues/15", "PATCH", {"state": "closed"}))

    def test_marked_pull_requests_never_count(self):
        pr = [self.issue(30, "open", pr=True)]
        logs, mocked = self.sync([{"has_issues": True}, pr, pr, {"number": 31}], True)
        self.assertEqual(mocked.call_args.args[1:3], ("issues", "POST"))
        self.assertEqual(logs, ["Opened #31 for qa:quality.yml"])
        logs, mocked = self.sync([{"has_issues": True}, pr, pr], False)
        self.assertEqual(logs, [])
        self.assertEqual(mocked.call_count, 3)

    def test_foreign_marked_issue_is_never_closed_and_blocks_duplicates(self):
        foreign = [self.issue(85, "open")]
        for is_bad in (False, True):
            with self.subTest(is_bad=is_bad):
                logs, mocked = self.sync([{"has_issues": True}, [], foreign], is_bad)
                self.assertEqual(logs, [])
                self.assertEqual(mocked.call_count, 3)

    def test_new_blocker_is_opened_once_when_the_scan_is_complete(self):
        logs, mocked = self.sync([{"has_issues": True}, [], [], {"number": 10}], True)
        self.assertEqual(mocked.call_args.args[1:3], ("issues", "POST"))
        self.assertEqual(logs, ["Opened #10 for qa:quality.yml"])

    def test_disabled_issues_return_before_any_scan(self):
        logs, mocked = self.sync([{"has_issues": False}], True)
        self.assertEqual(logs, ["Issues disabled; no issue mutation (xantic21/coffee-lab)"])
        self.assertEqual(mocked.call_count, 1)


class LedgerTests(unittest.TestCase):
    """IIOA-PORTFOLIO-16: daily runner-minutes ledger from run and job metadata (network-free)."""

    DAY = datetime(2026, 12, 19, tzinfo=timezone.utc)

    def job(self, seconds, conclusion="success", attempt=1, runner="GitHub Actions 1"):
        start = self.DAY + timedelta(hours=10)
        return {
            "conclusion": conclusion,
            "run_attempt": attempt,
            "runner_name": runner,
            "started_at": start.isoformat(),
            "completed_at": (start + timedelta(seconds=seconds)).isoformat(),
        }

    def run_row(
        self,
        rid,
        at=None,
        status="completed",
        path=".github/workflows/ci.yml",
        event="push",
        attempt=1,
    ):
        return {
            "id": rid,
            "status": status,
            "path": path,
            "event": event,
            "run_attempt": attempt,
            "name": "Title from run-name",
            "created_at": (at or self.DAY + timedelta(hours=10)).isoformat(),
        }

    def fake(self, runs, jobs, total=None, job_totals=None):
        calls = []

        def answer(repository, path, method="GET", payload=None):
            calls.append(path)
            self.assertEqual(method, "GET")
            if path.startswith("actions/runs?"):
                page = int(path.rsplit("page=", 1)[1])
                return {
                    "total_count": len(runs) if total is None else total,
                    "workflow_runs": runs[(page - 1) * 100 : page * 100],
                }
            rid = int(path.split("/")[2])
            return {"total_count": (job_totals or {}).get(rid, len(jobs[rid])), "jobs": jobs[rid]}

        return answer, calls

    def ledger(self, runs, jobs, clock=None, **kw):
        answer, calls = self.fake(runs, jobs, **kw)
        with patch.object(ops, "api", side_effect=answer):
            lines = ops.ledger("xantic21/stride", NOW, clock=clock)
        line = next(x for x in lines if x.startswith("LEDGER-JSON "))
        return lines, json.loads(line.split(" ", 1)[1]), calls

    def test_job_minutes_follow_the_ees08_method(self):
        self.assertEqual(ops.job_minutes(self.job(61)), 2)
        self.assertEqual(ops.job_minutes(self.job(0)), 0)  # zero length: 0, as ees_metrics.py
        self.assertEqual(ops.job_minutes(self.job(600, "skipped")), 0)
        self.assertEqual(ops.job_minutes(self.job(600, runner=None)), 0)  # never got a runner
        self.assertIsNone(
            ops.job_minutes({"conclusion": "success", "started_at": None, "completed_at": None})
        )

    def test_window_boundaries_query_and_single_page(self):
        runs = [
            self.run_row(1, self.DAY),
            self.run_row(2, self.DAY + timedelta(hours=23, minutes=59, seconds=59)),
            self.run_row(3, self.DAY + timedelta(days=1)),
            self.run_row(4, self.DAY - timedelta(seconds=1)),
        ]
        jobs = {i: [self.job(30)] for i in (1, 2, 3, 4)}
        _, record, calls = self.ledger(runs, jobs)
        self.assertEqual(record["minutes"], 2)  # runs 1 and 2 only
        self.assertFalse(any(c.startswith(("actions/runs/3/", "actions/runs/4/")) for c in calls))
        self.assertEqual(
            calls[0],
            "actions/runs?created=2026-12-19T00%3A00%3A00Z..2026-12-19T23%3A59%3A59Z"
            "&per_page=100&page=1",
        )
        self.assertEqual(sum(1 for c in calls if c.startswith("actions/runs?")), 1)
        self.assertTrue(all(c.endswith("/jobs?filter=all&per_page=100") for c in calls[1:]))

    def test_reruns_count_in_all_attempts_but_not_in_the_profile(self):
        runs = [self.run_row(1, attempt=3), self.run_row(2)]
        jobs = {
            1: [
                self.job(90, attempt=1),
                self.job(90, attempt=1),
                self.job(90, attempt=2),
                self.job(90, attempt=2),
                self.job(30, attempt=3),
                self.job(5, "skipped", attempt=3),
            ],
            2: [self.job(30), self.job(30), self.job(5, "skipped")],
        }
        lines, record, _ = self.ledger(runs, jobs)
        row = record["rows"][0]
        self.assertEqual(
            (row["runs"], row["reruns"], row["jobs_run"], row["jobs_skipped"]), (2, 2, 3, 2)
        )
        self.assertEqual(row["profile"], {"1": 1, "2": 1})  # latest attempts: 1 and 2 jobs run
        self.assertEqual((row["minutes"], row["minutes_all_attempts"]), (3, 11))
        self.assertIn("| ci.yml | push | 2 | 2 | 3 | 2 | 1x2, 1x1 | 3 | 11 |", lines)
        self.assertNotIn("Title from run-name", "\n".join(lines))  # no run-time names

    def test_gaps_are_reported_not_hidden(self):
        runs = [
            self.run_row(1),
            self.run_row(2, status="in_progress"),
            {**self.run_row(3), "created_at": "garbage"},
            self.run_row(4),
        ]
        jobs = {
            1: [
                {
                    "conclusion": "success",
                    "run_attempt": 1,
                    "started_at": None,
                    "completed_at": None,
                }
            ],
            4: [self.job(30)] * 100,
        }
        text = "\n".join(self.ledger(runs, jobs, job_totals={4: 150})[0])
        for gap in (
            "1 job(s) without timestamps",
            "1 run(s) not completed yet",
            "1 run(s) without a readable creation time",
            "**truncated**: 1 run(s) with more than 100 jobs",
        ):
            self.assertIn(gap, text)

    def test_a_missing_total_count_is_reported_not_taken_as_complete(self):
        answer, _ = self.fake([self.run_row(1)], {1: [self.job(30)]})

        def no_count(repository, path, method="GET", payload=None):
            data = answer(repository, path, method, payload)
            if path.startswith("actions/runs?"):
                data = {k: v for k, v in data.items() if k != "total_count"}
            return data

        with patch.object(ops, "api", side_effect=no_count):
            text = "\n".join(ops.ledger("xantic21/stride", NOW))
        self.assertIn("**run count unknown**", text)

    def test_listing_cap_and_time_budget_truncate_visibly(self):
        runs = [self.run_row(i) for i in range(1, 501)]
        jobs = {i: [self.job(30)] for i in range(1, 501)}
        ticks = iter(range(10000))

        def clock():  # one second per call
            return self.DAY + timedelta(seconds=next(ticks))

        lines, record, calls = self.ledger(runs, jobs, clock=clock, total=650)
        self.assertEqual(
            sum(1 for c in calls if c.startswith("actions/runs?")), ops.LEDGER_MAX_PAGES
        )
        self.assertGreater(record["budget_skipped_runs"], 0)
        self.assertLess(sum(1 for c in calls if "/jobs?" in c), 500)
        text = "\n".join(lines)
        self.assertIn("truncated by the time budget", text)
        self.assertIn("**truncated**: 500 of 650 runs listed", text)

    def health_main(self, mode, ledger_effect, skipped=None, skip_rows=None, out=None):
        env = {
            "GITHUB_REPOSITORY": "xantic21/stride",
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "schedule" if mode == "health" else "workflow_dispatch",
        }
        out = out or io.StringIO()
        blocker = ({"qa:stride-ci.yml": True}, [("QA stride-ci.yml", "BLOCKER")])
        with (
            patch.dict(os.environ, env),
            patch("sys.argv", ["ops.py", "--mode", mode]),
            own_policy(),
            patch.object(ops, "skipped_steps", return_value=(skipped or {}, skip_rows or [])),
            patch.object(ops, "checks", return_value=blocker),
            patch.object(
                ops, "issue_sync", return_value=["Opened #7 for qa:stride-ci.yml"]
            ) as sync,
            patch.object(
                ops, "ledger", side_effect=self.after_health(out, ledger_effect, mode == "health")
            ),
            patch("sys.stdout", out),
        ):
            ops.main()
        return out.getvalue(), sync

    def after_health(self, out, effect, transitions):
        """The ledger may start only after the health block, and in health mode the issue
        transitions, are written."""

        def ledger(repository, now):
            self.assertIn("**QA stride-ci.yml**: BLOCKER", out.getvalue())
            if transitions:
                self.assertIn("Opened #7 for qa:stride-ci.yml", out.getvalue())
            raise effect

        return ledger

    def test_a_ledger_failure_never_changes_the_health_result_or_issue_transitions(self):
        text, sync = self.health_main("health", RuntimeError("boom"))
        sync.assert_called_once()
        self.assertIn("Opened #7 for qa:stride-ci.yml", text)
        self.assertIn("Runner-minutes ledger unavailable: RuntimeError", text)
        # The health result is written before the ledger.
        self.assertLess(text.index("Opened #7"), text.index("ledger unavailable"))
        # A truncated response while the ledger reads is an API failure, not a defect.
        text, _ = self.health_main("health", http.client.IncompleteRead(b"", 5))
        self.assertIn("Runner-minutes ledger unavailable: IncompleteRead", text)

    def test_the_audit_opens_no_issue_so_a_blocker_turns_it_red(self):
        out = io.StringIO()
        with self.assertRaises(SystemExit) as stop:
            self.health_main("health-audit", RuntimeError("boom"), {"skipped:x": False}, out=out)
        self.assertEqual(str(stop.exception), "Blocker: qa:stride-ci.yml")
        self.assertIn("**QA stride-ci.yml**: BLOCKER", out.getvalue())
        for state in (False, None):
            text, sync = self.health_main(
                "health-audit", RuntimeError("boom"), {"qa:stride-ci.yml": state}
            )
            sync.assert_not_called()
            self.assertIn("ledger unavailable", text)

    def test_a_ledger_defect_fails_loudly_after_the_health_result(self):
        # This fork's API_ERRORS semantics: an exception outside the expected API failures is a
        # defect and is not swallowed, but the health result and transitions are already out.
        out = io.StringIO()
        with patch("sys.stdout", out), self.assertRaises(ZeroDivisionError):
            env = {
                "GITHUB_REPOSITORY": "xantic21/stride",
                "GITHUB_REF": "refs/heads/main",
                "GITHUB_EVENT_NAME": "schedule",
            }
            blocker = ({"qa:stride-ci.yml": True}, [("QA stride-ci.yml", "BLOCKER")])
            with (
                patch.dict(os.environ, env),
                patch("sys.argv", ["ops.py", "--mode", "health"]),
                own_policy(),
                patch.object(ops, "skipped_steps", return_value=({}, [])),
                patch.object(ops, "checks", return_value=blocker),
                patch.object(ops, "issue_sync", return_value=["Opened #7 for qa:stride-ci.yml"]),
                patch.object(ops, "ledger", side_effect=ZeroDivisionError()),
            ):
                ops.main()
        self.assertIn("Opened #7 for qa:stride-ci.yml", out.getvalue())

    def test_a_skipped_step_reaches_the_issue_and_an_unread_check_fails_the_job(self):
        _, sync = self.health_main(
            "health", RuntimeError("boom"), {"skipped:stride-ci.yml:push v*": True}
        )
        self.assertEqual(
            sync.call_args.args[1],
            {"qa:stride-ci.yml": True, "skipped:stride-ci.yml:push v*": True},
        )
        with self.assertRaises(SystemExit) as stop:
            self.health_main(
                "health",
                RuntimeError("boom"),
                {},
                [("Mandatory steps stride-ci.yml", "unknown; API error URLError")],
            )
        self.assertIn("Mandatory steps stride-ci.yml", str(stop.exception))

    def test_a_failed_issue_synchronisation_fails_the_job(self):
        env = {
            "GITHUB_REPOSITORY": "xantic21/stride",
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "schedule",
        }
        with (
            patch.dict(os.environ, env),
            patch("sys.argv", ["ops.py", "--mode", "health"]),
            patch("sys.stdout", io.StringIO()),
            own_policy(),
            patch.object(ops, "skipped_steps", return_value=({}, [])),
            patch.object(ops, "checks", return_value=({}, [])),
            patch.object(ops, "issue_sync", side_effect=urllib.error.URLError("timeout")),
            patch.object(ops, "ledger", return_value=[]),
            self.assertRaises(SystemExit) as stop,
        ):
            ops.main()
        self.assertIn("issue synchronisation", str(stop.exception))


class RetryTests(unittest.TestCase):
    def calls(self, errors, method="GET"):
        answers = [
            urllib.error.HTTPError("https://api.github.com/x", e, "x", {}, None)
            if isinstance(e, int)
            else e
            for e in errors
        ]

        class Response(io.BytesIO):
            def __exit__(self, *exc):
                return False

        with (
            patch.dict(os.environ, {"GH_TOKEN": "test-token"}),
            patch.object(ops.time, "sleep"),
            patch.object(
                ops.urllib.request, "urlopen", side_effect=answers + [Response(b"{}")]
            ) as mocked,
        ):
            try:
                ops.api("xantic21/stride", "x", method)
                return mocked.call_count, "ok"
            except urllib.error.URLError as exc:
                return mocked.call_count, getattr(exc, "code", "no answer")

    def test_only_a_read_is_repeated_and_only_after_a_server_error_or_no_answer(self):
        lost = urllib.error.URLError("timeout")
        self.assertEqual(self.calls([503, lost]), (3, "ok"))
        self.assertEqual(self.calls([503, 503, 502]), (3, 502))
        self.assertEqual(self.calls([lost, lost, lost]), (3, "no answer"))
        for code in (401, 403, 404, 429):
            self.assertEqual(self.calls([code]), (1, code))
        self.assertEqual(self.calls([503], "POST"), (1, 503))
        self.assertEqual(self.calls([503], "PATCH"), (1, 503))


class MandatoryStepTests(unittest.TestCase):
    """A green run that skipped a mandatory job or step must be seen, whatever the run says about itself."""

    profiles = PROFILES

    def job(self, name, conclusion="success", steps=()):
        return {
            "name": name,
            "conclusion": conclusion,
            "steps": [{"name": n, "conclusion": c} for n, c in steps],
        }

    def jobs(self, entries):
        """Jobs that meet these profile entries; the facts about the commit are set in check()."""
        found = []
        for entry in entries:
            if not entry.startswith("@"):
                name, _, steps = entry.partition(" :: ")
                steps = [(steps.split(" | ")[0], "success")]
                found.append(self.job(name.removesuffix(" (any result)"), steps=steps))
        return found

    def row(self, workflow, event, ref, number=1, age=0, **change):
        """One entry of GitHub's run list, `age` days old."""
        when = (NOW - timedelta(days=age)).isoformat()
        return {
            "id": number,
            "event": event,
            "head_branch": ref,
            "head_sha": f"{number:040x}",
            "head_commit": {"message": "Merge pull request"},
            "conclusion": "success",
            "path": ".github/workflows/" + workflow,
            "created_at": when,
            "updated_at": when,
            **change,
        }

    def check(
        self,
        workflow,
        event,
        ref,
        jobs,
        files=("src/app.js",),
        title="Merge pull request",
        parents=2,
        same_tree=False,
        green_head=True,
        runs=None,
        only_run=None,
        expect=None,
        gate="success",
        rules=None,
        **change,
    ):
        """skipped_steps() for one commit; `jobs` are those of every run, or a table by run number."""
        runs = runs or [self.row(workflow, event, ref, **change)]
        for row in runs:
            row["head_commit"] = {"message": title}
        head = "f" * 40
        self.paths = []

        def answer(repository, path, method="GET", payload=None):
            self.assertEqual((repository, method), ("xantic21/stride", "GET"))
            self.paths.append(path)
            if path.startswith("contents/tools/portfolio/policy.json?ref="):
                rule = (rules or {}).get(int(path[-40:], 16), {"run_profiles": self.profiles})
                if isinstance(rule, int):
                    raise urllib.error.HTTPError(path, rule, "x", {}, None)
                return {"content": base64.encodebytes(json.dumps(rule).encode()).decode()}
            if path == "actions/runs/9/jobs?filter=latest&per_page=100":
                return {"jobs": [self.job("gate", gate)]}
            if path.endswith("/jobs?filter=latest&per_page=100"):
                return {"jobs": jobs[int(path.split("/")[2])] if isinstance(jobs, dict) else jobs}
            if path == "commits/" + head:
                return {"commit": {"tree": {"sha": "tree" if same_tree else "other"}}}
            if path.startswith("commits/"):
                page = int((re.findall(r"&page=(\d+)", path) or ["1"])[0])
                part = files[(page - 1) * 100 : page * 100]
                return {
                    "commit": {"tree": {"sha": "tree"}},
                    "parents": [{"sha": "0" * 40}, {"sha": head}, {"sha": head}][:parents],
                    "files": [f if isinstance(f, dict) else {"filename": f} for f in part],
                }
            if path.startswith("actions/runs/"):
                return runs[0]
            self.assertIn("status=success", path)
            if "/" + workflow + "/" not in path:
                return {"workflow_runs": []}
            if "event=pull_request" in path:
                self.assertIn("&head_sha=" + head, path)
                return {"workflow_runs": [{"id": 9}] if green_head else []}
            return {"workflow_runs": [r for r in runs if "event=" + r["event"] in path]}

        with patch.object(ops, "api", side_effect=answer):
            return ops.skipped_steps("xantic21/stride", self.profiles, NOW, only_run, expect)

    def blocked(self, *args, **change):
        found, _ = self.check(*args, **change)
        self.assertEqual(len(found), 1)
        return next(iter(found.values()))

    def test_every_profile_of_this_repository_is_met_only_by_its_own_jobs(self):
        with open(ops.POLICY_FILE, encoding="utf-8") as handle:
            own = json.load(handle)["run_profiles"]
        cases = [
            (table, workflow, context)
            for table in (PROFILES, own)
            for workflow in table
            for context in table[workflow]
        ]
        for table, workflow, context in cases:
            self.profiles, profiles = table, table[workflow][context]
            event, ref = context.replace("*", "1.2.0").split(" ")
            with patch.object(ops, "condition_met", return_value=True):
                for name, entries in profiles.items():
                    with self.subTest(workflow=workflow, context=context, profile=name):
                        self.assertFalse(self.blocked(workflow, event, ref, self.jobs(entries)))
            # Without a fact that allows a shorter path, no other profile hides a job that is missing in the full one.
            chosen_by_a_person = event == "workflow_dispatch"
            full = next(iter(profiles.values()))
            for left_out in full:
                rest = self.jobs([e for e in full if e != left_out])
                with (
                    self.subTest(workflow=workflow, context=context, left_out=left_out),
                    patch.object(ops, "condition_met", return_value=False),
                ):
                    found, rows = self.check(
                        workflow,
                        event,
                        ref,
                        rest,
                        only_run=1,
                        expect=next(iter(profiles)) if chosen_by_a_person else None,
                    )
                    self.assertEqual(list(found.values()), [True])
                    self.assertIn("BLOCKER", rows[0][1])

    def test_only_a_choice_at_the_start_may_shorten_a_run_without_a_condition(self):
        with open(ops.POLICY_FILE, encoding="utf-8") as handle:
            own = json.load(handle)["run_profiles"]
        for workflow, contexts in own.items():
            for context, profiles in contexts.items():
                for name, entries in list(profiles.items())[1:]:
                    with self.subTest(workflow=workflow, context=context, profile=name):
                        self.assertTrue(
                            context.startswith("workflow_dispatch ")
                            or any(e.startswith("@") for e in entries)
                        )
                        for entry in entries:
                            if entry.startswith(
                                "@"
                            ):  # an unknown condition or bad pattern stops the run
                                kind, _, value = entry.partition(": ")
                                self.assertIn(kind, KINDS)
                                re.compile(value)

    def test_a_green_release_run_with_a_skipped_signing_chain_is_a_blocker(self):
        jobs = self.jobs(["classify", "build :: Real build"]) + [
            self.job(n, "skipped") for n in ("authorize", "sign", "verify")
        ]
        found, rows = self.check("ci.yml", "push", "release/1.2.0", jobs)
        self.assertEqual(found, {"skipped:ci.yml:push release/*": True})
        self.assertTrue(rows[0][1].endswith("authorize; sign; verify"), rows)

    def test_a_skipped_step_inside_a_green_job_is_a_blocker(self):
        for conclusion, expected in (("success", False), ("skipped", True), ("failure", True)):
            with self.subTest(conclusion=conclusion):
                jobs = [self.job("deploy", steps=[("End-to-end check", conclusion)])]
                self.assertEqual(self.blocked("deploy.yml", "push", "main", jobs), expected)

    def test_a_job_with_any_result_must_have_run(self):
        for conclusion, expected in (("success", False), ("failure", False), ("skipped", True)):
            with self.subTest(conclusion=conclusion):
                jobs = [self.job("build"), self.job("sign"), self.job("notes", conclusion)]
                found, _ = self.check(
                    "launch.yml", "workflow_dispatch", "main", jobs, only_run=1, expect="signed"
                )
                self.assertEqual(list(found.values()), [expected])

    def test_one_of_several_steps_is_enough(self):
        jobs = [
            self.job("classify"),
            self.job("build", steps=[("Still nothing to build", "success")]),
        ]
        self.assertFalse(self.blocked("ci.yml", "push", "main", jobs, files=("NOTES.md",)))

    def test_the_documentation_path_needs_a_change_without_product_files(self):
        jobs = self.jobs(["classify", "build :: Nothing to build"])
        moved = {"filename": "guide/a.txt", "previous_filename": "src/a.txt"}
        for files, expected in (
            (("NOTES.md", "guide/x.png"), False),
            (("guide/a.txt",) * 100, False),
            (("NOTES.md", "src/app.js"), True),
            (("src/NOTES.md",), True),
            (("NOTES.md.js",), True),
            ((moved,), True),
            ((), True),
            (("guide/a.txt",) * 100 + ("src/app.js",), True),
            (("guide/a.txt",) * 1000, True),
        ):
            with self.subTest(files=files[:2], number=len(files)):
                self.assertEqual(
                    self.blocked("ci.yml", "push", "main", jobs, files=files), expected
                )

    def test_a_result_is_reused_only_from_a_green_pull_request_with_the_same_tree(self):
        jobs = self.jobs(["classify", "reuse"])
        for change, expected in (
            ({"same_tree": True}, False),
            ({"same_tree": False}, True),
            ({"same_tree": True, "green_head": False}, True),
            ({"same_tree": True, "gate": "skipped"}, True),
            ({"same_tree": True, "parents": 1}, True),
            ({"same_tree": True, "parents": 3}, True),
        ):
            with self.subTest(change=change):
                self.assertEqual(self.blocked("ci.yml", "push", "main", jobs, **change), expected)

    def test_a_gate_is_asked_for_only_where_the_rule_names_one(self):
        self.profiles = {"ci.yml": {"push main": {"reuse": ["reuse", "@green pull request tree"]}}}
        for gate in ("success", "skipped"):
            jobs = [self.job("reuse")]
            change = {"same_tree": True, "gate": gate}
            self.assertFalse(self.blocked("ci.yml", "push", "main", jobs, **change))

    def test_a_run_is_also_accepted_by_the_rule_of_its_own_commit(self):
        good, bad = self.jobs(["classify", "build :: Real build"]), [self.job("classify")]
        runs = [self.row("ci.yml", "push", "main", n, n - 1) for n in (1, 2)]
        before = {"run_profiles": {"ci.yml": {"push main": {"all": ["classify"]}}}}
        other = {"run_profiles": {"ci.yml": {"push main": {"all": ["classify", "lint"]}}}}

        def found(first, second, **change):
            jobs = {1: first, 2: second}
            blockers, rows = self.check("ci.yml", "push", "main", jobs, runs=runs, **change)
            return blockers.get("skipped:ci.yml:push main"), [r[1] for r in rows]

        # A job that became mandatory later was not skipped before; a job that was mandatory then was.
        self.assertEqual(found(good, bad, rules={2: before}), (False, ["run 1: complete, full"]))
        self.assertEqual(
            found(bad, bad, rules={1: before, 2: before}),
            (False, ["run 1: complete, all by the rule of its own commit"]),
        )
        # A condition that this version does not know proves nothing, and the other runs are still read.
        gone = {"run_profiles": {"ci.yml": {"push main": {"all": ["classify", "@gone: x"]}}}}
        state, rows = found(good, bad, rules={2: gone})
        self.assertEqual((state, rows[0]), (True, "run 1: complete, full"))
        self.assertTrue(rows[1].endswith("policy.json has an unknown condition: @gone: x"), rows)
        state, rows = found(good, bad, rules={2: other})
        self.assertEqual(
            (state, rows[1]), (True, "run 2: BLOCKER: green, but skipped or not proven: lint")
        )
        self.assertTrue(found(good, bad)[0])
        self.assertTrue(found(bad, bad, rules={2: before})[0])
        # No rule yet: every such run is named, and an open issue stays as it is.
        text = "older than the first rule, not judged"
        for rule in (404, {}, {"run_profiles": {"ci.yml": {}}}):
            state, rows = found(good, bad, rules={2: rule})
            self.assertEqual((state, rows[1:]), (False, ["run 2: " + text]))
            state, rows = found(bad, bad, rules={1: rule, 2: rule})
            self.assertEqual((state, rows), (None, ["run 1: " + text, "run 2: " + text]))
        _, rows = found(good, bad, rules={2: 500})
        self.assertIn("unknown; API error HTTPError", rows)
        # A person who names a run asks about today's rule.
        self.assertTrue(found(bad, good, rules={1: before}, only_run=1)[0])

    def test_the_report_names_what_the_nearest_profile_misses(self):
        jobs = self.jobs(["classify", "reuse"])
        _, rows = self.check("ci.yml", "push", "main", jobs)
        self.assertTrue(rows[0][1].endswith("not proven: build :: Real build"), rows)
        _, rows = self.check("launch.yml", "push", "main", self.jobs(["gate"]), title="release: 1")
        self.assertTrue(rows[0][1].endswith("not proven: publish"), rows)
        _, rows = self.check("ci.yml", "push", "main", self.jobs(["reuse"]))
        self.assertTrue(rows[0][1].endswith("not proven: classify"), rows)
        _, rows = self.check("ci.yml", "push", "release/1", self.jobs(["reuse"]))
        self.assertIn("classify; build :: Real build; authorize", rows[0][1])

    def test_a_publication_that_was_asked_for_must_have_run(self):
        jobs = [self.job("gate"), self.job("publish", "skipped")]
        for change, expected in (
            ({}, False),
            ({"title": "release: 1.2.0"}, True),
            ({"files": ("src/app.js", "app/version.json")}, True),
            ({"files": ()}, True),
        ):
            with self.subTest(change=change):
                self.assertEqual(
                    self.blocked("launch.yml", "push", "main", jobs, **change), expected
                )

    def test_an_unknown_condition_stops_the_run(self):
        self.profiles = {"ci.yml": {"push main": {"full": ["a", "@whatever"]}}}
        with self.assertRaises(SystemExit):
            self.check("ci.yml", "push", "main", [self.job("a")])

    def test_every_recent_run_is_judged_and_of_the_older_ones_the_newest(self):
        good, bad = self.jobs(["classify", "build :: Real build"]), [self.job("classify")]
        ages = (0.1, 1, 2.9, 5, 6)

        def found(*skipped):
            runs = [self.row("ci.yml", "push", "main", i + 1, age) for i, age in enumerate(ages)]
            jobs = {i + 1: bad if i + 1 in skipped else good for i in range(len(ages))}
            blockers, rows = self.check("ci.yml", "push", "main", jobs, runs=runs)
            return blockers["skipped:ci.yml:push main"], [r[1].split(":")[0] for r in rows]

        self.assertEqual(found(), (False, ["run 1"]))
        self.assertEqual(found(1), (True, ["run 1"]))
        self.assertEqual(found(3), (True, ["run 1", "run 3"]))
        self.assertEqual(found(4, 5), (False, ["run 1"]))
        self.assertEqual(sum("/jobs" in p for p in self.paths), 3)
        self.assertIn("created=%3E%3D2026-12-06", self.paths[0])
        old = [self.row("ci.yml", "push", "main", n, 4 + n) for n in (1, 2)]
        blockers, _ = self.check("ci.yml", "push", "main", {1: bad, 2: good}, runs=old)
        self.assertEqual(list(blockers.values()), [True])

    def test_other_contexts_are_left_out_and_a_full_page_of_recent_runs_is_unknown(self):
        good = self.jobs(["classify", "build :: Real build"])
        runs = [self.row("ci.yml", "push", "feat/x"), self.row("ci.yml", "push", "main", 2)]
        self.assertEqual(
            self.check("ci.yml", "push", "main", good, runs=runs)[0],
            {"skipped:ci.yml:push main": False},
        )
        for age, unread in ((2, ["Mandatory steps ci.yml"]), (4, [])):
            many = [self.row("ci.yml", "push", "main", n + 1, age) for n in range(100)]
            with self.subTest(age=age):
                _, rows = self.check("ci.yml", "push", "main", good, runs=many)
                self.assertEqual(ops.unread(rows), unread)

    def test_one_named_run_is_checked_or_refused(self):
        ok = self.jobs(["classify", "build :: Real build"])
        self.assertEqual(
            self.check("ci.yml", "push", "main", ok, only_run=1)[0],
            {"skipped:ci.yml:push main": False},
        )
        for workflow, event, ref, change in (
            ("other.yml", "push", "main", {}),
            ("ci.yml", "pull_request", "feat/x", {}),
            ("ci.yml", "push", "main", {"conclusion": "failure"}),
        ):
            with self.subTest(workflow=workflow, event=event), self.assertRaises(SystemExit):
                self.check(workflow, event, ref, ok, only_run=1, **change)

    def test_a_named_run_must_be_the_profile_that_was_meant(self):
        signed = self.jobs(["build", "sign", "notes"])
        for jobs, expect, expected in (
            (signed, "signed", False),
            (signed, None, False),
            (signed[:1], "unsigned", False),
            (signed[:1], None, False),
            (signed[:1], "signed", True),
            (signed, "unsigned", True),
        ):
            with self.subTest(jobs=len(jobs), expect=expect):
                found, _ = self.check(
                    "launch.yml", "workflow_dispatch", "main", jobs, only_run=1, expect=expect
                )
                self.assertEqual(list(found.values()), [expected])

    def test_an_api_error_or_an_incomplete_answer_is_unknown_and_never_green(self):
        run = self.row("ci.yml", "push", "main")
        for answer in (
            urllib.error.URLError("timeout"),
            [{}] * 9,  # no list of runs
            [{"workflow_runs": [run]}, {}, {}, {}, {}, {}],  # no list of jobs
        ):
            with self.subTest(answer=str(answer)[:30]):
                with patch.object(ops, "api", side_effect=answer):
                    found, rows = ops.skipped_steps("xantic21/stride", PROFILES, NOW)
                self.assertEqual(
                    (found, ops.unread(rows)),
                    ({}, ["Mandatory steps " + name for name in PROFILES]),
                )

    def test_the_command_line_fails_on_a_skipped_step_an_unread_check_or_nothing_checked(self):
        env = {"GITHUB_REPOSITORY": "xantic21/stride", "GITHUB_REF": "refs/heads/main"}
        for result, fails in (
            (({"a": False}, [("a", "complete")]), False),
            (({"a": True}, [("a", "BLOCKER")]), True),
            (({}, [("a", "unknown; API error URLError")]), True),
            (({}, []), True),
        ):
            with (
                self.subTest(result=result),
                patch.dict(os.environ, env),
                own_policy(),
                patch("sys.argv", ["ops.py", "--mode", "skips", "--run", "7", "--expect", "x"]),
                patch("sys.stdout", io.StringIO()),
                patch.object(ops, "skipped_steps", return_value=result) as called,
            ):
                if fails:
                    self.assertRaises(SystemExit, ops.main)
                else:
                    ops.main()
                args = called.call_args.args
                self.assertEqual((args[1], *args[3:]), (PROFILES, 7, "x"))

    def test_a_policy_of_another_repository_is_refused(self):
        for repository in ("xantic21/other", "other/stride", ""):
            env = {"GITHUB_REPOSITORY": repository, "GITHUB_REF": "refs/heads/main"}
            with (
                self.subTest(repository=repository),
                patch.dict(os.environ, env),
                own_policy(),
                patch("sys.argv", ["ops.py", "--mode", "skips"]),
                patch.object(ops, "api", side_effect=AssertionError),
            ):
                self.assertRaises(SystemExit, ops.main)

    def test_only_main_and_only_the_schedule_may_update_issues(self):
        for ref, event, mode in (
            ("refs/heads/feat/x", "schedule", "health"),
            ("refs/heads/feat/x", "workflow_dispatch", "skips"),
            ("refs/heads/main", "workflow_dispatch", "health"),
        ):
            env = {
                "GITHUB_REPOSITORY": "xantic21/stride",
                "GITHUB_REF": ref,
                "GITHUB_EVENT_NAME": event,
            }
            with (
                self.subTest(ref=ref, event=event, mode=mode),
                patch.dict(os.environ, env),
                own_policy(),
                patch("sys.argv", ["ops.py", "--mode", mode]),
                patch.object(ops, "api", side_effect=AssertionError),
            ):
                self.assertRaises(SystemExit, ops.main)

    def test_ref_classes(self):
        for ref, name in (
            ("main", "main"),
            ("v1.2.0", "v*"),
            ("android-v2.3.4", "v*"),
            ("hacc-v2.1.6", "v*"),
            ("release/1.2.0", "release/*"),
            ("vendor/x", "other"),
            ("feat/release", "other"),
            (None, "other"),
        ):
            self.assertEqual(ops.ref_class(ref), name)


if __name__ == "__main__":
    unittest.main()
