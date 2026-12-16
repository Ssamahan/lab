#!/usr/bin/env bash
# Runs only on a fresh CI emulator, never on a user's device.
set -euo pipefail
apk="$GITHUB_WORKSPACE/android-app/app/build/outputs/apk/debug/app-debug.apk"
pkg=rw.gov.ruli.lab
adb wait-for-device
adb install "$apk"
# Capture the debug lifecycle logs for a real configuration change.
adb logcat -c
adb shell am force-stop "$pkg"
adb shell am start -W -n "$pkg/.MainActivity"
adb shell pidof "$pkg"
adb shell dumpsys activity activities | grep -F "$pkg/.MainActivity" >/dev/null
# Rotate the emulator both ways. MainActivity opts into these changes so its WebView
# and the active page are not destroyed/reloaded for a device-orientation change.
if ! adb shell cmd window set-user-rotation lock 1 >/dev/null 2>&1; then
  adb shell settings put system accelerometer_rotation 0
  adb shell settings put system user_rotation 1
fi
sleep 2
if ! adb shell cmd window set-user-rotation lock 0 >/dev/null 2>&1; then
  adb shell settings put system user_rotation 0
fi
sleep 2
adb shell dumpsys activity activities | grep -F "$pkg/.MainActivity" >/dev/null
lifecycle="$(adb logcat -d -s LabSystemsActivity:D)"
creates="$(printf '%s\n' "$lifecycle" | grep -c 'onCreate' || true)"
rotations="$(printf '%s\n' "$lifecycle" | grep -c 'onConfigurationChanged orientation=' || true)"
test "$creates" -eq 1
test "$rotations" -ge 1
# Exercise a normal Activity restart; never clear app data or uninstall.
adb shell am force-stop "$pkg"
adb shell am start -W -n "$pkg/.MainActivity"
adb shell pidof "$pkg"
printf 'Android emulator installed, launched, survived orientation changes without Activity recreation, and relaunched. This does not verify form interaction, login, sync, downloads or real-device offline behaviour.\n'
