"""Network-free tests for the portfolio GitHub-only monitoring control plane."""

import io
import os
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import ops

NOW = datetime(2026, 12, 20, tzinfo=timezone.utc)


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

    def test_stale_results_do_not_page(self):
        self.assertFalse(ops.failing_twice([run("failure", 20), run("failure", 21)], NOW))

    def test_two_successes_confirm_recovery(self):
        self.assertTrue(ops.success_twice([run(), run(age=1)]))
        self.assertFalse(ops.success_twice([run("failure"), run()]))

    def test_disabled_schedule_detected(self):
        self.assertEqual(
            ops.schedule_problem("disabled_manually", [], 7, NOW), "inactive or disabled workflow"
        )

    def test_not_early_alert_before_first_schedule(self):
        before = datetime(2026, 11, 27, tzinfo=timezone.utc)
        self.assertIsNone(ops.schedule_problem("active", [], 7, before))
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

    def test_explicit_allowlist_contains_all_seven(self):
        self.assertEqual(len(ops.POLICY), 7)
        self.assertEqual(len(ops.POLICY["xantic21"]["qa"]), 0)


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
            return "\n".join(ops.readiness(self.REPO, ops.POLICY["hevy2garmin"]))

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


if __name__ == "__main__":
    unittest.main()
