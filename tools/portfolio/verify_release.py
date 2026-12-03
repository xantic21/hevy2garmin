#!/usr/bin/env python3
"""Canonical read-only release verification (IIOA-PORTFOLIO-11).

    python3 tools/portfolio/verify_release.py --baseline docs/governance/baseline/baseline-20261130.json --all
    python3 tools/portfolio/verify_release.py --baseline <file> --product Orbit
    python3 tools/portfolio/verify_release.py --repo xantic21/stride --expect expected.json [--record PATH=SHA256 ...]

One tool instead of the hand-built release read-backs of the lanes and of governance. For each release it checks,
fail closed (an unreadable answer is a FAIL, never a skip):
  - the release for the tag exists, is published (not a draft, not a pre-release) and is immutable;
  - the release ID, when expected;
  - the tag resolves to the expected commit (annotated tags are followed);
  - the asset set is exactly the expected one, and each asset's API digest and size match the expected SHA-256 and size;
  - each expected signer pin: by the content of a small "*.cert-sha256" sidecar when the release carries one
    (read only with --read-sidecars, at most 4 KiB), otherwise reported as pinned transitively by the artifact digest;
  - each --record PATH=SHA256: the file at the tag commit has that SHA-256 (contents API).
Read-only: it sends GET requests through the GitHub CLI (`gh api`) and nothing else; it needs no secret of its own,
writes nothing to GitHub and downloads no artifact except, on request, sidecars of at most 4 KiB.
Expectations come from a baseline JSON (products[].release, schema of docs/governance/baseline) or from --expect.
Standard library only.
"""

import argparse
import base64
import datetime
import hashlib
import json
import pathlib
import re
import subprocess
import sys

SIDECAR_LIMIT = 4096


class ApiError(Exception):
    pass


def gh_get(path, raw=False):
    """GET through the GitHub CLI. Read-only: the method is fixed to GET."""
    cmd = ["gh", "api", "-X", "GET", path]
    if raw:
        cmd[2:2] = ["-H", "Accept: application/octet-stream"]
    proc = subprocess.run(cmd, capture_output=True, check=False)
    if proc.returncode != 0:
        raise ApiError(f"GET {path}: {proc.stderr.decode(errors='replace').strip()[:200]}")
    return proc.stdout if raw else json.loads(proc.stdout)


def _sha(b):
    return hashlib.sha256(b).hexdigest()


def verify(repo, expected, get=None, records=(), read_sidecars=False):
    """Return a list of (check, status, detail); status is PASS, FAIL or INFO."""
    get = get or gh_get
    out = []

    def add(check, ok, detail):
        out.append((check, "PASS" if ok else "FAIL", detail))

    tag = expected.get("tag")
    if not tag:
        return [("expectation", "FAIL", "no tag in the expectation")]
    try:
        rel = get(f"repos/{repo}/releases/tags/{tag}")
    except ApiError as exc:
        return [("release exists", "FAIL", str(exc))]
    add("release exists", True, f"{tag} id {rel.get('id')}")
    add("published (not draft)", rel.get("draft") is False, f"draft={rel.get('draft')}")
    add("not a pre-release", rel.get("prerelease") is False, f"prerelease={rel.get('prerelease')}")
    add("immutable", rel.get("immutable") is True, f"immutable={rel.get('immutable')}")
    if expected.get("release_id") is not None:
        add(
            "release id",
            rel.get("id") == expected["release_id"],
            f"{rel.get('id')} vs expected {expected['release_id']}",
        )
    if not expected.get("tag_commit"):
        out.append(("tag commit", "FAIL", "the expectation names no tag commit (fail closed)"))
    else:
        try:
            commit = resolve_tag(repo, tag, get)
            add(
                "tag commit",
                commit == expected["tag_commit"],
                f"{commit} vs expected {expected['tag_commit']}",
            )
        except ApiError as exc:
            add("tag commit", False, str(exc))
    assets = {a["name"]: a for a in rel.get("assets", [])}
    want = {a["name"]: a for a in expected.get("assets", [])}
    if want:
        missing, extra = sorted(set(want) - set(assets)), sorted(set(assets) - set(want))
        add(
            "asset set",
            not missing and not extra,
            f"missing {missing or 'none'}; extra {extra or 'none'}",
        )
        for name in sorted(set(want) & set(assets)):
            got, exp = assets[name], want[name]
            ok = got.get("digest") == f"sha256:{exp['sha256']}" and (
                exp.get("size") is None or got.get("size") == exp["size"]
            )
            add(f"asset {name}", ok, f"digest {got.get('digest')} size {got.get('size')}")
    else:
        out.append(("asset set", "FAIL", "the expectation lists no assets (fail closed)"))
    for signer in expected.get("signers", []):
        pin = signer.get("cert_sha256", "")
        sidecars = [a for n, a in assets.items() if n.endswith(".cert-sha256")]
        if sidecars and read_sidecars:
            for a in sidecars:
                if (a.get("size") or 0) > SIDECAR_LIMIT:
                    add(
                        f"signer pin {a['name']}",
                        False,
                        f"sidecar larger than {SIDECAR_LIMIT} bytes, not read",
                    )
                    continue
                try:
                    body = get(f"repos/{repo}/releases/assets/{a['id']}", raw=True)
                    tokens = re.findall(
                        r"(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])",
                        body.decode(errors="replace").lower(),
                    )
                    add(
                        f"signer pin {a['name']}",
                        bool(pin) and pin.lower() in tokens,
                        f"expected {pin}; sidecar holds {tokens or 'no SHA-256'}",
                    )
                except ApiError as exc:
                    add(f"signer pin {a['name']}", False, str(exc))
        else:
            out.append(
                (
                    f"signer pin {pin[:12]}…",
                    "INFO",
                    "pinned transitively by the artifact digest above (no sidecar read)"
                    if want
                    else "not verifiable",
                )
            )
    for spec in records:
        path, _, digest = spec.partition("=")
        try:
            body = get(f"repos/{repo}/contents/{path}?ref={expected.get('tag_commit') or tag}")
            content = (
                base64.b64decode(body.get("content", ""))
                if body.get("encoding") == "base64"
                else None
            )
            if content is None:
                add(f"record {path}", False, "contents API returned no base64 content")
            else:
                add(
                    f"record {path}",
                    _sha(content) == digest.lower(),
                    f"sha256 {_sha(content)} vs expected {digest}",
                )
        except ApiError as exc:
            add(f"record {path}", False, str(exc))
    return out


