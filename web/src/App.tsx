import { useCallback, useEffect, useRef, useState } from 'react'
import { FluidBackdrop } from './components/liquid-glass/FluidBackdrop'
import { GlassAccordion } from './components/liquid-glass/GlassAccordion'
import { GlassActionButton } from './components/liquid-glass/GlassActionButton'
import { GlassCheckbox } from './components/liquid-glass/GlassCheckbox'
import { GlassMenu, type MenuEntry } from './components/liquid-glass/GlassMenu'
import { GlassSelect } from './components/liquid-glass/GlassSelect'
import { GlassSurface } from './components/liquid-glass/GlassSurface'
import { GlassTabs } from './components/liquid-glass/GlassTabs'
import { GlassToaster, type ToastMessage } from './components/liquid-glass/GlassToaster'
import {
  buildRecoveryZip,
  importReplacerZip,
  inspectApkFile,
  isSafeToken,
  type ActionMode,
  type CompatMode,
  type InspectedApk,
  type PresetItem
} from './lib/zipBuilder'

const FALLBACK_PRESETS: PresetItem[] = [
  { value: 'custom', label: 'Custom Folder…', sub: 'Any app/ or priv-app/', apk: 'AUTO', pkg: '', risk: 'caution', note: 'Verify exact path via adb shell ls /system/app.' },
  { value: 'app/LatinImeGoogle', label: 'app/LatinImeGoogle', sub: 'Keyboard (Gboard)', apk: 'LatinImeGoogle.apk', pkg: 'com.google.android.inputmethod.latin', risk: 'safe', note: 'Safe to replace with any signed keyboard APK.' },
  { value: 'app/OppoBrowser', label: 'app/OppoBrowser', sub: 'ColorOS Browser', apk: 'OppoBrowser.apk', pkg: 'com.heytap.browser', risk: 'safe', note: 'Safe to replace or debloat.' },
  { value: 'app/Calculator2', label: 'app/Calculator2', sub: 'ColorOS Calculator', apk: 'Calculator2.apk', pkg: 'com.coloros.calculator', risk: 'safe', note: 'Standalone utility app.' },
  { value: 'priv-app/OppoMusic', label: 'priv-app/OppoMusic', sub: 'ColorOS Music', apk: 'OppoMusic.apk', pkg: 'com.oppo.music', risk: 'caution', note: 'Lives in priv-app/. Keep a Rollback ZIP ready.' }
]

const COMPAT_OPTIONS = [
  { value: 'CPH2015_STRICT', label: 'CPH2015_STRICT', sub: 'Oppo A31 · OP4C7D · SDK 28 only' },
  { value: 'COLOROS_MULTI_OS', label: 'COLOROS_MULTI_OS', sub: 'ColorOS / Oppo / Realme · SDK 28+ RW' }
]

