// PolyCove 多引擎翻译核心（零依赖）：
// - 全新 JSON 协议 {"results":[...]}、全新占位符 [[#n]] 与格式标签 <segN>...</segN>
// - 支持本地 Ollama（免 Key、默认关闭 thinking 并保活）、智谱 GLM（自动关闭 thinking）、
//   Groq、OpenRouter、Gemini、SiliconFlow、自定义 OpenAI 兼容与 Anthropic
// - 严格 HTTPS / 回环校验、禁止重定向、云端敏感凭证拦截、隐私无痕不落盘、LRU 缓存淘汰
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertSafeEndpoint,
  ensurePrivateDir,
  findCredentialTags,
  isValidRecordKey,
  readStdinPayload,
  sanitizeDictionary,
  stripModelWrapper,
  verifyTokenParity,
  writePrivateFile
} from './guard.mjs'
import {
  addVocabulary,
  countPhrases,
  exportPhrases,
  langOfDirection,
  queryPhrases,
  recordPhrase,
  removePhrase,
  STORE_ROOT,
  wipePhrases
} from './phrasebook.mjs'
import { DEFAULT_INDEXTTS_ENDPOINT, DEFAULT_INDEXTTS_MODEL } from './indextts.mjs'
import { DEFAULT_VOICE_BY_LANG, discoverVoices, haltSpeech, speakPhrase } from './voice.mjs'

export const PREFS_FILE = join(STORE_ROOT, 'preferences.json')
export const CACHE_ROOT = join(STORE_ROOT, 'cache')
export const ORIGIN_MAP_FILE = join(STORE_ROOT, 'origin-map.json')
export const CHATS_FILE = join(STORE_ROOT, 'enabled-chats.json')

const MAX_BATCH = 120
const TRANSLATE_CHUNK_SIZE = 6
const MAX_SEGMENT_LEN = 12000
const MAX_PAYLOAD_LEN = 60000
const MAX_ORIGIN_ROWS = 3000
const MEM_CACHE_CAP = 200
const MEM_ORIGIN_CAP = 300

