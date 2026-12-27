#!/usr/bin/env bash
# Runs only on a fresh CI emulator, never on a user's device.
set -euo pipefail
apk="$GITHUB_WORKSPACE/android-app/app/build/outputs/apk/debug/app-debug.apk"
pkg=rw.gov.ruli.lab
adb wait-for-device
adb install "$apk"
adb shell am start -W -n "$pkg/.MainActivity"
adb shell pidof "$pkg"
adb shell dumpsys activity activities | grep -F "$pkg/.MainActivity" >/dev/null
# Exercise a normal Activity restart; never clear app data or uninstall.
adb shell am force-stop "$pkg"
adb shell am start -W -n "$pkg/.MainActivity"
adb shell pidof "$pkg"
printf 'Android emulator installed, launched and relaunched the app. This smoke step does not verify login, sync, downloads or real-device offline behaviour.\n'
