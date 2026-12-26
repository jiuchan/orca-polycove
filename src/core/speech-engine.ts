// 面板端离线朗读管理器：直接持有系统 TTS 子进程以支持即时停止与 0.5x~2.0x 倍速。
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import type { FlowPreferences, SpeechLanguage, SpeechOutcome, TargetLanguage, VoiceCatalog } from '../contracts'
import { PATHS } from './runtime-paths'

type IndexTtsModule = {
  ensureIndexTtsService: (endpoint?: string) => Promise<{ ok: boolean; model?: string; languages?: string[]; error?: string }>
  listVoicePacks: () => { label: string; dir: string; langs: string[] }[]
  purgeTtsCache: () => number
  playIndexTtsSpeech: (args: {
    text: string
    lang: string
    wpm: number
    tts: { endpoint?: string; model?: string; refDir?: string; incognito?: boolean; signal?: AbortSignal }
    onChild: (next: ReturnType<typeof spawn> | null, prev: ReturnType<typeof spawn>) => void
  }) => Promise<SpeechOutcome>
}

let indexTtsMod: Promise<IndexTtsModule> | null = null
function loadIndexTts(): Promise<IndexTtsModule> {
  if (!indexTtsMod) indexTtsMod = import(pathToFileURL(PATHS.indexTtsScript).href) as Promise<IndexTtsModule>
  return indexTtsMod
}

