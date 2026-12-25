// IndexTTS 2.5 本机 MLX HTTP 后端客户端（零依赖、仅允许回环地址、支持缓存驱逐与 afplay 倍速播放）。
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { STORE_ROOT } from './phrasebook.mjs'

export const DEFAULT_INDEXTTS_ENDPOINT = 'http://127.0.0.1:7862'
export const DEFAULT_INDEXTTS_MODEL = 'models/mlx-IndexTTS-2.5-8bit'
export const TTS_CACHE_DIR = join(STORE_ROOT, 'tts-cache')
export const DEFAULT_SPEAKERS_DIR = join(STORE_ROOT, 'speakers')
const MAX_WAV_BYTES = 25 * 1024 * 1024
const MAX_INDEXTTS_CHARS = 450
const MAX_TTS_CACHE_FILES = 120
const MAX_TTS_CACHE_BYTES = 40 * 1024 * 1024

function isLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase()
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]'
}

export function validateIndexTtsEndpoint(raw) {
  const text = String(raw || '').trim() || DEFAULT_INDEXTTS_ENDPOINT
  let url
  try {
    url = new URL(text)
  } catch {
    throw new Error(`IndexTTS 地址格式无效：${text.slice(0, 80)}`)
  }
  if (url.username || url.password) throw new Error('IndexTTS 地址不能包含用户名或密码')
  if (url.search || url.hash) throw new Error('IndexTTS 地址不能包含查询参数或锚点')
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
    throw new Error('IndexTTS 明文 HTTP 仅允许本机回环地址（127.0.0.1 / localhost / ::1）')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`不支持的协议：${url.protocol}`)
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

export function expandLocalPath(raw) {
  const text = String(raw || '').trim()
  if (!text || text.includes('\0')) return ''
  if (text === '~') return homedir()
  if (text.startsWith('~/') || text.startsWith('~\\')) return resolve(join(homedir(), text.slice(2)))
  return isAbsolute(text) ? resolve(text) : ''
}

export function resolveReferenceAudio(refDir, lang) {
  const cleanLang = ['en', 'es', 'ja', 'zh'].includes(lang) ? lang : 'en'
  const dirs = []
  const custom = expandLocalPath(refDir)
  if (custom) dirs.push(custom)
  if (!dirs.includes(DEFAULT_SPEAKERS_DIR)) dirs.push(DEFAULT_SPEAKERS_DIR)
  for (const dir of dirs) {
    for (const prefix of [`ref_${cleanLang}`, cleanLang, 'ref_en']) {
      const npz = join(dir, `${prefix}.npz`)
      const wav = join(dir, `${prefix}.wav`)
      let npzStat = null
      let wavStat = null
      try { if (existsSync(npz) && statSync(npz).isFile() && statSync(npz).size > 0) npzStat = statSync(npz) } catch {}
      try { if (existsSync(wav) && statSync(wav).isFile() && statSync(wav).size > 0) wavStat = statSync(wav) } catch {}
      // 若用户替换了更新的 .wav 参考音，优先用 .wav，避免旧 .npz 屏蔽新音色
      if (npzStat && (!wavStat || npzStat.mtimeMs >= wavStat.mtimeMs)) return npz
      if (wavStat) return wav
    }
  }
  return ''
}

