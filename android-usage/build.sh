#!/usr/bin/env bash
# Builds PayPlan Usage into an APK. Needs (Ubuntu): aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
# Usage: bash android-usage/build.sh <output.apk> <keystore file (made if missing; keep it private)>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$(realpath -m "$1")"; KEY="$(realpath -m "$2")"
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
W="$(mktemp -d)"; mkdir "$W/classes"
javac -nowarn -source 8 -target 8 -encoding utf-8 -bootclasspath "$JAR" -d "$W/classes" "$HERE"/src/com/payplan/usage/*.java
dalvik-exchange --dex --output="$W/classes.dex" "$W/classes"
aapt package -f -M "$HERE/AndroidManifest.xml" -S "$HERE/res" -I "$JAR" -F "$W/raw.apk"
(cd "$W" && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 "$W/raw.apk" "$W/aligned.apk"
[ -f "$KEY" ] || keytool -genkeypair -keystore "$KEY" -storepass android -keypass android -alias k -keyalg RSA -keysize 2048 -validity 10000 -dname CN=PayPlan
apksigner sign --ks "$KEY" --ks-pass pass:android --out "$OUT" "$W/aligned.apk"
apksigner verify "$OUT" && echo "built $OUT"
rm -rf "$W"
