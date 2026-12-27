"""Accept previously signed files only when they match an Android CI build."""

import json
import os
from pathlib import Path
import re
import subprocess
import zipfile

from android_release import checksums, plan, require, run, verify

SIGNATURE_FILES = {"META-INF/MANIFEST.MF", "META-INF/KEEPMEMO.RSA", "META-INF/KEEPMEMO.SF"}


def check_payload(original, signed):
    with zipfile.ZipFile(original) as before, zipfile.ZipFile(signed) as after:
        files = set(before.namelist())
        require(len(after.namelist()) == len(set(after.namelist())), "Duplicate entries")
        require(set(after.namelist()) - SIGNATURE_FILES == files, "Unexpected release files")
        for name in files:
            require(before.read(name) == after.read(name), f"Payload changed: {name}")


def main():
    fields = re.fullmatch(r"([0-9]+):([a-f0-9]{40}):([a-f0-9]{40})", os.environ["SIGNED_BUILD"])
    require(fields, "Expected run-id:apk-blob:aab-blob")
    run_id, apk_blob, aab_blob = fields.groups()
    repo = "repos/" + os.environ["GITHUB_REPOSITORY"]
    build = json.loads(run("gh", "api", f"{repo}/actions/runs/{run_id}"))
    require(build["head_branch"] == "main" and build["conclusion"] == "success"
            and build["event"] == "workflow_dispatch"
            and build["path"] == ".github/workflows/mobile-release.yml", "Unexpected source workflow")
    commit = build["head_sha"]
    require(re.fullmatch(r"[a-f0-9]{40}", commit), "Invalid source SHA")
    run("git", "merge-base", "--is-ancestor", commit, "HEAD")
    run("git", "diff", "--quiet", commit, "HEAD", "--", "app", "shared", "blinko-types",
        "package.json", "bun.lock")
    previous, tag, version, code = plan()
    original = Path("unsigned-android")
    run("gh", "run", "download", run_id, "--name", f"keepmemo-unsigned-{tag}-{code}", "--dir", original)
    release = Path("release-android")
    release.mkdir()
    for ext, blob in (("apk", apk_blob), ("aab", aab_blob)):
        path = release / f"keepmemo-{tag}-android.{ext}"
        with path.open("xb") as out:
            subprocess.run(["gh", "api", f"{repo}/git/blobs/{blob}", "-H",
                            "Accept: application/vnd.github.raw+json"], stdout=out, check=True)
        require(run("git", "hash-object", path) == blob, "Staged artifact ID mismatch")
        check_payload(original / f"keepmemo.{ext}", path)
    apk = release / f"keepmemo-{tag}-android.apk"
    aab = apk.with_suffix(".aab")
    verify(apk, aab, version, code)
    checksums(apk, aab, tag)
    with open(os.environ["GITHUB_ENV"], "a") as env:
        for key, value in (("TAG", tag), ("PREVIOUS", previous), ("CODE", code),
                           ("VERSION", version), ("SOURCE_SHA", commit)):
            print(f"{key}={value}", file=env)


if __name__ == "__main__":
    main()
