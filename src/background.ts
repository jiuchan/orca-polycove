// PolyCove 后台 worker（全新原创架构）：
// 协调加密存储、安全子进程、桥接守护生命周期、状态栏指示器、离线朗读与学习本管理。
import type { OrcaWorkerApi } from 'orca/worker'
import { execFile, spawn } from 'node:child_process'
import { join } from 'node:path'
import { closeSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import {
  ENGINE_CATALOG,
  type EngineId,
  type FlowPreferences,
  type FlowSnapshot,
  type OllamaModelEntry,
  type PhraseExportResult,
  type PhraseQueryResult,
  type ProbeOutcome,
  type TargetLanguage,
  type TranslationDirection,
  type TranslationOutcome,
  type UiLayoutMode,
  type VoiceCatalog
} from './contracts'
import { DEBUG_PORT, LEGACY_NOTES_FILE, NOTES_LABEL, PATHS, resolveHostAppBinary, resolveNodeRuntimeBinary, STORE_DIR, STORE_LABEL } from './core/runtime-paths'
import { backupToDrive, driveRemotes } from './core/drive-backup'
import { backupToFolder, detectOneDrivePaths, normalizeBackupDir } from './core/local-backup'
import { copyText } from './core/clipboard'
import { clearLocalTtsCache, FALLBACK_VOICE_CATALOG, fetchLocalVoicePacks, haltLocalSpeech, probeLocalIndexTts, startLocalSpeech } from './core/speech-engine'
import { createRelaunchEnv, createWorkerChildEnv, openRotatingLog, requiresApiKey, validateEndpoint, writeFile0600 } from './core/vault-io'

const SECRET_SLOT = 'engineApiKey'
const BACKUP_DIR_KEY = 'backupDir'
const VALID_DIRECTIONS: readonly TranslationDirection[] = ['zh2en', 'en2zh', 'zh2es', 'es2zh', 'zh2ja', 'ja2zh']
const VOICE_PATTERN = /^[\p{L}\p{N} _-]{1,48}$/u

const DEFAULT_PREFS: FlowPreferences = {
  engine: 'ollama',
  endpoint: 'http://127.0.0.1:11434',
  model: 'qwen3.5:9b-q4_K_M',
  timeoutSec: 45,
  incognito: false,
  guardSecrets: true,
  ollamaKeepAlive: '10m',
  cacheLimit: 500,
  anthropicVersion: '2023-06-01',
  targetLang: 'en',
  autoSaveNotes: true,
  voiceEn: 'Samantha',
  voiceEs: 'Mónica',
  voiceJa: 'Kyoko',
  speechRate: 180,
  layoutMode: 'workbench',
  ttsEngine: 'system',
  indexTtsEndpoint: 'http://127.0.0.1:7862',
  indexTtsModel: process.platform === 'win32' ? 'IndexTTS-2.5' : 'models/mlx-IndexTTS-2.5-8bit',
  indexTtsRefDir: ''
}

let lastError: string | null = null
let cachedVoices: VoiceCatalog | null = null
let stopHook: (() => Promise<void>) | null = null
let chain: Promise<unknown> = Promise.resolve()

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const next = chain.then(task, task)
  chain = next.catch(() => undefined)
  return next
}

function findEngine(id: unknown) {
  return ENGINE_CATALOG.find((item) => item.id === id) ?? ENGINE_CATALOG[0]
}

