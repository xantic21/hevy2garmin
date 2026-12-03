#!/usr/bin/env python3
"""Offline tests and negative controls for verify_release.py (network-free; a fake API stands in for `gh api`)."""

import base64
import copy
import hashlib
import json
import pathlib
import sys
import tempfile
import unittest
import unittest.mock

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import verify_release as V

APK = b"apk-bytes"
PIN = "cf26" * 16
CERT = (PIN + "  henning-hub-android-9.9.9-signed.apk\n").encode()
RECORD = b'{"version": "9.9.9"}\n'
H = lambda b: hashlib.sha256(b).hexdigest()
COMMIT = "a" * 40

EXPECTED = {
    "tag": "android-v9.9.9",
    "tag_commit": COMMIT,
    "release_id": 7,
    "assets": [
        {"name": "app.apk", "size": len(APK), "sha256": H(APK)},
        {"name": "app.apk.cert-sha256", "size": len(CERT), "sha256": H(CERT)},
    ],
    "signers": [{"scheme": "v2+v3", "cert_sha256": PIN}],
}


def api():
    return {
        "repos/o/r/releases/tags/android-v9.9.9": {
            "id": 7,
            "draft": False,
            "prerelease": False,
            "immutable": True,
            "assets": [
                {"id": 1, "name": "app.apk", "size": len(APK), "digest": f"sha256:{H(APK)}"},
                {
                    "id": 2,
                    "name": "app.apk.cert-sha256",
                    "size": len(CERT),
                    "digest": f"sha256:{H(CERT)}",
                },
            ],
        },
        "repos/o/r/git/ref/tags/android-v9.9.9": {"object": {"type": "tag", "sha": "t" * 40}},
        "repos/o/r/git/tags/" + "t" * 40: {"object": {"type": "commit", "sha": COMMIT}},
        "repos/o/r/releases/assets/2": CERT,
        f"repos/o/r/contents/apps/android/release.json?ref={COMMIT}": {
            "encoding": "base64",
            "content": base64.b64encode(RECORD).decode(),
        },
    }


def fake(table, calls=None):
    def get(path, raw=False):
        if calls is not None:
            calls.append(path)
        if path not in table:
            raise V.ApiError(f"GET {path}: HTTP 404")
        return table[path]

    return get


def run(table=None, expected=None, **kw):
    rows = V.verify("o/r", expected or EXPECTED, get=fake(table or api()), **kw)
    return {c: s for c, s, _ in rows}, rows