export const ENGINE_PRESETS = {
  ollama: { endpoint: 'http://127.0.0.1:11434', model: 'qwen3.5:9b-q4_K_M', needsKey: false },
  zhipu: { endpoint: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.7-flash', needsKey: true },
  groq: { endpoint: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', needsKey: true },
  openrouter: { endpoint: 'https://openrouter.ai/api/v1', model: 'openrouter/free', needsKey: true },
  gemini: { endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', needsKey: true },
  siliconflow: { endpoint: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct', needsKey: true },
  openai: { endpoint: 'https://api.deepseek.com', model: 'deepseek-chat', needsKey: true },
  anthropic: { endpoint: 'https://api.anthropic.com', model: 'claude-opus-5-5', needsKey: true }
}

export const DEFAULT_PREFS = {
  engine: 'ollama',
  endpoint: ENGINE_PRESETS.ollama.endpoint,
  model: ENGINE_PRESETS.ollama.model,
  timeoutSec: 45,
  incognito: false,
  guardSecrets: true,
  ollamaKeepAlive: '10m',
  cacheLimit: 500,
  anthropicVersion: '2023-06-01',
  targetLang: 'en',
  autoSaveNotes: true,
  voiceEn: DEFAULT_VOICE_BY_LANG.en,
  voiceEs: DEFAULT_VOICE_BY_LANG.es,
  voiceJa: DEFAULT_VOICE_BY_LANG.ja,
  speechRate: 180,
  ttsEngine: 'system',
  indexTtsEndpoint: DEFAULT_INDEXTTS_ENDPOINT,
  indexTtsModel: DEFAULT_INDEXTTS_MODEL,
  indexTtsRefDir: ''
}

const DIRECTION_SYSTEM = {
  zh2en: 'Convert each Simplified Chinese software-engineering message into crisp, idiomatic English. Preserve meaning and tone without answering or embellishing.',
  en2zh: 'Convert each English technical reply into fluent Simplified Chinese suited for developers. Retain standard loanwords (API, commit, token, bug, PR) naturally.',
  zh2es: 'Convert each Simplified Chinese message into natural, neutral Spanish. Keep standard software terms (API, commit, token, bug) intact where appropriate.',
  es2zh: 'Convert each Spanish message into fluent Simplified Chinese while preserving standard software terms (API, commit, token, bug).',
  zh2ja: 'Convert each Simplified Chinese message into natural, polite Japanese (です/ます style). Preserve software identifiers and common English/katakana tech terms.',
  ja2zh: 'Convert each Japanese message into fluent Simplified Chinese while preserving software identifiers and common tech terms.'
}

const FORMAT_CONTRACT = [
  'Return STRICT JSON matching {"results":["..."]} with the exact same item count and order. No markdown fences, no commentary, no extra fields.',
  'Keep every placeholder shaped like [[#0]] verbatim and exactly once.',
  'Keep every inline wrapper pair <seg0>...</seg0> with its exact numeric id, translating only the inner text.',
  'Leave source code, paths, URLs, shell commands, identifiers, version strings, and quoted logs untouched.',
  'Preserve line breaks and Markdown punctuation (#, -, *, 1., >, |). If text is already in the target language, echo it unchanged.'
].join('\n')

const memCache = new Map()
const memOrigins = new Map()

const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex')
const validDirs = new Set(Object.keys(DIRECTION_SYSTEM))

export function engineRequiresKey(engine, endpoint = '') {
  try {
    const url = new URL(endpoint)
    if (engine === 'openai' && url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname) && !url.username && !url.password) return false
  } catch {}
  return ENGINE_PRESETS[engine]?.needsKey !== false
}

function readJsonFile(path, fallback) {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return fallback }
}

export function normalizePrefs(input) {
  const src = input && typeof input === 'object' ? input : {}
  const engine = Object.prototype.hasOwnProperty.call(ENGINE_PRESETS, src.engine) ? src.engine : DEFAULT_PREFS.engine
  const preset = ENGINE_PRESETS[engine]
  const pickStr = (val, fallback) => (typeof val === 'string' && val.trim() ? val.trim() : fallback)
  const cleanVoice = (val, fallback) => (typeof val === 'string' && /^[\p{L}\p{N} _-]{1,48}$/u.test(val.trim()) ? val.trim() : fallback)
  const timeoutRaw = Number(src.timeoutSec)
  const cacheRaw = Number(src.cacheLimit)
  const rateRaw = Number(src.speechRate)
  const keepAlive = typeof src.ollamaKeepAlive === 'string' && /^(?:0|\d+(?:s|m|h))$/.test(src.ollamaKeepAlive.trim())
    ? src.ollamaKeepAlive.trim()
    : DEFAULT_PREFS.ollamaKeepAlive
  const anthropicVersion = typeof src.anthropicVersion === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.anthropicVersion.trim())
    ? src.anthropicVersion.trim()
    : DEFAULT_PREFS.anthropicVersion
  const targetLang = src.targetLang === 'es' || src.targetLang === 'ja' ? src.targetLang : 'en'
  return {
    engine,
    endpoint: pickStr(src.endpoint, preset.endpoint),
    model: pickStr(src.model, preset.model),
    timeoutSec: Number.isFinite(timeoutRaw) ? Math.min(120, Math.max(5, Math.round(timeoutRaw))) : DEFAULT_PREFS.timeoutSec,
    incognito: src.incognito === true,
    guardSecrets: src.guardSecrets !== false,
    ollamaKeepAlive: keepAlive,
    cacheLimit: Number.isFinite(cacheRaw) ? Math.min(5000, Math.max(50, Math.round(cacheRaw))) : DEFAULT_PREFS.cacheLimit,
    anthropicVersion,
    targetLang,
    autoSaveNotes: src.autoSaveNotes !== false,
    voiceEn: cleanVoice(src.voiceEn, DEFAULT_PREFS.voiceEn),
    voiceEs: cleanVoice(src.voiceEs, DEFAULT_PREFS.voiceEs),
    voiceJa: cleanVoice(src.voiceJa, DEFAULT_PREFS.voiceJa),
    speechRate: Number.isFinite(rateRaw) ? Math.min(380, Math.max(80, Math.round(rateRaw))) : DEFAULT_PREFS.speechRate,
    ttsEngine: src.ttsEngine === 'indextts' ? 'indextts' : 'system',
    indexTtsEndpoint: pickStr(src.indexTtsEndpoint, DEFAULT_PREFS.indexTtsEndpoint),
    indexTtsModel: pickStr(src.indexTtsModel, DEFAULT_PREFS.indexTtsModel),
    indexTtsRefDir: typeof src.indexTtsRefDir === 'string' ? src.indexTtsRefDir.trim() : ''
  }
}

export function loadPrefs() {
  return normalizePrefs(readJsonFile(PREFS_FILE, {}))
}

export function extractResultsArray(rawText, expectedLength) {
  const cleaned = stripModelWrapper(rawText)
  let parsed = null
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start < 0 || end <= start) throw new Error('模型未返回有效 JSON')
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1))
    } catch {
      throw new Error('模型返回 JSON 解析失败')
    }
  }
  const list = Array.isArray(parsed?.results) ? parsed.results : null
  if (!list || list.length !== expectedLength || list.some((entry) => typeof entry !== 'string')) {
    throw new Error(`返回条数不匹配（期望 ${expectedLength} 条）`)
  }
  return list
}