function sanitizePrefs(input: unknown): FlowPreferences {
  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const meta = findEngine(raw.engine)
  const str = (v: unknown, d: string) => (typeof v === 'string' && v.trim() ? v.trim() : d)
  const voice = (v: unknown, d: string) => (typeof v === 'string' && VOICE_PATTERN.test(v.trim()) ? v.trim() : d)
  const timeout = Number(raw.timeoutSec)
  const cacheLimit = Number(raw.cacheLimit)
  const rate = Number(raw.speechRate)
  const keepAlive = typeof raw.ollamaKeepAlive === 'string' && /^(?:0|\d+(?:s|m|h))$/.test(raw.ollamaKeepAlive.trim())
    ? raw.ollamaKeepAlive.trim()
    : DEFAULT_PREFS.ollamaKeepAlive
  const anthropicVersion = typeof raw.anthropicVersion === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.anthropicVersion.trim())
    ? raw.anthropicVersion.trim()
    : DEFAULT_PREFS.anthropicVersion
  const targetLang: TargetLanguage = raw.targetLang === 'es' || raw.targetLang === 'ja' ? raw.targetLang : 'en'
  const layoutMode: UiLayoutMode = raw.layoutMode === 'compact' || raw.layoutMode === 'review' ? raw.layoutMode : 'workbench'
  return {
    engine: meta.id as EngineId,
    endpoint: str(raw.endpoint, meta.defaultEndpoint),
    model: str(raw.model, meta.defaultModel),
    timeoutSec: Number.isFinite(timeout) ? Math.min(120, Math.max(5, Math.round(timeout))) : DEFAULT_PREFS.timeoutSec,
    incognito: raw.incognito === true,
    guardSecrets: raw.guardSecrets !== false,
    ollamaKeepAlive: keepAlive,
    cacheLimit: Number.isFinite(cacheLimit) ? Math.min(5000, Math.max(50, Math.round(cacheLimit))) : DEFAULT_PREFS.cacheLimit,
    anthropicVersion,
    targetLang,
    autoSaveNotes: raw.autoSaveNotes !== false,
    voiceEn: voice(raw.voiceEn, DEFAULT_PREFS.voiceEn),
    voiceEs: voice(raw.voiceEs, DEFAULT_PREFS.voiceEs),
    voiceJa: voice(raw.voiceJa, DEFAULT_PREFS.voiceJa),
    speechRate: Number.isFinite(rate) ? Math.min(380, Math.max(80, Math.round(rate))) : DEFAULT_PREFS.speechRate,
    layoutMode,
    ttsEngine: raw.ttsEngine === 'indextts' ? 'indextts' : 'system',
    indexTtsEndpoint: str(raw.indexTtsEndpoint, DEFAULT_PREFS.indexTtsEndpoint ?? 'http://127.0.0.1:7862'),
    indexTtsModel: str(raw.indexTtsModel, DEFAULT_PREFS.indexTtsModel ?? 'models/mlx-IndexTTS-2.5-8bit'),
    indexTtsRefDir: typeof raw.indexTtsRefDir === 'string' ? raw.indexTtsRefDir.trim() : ''
  }
}

async function readOverlayFlag(orca: OrcaWorkerApi): Promise<boolean> {
  return (await orca.storage.get('overlayEnabled')) === true
}

async function readPrefs(orca: OrcaWorkerApi): Promise<FlowPreferences> {
  const stored = sanitizePrefs((await orca.storage.get('prefs')) ?? DEFAULT_PREFS)
  // 仅当聊天框 pc:set-lang 写入了更新的 langSyncAt 时间戳时，才回同步 targetLang
  try {
    if (existsSync(PATHS.prefs)) {
      const disk = JSON.parse(readFileSync(PATHS.prefs, 'utf8'))
      const diskTs = Number(disk?.langSyncAt) || 0
      const storedTs = Number(await orca.storage.get('langSyncAt')) || 0
      if (diskTs > storedTs && (disk.targetLang === 'en' || disk.targetLang === 'es' || disk.targetLang === 'ja')) {
        stored.targetLang = disk.targetLang
        await orca.storage.set('prefs', stored)
        await orca.storage.set('langSyncAt', diskTs)
      }
    }
  } catch {}
  return stored
}

async function readApiKey(orca: OrcaWorkerApi): Promise<string> {
  try { return (await orca.secrets.get(SECRET_SLOT)) ?? '' } catch { return '' }
}

async function syncPrefsDisk(orca: OrcaWorkerApi, overlayOverride?: boolean): Promise<void> {
  const overlayEnabled = overlayOverride ?? (await readOverlayFlag(orca))
  const prefs = await readPrefs(orca)
  writeFile0600(PATHS.prefs, JSON.stringify({ overlayEnabled, ...prefs }, null, 2))
}

