// IndexTTS 2.5 本机 MLX HTTP 后端客户端（零依赖、仅允许回环地址、支持缓存驱逐与 afplay 倍速播放）。
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { STORE_ROOT } from './phrasebook.mjs'
import { setTimeout as delay } from 'node:timers/promises'

export const DEFAULT_INDEXTTS_ENDPOINT = 'http://127.0.0.1:7862'
export const DEFAULT_INDEXTTS_MODEL = process.platform === 'win32' ? 'IndexTTS-2.5' : 'models/mlx-IndexTTS-2.5-8bit'
export const TTS_CACHE_DIR = join(STORE_ROOT, 'tts-cache')
export const DEFAULT_SPEAKERS_DIR = join(STORE_ROOT, 'speakers')
const MAX_WAV_BYTES = 25 * 1024 * 1024
const MAX_INDEXTTS_CHARS = 450

export function isTooShortForIndexTts(raw, lang) {
  const text = String(raw || '').trim()
  if (!text) return true
  if (lang === 'zh' || lang === 'ja') return text.length <= 2
  // 单个极短英/西语单词在自回归零样本模型中容易出现前置泄漏或重复幻听，走系统词典级语音更干净
  return !/\s/.test(text) && text.replace(/[.!?。！？,;:]+$/, '').length <= 6
}
const MAX_TTS_CACHE_FILES = 120
const MAX_TTS_CACHE_BYTES = 40 * 1024 * 1024
let startingService = null

export function backgroundPython(executable, platform = process.platform) {
  const windowless = String(executable).replace(/python\.exe$/i, 'pythonw.exe')
  return platform === 'win32' && windowless !== executable && existsSync(windowless) ? windowless : executable
}

export async function ensureIndexTtsService(endpoint) {
  const base = validateIndexTtsEndpoint(endpoint)
  const current = await probeIndexTts(base)
  if (current.ok) return current
  const localConfig = join(STORE_ROOT, 'indextts-service.json')
  if (!existsSync(localConfig)) return current
  if (!startingService) startingService = (async () => {
    try {
      if (statSync(localConfig).size > 8192) throw new Error('IndexTTS 启动配置过大')
      const config = JSON.parse(readFileSync(localConfig, 'utf8'))
      if (base !== `http://127.0.0.1:${Number(config.port || 7862)}`) return current
      for (const file of [config.python, config.launcher]) {
        if (typeof file !== 'string' || !isAbsolute(file) || !existsSync(file)) throw new Error('IndexTTS 本机启动路径无效')
      }
      await new Promise((resolve, reject) => {
        const child = spawn(backgroundPython(config.python), [config.launcher, localConfig], { windowsHide: true, stdio: 'ignore', timeout: 10000 })
        child.once('error', reject)
        child.once('exit', code => code === 0 ? resolve() : reject(new Error('IndexTTS 后台服务启动失败')))
      })
      for (let i = 0; i < 10; i++) {
        const health = await probeIndexTts(base, 1000)
        if (health.ok) return health
        await delay(300)
      }
      return { ok: false, error: 'IndexTTS 后台服务未就绪，请查看本机服务日志' }
    } catch (error) { return { ok: false, error: error.message } }
  })().finally(() => { startingService = null })
  return startingService
}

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

