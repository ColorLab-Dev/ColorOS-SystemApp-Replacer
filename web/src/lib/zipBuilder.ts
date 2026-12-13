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
  packageName: string
  minSdk: number | null
}

export interface ImportedZipMeta {
  target_dir: string
  dest_dir: string
  target_apk: string
  pkg_name: string
  new_pkg_name: string
  compat_mode: string
}

export function isSafeToken(str: string): boolean {
  return /^[A-Za-z0-9._/-]+$/.test(str) && !str.includes('..')
}

export function encodePlfsXor9e(pkg: string): { hex: string; octal: string } {
  if (!pkg) return { hex: '', octal: '' }
  const bytes = new TextEncoder().encode(pkg)
  let hex = ''
  let octal = ''
  for (let i = 0; i < bytes.length; i++) {
    const x = bytes[i] ^ 0x9e
    hex += x.toString(16).padStart(2, '0')
    octal += '\\' + x.toString(8).padStart(3, '0')
  }
  return { hex, octal }
}

async function computeSha256(bytes: Uint8Array): Promise<string> {
  if (!window.crypto?.subtle) return 'NONE'
  const buf = await crypto.subtle.digest('SHA-256', bytes.slice().buffer)
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

const APK_SIG_MAGIC = [65, 80, 75, 32, 83, 105, 103, 32, 66, 108, 111, 99, 107, 32, 52, 50] // "APK Sig Block 42"

function matchesMagicAt(bytes: Uint8Array, pos: number): boolean {
  if (pos < 0 || pos + APK_SIG_MAGIC.length > bytes.length) return false
  for (let j = 0; j < APK_SIG_MAGIC.length; j++) {
    if (bytes[pos + j] !== APK_SIG_MAGIC[j]) return false
  }
  return true
}

function readUint64LE(view: DataView, offset: number): number {
  const lo = view.getUint32(offset, true)
  const hi = view.getUint32(offset + 4, true)
  return lo + hi * 0x100000000
}

interface ZipCentralDirInfo {
  cdOffset: number
  cdSize: number
  entryNames: string[]
}

function readZipCentralDirectory(bytes: Uint8Array): ZipCentralDirInfo | null {
  if (bytes.length < 22) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const minEocd = Math.max(0, bytes.length - 65557)

  let eocdPos = -1
  for (let i = bytes.length - 22; i >= minEocd; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      const commentLen = view.getUint16(i + 20, true)
      if (i + 22 + commentLen === bytes.length) {
        eocdPos = i
        break
      }
    }
  }
  if (eocdPos < 0) return null

  const cdSize = view.getUint32(eocdPos + 12, true)
  const cdOffset = view.getUint32(eocdPos + 16, true)
  if (cdOffset === 0xffffffff || cdOffset + cdSize > bytes.length) return null

  const dec = new TextDecoder()
  const entryNames: string[] = []
  let pos = cdOffset
  const end = cdOffset + cdSize

  while (pos + 46 <= end) {
    if (
      bytes[pos] !== 0x50 ||
      bytes[pos + 1] !== 0x4b ||
      bytes[pos + 2] !== 0x01 ||
      bytes[pos + 3] !== 0x02
    ) {
      break
    }
    const nameLen = view.getUint16(pos + 28, true)
    const extraLen = view.getUint16(pos + 30, true)
    const commentLen = view.getUint16(pos + 32, true)
    if (pos + 46 + nameLen > end) break
    entryNames.push(dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen)))
    pos += 46 + nameLen + extraLen + commentLen
  }

  return { cdOffset, cdSize, entryNames }
}