def resolve_tag(repo, tag, get=None):
    get = get or gh_get
    obj = get(f"repos/{repo}/git/ref/tags/{tag}")["object"]
    for _ in range(5):  # annotated tags point to a tag object; follow to the commit
        if obj.get("type") == "commit":
            return obj["sha"]
        if obj.get("type") != "tag":
            raise ApiError(f"tag {tag} points to a {obj.get('type')}")
        obj = get(f"repos/{repo}/git/tags/{obj['sha']}")["object"]
    raise ApiError(f"tag {tag}: tag chain too long")


def from_baseline(path, product=None):
    base = json.loads(pathlib.Path(path).read_text())
    owner = base.get("owner", "xantic21")
    rows = []
    for p in base.get("products", []):
        if product and p.get("product") != product:
            continue
        if p.get("release"):
            rows.append((p["product"], f"{owner}/{p['repo']}", p["release"]))
    return rows


def render(results):
    lines = ["| Release | Check | Result | Detail |", "| --- | --- | --- | --- |"]
    for label, rows in results:
        for check, status, detail in rows:
            lines.append(f"| {label} | {check} | {status} | {str(detail).replace('|', '/')} |")
    return "\n".join(lines) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--baseline")
    ap.add_argument("--product")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--repo")
    ap.add_argument("--expect")
    ap.add_argument("--record", action="append", default=[], metavar="PATH=SHA256")
    ap.add_argument(
        "--read-sidecars", action="store_true", help="read *.cert-sha256 sidecars of at most 4 KiB"
    )
    ap.add_argument("--json")
    a = ap.parse_args(argv)
    if a.baseline and (a.all or a.product):
        source = a.baseline
        targets = from_baseline(a.baseline, None if a.all else a.product)
        if not targets:
            ap.error("no release found in the baseline for that selection")
    elif a.repo and a.expect:
        source = a.expect
        targets = [(a.repo, a.repo, json.loads(pathlib.Path(a.expect).read_text()))]
    else:
        ap.error("use --baseline with --all or --product, or --repo with --expect")
    results = []
    for label, repo, exp in targets:
        results.append(
            (
                f"{label} {exp.get('tag', '?')}",
                verify(repo, exp, records=a.record, read_sidecars=a.read_sidecars),
            )
        )
    sys.stdout.write(render(results))
    failed = sum(1 for _, rows in results for r in rows if r[1] == "FAIL")
    if a.json:
        record = {
            "tool": "tools/portfolio/verify_release.py",
            "tool_sha256": hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest(),
            "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(
                timespec="seconds"
            ),
            "expectations": source,  # the file actually used, never the other one
            "expectations_sha256": hashlib.sha256(pathlib.Path(source).read_bytes()).hexdigest(),
            "record_expectations": list(a.record),
            "read_sidecars": a.read_sidecars,
            "results": [{"release": l, "checks": [list(r) for r in rows]} for l, rows in results],
            "failed": failed,
        }
        pathlib.Path(a.json).write_text(json.dumps(record, indent=1) + "\n")
    print(
        f"\n{'RELEASES VERIFIED' if not failed else 'RELEASE VERIFICATION FAILED'}: {len(results)} release(s), {failed} failed check(s)"
    )
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