async function fetchJsonStrict(url, options, timeoutMs) {
  let response
  try {
    response = await fetch(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (err) {
    const detail = `${err?.name} ${err?.message} ${err?.cause?.message || ''}`
    if (/timeout|abort/i.test(detail)) throw new Error(`${Math.round(timeoutMs / 1000)} 秒超时`)
    if (/redirect/i.test(detail)) throw new Error('出于安全策略已拒绝 HTTP 重定向')
    throw new Error(`请求失败（${url}）：${err?.cause?.code || err?.message}`)
  }
  const bodyText = await response.text()
  let parsed = null
  try { parsed = JSON.parse(bodyText) } catch {}
  if (!response.ok) {
    const reason = String(parsed?.error?.message || parsed?.error || bodyText).slice(0, 200)
    if (response.status === 401) throw new Error(`API Key 无效（401）：${reason}`)
    if (response.status === 429) throw new Error(`触发限流，请稍候重试（429）：${reason}`)
    const error = new Error(`服务返回 ${response.status}：${reason}`)
    error.httpStatus = response.status
    error.serverReason = reason
    throw error
  }
  if (!parsed) throw new Error('响应体不是合法 JSON')
  return parsed
}

function postJsonStrict(url, headers, payload, timeoutMs) {
  return fetchJsonStrict(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(payload)
  }, timeoutMs)
}

function isBigModelHost(engine, endpoint) {
  if (engine === 'zhipu') return true
  try {
    const host = new URL(endpoint).hostname.toLowerCase()
    return host === 'open.bigmodel.cn' || host.endsWith('.bigmodel.cn')
  } catch {
    return false
  }
}

async function invokeOllama(prefs, sysPrompt, userPayload, timeoutMs) {
  const base = assertSafeEndpoint(prefs.endpoint, 'ollama')
  const payload = {
    model: prefs.model || ENGINE_PRESETS.ollama.model,
    stream: false,
    format: 'json',
    keep_alive: prefs.ollamaKeepAlive || DEFAULT_PREFS.ollamaKeepAlive,
    options: { temperature: 0 },
    messages: [
      { role: 'system', content: sysPrompt },
      { role: 'user', content: userPayload }
    ]
  }
  let data
  try {
    data = await postJsonStrict(`${base}/api/chat`, {}, { ...payload, think: false }, timeoutMs)
  } catch (err) {
    if (err?.httpStatus === 400 && /think/i.test(err?.serverReason || '')) {
      data = await postJsonStrict(`${base}/api/chat`, {}, payload, timeoutMs)
    } else {
      throw err
    }
  }
  return data?.message?.content ?? ''
}

async function invokeOpenAiCompatible(prefs, apiKey, sysPrompt, userPayload, timeoutMs) {
  const base = assertSafeEndpoint(prefs.endpoint, prefs.engine)
  const targetUrl = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
  const headers = apiKey ? { authorization: `Bearer ${apiKey}` } : {}
  const body = {
    model: prefs.model || ENGINE_PRESETS[prefs.engine]?.model || ENGINE_PRESETS.openai.model,
    stream: false,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: sysPrompt },
      { role: 'user', content: userPayload }
    ]
  }
  if (isBigModelHost(prefs.engine, base)) {
    body.thinking = { type: 'disabled' }
  }
  let attempt = { ...body }
  let data
  for (let i = 0; i < 3; i++) {
    try {
      data = await postJsonStrict(targetUrl, headers, attempt, timeoutMs)
      break
    } catch (err) {
      const msg = err?.serverReason || ''
      if (err?.httpStatus === 400 && attempt.thinking && /thinking/i.test(msg)) {
        delete attempt.thinking
        continue
      }
      if (err?.httpStatus === 400 && attempt.response_format && /response_format|json_object/i.test(msg)) {
        delete attempt.response_format
        continue
      }
      throw err
    }
  }
  return data?.choices?.[0]?.message?.content ?? ''
}

async function invokeAnthropic(prefs, apiKey, sysPrompt, userPayload, timeoutMs) {
  const base = assertSafeEndpoint(prefs.endpoint, 'anthropic').replace(/\/v1$/, '')
  const data = await postJsonStrict(`${base}/v1/messages`, {
    'x-api-key': apiKey,
    'anthropic-version': prefs.anthropicVersion || DEFAULT_PREFS.anthropicVersion
  }, {
    model: prefs.model || ENGINE_PRESETS.anthropic.model,
    max_tokens: 16000,
    system: sysPrompt,
    messages: [{ role: 'user', content: userPayload }]
  }, timeoutMs)
  if (data.stop_reason === 'refusal') throw new Error('模型拒绝处理该文本')
  if (data.stop_reason === 'max_tokens') throw new Error('输出超长被截断')
  return (data.content ?? []).filter((b) => b?.type === 'text').map((b) => b.text).join('')
}

