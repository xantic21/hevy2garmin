"""Network-free regression tests for the self-contained branch-retention policy."""

import contextlib
import io
import os
import re
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import branch_cleanup
from branch_cleanup import (
    KEPT,
    RESERVED,
    REVIEWED,
    candidate,
    in_use,
    kept_names,
    reviewed_entries,
    reviewed_expired,
    reviewed_ok,
    safe_name,
)

REPO = os.environ.get("GITHUB_REPOSITORY", "xantic21/stride")
NOW = datetime(2026, 12, 20, tzinfo=timezone.utc)
SHA = "a" * 40


def branch(name="feat/safe-small-change", sha=SHA, protected=False):
    return {"name": name, "commit": {"sha": sha}, "protected": protected}


def pr(
    name="feat/safe-small-change",
    sha=SHA,
    age=15,
    number=3,
    merged=True,
    base="main",
    state="closed",
    repo=REPO,
):
    return {
        "head": {"ref": name, "sha": sha, "repo": {"full_name": repo}},
        "base": {"ref": base},
        "number": number,
        "state": state,
        "merged_at": (NOW - timedelta(days=age)).isoformat() if merged else None,
    }


class CleanupPolicyTest(unittest.TestCase):
    def valid(self, b=None, prs=None, protected=None):
        return candidate(b or branch(), prs or [pr()], REPO, NOW, protected or set())

    def test_minimum_age(self):
        self.assertIsNone(self.valid(prs=[pr(age=13)]))
        self.assertIsNotNone(self.valid(prs=[pr(age=14)]))

    def test_reused_or_open_branch_is_safe(self):
        self.assertIsNone(self.valid(prs=[pr(), pr(number=4, merged=False)]))
        self.assertIsNone(self.valid(prs=[pr(), pr(number=4, merged=False, state="open")]))

    def test_sha_change_or_tagged_head(self):
        self.assertIsNone(self.valid(b=branch(sha="b" * 40)))
        self.assertIsNone(self.valid(protected={SHA}))

    def test_foreign_pr_and_wrong_base(self):
        self.assertIsNone(self.valid(prs=[pr(repo="other/fork")]))
        self.assertIsNone(self.valid(prs=[pr(base="develop")]))

    def test_git_protected_branch(self):
        self.assertIsNone(self.valid(b=branch(protected=True)))

    def test_sensitive_refs_are_excluded(self):
        for name in (
            "main",
            "release/1.0.1",
            "evidence/audit",
            "feat/signing",
            "docs/release-notes",
            "feat/one..two",
            "fix/abc;rm",
            "hacc/2.1.0",
            "feat/publish-plan",
            "approval/device",
            "feat/integration",
            "docs/backup",
            "fix/prod-auth",
            "feat/audit-proof",
            "data/snapshot",
            "refs/heads/main",
        ):
            with self.subTest(name=name):
                self.assertFalse(safe_name(name))

    def test_regular_merged_work_names_are_allowed(self):
        for name in (
            "feat/safer-ui",
            "fix/icon",
            "chore/format",
            "docs/readme",
            "dependabot/npm_and_yarn/one",
        ):
            with self.subTest(name=name):
                self.assertTrue(safe_name(name))

    def test_open_pr_into_the_branch_vetoes(self):
        into = pr(
            name="feat/other", number=9, merged=False, base="feat/safe-small-change", state="open"
        )
        self.assertIsNone(self.valid(prs=[pr(), into]))
        self.assertTrue(in_use("feat/safe-small-change", [into], REPO))
        closed = pr(name="feat/other", number=9, merged=False, base="feat/safe-small-change")
        self.assertFalse(in_use("feat/safe-small-change", [closed], REPO))
        self.assertFalse(
            in_use("feat/x", [pr(name="feat/x", state="open", repo="other/fork")], REPO)
        )

    def test_reviewed_branch_needs_an_unchanged_kept_tip(self):
        name = "release/old-1.0"
        merged = [pr(name=name)]

        def ok(b=None, prs=merged, in_main=False):
            return reviewed_ok(name, SHA, [b or branch(name=name)], prs, REPO, lambda sha: in_main)

        self.assertTrue(ok())
        self.assertTrue(ok(prs=[], in_main=True))
        self.assertFalse(ok(prs=[]), "a tip that nothing else keeps stays")
        self.assertFalse(ok(prs=[pr(name=name, sha="b" * 40)]), "the tip itself must be a PR head")
        self.assertFalse(ok(b=branch(name=name, sha="b" * 40)), "a moved tip stays")
        self.assertFalse(ok(b=branch(name=name, protected=True)))
        self.assertFalse(ok(b=branch(name="feat/else")), "a branch that is gone is no candidate")
        self.assertFalse(ok(prs=merged + [pr(name=name, state="open", merged=False)]))
        self.assertFalse(ok(prs=merged + [pr(name="x", base=name, state="open", merged=False)]))

    def test_reviewed_list_is_strict(self):
        line = SHA + "\tfeat/a\n"
        self.assertEqual(reviewed_entries("# note\n\n" + line), [("feat/a", SHA)])
        for bad in (
            "feat/a\n",
            SHA[:12] + "\tfeat/a\n",
            SHA + " feat/a\n",
            SHA + "\tmain\n",
            SHA + "\tfeat/a..b\n",
            SHA + "\tfeat/a;rm\n",
            line + line,
            "".join(f"{SHA}\tfeat/{n}\n" for n in range(201)),
        ):
            with self.subTest(bad=bad[:60]), self.assertRaises(SystemExit):
                reviewed_entries(bad)

    def test_the_committed_lists_are_valid_and_disjoint(self):
        with open(KEPT, encoding="utf-8") as handle:
            kept = kept_names(handle.read())
        if os.path.exists(REVIEWED):
            with open(REVIEWED, encoding="utf-8") as handle:
                text = handle.read()
            self.assertFalse(kept & {name for name, _ in reviewed_entries(text)})
            self.assertFalse(reviewed_expired(text, NOW))

    def test_kept_list_is_strict(self):
        self.assertEqual(kept_names("# note\n\nfix/a\tnamed in a record\n"), {"fix/a"})
        for bad in (
            "fix/a\n",
            "fix/a\t \n",
            "fix a\treason\n",
            "",
            "# note\n",
            "fix/a\treason\nfix/b\n",
        ):
            with self.subTest(bad=bad), self.assertRaises(SystemExit):
                kept_names(bad)

    def test_the_reviewed_list_ends(self):
        text = "# valid-until: 2026-12-20\n"
        self.assertFalse(reviewed_expired(text, NOW))
        self.assertTrue(reviewed_expired(text, NOW + timedelta(days=1)))
        for bad in ("", text + text):
            with self.subTest(bad=bad), self.assertRaises(SystemExit):
                reviewed_expired(bad, NOW)