export async function probeIndexTts(rawEndpoint, timeoutMs = 2500) {
  let base
  try {
    base = validateIndexTtsEndpoint(rawEndpoint)
  } catch (err) {
    return { ok: false, error: err.message }
  }
  try {
    const res = await fetch(`${base}/health`, { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    const data = await res.json().catch(() => ({}))
    if (!data || data.ok !== true) return { ok: false, error: '服务未返回正常健康状态' }
    return {
      ok: true,
      model: typeof data.model === 'string' ? data.model : '',
      languages: Array.isArray(data.supported_languages) ? data.supported_languages.map(String) : []
    }
  } catch (err) {
    return { ok: false, error: err?.name === 'TimeoutError' ? '连接超时' : '无法连接到 IndexTTS 服务' }
  }
}

export function evictTtsCache(maxFiles = MAX_TTS_CACHE_FILES, maxBytes = MAX_TTS_CACHE_BYTES) {
  if (!existsSync(TTS_CACHE_DIR)) return 0
  let entries = []
  try {
    entries = readdirSync(TTS_CACHE_DIR)
      .filter((name) => name.endsWith('.wav'))
      .map((name) => {
        const full = join(TTS_CACHE_DIR, name)
        const st = statSync(full)
        return { full, size: st.size, mtimeMs: st.mtimeMs }
      })
      .sort((a, b) => a.mtimeMs - b.mtimeMs)
  } catch {
    return 0
  }
  let totalBytes = entries.reduce((sum, item) => sum + item.size, 0)
  let removed = 0
  while (entries.length > maxFiles || totalBytes > maxBytes) {
    const victim = entries.shift()
    if (!victim) break
    try {
      rmSync(victim.full, { force: true })
      totalBytes -= victim.size
      removed++
    } catch {}
  }
  return removed
}

export function purgeTtsCache() {
  if (!existsSync(TTS_CACHE_DIR)) return 0
  let removed = 0
  try {
    for (const name of readdirSync(TTS_CACHE_DIR)) {
      if (!name.endsWith('.wav') && !name.endsWith('.tmp')) continue
      try {
        rmSync(join(TTS_CACHE_DIR, name), { force: true })
        removed++
      } catch {}
    }
  } catch {}
  return removed
}

function writeCacheWav(targetPath, buffer) {
  mkdirSync(TTS_CACHE_DIR, { recursive: true, mode: 0o700 })
  try { chmodSync(TTS_CACHE_DIR, 0o700) } catch {}
  const temp = join(TTS_CACHE_DIR, `.pc-tts-${process.pid}-${Date.now()}.tmp`)
  try {
    writeFileSync(temp, buffer, { mode: 0o600 })
    renameSync(temp, targetPath)
    try { chmodSync(targetPath, 0o600) } catch {}
    evictTtsCache()
  } catch (err) {
    try { rmSync(temp, { force: true }) } catch {}
    throw err
  }
}

export async function synthesizeIndexTtsWav({ text, lang, endpoint, model, refDir, incognito = false, timeoutMs = 45000 }) {
  const base = validateIndexTtsEndpoint(endpoint)
  const cleanLang = ['en', 'es', 'ja', 'zh'].includes(lang) ? lang : 'en'
  if (String(text || '').length > MAX_INDEXTTS_CHARS) {
    throw new Error(`文本较长（>${MAX_INDEXTTS_CHARS} 字符），已回退系统原生语音`)
  }
  const refAudio = resolveReferenceAudio(refDir, cleanLang)
  if (!refAudio) throw new Error('未找到参考音频文件（ref_*.npz / ref_*.wav）')
  const modelPath = String(model || '').trim() || DEFAULT_INDEXTTS_MODEL
  let refStamp = ''
  try {
    const st = statSync(refAudio)
    refStamp = `${st.size}:${Math.floor(st.mtimeMs)}`
  } catch {}
  const hash = createHash('sha256')
    .update(JSON.stringify([base, modelPath, cleanLang, refAudio, refStamp, text]))
    .digest('hex')
    .slice(0, 24)
  const cachePath = join(TTS_CACHE_DIR, `${hash}.wav`)

  if (!incognito) {
    try {
      if (existsSync(cachePath) && statSync(cachePath).size > 44) {
        return { wavPath: cachePath, cached: true, temporary: false, refAudio }
      }
    } catch {}
  }

  const remotePath = `outputs/pc_${hash}.wav`
  const genRes = await fetch(`${base}/generate`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      text,
      ref_audio: refAudio,
      output_path: remotePath,
      profile: 'v25',
      model: modelPath,
      language: cleanLang,
      text_normalization: true
    })
  })
  if (!genRes.ok) {
    const detail = await genRes.text().catch(() => '')
    throw new Error(`IndexTTS 合成失败（HTTP ${genRes.status}）${detail ? `：${detail.slice(0, 120)}` : ''}`)
  }

  const audioRes = await fetch(`${base}/audio?path=${encodeURIComponent(remotePath)}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000)
  })
  if (!audioRes.ok) throw new Error(`拉取合成音频失败（HTTP ${audioRes.status}）`)
  const arr = new Uint8Array(await audioRes.arrayBuffer())
  if (arr.byteLength < 44 || arr.byteLength > MAX_WAV_BYTES) {
    throw new Error('合成音频大小异常')
  }
  const buf = Buffer.from(arr)
  if (incognito) {
    const tempWav = join(tmpdir(), `pc-tts-${process.pid}-${hash}.wav`)
    writeFileSync(tempWav, buf, { mode: 0o600 })
    return { wavPath: tempWav, cached: false, temporary: true, refAudio }
  }
  writeCacheWav(cachePath, buf)
  return { wavPath: cachePath, cached: false, temporary: false, refAudio }
}

export function spawnWavPlayer(wavPath, wpm, onExit) {
  const rate = Math.min(2.0, Math.max(0.5, Number((wpm / 180).toFixed(2))))
  if (process.platform === 'darwin') {
    const child = spawn('/usr/bin/afplay', ['-r', String(rate), '--', wavPath], {
      windowsHide: true,
      stdio: 'ignore',
      env: { PATH: process.env.PATH || '/usr/bin:/bin' }
    })
    if (onExit) child.on('exit', onExit)
    return child
  }
  if (process.platform === 'win32') {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(New-Object Media.SoundPlayer $env:PC_WAV).PlaySync()`], {
      windowsHide: true,
      stdio: 'ignore',
      env: { SYSTEMROOT: process.env.SYSTEMROOT || 'C:\\Windows', PATH: process.env.PATH || '', PC_WAV: wavPath }
    })
    if (onExit) child.on('exit', onExit)
    return child
  }
  const child = spawn('aplay', ['-q', '--', wavPath], {
    windowsHide: true,
    stdio: 'ignore',
    env: { PATH: process.env.PATH || '/usr/bin:/bin' }
  })
  if (onExit) child.on('exit', onExit)
  return child
}

export async function playIndexTtsSpeech({ text, lang, wpm, tts, onChild }) {
  const synth = await synthesizeIndexTtsWav({
    text,
    lang,
    endpoint: tts.endpoint,
    model: tts.model,
    refDir: tts.refDir,
    incognito: tts.incognito === true
  })
  return new Promise((resolve) => {
    let completed = false
    const finish = (payload) => { if (!completed) { completed = true; resolve(payload) } }
    const cleanup = () => { if (synth.temporary) { try { rmSync(synth.wavPath, { force: true }) } catch {} } }
    let child
    try {
      child = spawnWavPlayer(synth.wavPath, wpm, (code) => {
        cleanup()
        if (code) finish({ ok: false, error: 'WAV 播放失败' })
        onChild(null, child)
      })
    } catch (err) {
      cleanup()
      return finish({ ok: false, error: `音频播放启动失败：${err.message}` })
    }
    onChild(child, child)
    child.on('error', (err) => {
      cleanup()
      onChild(null, child)
      finish({ ok: false, error: `音频播放不可用：${err.message}` })
    })
    setTimeout(() => finish({
      ok: true,
      engine: 'indextts',
      cached: synth.cached,
      voice: 'IndexTTS-2.5',
      lang,
      wpm,
      chars: text.length
    }), 80)
  })
}
