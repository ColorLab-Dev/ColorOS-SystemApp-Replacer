# ColorOS System App Replacer

A recovery-flashable ZIP builder (Web UI, CLI, and GitHub Actions) for replacing, renaming, debloating, and rolling back system apps on **ColorOS 6 (Android 9 / SDK 28)** — built and tested on **Oppo A31 (`CPH2015` / `OP4C7D`)** with PBRP recovery.

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)

## Why This Exists

On ColorOS 6, Oppo's modified `PackageManager` enforces two boot-time allowlists in addition to standard `/system/app/` permissions (`0755`/`0644`, `u:object_r:system_file:s0`):

* **`/system/etc/security/pl.fs`** — XOR-obfuscated with `0x9E` (`\n` encoded as `0x94`).
* **`/system/etc/system_app_name`** — Plain-text newline-delimited package list.

If a replacement app's package name is missing from those files, ColorOS skips installing it at boot. This tool automates packaging, allowlist registration, automatic backups, and rollback locally in your browser or CLI.

## Usage

### 1. Web UI (GitHub Pages)
1. Open the deployed GitHub Pages site (`docs/`), pick **Replace**, **Rollback**, or **Debloat**, and select a target folder.
2. Optionally enable **Rename folder & APK** and drop your signed `.apk`.
3. Click **Build Replacement ZIP**, then click **+ Download Matching Rollback ZIP**.

### 2. CLI (`scripts/make_replacer_zip.sh`)
```bash
./scripts/make_replacer_zip.sh app/LatinImeGoogle AUTO ./MyKeyboard.apk ./Replace_Keyboard.zip CPH2015_STRICT
./scripts/make_replacer_zip.sh app/OldFolder AUTO ./NewApp.apk ./Replace_NewApp.zip CPH2015_STRICT "" --rename app/NewFolder
./scripts/make_replacer_zip.sh --restore app/OldFolder AUTO ./Restore_OldFolder.zip CPH2015_STRICT "" "" --rename app/NewFolder
./scripts/make_replacer_zip.sh --debloat app/OppoBrowser ./Debloat_OppoBrowser.zip CPH2015_STRICT
```

### 3. GitHub Actions & Compatibility
* **Actions:** Run **Actions → Build Flashable System App ZIP** with `REPLACE`, `RESTORE`, or `DEBLOAT`.
* **Compatibility:** Works for standalone signed `/system/app/` apps (`minSdk <= 28`, `arm64-v8a`/`armeabi-v7a`/universal). Android 9 `priv-app` packages with privileged permissions require `/system/etc/permissions/privapp-permissions-*.xml`. Platform-signed (`android.uid.system`) apps and split APKs are not supported.

## License

Copyright (C) 2026 ColorLab-Dev / anemia004 — Licensed under the **GNU General Public License v3.0 (GPL-3.0)**. See [LICENSE](LICENSE).
