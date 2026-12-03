#!/usr/bin/env python3
"""Read-only portfolio health/release intelligence; optionally dedupe CI blocker issues."""

import argparse
import http.client
import json
import math
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

POLICY = {
    "coffee-lab": {
        "qa": ["quality.yml"],
        "schedules": {"safe-branch-cleanup.yml": 7, "hacc-maintenance.yml": 7},
    },
    "nfl-pulse": {
        "qa": ["quality.yml"],
        "schedules": {"safe-branch-cleanup.yml": 7, "nfl-data-vintages.yml": 1},
    },
    # henning-hub no longer expects hacc-maintenance.yml: IIOA-GATEVECTOR-08 retires that weekly
    # audit (T-02, 30.11.2026); coffee-lab keeps its own copy.
    "henning-hub": {"qa": ["hacc-quality.yml"], "schedules": {"safe-branch-cleanup.yml": 7}},
    "stride": {"qa": ["stride-ci.yml"], "schedules": {"safe-branch-cleanup.yml": 7}},
    "garmin-chatgpt-cockpit": {
        "qa": ["offline-tests.yml"],
        "schedules": {
            "safe-branch-cleanup.yml": 7,
            "daily-integrity.yml": 1,
            "garmin-readonly-sync.yml": 1,
            "garmin-incremental-backfill.yml": 1,
        },
    },
    "hevy2garmin": {"qa": ["ci.yml"], "schedules": {"safe-branch-cleanup.yml": 7}},
    "xantic21": {"qa": [], "schedules": {"safe-branch-cleanup.yml": 7}},
}
FIRST_RUN_GRACE_END = datetime(2026, 12, 8, tzinfo=timezone.utc)
BLOCKER_PREFIX = "[Portfolio CI]"
REQUEST_TIMEOUT = 20
# Failures a read-only GitHub check can meet: transport/HTTP (URLError and HTTPError are
# OSError; a truncated body raises http.client.IncompleteRead, an HTTPException that is not
# an OSError), undecodable JSON (ValueError), a missing token (RuntimeError) and an unexpected
# response shape. They are reported as "unknown", which never opens or closes an issue; any
# other exception is a defect and fails the job loudly instead of being swallowed.
API_ERRORS = (
    OSError,
    http.client.HTTPException,
    ValueError,
    RuntimeError,
    KeyError,
    TypeError,
    AttributeError,
)


def parse_date(raw):
    if not isinstance(raw, str):
        return None
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None


def failing_twice(runs, now):
    completed = [
        run
        for run in runs
        if run.get("status") == "completed"
        and run.get("conclusion") in ("success", "failure", "timed_out", "cancelled")
    ]
    if len(completed) < 2:
        return False
    when = parse_date(completed[0].get("updated_at"))
    return bool(
        when
        and now - when < timedelta(days=14)
        and all(run.get("conclusion") in ("failure", "timed_out") for run in completed[:2])
    )


def success_twice(runs):
    completed = [run for run in runs if run.get("status") == "completed"]
    return len(completed) >= 2 and all(run.get("conclusion") == "success" for run in completed[:2])


def schedule_problem(status, runs, days, now):
    if status != "active":
        return "inactive or disabled workflow"
    scheduled = [run for run in runs if run.get("event") == "schedule"]
    if not scheduled:
        return "no scheduled execution observed" if now >= FIRST_RUN_GRACE_END else None
    latest = scheduled[0]
    when = parse_date(latest.get("created_at"))
    if when is None:
        return None
    if now - when > timedelta(days=days + 3):
        return "scheduled execution overdue"
    if failing_twice(scheduled, now):
        return "two consecutive scheduled failures"
    return None


def api(repository, path, method="GET", payload=None):
    token = os.environ.get("GH_TOKEN")
    if not token:
        raise RuntimeError("Missing job-scoped GITHUB_TOKEN")
    # The repository resource itself has no trailing slash: GitHub answers
    # ".../repos/{owner}/{repo}/" with 404, which broke readiness() and, silently,
    # issue_sync() (first Sunday release-readiness run, 29.11.2026).
    url = (
        "https://api.github.com/repos/"
        + repository
        + ("/" + path.lstrip("/") if path.strip("/") else "")
    )
    request = urllib.request.Request(
        url,
        method=method,
        headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "xantic21-portfolio-ops",
        },
        data=json.dumps(payload).encode("utf-8") if payload is not None else None,
    )
    with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT) as response:
        return json.load(response)