function inspectCommandLine(pid: number): Promise<string> {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`], { windowsHide: true, timeout: 2500 }, (err, out) => resolve(err ? '' : String(out)))
    } else {
      execFile('/bin/ps', ['-o', 'command=', '-p', String(pid)], { timeout: 2500 }, (err, out) => resolve(err ? '' : String(out)))
    }
  })
}

async function activeBridgePid(): Promise<number | null> {
  try {
    const record = JSON.parse(readFileSync(PATHS.pid, 'utf8'))
    const pid = record.pid
    if (!Number.isInteger(pid) || pid <= 0) return null
    if (record.script !== PATHS.bridgeScript) return null
    process.kill(pid, 0)
    const cmd = await inspectCommandLine(pid)
    // A slow Windows CIM query is not evidence that a live bridge died.
    // Keeping the existing owner prevents watchdog-created duplicate bridges.
    if (!cmd) return pid
    return cmd.includes(PATHS.bridgeScript) || (cmd.includes('polycove') && cmd.includes('cdp-bridge.mjs')) ? pid : null
  } catch {
    return null
  }
}

async function isDebugPortLive(): Promise<boolean> {
  try {
    return (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`, { signal: AbortSignal.timeout(1200) })).ok
  } catch {
    return false
  }
}

async function isOllamaReachable(prefs: FlowPreferences): Promise<boolean> {
  try {
    const target = prefs.engine === 'ollama' ? prefs.endpoint : 'http://127.0.0.1:11434'
    const safeBase = validateEndpoint(target, 'ollama', 'http://127.0.0.1:11434')
    return (await fetch(`${safeBase}/api/tags`, { redirect: 'error', signal: AbortSignal.timeout(1000) })).ok
  } catch {
    return false
  }
}

function buildSecurityDigest() {
  let cacheFiles = 0
  try {
    if (existsSync(PATHS.cacheDir)) cacheFiles = readdirSync(PATHS.cacheDir).filter((f) => /^[a-f0-9]{64}\.json$/.test(f)).length
  } catch {}
  let originRows = 0
  try {
    const map = JSON.parse(readFileSync(PATHS.origins, 'utf8'))
    if (map && typeof map === 'object' && !Array.isArray(map)) originRows = Object.keys(map).length
  } catch {}
  let phraseTotal = 0
  try {
    const list = JSON.parse(readFileSync(PATHS.phrases, 'utf8'))
    if (Array.isArray(list)) phraseTotal = list.length
  } catch {}
  let dirMode = process.platform === 'win32' ? 'Windows 用户隔离' : '待创建'
  if (process.platform !== 'win32' && existsSync(STORE_DIR)) {
    try { dirMode = `0${(statSync(STORE_DIR).mode & 0o777).toString(8)}` } catch {}
  }
  return {
    storeDir: STORE_LABEL,
    notesPath: NOTES_LABEL,
    dirMode,
    cacheFiles,
    originRows,
    phraseTotal,
    keyPolicy: '仅经 stdin 一次性管道传入内存，不落盘、不进环境变量',
    urlPolicy: '云端强制 HTTPS 且禁重定向；仅 Ollama 允许本机回环 HTTP',
    hasLegacyNotes: existsSync(LEGACY_NOTES_FILE)
  }
}

function runTranslatorCli<T>(flag: string, payload: Record<string, unknown>, timeoutMs = 130_000): Promise<T> {
  return new Promise((resolve) => {
    const child = spawn(resolveNodeRuntimeBinary(), [PATHS.translatorScript, flag], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: createWorkerChildEnv()
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      try { child.kill('SIGTERM') } catch {}
      resolve({ ok: false, error: `操作超时（>${Math.round(timeoutMs / 1000)}s）` } as T)
    }, timeoutMs)
    child.stdin.on('error', () => {}) // Helper may exit before reading a large payload.
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ ok: false, error: err.message } as T)
    })
    child.on('close', () => {
      clearTimeout(timer)
      try {
        resolve(JSON.parse(stdout) as T)
      } catch {
        resolve({ ok: false, error: (stderr || stdout).slice(0, 300) || '无返回输出' } as T)
      }
    })
    try { child.stdin.end(JSON.stringify(payload)) } catch {}
  })
}

async function launchBridge(orca: OrcaWorkerApi): Promise<void> {
  if ((await activeBridgePid()) !== null) return
  const key = await readApiKey(orca)
  const runtime = resolveNodeRuntimeBinary()
  const logFd = openRotatingLog(PATHS.bridgeLog, STORE_DIR)
  const child = spawn(runtime, [PATHS.bridgeScript, String(DEBUG_PORT), PATHS.overlayScript], {
    detached: true,
    windowsHide: true,
    stdio: ['pipe', logFd, logFd],
    env: createWorkerChildEnv()
  })
  try { closeSync(logFd) } catch {}
  try { child.stdin?.end(JSON.stringify({ key })) } catch {}
  child.unref()
  if (!child.pid) {
    lastError = `桥接守护启动失败，请查看 ${PATHS.bridgeLog}`
    return
  }
  writeFile0600(PATHS.pid, JSON.stringify({ pid: child.pid, port: DEBUG_PORT, script: PATHS.bridgeScript, at: Date.now() }))
  orca.log(`bridge started pid=${child.pid}`)
}