function detectApkSigBlock(bytes: Uint8Array, cdOffset: number | null): { hasV2: boolean; hasV3: boolean; hasBlock: boolean } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  const inspectBlockEndingAt = (endOffset: number) => {
    let hasV2 = false
    let hasV3 = false
    let parsedPairs = false
    if (endOffset >= 32) {
      const blockSize = readUint64LE(view, endOffset - 24)
      const pairsStart = endOffset - blockSize
      const pairsEnd = endOffset - 24
      if (pairsStart >= 8 && pairsStart < pairsEnd && readUint64LE(view, pairsStart - 8) === blockSize) {
        parsedPairs = true
        let p = pairsStart
        while (p + 12 <= pairsEnd) {
          const pairLen = readUint64LE(view, p)
          if (pairLen < 4 || p + 8 + pairLen > pairsEnd) break
          const id = view.getUint32(p + 8, true)
          if (id === 0x7109871a) hasV2 = true
          if (id === 0xf05368c0 || id === 0x1b93ad61) hasV3 = true
          p += 8 + pairLen
        }
      }
    }
    return { hasV2, hasV3, hasBlock: !parsedPairs }
  }

  if (cdOffset !== null && matchesMagicAt(bytes, cdOffset - 16)) {
    return inspectBlockEndingAt(cdOffset)
  }

  const scanLimit = cdOffset !== null ? Math.min(bytes.length, cdOffset + 64) : bytes.length
  for (let i = scanLimit - APK_SIG_MAGIC.length; i >= 0; i--) {
    if (bytes[i] === 65 && matchesMagicAt(bytes, i)) {
      return inspectBlockEndingAt(i + 16)
    }
  }

  return { hasV2: false, hasV3: false, hasBlock: false }
}

function parseAndroidManifest(buf: Uint8Array): { packageName: string; minSdk: number | null } {
  const result: { packageName: string; minSdk: number | null } = { packageName: '', minSdk: null }
  if (buf.length < 16) return result
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  if (view.getUint16(0, true) !== 0x0003) return result

  const utf8Dec = new TextDecoder('utf-8')
  const utf16Dec = new TextDecoder('utf-16le')
  const strings: string[] = []
  const resIds: number[] = []

  let offset = view.getUint16(2, true)
  while (offset + 8 <= buf.length) {
    const chunkType = view.getUint16(offset, true)
    const headerSize = view.getUint16(offset + 2, true)
    const chunkSize = view.getUint32(offset + 4, true)
    if (chunkSize < 8 || offset + chunkSize > buf.length) break

    if (chunkType === 0x0001 && headerSize >= 28 && offset + 28 <= buf.length) {
      const stringCount = view.getUint32(offset + 8, true)
      const flags = view.getUint32(offset + 16, true)
      const stringsStart = view.getUint32(offset + 20, true)
      const isUtf8 = (flags & (1 << 8)) !== 0
      const offsetsBase = offset + headerSize
      const dataBase = offset + stringsStart

      for (let i = 0; i < stringCount; i++) {
        if (offsetsBase + i * 4 + 4 > offset + chunkSize) break
        let pos = dataBase + view.getUint32(offsetsBase + i * 4, true)
        if (pos >= offset + chunkSize) {
          strings.push('')
          continue
        }
        if (isUtf8) {
          const c1 = buf[pos++]
          if (c1 & 0x80) pos++
          let byteLen = buf[pos++]
          if (byteLen & 0x80) {
            byteLen = ((byteLen & 0x7f) << 8) | buf[pos++]
          }
          strings.push(pos + byteLen <= offset + chunkSize ? utf8Dec.decode(buf.subarray(pos, pos + byteLen)) : '')
        } else {
          let charLen = view.getUint16(pos, true)
          pos += 2
          if (charLen & 0x8000) {
            charLen = ((charLen & 0x7fff) << 16) | view.getUint16(pos, true)
            pos += 2
          }
          const byteLen = charLen * 2
          strings.push(pos + byteLen <= offset + chunkSize ? utf16Dec.decode(buf.subarray(pos, pos + byteLen)) : '')
        }
      }
    } else if (chunkType === 0x0180) {
      const count = Math.floor((chunkSize - headerSize) / 4)
      for (let i = 0; i < count; i++) {
        resIds.push(view.getUint32(offset + headerSize + i * 4, true))
      }
    } else if (chunkType === 0x0102 && offset + headerSize + 20 <= offset + chunkSize) {
      const extStart = offset + headerSize
      const nameIdx = view.getInt32(extStart + 4, true)
      const attrStart = view.getUint16(extStart + 8, true)
      const attrSize = view.getUint16(extStart + 10, true)
      const attrCount = view.getUint16(extStart + 12, true)
      const tagName = nameIdx >= 0 && nameIdx < strings.length ? strings[nameIdx] : ''

      if (tagName === 'manifest' || tagName === 'uses-sdk') {
        const attrsBase = extStart + attrStart
        for (let i = 0; i < attrCount; i++) {
          const a = attrsBase + i * attrSize
          if (a + 20 > offset + chunkSize) break
          const aNameIdx = view.getInt32(a + 4, true)
          const aName = aNameIdx >= 0 && aNameIdx < strings.length ? strings[aNameIdx] : ''
          const aResId = aNameIdx >= 0 && aNameIdx < resIds.length ? resIds[aNameIdx] : 0
          const rawValIdx = view.getInt32(a + 8, true)
          const dataType = buf[a + 15]
          const data = view.getUint32(a + 16, true)

          if (tagName === 'manifest' && aName === 'package' && !result.packageName) {
            if (dataType === 0x03 && data < strings.length) {
              result.packageName = strings[data]
            } else if (rawValIdx >= 0 && rawValIdx < strings.length) {
              result.packageName = strings[rawValIdx]
            }
          } else if (tagName === 'uses-sdk' && (aName === 'minSdkVersion' || aResId === 0x0101020c) && result.minSdk === null) {
            if (dataType === 0x10 || dataType === 0x11) {
              result.minSdk = data
            } else if (dataType === 0x03 && data < strings.length) {
              const parsed = parseInt(strings[data], 10)
              if (!Number.isNaN(parsed)) result.minSdk = parsed
            }
          }
        }
      }
      if (result.packageName && result.minSdk !== null) break
    }

    offset += chunkSize
  }

  return result
}