def checks(repository, policy, now):
    found = {}
    rows = []
    for name in policy["qa"]:
        try:
            data = api(repository, "actions/workflows/" + name + "/runs?branch=main&per_page=15")
            runs = data.get("workflow_runs", [])
            blocker = failing_twice(runs, now)
            found["qa:" + name] = True if blocker else (False if success_twice(runs) else None)
            latest = runs[0].get("conclusion") or runs[0].get("status") if runs else "no run"
            rows.append(
                ("QA " + name, "BLOCKER: 2 consecutive failures" if blocker else str(latest))
            )
        except API_ERRORS as exc:
            rows.append(("QA " + name, "unknown; API error " + type(exc).__name__))
    for name, days in policy["schedules"].items():
        try:
            wf = api(repository, "actions/workflows/" + name)
            runs = api(repository, "actions/workflows/" + name + "/runs?event=schedule&per_page=10")
            problem = schedule_problem(wf.get("state"), runs.get("workflow_runs", []), days, now)
            found["schedule:" + name] = (
                True
                if problem
                else (
                    False
                    if any(
                        r.get("event") == "schedule" and r.get("conclusion") == "success"
                        for r in runs.get("workflow_runs", [])[:1]
                    )
                    else None
                )
            )
            rows.append(("Scheduled " + name, problem or "configured / within grace"))
        except API_ERRORS as exc:
            rows.append(("Scheduled " + name, "unknown; API error " + type(exc).__name__))
    return found, rows


def issue_sync(repository, blockers, now):
    """Schedule-only issue creation/closing; no releases, workflow re-runs or code writes."""
    repo_meta = api(repository, "")
    if not repo_meta.get("has_issues", False):
        return ["Issues disabled; no issue mutation (" + repository + ")"]
    # The job's own issues (all states) and every open issue: the unfiltered first page of
    # state=all is mostly pull requests and loses older blockers, and the open scan keeps
    # duplicates out even if the creator login ever differs.
    own = api(repository, "issues?state=all&creator=github-actions%5Bbot%5D&per_page=100")
    open_page = api(repository, "issues?state=open&per_page=100")
    truncated = len(open_page) >= 100

    def marked(items, marker):
        return [i for i in items if marker in (i.get("body") or "") and "pull_request" not in i]

    logs = []
    for key, is_bad in blockers.items():
        if is_bad is None:
            continue  # An ambiguous/single-failure result never closes an existing blocker.
        marker = "<!-- portfolio-ops:" + key + " -->"
        # Only the job's own issues are ever reopened or closed; any open marked issue (own or
        # not) only prevents a duplicate. A person's issue that happens to carry the marker is
        # never closed automatically.
        own_matches = marked(own, marker)
        issue = max(own_matches, key=lambda x: x["number"]) if own_matches else None
        if is_bad:
            if any(i.get("state") == "open" for i in own_matches + marked(open_page, marker)):
                continue
            title = BLOCKER_PREFIX + " " + key + " requires investigation"
            body = (
                marker
                + "\nPersistent failure or missed schedule confirmed by the daily GitHub-only "
                "maintenance check. Do not remove signing, release or security gates. "
                "See Actions run logs and latest workflow state. "
                "The issue closes automatically only after confirmed recovery or "
                "the schedule recovers. Recorded at " + now.isoformat() + "."
            )
            if issue:
                api(repository, "issues/" + str(issue["number"]), "PATCH", {"state": "open"})
                logs.append("Reopened #" + str(issue["number"]) + " for " + key)
            elif truncated:
                logs.append(
                    "Open-issue scan truncated; no new issue for " + key + " (" + repository + ")"
                )
            else:
                created = api(repository, "issues", "POST", {"title": title, "body": body})
                logs.append("Opened #" + str(created["number"]) + " for " + key)
        elif issue and issue.get("state") == "open":
            # Positive state: no current persistent failure or missed schedule.
            api(repository, "issues/" + str(issue["number"]), "PATCH", {"state": "closed"})
            logs.append("Closed recovered #" + str(issue["number"]) + " for " + key)
    return logs


