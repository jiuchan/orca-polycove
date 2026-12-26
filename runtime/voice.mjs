// PolyCove 离线多语言发音引擎（中文 / 英语 / 西班牙语 / 日语，支持 0.5x ~ 2.0x 倍速）：
// 零依赖、零联网、使用 '--' 参数边界防注入，维护单实例进程支持随时停止与打断。
import { execFile, spawn } from 'node:child_process'
import { playIndexTtsSpeech } from './indextts.mjs'

export const BASE_WPM = 180
const MAX_SPEECH_CHARS = 12000
const VOICE_NAME_REGEX = /^[\p{L}\p{N} _-]{1,48}$/u

export const DEFAULT_VOICE_BY_LANG = {
  zh: 'Tingting',
  en: 'Samantha',
  es: 'Mónica',
  ja: 'Kyoko'
}

const DEFAULT_CATALOG = {
  en: [
    { id: 'Samantha', locale: 'en_US', lang: 'en', title: 'Samantha（美音 · 推荐）' },
    { id: 'Daniel', locale: 'en_GB', lang: 'en', title: 'Daniel（英音）' }
  ],
  es: [
    { id: 'Mónica', locale: 'es_ES', lang: 'es', title: 'Mónica（西班牙）' },
    { id: 'Paulina', locale: 'es_MX', lang: 'es', title: 'Paulina（墨西哥）' }
  ],
  ja: [
    { id: 'Kyoko', locale: 'ja_JP', lang: 'ja', title: 'Kyoko（日语）' }
  ]
}

let currentChild = null
let cachedCatalog = null
let speechSeq = 0

