import json
import os
from pathlib import Path
import tempfile
import unittest
import zipfile
from unittest.mock import patch

import android_release as release
from verify_offline_android import check_payload


class ReleaseChecks(unittest.TestCase):
    def test_prepare_cli_writes_version_for_tauri_and_runner(self):
        with tempfile.TemporaryDirectory() as tmp:
            conf = Path(tmp) / "tauri.conf.json"
            out = Path(tmp) / "output"
            conf.write_text(json.dumps({"version": "1.8.10", "identifier": release.APP_ID,
                                        "bundle": {"iOS": {"minimumSystemVersion": "15.0"}}}))
            with patch.object(release, "CONFIG", conf), \
                    patch.dict(os.environ, GITHUB_OUTPUT=str(out), REQUESTED_TAG="auto"), \
                    patch.object(release, "run", side_effect=["v0.1.3\nv0.1.4", ""]), \
                    patch.object(release, "verify_previous", return_value=("1.8.10", 1008010)):
                release.main(["prepare"])
            built = json.loads(conf.read_text())
            self.assertEqual(built["version"], "1.8.11")
            self.assertEqual(built["bundle"]["android"]["versionCode"], 1008011)
            self.assertEqual(built["bundle"]["iOS"]["minimumSystemVersion"], "15.0")
            self.assertEqual(out.read_text().splitlines(), [
                "tag=v0.1.5", "version=1.8.11", "code=1008011", "previous=v0.1.4"])

    def test_offline_signature_must_cover_unmodified_build_contents(self):
        with tempfile.TemporaryDirectory() as tmp:
            original, signed = Path(tmp) / "new.aab", Path(tmp) / "signed.aab"
            with zipfile.ZipFile(original, "w") as f:
                f.writestr("classes.dex", b"release")
            for payload, extra in [(b"release", False), (b"different", False), (b"release", True)]:
                with zipfile.ZipFile(signed, "w") as f:
                    f.writestr("classes.dex", payload)
                    f.writestr("META-INF/KEEPMEMO.SF", b"signature")
                    if extra:
                        f.writestr("extra", b"data")
                if payload == b"release" and not extra:
                    check_payload(original, signed)
                else:
                    with self.assertRaises(SystemExit):
                        check_payload(original, signed)

    def test_updates_continue_when_the_web_version_does_not_change(self):
        first = release.next_version("1.8.10", "1.8.10", 1008010)
        second = release.next_version("1.8.10", *first)
        self.assertEqual(first, ("1.8.11", 1008011))
        self.assertEqual(second, ("1.8.12", 1008012))

    def test_rollover_and_nonstandard_legacy_codes(self):
        self.assertEqual(release.next_version("1.8.9", "1.8.999", 1800000), ("1.9.0", 1800001))
        self.assertEqual(release.next_version("2.0.0", "1.9.5", 1009005), ("2.0.0", 2000000))
        self.assertEqual(release.next_version("1.1.0", "1.999.999", 1999999), ("2.0.0", 2000000))
        with self.assertRaises(SystemExit):
            release.next_version("1.0.0", "1.8.10", 2100000000)

    def test_tags_are_numeric_and_cannot_replace_an_existing_release(self):
        tag = release.latest_tag(["v0.1.10", "v0.1.9", "v0.1.12-alpha", "v1.8.10"])
        self.assertEqual(tag, "v0.1.10")
        self.assertEqual(release.next_tag(tag, "auto"), "v0.1.11")
        self.assertEqual(release.next_tag(tag, ""), "v0.1.11")
        self.assertEqual(release.next_tag(tag, "v0.1.11"), "v0.1.11")
        for requested in [tag, "v0.1.9", "v0.1.12", "../bad", "v0.1.11\nextra=true"]:
            with self.assertRaises(SystemExit):
                release.next_tag(tag, requested)
        with self.assertRaises(SystemExit):
            release.latest_tag([])

    def test_same_key_in_multiple_apk_schemes_is_one_identity(self):
        block = "-----BEGIN CERTIFICATE-----\nAQID\n-----END CERTIFICATE-----"
        legacy = "Signer #1\n" + block
        recent = "V2 Signer:\n" + block + "\nV3 Signer:\n" + block
        self.assertEqual(release.signer_fingerprint(legacy), release.signer_fingerprint(recent))
        with self.assertRaises(SystemExit):
            release.signer_fingerprint(legacy + block.replace("AQID", "AQIE"))
        with self.assertRaises(SystemExit):
            release.signer_fingerprint("")

    def test_rejects_changed_certificate_and_modified_legacy_apk(self):
        with tempfile.TemporaryDirectory() as tmp:
            apk = Path(tmp) / "wrong.apk"
            apk.write_bytes(b"not the last debug APK")
            with patch.object(release, "apk_info", return_value=("1.8.10", 1008010, "other")):
                for tag in ["v0.1.4", "v0.1.5"]:
                    with self.assertRaises(SystemExit):
                        release.verify_previous(apk, tag)

    def test_bad_signing_config_stops_without_a_debug_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            args = type("Args", (), {"keystore": None, "password_file": None})
            for value in ["", "broken", "{}", '{"password":"x","keystore":"??"}']:
                with patch.dict(os.environ, ANDROID_RELEASE_SIGNING=value), self.assertRaises(SystemExit):
                    release.signing_files(args, Path(tmp))
            self.assertFalse(list(Path(tmp).iterdir()))


if __name__ == "__main__":
    unittest.main()
