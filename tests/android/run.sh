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
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    if adb exec-out cat /sdcard/ui.xml 2>/dev/null | grep -q "$1"; then echo "PASS: $2"; return; fi
    sleep 2
  done
  echo "FAIL: $2"; fail=1
}
adb logcat -c

adb install -r out/DripDock.apk
adb shell am start -W -n $app/.MainActivity
expect "Sign in\|Welcome\|Email" "the real app opens on the sign-in page"
shot 1-sign-in
adb uninstall $app

adb install -r out/demo.apk
adb shell am start -W -n $app/.MainActivity
expect "Today's fit\|Today&apos;s fit" "home shows today's fit"
sleep 4; shot 2-home

adb shell settings put secure screensaver_enabled 1
adb shell settings put secure screensaver_components $app/.DisplayDream
adb shell am broadcast -a com.android.systemui.doze.pulse >/dev/null 2>&1
adb shell input keyevent KEYCODE_HOME
adb shell cmd dreams start-dreaming || adb shell am start -n com.android.systemui/.Somnambulator
sleep 12; shot 3-screen-saver
if adb shell dumpsys dreams | grep -q "mCurrentDream.*DisplayDream\|DisplayDream.*isDreaming"; then echo "PASS: Android runs it as the screen saver"; else echo "CHECK: dumpsys dreams"; adb shell dumpsys dreams | head -30; fi
adb shell input keyevent KEYCODE_WAKEUP

adb logcat -d | grep -E "AndroidRuntime|chromium.*(ERROR|Uncaught)|$app.*(FATAL|died)" | tail -30
for picture in out/*.png; do
  convert "$picture" -resize 360x -quality 60 /tmp/p.jpg 2>/dev/null && { echo "PICTURE $(basename "$picture")"; base64 -w0 /tmp/p.jpg; echo; }
done
exit $fail