def readiness(repository, policy):
    metadata = api(repository, "")
    branch = api(repository, "branches/main")
    current_sha = branch["commit"]["sha"]
    try:
        prs = api(repository, "pulls?state=open&per_page=100")
        pr_note = None
    except urllib.error.HTTPError as exc:
        # The job token holds contents/actions/issues read only. Only "not permitted" (403/404,
        # not a rate limit) is reported as an unknown count, never as 0; any other status (5xx,
        # 429, 401, rate limit) fails the job.
        headers = exc.headers or {}
        limited = exc.code == 403 and (
            headers.get("X-RateLimit-Remaining") == "0" or headers.get("Retry-After") is not None
        )
        if exc.code not in (403, 404) or limited:
            raise
        prs = []
        pr_note = "unknown (HTTP " + str(exc.code) + "; this job's token cannot list pull requests)"
    releases = api(repository, "releases?per_page=5")
    artifacts = api(repository, "actions/artifacts?per_page=1")
    lines = [
        "## Release preparation — " + repository,
        "",
        "**Evidence-only. NOT a production, signing or deployment authorization.**",
        "",
        "- Main SHA: `" + current_sha + "`",
        "- Open pull requests: " + (pr_note or str(len(prs))),
        "- Dependabot PRs: "
        + (
            pr_note
            or str(
                sum("dependabot" in ((p.get("user") or {}).get("login") or "").lower() for p in prs)
            )
        ),
        "- Latest published release: "
        + next((r.get("tag_name", "unknown") for r in releases if not r.get("draft")), "none"),
        "- Actions artifacts (repository total, not billing): "
        + str(artifacts.get("total_count", "unknown")),
    ]
    stale = False
    for name in policy["qa"]:
        data = api(repository, "actions/workflows/" + name + "/runs?branch=main&per_page=10")
        runs = [x for x in data.get("workflow_runs", []) if x.get("status") == "completed"]
        if not runs:
            lines.append("- " + name + ": NO COMPLETED MAIN RUN")
            stale = True
            continue
        run = runs[0]
        fresh = run.get("head_sha") == current_sha and run.get("conclusion") == "success"
        stale |= not fresh
        lines.append(
            "- "
            + name
            + ": "
            + ("PASS at main SHA" if fresh else "NOT CURRENT/GREEN")
            + " — run #"
            + str(run.get("id"))
        )
    if metadata.get("private"):
        lines.append("- Private repository: yes; no data, secrets, logs or APKs uploaded")
    lines.extend(
        [
            "",
            (
                "**Human release GO remains mandatory**. Verify product-specific "
                "device acceptance, latest gated CI, signer continuity, backups, "
                "immutable release receipts and any Cloudflare Access controls. "
                "No release tags, signing or deployment actions are executed."
            ),
        ]
    )
    if stale:
        lines.append("**Readiness finding:** stale or missing CI evidence; do not publish.")
    return lines


# At most 500 runs per day and repository; more is reported as truncated, never dropped silently.
LEDGER_MAX_PAGES = 5
# Seconds; when spent, no further jobs are read and the rest is reported as truncated.
LEDGER_TIME_BUDGET = 150


def job_minutes(job):
    """Runner minutes of one job: duration rounded up per job, as ees_metrics.py (EES-08) counts
    it; 0 for a skipped or zero-length job and, beyond ees_metrics.py, for a job that never got a
    runner (identical on the observed data); None when the timestamps are missing (reported as
    unknown, never 0)."""
    if job.get("conclusion") == "skipped":
        return 0
    start, end = parse_date(job.get("started_at")), parse_date(job.get("completed_at"))
    if start is None or end is None or end < start:
        return None
    if "runner_name" in job and not job["runner_name"]:
        return 0  # the job never got a runner
    return math.ceil((end - start).total_seconds() / 60)


def _ledger_runs(repository, start):
    """The day's runs (at most LEDGER_MAX_PAGES pages) and GitHub's total_count (None if absent)."""
    end = start + timedelta(days=1, seconds=-1)
    window = urllib.parse.quote(
        start.strftime("%Y-%m-%dT%H:%M:%SZ") + ".." + end.strftime("%Y-%m-%dT%H:%M:%SZ")
    )
    runs, total = [], None
    for page in range(1, LEDGER_MAX_PAGES + 1):
        data = api(repository, "actions/runs?created=" + window + "&per_page=100&page=" + str(page))
        if total is None:
            # None when GitHub sends no count: reported as unknown, never as complete.
            total = data.get("total_count")
        batch = data.get("workflow_runs", [])
        runs.extend(batch)
        if len(batch) < 100 or (total is not None and len(runs) >= total):
            break
    return runs, total


