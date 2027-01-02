#!/usr/bin/env bash
# Runs on an emulator: does the app open, and does the screen saver show today's fit?
set -uo pipefail
mkdir -p out
app=app.dripdock.phone
fail=0
shot() { adb exec-out screencap -p > "out/$1.png"; }
# Text on screen, as Android's accessibility tree sees it. Web pages take a moment to appear there.
expect() {
  for _ in $(seq 20); do
    # Google's services restart now and then on a fresh emulator. Android then closes every app that uses their fonts.
    if [ "${3:-}" = reopen ] && [ -z "$(adb shell pidof $app)" ]; then echo "LOG the app was closed: opening it again"; adb shell am start -W -n $app/.MainActivity; fi
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    if adb exec-out cat /sdcard/ui.xml 2>/dev/null | grep -q "$1"; then echo "PASS: $2"; return; fi
    sleep 2
  done
  echo "FAIL: $2"; fail=1
}
tap() { # the middle of the first thing on screen whose text matches
  expect "$1" "'$1' is there to tap"
  read -r x1 y1 x2 y2 < <(adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep "$1" | tail -1 |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
}
dream() {
  adb shell input keyevent KEYCODE_HOME
  adb shell cmd dreams start-dreaming
  sleep "$1"
  if adb shell dumpsys dreams | grep "mCurrentDream" | grep -q DisplayDream; then echo "PASS: Android runs it as the screen saver"
  else echo "FAIL: screen saver"; adb shell dumpsys dreams | head -40; fail=1; fi
  shot "$2"
  adb shell input keyevent KEYCODE_WAKEUP
  adb shell cmd dreams stop-dreaming
  sleep 2
}
adb root && sleep 3 && adb wait-for-device # starting a screen saver by command needs root
adb logcat -c
adb shell cmd alarm set-timezone Asia/Kolkata # daytime when this was written, so the picture is not dimmed
adb shell settings put secure screensaver_enabled 1
# Android's own tips and the emulator's slow launcher would cover the app.
adb shell settings put secure immersive_mode_confirmations confirmed
adb shell settings put global hide_error_dialogs 1
adb shell settings put secure screensaver_components $app/.DisplayDream

adb install -r out/DripDock.apk
adb shell am start -W -n $app/.MainActivity
expect "Sign in\|Welcome\|Email" "the real app opens on the sign-in page"
shot 1-sign-in
dream 8 2-screen-saver-signed-out
adb uninstall $app; sleep 5

adb install -r out/demo.apk
adb shell settings put secure screensaver_components $app/.DisplayDream
adb shell am start -W -n $app/.MainActivity
expect "Today's fit\|Today&apos;s fit" "home shows today's fit"
sleep 4; shot 3-home
# The character as an image, through Android's own share sheet.
tap "Share this outfit"
sleep 12; shot 3-share
tap '"Share"'
sleep 8; shot 3-share-sheet
if adb shell dumpsys activity activities | grep -i "ResumedActivity" | grep -q -i "chooser\|resolver"; then echo "PASS: the image opens Android's share sheet"; else echo "FAIL: share sheet"; adb shell dumpsys activity activities | grep -i "ResumedActivity"; fail=1; fi
adb shell am force-stop $app
adb shell am start -W -n $app/.MainActivity
expect "Today's fit\|Today&apos;s fit" "home comes back after sharing" reopen
for turn in 1 2 3; do dream 30 4-screen-saver; done
adb shell am start -W -n $app/.MainActivity
sleep 12
# The slow emulator sometimes drops a swipe, so this looks whether the button came up.
for try in 1 2 3; do
  adb shell input swipe 540 1600 540 400 1500; sleep 3
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  y=$(adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep "Phone display" | tail -1 | sed -E 's/.*bounds="\[[0-9]+,([0-9]+)\].*/\1/')
  echo "LOG after swipe $try the button is at ${y:-nowhere}"
  [ "${y:-9999}" -lt 1900 ] && break
done
tap "Phone display"
sleep 12; shot 5-phone-display; sleep 15; shot 5-phone-display-later
# The controls hide by themselves, so bring them back before each look.
for _ in $(seq 8); do
  adb shell input tap 540 900
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb exec-out cat /sdcard/ui.xml | grep -q "whenever the phone is charging" && break
done
adb shell input tap 540 900
tap "whenever the phone is charging"
sleep 4; shot 6-screen-saver-settings
adb shell dumpsys activity activities | grep -m1 -i "ResumedActivity"
if adb shell dumpsys activity activities | grep -i "ResumedActivity" | grep -q -i settings; then echo "PASS: the button opens the phone's screen saver settings"; else echo "FAIL: settings"; fail=1; fi

adb logcat -d > out/logcat.txt
# What happened to the app's own processes.
grep -E "app\.dripdock|lowmemorykiller|F DEBUG|F libc|Fatal signal|DreamManager|DreamController|DisplayDream|chromium.*(ERROR|FATAL|Uncaught)" out/logcat.txt |
  grep -v "uiautomator" | cut -c1-260 | tail -150 | sed 's/^/LOG /'
for picture in out/*.png; do
  convert "$picture" -resize 400x -quality 70 /tmp/p.jpg && { echo "PICTURE $(basename "$picture")"; base64 -w0 /tmp/p.jpg; echo; }
done
exit $fail