export function prepareSpeechText(raw) {
  return String(raw ?? '')
    .replace(/!?\[[^\]\n]*\]\((?:orca-[a-z-]+|file):[^)\s]*\)/g, ' ')
    .replace(/<\/?seg\d+>/g, '')
    .replace(/\[\[#\d+\]\]/g, '')
    .replace(/[`*_~>#]/g, ' ')
    .replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SPEECH_CHARS)
}

export function resolveWpm({ rate, speed, slow = false } = {}) {
  if (slow) return 135
  const mult = Number(speed)
  if (Number.isFinite(mult) && mult > 0) {
    return Math.min(380, Math.max(80, Math.round(BASE_WPM * mult)))
  }
  const wpm = Number(rate)
  if (Number.isFinite(wpm) && wpm > 0) {
    return Math.min(380, Math.max(80, Math.round(wpm)))
  }
  return BASE_WPM
}

export function safeVoiceId(raw, lang = 'en') {
  const candidate = String(raw || '').trim()
  return VOICE_NAME_REGEX.test(candidate) ? candidate : (DEFAULT_VOICE_BY_LANG[lang] || DEFAULT_VOICE_BY_LANG.en)
}

export function inferSpeechLang(text, hint = 'en') {
  if (hint === 'zh') return 'zh'
  const sample = String(text || '')
  if (/[\u3040-\u30ff]/.test(sample)) return 'ja'
  if (/[¿¡ñÑáéíóúÁÉÍÓÚüÜ]/.test(sample)) return 'es'
  return hint === 'es' || hint === 'ja' || hint === 'en' ? hint : 'en'
}

export async function discoverVoices() {
  if (cachedCatalog) return cachedCatalog
  if (process.platform !== 'darwin') {
    cachedCatalog = DEFAULT_CATALOG
    return cachedCatalog
  }
  const output = await new Promise((resolve) => {
    execFile('/usr/bin/say', ['-v', '?'], { timeout: 3000 }, (err, stdout) => resolve(err ? '' : String(stdout)))
  })
  const catalog = { en: [], es: [], ja: [] }
  const seen = { en: new Set(), es: new Set(), ja: new Set() }

  for (const line of output.split('\n')) {
    const match = line.match(/^([^\n]+?)\s{2,}(en_(?:US|GB|AU|CA)|es_(?:ES|MX|US)|ja_JP)\s+#/)
    if (!match) continue
    const id = match[1].replace(/\s*\(.*\)\s*$/, '').trim()
    const locale = match[2]
    if (!VOICE_NAME_REGEX.test(id)) continue
    const lang = locale.startsWith('es_') ? 'es' : locale.startsWith('ja_') ? 'ja' : 'en'
    if (seen[lang].has(id)) continue
    seen[lang].add(id)
    const accent =
      locale === 'en_GB' ? '英音' :
      locale === 'en_US' ? '美音' :
      locale === 'es_ES' ? '西班牙' :
      locale === 'es_MX' ? '墨西哥' :
      locale === 'ja_JP' ? '日语' : locale
    catalog[lang].push({ id, locale, lang, title: `${id}（${accent}）` })
  }

  const rankMap = {
    en: ['Samantha', 'Daniel', 'Eddy', 'Flo', 'Sandy', 'Shelley'],
    es: ['Mónica', 'Paulina', 'Eddy', 'Flo', 'Sandy', 'Shelley'],
    ja: ['Kyoko', 'Eddy', 'Flo', 'Sandy', 'Shelley']
  }
  for (const lang of ['en', 'es', 'ja']) {
    const order = rankMap[lang]
    catalog[lang].sort((a, b) => {
      const ra = order.indexOf(a.id)
      const rb = order.indexOf(b.id)
      return (ra >= 0 ? ra : 99) - (rb >= 0 ? rb : 99) || a.id.localeCompare(b.id)
    })
    if (!catalog[lang].length) catalog[lang] = DEFAULT_CATALOG[lang]
    else catalog[lang] = catalog[lang].slice(0, 10)
  }
  cachedCatalog = catalog
  return cachedCatalog
}

export function haltSpeech() {
  speechSeq++
  if (!currentChild) return { ok: true, halted: false }
  const proc = currentChild
  currentChild = null
  try { proc.kill('SIGTERM') } catch {}
  return { ok: true, halted: true }
}

export async function speakPhrase({ text, lang, voice, rate, speed, slow = false, tts = null } = {}) {
  const cleaned = prepareSpeechText(text)
  if (!cleaned) return { ok: false, error: '没有可朗读的文本' }
  haltSpeech()
  const mySeq = speechSeq
  const resolvedLang = inferSpeechLang(cleaned, lang)
  const wpm = resolveWpm({ rate, speed, slow })
  const preferred = safeVoiceId(voice, resolvedLang)

  // 可选本机 IndexTTS 2.5 后端（失败自动平滑回退到系统原生语音，并透传原因）
  let usedFallback = false
  let fallbackReason = ''
  if (tts && tts.engine === 'indextts') {
    try {
      return await playIndexTtsSpeech({
        text: cleaned,
        lang: resolvedLang,
        wpm,
        tts,
        onChild: (next, prev) => {
          if (next) {
            if (mySeq !== speechSeq) { try { next.kill('SIGTERM') } catch {}; return }
            currentChild = next
          } else if (currentChild === prev) {
            currentChild = null
          }
        }
      })
    } catch (err) {
      if (mySeq !== speechSeq) return { ok: true, halted: true }
      usedFallback = true
      fallbackReason = String(err?.message || err).slice(0, 160)
    }
  }
  if (mySeq !== speechSeq) return { ok: true, halted: true }

  let bin = ''
  let argv = []
  let env = { PATH: process.env.PATH || '/usr/bin:/bin' }
  let chosen = preferred

  if (process.platform === 'darwin') {
    const catalog = await discoverVoices()
    const list = resolvedLang === 'zh' ? [] : (catalog[resolvedLang] || catalog.en)
    const hit = list.find((v) => v.id.toLowerCase() === preferred.toLowerCase())
    chosen = hit ? hit.id : (list[0]?.id || DEFAULT_VOICE_BY_LANG[resolvedLang])
    bin = '/usr/bin/say'
    argv = ['-v', chosen, '-r', String(wpm), '--', cleaned]
  } else if (process.platform === 'win32') {
    const psSpeed = Math.max(-5, Math.min(5, Math.round((wpm - BASE_WPM) / 25)))
    bin = 'powershell.exe'
    argv = [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Add-Type -AssemblyName System.Speech; $v = New-Object System.Speech.Synthesis.SpeechSynthesizer; $voice = $v.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $env:PC_SPEAK_LANG } | Select-Object -First 1; if ($voice) { $v.SelectVoice($voice.VoiceInfo.Name) }; $v.Rate = ${psSpeed}; $v.Speak($env:PC_SPEAK_TEXT)`
    ]
    env = { SYSTEMROOT: process.env.SYSTEMROOT || 'C:\\Windows', PATH: process.env.PATH || '', PC_SPEAK_LANG: resolvedLang, PC_SPEAK_TEXT: cleaned }
    chosen = 'System.Speech'
  } else {
    bin = 'spd-say'
    argv = ['-l', resolvedLang, '-r', String(Math.max(-50, Math.min(50, Math.round((wpm - BASE_WPM) / 2)))), '--', cleaned]
    chosen = 'spd-say'
  }

  return new Promise((resolve) => {
    let completed = false
    const finish = (payload) => { if (!completed) { completed = true; resolve(payload) } }
    let child
    try {
      child = spawn(bin, argv, { windowsHide: true, stdio: 'ignore', env })
    } catch (err) {
      return finish({ ok: false, error: `朗读进程启动失败：${err.message}` })
    }
    currentChild = child
    child.on('error', (err) => {
      if (currentChild === child) currentChild = null
      finish({ ok: false, error: `系统朗读不可用：${err.message}` })
    })
    child.on('exit', (code) => {
      if (code) finish({ ok: false, error: '朗读失败，请检查系统是否已安装对应语音' })
      if (currentChild === child) currentChild = null
    })
    setTimeout(() => finish({
      ok: true,
      engine: 'system',
      fallback: usedFallback,
      ...(fallbackReason ? { fallbackReason } : {}),
      voice: chosen,
      lang: resolvedLang,
      wpm,
      chars: cleaned.length
    }), 120)
  })
}