export function listVoicePacks() {
  const packs = []
  const labelFor = (name) => {
    if (name === 'speakers') return '温暖女声（默认）'
    if (name === 'speakers-male') return '沉稳男声'
    const suffix = name.replace(/^speakers[-_]?/i, '').trim()
    return suffix ? `音色包 · ${suffix}` : name
  }
  const inspect = (name, fullDir) => {
    try {
      if (!existsSync(fullDir) || !statSync(fullDir).isDirectory()) return null
      const files = readdirSync(fullDir)
      const langs = ['en', 'es', 'ja', 'zh'].filter((lang) =>
        files.some((f) => f === `ref_${lang}.npz` || f === `ref_${lang}.wav` || f === `${lang}.npz` || f === `${lang}.wav`)
      )
      if (!langs.length) return null
      return {
        label: labelFor(name),
        dir: name === 'speakers' ? '' : `~/.orca/polycove/${name}`,
        langs
      }
    } catch {
      return null
    }
  }
  try {
    const names = readdirSync(STORE_ROOT)
      .filter((name) => name === 'speakers' || name.startsWith('speakers-'))
      .sort((a, b) => (a === 'speakers' ? -1 : b === 'speakers' ? 1 : a.localeCompare(b)))
    for (const name of names) {
      const pack = inspect(name, join(STORE_ROOT, name))
      if (pack) packs.push(pack)
    }
  } catch {}
  return packs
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

function prepareIndexTtsText(raw, lang) {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  if (/[.!?。！？…]$/.test(cleaned)) return cleaned
  return `${cleaned}${lang === 'zh' || lang === 'ja' ? '。' : '.'}`
}

function estimateMaxTokens(text, lang) {
  const len = String(text || '').length
  if (lang === 'zh' || lang === 'ja') return Math.min(1800, Math.max(60, Math.ceil(len * 12) + 32))
  return Math.min(1800, Math.max(55, Math.ceil(len * 5) + 28))
}

// 仅对单词/单一短语（无句中停顿标点）裁掉异常长静音（>=0.45s）后的幻听尾音
function trimShortPhraseHallucination(wavBuf, rawText) {
  const text = String(rawText || '').trim()
  if (text.length > 28 || /[,;:.!?，；：。！？\n]/.test(text.replace(/[.!?。！？]+$/, ''))) return wavBuf
  if (wavBuf.length < 44 || wavBuf.toString('ascii', 0, 4) !== 'RIFF' || wavBuf.toString('ascii', 8, 12) !== 'WAVE') return wavBuf
  // 查找 fmt 与 data chunk
  let offset = 12
  let sampleRate = 22050
  let channels = 1
  let bits = 16
  let dataOffset = -1
  let dataSize = 0
  while (offset + 8 <= wavBuf.length) {
    const id = wavBuf.toString('ascii', offset, offset + 4)
    const size = wavBuf.readUInt32LE(offset + 4)
    if (id === 'fmt ' && size >= 16 && offset + 24 <= wavBuf.length) {
      channels = wavBuf.readUInt16LE(offset + 10)
      sampleRate = wavBuf.readUInt32LE(offset + 12)
      bits = wavBuf.readUInt16LE(offset + 22)
    } else if (id === 'data') {
      dataOffset = offset + 8
      dataSize = Math.min(size, wavBuf.length - dataOffset)
      break
    }
    offset += 8 + size + (size % 2)
  }
  if (dataOffset < 0 || channels !== 1 || bits !== 16 || sampleRate < 8000) return wavBuf
  const totalSamples = Math.floor(dataSize / 2)
  const win = Math.floor(sampleRate * 0.05) // 50ms 窗口
  const silenceThr = 260 // 约 0.8% 满幅度
  const minSilentWins = 6 // >= 300ms 异常停顿即截断短语后的幻听尾音
  let sawVoice = false
  let silentRun = 0
  let silentStart = -1
  for (let i = 0; i + win <= totalSamples; i += win) {
    let sumSq = 0
    for (let j = i; j < i + win; j++) {
      const s = wavBuf.readInt16LE(dataOffset + j * 2)
      sumSq += s * s
    }
    const rms = Math.sqrt(sumSq / win)
    if (rms > silenceThr * 2) {
      sawVoice = true
      silentRun = 0
      silentStart = -1
    } else if (sawVoice && rms < silenceThr) {
      if (silentStart < 0) silentStart = i
      silentRun++
      if (silentRun >= minSilentWins) {
        const keepSamples = Math.min(totalSamples, silentStart + Math.floor(sampleRate * 0.12))
        const keepBytes = keepSamples * 2
        const out = Buffer.from(wavBuf.subarray(0, dataOffset + keepBytes))
        out.writeUInt32LE(dataOffset + keepBytes - 8, 4)
        out.writeUInt32LE(keepBytes, dataOffset - 4)
        return out
      }
    } else if (sawVoice) {
      silentRun = 0
      silentStart = -1
    }
  }
  return wavBuf
}

export async function synthesizeIndexTtsWav({ text, lang, endpoint, model, refDir, incognito = false, timeoutMs = 900000, signal }) {
  const base = validateIndexTtsEndpoint(endpoint)
  const cleanLang = ['en', 'es', 'ja', 'zh'].includes(lang) ? lang : 'en'
  if (isTooShortForIndexTts(text, cleanLang)) {
    throw new Error('极短词已使用系统原生语音清晰朗读')
  }
  if (String(text || '').length > MAX_INDEXTTS_CHARS) {
    throw new Error(`文本较长（>${MAX_INDEXTTS_CHARS} 字符），已回退系统原生语音`)
  }
  const refAudio = resolveReferenceAudio(refDir, cleanLang)
  if (!refAudio) throw new Error('未找到参考音频文件（ref_*.npz / ref_*.wav）')
  const modelPath = String(model || '').trim() || DEFAULT_INDEXTTS_MODEL
  const promptText = prepareIndexTtsText(text, cleanLang)
  const maxTokens = estimateMaxTokens(promptText, cleanLang)
  let refStamp = ''
  try {
    const st = statSync(refAudio)
    refStamp = `${st.size}:${Math.floor(st.mtimeMs)}`
  } catch {}
  const hash = createHash('sha256')
    .update(JSON.stringify([base, modelPath, cleanLang, refAudio, refStamp, promptText, maxTokens]))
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

  const health = await ensureIndexTtsService(base)
  if (!health.ok) throw new Error(health.error || 'IndexTTS 服务不可用')

  const remotePath = `outputs/pc_${hash}.wav`
  const operationSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
  operationSignal.throwIfAborted()
  let jobId = ''
  let downloaded = false
  try {
    const genRes = await fetch(`${base}/generate`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      signal: operationSignal,
      body: JSON.stringify({
        text: promptText,
        ref_audio: refAudio,
        output_path: remotePath,
        profile: 'v25',
        model: modelPath,
        language: cleanLang,
        text_normalization: true,
        max_tokens: maxTokens,
        repetition_penalty: 12.0,
        incognito
      })
    })
    if (!genRes.ok) {
      const detail = await genRes.text().catch(() => '')
      throw new Error(`IndexTTS 合成失败（HTTP ${genRes.status}）${detail ? `：${detail.slice(0, 120)}` : ''}`)
    }

    // PyTorch adapter accepts long jobs immediately; older MLX servers still
    // return 200 after synchronous generation and use the same audio route.
    if (genRes.status === 202) {
      const accepted = await genRes.json()
      if (!/^[a-f0-9]{32}$/.test(accepted?.job_id ?? '')) throw new Error('IndexTTS 返回了无效任务 ID')
      jobId = accepted.job_id
      for (;;) {
        const response = await fetch(`${base}/jobs/${jobId}`, { redirect: 'error', signal: operationSignal })
        if (!response.ok) throw new Error(`IndexTTS 任务查询失败（HTTP ${response.status}）`)
        const job = await response.json()
        if (job.state === 'done') break
        if (job.state === 'failed' || job.state === 'cancelled') throw new Error(job.error || 'IndexTTS 合成已取消')
        if (!['queued', 'running'].includes(job.state)) throw new Error('IndexTTS 返回了未知任务状态')
        await delay(750, undefined, { signal: operationSignal })
      }
    }

    const audioRes = await fetch(`${base}/audio?path=${encodeURIComponent(remotePath)}`, {
      redirect: 'error',
      signal: operationSignal
    })
    if (!audioRes.ok) throw new Error(`拉取合成音频失败（HTTP ${audioRes.status}）`)
    const arr = new Uint8Array(await audioRes.arrayBuffer())
    if (arr.byteLength < 44 || arr.byteLength > MAX_WAV_BYTES) {
      throw new Error('合成音频大小异常')
    }
    const buf = trimShortPhraseHallucination(Buffer.from(arr), text)
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('服务返回的内容不是 WAV 音频')
    downloaded = true
    if (incognito) {
      const tempWav = join(tmpdir(), `pc-tts-${process.pid}-${hash}.wav`)
      writeFileSync(tempWav, buf, { mode: 0o600 })
      return { wavPath: tempWav, cached: false, temporary: true, refAudio }
    }
    writeCacheWav(cachePath, buf)
    return { wavPath: cachePath, cached: false, temporary: false, refAudio }
  } finally {
    if (jobId && !downloaded) {
      await fetch(`${base}/jobs/${jobId}`, { method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(5000) }).catch(() => {})
    }
    if (incognito) {
      await fetch(`${base}/audio?path=${encodeURIComponent(remotePath)}`, { method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(5000) }).catch(() => {})
    }
  }
}

