#!/usr/bin/env bash
# Only run on a disposable GitHub-hosted runner. Never use a connected phone.
set -euo pipefail
[[ "$GITHUB_ACTIONS" = true && "$CI_RUNNER_ENVIRONMENT" = github-hosted ]]
work="$(mktemp -d "$RUNNER_TEMP/keepmemo-upgrade.XXXXXX")"
export ANDROID_AVD_HOME="$work/avd"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-30;google_apis;x86_64'
package=com.keepmemo.app
apk="release-android/keepmemo-$TAG-android.apk"
old="keepmemo-$PREVIOUS-android.apk"
gh release download "$PREVIOUS" --pattern "$old" --dir "$work"
unset GH_TOKEN

# The image's ARM64 translation layer supports the actual production APK.
test -c /dev/kvm || { echo "::error::This runner has no Android hardware acceleration"; exit 1; }
if [[ ! -w /dev/kvm ]]; then
  sudo chown "$(id -un)" /dev/kvm
fi
sdkmanager "$image" platform-tools emulator > "$work/sdk.log" || { tail -30 "$work/sdk.log"; exit 1; }
avdmanager create avd --name KeepMemoUpgrade --package "$image" <<< no
adb start-server
emulator -avd KeepMemoUpgrade -port 5554 -no-window -no-boot-anim -no-snapshot \
  -gpu swiftshader_indirect -no-audio -no-metrics -memory 2048 -cores 2 \
  > "$work/emulator.log" 2>&1 &
emulator_pid=$!
trap 'kill "$emulator_pid" 2>/dev/null || true' EXIT
device() { timeout 120 adb -s emulator-5554 "$@"; }
for i in {1..100}; do
  if [[ "$(device shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then
    break
  fi
  if ! kill -0 "$emulator_pid" 2>/dev/null || [[ $i == 100 ]]; then
    tail -45 "$work/emulator.log"
    exit 1
  fi
  sleep 3
done
[[ "$(device emu avd name | tr -d '\r' | head -1)" == KeepMemoUpgrade ]]
device shell getprop ro.product.cpu.abilist | grep arm64-v8a
device install --no-streaming "$work/$old"
state() {
  device shell dumpsys package "$package" | tr -d '\r' | grep -E '^[[:space:]]*(userId|firstInstallTime|versionCode|versionName)='
}
state | tee "$work/before"

if [[ "$PREVIOUS" == v0.1.4 ]]; then
  # The last debug certificate is intentionally incompatible with the new one.
  if device install --no-streaming -r "$apk" > "$work/update.log" 2>&1; then
    echo "::error::The legacy debug signature unexpectedly matched"
    exit 1
  fi
  cat "$work/update.log"
  grep -q INSTALL_FAILED_UPDATE_INCOMPATIBLE "$work/update.log"
  device uninstall "$package"
  device install --no-streaming "$apk"
else
  # A userdebug emulator lets us exercise real app-private storage without a login.
  device root
  device wait-for-device
  [[ "$(device shell id -u | tr -d '\r')" == 0 ]]
  marker="/data/user/0/$package/keepmemo-update-check"
  device shell "echo '$GITHUB_RUN_ID' > '$marker'"
  device install --no-streaming -r "$apk"
  [[ "$(device shell cat "$marker" | tr -d '\r')" == "$GITHUB_RUN_ID" ]]
fi

state | tee "$work/after"
grep -q "versionCode=$CODE " "$work/after"
grep -Fq "versionName=$VERSION" "$work/after"
if [[ "$PREVIOUS" != v0.1.4 ]]; then
  grep -q 'firstInstallTime=' "$work/before"
  grep -q 'userId=' "$work/before"
  diff <(grep -E 'userId=|firstInstallTime=' "$work/before") <(grep -E 'userId=|firstInstallTime=' "$work/after")
  echo "In-place upgrade passed: UID, first install time and private file preserved."
else
  echo "Verified one-time migration: debug update rejected, fresh release installation passed."
fi
