import { unzipSync, zipSync, type Zippable } from 'fflate'

export type ActionMode = 'REPLACE' | 'RESTORE' | 'DEBLOAT'
export type CompatMode = 'CPH2015_STRICT' | 'COLOROS_MULTI_OS'

export interface PresetItem {
  value: string
  label: string
  sub: string
  apk: string
  pkg: string
  risk: 'safe' | 'caution'
  note: string
}

export interface InspectedApk {
  bytes: Uint8Array
  name: string
  sizeMb: string
  abi: string
  sigText: string
  isUnsigned: boolean
  sha256: string
}

export interface ImportedZipMeta {
  target_dir: string
  target_apk: string
  pkg_name: string
  compat_mode: string
}

export function isSafeToken(str: string): boolean {
  return /^[A-Za-z0-9._/-]+$/.test(str) && !str.includes('..')
}

async function computeSha256(bytes: Uint8Array): Promise<string> {
  if (!window.crypto?.subtle) return 'NONE'
  const buf = await crypto.subtle.digest('SHA-256', bytes.slice().buffer)
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

function hasApkSigBlockV2(bytes: Uint8Array): boolean {
  const magic = [65, 80, 75, 32, 83, 105, 103, 32, 66, 108, 111, 99, 107, 32, 52, 50]
  const matchesAt = (pos: number) => {
    if (pos < 0 || pos + magic.length > bytes.length) return false
    for (let j = 0; j < magic.length; j++) if (bytes[pos + j] !== magic[j]) return false
    return true
  }
  const minEocd = Math.max(0, bytes.length - 65557)
  for (let i = bytes.length - 22; i >= minEocd; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const cdOffset = view.getUint32(i + 16, true)
      if (matchesAt(cdOffset - 16)) return true
      for (let q = Math.max(0, cdOffset - 256); q < cdOffset; q++) if (matchesAt(q)) return true
      break
    }
  }
  for (let i = 0; i <= bytes.length - magic.length; i++) if (matchesAt(i)) return true
  return false
}

export async function inspectApkFile(file: File): Promise<InspectedApk> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const entries = unzipSync(bytes, {
    filter: f => f.name === 'AndroidManifest.xml' || f.name.startsWith('lib/') || f.name.startsWith('META-INF/') || f.name === 'classes.dex'
  })
  if (!entries['AndroidManifest.xml']) {
    throw new Error('Missing AndroidManifest.xml — not a valid APK.')
  }
  const names = Object.keys(entries)
  const abi = names.some(n => n.startsWith('lib/arm64-v8a/'))
    ? 'arm64-v8a'
    : names.some(n => n.startsWith('lib/armeabi-v7a/'))
      ? 'armeabi-v7a'
      : 'Universal'
  const hasV1 = names.some(n => /^META-INF\/.*\.(RSA|DSA|EC)$/i.test(n))
  const hasV2 = hasApkSigBlockV2(bytes)
  const sigText = hasV1 && hasV2 ? 'v1+v2/v3 Signed' : hasV1 ? 'v1 Signed' : hasV2 ? 'v2/v3 Signed' : 'UNSIGNED!'
  const sha256 = await computeSha256(bytes)

  return {
    bytes,
    name: file.name,
    sizeMb: (bytes.length / (1024 * 1024)).toFixed(2),
    abi,
    sigText,
    isUnsigned: sigText === 'UNSIGNED!',
    sha256
  }
}

export async function importReplacerZip(file: File): Promise<ImportedZipMeta> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const entries = unzipSync(bytes, {
    filter: f => f.name === 'meta.json' || f.name === 'META-INF/com/google/android/update-binary'
  })
  const dec = new TextDecoder()

  if (entries['meta.json']) {
    const parsed = JSON.parse(dec.decode(entries['meta.json']))
    if (parsed?.target_dir) {
      return {
        target_dir: parsed.target_dir,
        target_apk: parsed.target_apk || 'AUTO',
        pkg_name: parsed.pkg_name || '',
        compat_mode: parsed.compat_mode || 'CPH2015_STRICT'
      }
    }
  }

  if (entries['META-INF/com/google/android/update-binary']) {
    const script = dec.decode(entries['META-INF/com/google/android/update-binary'])
    const mDir = script.match(/^TARGET_DIR="([^"]+)"/m)
    const mApk = script.match(/^TARGET_APK="([^"]*)"/m)
    const mPkg = script.match(/^PKG_NAME="([^"]*)"/m)
    const mCmp = script.match(/^COMPAT_MODE="([^"]+)"/m)
    if (mDir) {
      return {
        target_dir: mDir[1],
        target_apk: mApk ? mApk[1] : 'AUTO',
        pkg_name: mPkg ? mPkg[1] : '',
        compat_mode: mCmp ? mCmp[1] : 'CPH2015_STRICT'
      }
    }
  }

  throw new Error('Not a recognized ColorOS Replacer ZIP.')
}

export interface BuildZipParams {
  dir: string
  targetApk: string
  pkgName: string
  compatMode: CompatMode
  mode: ActionMode
  dryRun: boolean
  payloadBytes?: Uint8Array | null
  sha256?: string
}

export async function buildRecoveryZip(opts: BuildZipParams): Promise<string> {
  const res = await fetch('./update-binary.template')
  if (!res.ok) throw new Error('Could not load local update-binary.template')
  let tpl = await res.text()
  tpl = tpl
    .replaceAll('__TARGET_DIR__', opts.dir)
    .replaceAll('__TARGET_APK__', opts.targetApk)
    .replaceAll('__PKG_NAME__', opts.pkgName)
    .replaceAll('__COMPAT_MODE__', opts.compatMode)
    .replaceAll('__ACTION_MODE__', opts.mode)
    .replaceAll('__DRY_RUN__', opts.dryRun ? '1' : '0')
    .replaceAll('__EXPECTED_SHA256__', opts.sha256 || 'NONE')

  const metaJson = JSON.stringify({
    target_dir: opts.dir,
    target_apk: opts.targetApk,
    pkg_name: opts.pkgName,
    compat_mode: opts.compatMode,
    action_mode: opts.mode,
    dry_run: opts.dryRun ? '1' : '0',
    sha256: opts.sha256 || 'NONE'
  })

  const enc = new TextEncoder()
  const files: Zippable = {
    'META-INF/com/google/android/update-binary': [enc.encode(tpl), { level: 9 }],
    'META-INF/com/google/android/updater-script': [enc.encode('#MAGISK\n'), { level: 9 }],
    'meta.json': [enc.encode(metaJson + '\n'), { level: 9 }]
  }

  if (opts.mode === 'REPLACE' && opts.payloadBytes) {
    files['payload/replacement.apk'] = [opts.payloadBytes, { level: 0 }]
  } else if (opts.mode === 'RESTORE' && opts.payloadBytes) {
    files['payload/stock.apk'] = [opts.payloadBytes, { level: 0 }]
  }

  const zipped = zipSync(files)
  const blob = new Blob([zipped.slice().buffer], { type: 'application/zip' })
  let prefix = opts.mode === 'REPLACE' ? 'Replace' : opts.mode === 'RESTORE' ? 'Restore' : 'Debloat'
  if (opts.dryRun) prefix = `DryRun_${prefix}`
  const outName = `${prefix}_${opts.dir.replaceAll('/', '_')}_${opts.compatMode}.zip`

  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = outName
  a.click()
  return outName
}
