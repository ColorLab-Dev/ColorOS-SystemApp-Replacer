#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat << 'USAGE'
Usage:
  Replace mode:
    ./scripts/make_replacer_zip.sh <app/TargetDir> <TargetApk.apk|AUTO> <new.apk> <out.zip> [CPH2015_STRICT|COLOROS_MULTI_OS] [old.pkg.name] [--dry-run]

  Rollback mode (from STOCK_ORIGINAL /sdcard backup or optional bundled stock APK):
    ./scripts/make_replacer_zip.sh --restore <app/TargetDir> <TargetApk.apk|AUTO> <out.zip> [CPH2015_STRICT|COLOROS_MULTI_OS] [old.pkg.name] [optional_stock.apk] [--dry-run]

  Safe Debloat mode (backs up to STOCK_ORIGINAL then removes folder):
    ./scripts/make_replacer_zip.sh --debloat <app/TargetDir> <out.zip> [CPH2015_STRICT|COLOROS_MULTI_OS] [old.pkg.name] [--dry-run]

  Auto-generate Rollback ZIP directly from an existing Replace_*.zip:
    ./scripts/make_replacer_zip.sh --from-replace-zip <Replace_xxx.zip> <out_Restore.zip> [optional_stock.apk] [--dry-run]
USAGE
  exit 1
}

[ "$#" -ge 2 ] || usage

DRY_RUN="0"
ARGS=()
for arg in "$@"; do
  if [ "$arg" = "--dry-run" ]; then
    DRY_RUN="1"
  else
    ARGS+=("$arg")
  fi
done
set -- "${ARGS[@]}"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

ACTION_MODE="REPLACE"
STOCK_APK=""
NEW_APK=""
TARGET_APK="AUTO"
PKG_NAME=""
COMPAT_MODE="CPH2015_STRICT"
EXPECTED_SHA256="NONE"

if [ "$1" = "--from-replace-zip" ]; then
  [ "$#" -ge 3 ] || usage
  SRC_ZIP="$2"
  OUT_ZIP="$3"
  STOCK_APK="${4:-}"
  ACTION_MODE="RESTORE"

  mkdir -p "$WORK_DIR/src"
  unzip -q "$SRC_ZIP" -d "$WORK_DIR/src"
  if [ -f "$WORK_DIR/src/meta.json" ]; then
    TARGET_DIR=$(python3 -c "import json; print(json.load(open('$WORK_DIR/src/meta.json'))['target_dir'])")
    TARGET_APK=$(python3 -c "import json; print(json.load(open('$WORK_DIR/src/meta.json')).get('target_apk','AUTO'))")
    PKG_NAME=$(python3 -c "import json; print(json.load(open('$WORK_DIR/src/meta.json')).get('pkg_name',''))")
    COMPAT_MODE=$(python3 -c "import json; print(json.load(open('$WORK_DIR/src/meta.json')).get('compat_mode','CPH2015_STRICT'))")
  else
    UPD="$WORK_DIR/src/META-INF/com/google/android/update-binary"
    [ -f "$UPD" ] || { echo "Error: Not a valid ColorOS Replacer ZIP."; exit 1; }
    TARGET_DIR=$(grep -m1 '^TARGET_DIR=' "$UPD" | cut -d'"' -f2)
    TARGET_APK=$(grep -m1 '^TARGET_APK=' "$UPD" | cut -d'"' -f2)
    PKG_NAME=$(grep -m1 '^PKG_NAME=' "$UPD" | cut -d'"' -f2)
    COMPAT_MODE=$(grep -m1 '^COMPAT_MODE=' "$UPD" | cut -d'"' -f2)
  fi
elif [ "$1" = "--restore" ]; then
  [ "$#" -ge 4 ] || usage
  ACTION_MODE="RESTORE"
  TARGET_DIR="$2"
  TARGET_APK="$3"
  OUT_ZIP="$4"
  COMPAT_MODE="${5:-CPH2015_STRICT}"
  PKG_NAME="${6:-}"
  STOCK_APK="${7:-}"