def _ledger_add_run(repository, run, rows, notes):
    """Read one completed run's jobs and add it to its (workflow, event) row."""
    data = api(repository, "actions/runs/" + str(run["id"]) + "/jobs?filter=all&per_page=100")
    jobs = data.get("jobs", [])
    if data.get("total_count", len(jobs)) > len(jobs):
        notes["truncated_job_lists"] += 1
    attempt = run.get("run_attempt") or 1
    latest = [j for j in jobs if (j.get("run_attempt") or 1) == attempt]
    all_minutes = [job_minutes(j) for j in jobs]
    latest_minutes = [job_minutes(j) for j in latest]
    skipped = sum(1 for j in latest if j.get("conclusion") == "skipped")
    key = (run.get("path") or "?", run.get("event") or "?")
    row = rows.setdefault(
        key,
        {
            "runs": 0,
            "reruns": 0,
            "jobs_run": 0,
            "jobs_skipped": 0,
            "minutes": 0,
            "minutes_all_attempts": 0,
            "profile": {},
        },
    )
    row["runs"] += 1
    row["reruns"] += attempt - 1
    row["jobs_run"] += len(latest) - skipped
    row["jobs_skipped"] += skipped
    row["minutes"] += sum(m for m in latest_minutes if m)
    row["minutes_all_attempts"] += sum(m for m in all_minutes if m)
    row["profile"][len(latest) - skipped] = row["profile"].get(len(latest) - skipped, 0) + 1
    notes["unknown_jobs"] += sum(1 for m in all_minutes if m is None)


def _ledger_gaps(notes, runs, total):
    """Everything the ledger could not count, so a partial day is never read as complete."""
    gaps = []
    if notes["unknown_jobs"]:
        gaps.append(str(notes["unknown_jobs"]) + " job(s) without timestamps (not counted)")
    if notes["incomplete_runs"]:
        gaps.append(str(notes["incomplete_runs"]) + " run(s) not completed yet (not counted)")
    if notes["undated_runs"]:
        gaps.append(
            str(notes["undated_runs"]) + " run(s) without a readable creation time (not counted)"
        )
    if notes["truncated_job_lists"]:
        gaps.append(
            "**truncated**: "
            + str(notes["truncated_job_lists"])
            + " run(s) with more than 100 jobs, the rest not read"
        )
    if notes["budget_skipped_runs"]:
        gaps.append(
            "**truncated by the time budget** ("
            + str(LEDGER_TIME_BUDGET)
            + " s): "
            + str(notes["budget_skipped_runs"])
            + " run(s) not read"
        )
    if total is None:
        gaps.append(
            "**run count unknown**: the API sent no total_count; " + str(len(runs)) + " runs listed"
        )
    elif len(runs) < total:
        gaps.append("**truncated**: " + str(len(runs)) + " of " + str(total) + " runs listed")
    return gaps