export async function probeLocalIndexTts(endpoint?: string) {
  try {
    const mod = await loadIndexTts()
    return await mod.ensureIndexTtsService(endpoint)
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

export async function clearLocalTtsCache(): Promise<number> {
  try {
    const mod = await loadIndexTts()
    return mod.purgeTtsCache()
  } catch {
    return 0
  }
}

export async function fetchLocalVoicePacks(): Promise<{ label: string; dir: string; langs: string[] }[]> {
  try {
    const mod = await loadIndexTts()
    return mod.listVoicePacks()
  } catch {
    return []
  }
}

const IS_WIN = process.platform === 'win32'
const BASE_WPM = 180

export const FALLBACK_VOICE_CATALOG: VoiceCatalog = {
  en: [{ id: 'Samantha', locale: 'en_US', lang: 'en', title: 'Samantha（美音）' }],
  es: [{ id: 'Mónica', locale: 'es_ES', lang: 'es', title: 'Mónica（西班牙）' }],
  ja: [{ id: 'Kyoko', locale: 'ja_JP', lang: 'ja', title: 'Kyoko（日语）' }]
}

let liveProc: ReturnType<typeof spawn> | null = null
let speechSeq = 0
let speechController: AbortController | null = null

export function cleanTextForSpeech(raw: string): string {
  return String(raw ?? '')
    .replace(/!?\[[^\]\n]*\]\((?:orca-[a-z-]+|file):[^)\s]*\)/g, ' ')
    .replace(/<\/?seg\d+>/g, '')
    .replace(/\[\[#\d+\]\]/g, '')
    .replace(/[`*_~>#]/g, ' ')
    .replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 12000)
}

function guessLanguage(text: string, hint: TargetLanguage): TargetLanguage {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja'
  if (/[¿¡ñÑáéíóúÁÉÍÓÚüÜ]/.test(text)) return 'es'
  return hint
}

export function haltLocalSpeech(): { ok: boolean } {
  speechSeq++
  speechController?.abort()
  speechController = null
  if (!liveProc) return { ok: true }
  const proc = liveProc
  liveProc = null
  try { proc.kill('SIGTERM') } catch {}
  return { ok: true }
}

export async function startLocalSpeech(
  text: string,
  prefs: FlowPreferences,
  catalog: VoiceCatalog,
  opts?: { lang?: SpeechLanguage; voice?: string; rate?: number; speed?: number; slow?: boolean }
): Promise<SpeechOutcome> {
  const cleaned = cleanTextForSpeech(text)
  if (!cleaned) return { ok: false, error: '没有可朗读的文本' }
  haltLocalSpeech()
  speechController = new AbortController()
  const signal = speechController.signal
  const mySeq = speechSeq
  const resolvedLang = opts?.lang ?? guessLanguage(cleaned, prefs.targetLang)
  const defaultVoice = resolvedLang === 'zh' ? 'Tingting' : resolvedLang === 'es' ? prefs.voiceEs : resolvedLang === 'ja' ? prefs.voiceJa : prefs.voiceEn
  const factor = Number(opts?.speed)
  const rawRate = opts?.slow ? 135 : (Number.isFinite(factor) && factor > 0 ? BASE_WPM * factor : Number(opts?.rate ?? prefs.speechRate))
  const wpm = Number.isFinite(rawRate) ? Math.min(380, Math.max(80, Math.round(rawRate))) : BASE_WPM
  const requested = String(opts?.voice || defaultVoice || 'Samantha').trim()

  let usedFallback = false
  let fallbackReason = ''
  if (prefs.ttsEngine === 'indextts') {
    try {
      const mod = await loadIndexTts()
      return await mod.playIndexTtsSpeech({
        text: cleaned,
        lang: resolvedLang,
        wpm,
        tts: {
          endpoint: prefs.indexTtsEndpoint,
          model: prefs.indexTtsModel,
          refDir: prefs.indexTtsRefDir,
          incognito: prefs.incognito,
          signal
        },
        onChild: (next, prev) => {
          if (next) {
            if (mySeq !== speechSeq) { try { next.kill('SIGTERM') } catch {}; return }
            liveProc = next
          } else if (liveProc === prev) {
            liveProc = null
          }
        }
      })
    } catch (err) {
      if (mySeq !== speechSeq) return { ok: true }
      usedFallback = true
      fallbackReason = String((err as Error)?.message || err).slice(0, 160)
    }
  }
  if (mySeq !== speechSeq) return { ok: true }

  let cmd = ''
  let args: string[] = []
  let env: NodeJS.ProcessEnv = { PATH: process.env.PATH || '/usr/bin:/bin' }
  let usedVoice = requested

  if (process.platform === 'darwin') {
    if (resolvedLang === 'zh') {
      usedVoice = 'Tingting'
    } else {
      const pool = catalog[resolvedLang] || catalog.en
      const hit = pool.find((v) => v.id.toLowerCase() === requested.toLowerCase())
      usedVoice = hit?.id || pool[0]?.id || FALLBACK_VOICE_CATALOG[resolvedLang][0].id
    }
    cmd = '/usr/bin/say'
    args = ['-v', usedVoice, '-r', String(wpm), '--', cleaned]
  } else if (IS_WIN) {
    const psSpeed = Math.max(-5, Math.min(5, Math.round((wpm - BASE_WPM) / 25)))
    cmd = 'powershell.exe'
    args = ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -AssemblyName System.Speech; $v = New-Object System.Speech.Synthesis.SpeechSynthesizer; $voice = $v.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $env:PC_SPEAK_LANG } | Select-Object -First 1; if ($voice) { $v.SelectVoice($voice.VoiceInfo.Name) }; $v.Rate = ${psSpeed}; $v.Speak($env:PC_SPEAK_TEXT)`]
    env = { SYSTEMROOT: process.env.SYSTEMROOT || 'C:\\Windows', PATH: process.env.PATH || '', PC_SPEAK_LANG: resolvedLang, PC_SPEAK_TEXT: cleaned }
    usedVoice = 'System.Speech'
  } else {
    cmd = 'spd-say'
    args = ['-l', resolvedLang, '-r', String(Math.max(-50, Math.min(50, Math.round((wpm - BASE_WPM) / 2)))), '--', cleaned]
    usedVoice = 'spd-say'
  }

  return new Promise((resolve) => {
    let done = false
    const finish = (outcome: SpeechOutcome) => { if (!done) { done = true; resolve(outcome) } }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(cmd, args, { windowsHide: true, stdio: 'ignore', env })
    } catch (err) {
      return finish({ ok: false, error: `朗读启动失败：${(err as Error)?.message ?? err}` })
    }
    liveProc = child
    child.on('error', (err) => {
      if (liveProc === child) liveProc = null
      finish({ ok: false, error: `系统朗读不可用：${err.message}` })
    })
    child.on('exit', (code) => {
      if (code) finish({ ok: false, error: '朗读失败，请检查系统是否已安装对应语音' })
      if (liveProc === child) liveProc = null
    })
    setTimeout(() => finish({
      ok: true,
      engine: 'system',
      fallback: usedFallback,
      ...(fallbackReason ? { fallbackReason } : {}),
      voice: usedVoice,
      lang: resolvedLang,
      wpm,
      chars: cleaned.length
    }), 120)
  })
}
