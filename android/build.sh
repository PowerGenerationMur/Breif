#!/bin/sh
# Builds ../Brief.apk from ../index.html. Needs a JDK and, on Debian or Ubuntu:
#   apt install aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
# KEY is your signing key. Keep it private and never commit it: updates must be signed with the same key.
#   KEY=/path/brief-signing-key.p12 PASS=... sh android/build.sh
set -e
cd "$(dirname "$0")"
JAR=${JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
B=$(mktemp -d); mkdir "$B/assets" "$B/classes"; cp -r ../index.html ../icon.png ../f "$B/assets/"; rm -f "$B/assets/f/LICENSE.txt"
aapt2 compile --dir res -o "$B/res.zip"
aapt2 link -I "$JAR" --manifest AndroidManifest.xml -A "$B/assets" --java "$B/gen" -o "$B/a.apk" "$B/res.zip"
javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -d "$B/classes" src/com/powergenerationmur/brief/Main.java
dalvik-exchange --dex --min-sdk-version=24 --output="$B/classes.dex" "$B/classes"
(cd "$B" && zip -qj a.apk classes.dex)
zipalign -f -p 4 "$B/a.apk" "$B/b.apk"
apksigner sign --ks "$KEY" --ks-pass "pass:$PASS" --min-sdk-version 24 --out ../Brief.apk "$B/b.apk"
rm -rf "$B" ../Brief.apk.idsig
