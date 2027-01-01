#!/usr/bin/env bash
# Builds android/build/DripDock.apk. Needs: npm packages, a JDK, and Android's build tools.
#   Debian or Ubuntu: apt install aapt apksigner zipalign dalvik-exchange
#   Or an Android SDK: set ANDROID_HOME.
set -euo pipefail
cd "$(dirname "$0")/.."
out=android/build
rm -rf "$out"
mkdir -p "$out"/{gen,classes,assets}

if [ -n "${ANDROID_HOME:-}" ]; then
  tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
  platform=$(ls -d "$ANDROID_HOME"/platforms/android-* | sort -V | tail -1)/android.jar
  PATH="$tools:$PATH"
else
  # Android 14 as published on Maven Central by the Robolectric project, used to compile against.
  platform=${XDG_CACHE_HOME:-$HOME/.cache}/dripdock/android-14.jar
  mkdir -p "$(dirname "$platform")"
  [ -f "$platform" ] || curl -fsSo "$platform" \
    https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
  echo "6be2218c6a53fe3c57bc22ebdc723edcb7270a8a6f187545708aa5c0ed813977  $platform" | sha256sum -c --quiet
fi

# DEMO=1 puts the sample wardrobe inside instead, to test the Android parts without an account.
if [ "${DEMO:-}" = 1 ]; then npm run build:demo && cp -r dist-demo "$out/assets/www"
else npm run build:phone && cp -r dist-phone "$out/assets/www"; fi

# SAMPLE=1 (with DEMO=1) gives that build its own name, so it installs beside the real app.
cp -r android/res "$out/res"
rename=()
if [ "${SAMPLE:-}" = 1 ]; then
  rename=(--rename-manifest-package app.dripdock.sample)
  cp android/sample-icon-foreground.png "$out/res/mipmap-xxxhdpi/icon_foreground.png"
  sed -i 's/#14684a/#b4532f/' "$out/res/values/icon_colors.xml"
  sed -i '/monochrome/d' "$out/res/mipmap-anydpi-v26/icon.xml" # That one is the real logo.
  cp android/sample-icon.png "$out/res/mipmap-xxxhdpi/icon.png"
  sed -i 's/">DripDock</">DripDock sample</; s/">DripDock: Today/">DripDock sample: Today/' "$out/res/values/values.xml"
fi
aapt package -f -m -J "$out/gen" "${rename[@]}" -M android/AndroidManifest.xml -S "$out/res" -A "$out/assets" \
  -I "$platform" -F "$out/app.zip"
javac -nowarn -Xlint:-options --release 8 -classpath "$platform" -d "$out/classes" \
  $(find android/src "$out/gen" -name '*.java')
if command -v d8 >/dev/null; then
  d8 --release --min-api 26 --lib "$platform" --output "$out" $(find "$out/classes" -name '*.class')
else
  dalvik-exchange --dex --min-sdk-version=26 --output="$out/classes.dex" "$out/classes"
fi
(cd "$out" && aapt add app.zip classes.dex >/dev/null)
zipalign -f 4 "$out/app.zip" "$out/aligned.apk"

# A throwaway key unless one is given. An update only installs over a build signed with the same key.
key=${DRIPDOCK_KEYSTORE:-$out/test.keystore}
pass=${DRIPDOCK_KEYSTORE_PASSWORD:-android}
[ -f "$key" ] || keytool -genkeypair -keystore "$key" -storepass "$pass" -keypass "$pass" \
  -alias dripdock -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=DripDock test build" 2>/dev/null
apksigner sign --ks "$key" --ks-pass "pass:$pass" --out "$out/DripDock.apk" "$out/aligned.apk"
apksigner verify --min-sdk-version 26 "$out/DripDock.apk"
ls -lh "$out/DripDock.apk"