export async function inspectApkFile(file: File): Promise<InspectedApk> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const cd = readZipCentralDirectory(bytes)

  const manifestOnly = unzipSync(bytes, {
    filter: f => f.name === 'AndroidManifest.xml'
  })

  let names: string[]
  if (cd && cd.entryNames.length > 0) {
    names = cd.entryNames
  } else {
    const entries = unzipSync(bytes, {
      filter: f => f.name === 'AndroidManifest.xml' || f.name.startsWith('META-INF/')
    })
    names = Object.keys(entries)
  }

  if (!names.includes('AndroidManifest.xml') || !manifestOnly['AndroidManifest.xml']) {
    throw new Error('Missing AndroidManifest.xml — not a valid APK.')
  }

  const manifestMeta = parseAndroidManifest(manifestOnly['AndroidManifest.xml'])

  const abi = names.some(n => n.startsWith('lib/arm64-v8a/'))
    ? 'arm64-v8a'
    : names.some(n => n.startsWith('lib/armeabi-v7a/'))
      ? 'armeabi-v7a'
      : names.some(n => n.startsWith('lib/x86_64/'))
        ? 'x86_64'
        : names.some(n => n.startsWith('lib/x86/'))
          ? 'x86'
          : 'Universal'

  const hasV1 = names.some(n => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(n))
  const sig = detectApkSigBlock(bytes, cd ? cd.cdOffset : null)

  const schemes: string[] = []
  if (hasV1) schemes.push('v1')
  if (sig.hasV2) schemes.push('v2')
  if (sig.hasV3) schemes.push('v3')
  if (!sig.hasV2 && !sig.hasV3 && sig.hasBlock) schemes.push('v2/v3')

  const sigText = schemes.length > 0 ? `${schemes.join('+')} Signed` : 'UNSIGNED!'
  const sha256 = await computeSha256(bytes)

  return {
    bytes,
    name: file.name,
    sizeMb: (bytes.length / (1024 * 1024)).toFixed(2),
    abi,
    sigText,
    isUnsigned: schemes.length === 0,
    sha256,
    packageName: manifestMeta.packageName,
    minSdk: manifestMeta.minSdk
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
        dest_dir: parsed.dest_dir || '',
        target_apk: parsed.target_apk || 'AUTO',
        pkg_name: parsed.pkg_name || '',
        new_pkg_name: parsed.new_pkg_name || '',
        compat_mode: parsed.compat_mode || 'CPH2015_STRICT'
      }
    }
  }

  if (entries['META-INF/com/google/android/update-binary']) {
    const script = dec.decode(entries['META-INF/com/google/android/update-binary'])
    const mDir = script.match(/^TARGET_DIR="([^"]+)"/m)
    const mDest = script.match(/^DEST_DIR="([^"]*)"/m)
    const mApk = script.match(/^TARGET_APK="([^"]*)"/m)
    const mPkg = script.match(/^PKG_NAME="([^"]*)"/m)
    const mNewPkg = script.match(/^NEW_PKG_NAME="([^"]*)"/m)
    const mCmp = script.match(/^COMPAT_MODE="([^"]+)"/m)
    if (mDir) {
      return {
        target_dir: mDir[1],
        dest_dir: mDest ? mDest[1] : '',
        target_apk: mApk ? mApk[1] : 'AUTO',
        pkg_name: mPkg ? mPkg[1] : '',
        new_pkg_name: mNewPkg ? mNewPkg[1] : '',
        compat_mode: mCmp ? mCmp[1] : 'CPH2015_STRICT'
      }
    }
  }

  throw new Error('Not a recognized ColorOS Replacer ZIP.')
}