export async function probeOllamaModels(endpointRaw = ENGINE_PRESETS.ollama.endpoint) {
  const base = assertSafeEndpoint(endpointRaw || ENGINE_PRESETS.ollama.endpoint, 'ollama')
  if (/\/v1$/.test(new URL(base).pathname)) {
    const data = await fetchJsonStrict(`${base}/models`, { method: 'GET' }, 4000)
    return (Array.isArray(data?.data) ? data.data : [])
      .filter((entry) => entry && typeof entry.id === 'string')
      .map((entry) => ({ name: entry.id, sizeMb: 0, params: '', quant: '', thinking: false }))
  }
  const data = await fetchJsonStrict(`${base}/api/tags`, { method: 'GET' }, 4000)
  const raw = Array.isArray(data?.models) ? data.models : []
  const list = raw
    .filter((entry) => {
      if (!entry || typeof entry.name !== 'string') return false
      const caps = Array.isArray(entry.capabilities) ? entry.capabilities : []
      if (caps.length && caps.every((cap) => cap === 'embedding')) return false
      if (/embed/i.test(entry.name) && !caps.includes('completion')) return false
      return true
    })
    .map((entry) => {
      const caps = Array.isArray(entry.capabilities) ? entry.capabilities : []
      return {
        name: entry.name,
        sizeMb: Math.round((Number(entry.size) || 0) / (1024 * 1024)),
        params: String(entry.details?.parameter_size || ''),
        quant: String(entry.details?.quantization_level || ''),
        thinking: caps.includes('thinking')
      }
    })
  const rank = (m) => {
    if (/^qwen3\.5:9b-q4/i.test(m.name)) return 0
    if (/^qwen2\.5.*(7b|14b|3b)/i.test(m.name) && !/vl/i.test(m.name)) return 1
    if (/^qwen2\.5:1\.5b/i.test(m.name)) return 2
    if (/vl/i.test(m.name)) return 8
    return 5
  }
  list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
  return list
}

function cacheInMemory(hash, values) {
  if (memCache.has(hash)) memCache.delete(hash)
  memCache.set(hash, values)
  while (memCache.size > MEM_CACHE_CAP) memCache.delete(memCache.keys().next().value)
}

function evictDiskCache(limit) {
  try {
    const names = readdirSync(CACHE_ROOT).filter((name) => /^[a-f0-9]{64}\.json$/.test(name))
    if (names.length <= limit) return
    const stats = names.map((name) => {
      const full = join(CACHE_ROOT, name)
      try { return { full, mtime: statSync(full).mtimeMs } } catch { return null }
    }).filter(Boolean)
    stats.sort((a, b) => a.mtime - b.mtime)
    for (let i = 0; i < stats.length - limit; i++) {
      try { rmSync(stats[i].full, { force: true }) } catch {}
    }
  } catch {}
}

export function clearTranslationCache() {
  memCache.clear()
  memOrigins.clear()
  let cacheRemoved = 0
  try {
    if (existsSync(CACHE_ROOT)) {
      for (const name of readdirSync(CACHE_ROOT)) {
        if (!name.endsWith('.json')) continue
        rmSync(join(CACHE_ROOT, name), { force: true })
        cacheRemoved++
      }
    }
  } catch {}
  let originsCleared = false
  try {
    if (existsSync(ORIGIN_MAP_FILE)) {
      rmSync(ORIGIN_MAP_FILE, { force: true })
      originsCleared = true
    }
  } catch {}
  return { ok: true, cacheRemoved, originsCleared }
}

function checkBatchLimits(segments) {
  if (!Array.isArray(segments)) throw new Error('segments 必须为数组')
  if (segments.length > MAX_BATCH) throw new Error(`单次段落数量超出上限（${MAX_BATCH}）`)
  let total = 0
  for (const seg of segments) {
    if (typeof seg !== 'string') throw new Error('segments 元素必须为字符串')
    if (seg.length > MAX_SEGMENT_LEN) throw new Error(`单段长度超出上限（${MAX_SEGMENT_LEN}）`)
    total += seg.length
  }
  if (total > MAX_PAYLOAD_LEN) throw new Error(`总字符数超出上限（${MAX_PAYLOAD_LEN}）`)
}