elif [ "$1" = "--debloat" ]; then
  [ "$#" -ge 3 ] || usage
  ACTION_MODE="DEBLOAT"
  TARGET_DIR="$2"
  OUT_ZIP="$3"
  COMPAT_MODE="${4:-CPH2015_STRICT}"
  PKG_NAME="${5:-}"
else
  [ "$#" -ge 4 ] || usage
  TARGET_DIR="$1"
  TARGET_APK="$2"
  NEW_APK="$3"
  OUT_ZIP="$4"
  COMPAT_MODE="${5:-CPH2015_STRICT}"
  PKG_NAME="${6:-}"
fi

mkdir -p "$WORK_DIR/pkg/payload" "$WORK_DIR/pkg/META-INF/com/google/android"

if [ "$ACTION_MODE" = "REPLACE" ]; then
  unzip -l "$NEW_APK" AndroidManifest.xml >/dev/null
  cp "$NEW_APK" "$WORK_DIR/pkg/payload/replacement.apk"
  EXPECTED_SHA256=$(sha256sum "$WORK_DIR/pkg/payload/replacement.apk" | awk '{print $1}')
elif [ "$ACTION_MODE" = "RESTORE" ] && [ -n "$STOCK_APK" ]; then
  unzip -l "$STOCK_APK" AndroidManifest.xml >/dev/null
  cp "$STOCK_APK" "$WORK_DIR/pkg/payload/stock.apk"
  EXPECTED_SHA256=$(sha256sum "$WORK_DIR/pkg/payload/stock.apk" | awk '{print $1}')
fi

cp "$SCRIPT_DIR/update-binary.template" "$WORK_DIR/pkg/META-INF/com/google/android/update-binary"
sed -i "s|__TARGET_DIR__|$TARGET_DIR|g" "$WORK_DIR/pkg/META-INF/com/google/android/update-binary"
sed -i "s|__TARGET_APK__|$TARGET_APK|g" "$WORK_DIR/pkg/META-INF/com/google/android/update-binary"
sed -i "s|__PKG_NAME__|$PKG_NAME|g" "$WORK_DIR/pkg/META-INF/com/google/android/update-binary"
sed -i "s|__COMPAT_MODE__|$COMPAT_MODE|g" "$WORK_DIR/pkg/META-INF/com/google/android/update-binary"
sed -i "s|__ACTION_MODE__|$ACTION_MODE|g" "$WORK_DIR/pkg/META-INF/com/google/android/update-binary"
sed -i "s|__DRY_RUN__|$DRY_RUN|g" "$WORK_DIR/pkg/META-INF/com/google/android/update-binary"
sed -i "s|__EXPECTED_SHA256__|$EXPECTED_SHA256|g" "$WORK_DIR/pkg/META-INF/com/google/android/update-binary"

printf '#MAGISK\n' > "$WORK_DIR/pkg/META-INF/com/google/android/updater-script"
chmod 0755 "$WORK_DIR/pkg/META-INF/com/google/android/update-binary"

cat << META > "$WORK_DIR/pkg/meta.json"
{"target_dir":"$TARGET_DIR","target_apk":"$TARGET_APK","pkg_name":"$PKG_NAME","compat_mode":"$COMPAT_MODE","action_mode":"$ACTION_MODE","dry_run":"$DRY_RUN","sha256":"$EXPECTED_SHA256"}
META

mkdir -p "$(dirname "$OUT_ZIP")"
OUT_ABS="$(cd "$(dirname "$OUT_ZIP")" && pwd)/$(basename "$OUT_ZIP")"
(cd "$WORK_DIR/pkg" && zip -r9 "$OUT_ABS" META-INF payload meta.json >/dev/null)
echo "Created ($ACTION_MODE | dry_run=$DRY_RUN | sha256=${EXPECTED_SHA256:0:12}): $OUT_ABS"
