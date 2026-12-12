#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 4 ]; then
  echo "Usage: $0 <app/TargetDir> <TargetApk.apk> <path/to/new.apk> <output.zip> [CPH2015_STRICT|COLOROS_MULTI_OS] [old.pkg.name]"
  exit 1
fi

TARGET_DIR="$1"
TARGET_APK="$2"
NEW_APK="$3"
OUT_ZIP="$4"
COMPAT_MODE="${5:-CPH2015_STRICT}"
PKG_NAME="${6:-}"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

mkdir -p "$WORK_DIR/payload" "$WORK_DIR/META-INF/com/google/android"
unzip -l "$NEW_APK" AndroidManifest.xml >/dev/null
cp "$NEW_APK" "$WORK_DIR/payload/replacement.apk"
cp "$SCRIPT_DIR/update-binary.template" "$WORK_DIR/META-INF/com/google/android/update-binary"

sed -i "s|__TARGET_DIR__|$TARGET_DIR|g" "$WORK_DIR/META-INF/com/google/android/update-binary"
sed -i "s|__TARGET_APK__|$TARGET_APK|g" "$WORK_DIR/META-INF/com/google/android/update-binary"
sed -i "s|__PKG_NAME__|$PKG_NAME|g" "$WORK_DIR/META-INF/com/google/android/update-binary"
sed -i "s|__COMPAT_MODE__|$COMPAT_MODE|g" "$WORK_DIR/META-INF/com/google/android/update-binary"
printf '#MAGISK\n' > "$WORK_DIR/META-INF/com/google/android/updater-script"
sed -i "s|__ACTION_MODE__|REPLACE|g" "$WORK_DIR/META-INF/com/google/android/update-binary"
chmod 0755 "$WORK_DIR/META-INF/com/google/android/update-binary"

OUT_ABS="$(cd "$(dirname "$OUT_ZIP")" && pwd)/$(basename "$OUT_ZIP")"
(cd "$WORK_DIR" && zip -r9 "$OUT_ABS" META-INF payload >/dev/null)
echo "Created: $OUT_ABS"