export function spawnWavPlayer(wavPath, wpm, onExit) {
  if (!wavPath || !isAbsolute(wavPath)) throw new Error('无效的音频文件路径')
  const rate = Math.min(2.0, Math.max(0.5, Number((wpm / 180).toFixed(2))))
  if (process.platform === 'darwin') {
    // macOS afplay 不支持 '--'，已强制要求绝对路径防止选项注入；-q 1 开启高质量变速
    const child = spawn('/usr/bin/afplay', ['-r', String(rate), '-q', '1', wavPath], {
      windowsHide: true,
      stdio: 'ignore',
      env: { PATH: process.env.PATH || '/usr/bin:/bin' }
    })
    if (onExit) child.on('exit', onExit)
    return child
  }
  if (process.platform === 'win32') {
    let playbackPath = wavPath
    if (rate !== 1) {
      playbackPath = join(tmpdir(), `pc-play-${process.pid}-${randomBytes(6).toString('hex')}.wav`)
      writeFileSync(playbackPath, wavWithPlaybackRate(readFileSync(wavPath), rate), { mode: 0o600 })
    }
    const cleanup = () => { if (playbackPath !== wavPath) { try { rmSync(playbackPath, { force: true }) } catch {} } }
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(New-Object Media.SoundPlayer $env:PC_WAV).PlaySync()`], {
      windowsHide: true,
      stdio: 'ignore',
      env: { SYSTEMROOT: process.env.SYSTEMROOT || 'C:\\Windows', PATH: process.env.PATH || '', PC_WAV: playbackPath }
    })
    child.once('exit', cleanup)
    child.once('error', cleanup)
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

export function wavWithPlaybackRate(buffer, rate) {
  if (!Number.isFinite(rate) || rate < 0.5 || rate > 2 || buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') throw new Error('无效的 WAV 播放参数')
  const output = Buffer.from(buffer)
  for (let offset = 12; offset + 8 <= output.length;) {
    const size = output.readUInt32LE(offset + 4)
    if (output.toString('ascii', offset, offset + 4) === 'fmt ' && size >= 16 && offset + 24 <= output.length) {
      if (output.readUInt16LE(offset + 8) !== 1) throw new Error('Windows 倍速播放需要 PCM WAV')
      const sampleRate = Math.round(output.readUInt32LE(offset + 12) * rate)
      output.writeUInt32LE(sampleRate, offset + 12)
      output.writeUInt32LE(sampleRate * output.readUInt16LE(offset + 20), offset + 16)
      return output
    }
    offset += 8 + size + (size % 2)
  }
  throw new Error('WAV 缺少音频格式信息')
}

export async function playIndexTtsSpeech({ text, lang, wpm, tts, onChild }) {
  const synth = await synthesizeIndexTtsWav({
    text,
    lang,
    endpoint: tts.endpoint,
    model: tts.model,
    refDir: tts.refDir,
    incognito: tts.incognito === true,
    signal: tts.signal
  })
  if (tts.signal?.aborted) {
    if (synth.temporary) { try { rmSync(synth.wavPath, { force: true }) } catch {} }
    tts.signal.throwIfAborted()
  }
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
