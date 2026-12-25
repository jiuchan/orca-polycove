// 面板端离线朗读管理器：直接持有系统 TTS 子进程以支持即时停止与 0.5x~2.0x 倍速。
import { spawn } from 'node:child_process'
import type { FlowPreferences, SpeechOutcome, TargetLanguage, VoiceCatalog } from '../contracts'

const IS_WIN = process.platform === 'win32'
const BASE_WPM = 180

export const FALLBACK_VOICE_CATALOG: VoiceCatalog = {
  en: [{ id: 'Samantha', locale: 'en_US', lang: 'en', title: 'Samantha（美音）' }],
  es: [{ id: 'Mónica', locale: 'es_ES', lang: 'es', title: 'Mónica（西班牙）' }],
  ja: [{ id: 'Kyoko', locale: 'ja_JP', lang: 'ja', title: 'Kyoko（日语）' }]
}

let liveProc: ReturnType<typeof spawn> | null = null

export function cleanTextForSpeech(raw: string): string {
  return String(raw ?? '')
    .replace(/!?\[[^\]\n]*\]\((?:orca-[a-z-]+|file):[^)\s]*\)/g, ' ')
    .replace(/<\/?seg\d+>/g, '')
    .replace(/\[\[#\d+\]\]/g, '')
    .replace(/[`*_~>#]/g, ' ')
    .replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1000)
}

function guessLanguage(text: string, hint: TargetLanguage): TargetLanguage {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja'
  if (/[¿¡ñÑáéíóúÁÉÍÓÚüÜ]/.test(text)) return 'es'
  return hint
}

export function haltLocalSpeech(): { ok: boolean } {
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
  opts?: { lang?: TargetLanguage; voice?: string; rate?: number; speed?: number; slow?: boolean }
): Promise<SpeechOutcome> {
  const cleaned = cleanTextForSpeech(text)
  if (!cleaned) return { ok: false, error: '没有可朗读的文本' }
  haltLocalSpeech()
  const resolvedLang = guessLanguage(cleaned, opts?.lang || prefs.targetLang || 'en')
  const defaultVoice = resolvedLang === 'es' ? prefs.voiceEs : resolvedLang === 'ja' ? prefs.voiceJa : prefs.voiceEn
  const factor = Number(opts?.speed)
  const rawRate = opts?.slow ? 135 : (Number.isFinite(factor) && factor > 0 ? BASE_WPM * factor : Number(opts?.rate ?? prefs.speechRate))
  const wpm = Number.isFinite(rawRate) ? Math.min(380, Math.max(80, Math.round(rawRate))) : BASE_WPM
  const requested = String(opts?.voice || defaultVoice || 'Samantha').trim()

  let cmd = ''
  let args: string[] = []
  let env: NodeJS.ProcessEnv = { PATH: process.env.PATH || '/usr/bin:/bin' }
  let usedVoice = requested

  if (process.platform === 'darwin') {
    const pool = catalog[resolvedLang] || catalog.en
    const hit = pool.find((v) => v.id.toLowerCase() === requested.toLowerCase())
    usedVoice = hit ? hit.id : (pool[0]?.id || FALLBACK_VOICE_CATALOG[resolvedLang][0].id)
    cmd = '/usr/bin/say'
    args = ['-v', usedVoice, '-r', String(wpm), '--', cleaned]
  } else if (IS_WIN) {
    const psSpeed = Math.max(-5, Math.min(5, Math.round((wpm - BASE_WPM) / 25)))
    cmd = 'powershell.exe'
    args = ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -AssemblyName System.Speech; $v = New-Object System.Speech.Synthesis.SpeechSynthesizer; $v.Rate = ${psSpeed}; $v.Speak($env:PC_SPEAK_TEXT)`]
    env = { SYSTEMROOT: process.env.SYSTEMROOT || 'C:\\Windows', PATH: process.env.PATH || '', PC_SPEAK_TEXT: cleaned }
    usedVoice = 'System.Speech'
  } else {
    cmd = 'spd-say'
    args = ['-r', String(Math.max(-50, Math.min(50, Math.round((wpm - BASE_WPM) / 2)))), '--', cleaned]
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
    child.on('exit', () => {
      if (liveProc === child) liveProc = null
    })
    setTimeout(() => finish({ ok: true, voice: usedVoice, lang: resolvedLang, wpm, chars: cleaned.length }), 120)
  })
}