class Verify(unittest.TestCase):
    def test_a_matching_release_passes_every_check(self):
        res, rows = run(records=[f"apps/android/release.json={H(RECORD)}"], read_sidecars=True)
        self.assertTrue(all(s == "PASS" for s in res.values()), rows)
        self.assertIn("tag commit", res)  # annotated tag followed to the commit
        self.assertIn("signer pin app.apk.cert-sha256", res)

    def test_negative_controls_fail_the_specific_check(self):
        R = "repos/o/r/releases/tags/android-v9.9.9"
        cases = [
            ("published (not draft)", lambda t, e: t[R].update(draft=True)),
            ("not a pre-release", lambda t, e: t[R].update(prerelease=True)),
            ("immutable", lambda t, e: t[R].update(immutable=False)),
            ("release id", lambda t, e: e.update(release_id=8)),
            (
                "tag commit",
                lambda t, e: t["repos/o/r/git/tags/" + "t" * 40].update(
                    object={"type": "commit", "sha": "b" * 40}
                ),
            ),
            ("asset app.apk", lambda t, e: t[R]["assets"][0].update(digest="sha256:" + "0" * 64)),
            ("asset app.apk", lambda t, e: t[R]["assets"][0].update(size=1)),
            (
                "asset set",
                lambda t, e: t[R]["assets"].append(
                    {"id": 3, "name": "x", "size": 1, "digest": "sha256:1"}
                ),
            ),
            ("asset set", lambda t, e: t[R]["assets"].pop()),
            ("release exists", lambda t, e: t.pop(R)),
            ("tag commit", lambda t, e: t.pop("repos/o/r/git/ref/tags/android-v9.9.9")),
            ("tag commit", lambda t, e: e.pop("tag_commit")),
            (
                "signer pin app.apk.cert-sha256",
                lambda t, e: e["signers"][0].update(cert_sha256="f" * 64),
            ),
            (
                "signer pin app.apk.cert-sha256",
                lambda t, e: e["signers"][0].update(cert_sha256=PIN[:12]),
            ),  # a prefix is no match
            ("asset set", lambda t, e: e.update(assets=[])),
        ]
        for check, mutate in cases:
            t, e = api(), copy.deepcopy(EXPECTED)
            mutate(t, e)
            res, rows = run(t, e, read_sidecars=True)
            self.assertEqual(res.get(check), "FAIL", f"{check!r}: {rows}")

    def test_signer_pin_needs_a_whole_token(self):
        t = api()
        longer = (PIN + "ab  app.apk\n").encode()  # a longer hex run that starts with the pin
        t["repos/o/r/releases/assets/2"] = longer
        t["repos/o/r/releases/tags/android-v9.9.9"]["assets"][1].update(
            size=len(longer), digest=f"sha256:{H(longer)}"
        )
        e = copy.deepcopy(EXPECTED)
        e["assets"][1].update(size=len(longer), sha256=H(longer))
        res, _ = run(t, e, read_sidecars=True)
        self.assertEqual(res["signer pin app.apk.cert-sha256"], "FAIL")

    def test_json_record_is_self_describing(self):
        with tempfile.TemporaryDirectory() as d:
            exp = pathlib.Path(d) / "exp.json"
            exp.write_text(json.dumps(EXPECTED))
            out = pathlib.Path(d) / "out.json"
            with unittest.mock.patch.object(V, "gh_get", side_effect=fake(api())):
                code = V.main(["--repo", "o/r", "--expect", str(exp), "--json", str(out)])
            rec = json.loads(out.read_text())
        self.assertEqual(code, 0)
        for key in (
            "tool",
            "tool_sha256",
            "generated_at",
            "expectations",
            "expectations_sha256",
            "record_expectations",
            "read_sidecars",
            "results",
            "failed",
        ):
            self.assertIn(key, rec)
        self.assertEqual(
            rec["expectations_sha256"], hashlib.sha256(json.dumps(EXPECTED).encode()).hexdigest()
        )

    def test_json_record_names_the_expectation_file_actually_used(self):
        with tempfile.TemporaryDirectory() as d:
            exp = pathlib.Path(d) / "exp.json"
            exp.write_text(json.dumps(EXPECTED))
            base = pathlib.Path(d) / "baseline.json"
            base.write_text(json.dumps({"products": []}))
            out = pathlib.Path(d) / "out.json"
            rec_arg = f"apps/android/release.json={H(RECORD)}"
            with unittest.mock.patch.object(V, "gh_get", side_effect=fake(api())):
                V.main(
                    [
                        "--baseline",
                        str(base),
                        "--repo",
                        "o/r",
                        "--expect",
                        str(exp),
                        "--record",
                        rec_arg,
                        "--json",
                        str(out),
                    ]
                )
            rec = json.loads(out.read_text())
        self.assertEqual(rec["expectations"], str(exp))
        self.assertEqual(rec["expectations_sha256"], H(json.dumps(EXPECTED).encode()))
        self.assertEqual(rec["record_expectations"], [rec_arg])

    def test_record_hash_mismatch_and_missing_record_fail(self):
        res, _ = run(records=[f"apps/android/release.json={'0' * 64}"])
        self.assertEqual(res["record apps/android/release.json"], "FAIL")
        res, _ = run(records=[f"missing.json={H(RECORD)}"])
        self.assertEqual(res["record missing.json"], "FAIL")

    def test_sidecars_are_read_only_on_request_and_only_small_ones(self):
        calls = []
        V.verify("o/r", EXPECTED, get=fake(api(), calls))
        self.assertFalse(
            any("/releases/assets/" in c for c in calls)
        )  # no download without --read-sidecars
        t = api()
        t["repos/o/r/releases/tags/android-v9.9.9"]["assets"][1]["size"] = V.SIDECAR_LIMIT + 1
        e = copy.deepcopy(EXPECTED)
        e["assets"][1]["size"] = V.SIDECAR_LIMIT + 1
        calls = []
        rows = V.verify("o/r", e, get=fake(t, calls), read_sidecars=True)
        self.assertFalse(any("/releases/assets/" in c for c in calls))
        self.assertIn(("signer pin app.apk.cert-sha256", "FAIL"), [(c, s) for c, s, _ in rows])

    def test_only_get_requests_are_issued(self):
        src = (HERE / "verify_release.py").read_text()
        self.assertIn('cmd = ["gh", "api", "-X", "GET", path]', src)
        for verb in ("POST", "PATCH", "PUT", "DELETE"):
            self.assertNotIn(f'"{verb}"', src)

    def test_baseline_selection_and_exit_code(self):
        base = {
            "products": [
                {"product": "Orbit", "repo": "r", "release": EXPECTED},
                {"product": "Endurhythm", "repo": "g", "release": {}},
            ]
        }
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d) / "b.json"
            p.write_text(json.dumps(base))
            self.assertEqual([x[:2] for x in V.from_baseline(p)], [("Orbit", "xantic21/r")])
            self.assertEqual(V.from_baseline(p, "Endurhythm"), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