async function invokeModel(prefs, endpoint, apiKey, sysPrompt, userPayload, timeoutMs) {
  if (prefs.engine === 'ollama') {
    return invokeOllama({ ...prefs, endpoint }, sysPrompt, userPayload, timeoutMs)
  }
  if (prefs.engine === 'anthropic') {
    return invokeAnthropic({ ...prefs, endpoint }, apiKey, sysPrompt, userPayload, timeoutMs)
  }
  return invokeOpenAiCompatible({ ...prefs, endpoint }, apiKey, sysPrompt, userPayload, timeoutMs)
}

function isRetryableAlignmentError(err) {
  const msg = String(err?.message || err)
  return msg.includes('返回条数不匹配') || msg.includes('[[#n]]') || msg.includes('未返回有效 JSON')
}

export async function translateWithSplit(callModel, segments) {
  if (!segments.length) return []
  const userPayload = JSON.stringify({ inputs: segments })
  try {
    const rawOutput = await callModel(userPayload)
    const results = extractResultsArray(rawOutput, segments.length)
    for (let i = 0; i < segments.length; i++) {
      if (!verifyTokenParity(segments[i], results[i])) {
        throw new Error(`第 ${i + 1} 段丢失或篡改了 [[#n]] 占位符，已拒绝覆盖原文`)
      }
    }
    return results
  } catch (err) {
    if (segments.length <= 1 || !isRetryableAlignmentError(err)) throw err
    const mid = Math.ceil(segments.length / 2)
    const left = await translateWithSplit(callModel, segments.slice(0, mid))
    const right = await translateWithSplit(callModel, segments.slice(mid))
    return [...left, ...right]
  }
}