async function stopBridge(): Promise<void> {
  // A check/dev worker must not clear an installed worker's ownership record.
  try {
    if (JSON.parse(readFileSync(PATHS.pid, 'utf8')).script !== PATHS.bridgeScript) return
  } catch { return }
  const pid = await activeBridgePid()
  if (pid !== null) {
    const cmd = await inspectCommandLine(pid)
    if (cmd.includes('polycove') && cmd.includes('cdp-bridge.mjs')) {
      try { process.kill(pid, 'SIGTERM') } catch {}
    }
  }
  try { rmSync(PATHS.pid, { force: true }) } catch {}
}

async function restartBridge(orca: OrcaWorkerApi): Promise<void> {
  await stopBridge()
  await new Promise((r) => setTimeout(r, 300))
  await launchBridge(orca)
}

function insideRelaunchWindow(): boolean {
  try {
    const info = JSON.parse(readFileSync(PATHS.relaunchWindow, 'utf8'))
    return typeof info?.until === 'number' && info.until > Date.now()
  } catch {
    return false
  }
}

async function captureSnapshot(orca: OrcaWorkerApi): Promise<FlowSnapshot> {
  const prefs = await readPrefs(orca)
  const meta = findEngine(prefs.engine)
  const hasKey = (await readApiKey(orca)) !== ''
  const [bridgePid, debugPortOpen, ollamaOnline] = await Promise.all([
    activeBridgePid(),
    isDebugPortLive(),
    isOllamaReachable(prefs)
  ])
  return {
    overlayEnabled: await readOverlayFlag(orca),
    bridgeRunning: bridgePid !== null,
    bridgePid,
    debugPortOpen,
    debugPort: DEBUG_PORT,
    hasKey,
    needsKey: requiresApiKey(prefs.engine, prefs.endpoint),
    ready: !requiresApiKey(prefs.engine, prefs.endpoint) || hasKey,
    ollamaOnline,
    prefs,
    digest: buildSecurityDigest(),
    lastError
  }
}

async function paintIndicator(orca: OrcaWorkerApi, snap: FlowSnapshot): Promise<void> {
  if (!orca.host.has('statusBar.update')) return
  const live = snap.overlayEnabled && snap.bridgeRunning && snap.debugPortOpen && snap.ready
  const tone = live ? 'success' : snap.overlayEnabled ? 'warning' : 'neutral'
  const reason = !snap.overlayEnabled
    ? (snap.ollamaOnline ? '待机（工作台可用）' : '未启用原位注入')
    : !snap.debugPortOpen
      ? `需带端口 ${snap.debugPort} 重启 Orca`
      : !snap.ready
        ? '尚未配置 API Key'
        : !snap.bridgeRunning
          ? '桥接守护未运行'
          : `运行中 · ${snap.prefs.targetLang.toUpperCase()}`
  try {
    await orca.host.call('statusBar.update', {
      id: 'indicator',
      text: '语',
      icon: 'book',
      tone,
      tooltip: `PolyCove：${reason}`
    })
  } catch {}
}

async function fetchVoices(orca: OrcaWorkerApi): Promise<{ ok: boolean; catalog: VoiceCatalog }> {
  void orca
  if (cachedVoices) return { ok: true, catalog: cachedVoices }
  const res = await runTranslatorCli<{ ok: boolean; catalog?: VoiceCatalog }>('--voices', {}, 5000)
  const cat = res.catalog
  cachedVoices = cat && (cat.en?.length || cat.es?.length || cat.ja?.length)
    ? {
        en: cat.en?.length ? cat.en : FALLBACK_VOICE_CATALOG.en,
        es: cat.es?.length ? cat.es : FALLBACK_VOICE_CATALOG.es,
        ja: cat.ja?.length ? cat.ja : FALLBACK_VOICE_CATALOG.ja
      }
    : FALLBACK_VOICE_CATALOG
  return { ok: true, catalog: cachedVoices }
}