LISTED = {
    "release/old": "a" * 40,
    "fix/kept": "b" * 40,
    "fix/orphan": "c" * 40,
    "fix/moved": "d" * 40,
    "fix/upstream": "e" * 40,
    "fix/refused": "f" * 40,
}


class RunTest(unittest.TestCase):
    """main() from end to end against a fake gh and git: what goes, and when nothing goes."""

    def run_main(
        self,
        mode="apply",
        event="schedule",
        reviewed=True,
        kept="fix/kept\trecord\n",
        ends="2999-01-01",
        compare="diverged",
        weekly=0,
        named=(),
        missing_kept=False,
        ref="refs/heads/main",
        repository=REPO,
        tags="",
        push_fails=False,
        refused="fix/refused",
        late=None,
    ):
        heads = dict(LISTED, main="0" * 40)
        heads["fix/moved"] = "9" * 40
        prs = [
            pr(name=n, sha=s, age=1, number=i + 1)
            for i, (n, s) in enumerate(LISTED.items())
            if n != "fix/orphan"
        ]
        for i in range(weekly):
            heads[f"fix/w{i}"] = f"{i + 1:040x}"
            merged = pr(name=f"fix/w{i}", sha=f"{i + 1:040x}", number=100 + i)
            merged["merged_at"] = "2026-01-01T00:00:00Z"
            prs.append(merged)
        for i, name in enumerate(named):
            heads[name] = f"{i + 5000:040x}"
            merged = pr(name=name, sha=heads[name], number=500 + i)
            merged["merged_at"] = "2026-01-01T00:00:00Z"
            prs.append(merged)
        pushed, reads = [], []

        def fake(command, **_):
            line = " ".join(command)
            out = lambda text="", code=0, err="": subprocess.CompletedProcess(
                command, code, text, err
            )
            if command[:2] == ["git", "push"] and push_fails:
                return out(code=128, err="fatal: could not read from remote repository\n")
            if command[:2] == ["git", "push"]:
                refs = [a[len(":refs/heads/") :] for a in command if a.startswith(":refs/heads/")]
                leases = dict(
                    re.findall(r"--force-with-lease=refs/heads/(\S+?):([0-9a-f]{40})", line)
                )
                for name in refs:
                    if leases.get(name) == heads.get(name) and name != refused:
                        pushed.append(name)
                        del heads[name]
                if set(refs) <= set(pushed):
                    return out()
                return out(code=1, err=f" ! [remote rejected] {refused} (protected)\n")
            if command[:2] == ["git", "ls-remote"]:
                return out(
                    "".join(f"{s}\trefs/heads/{n}\n" for n, s in heads.items())
                    if "--heads" in command
                    else tags
                )
            if "/compare/" in line:
                return out(compare + "\n")
            if "/branches?" in line:
                rows = [branch(name=n, sha=s, protected=n == "main") for n, s in heads.items()]
            elif "state=open&head=" in line:
                rows = [{"number": 1}] if line.endswith((":fix/upstream", ":fix/w5")) else []
            elif "/pulls?" in line:
                rows = list(prs)
                reads.append(line)
                if late and len(reads) == late[0]:  # something happens after this read
                    late[1](heads, prs)
            else:
                return out("parent/project\n")
            return out("".join(branch_cleanup.json.dumps(r) + "\n" for r in rows))

        with (
            tempfile.TemporaryDirectory() as folder,
            contextlib.redirect_stdout(io.StringIO()) as printed,
        ):
            paths = {"REVIEWED": os.path.join(folder, "r"), "KEPT": os.path.join(folder, "k")}
            if reviewed:
                with open(paths["REVIEWED"], "w", encoding="utf-8") as handle:
                    handle.write(
                        f"# valid-until: {ends}\n"
                        + "".join(f"{s}\t{n}\n" for n, s in LISTED.items())
                    )
            if not missing_kept:
                with open(paths["KEPT"], "w", encoding="utf-8") as handle:
                    handle.write(kept)
            env = {
                "GITHUB_REPOSITORY": REPO,
                "GITHUB_REF": ref,
                "GITHUB_EVENT_NAME": event,
            }
            with (
                mock.patch.multiple(branch_cleanup, **paths),
                # The pull requests above have fixed dates, so the run has a fixed day as well.
                mock.patch.object(
                    branch_cleanup, "datetime", mock.Mock(wraps=datetime, now=lambda tz: NOW)
                ),
                mock.patch.dict(os.environ, env),
                mock.patch.object(branch_cleanup.subprocess, "run", side_effect=fake),
                mock.patch.object(
                    branch_cleanup.subprocess,
                    "check_output",
                    side_effect=lambda c, **k: fake(c).stdout,
                ),
                mock.patch("sys.argv", ["x", "--mode", mode, "--repository", repository]),
            ):
                branch_cleanup.main()
        return pushed, printed.getvalue()

    def test_only_the_unused_unchanged_and_kept_elsewhere_go(self):
        pushed, text = self.run_main()
        self.assertEqual(pushed, ["release/old"])
        self.assertIn("KEPT, Git refused fix/refused", text)
        self.assertIn("[remote rejected] fix/refused (protected)", text)

    def test_a_tip_in_the_history_of_main_goes_without_a_pull_request(self):
        for state, expected in (
            ("behind", True),
            ("identical", True),
            ("ahead", False),
            ("diverged", False),
        ):
            with self.subTest(state=state):
                self.assertEqual("fix/orphan" in self.run_main(compare=state)[0], expected)

    def test_nothing_is_pushed_in_audit_mode_after_the_end_or_without_a_kept_list(self):
        self.assertEqual(self.run_main(mode="audit", event="workflow_dispatch", weekly=2)[0], [])
        self.assertEqual(self.run_main(ends="2026-01-01")[0], [])
        with self.assertRaises(FileNotFoundError):
            self.run_main(missing_kept=True)

    def test_only_the_schedule_may_apply(self):
        for event in ("workflow_dispatch", "pull_request", "push"):
            with self.subTest(event=event), self.assertRaises(SystemExit):
                self.run_main(event=event)

    def test_only_main_and_only_the_own_repository(self):
        with self.assertRaises(SystemExit):
            self.run_main(ref="refs/heads/feat/x")
        for other in ("xantic21/henning-hub", "xantic21/coffee-lab", "other/project"):
            if other != REPO:
                with self.subTest(other=other), self.assertRaises(SystemExit):
                    self.run_main(repository=other)

    def test_a_push_that_fails_as_a_whole_fails_the_job(self):
        with self.assertRaises(SystemExit) as stop:
            self.run_main(push_fails=True)
        self.assertIn("could not read from remote", str(stop.exception))
        with self.assertRaises(SystemExit) as stop:  # the weekly rule as well
            self.run_main(push_fails=True, reviewed=False, weekly=2)
        self.assertIn("could not read from remote", str(stop.exception))

    def test_a_branch_that_git_refuses_does_not_stop_the_weekly_rule(self):
        pushed, text = self.run_main(reviewed=False, weekly=2, refused="fix/w0")
        self.assertEqual(pushed, ["fix/w1"])
        self.assertIn("SKIP Git rejected leased deletion: fix/w0", text)

    def test_the_weekly_rule_keeps_tagged_moved_and_reopened_branches(self):
        def new_commit(heads, prs):
            heads["fix/w0"] = "8" * 40

        def new_pull_request(heads, prs):
            prs.append(pr(name="fix/w0", number=900, merged=False, state="open"))

        for change, reason in (
            ({}, None),
            ({"tags": f"{1:040x}\trefs/tags/v1\n"}, "eligible=1;"),
            ({"late": (1, new_pull_request)}, "SKIP changed PR state: fix/w0"),
            ({"late": (2, new_commit)}, "SKIP moved ref: fix/w0"),
        ):
            with self.subTest(change=change):
                pushed, text = self.run_main(reviewed=False, weekly=2, **change)
                self.assertEqual(pushed, ["fix/w1"] if reason else ["fix/w0", "fix/w1"])
                self.assertIn(reason or "eligible=2;", text)

    def test_every_reserved_word_protects_a_branch(self):
        for word in RESERVED:
            self.assertFalse(safe_name(f"fix/old-{word}-x"), word)
        self.assertLessEqual(
            {"release", "sign", "approval", "evidence", "audit", "rollback", "tag"}, set(RESERVED)
        )

    def test_a_merged_branch_that_stays_is_named_with_its_reason(self):
        prefixes = ("feat", "fix", "chore", "hacc", "dependabot")
        names = [f"{p}/{w}" for p in prefixes for w in ("plain", "old-release-space", "evidence")]
        for mode in ("audit", "apply"):
            pushed, text = self.run_main(mode=mode, reviewed=False, named=names)
            plain = [n for n in names if safe_name(n)]
            self.assertEqual(sorted(pushed), sorted(plain) if mode == "apply" else [])
            self.assertEqual(len(plain), 4)
            for name in plain:
                self.assertNotRegex(text, rf"KEPT by .*: {name} \(")
            for name in names:
                self.assertRegex(
                    text, rf"(?m)^(ELIGIBLE only|DELETED|KEPT by its name).* {name} \("
                )
        _, text = self.run_main(reviewed=False, named=names, kept="hacc/plain\trecord\n")
        self.assertIn("KEPT by the kept list: hacc/plain (", text)
        _, text = self.run_main(
            reviewed=False, named=names, tags=f"{1:040x}\trefs/tags/v1\n", weekly=2
        )
        self.assertRegex(
            text,
            r"KEPT by a tag or a protected branch on the same commit, or a tip that moved: \S+ \(",
        )
        self.assertNotIn("KEPT by its name: main", text)

    def test_the_weekly_rule_has_a_limit_and_respects_the_kept_list(self):
        pushed, _ = self.run_main(reviewed=False, weekly=28, kept="fix/w3\trecord\n")
        self.assertEqual(len(pushed), 24)  # 25 handled, one of them is used upstream
        self.assertNotIn("fix/w3", pushed)
        self.assertNotIn("fix/w5", pushed)
        self.assertNotIn("release/old", pushed)


if __name__ == "__main__":
    unittest.main()