export interface BuildZipParams {
  dir: string
  destDir?: string
  targetApk: string
  pkgName: string
  newPkgName?: string
  registerColorOs?: boolean
  compatMode: CompatMode
  mode: ActionMode
  dryRun: boolean
  payloadBytes?: Uint8Array | null
  sha256?: string
}

export async function buildRecoveryZip(opts: BuildZipParams): Promise<string> {
  const res = await fetch('./update-binary.template')
  if (!res.ok) throw new Error('Could not load local update-binary.template')
  const destDir = (opts.destDir || '').trim()
  const newPkg = (opts.newPkgName || '').trim()
  const regColorOs = opts.registerColorOs && newPkg ? '1' : '0'
  const plfs = regColorOs === '1' ? encodePlfsXor9e(newPkg) : { hex: '', octal: '' }

  let tpl = await res.text()
  tpl = tpl
    .replaceAll('__TARGET_DIR__', opts.dir)
    .replaceAll('__DEST_DIR__', destDir)
    .replaceAll('__TARGET_APK__', opts.targetApk)
    .replaceAll('__PKG_NAME__', opts.pkgName)
    .replaceAll('__NEW_PKG_NAME__', newPkg)
    .replaceAll('__REGISTER_COLOROS__', regColorOs)
    .replaceAll('__PLFS_HEX__', plfs.hex)
    .replaceAll('__PLFS_OCTAL__', plfs.octal)
    .replaceAll('__COMPAT_MODE__', opts.compatMode)
    .replaceAll('__ACTION_MODE__', opts.mode)
    .replaceAll('__DRY_RUN__', opts.dryRun ? '1' : '0')
    .replaceAll('__EXPECTED_SHA256__', opts.sha256 || 'NONE')

  const metaJson = JSON.stringify({
    target_dir: opts.dir,
    dest_dir: destDir,
    target_apk: opts.targetApk,
    pkg_name: opts.pkgName,
    new_pkg_name: newPkg,
    register_coloros: regColorOs,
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
  const labelDir = (opts.mode === 'REPLACE' && destDir ? destDir : opts.dir).replaceAll('/', '_')
  const outName = `${prefix}_${labelDir}_${opts.compatMode}.zip`

  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = outName
  a.click()
  return outName
}
