"""Prepare a versioned Android build and sign it in a separate, trusted job."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

APP_ID = "com.keepmemo.app"
SIGNER = "24707b6f9116c2369e4a2db01a88221fcee9eb1b6829d31b45e4778d81ac9372"
# Only this exact, last pre-migration APK may be used as an unsigned-era baseline.
LEGACY_TAG = "v0.1.4"
LEGACY_APK_SHA256 = "2cf1a38d4a8a7e851e80f49eecb9d15f4d7297d09aee9743b8c94a99a944ecc9"
TAG = re.compile(r"v0\.1\.(0|[1-9][0-9]*)")
MAX_CODE = 2_100_000_000
CONFIG = Path("app/src-tauri/tauri.conf.json")


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def run(*args, env=None):
    return subprocess.check_output(args, text=True, env=env).strip()


def tool(name):
    found = shutil.which(name)
    if found:
        return found
    root = Path(os.environ["ANDROID_HOME"]) / "build-tools"
    paths = [d / name for d in root.iterdir() if re.fullmatch(r"\d+\.\d+\.\d+", d.name) and (d / name).is_file()]
    require(paths, f"Missing Android SDK tool: {name}")
    return max(paths, key=lambda p: tuple(map(int, p.parent.name.split("."))))


def version_tuple(name):
    require(re.fullmatch(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:[-+][0-9A-Za-z.+-]+)?", name),
            "Invalid Android version name")
    parts = tuple(map(int, name.split("-", 1)[0].split("+", 1)[0].split(".")))
    require(parts[1] < 1000 and parts[2] < 1000, "Minor and patch must be below 1000")
    return parts


def version_number(name):
    major, minor, patch = version_tuple(name)
    return major * 1_000_000 + minor * 1000 + patch


def next_version(configured, previous, previous_code):
    # Use the actual last release, even after a workflow rename, retry or rollback.
    number = max(version_number(configured), version_number(previous) + 1)
    code = max(previous_code + 1, number)
    require(0 < code <= MAX_CODE, "versionCode exhausted")
    return f"{number // 1_000_000}.{number // 1000 % 1000}.{number % 1000}", code


def latest_tag(tags):
    numbers = [int(m[1]) for t in tags if (m := TAG.fullmatch(t))]
    require(numbers and max(numbers) >= 4, "Missing Android release history. Fetch all tags.")
    return f"v0.1.{max(numbers)}"


def next_tag(previous, requested):
    following = f'v0.1.{int(TAG.fullmatch(previous)[1]) + 1}'
    require(requested in ("", "auto", following), f"Expected the next unused tag {following}")
    return following


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def signer_fingerprint(output):
    # Build Tools 37 prints each signing scheme, older versions print "Signer #1".
    # Compare the verified DER certificates, independent of SDK headings and locale.
    blocks = re.findall(r"-----BEGIN CERTIFICATE-----(.*?)-----END CERTIFICATE-----", output, re.S)
    certs = {base64.b64decode("".join(block.split()), validate=True) for block in blocks}
    require(len(certs) == 1 and all(certs), "Expected a single signing identity")
    return hashlib.sha256(certs.pop()).hexdigest()


def apk_info(apk):
    verified = run(tool("apksigner"), "verify", "--print-certs-pem", apk)
    signer = signer_fingerprint(verified)
    output = run(tool("aapt"), "dump", "badging", apk)
    attrs = dict(re.findall(r"(\w+)='([^']*)'", output.splitlines()[0]))
    require(attrs["name"] == APP_ID and "application-debuggable" not in output,
            "Unexpected application ID or debuggable APK")
    return attrs["versionName"], int(attrs["versionCode"]), signer


def verify_previous(apk, tag):
    version, code, signer = apk_info(apk)
    if tag == LEGACY_TAG:
        require(sha(apk) == LEGACY_APK_SHA256, "Unexpected legacy APK")
    else:
        require(signer == SIGNER, "Previous release has a different signing certificate")
    return version, code


def plan():
    previous = latest_tag(run("git", "tag", "--list", "v0.1.*").splitlines())
    tag = next_tag(previous, os.environ.get("REQUESTED_TAG", "").strip())
    with tempfile.TemporaryDirectory() as temp:
        name = f"keepmemo-{previous}-android.apk"
        run("gh", "release", "download", previous, "--pattern", name, "--dir", temp)
        version, code = verify_previous(Path(temp) / name, previous)

    conf = json.loads(CONFIG.read_text())
    require(conf["identifier"] == APP_ID, "Unexpected Tauri identifier")
    version, code = next_version(conf["version"], version, code)
    return previous, tag, version, code


def prepare(_args):
    previous, tag, version, code = plan()
    conf = json.loads(CONFIG.read_text())
    # Tauri regenerates tauri.properties, so set its source configuration instead.
    conf["version"] = version
    conf.setdefault("bundle", {}).setdefault("android", {})["versionCode"] = code
    CONFIG.write_text(json.dumps(conf, indent=2, ensure_ascii=False) + "\n")
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        for key, value in (("tag", tag), ("version", version), ("code", code), ("previous", previous)):
            print(f"{key}={value}", file=output)
    print(f"Android {previous} -> {tag}, {version} ({code})")


def signing_files(args, directory):
    if args.keystore or args.password_file:
        require(args.keystore and args.password_file, "Supply both signing files")
        return args.keystore, args.password_file.read_text().strip()
    secret = os.environ.pop("ANDROID_RELEASE_SIGNING", "")
    require(secret, "ANDROID_RELEASE_SIGNING is not configured. Refusing to publish.")
    try:
        bundle = json.loads(secret)
        key = base64.b64decode(bundle["keystore"], validate=True)
        password = bundle["password"]
        if not key or not isinstance(password, str) or not password:
            raise ValueError
    except (ValueError, KeyError, TypeError):
        raise SystemExit("Invalid ANDROID_RELEASE_SIGNING secret") from None
    dest = directory / "release.p12"
    dest.write_bytes(key)
    return dest, password


def certificate(keystore, env):
    der = subprocess.check_output([
        "keytool", "-exportcert", "-keystore", keystore, "-storetype", "PKCS12",
        "-storepass:env", "SIGN_PASSWORD", "-alias", "keepmemo"
    ], env=env)
    return hashlib.sha256(der).hexdigest()


def verify(apk, aab, version, code):
    require(apk_info(apk) == (version, code, SIGNER), "APK version or release signer mismatch")
    run(tool("zipalign"), "-c", "4", apk)
    run("jarsigner", "-verify", aab)
    certificate_info = run("keytool", "-printcert", "-rfc", "-jarfile", aab)
    require(signer_fingerprint(certificate_info) == SIGNER, "AAB signer mismatch")
    with zipfile.ZipFile(aab) as archive:
        require(archive.testzip() is None and "base/manifest/AndroidManifest.xml" in archive.namelist(),
                "Broken Android App Bundle")
    print(f"Verified {APP_ID} {version} ({code}), certificate SHA-256 {SIGNER}")


def checksums(apk, aab, tag):
    sums = apk.parent / f"keepmemo-{tag}-SHA256SUMS.txt"
    sums.write_text("".join(f"{sha(path)}  {path.name}\n" for path in (aab, apk)))
    return sums


def sign(args):
    require(TAG.fullmatch(args.tag) and int(TAG.fullmatch(args.tag)[1]) > 4, "Invalid release tag")
    require(version_number(args.version) <= args.code <= MAX_CODE, "Invalid versionCode")
    require(args.code > 1_008_010, "versionCode must exceed the last legacy release")
    os.umask(0o077)
    name = f"keepmemo-{args.tag}"
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        keystore, password = signing_files(args, work)
        env = dict(os.environ, SIGN_PASSWORD=password)
        require(certificate(keystore, env) == SIGNER, "Wrong key. Refusing to sign with another identity.")
        apk = work / f"{name}-android.apk"
        aab = work / f"{name}-android.aab"
        run(tool("apksigner"), "sign", "--ks", keystore, "--ks-key-alias", "keepmemo",
            "--ks-type", "PKCS12", "--ks-pass", "env:SIGN_PASSWORD", "--v4-signing-enabled",
            "false", "--out", apk, args.source / "keepmemo.apk", env=env)
        run("jarsigner", "-keystore", keystore, "-storetype", "PKCS12", "-storepass:env",
            "SIGN_PASSWORD", "-sigalg", "SHA256withRSA", "-digestalg", "SHA-256", "-signedjar",
            aab, args.source / "keepmemo.aab", "keepmemo", env=env)
        verify(apk, aab, args.version, args.code)
        sums = checksums(apk, aab, args.tag)
        args.dest.mkdir(parents=True, exist_ok=True)
        for asset in (apk, aab, sums):
            shutil.copyfile(asset, args.dest / asset.name)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    commands.add_parser("prepare").set_defaults(func=prepare)
    signing = commands.add_parser("sign")
    signing.add_argument("--source", type=Path, default=Path("unsigned-android"))
    signing.add_argument("--dest", type=Path, default=Path("release-android"))
    signing.add_argument("--keystore", type=Path)
    signing.add_argument("--password-file", type=Path)
    signing.add_argument("--version", required=True)
    signing.add_argument("--code", type=int, required=True)
    signing.add_argument("--tag", required=True)
    signing.set_defaults(func=sign)
    arguments = parser.parse_args(argv)
    arguments.func(arguments)


if __name__ == "__main__":
    main()