function purgeDiskCache(): { ok: boolean; cacheRemoved: number; originsCleared: boolean } {
  let cacheRemoved = 0
  try {
    if (existsSync(PATHS.cacheDir)) {
      for (const name of readdirSync(PATHS.cacheDir)) {
        if (!name.endsWith('.json')) continue
        rmSync(join(PATHS.cacheDir, name), { force: true })
        cacheRemoved++
      }
    }
  } catch {}
  let originsCleared = false
  try {
    if (existsSync(PATHS.origins)) {
      rmSync(PATHS.origins, { force: true })
      originsCleared = true
    }
  } catch {}
  return { ok: true, cacheRemoved, originsCleared }
}

export default function activate(orca: OrcaWorkerApi): void {
  const commit = (task: () => Promise<FlowSnapshot>) => async () => {
    const snap = await enqueue(task)
    orca.panels.post('pc.updated', snap)
    void paintIndicator(orca, snap)
    return snap
  }

  orca.panels.handle('pc.snapshot', () => captureSnapshot(orca))
  orca.panels.handle('pc.setOverlay', ({ enabled }) => commit(async () => {
    lastError = null
    const on = Boolean(enabled)
    await orca.storage.set('overlayEnabled', on)
    await syncPrefsDisk(orca, on)
    if (on) {
      await launchBridge(orca)
      if (!(await isDebugPortLive())) {
        lastError = `未检测到调试端口 ${DEBUG_PORT}；仍可直接使用工作台，或点击带端口重启 Orca`
      }
    } else {
      await stopBridge()
    }
    return captureSnapshot(orca)
  })())
  orca.panels.handle('pc.savePrefs', ({ prefs, apiKey }) => commit(async () => {
    lastError = null
    const clean = sanitizePrefs(prefs)
    if (clean.engine === 'ollama' && /\/v1\/?$/.test(clean.endpoint) && !requiresApiKey('openai', clean.endpoint)) {
      clean.engine = 'openai'
    }
    try {
      clean.endpoint = validateEndpoint(clean.endpoint, clean.engine, findEngine(clean.engine).defaultEndpoint)
    } catch (err) {
      lastError = (err as Error)?.message ?? String(err)
      return captureSnapshot(orca)
    }
    await orca.storage.set('prefs', clean)
    await syncPrefsDisk(orca)
    const trimmedKey = (apiKey ?? '').trim()
    if (trimmedKey) {
      try {
        await orca.secrets.set(SECRET_SLOT, trimmedKey)
      } catch (err) {
        lastError = `写入加密存储失败：${(err as Error)?.message ?? err}`
        return captureSnapshot(orca)
      }
    }
    if (await readOverlayFlag(orca)) await restartBridge(orca)
    return captureSnapshot(orca)
  })())
  orca.panels.handle('pc.removeKey', commit(async () => {
    lastError = null
    await orca.secrets.delete(SECRET_SLOT)
    if (await readOverlayFlag(orca)) await restartBridge(orca)
    return captureSnapshot(orca)
  }))
  orca.panels.handle('pc.probe', async () => {
    await syncPrefsDisk(orca)
    const prefs = await readPrefs(orca)
    const key = await readApiKey(orca)
    if (requiresApiKey(prefs.engine, prefs.endpoint) && !key) {
      return { ok: false, error: '当前引擎需要 API Key，请先配置或切回本地 Ollama' }
    }
    return runTranslatorCli<ProbeOutcome>('--probe', { key })
  })
  orca.panels.handle('pc.copy', ({ text }) => copyText(text))
  orca.panels.handle('pc.addPhrase', (input) => enqueue(async () => {
    if ((await readPrefs(orca)).incognito) return { ok: false, error: '无痕模式下无法收录到学习本' }
    await syncPrefsDisk(orca)
    const result = await runTranslatorCli<{ ok: boolean; merged?: boolean; error?: string }>(
      '--phrase-add', { phrase: input.phrase, meaning: input.meaning, dir: input.dir }, 8000
    )
    if (result.ok) orca.panels.post('pc.updated', await captureSnapshot(orca))
    return result
  }))
  orca.panels.handle('pc.translate', async ({ text, dir, preview }) => {
    const cleanText = String(text ?? '').trim()
    if (!cleanText) return { ok: false, error: '请输入待翻译内容' }
    await syncPrefsDisk(orca)
    const prefs = await readPrefs(orca)
    const key = await readApiKey(orca)
    if (requiresApiKey(prefs.engine, prefs.endpoint) && !key) {
      return { ok: false, error: '当前引擎需要 API Key，请先配置或切回本地 Ollama' }
    }
    const safeDir: TranslationDirection = VALID_DIRECTIONS.includes(dir) ? dir : 'zh2en'
    return runTranslatorCli<TranslationOutcome>('--translate', { key, text: cleanText, dir: safeDir, preview: preview === true })
  })
  orca.panels.handle('pc.ollamaModels', async (input) => {
    const prefs = await readPrefs(orca)
    const endpoint = (input?.endpoint ?? '').trim() || (prefs.engine === 'ollama' ? prefs.endpoint : 'http://127.0.0.1:11434')
    return runTranslatorCli<{ ok: boolean; error?: string; models: OllamaModelEntry[] }>('--ollama-models', { endpoint }, 8000)
  })
  orca.panels.handle('pc.clearCache', async () => {
    const result = purgeDiskCache()
    const ttsRemoved = await clearLocalTtsCache()
    if ((await activeBridgePid()) !== null && (await readOverlayFlag(orca))) {
      await restartBridge(orca)
    }
    orca.panels.post('pc.updated', await captureSnapshot(orca))
    return { ...result, cacheRemoved: result.cacheRemoved + ttsRemoved }
  })
  orca.panels.handle('pc.phrasesQuery', (input) =>
    runTranslatorCli<PhraseQueryResult>('--phrases-query', { keyword: input?.keyword ?? '', lang: input?.lang ?? 'all', limit: input?.limit ?? 40 }, 8000)
  )
  orca.panels.handle('pc.phrasesRemove', async (input) => {
    const res = await runTranslatorCli<{ ok: boolean; error?: string; total?: number }>('--phrases-remove', { id: input?.id ?? '' }, 8000)
    orca.panels.post('pc.updated', await captureSnapshot(orca))
    return res
  })
  orca.panels.handle('pc.phrasesWipe', async () => {
    const res = await runTranslatorCli<{ ok: boolean; removed?: number; error?: string }>('--phrases-wipe', {}, 8000)
    orca.panels.post('pc.updated', await captureSnapshot(orca))
    return res
  })
  orca.panels.handle('pc.phrasesExport', (input) =>
    runTranslatorCli<PhraseExportResult>('--phrases-export', { format: input?.format === 'csv' ? 'csv' : 'md' }, 8000)
  )
  orca.panels.handle('pc.driveList', async () => {
    try {
      return { ok: true, remotes: await driveRemotes() }
    } catch (err) {
      return { ok: false, remotes: [], error: (err as Error).message }
    }
  })
  orca.panels.handle('pc.driveBackup', async ({ remote, count }) => {
    if ((await readPrefs(orca)).incognito) return { ok: false, error: '无痕模式下无法上传' }
    if (!remote || !Number.isInteger(count) || count < 1) return { ok: false, error: '请选择连接并确认学习记录数量' }
    const data = await runTranslatorCli<PhraseExportResult>('--phrases-export', { format: 'csv', drive: true }, 8000)
    if (!data.ok || !data.content) return { ok: false, error: data.error || '导出失败' }
    if (data.count !== count) return { ok: false, error: '学习本内容已变化，请刷新后再确认上传' }
    try {
      return { ok: true, path: await backupToDrive(remote, data.content) }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  orca.panels.handle('pc.backupInfo', async () => {
    try {
      const saved = await orca.storage.get(BACKUP_DIR_KEY)
      return { ok: true, dir: typeof saved === 'string' ? saved : '', detected: detectOneDrivePaths() }
    } catch (err) {
      return { ok: false, dir: '', detected: [], error: (err as Error).message }
    }
  })
  orca.panels.handle('pc.backupSaveDir', async ({ dir }) => {
    try {
      const normalized = normalizeBackupDir(typeof dir === 'string' ? dir : '')
      await orca.storage.set(BACKUP_DIR_KEY, normalized)
      return { ok: true, dir: normalized }
    } catch (err) {
      return { ok: false, dir: '', error: (err as Error).message }
    }
  })
  orca.panels.handle('pc.backupRun', async ({ dir, count }) => {
    if ((await readPrefs(orca)).incognito) return { ok: false, error: '无痕模式下无法备份' }
    if (!Number.isInteger(count) || count < 1) return { ok: false, error: '请确认学习记录数量' }
    let normalized = ''
    try {
      normalized = normalizeBackupDir(typeof dir === 'string' ? dir : '')
      if (!normalized) return { ok: false, error: '请先填写备份文件夹路径' }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
    const data = await runTranslatorCli<PhraseExportResult>('--phrases-export', { format: 'csv', drive: true }, 8000)
    if (!data.ok || !data.content) return { ok: false, error: data.error || '导出失败' }
    if (data.count !== count) return { ok: false, error: '学习本内容已变化，请刷新后再确认备份' }
    try {
      const target = backupToFolder(normalized, data.content)
      await orca.storage.set(BACKUP_DIR_KEY, normalized)
      return { ok: true, path: target }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  orca.panels.handle('pc.importLegacy', async () => {
    const res = await runTranslatorCli<{ ok: boolean; imported: number; total?: number; error?: string }>('--import-legacy', {}, 8000)
    orca.panels.post('pc.updated', await captureSnapshot(orca))
    return res
  })
  let speechRequest = 0
  orca.panels.handle('pc.speak', async (input) => {
    const prefs = await readPrefs(orca)
    const { catalog } = await fetchVoices(orca)
    const sequence = ++speechRequest
    const result = startLocalSpeech(input?.text ?? '', prefs, catalog, input)
    if (prefs.ttsEngine !== 'indextts') return result
    orca.panels.post('pc.speechState', { state: 'synthesizing' })
    void result.then((outcome) => {
      if (sequence !== speechRequest) return
      orca.panels.post('pc.speechState', outcome.ok
        ? { state: 'playing', ...(outcome.fallbackReason ? { fallbackReason: outcome.fallbackReason } : {}) }
        : { state: 'error', error: outcome.error || '朗读失败' })
    }).catch((error) => {
      if (sequence === speechRequest) orca.panels.post('pc.speechState', { state: 'error', error: String(error?.message || error) })
    })
    return { ok: true, engine: 'indextts', pending: true }
  })
  orca.panels.handle('pc.ttsProbe', (input) => probeLocalIndexTts(input?.endpoint))
  orca.panels.handle('pc.voicePacks', async () => ({ ok: true, packs: await fetchLocalVoicePacks() }))
  orca.panels.handle('pc.haltSpeech', () => {
    speechRequest++
    const result = haltLocalSpeech()
    orca.panels.post('pc.speechState', { state: 'stopped' })
    return result
  })
  orca.panels.handle('pc.voices', () => fetchVoices(orca))
  orca.panels.handle('pc.restartBridge', commit(async () => {
    lastError = null
    await syncPrefsDisk(orca)
    await restartBridge(orca)
    if (!(await isDebugPortLive())) {
      lastError = `未检测到调试端口 ${DEBUG_PORT}`
    }
    return captureSnapshot(orca)
  }))
  orca.panels.handle('pc.relaunchHost', commit(async () => {
    lastError = null
    await syncPrefsDisk(orca)
    if (await readOverlayFlag(orca)) await launchBridge(orca)
    if (await isDebugPortLive()) return captureSnapshot(orca)
    const logFd = openRotatingLog(PATHS.relaunchLog, STORE_DIR)
    const child = spawn(resolveNodeRuntimeBinary(), [PATHS.relaunchScript, resolveHostAppBinary(), String(DEBUG_PORT)], {
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
      env: createRelaunchEnv()
    })
    try { closeSync(logFd) } catch {}
    child.unref()
    orca.log('relaunch helper started')
    return captureSnapshot(orca)
  }))

  const watchdog = () => enqueue(async () => {
    if ((await readOverlayFlag(orca)) && (await activeBridgePid()) === null) {
      await syncPrefsDisk(orca)
      await launchBridge(orca)
    }
    await paintIndicator(orca, await captureSnapshot(orca))
  })
  void watchdog()
  const ticker = setInterval(() => void watchdog(), 30_000)
  stopHook = async () => {
    clearInterval(ticker)
    haltLocalSpeech()
    if (!insideRelaunchWindow()) await stopBridge()
  }
}

export async function deactivate(): Promise<void> {
  if (stopHook) await stopHook()
}
