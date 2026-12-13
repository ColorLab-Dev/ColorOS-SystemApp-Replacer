#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATE="$SCRIPT_DIR/update-binary.template"

ACTION_MODE="REPLACE"
DRY_RUN="0"
DEST_DIR=""
NEW_PKG_NAME=""
REGISTER_COLOROS="1"

ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --restore) ACTION_MODE="RESTORE"; shift ;;
    --debloat) ACTION_MODE="DEBLOAT"; shift ;;
    --dry-run) DRY_RUN="1"; shift ;;
    --no-coloros-reg) REGISTER_COLOROS="0"; shift ;;
    --rename) DEST_DIR="${2:-}"; shift 2 ;;
    --new-pkg) NEW_PKG_NAME="${2:-}"; shift 2 ;;
    *) ARGS+=("$1"); shift ;;
  esac
done

set -- "${ARGS[@]}"

if [ "$ACTION_MODE" = "REPLACE" ]; then
  if [ $# -lt 4 ]; then
    echo "Usage: $0 <app/Folder> <Target.apk|AUTO> <replacement.apk> <out.zip> [CPH2015_STRICT|COLOROS_MULTI_OS] [wipe_pkg] [--rename app/NewFolder] [--new-pkg pkg] [--no-coloros-reg] [--dry-run]" >&2
    exit 1
  fi
  TARGET_DIR="$1"
  TARGET_APK="$2"
  PAYLOAD_APK="$3"
  OUT_ZIP="$4"
  COMPAT_MODE="${5:-CPH2015_STRICT}"
  PKG_NAME="${6:-}"
elif [ "$ACTION_MODE" = "RESTORE" ]; then
  if [ $# -lt 3 ]; then
    echo "Usage: $0 --restore <app/Folder> <Target.apk|AUTO> <out.zip> [CPH2015_STRICT|COLOROS_MULTI_OS] [wipe_pkg] [optional_stock.apk] [--rename app/RenamedFolder] [--dry-run]" >&2
    exit 1
  fi
  TARGET_DIR="$1"
  TARGET_APK="$2"
  OUT_ZIP="$3"
  COMPAT_MODE="${4:-CPH2015_STRICT}"
  PKG_NAME="${5:-}"
  PAYLOAD_APK="${6:-}"
  REGISTER_COLOROS="0"
else
  if [ $# -lt 2 ]; then
    echo "Usage: $0 --debloat <app/Folder> <out.zip> [CPH2015_STRICT|COLOROS_MULTI_OS] [wipe_pkg] [--dry-run]" >&2
    exit 1
  fi
  TARGET_DIR="$1"
  TARGET_APK="AUTO"
  OUT_ZIP="$2"
  COMPAT_MODE="${3:-CPH2015_STRICT}"
  PKG_NAME="${4:-}"
  PAYLOAD_APK=""
  REGISTER_COLOROS="0"
fi

EXPECTED_SHA256="NONE"
if [ -n "${PAYLOAD_APK:-}" ] && [ -f "$PAYLOAD_APK" ]; then
  EXPECTED_SHA256=$(sha256sum "$PAYLOAD_APK" | awk '{print $1}')
  if [ "$ACTION_MODE" = "REPLACE" ] && [ -z "$NEW_PKG_NAME" ] && command -v python3 >/dev/null 2>&1; then
    NEW_PKG_NAME=$(python3 - "$PAYLOAD_APK" << 'PY'
import struct, sys, zipfile
def parse_pkg(apk_path):
    with zipfile.ZipFile(apk_path) as zf:
        buf = zf.read("AndroidManifest.xml")
    if len(buf) < 16 or struct.unpack_from("<H", buf, 0)[0] != 0x0003:
        return ""
    strings = []
    off = struct.unpack_from("<H", buf, 2)[0]
    while off + 8 <= len(buf):
        ctype, hsz, csz = struct.unpack_from("<HHI", buf, off)
        if csz < 8 or off + csz > len(buf):
            break
        if ctype == 0x0001 and hsz >= 28:
            scount, _, flags, sstart = struct.unpack_from("<IIII", buf, off + 8)
            is_utf8 = bool(flags & (1 << 8))
            obase = off + hsz
            dbase = off + sstart
            for i in range(scount):
                pos = dbase + struct.unpack_from("<I", buf, obase + i * 4)[0]
                if is_utf8:
                    c1 = buf[pos]; pos += 2 if (c1 & 0x80) else 1
                    blen = buf[pos]; pos += 1
                    if blen & 0x80:
                        blen = ((blen & 0x7f) << 8) | buf[pos]; pos += 1
                    strings.append(buf[pos:pos+blen].decode("utf-8", "ignore"))
                else:
                    clen = struct.unpack_from("<H", buf, pos)[0]; pos += 2
                    if clen & 0x8000:
                        clen = ((clen & 0x7fff) << 16) | struct.unpack_from("<H", buf, pos)[0]; pos += 2
                    strings.append(buf[pos:pos+clen*2].decode("utf-16le", "ignore"))
        elif ctype == 0x0102:
            ext = off + hsz
            nidx = struct.unpack_from("<i", buf, ext + 4)[0]
            astart, asize, acount = struct.unpack_from("<HHH", buf, ext + 8)
            if 0 <= nidx < len(strings) and strings[nidx] == "manifest":
                for i in range(acount):
                    a = ext + astart + i * asize
                    anidx = struct.unpack_from("<i", buf, a + 4)[0]
                    if 0 <= anidx < len(strings) and strings[anidx] == "package":
                        raw = struct.unpack_from("<i", buf, a + 8)[0]
                        dtype = buf[a + 15]
                        data = struct.unpack_from("<I", buf, a + 16)[0]
                        if dtype == 3 and data < len(strings):
                            return strings[data]
                        if 0 <= raw < len(strings):
                            return strings[raw]
        off += csz
    return ""
print(parse_pkg(sys.argv[1]))
PY
)
  fi
fi

PLFS_HEX=""
PLFS_OCTAL=""
if [ "$ACTION_MODE" = "REPLACE" ] && [ "$REGISTER_COLOROS" = "1" ] && [ -n "$NEW_PKG_NAME" ]; then
  read -r PLFS_HEX PLFS_OCTAL < <(python3 - "$NEW_PKG_NAME" << 'PY'
import sys
b = [c ^ 0x9e for c in sys.argv[1].encode("utf-8")]
print("".join(f"{x:02x}" for x in b), "".join(f"\\{x:03o}" for x in b))
PY
)
else
  REGISTER_COLOROS="0"
fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/META-INF/com/google/android"
printf '#MAGISK\n' > "$WORK/META-INF/com/google/android/updater-script"

python3 - "$TEMPLATE" "$WORK/META-INF/com/google/android/update-binary" \
  "$TARGET_DIR" "$DEST_DIR" "$TARGET_APK" "$PKG_NAME" "$NEW_PKG_NAME" \
  "$REGISTER_COLOROS" "$PLFS_HEX" "$PLFS_OCTAL" "$COMPAT_MODE" "$ACTION_MODE" "$DRY_RUN" "$EXPECTED_SHA256" << 'PY'
import sys
from pathlib import Path
src, dst = Path(sys.argv[1]), Path(sys.argv[2])
vals = {
    "__TARGET_DIR__": sys.argv[3],
    "__DEST_DIR__": sys.argv[4],
    "__TARGET_APK__": sys.argv[5],
    "__PKG_NAME__": sys.argv[6],
    "__NEW_PKG_NAME__": sys.argv[7],
    "__REGISTER_COLOROS__": sys.argv[8],
    "__PLFS_HEX__": sys.argv[9],
    "__PLFS_OCTAL__": sys.argv[10],
    "__COMPAT_MODE__": sys.argv[11],
    "__ACTION_MODE__": sys.argv[12],
    "__DRY_RUN__": sys.argv[13],
    "__EXPECTED_SHA256__": sys.argv[14],
}
text = src.read_text(encoding="utf-8")
for k, v in vals.items():
    text = text.replace(k, v)
dst.write_text(text, encoding="utf-8")
PY
chmod +x "$WORK/META-INF/com/google/android/update-binary"

python3 - "$WORK/meta.json" "$TARGET_DIR" "$DEST_DIR" "$TARGET_APK" "$PKG_NAME" "$NEW_PKG_NAME" "$REGISTER_COLOROS" "$COMPAT_MODE" "$ACTION_MODE" "$DRY_RUN" "$EXPECTED_SHA256" << 'PY'
import json, sys
from pathlib import Path
Path(sys.argv[1]).write_text(json.dumps({
    "target_dir": sys.argv[2],
    "dest_dir": sys.argv[3],
    "target_apk": sys.argv[4],
    "pkg_name": sys.argv[5],
    "new_pkg_name": sys.argv[6],
    "register_coloros": sys.argv[7],
    "compat_mode": sys.argv[8],
    "action_mode": sys.argv[9],
    "dry_run": sys.argv[10],
    "sha256": sys.argv[11],
}) + "\n", encoding="utf-8")
PY

if [ "$ACTION_MODE" = "REPLACE" ]; then
  mkdir -p "$WORK/payload"
  cp -f "$PAYLOAD_APK" "$WORK/payload/replacement.apk"
elif [ "$ACTION_MODE" = "RESTORE" ] && [ -n "${PAYLOAD_APK:-}" ] && [ -f "$PAYLOAD_APK" ]; then
  mkdir -p "$WORK/payload"
  cp -f "$PAYLOAD_APK" "$WORK/payload/stock.apk"
fi

OUT_ABS="$(mkdir -p "$(dirname "$OUT_ZIP")" && cd "$(dirname "$OUT_ZIP")" && pwd)/$(basename "$OUT_ZIP")"
rm -f "$OUT_ABS"
(cd "$WORK" && zip -q -r "$OUT_ABS" META-INF meta.json && ([ ! -d payload ] || zip -q -0 -r "$OUT_ABS" payload))
echo "Built: $OUT_ABS (ColorOS pl.fs pkg: ${NEW_PKG_NAME:-none})"