def ledger(repository, now, clock=None):
    """Runner-minutes ledger for the previous full UTC day (IIOA-PORTFOLIO-16), per workflow and
    event.

    Minutes use the EES-08 method (latest attempt, each job rounded up), so they compare with
    ees_metrics.py; minutes of all attempts (re-runs included) are shown beside them. The jobs-run
    profile ('2x3, 1x1': two runs ran 3 jobs, one ran 1) counts the latest attempt only, so a
    classified short path stays visible even after a re-run. Run and job metadata only, never logs
    or names chosen at run time. A lower bound: runs still open at collection time and later
    re-runs are not counted on any day."""
    clock = clock or (lambda: datetime.now(timezone.utc))
    deadline = clock() + timedelta(seconds=LEDGER_TIME_BUDGET)
    day = (now - timedelta(days=1)).date()
    start = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
    runs, total = _ledger_runs(repository, start)
    rows = {}
    notes = {
        "unknown_jobs": 0,
        "incomplete_runs": 0,
        "undated_runs": 0,
        "truncated_job_lists": 0,
        "budget_skipped_runs": 0,
    }
    for run in runs:
        created = parse_date(run.get("created_at"))
        if created is None:
            notes["undated_runs"] += 1
            continue
        if not start <= created < start + timedelta(days=1):
            continue
        if run.get("status") != "completed":
            notes["incomplete_runs"] += 1
            continue
        if clock() >= deadline:
            notes["budget_skipped_runs"] += 1
            continue
        _ledger_add_run(repository, run, rows, notes)
    lines = [
        "",
        "### Runner-minutes ledger " + day.isoformat() + " (UTC)",
        "",
        (
            "Estimate from job timestamps by the EES-08 method (latest attempt, each job rounded up to "
            "a whole minute); all attempts beside it. Runner minutes, not billing: no OS multiplier, "
            "and public repositories are not billed. A lower bound: runs open at collection time and "
            "later re-runs are not counted. Jobs-run profile: runs x jobs run in the latest attempt."
        ),
        "",
        (
            "| Workflow | Event | Runs | Re-runs | Jobs run | Jobs skipped | Jobs-run profile "
            "| Minutes | Minutes, all attempts |"
        ),
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for (wf, event), r in sorted(
        rows.items(), key=lambda kv: (-kv[1]["minutes_all_attempts"], kv[0])
    ):
        profile = ", ".join(
            str(c) + "x" + str(j) for j, c in sorted(r["profile"].items(), reverse=True)
        )
        cells = [
            wf.split("/")[-1],
            event,
            str(r["runs"]),
            str(r["reruns"]),
            str(r["jobs_run"]),
            str(r["jobs_skipped"]),
            profile,
            str(r["minutes"]),
            str(r["minutes_all_attempts"]),
        ]
        lines.append("| " + " | ".join(cells) + " |")
    if not rows:
        lines.append("| none | - | 0 | 0 | 0 | 0 | - | 0 | 0 |")
    gaps = _ledger_gaps(notes, runs, total)
    minutes = sum(r["minutes"] for r in rows.values())
    minutes_all = sum(r["minutes_all_attempts"] for r in rows.values())
    lines.append("")
    lines.append(
        "**Total:** "
        + str(sum(r["runs"] for r in rows.values()))
        + " completed runs, "
        + str(minutes)
        + " minutes ("
        + str(minutes_all)
        + " with all attempts)"
        + ("; " + "; ".join(gaps) if gaps else "")
        + "."
    )
    record = {
        "day": day.isoformat(),
        "repository": repository,
        "method": "EES-08 (latest attempt, per-job ceiling); all attempts beside",
        "minutes": minutes,
        "minutes_all_attempts": minutes_all,
        "rows": [
            dict(
                workflow=k[0],
                event=k[1],
                **{**v, "profile": {str(j): c for j, c in sorted(v["profile"].items())}},
            )
            for k, v in sorted(rows.items())
        ],
        "runs_listed": len(runs),
        "runs_total": total,
        **notes,
    }
    lines.append("")
    lines.append("LEDGER-JSON " + json.dumps(record, sort_keys=True, separators=(",", ":")))
    return lines


def summarize(lines):
    output = "\n".join(lines) + "\n"
    print(output)
    target = os.environ.get("GITHUB_STEP_SUMMARY")
    if target:
        with open(target, "a", encoding="utf-8") as handle:
            handle.write(output)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", required=True, choices=("health", "health-audit", "release"))
    args = parser.parse_args()
    repository = os.environ.get("GITHUB_REPOSITORY", "")
    owner, _, name = repository.partition("/")
    if owner != "xantic21" or name not in POLICY:
        raise SystemExit("This owner/repository is not on the explicit allowlist")
    if os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise SystemExit("Must run from main")
    if args.mode == "health" and os.environ.get("GITHUB_EVENT_NAME") != "schedule":
        raise SystemExit("Issue updates are allowed only on scheduled events")
    now = datetime.now(timezone.utc)
    policy = POLICY[name]
    if args.mode == "release":
        summarize(readiness(repository, policy))
        return
    blockers, rows = checks(repository, policy, now)
    output = [
        "## Portfolio operations — " + repository,
        "",
        "Schedule: daily read/check, issue only for sustained blockers.",
        "",
    ]
    output.extend("- **" + title + "**: " + value for title, value in rows)
    if args.mode == "health":
        try:
            changes = issue_sync(repository, blockers, now)
            output.extend(
                ["", "### Issue transitions"] + ["- " + x for x in changes] if changes else []
            )
        except API_ERRORS as exc:
            output.append("Issue synchronisation unavailable: " + type(exc).__name__)
    # The health result is written before the ledger starts, so a slow ledger cannot lose it.
    summarize(output)
    try:
        summarize(ledger(repository, now))
    except API_ERRORS as exc:
        # The ledger is informational and never changes the health result; any other exception
        # is a defect and fails the job loudly, as everywhere in this file.
        summarize(["", "Runner-minutes ledger unavailable: " + type(exc).__name__])


if __name__ == "__main__":
    main()