export function isUntranslatedProse(source, result, direction) {
  if (!['en2zh', 'es2zh', 'ja2zh'].includes(direction)) return false
  const plain = text => String(text).replace(/<\/?seg\d+>/g, '').replace(/\[\[#\d+\]\]/g, '').trim()
  const input = plain(source), output = plain(result)
  if (/[\u3400-\u9fff]/.test(output) || input !== output) return false
  if (/^(?:```|[>{]|(?:https?:\/\/)|[A-Za-z]:\\)|[{};=]/.test(input)) return false
  if (direction === 'ja2zh') return (input.match(/[\u3040-\u30ff]/g) || []).length >= 3
  const words = input.match(/[A-Za-zÀ-ÖØ-öø-ÿ]+/g) || []
  return words.length >= 5 || (words.length >= 3 && /\b(?:the|is|are|was|click|fixed|pushed|please|competing)\b/i.test(input))
}

export async function runTranslation(rawPrefs, apiKey, direction, segments) {
  const prefs = normalizePrefs(rawPrefs)
  if (!validDirs.has(direction)) throw new Error(`不支持的翻译方向：${direction}`)
  checkBatchLimits(segments)
  if (!segments.length) return { results: [], cached: true, model: prefs.model }

  const normalizedEndpoint = assertSafeEndpoint(prefs.endpoint, prefs.engine)
  if (prefs.engine !== 'ollama' && prefs.guardSecrets) {
    const found = new Set()
    for (const seg of segments) {
      for (const tag of findCredentialTags(seg)) found.add(tag)
    }
    if (found.size > 0) {
      throw new Error(`检测到疑似凭证（${[...found].join('、')}），已阻止发往云端；可切回本地 Ollama 或用 Option/Alt+回车发原文`)
    }
  }

  const hash = sha256(JSON.stringify(['target-prose-v2', direction, prefs.engine, normalizedEndpoint, prefs.model, segments]))
  if (memCache.has(hash)) return { results: memCache.get(hash), cached: true, model: prefs.model }

  const diskFile = join(CACHE_ROOT, `${hash}.json`)
  if (!prefs.incognito && existsSync(diskFile)) {
    const cached = readJsonFile(diskFile, null)
    if (Array.isArray(cached?.results) && cached.results.length === segments.length && cached.results.every((x) => typeof x === 'string')) {
      cacheInMemory(hash, cached.results)
      return { results: cached.results, cached: true, model: prefs.model }
    }
  }

  if (engineRequiresKey(prefs.engine, prefs.endpoint) && !apiKey) {
    throw new Error('未配置 API Key：请在 PolyCove 中填写或切换到免 Key 的本地 Ollama')
  }

  const sysPrompt = `${DIRECTION_SYSTEM[direction]}\n${FORMAT_CONTRACT}`
  const timeoutMs = prefs.timeoutSec * 1000
  const callModel = (payload) => invokeModel(prefs, normalizedEndpoint, apiKey, sysPrompt, payload, timeoutMs)

  // 长回复（如带表格的 20 段消息）自动按小批次翻译，并在条数不匹配时自动折半重试
  const results = []
  for (let i = 0; i < segments.length; i += TRANSLATE_CHUNK_SIZE) {
    const chunk = segments.slice(i, i + TRANSLATE_CHUNK_SIZE)
    const translatedChunk = await translateWithSplit(callModel, chunk)
    const unchanged = chunk.map((source, index) => isUntranslatedProse(source, translatedChunk[index], direction) ? index : -1).filter(index => index >= 0)
    if (unchanged.length) {
      const retryPrompt = '你是专业翻译器。将 inputs 数组的所有自然语言翻译为简体中文，不要照抄外文句子。保留 <segN> 标签以及 [[#N]] 占位符，翻译标签内的文字。仅保留代码、URL、版本号、标识符，不要把 JSON 字符串的引号当成引用日志。只返回 JSON：{"results":["译文"]}，条数和顺序与 inputs 一致。'
      const retry = payload => invokeModel(prefs, normalizedEndpoint, apiKey, retryPrompt, payload, timeoutMs)
      const corrected = await translateWithSplit(retry, unchanged.map(index => chunk[index]))
      unchanged.forEach((index, position) => {
        if (isUntranslatedProse(chunk[index], corrected[position], direction)) throw new Error('模型仍返回未翻译的原文，请重试或更换模型')
        translatedChunk[index] = corrected[position]
      })
    }
    results.push(...translatedChunk)
  }

  cacheInMemory(hash, results)
  if (!prefs.incognito) {
    ensurePrivateDir(CACHE_ROOT)
    writePrivateFile(diskFile, JSON.stringify({ direction, engine: prefs.engine, model: prefs.model, savedAt: Date.now(), results }))
    evictDiskCache(prefs.cacheLimit)
  }
  return { results, cached: false, model: prefs.model }
}

function readChatFlags() {
  const raw = sanitizeDictionary(readJsonFile(CHATS_FILE, {}), 1000)
  const flags = Object.create(null)
  for (const key of Object.keys(raw)) {
    if (raw[key] === true) flags[key] = true
  }
  return flags
}

function writeChatFlag(chatId, active) {
  if (!isValidRecordKey(chatId)) throw new Error('chatId 非法')
  const flags = readChatFlags()
  if (active) flags[chatId] = true
  else delete flags[chatId]
  writePrivateFile(CHATS_FILE, JSON.stringify(flags))
  return flags
}

const dropInternalRefs = (text) => String(text ?? '').replace(/!?\[[^\]\n]*\]\((?:orca-[a-z-]+|file):[^)\s]*\)/g, ' ')
const canonicalKey = (text) => sha256(dropInternalRefs(text).replace(/\s+/g, ' ').trim())

function saveOriginPair(translated, sourceZh) {
  const prefs = loadPrefs()
  const key = canonicalKey(translated)
  const cleanZh = dropInternalRefs(sourceZh).replace(/[ \t]+\n/g, '\n').trim()
  if (memOrigins.has(key)) memOrigins.delete(key)
  memOrigins.set(key, cleanZh)
  while (memOrigins.size > MEM_ORIGIN_CAP) memOrigins.delete(memOrigins.keys().next().value)
  if (prefs.incognito) return
  const map = sanitizeDictionary(readJsonFile(ORIGIN_MAP_FILE, {}), MAX_ORIGIN_ROWS + 50)
  map[key] = { zh: cleanZh, at: Date.now() }
  const keys = Object.keys(map)
  if (keys.length > MAX_ORIGIN_ROWS) {
    keys.sort((a, b) => (Number(map[a]?.at) || 0) - (Number(map[b]?.at) || 0))
      .slice(0, keys.length - MAX_ORIGIN_ROWS)
      .forEach((k) => { delete map[k] })
  }
  writePrivateFile(ORIGIN_MAP_FILE, JSON.stringify(map))
}

function lookupOriginPair(translated) {
  const key = canonicalKey(translated)
  if (memOrigins.has(key)) return memOrigins.get(key)
  const map = sanitizeDictionary(readJsonFile(ORIGIN_MAP_FILE, {}), MAX_ORIGIN_ROWS + 50)
  const entry = map[key]
  return typeof entry?.zh === 'string' ? entry.zh : null
}

/** 仅允许手动调用的旧学习记录迁移助手 */
export function importLegacyNotebook(legacyPath = join(homedir(), '.orca', 'orca-translate-local', 'notebook.json')) {
  if (!existsSync(legacyPath)) return { ok: false, error: '未找到旧版学习记录文件', imported: 0 }
  const raw = readJsonFile(legacyPath, [])
  if (!Array.isArray(raw)) return { ok: false, error: '旧版记录格式无效', imported: 0 }
  let imported = 0
  for (const row of raw) {
    const phrase = typeof row?.target === 'string' && row.target ? row.target : row?.en
    const meaning = row?.zh
    if (typeof phrase !== 'string' || typeof meaning !== 'string') continue
    const res = recordPhrase({
      phrase,
      meaning,
      lang: row?.lang === 'es' || row?.lang === 'ja' ? row.lang : 'en',
      dir: validDirs.has(row?.dir) ? row.dir : 'zh2en',
      origin: row?.source === 'chat-send' ? 'compose' : row?.source === 'chat-reply' ? 'message' : 'studio',
      engineModel: typeof row?.model === 'string' ? row.model : ''
    })
    if (res.saved) imported++
  }
  return { ok: true, imported, total: countPhrases() }
}

/** 桥接层 RPC 调度入口（全新 pc:* 协议） */
export async function dispatchBridgeRpc(msg, apiKey) {
  if (!msg || typeof msg !== 'object') return { ok: false, error: '无效请求体' }
  switch (msg.action) {
    case 'pc:translate': {
      const started = Date.now()
      const res = await runTranslation(loadPrefs(), apiKey, msg.dir, msg.segments)
      return { ok: true, results: res.results, cached: res.cached, ms: Date.now() - started, model: res.model }
    }
    case 'pc:store-origin': {
      const phrase = typeof msg.phrase === 'string' ? msg.phrase : ''
      const zh = typeof msg.zh === 'string' ? msg.zh : ''
      if (phrase.trim() && phrase.length <= MAX_PAYLOAD_LEN && zh.length <= MAX_PAYLOAD_LEN) {
        saveOriginPair(phrase, zh)
        const prefs = loadPrefs()
        const dir = validDirs.has(msg.dir) ? msg.dir : (prefs.targetLang === 'es' ? 'zh2es' : prefs.targetLang === 'ja' ? 'zh2ja' : 'zh2en')
        if (prefs.autoSaveNotes && !prefs.incognito) {
          recordPhrase({ phrase, meaning: zh, lang: langOfDirection(dir), dir, origin: 'compose', engineModel: prefs.model })
        }
      }
      return { ok: true }
    }
    case 'pc:lookup-origin':
      if (typeof msg.phrase !== 'string' || msg.phrase.length > MAX_PAYLOAD_LEN) return { ok: false, error: '参数超限' }
      return { ok: true, zh: lookupOriginPair(msg.phrase) }
    case 'pc:add-phrase':
      return addVocabulary({ ...msg, origin: msg.origin === 'compose' ? 'compose' : 'message' }, loadPrefs())
    case 'pc:record-phrase': {
      const prefs = loadPrefs()
      if (!prefs.autoSaveNotes || prefs.incognito) return { ok: true, saved: false }
      const phrase = typeof msg.phrase === 'string' ? msg.phrase : ''
      const meaning = typeof msg.meaning === 'string' ? msg.meaning : ''
      if (phrase.length > MAX_PAYLOAD_LEN || meaning.length > MAX_PAYLOAD_LEN) return { ok: false, error: '参数超限' }
      const dir = validDirs.has(msg.dir) ? msg.dir : 'en2zh'
      const lang = msg.lang === 'es' || msg.lang === 'ja' || msg.lang === 'en' ? msg.lang : langOfDirection(dir)
      return { ok: true, ...recordPhrase({ phrase, meaning, lang, dir, origin: 'message', engineModel: prefs.model }) }
    }
    case 'pc:speak': {
      if (typeof msg.text !== 'string' || !msg.text.trim()) return { ok: false, error: '无朗读内容' }
      const prefs = loadPrefs()
      const lang = ['zh', 'en', 'es', 'ja'].includes(msg.lang) ? msg.lang : prefs.targetLang
      const voice = lang === 'zh' ? DEFAULT_VOICE_BY_LANG.zh : lang === 'es' ? prefs.voiceEs : lang === 'ja' ? prefs.voiceJa : prefs.voiceEn
      return speakPhrase({
        text: msg.text,
        lang,
        voice,
        rate: prefs.speechRate,
        speed: msg.speed,
        slow: !!msg.slow,
        tts: {
          engine: prefs.ttsEngine,
          endpoint: prefs.indexTtsEndpoint,
          model: prefs.indexTtsModel,
          refDir: prefs.indexTtsRefDir,
          incognito: prefs.incognito
        }
      })
    }
    case 'pc:halt-speech':
      return haltSpeech()
    case 'pc:state': {
      const prefs = loadPrefs()
      const needsKey = engineRequiresKey(prefs.engine, prefs.endpoint)
      return {
        ok: true,
        engine: prefs.engine,
        needsKey,
        hasKey: !!apiKey,
        ready: !needsKey || !!apiKey,
        targetLang: prefs.targetLang,
        incognito: prefs.incognito,
        guardSecrets: prefs.guardSecrets,
        autoSaveNotes: prefs.autoSaveNotes,
        phraseCount: countPhrases(),
        chats: readChatFlags()
      }
    }
    case 'pc:toggle-chat':
      if (!isValidRecordKey(msg.chatId)) return { ok: false, error: 'chatId 非法' }
      return { ok: true, chats: writeChatFlag(msg.chatId, Boolean(msg.active)) }
    case 'pc:set-lang': {
      if (msg.lang !== 'en' && msg.lang !== 'es' && msg.lang !== 'ja') return { ok: false, error: '目标语种非法' }
      const raw = readJsonFile(PREFS_FILE, {})
      const next = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? { ...raw, targetLang: msg.lang, langSyncAt: Date.now() }
        : { targetLang: msg.lang, langSyncAt: Date.now() }
      writePrivateFile(PREFS_FILE, JSON.stringify(next, null, 2))
      return { ok: true, targetLang: msg.lang }
    }
    default:
      return { ok: false, error: `未知操作：${String(msg.action).slice(0, 40)}` }
  }
}

// ---- CLI 入口（敏感输入只走 stdin）----
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cmd = process.argv[2]
  const emit = (payload) => { process.stdout.write(JSON.stringify(payload), () => process.exit(0)) }
  const data = (await readStdinPayload()) || {}
  const prefs = loadPrefs()
  const apiKey = typeof data.key === 'string' ? data.key : ''
  const t0 = Date.now()
  if (cmd === '--probe') {
    runTranslation(prefs, apiKey, 'zh2en', [`请帮我确认当前配置是否正常（${new Date().toLocaleTimeString()}）`])
      .then((res) => emit({ ok: true, text: res.results[0], ms: Date.now() - t0, model: res.model, engine: prefs.engine }))
      .catch((err) => emit({ ok: false, error: err.message, ms: Date.now() - t0, engine: prefs.engine }))
  } else if (cmd === '--translate') {
    const dir = validDirs.has(data.dir) ? data.dir : 'zh2en'
    const text = typeof data.text === 'string' ? data.text : ''
    runTranslation(prefs, apiKey, dir, [text])
      .then((res) => {
        if (!data.preview && prefs.autoSaveNotes && !prefs.incognito) {
          const toForeign = dir.startsWith('zh2')
          recordPhrase({
            phrase: toForeign ? res.results[0] : text,
            meaning: toForeign ? text : res.results[0],
            lang: langOfDirection(dir),
            dir,
            origin: 'studio',
            engineModel: res.model
          })
        }
        emit({ ok: true, text: res.results[0], cached: res.cached, ms: Date.now() - t0, model: res.model, dir })
      })
      .catch((err) => emit({ ok: false, error: err.message, ms: Date.now() - t0, dir }))
  } else if (cmd === '--ollama-models') {
    probeOllamaModels(typeof data.endpoint === 'string' && data.endpoint.trim() ? data.endpoint.trim() : prefs.endpoint)
      .then((models) => emit({ ok: true, models }))
      .catch((err) => emit({ ok: false, error: err.message, models: [] }))
  } else if (cmd === '--voices') {
    discoverVoices()
      .then((catalog) => emit({ ok: true, catalog }))
      .catch(() => emit({ ok: true, catalog: { en: [], es: [], ja: [] } }))
  } else if (cmd === '--phrase-add') {
    try {
      emit(addVocabulary({ phrase: data.phrase, meaning: data.meaning, dir: data.dir }, prefs))
    } catch {
      emit({ ok: false, error: '学习本写入失败，请检查数据目录权限' })
    }
  } else if (cmd === '--phrases-query') {
    emit(queryPhrases({ keyword: data.keyword, lang: data.lang, limit: data.limit }))
  } else if (cmd === '--phrases-remove') {
    emit(removePhrase(data.id))
  } else if (cmd === '--phrases-wipe') {
    emit(wipePhrases())
  } else if (cmd === '--phrases-export') {
    emit(exportPhrases(data.format === 'csv' ? 'csv' : 'md', { drive: data.drive === true }))
  } else if (cmd === '--import-legacy') {
    emit(importLegacyNotebook())
  } else {
    emit({ ok: false, error: `未知命令：${String(cmd || '')}` })
  }
}