const GUARDS = [
  { title: 'ColorOS pl.fs (XOR 0x9E) & system_app_name Registration', text: 'Automatically reads the replacement APK package name from AndroidManifest.xml and appends it to /system/etc/security/pl.fs (XOR 0x9E encoded) and /system/etc/system_app_name so ColorOS accepts the new system app at boot.' },
  { title: 'Protected STOCK_ORIGINAL Backup & Rename Rollback', text: 'Automatically backs up the replaced app folder, pl.fs, system_app_name, and rename metadata to /sdcard/Download/sysapp_backup/STOCK_ORIGINAL/ before editing /system—no manual stock APK required to roll back.' },
  { title: 'SHA-256, Manifest & v1/v2/v3 Signature Verification', text: 'Inspects AndroidManifest.xml (package + minSdk), checks v1/v2/v3 signing blocks via ZIP EOCD/Central Directory, and verifies SHA-256 inside recovery before writing.' },
  { title: 'Dry-Run Pre-Flight & Dual-Source Rollback', text: 'Test device guards, /system RW mount, and free space without writing, and restore either from the automatic /sdcard backup or an optional bundled stock APK.' }
]

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const s = localStorage.getItem('cos_theme')
      return s === 'light' ? 'light' : 'dark'
    } catch { return 'dark' }
  })
  const [fluidRunning, setFluidRunning] = useState(true)
  const [presets, setPresets] = useState<PresetItem[]>(FALLBACK_PRESETS)

  const [mode, setMode] = useState<ActionMode>('REPLACE')
  const [selectedTarget, setSelectedTarget] = useState('app/LatinImeGoogle')
  const [customDir, setCustomDir] = useState('')
  const [renameTarget, setRenameTarget] = useState(false)
  const [destDir, setDestDir] = useState('')
  const [autoApk, setAutoApk] = useState(false)
  const [targetApk, setTargetApk] = useState('LatinImeGoogle.apk')
  const [registerColorOs, setRegisterColorOs] = useState(true)
  const [newPkgName, setNewPkgName] = useState('')
  const [wipeData, setWipeData] = useState(false)
  const [pkgName, setPkgName] = useState('')
  const [dryRun, setDryRun] = useState(false)
  const [compatMode, setCompatMode] = useState<CompatMode>('CPH2015_STRICT')

  const [replaceApk, setReplaceApk] = useState<InspectedApk | null>(null)
  const [stockApk, setStockApk] = useState<InspectedApk | null>(null)
  const [importedZipInfo, setImportedZipInfo] = useState<{ name: string; origDir: string; currentDir: string; currentPkg: string; guard: string } | null>(null)

  const [errors, setErrors] = useState<Record<string, string>>({})
  const [shakeKey, setShakeKey] = useState(0)
  const [buildStatus, setBuildStatus] = useState<'idle' | 'pending' | 'success'>('idle')
  const [lastBuiltZip, setLastBuiltZip] = useState<string | null>(null)
  const [toasts, setToasts] = useState<ToastMessage[]>([])

  const replaceInputRef = useRef<HTMLInputElement>(null)
  const stockInputRef = useRef<HTMLInputElement>(null)
  const importZipRef = useRef<HTMLInputElement>(null)

  const pushToast = useCallback((title: string, desc: string) => {
    const id = Date.now() + Math.random()
    setToasts(prev => [{ id, title, desc }, ...prev].slice(0, 4))
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4400)
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try { localStorage.setItem('cos_theme', theme) } catch {}
  }, [theme])

  useEffect(() => {
    fetch('./presets.json')
      .then(r => (r.ok ? r.json() : null))
      .then((list: PresetItem[] | null) => {
        if (Array.isArray(list) && list.length) {
          const customItems = list.filter(item => item.value === 'custom')
          const otherItems = list.filter(item => item.value !== 'custom')
          setPresets([...customItems, ...otherItems])
        }
      })
      .catch(() => {})
  }, [])

  const resolvedDir = selectedTarget === 'custom' ? customDir.trim() : selectedTarget
  const resolvedDestDir = renameTarget && destDir.trim() ? destDir.trim() : ''
  const effectiveInstallDir = resolvedDestDir || resolvedDir
  const currentPreset = presets.find(p => p.value === selectedTarget)
  const isCaution = effectiveInstallDir.startsWith('priv-app/') || currentPreset?.risk === 'caution'
  const riskNote = effectiveInstallDir.startsWith('priv-app/')
    ? 'priv-app/ target detected. Android 9 enforces /system/etc/permissions/privapp-permissions-*.xml; keep a Rollback ZIP ready.'
    : currentPreset?.note || 'Verify target path before flashing.'

  const handleModeChange = (next: ActionMode) => {
    setMode(next)
    setBuildStatus('idle')
    setLastBuiltZip(null)
    setErrors({})
    if (next === 'RESTORE') {
      setAutoApk(true)
      setTargetApk('AUTO')
    }
  }

  const handleTargetChange = (val: string) => {
    setSelectedTarget(val)
    const obj = presets.find(p => p.value === val)
    if (mode === 'REPLACE' && !renameTarget) {
      if (val === 'custom') {
        setAutoApk(true)
        setTargetApk('AUTO')
      } else {
        setAutoApk(false)
        setTargetApk(obj?.apk || 'AUTO')
      }
    } else if (mode === 'RESTORE') {
      setAutoApk(true)
      setTargetApk('AUTO')
    }
    if (wipeData && mode !== 'RESTORE') setPkgName(obj?.pkg || '')
    setErrors(e => ({ ...e, customDir: '', targetApk: '' }))
  }

  const handleRenameToggle = (checked: boolean) => {
    setRenameTarget(checked)
    setErrors(e => ({ ...e, destDir: '', targetApk: '' }))
    if (mode === 'RESTORE') return
    if (checked) {
      const folder = destDir.trim().split('/').filter(Boolean).pop()
      setAutoApk(false)
      setTargetApk(folder ? `${folder}.apk` : '')
    } else if (selectedTarget === 'custom') {
      setAutoApk(true)
      setTargetApk('AUTO')
    } else {
      setAutoApk(false)
      setTargetApk(currentPreset?.apk || 'AUTO')
    }
  }

  const handleDestDirChange = (val: string) => {
    setDestDir(val)
    if (mode === 'REPLACE' && !autoApk) {
      const folder = val.trim().split('/').filter(Boolean).pop()
      setTargetApk(folder ? `${folder}.apk` : '')
    }
    setErrors(x => ({ ...x, destDir: '', targetApk: '' }))
  }

  const handleAutoApkToggle = (checked: boolean) => {
    setAutoApk(checked)
    if (checked) {
      setTargetApk('AUTO')
    } else if (mode === 'REPLACE' && renameTarget) {
      const folder = destDir.trim().split('/').filter(Boolean).pop()
      setTargetApk(folder ? `${folder}.apk` : '')
    } else {
      setTargetApk(currentPreset && currentPreset.value !== 'custom' ? currentPreset.apk : '')
    }
    setErrors(e => ({ ...e, targetApk: '' }))
  }

  const handleWipeToggle = (checked: boolean) => {
    setWipeData(checked)
    if (checked && !pkgName) {
      if (mode === 'RESTORE') {
        setPkgName(importedZipInfo?.currentPkg || '')
      } else if (currentPreset?.pkg) {
        setPkgName(currentPreset.pkg)
      }
    }
    if (!checked) setPkgName('')
  }

  const handleApkDrop = async (file: File | undefined, isStock: boolean) => {
    if (!file) return
    try {
      const info = await inspectApkFile(file)
      if (isStock) {
        setStockApk(info)
        setErrors(e => ({ ...e, stockApk: '' }))
      } else {
        setReplaceApk(info)
        if (info.packageName) setNewPkgName(info.packageName)
        setErrors(e => ({ ...e, replaceApk: '', newPkgName: '' }))
      }
      if (info.isUnsigned) {
        pushToast('Unsigned APK Warning', 'Android will reject unsigned system APKs. Sign it first.')
      } else if (compatMode === 'CPH2015_STRICT' && info.minSdk !== null && info.minSdk > 28) {
        pushToast('SDK Incompatible Warning', `APK requires Android SDK ${info.minSdk}, but CPH2015 is SDK 28 (Android 9).`)
      } else {
        const pkgTag = info.packageName ? ` · ${info.packageName}` : ''
        pushToast(isStock ? 'Stock APK Verified' : 'APK Verified', `${info.name} (${info.sizeMb} MB · ${info.abi} · ${info.sigText}${pkgTag})`)
      }
    } catch (err: any) {
      if (isStock) {
        setStockApk(null)
        setErrors(e => ({ ...e, stockApk: err.message }))
      } else {
        setReplaceApk(null)
        setErrors(e => ({ ...e, replaceApk: err.message }))
      }
      pushToast('Invalid APK', err.message)
    }
  }

  const handleImportReplaceZip = async (file: File | undefined) => {
    if (!file) return
    try {
      const meta = await importReplacerZip(file)
      const wasRenamed = Boolean(meta.dest_dir && meta.dest_dir !== meta.target_dir)
      const currentOnPhone = wasRenamed ? meta.dest_dir : meta.target_dir

      const preset = presets.find(p => p.value === meta.target_dir)
      if (preset) {
        setSelectedTarget(preset.value)
      } else {
        setSelectedTarget('custom')
        setCustomDir(meta.target_dir)
      }

      if (wasRenamed) {
        setRenameTarget(true)
        setDestDir(meta.dest_dir)
        setAutoApk(true)
        setTargetApk('AUTO')
      } else {
        setRenameTarget(false)
        setDestDir('')
        setAutoApk(meta.target_apk === 'AUTO' || !meta.target_apk)
        setTargetApk(meta.target_apk || 'AUTO')
      }

      setWipeData(false)
      setPkgName('')

      if (meta.compat_mode === 'CPH2015_STRICT' || meta.compat_mode === 'COLOROS_MULTI_OS') {
        setCompatMode(meta.compat_mode)
      }

      setImportedZipInfo({
        name: file.name,
        origDir: meta.target_dir,
        currentDir: currentOnPhone,
        currentPkg: meta.new_pkg_name || '',
        guard: meta.compat_mode
      })

      pushToast(
        'ZIP Imported',
        wasRenamed
          ? `Will remove current ${currentOnPhone} and restore ${meta.target_dir}`
          : `Configured rollback to restore ${meta.target_dir}`
      )
    } catch (err: any) {
      setImportedZipInfo(null)
      pushToast('Import Failed', err.message)
    }
  }

  const resetForm = () => {
    setSelectedTarget('app/LatinImeGoogle')
    setCustomDir('')
    setRenameTarget(false)
    setDestDir('')
    setAutoApk(mode === 'RESTORE')
    setTargetApk(mode === 'RESTORE' ? 'AUTO' : 'LatinImeGoogle.apk')
    setRegisterColorOs(true)
    setNewPkgName('')
    setWipeData(false)
    setPkgName('')
    setDryRun(false)
    setCompatMode('CPH2015_STRICT')
    setReplaceApk(null)
    setStockApk(null)
    setImportedZipInfo(null)
    setErrors({})
    setBuildStatus('idle')
    setLastBuiltZip(null)
    if (replaceInputRef.current) replaceInputRef.current.value = ''
    if (stockInputRef.current) stockInputRef.current.value = ''
    if (importZipRef.current) importZipRef.current.value = ''
    pushToast('Reset', 'Form cleared and ready.')
  }

  const copyCli = () => {
    const dir = resolvedDir || 'app/LatinImeGoogle'
    const apk = targetApk.trim() || 'AUTO'
    const pkg = wipeData ? pkgName.trim() : ''
    const dryFlag = dryRun ? ' --dry-run' : ''
    const renameFlag = resolvedDestDir ? ` --rename ${resolvedDestDir}` : ''
    const newPkgFlag = mode === 'REPLACE' && registerColorOs && newPkgName.trim() ? ` --new-pkg ${newPkgName.trim()}` : mode === 'REPLACE' && !registerColorOs ? ' --no-coloros-reg' : ''
    const outLabel = (mode === 'REPLACE' && resolvedDestDir ? resolvedDestDir : dir).replaceAll('/', '_')
    const cmd = mode === 'REPLACE'
      ? `./scripts/make_replacer_zip.sh ${dir} ${apk} ./replacement.apk ./Replace_${outLabel}.zip ${compatMode}${pkg ? ' ' + pkg : ''}${renameFlag}${newPkgFlag}${dryFlag}`
      : mode === 'RESTORE'
        ? `./scripts/make_replacer_zip.sh --restore ${dir} ${apk} ./Restore_${outLabel}.zip ${compatMode}${pkg ? ' ' + pkg : ''}${renameFlag}${dryFlag}`
        : `./scripts/make_replacer_zip.sh --debloat ${dir} ./Debloat_${outLabel}.zip ${compatMode}${pkg ? ' ' + pkg : ''}${dryFlag}`
    navigator.clipboard?.writeText(cmd).then(() => pushToast('CLI Copied', cmd)).catch(() => pushToast('CLI Command', cmd))
  }

  const handleBuild = async (): Promise<boolean> => {
    const nextErrs: Record<string, string> = {}
    const apkVal = mode === 'DEBLOAT' ? 'AUTO' : targetApk.trim() || 'AUTO'
    const pkgVal = wipeData ? pkgName.trim() : ''
    const regPkgVal = mode === 'REPLACE' && registerColorOs ? newPkgName.trim() : ''

    if ((!resolvedDir.startsWith('app/') && !resolvedDir.startsWith('priv-app/')) || !isSafeToken(resolvedDir)) {
      nextErrs.customDir = 'Target folder must start with app/ or priv-app/ (no spaces or ..).'
    }
    if (renameTarget) {
      if ((!destDir.trim().startsWith('app/') && !destDir.trim().startsWith('priv-app/')) || !isSafeToken(destDir.trim())) {
        nextErrs.destDir = 'Folder path must start with app/ or priv-app/ (e.g. app/CurrentFolderName).'
      }
    }
    if (mode !== 'DEBLOAT' && !isSafeToken(apkVal)) {
      nextErrs.targetApk = 'Enter a valid APK filename (or enable Auto-detect).'
    }
    if (pkgVal && !isSafeToken(pkgVal)) {
      nextErrs.pkgName = 'Invalid package name characters.'
    }
    if (mode === 'REPLACE' && registerColorOs && regPkgVal && !isSafeToken(regPkgVal)) {
      nextErrs.newPkgName = 'Invalid replacement package name.'
    }
    if (mode === 'REPLACE' && !replaceApk) {
      nextErrs.replaceApk = 'Select a valid .apk containing AndroidManifest.xml.'
    }

    if (Object.keys(nextErrs).length > 0) {
      setErrors(nextErrs)
      setShakeKey(k => k + 1)
      pushToast('Check inputs', 'Fix the highlighted fields first.')
      return false
    }

    setErrors({})
    setBuildStatus('pending')
    try {
      const outName = await buildRecoveryZip({
        dir: resolvedDir,
        destDir: resolvedDestDir,
        targetApk: apkVal,
        pkgName: pkgVal,
        newPkgName: regPkgVal,
        registerColorOs: mode === 'REPLACE' && registerColorOs,
        compatMode,
        mode,
        dryRun,
        payloadBytes: mode === 'REPLACE' ? replaceApk?.bytes : mode === 'RESTORE' ? stockApk?.bytes : null,
        sha256: mode === 'REPLACE' ? replaceApk?.sha256 : mode === 'RESTORE' ? stockApk?.sha256 : 'NONE'
      })
      setBuildStatus('success')
      setLastBuiltZip(outName)
      pushToast('Build Complete', `Downloaded ${outName}`)
      return true
    } catch (err: any) {
      setBuildStatus('idle')
      pushToast('Build Failed', err.message)
      return false
    }
  }

  const buildCompanionRollback = async () => {
    try {
      const outName = await buildRecoveryZip({
        dir: resolvedDir,
        destDir: resolvedDestDir,
        targetApk: 'AUTO',
        pkgName: '',
        compatMode,
        mode: 'RESTORE',
        dryRun: false
      })
      pushToast('Companion Rollback Built', `Downloaded ${outName}`)
    } catch (err: any) {
      pushToast('Rollback Build Failed', err.message)
    }
  }

  const menuItems: MenuEntry[] = [
    {
      id: 'cli',
      label: 'Copy CLI command',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="4 17 10 11 4 5" /><line x1="12" y1="19" x2="20" y2="19" /></svg>,
      onSelect: copyCli
    },
    {
      id: 'tpl',
      label: 'Download update-binary',
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>,
      onSelect: () => {
        const a = document.createElement('a')
        a.href = './update-binary.template'
        a.download = 'update-binary.template'
        a.click()
        pushToast('Template Downloaded', 'update-binary.template')
      }
    },
    {
      id: 'motion',
      label: fluidRunning ? 'Pause fluid backdrop' : 'Resume fluid backdrop',
      icon: fluidRunning
        ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" /></svg>
        : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="6 4 20 12 6 20 6 4" /></svg>,
      onSelect: () => {
        setFluidRunning(r => {
          const next = !r
          pushToast(next ? 'Backdrop Resumed' : 'Backdrop Paused', next ? 'Fluid animation running.' : 'Fluid animation frozen.')
          return next
        })
      }
    },
    { id: 'sep', separator: true },
    {
      id: 'reset',
      label: 'Reset form',
      destructive: true,
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>,
      onSelect: resetForm
    }
  ]

  const modeLabel = dryRun ? `${mode} [DRY-RUN TEST]` : mode
  const installApkPreview = targetApk.trim() === 'AUTO' && resolvedDestDir
    ? `${resolvedDestDir.split('/').pop()}.apk`
    : targetApk.trim() || 'AUTO'
  const currentRemoveDir = resolvedDestDir || resolvedDir || '<not set>'
  const summaryText = mode === 'REPLACE'
    ? `MODE   : ${modeLabel}\nREMOVE : /system/${resolvedDir || '<not set>'}\nINSTALL: /system/${effectiveInstallDir || '<not set>'}/${installApkPreview}\nCOLOROS: ${registerColorOs && newPkgName.trim() ? `Register ${newPkgName.trim()} in pl.fs (XOR 0x9E) + system_app_name` : 'Skip pl.fs edit'}\nBACKUP : Auto-saved to /sdcard/Download/sysapp_backup/STOCK_ORIGINAL/\nGUARD  : ${compatMode}`
    : mode === 'RESTORE'
      ? `MODE   : ${modeLabel}\nREMOVE : /system/${currentRemoveDir} (current on phone)\nRESTORE: /system/${resolvedDir || '<not set>'} (original before replacement)\nSOURCE : ${stockApk ? `Bundled Stock APK (${stockApk.name})` : `/sdcard/Download/sysapp_backup/STOCK_ORIGINAL/${(resolvedDir || '').split('/').pop()}`}\nGUARD  : ${compatMode}`
      : `MODE   : ${modeLabel} (Backup to STOCK_ORIGINAL + Remove)\nTARGET : /system/${resolvedDir || '<not set>'}\nGUARD  : ${compatMode}`

  const adbCommand = lastBuiltZip ? `adb push "${lastBuiltZip}" /sdcard/Download/ && adb reboot recovery` : ''

  return (
    <>
      <FluidBackdrop theme={theme} running={fluidRunning} />
      <GlassToaster toasts={toasts} onDismiss={id => setToasts(p => p.filter(t => t.id !== id))} />

      <div className="lg-app">
        <GlassSurface as="header" className="lg-toolbar">
          <div className="lg-toolbar-inner">
            <div className="lg-brand">
              <span className="lg-dot" />
              <span>ColorOS Replacer</span>
            </div>

            <GlassTabs
              value={mode}
              onValueChange={handleModeChange}
              options={[
                { value: 'REPLACE', label: 'Replace' },
                { value: 'RESTORE', label: 'Rollback' },
                { value: 'DEBLOAT', label: 'Debloat' }
              ]}
            />

            <div className="lg-tool-right">
              <button
                type="button"
                className="lg-icon-btn"
                aria-label="Toggle Dark/Light Mode"
                title="Switch Dark / Light Glass"
                onClick={() => {
                  const next = theme === 'dark' ? 'light' : 'dark'
                  setTheme(next)
                  pushToast(next === 'dark' ? 'Dark Mode' : 'Light Mode', `Switched to ${next} Liquid Glass.`)
                }}
              >
                {theme === 'dark' ? (
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="5" />
                    <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                  </svg>
                ) : (
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                  </svg>
                )}
              </button>
              <GlassMenu items={menuItems} />
            </div>
          </div>
        </GlassSurface>

        <GlassSurface as="main" className="lg-card" sheen>
          <div className="lg-card-head">
            <div>
              <h1>
                {mode === 'REPLACE' ? 'Replace System App' : mode === 'RESTORE' ? 'Build Rollback ZIP' : 'Safe Debloat System App'}
              </h1>
              <p>
                {mode === 'REPLACE' && <>Auto-backups replaced app to Download, registers package in ColorOS <code>pl.fs</code> (XOR 0x9E) &amp; <code>system_app_name</code>.</>}
                {mode === 'RESTORE' && <>Removes the current replacement folder and restores the original app from <code>STOCK_ORIGINAL</code> (or an optional bundled stock APK).</>}
                {mode === 'DEBLOAT' && <>Backs up the untouched stock app to <code>STOCK_ORIGINAL</code> before removing it.</>}
              </p>
            </div>
            <span className="lg-privacy-tag">100% Local · Zero Upload</span>
          </div>

          {mode === 'RESTORE' && (
            <div className="lg-field">
              <label className="lg-label">Auto-Configure from Previous Replace / Debloat ZIP (optional)</label>
              <div
                className="lg-drop"
                onClick={() => importZipRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); handleImportReplaceZip(e.dataTransfer.files[0]) }}
              >
                <div className="lg-drop-title">{importedZipInfo ? `Imported: ${importedZipInfo.name}` : 'Drop your Replace_*.zip or Debloat_*.zip here to auto-fill'}</div>
                <div className="lg-drop-sub">Reads meta.json / update-binary locally — fills current folder to remove &amp; original backup to restore</div>
              </div>
              <input ref={importZipRef} type="file" accept=".zip,application/zip" style={{ display: 'none' }} onChange={e => handleImportReplaceZip(e.target.files?.[0])} />
              {importedZipInfo && (
                <div className="lg-apk-pill">
                  <div className="lg-meta-row">
                    <span>Current on phone (remove): <strong>{importedZipInfo.currentDir}</strong></span>
                    <span>Original backup (restore): <strong>{importedZipInfo.origDir}</strong></span>
                    <span>Guard: <strong>{importedZipInfo.guard}</strong></span>
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === 'RESTORE' && renameTarget && (
            <div key={`dd-top-${shakeKey}`} className={`lg-field ${errors.destDir ? 'shake' : ''}`}>
              <label className="lg-label" htmlFor="destDir">Current Folder on Phone Now (After Replacement — Will Be Removed)</label>
              <div className="lg-input-shell">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2m-9 4v8m6-8v8M5 6l1 14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-14" /></svg>
                <input id="destDir" value={destDir} placeholder="app/CurrentInstalledFolder" onChange={e => handleDestDirChange(e.target.value)} />
              </div>
              {errors.destDir && <div className="lg-err-pill">{errors.destDir}</div>}
            </div>
          )}

          <GlassSelect
            label={mode === 'RESTORE' ? 'Original Folder to Restore (Before Replacement — From Backup)' : 'Existing System App Folder to Replace'}
            icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>}
            value={selectedTarget}
            options={presets.map(p => ({ value: p.value, label: p.label, sub: p.sub }))}
            onValueChange={handleTargetChange}
            footer={
              <div className={`lg-risk ${isCaution ? 'caution' : 'safe'}`}>
                <span className="lg-risk-badge">{isCaution ? 'Caution' : 'Safe'}</span>
                <span>{riskNote}</span>
              </div>
            }
          />

          {selectedTarget === 'custom' && (
            <div key={`cd-${shakeKey}`} className={`lg-field ${errors.customDir ? 'shake' : ''}`}>
              <label className="lg-label" htmlFor="customDir">
                {mode === 'RESTORE' ? 'Original Backup Folder Path (Before Replacement)' : 'Existing Folder Path'}
              </label>
              <div className="lg-input-shell">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 17l6-6-6-6M12 19h8" /></svg>
                <input id="customDir" value={customDir} placeholder={mode === 'RESTORE' ? 'app/OriginalBackupFolder' : 'app/ExistingFolder or priv-app/ExistingFolder'} onChange={e => { setCustomDir(e.target.value); setErrors(x => ({ ...x, customDir: '' })) }} />
              </div>
              {errors.customDir && <div className="lg-err-pill">{errors.customDir}</div>}
            </div>
          )}

          <div className="lg-check-row">
            {mode === 'REPLACE' && (
              <GlassCheckbox label="Rename folder & APK" checked={renameTarget} onChange={handleRenameToggle} />
            )}
            {mode === 'RESTORE' && (
              <GlassCheckbox label="Remove renamed current folder" checked={renameTarget} onChange={handleRenameToggle} />
            )}
            {mode === 'REPLACE' && !renameTarget && (
              <GlassCheckbox label="Auto-detect existing APK" checked={autoApk} onChange={handleAutoApkToggle} />
            )}
            {mode === 'REPLACE' && (
              <GlassCheckbox label="Register in ColorOS pl.fs" checked={registerColorOs} onChange={setRegisterColorOs} />
            )}
            <GlassCheckbox label={mode === 'RESTORE' ? 'Wipe replacement /data/data' : 'Wipe old /data/data'} checked={wipeData} shape="circle" onChange={handleWipeToggle} />
            <GlassCheckbox label="Dry-Run (test only)" checked={dryRun} onChange={setDryRun} />
          </div>

          {mode === 'REPLACE' && renameTarget && (
            <div key={`dd-${shakeKey}`} className={`lg-field ${errors.destDir ? 'shake' : ''}`}>
              <label className="lg-label" htmlFor="destDir">New Folder Path (Installs Here &amp; Removes Old Folder)</label>
              <div className="lg-input-shell">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                <input id="destDir" value={destDir} placeholder="app/NewFolderName" onChange={e => handleDestDirChange(e.target.value)} />
              </div>
              {errors.destDir && <div className="lg-err-pill">{errors.destDir}</div>}
            </div>
          )}

          {mode === 'REPLACE' && (
            <div key={`apk-${shakeKey}`} className={`lg-field ${errors.targetApk ? 'shake' : ''}`}>
              <label className="lg-label" htmlFor="targetApk">Installed APK Filename</label>
              <div className="lg-input-shell">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>
                <input id="targetApk" value={targetApk} placeholder="AppName.apk" disabled={!renameTarget && autoApk} onChange={e => { setTargetApk(e.target.value); setErrors(x => ({ ...x, targetApk: '' })) }} />
              </div>
              {errors.targetApk && <div className="lg-err-pill">{errors.targetApk}</div>}
            </div>
          )}

          {mode === 'REPLACE' && (
            <div key={`rf-${shakeKey}`} className={`lg-field ${errors.replaceApk ? 'shake' : ''}`}>
              <label className="lg-label">Replacement APK File</label>
              <div
                className="lg-drop"
                onClick={() => replaceInputRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); handleApkDrop(e.dataTransfer.files[0], false) }}
              >
                <div className="lg-drop-title">{replaceApk ? replaceApk.name : 'Tap to choose replacement .apk or drag & drop'}</div>
                <div className="lg-drop-sub">Reads Package Name, minSdk, Signature (v1/v2/v3), ABI &amp; SHA-256 locally</div>
              </div>
              <input ref={replaceInputRef} type="file" accept=".apk,application/vnd.android.package-archive" style={{ display: 'none' }} onChange={e => handleApkDrop(e.target.files?.[0], false)} />
              {replaceApk && (
                <div className="lg-apk-pill">
                  <div className="lg-meta-row">
                    <span>Valid APK · <strong>{replaceApk.sizeMb} MB</strong></span>
                    <span>ABI: <strong>{replaceApk.abi}</strong></span>
                    <span className={replaceApk.isUnsigned ? 'lg-warn-inline' : ''}>{replaceApk.sigText}</span>
                    {replaceApk.minSdk !== null && (
                      <span className={compatMode === 'CPH2015_STRICT' && replaceApk.minSdk > 28 ? 'lg-warn-inline' : ''}>
                        minSdk: <strong>{replaceApk.minSdk}</strong>
                      </span>
                    )}
                  </div>
                  {replaceApk.packageName && <div className="lg-hash">Package: {replaceApk.packageName}</div>}
                  <div className="lg-hash">SHA-256: {replaceApk.sha256}</div>
                </div>
              )}
              {errors.replaceApk && <div className="lg-err-pill">{errors.replaceApk}</div>}
            </div>
          )}

          {mode === 'REPLACE' && registerColorOs && (
            <div key={`npkg-${shakeKey}`} className={`lg-field ${errors.newPkgName ? 'shake' : ''}`}>
              <label className="lg-label" htmlFor="newPkgName">New Package Name for ColorOS pl.fs &amp; system_app_name (Auto-filled from APK)</label>
              <div className="lg-input-shell">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                <input id="newPkgName" value={newPkgName} placeholder="com.example.newapp" onChange={e => { setNewPkgName(e.target.value); setErrors(x => ({ ...x, newPkgName: '' })) }} />
              </div>
              {errors.newPkgName && <div className="lg-err-pill">{errors.newPkgName}</div>}
            </div>
          )}

          {wipeData && (
            <div key={`pkg-${shakeKey}`} className={`lg-field ${errors.pkgName ? 'shake' : ''}`}>
              <label className="lg-label" htmlFor="pkgName">
                {mode === 'RESTORE' ? 'Replacement Package Name to Wipe (/data/data)' : 'Old Package Name to Wipe (/data/data)'}
              </label>
              <div className="lg-input-shell">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2m-9 4v8m6-8v8M5 6l1 14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-14" /></svg>
                <input id="pkgName" value={pkgName} placeholder={mode === 'RESTORE' ? 'com.example.replacementapp' : 'com.example.oldapp'} onChange={e => { setPkgName(e.target.value); setErrors(x => ({ ...x, pkgName: '' })) }} />
              </div>
              {errors.pkgName && <div className="lg-err-pill">{errors.pkgName}</div>}
            </div>
          )}

          {mode === 'RESTORE' && (
            <div key={`sf-${shakeKey}`} className={`lg-field ${errors.stockApk ? 'shake' : ''}`}>
              <label className="lg-label">Stock / Original APK File (Optional Fallback)</label>
              <div
                className="lg-drop"
                onClick={() => stockInputRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); handleApkDrop(e.dataTransfer.files[0], true) }}
              >
                <div className="lg-drop-title">{stockApk ? `Stock APK: ${stockApk.name}` : 'Optional: Attach original stock .apk if /sdcard backup is missing'}</div>
                <div className="lg-drop-sub">Leave empty to auto-restore from /sdcard/Download/sysapp_backup/STOCK_ORIGINAL/</div>
              </div>
              <input ref={stockInputRef} type="file" accept=".apk,application/vnd.android.package-archive" style={{ display: 'none' }} onChange={e => handleApkDrop(e.target.files?.[0], true)} />
              {stockApk && (
                <div className="lg-apk-pill">
                  <div className="lg-meta-row">
                    <span>Valid APK · <strong>{stockApk.sizeMb} MB</strong></span>
                    <span>ABI: <strong>{stockApk.abi}</strong></span>
                    <span className={stockApk.isUnsigned ? 'lg-warn-inline' : ''}>{stockApk.sigText}</span>
                  </div>
                  {stockApk.packageName && <div className="lg-hash">Package: {stockApk.packageName}</div>}
                  <div className="lg-hash">SHA-256: {stockApk.sha256}</div>
                </div>
              )}
              {errors.stockApk && <div className="lg-err-pill">{errors.stockApk}</div>}
            </div>
          )}

          {mode === 'RESTORE' && stockApk && (
            <div key={`apk-restore-${shakeKey}`} className={`lg-field ${errors.targetApk ? 'shake' : ''}`}>
              <label className="lg-label" htmlFor="targetApk">Restored APK Filename (for Bundled Stock APK)</label>
              <div className="lg-input-shell">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>
                <input id="targetApk" value={targetApk} placeholder="AUTO" onChange={e => { setTargetApk(e.target.value); setErrors(x => ({ ...x, targetApk: '' })) }} />
              </div>
              {errors.targetApk && <div className="lg-err-pill">{errors.targetApk}</div>}
            </div>
          )}

          <GlassSelect
            label="Compatibility & Abort Guard Mode"
            icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>}
            value={compatMode}
            options={COMPAT_OPTIONS}
            onValueChange={v => setCompatMode(v as CompatMode)}
          />

          <div className="lg-summary">{summaryText}</div>

          <div className="lg-action-row">
            <GlassActionButton
              label={mode === 'REPLACE' ? 'Build Replacement ZIP' : mode === 'RESTORE' ? 'Build Rollback ZIP' : 'Build Safe Debloat ZIP'}
              pendingLabel="Packaging ZIP…"
              successLabel="ZIP Downloaded"
              variant={mode === 'DEBLOAT' ? 'danger' : 'primary'}
              status={buildStatus}
              onAction={handleBuild}
            />
            <button type="button" className="lg-reset-link" onClick={resetForm}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
              Start over
            </button>
          </div>

          {lastBuiltZip && (
            <div className="lg-post-build">
              <div className="lg-post-head">
                <span>Built: {lastBuiltZip}</span>
                {(mode === 'REPLACE' || mode === 'DEBLOAT') && (
                  <button type="button" className="lg-mini-btn" onClick={buildCompanionRollback}>+ Download Matching Rollback ZIP</button>
                )}
              </div>
              <div className="lg-adb-box">
                <code>{adbCommand}</code>
                <button
                  type="button"
                  className="lg-mini-btn"
                  onClick={() => navigator.clipboard?.writeText(adbCommand).then(() => pushToast('ADB Copied', adbCommand))}
                >
                  Copy ADB
                </button>
              </div>
            </div>
          )}
        </GlassSurface>

        <GlassAccordion heading="Safety Architecture & Recovery Checks" items={GUARDS} />
      </div>
    </>
  )
}
