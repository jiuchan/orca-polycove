// PolyCove 的三种布局共用翻译、学习本与设置。
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Collapsible,
  EmptyState,
  files,
  Heading,
  IconButton,
  Input,
  KeyValue,
  plugin,
  Progress,
  read,
  Row,
  Select,
  Separator,
  set,
  Stack,
  Switch,
  Tab,
  Tabs,
  Text,
  Textarea,
  type PanelContext
} from 'orca'
import {
  DIRECTION_CATALOG,
  ENGINE_CATALOG,
  LANGUAGE_OPTIONS,
  LAYOUT_MODES,
  PLAYBACK_SPEEDS,
  type EngineId,
  type FlowPreferences,
  type FlowSnapshot,
  type OllamaModelEntry,
  type PhraseItem,
  type SpeechLanguage,
  type TargetLanguage,
  type TranslationDirection,
  type TtsEngineId,
  type UiLayoutMode,
  type VoiceCatalog
} from './contracts'
import { startPanelRefresh } from './core/panel-refresh.mjs'

const snapshot = atom<FlowSnapshot | null>(null)
const busy = atom(false)
const layoutMode = atom<UiLayoutMode>('workbench')
const workbenchTab = atom('translate')
const reviewSubTab = atom('cards')

// 翻译输入输出
const dir = atom<TranslationDirection>('zh2en')
const sourceText = atom('')
const resultText = atom('')
type TextSide = 'source' | 'result'
type VocabularyDraft = { side: TextSide; phrase: string; meaning: string }
const translating = atom<TextSide | null>(null)
const backTranslation = atom('')
const lastSpoken = atom<TextSide | null>(null)
const copied = atom<TextSide | 'back' | null>(null)
const draftEntry = atom<VocabularyDraft | null>(null)
const actionNote = atom<{ tone: 'success' | 'danger'; text: string } | null>(null)
let copyTimer: ReturnType<typeof setTimeout> | undefined
const metaHint = atom<string | null>(null)
const translateError = atom<string | null>(null)

// 学习本与闪卡复习
const phrases = atom<PhraseItem[]>([])
const phraseCounts = atom({ all: 0, en: 0, es: 0, ja: 0 })
const keyword = atom('')
const langFilter = atom<'all' | TargetLanguage>('all')
const phraseNotice = atom<{ tone: 'success' | 'danger' | 'neutral'; text: string } | null>(null)
const phraseSaveNote = atom<{ tone: 'success' | 'danger'; text: string } | null>(null)
const backupDir = atom('')
const backupSavedDir = atom('')
const backupDetected = atom<{ label: string; path: string }[]>([])
const backupLoaded = atom(false)
const backupWorking = atom<'load' | 'save' | 'run' | null>(null)
const backupNote = atom<{ tone: 'success' | 'danger'; text: string } | null>(null)
const driveAccounts = atom<string[] | null>(null)
const driveTarget = atom('')
const driveWorking = atom<'list' | 'upload' | null>(null)
const driveNote = atom<{ tone: 'success' | 'danger'; text: string } | null>(null)
const confirmWipe = atom(false)
const speechError = atom<string | null>(null)
const speechNotice = atom<string | null>(null)
const cardIndex = atom(0)
const revealMeaning = atom(false)

// 偏好设置
const targetLang = atom<TargetLanguage>('en')
const autoSaveNotes = atom(true)
const voiceEn = atom('Samantha')
const voiceEs = atom('Mónica')
const voiceJa = atom('Kyoko')
const speechRate = atom('180')
const ttsEngine = atom<TtsEngineId>('system')
const indexTtsEndpoint = atom('http://127.0.0.1:7862')
const indexTtsModel = atom('models/mlx-IndexTTS-2.5-8bit')
const indexTtsRefDir = atom('')
const ttsProbeNote = atom<{ tone: 'success' | 'danger'; text: string } | null>(null)
const ttsSaveNote = atom<{ tone: 'success' | 'danger'; text: string } | null>(null)
const ttsProbing = atom(false)
const voicePacks = atom<{ label: string; dir: string; langs: string[] }[]>([])
const voicePacksLoaded = atom(false)
const voicePackCustom = atom(false)
const catalog = atom<VoiceCatalog>({
  en: [{ id: 'Samantha', locale: 'en_US', lang: 'en', title: 'Samantha（美音）' }],
  es: [{ id: 'Mónica', locale: 'es_ES', lang: 'es', title: 'Mónica（西班牙）' }],
  ja: [{ id: 'Kyoko', locale: 'ja_JP', lang: 'ja', title: 'Kyoko（日语）' }]
})

// 引擎表单
const engine = atom<EngineId>('ollama')
const endpoint = atom('http://127.0.0.1:11434')
const model = atom('qwen3.5:9b-q4_K_M')
const timeoutSec = atom('45')
const keepAlive = atom('10m')
const anthropicVersion = atom('2023-06-01')
const keyDraft = atom('')
const localModels = atom<OllamaModelEntry[]>([])
const engineNotice = atom<{ tone: 'success' | 'danger' | 'neutral'; text: string } | null>(null)

// 安全与注入
const incognito = atom(false)
const guardSecrets = atom(true)
const cacheLimit = atom('500')
const confirmRelaunch = atom(false)
const securityNotice = atom<{ tone: 'success' | 'danger' | 'neutral'; text: string } | null>(null)

const findEngine = (id: EngineId) => ENGINE_CATALOG.find((x) => x.id === id) ?? ENGINE_CATALOG[0]
const langTone = (lang: TargetLanguage) => (lang === 'ja' ? 'accent' : lang === 'es' ? 'warning' : 'success')
const speedLabel = (wpm: string) => PLAYBACK_SPEEDS.find((s) => s.wpm === wpm)?.label ?? '1.0x'

function hydratePrefs(snap: FlowSnapshot): void {
  const p = snap.prefs
  set(layoutMode, p.layoutMode)
  set(engine, p.engine)
  set(endpoint, p.endpoint)
  set(model, p.model)
  set(timeoutSec, String(p.timeoutSec))
  set(keepAlive, p.ollamaKeepAlive)
  set(anthropicVersion, p.anthropicVersion)
  set(targetLang, p.targetLang)
  set(autoSaveNotes, p.autoSaveNotes)
  set(voiceEn, p.voiceEn)
  set(voiceEs, p.voiceEs)
  set(voiceJa, p.voiceJa)
  set(speechRate, String(p.speechRate))
  set(ttsEngine, p.ttsEngine === 'indextts' ? 'indextts' : 'system')
  set(indexTtsEndpoint, p.indexTtsEndpoint || 'http://127.0.0.1:7862')
  set(indexTtsModel, p.indexTtsModel || 'models/mlx-IndexTTS-2.5-8bit')
  set(indexTtsRefDir, p.indexTtsRefDir || '')
  set(incognito, p.incognito)
  set(guardSecrets, p.guardSecrets)
  set(cacheLimit, String(p.cacheLimit))
}

// 只保存当前分组，切换布局或设置语音时不提交其他页的草稿。
function collectPrefs(section: 'engine' | 'phrase' | 'security' | 'tts'): FlowPreferences {
  const saved = read(snapshot)!.prefs
  if (section === 'tts') return {
    ...saved,
    ttsEngine: read(ttsEngine),
    indexTtsEndpoint: read(indexTtsEndpoint).trim() || 'http://127.0.0.1:7862',
    indexTtsModel: read(indexTtsModel).trim() || 'models/mlx-IndexTTS-2.5-8bit',
    indexTtsRefDir: read(indexTtsRefDir).trim()
  }
  if (section === 'security') return {
    ...saved,
    incognito: read(incognito),
    guardSecrets: read(guardSecrets),
    cacheLimit: Number(read(cacheLimit)) || 500
  }
  if (section === 'phrase') return {
    ...saved,
    targetLang: read(targetLang),
    autoSaveNotes: read(autoSaveNotes),
    voiceEn: read(voiceEn),
    voiceEs: read(voiceEs),
    voiceJa: read(voiceJa),
    speechRate: Number(read(speechRate)) || 180,
    ttsEngine: read(ttsEngine),
    indexTtsEndpoint: read(indexTtsEndpoint).trim() || 'http://127.0.0.1:7862',
    indexTtsModel: read(indexTtsModel).trim() || 'models/mlx-IndexTTS-2.5-8bit',
    indexTtsRefDir: read(indexTtsRefDir).trim()
  }
  return {
    ...saved,
    engine: read(engine),
    endpoint: read(endpoint).trim(),
    model: read(model).trim(),
    timeoutSec: Number(read(timeoutSec)) || 45,
    ollamaKeepAlive: read(keepAlive).trim() || '10m',
    anthropicVersion: read(anthropicVersion).trim() || '2023-06-01'
  }
}

async function reloadPhrases(nextKeyword?: string, nextLang?: 'all' | TargetLanguage): Promise<void> {
  const query = { keyword: nextKeyword ?? read(keyword), lang: nextLang ?? read(langFilter), limit: 50 }
  try {
    const res = await plugin.request('pc.phrasesQuery', query)
    if (res.ok && query.keyword === read(keyword) && query.lang === read(langFilter)) {
      const current = read(phrases)[read(cardIndex)]
      if (current?.id !== res.items[read(cardIndex)]?.id) set(revealMeaning, false)
      set(phrases, res.items)
      set(phraseCounts, res.counts)
      if (read(cardIndex) >= res.items.length) set(cardIndex, 0)
    }
  } catch {}
}

async function reloadVoices(): Promise<void> {
  try {
    const res = await plugin.request('pc.voices')
    if (res.ok && res.catalog) set(catalog, res.catalog)
  } catch {}
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('pc.updated', (snap) => set(snapshot, snap)))
  ctx.subscriptions.push(plugin.on('pc.speechState', (event) => {
    if (event.state === 'error') { set(speechError, event.error || '朗读失败'); set(speechNotice, null) }
    else if (event.state === 'synthesizing') { set(speechError, null); set(speechNotice, 'IndexTTS 正在合成，首次加载可能需要几分钟；可随时停止。') }
    else if (event.state === 'playing') {
      set(speechNotice, '已开始朗读')
      if (event.fallbackReason && !/极短词|文本较长/.test(event.fallbackReason)) set(speechError, `IndexTTS 已回退系统语音：${event.fallbackReason}`)
    } else { set(speechNotice, null) }
  }))
  let hydrated = false
  ctx.subscriptions.push(startPanelRefresh({
    signal: ctx.signal,
    isVisible: () => read(ctx.visible),
    isBusy: () => read(busy),
    request: (signal: AbortSignal) => plugin.request('pc.snapshot', undefined, { signal, timeoutMs: 10000 }),
    apply: (snap: FlowSnapshot) => {
      set(snapshot, snap)
      if (!hydrated) {
        hydrated = true
        hydratePrefs(snap)
        if (snap.prefs.engine === 'ollama' && snap.ollamaOnline) void scanModels(true)
      }
    }
  }))
  void reloadPhrases('', 'all')
  void reloadVoices()
  ctx.subscriptions.push({ dispose: () => {
    clearTimeout(copyTimer)
  } })
}

async function withBusySnapshot(promise: Promise<FlowSnapshot>): Promise<FlowSnapshot> {
  set(busy, true)
  try {
    const snap = await promise
    set(snapshot, snap)
    return snap
  } finally {
    set(busy, false)
  }
}

async function changeLayout(next: UiLayoutMode): Promise<void> {
  const snap = read(snapshot)
  if (read(layoutMode) === next || !snap || read(busy)) return
  set(layoutMode, next)
  set(revealMeaning, false)
  if (next === 'review') {
    set(reviewSubTab, 'cards')
    void reloadPhrases()
  }
  set(confirmWipe, false)
  set(confirmRelaunch, false)
  try {
    const updated = await withBusySnapshot(plugin.request('pc.savePrefs', { prefs: { ...snap.prefs, layoutMode: next } }))
    set(layoutMode, updated.prefs.layoutMode)
  } catch {
    set(layoutMode, snap.prefs.layoutMode)
  }
}

function selectEngine(nextId: string): void {
  const next = (ENGINE_CATALOG.some((x) => x.id === nextId) ? nextId : 'ollama') as EngineId
  const prevMeta = findEngine(read(engine))
  const nextMeta = findEngine(next)
  if (next !== read(engine)) set(keyDraft, '')
  set(engine, next)
  set(engineNotice, null)
  const curEndpoint = read(endpoint).trim()
  if (!curEndpoint || curEndpoint === prevMeta.defaultEndpoint || (next === 'ollama' && !/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(curEndpoint))) {
    set(endpoint, nextMeta.defaultEndpoint)
  }
  if (!read(model).trim() || read(model) === prevMeta.defaultModel) set(model, nextMeta.defaultModel)
  if (next === 'ollama') void scanModels(true)
}

async function scanModels(silent = false): Promise<void> {
  if (!silent) set(engineNotice, { tone: 'neutral', text: '正在扫描本机模型…' })
  try {
    const url = read(endpoint).trim()
    const res = await plugin.request('pc.ollamaModels', { endpoint: url })
    if (read(engine) !== 'ollama' || url !== read(endpoint).trim()) return
    if (res.ok) {
      const compatible = /\/v1\/?$/.test(url)
      if (compatible) set(engine, 'openai')
      set(localModels, res.models)
      if (!silent) set(engineNotice, { tone: 'success', text: `已发现 ${res.models.length} 个可用模型${compatible ? '，已识别为 OpenAI 兼容接口，请保存设置' : ''}` })
      if (res.models.length && !res.models.some((m) => m.name === read(model))) set(model, res.models[0].name)
    } else if (!silent) {
      set(engineNotice, { tone: 'danger', text: `扫描失败：${res.error ?? '无法连接 Ollama'}` })
    }
  } catch (err) {
    if (!silent) set(engineNotice, { tone: 'danger', text: `扫描失败：${(err as Error)?.message ?? err}` })
  }
}

function stampNow(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

async function saveEnginePrefs(): Promise<void> {
  if (read(busy)) return
  const key = read(keyDraft).trim()
  set(engineNotice, null)
  const snap = await withBusySnapshot(plugin.request('pc.savePrefs', {
    prefs: collectPrefs('engine'),
    ...(key ? { apiKey: key } : {})
  }))
  if (snap.lastError) {
    set(engineNotice, { tone: 'danger', text: `保存失败：${snap.lastError}` })
    return
  }
  set(keyDraft, '')
  const meta = findEngine(snap.prefs.engine)
  set(engineNotice, {
    tone: 'success',
    text: `${!meta.needsKey ? '已保存（本地免 Key）' : key ? '已保存，API Key 已加密存储' : '已保存'} · ${stampNow()}`
  })
}

async function saveNoticePrefs(target: 'phrase' | 'security'): Promise<void> {
  if (read(busy)) return
  if (target === 'phrase') set(phraseSaveNote, null)
  else set(securityNotice, null)
  const snap = await withBusySnapshot(plugin.request('pc.savePrefs', { prefs: collectPrefs(target) }))
  const note = snap.lastError
    ? { tone: 'danger' as const, text: `保存失败：${snap.lastError}` }
    : { tone: 'success' as const, text: `${target === 'phrase' ? '学习与发音设置已保存' : '安全设置已保存'} · ${stampNow()}` }
  if (target === 'phrase') {
    set(phraseSaveNote, note)
    set(phraseNotice, note)
  } else {
    set(securityNotice, note)
  }
}

async function runProbe(): Promise<void> {
  if (read(busy)) return
  set(busy, true)
  set(engineNotice, { tone: 'neutral', text: '正在测试连通性…' })
  try {
    const res = await plugin.request('pc.probe')
    set(engineNotice, res.ok
      ? { tone: 'success', text: `连通正常（${res.ms} ms · ${res.model}）：${res.text}` }
      : { tone: 'danger', text: `测试失败：${res.error ?? '未知错误'}` })
  } finally {
    set(busy, false)
  }
}

async function removeApiKey(): Promise<void> {
  if (read(busy)) return
  await withBusySnapshot(plugin.request('pc.removeKey'))
  set(engineNotice, { tone: 'neutral', text: '已移除 API Key' })
}

function oppositeDirection(current: TranslationDirection): TranslationDirection {
  const direction = DIRECTION_CATALOG.find((item) => item.value === current)
  return DIRECTION_CATALOG.find((item) => item.lang === direction?.lang && item.value !== current)!.value
}

async function executeTranslate(side: TextSide = 'source'): Promise<void> {
  const back = side === 'result'
  const text = read(back ? resultText : sourceText).trim()
  if (!text || read(busy)) return
  const direction = back ? oppositeDirection(read(dir)) : read(dir)
  set(busy, true)
  set(translating, side)
  set(translateError, null)
  set(actionNote, null)
  set(backTranslation, '')
  set(copied, null)
  try {
    const res = await plugin.request('pc.translate', {
      text, dir: direction, ...(back ? { preview: true } : {})
    }, { timeoutMs: 120000 })
    if (!res.ok || !res.text?.trim()) throw new Error(res.error || '没有可用译文')
    if (back) {
      set(backTranslation, res.text)
    } else {
      set(resultText, res.text)
      set(lastSpoken, null)
      set(metaHint, res.cached ? '来自缓存' : res.ms != null ? `${res.ms} ms` : null)
      void reloadPhrases()
    }
  } catch (err) {
    set(translateError, `${back ? '回译' : '翻译'}失败：${(err as Error)?.message ?? err}`)
  } finally {
    set(translating, null)
    set(busy, false)
  }
}

async function copyField(side: TextSide | 'back', text: string) {
  if (!text.trim()) return
  set(actionNote, null)
  try {
    const result = await plugin.request('pc.copy', { text })
    if (!result.ok) throw new Error(result.error || '复制失败')
    if (text !== read(side === 'source' ? sourceText : side === 'result' ? resultText : backTranslation)) return
    clearTimeout(copyTimer)
    set(copied, side)
    copyTimer = setTimeout(() => set(copied, null), 1800)
  } catch (error) {
    set(actionNote, { tone: 'danger', text: (error as Error)?.message || '复制失败' })
  }
}

function editVocabulary(side: TextSide) {
  const fromChinese = read(dir).startsWith('zh2')
  set(actionNote, null)
  set(draftEntry, {
    side,
    phrase: read(fromChinese ? resultText : sourceText).trim(),
    meaning: read(fromChinese ? sourceText : resultText).trim()
  })
}

async function saveVocabulary() {
  const entry = read(draftEntry)
  if (read(busy) || !entry || read(snapshot)?.prefs.incognito) return
  set(busy, true)
  set(actionNote, null)
  try {
    const res = await plugin.request('pc.addPhrase', {
      dir: read(dir), phrase: entry.phrase.trim(), meaning: entry.meaning.trim()
    })
    if (!res.ok) throw new Error(res.error || '收录失败')
    set(draftEntry, null)
    set(actionNote, { tone: 'success', text: res.merged ? '学习本中已有这条记录' : '已加入学习本' })
    await reloadPhrases()
  } catch (error) {
    set(actionNote, { tone: 'danger', text: (error as Error)?.message || '收录失败' })
  } finally {
    set(busy, false)
  }
}

async function speak(text: string, lang: SpeechLanguage, slow = false): Promise<void> {
  const cleaned = text.trim()
  if (!cleaned) return
  set(speechError, null)
  const voice = lang === 'zh' ? 'Tingting' : lang === 'es' ? read(voiceEs) : lang === 'ja' ? read(voiceJa) : read(voiceEn)
  try {
    const res = await plugin.request('pc.speak', {
      text: cleaned,
      lang,
      voice,
      rate: Number(read(speechRate)) || 180,
      slow
    }, { timeoutMs: 65000 })
    if (!res.ok) set(speechError, res.error ?? '朗读失败')
    else if (res.pending) set(speechNotice, 'IndexTTS 正在合成，首次加载可能需要几分钟；可随时停止。')
    else if (res.fallback && res.fallbackReason && !/极短词|文本较长/.test(res.fallbackReason)) {
      set(speechError, `IndexTTS 已回退系统语音：${res.fallbackReason}`)
    }
  } catch (err) {
    set(speechError, `朗读失败：${(err as Error)?.message ?? err}`)
  }
}

async function haltAudio(): Promise<void> {
  set(speechError, null)
  set(speechNotice, null)
  await plugin.request('pc.haltSpeech').catch(() => undefined)
}

async function deletePhrase(id: string): Promise<void> {
  const res = await plugin.request('pc.phrasesRemove', { id })
  if (res.ok) {
    await reloadPhrases()
    set(phraseNotice, { tone: 'neutral', text: '已删除该条目' })
  } else {
    set(phraseNotice, { tone: 'danger', text: res.error ?? '删除失败' })
  }
}

async function wipeAllPhrases(): Promise<void> {
  if (read(busy)) return
  set(busy, true)
  try {
    set(confirmWipe, false)
    const res = await plugin.request('pc.phrasesWipe')
    if (res.ok) {
      set(phrases, [])
      set(phraseCounts, { all: 0, en: 0, es: 0, ja: 0 })
      set(cardIndex, 0)
      set(phraseNotice, { tone: 'success', text: `已清空 ${res.removed ?? 0} 条记录` })
    } else {
      set(phraseNotice, { tone: 'danger', text: res.error ?? '清空失败' })
    }
  } finally {
    set(busy, false)
  }
}

async function exportNotes(format: 'md' | 'csv'): Promise<void> {
  set(phraseNotice, null)
  try {
    const res = await plugin.request('pc.phrasesExport', { format })
    if (!res.ok || typeof res.content !== 'string') {
      set(phraseNotice, { tone: 'danger', text: res.error ?? '导出失败' })
      return
    }
    const dialog = await files.saveAs({
      suggestedName: res.suggestedName || `polycove-study-notes.${format}`,
      mimeType: res.mimeType || 'text/plain;charset=utf-8',
      data: res.content
    })
    if (dialog.status === 'saved') {
      set(phraseNotice, { tone: 'success', text: `已导出 ${res.count ?? 0} 条（${format.toUpperCase()}）` })
    }
  } catch (err) {
    set(phraseNotice, { tone: 'danger', text: `导出失败：${(err as Error)?.message ?? err}` })
  }
}

async function migrateLegacyNotes(): Promise<void> {
  if (read(busy)) return
  set(busy, true)
  try {
    const res = await plugin.request('pc.importLegacy')
    if (res.ok) {
      await reloadPhrases()
      set(phraseNotice, { tone: 'success', text: `已从旧版导入 ${res.imported} 条记录` })
    } else {
      set(phraseNotice, { tone: 'danger', text: res.error ?? '导入失败' })
    }
  } finally {
    set(busy, false)
  }
}

async function clearCacheNow(): Promise<void> {
  if (read(busy)) return
  set(busy, true)
  try {
    const res = await plugin.request('pc.clearCache')
    set(securityNotice, { tone: 'success', text: `已清理 ${res.cacheRemoved} 条缓存${res.originsCleared ? '与原文映射' : ''}` })
    set(snapshot, await plugin.request('pc.snapshot'))
  } finally {
    set(busy, false)
  }
}

function triggerRelaunch(): void {
  if (!read(confirmRelaunch)) {
    set(confirmRelaunch, true)
    return
  }
  set(confirmRelaunch, false)
  void withBusySnapshot(plugin.request('pc.relaunchHost')).catch(() => undefined)
}

function phraseMeta(item: PhraseItem): string {
  const from = item.origin === 'compose' ? '对话发送' : item.origin === 'message' ? '消息译文' : '工作台'
  const d = new Date(item.updatedAt)
  const p2 = (n: number) => String(n).padStart(2, '0')
  return `${from} · ${d.getMonth() + 1}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}${item.hits > 1 ? ` · ×${item.hits}` : ''}`
}

function resetTranslation(text: string) {
  set(copied, null)
  set(backTranslation, '')
  set(lastSpoken, null)
  set(draftEntry, null)
  set(actionNote, null)
  set(sourceText, text)
  set(resultText, '')
  set(metaHint, null)
  set(translateError, null)
  set(speechError, null)
}

function reverseTranslation() {
  const source = read(sourceText)
  const result = read(resultText)
  set(dir, oppositeDirection(read(dir)))
  resetTranslation(result || source)
  if (result) set(resultText, source)
}

function SpeedPicker(label: string, hidden = false) {
  return (
    <Select
      label={label}
      labelHidden={hidden}
      value={PLAYBACK_SPEEDS.some((s) => s.wpm === read(speechRate)) ? read(speechRate) : '180'}
      options={PLAYBACK_SPEEDS.map((s) => ({ value: s.wpm, label: s.label }))}
      onChange={(value) => set(speechRate, value)}
    />
  )
}

const languageNames = { zh: '中文', en: '英语', es: '西语', ja: '日语' }

function Playback(text: string, lang: TargetLanguage) {
  const language = languageNames[lang]
  return (
    <Row align="center" justify="between" gap="none" wrap>
      <Row align="center" gap="xs">
        <Button size="xs" variant="outline" disabled={!text} onPress={() => void speak(text, lang)}>
          {`朗读${language}`}
        </Button>
        {SpeedPicker('倍速', true)}
      </Row>
      <Row align="center" gap="none">
        <Button size="xs" variant="ghost" tooltip="以 0.75 倍速朗读" disabled={!text} onPress={() => void speak(text, lang, true)}>慢读</Button>
        <IconButton size="xs" variant="ghost" label="停止朗读" icon="stop" onPress={() => void haltAudio()} />
      </Row>
    </Row>
  )
}

function EngineStatus(hint?: string | null) {
  const snap = read(snapshot)
  if (!snap) return <Text size="xs" muted>正在连接引擎…</Text>
  const local = snap.prefs.engine === 'ollama'
  const online = local ? snap.ollamaOnline : snap.ready
  const linked = snap.overlayEnabled && snap.bridgeRunning && snap.debugPortOpen
  const offlineText = local ? '本机未连接' : '待配置'
  const readyText = local ? '本机就绪' : '已配置'
  const status = !online ? offlineText : linked ? '原位已连' : readyText
  const engineName = findEngine(snap.prefs.engine).title
  return (
    <Box direction="row" align="center" gap="sm" justify="between">
      <Box shrink={false}><Badge tone={online ? 'success' : 'warning'}>{status}</Badge></Box>
      <Text size="xs" muted truncate>{[hint, engineName, snap.prefs.model].filter(Boolean).join(' · ')}</Text>
    </Box>
  )
}

function CopyButton(side: TextSide | 'back', label: string, text: string) {
  const done = read(copied) === side
  return (
    <IconButton size="xs" variant="ghost" icon={done ? 'check' : 'copy'} label={`复制${label}`}
      tone={done ? 'success' : 'neutral'} tooltip={done ? '已复制' : `复制${label}`}
      disabled={!text.trim()} onPress={() => void copyField(side, text)} />
  )
}

function TranslationField(side: TextSide, lang: SpeechLanguage, compact: boolean) {
  const input = side === 'source'
  const text = read(input ? sourceText : resultText)
  const label = input ? '原文' : '译文'
  const language = languageNames[lang]
  const empty = !text.trim()
  const snap = read(snapshot)
  const pending = read(translating)
  const shortcut = typeof navigator !== 'undefined' && !/Mac/i.test(navigator.platform) ? 'Ctrl + Enter' : '⌘ + Enter'
  return (
    <Stack gap="xs">
      <Row align="center" justify="between" gap="none" wrap>
        <Text size="sm" weight="medium">{label}</Text>
        <Row gap="none" align="center">
          {CopyButton(side, label, text)}
          <Button size="xs" variant="ghost" disabled={empty} tooltip={`朗读${label}`} onPress={() => {
            set(lastSpoken, side)
            void speak(text, lang)
          }}>{`朗读${language}`}</Button>
          <Button key={`save-${side}`} size="xs" variant="ghost" icon="book"
            tooltip={snap?.prefs.incognito ? '无痕模式下暂停收录' : `从${label}摘录到学习本`}
            disabled={empty || read(busy) || !snap || snap.prefs.incognito}
            onPress={() => editVocabulary(side)}>收录</Button>
          <Button size="xs" tone="accent" variant={input ? 'solid' : 'outline'}
            tooltip={input ? shortcut : '译回原文语言，对照查看'}
            disabled={empty || read(busy)} onPress={() => void executeTranslate(side)}>
            {pending === side ? '…' : input ? '翻译' : '回译'}
          </Button>
        </Row>
      </Row>
      {input ? (
        <Textarea label="原文" labelHidden value={text} rows={compact ? 3 : 5}
          placeholder={`输入${language}（${shortcut} 翻译）`} disabled={!!pending}
          onChange={resetTranslation} onSubmit={() => void executeTranslate()} />
      ) : (
        <Textarea label="译文" labelHidden value={text} rows={compact ? 3 : 5}
          placeholder={pending === 'source' ? '正在翻译…' : `${language}译文`} />
      )}
    </Stack>
  )
}

function VocabularyEditor(entry: VocabularyDraft, lang: TargetLanguage) {
  const isBusy = read(busy)
  const incognito = read(snapshot)?.prefs.incognito
  const note = read(actionNote)
  const foreignFirst = (entry.side === 'result') === read(dir).startsWith('zh2')
  const field = (key: 'phrase' | 'meaning') => (
    <Textarea key={key} label={key === 'phrase' ? `${languageNames[lang]}词句` : '中文释义'} rows={3}
      value={entry[key]} disabled={isBusy} placeholder={key === 'phrase' ? '输入要复习的词句' : '输入中文释义'}
      onChange={(value) => {
        set(draftEntry, { ...(read(draftEntry) ?? entry), [key]: value })
        set(actionNote, null)
      }} />
  )
  return (
    <Stack gap="sm">
      <Heading level={3}>{entry.side === 'source' ? '摘录原文' : '摘录译文'}</Heading>
      <Text size="xs" muted>可只保留需要复习的词句，修改不会影响原文和译文。</Text>
      {field(foreignFirst ? 'phrase' : 'meaning')}
      {field(foreignFirst ? 'meaning' : 'phrase')}
      {incognito ? <Text size="xs" tone="warning">无痕模式下暂停收录</Text> : null}
      {note ? <Text size="sm" tone={note.tone}>{note.text}</Text> : null}
      <Row justify="end" gap="sm" wrap>
        <Button size="sm" variant="ghost" disabled={isBusy} onPress={() => {
          set(draftEntry, null)
          set(actionNote, null)
        }}>取消</Button>
        <Button size="sm" tone="accent" disabled={isBusy || incognito || !entry.phrase.trim() || !entry.meaning.trim()}
          onPress={() => void saveVocabulary()}>加入学习本</Button>
      </Row>
    </Stack>
  )
}

function TranslatorSection(compact: boolean) {
  const direction = DIRECTION_CATALOG.find((item) => item.value === read(dir)) ?? DIRECTION_CATALOG[0]
  const draft = read(draftEntry)
  if (draft) return VocabularyEditor(draft, direction.lang)
  const fromChinese = direction.value.startsWith('zh2')
  const from = fromChinese ? 'zh' : direction.lang
  const to = fromChinese ? direction.lang : 'zh'
  const source = read(sourceText)
  const result = read(resultText)
  const back = read(backTranslation)
  const pending = !!read(translating)
  const err = read(translateError)
  const note = read(actionNote)
  const slowSource = (read(lastSpoken) ?? (fromChinese && result ? 'result' : 'source')) === 'source'
  return (
    <Stack gap={compact ? 'xs' : 'sm'}>
      <Row align="center" gap="xs" justify="between">
        <Row align="center" gap="xs">
          <Select
            label="方向"
            labelHidden
            value={direction.value}
            disabled={pending}
            options={DIRECTION_CATALOG.map(({ value, label }) => ({ value, label }))}
            onChange={(value) => {
              const next = DIRECTION_CATALOG.find((item) => item.value === value)
              if (!next || next.value === direction.value) return
              set(dir, next.value)
              resetTranslation(source)
            }}
          />
          <Button size="xs" variant="ghost" tooltip="切换翻译方向，对调原文和译文" disabled={pending} onPress={reverseTranslation}>⇄ 换向</Button>
        </Row>
        <IconButton size="xs" variant="ghost" icon="close" label="清空" tooltip="清空原文和译文" disabled={pending || !source} onPress={() => resetTranslation('')} />
      </Row>
      {TranslationField('source', from, compact)}
      {TranslationField('result', to, compact)}
      {err ? <Callout tone="danger">{err}</Callout> : null}
      {back ? (
        <Box border background="muted" padding="sm" gap="xs" radius="md">
          <Row justify="between" align="center">
            <Text size="sm" weight="medium">回译对照</Text>
            <Row gap="xs">
              {CopyButton('back', '回译', back)}
              <IconButton size="xs" variant="ghost" icon="play" label="朗读回译" onPress={() => void speak(back, from)} />
              <IconButton size="xs" variant="ghost" icon="close" label="关闭回译" onPress={() => set(backTranslation, '')} />
            </Row>
          </Row>
          <Text size="sm">{back}</Text>
        </Box>
      ) : null}
      {note ? <Text size="xs" tone={note.tone}>{note.text}</Text> : null}
      <Row align="center" justify="between" gap="xs">
        <Row align="center" gap="xs">
          <Text size="xs" muted>语速</Text>
          {SpeedPicker('倍速', true)}
        </Row>
        <Row gap="xs" align="center">
          <Button size="xs" variant="ghost" disabled={!source.trim()} tooltip={slowSource ? '0.75x 朗读原文' : '0.75x 朗读译文'}
            onPress={() => void speak(slowSource ? source : result, slowSource ? from : to, true)}>慢读</Button>
          <IconButton size="xs" variant="ghost" label="停止朗读" icon="stop" onPress={() => void haltAudio()} />
        </Row>
      </Row>
      {!compact ? <Separator /> : null}
      {EngineStatus(read(metaHint))}
    </Stack>
  )
}

async function loadBackupInfo() {
  if (read(backupWorking)) return
  set(backupWorking, 'load')
  set(backupNote, null)
  try {
    const result = await plugin.request('pc.backupInfo')
    if (!result.ok) throw new Error(result.error)
    set(backupSavedDir, result.dir)
    if (!read(backupDir) || !read(backupLoaded)) set(backupDir, result.dir)
    set(backupDetected, result.detected)
    set(backupLoaded, true)
    await reloadPhrases()
  } catch (err) {
    set(backupDetected, [])
    set(backupNote, { tone: 'danger', text: (err as Error).message })
  } finally {
    set(backupWorking, null)
  }
}

async function saveBackupDir() {
  if (read(backupWorking)) return
  set(backupWorking, 'save')
  set(backupNote, null)
  try {
    const result = await plugin.request('pc.backupSaveDir', { dir: read(backupDir) })
    if (!result.ok) throw new Error(result.error)
    set(backupDir, result.dir)
    set(backupSavedDir, result.dir)
    set(backupNote, { tone: 'success', text: result.dir ? `已保存备份路径：${result.dir}` : '已清空备份路径' })
  } catch (err) {
    set(backupNote, { tone: 'danger', text: (err as Error).message })
  } finally {
    set(backupWorking, null)
  }
}

async function runFolderBackup() {
  const dir = read(backupDir).trim()
  const count = read(phraseCounts).all
  if (read(backupWorking) || !dir || !count || read(snapshot)?.prefs.incognito) return
  set(backupWorking, 'run')
  set(backupNote, null)
  try {
    const result = await plugin.request('pc.backupRun', { dir, count }, { timeoutMs: 30000 })
    if (!result.ok) throw new Error(result.error)
    set(backupSavedDir, dir)
    set(backupNote, { tone: 'success', text: `已备份 ${count} 条到 ${result.path}` })
  } catch (err) {
    set(backupNote, { tone: 'danger', text: (err as Error).message })
  } finally {
    set(backupWorking, null)
  }
}

function formatDetectedLabel(label: string): string {
  if (/^OneDrive$/i.test(label)) return '个人 OneDrive（推荐）'
  if (/SharedLibraries/i.test(label)) return '共享库 OneDrive（慎选）'
  const stripped = label.replace(/^OneDrive[-_]/i, '').trim()
  return stripped ? `OneDrive · ${stripped}` : label
}

function LocalBackup(total: number) {
  const dir = read(backupDir)
  const detected = read(backupDetected)
  const note = read(backupNote)
  const working = read(backupWorking)
  const trimmed = dir.trim()
  const matched = detected.find((item) => item.path === trimmed)?.path ?? '__custom__'
  return (
    <Box border padding="sm" radius="md" background="card" gap="sm">
      <Row justify="between" align="center" gap="xs">
        <Text size="sm" weight="medium">OneDrive / 本地备份</Text>
        <IconButton size="xs" variant="ghost" icon="refresh" label="检测 OneDrive 目录" tooltip="重新扫描本机 OneDrive 目录"
          disabled={!!working} onPress={() => void loadBackupInfo()} />
      </Row>
      {read(snapshot)?.prefs.incognito ? (
        <Text size="xs" tone="warning">无痕模式下暂停备份</Text>
      ) : (
        <Stack gap="xs">
          {detected.length ? (
            <Select
              label="快速选择 OneDrive"
              value={matched}
              disabled={!!working}
              options={[
                { value: '__custom__', label: '自定义路径' },
                ...detected.map((item) => ({ value: item.path, label: formatDetectedLabel(item.label) }))
              ]}
              onChange={(val) => {
                if (val !== '__custom__') {
                  set(backupDir, val)
                  set(backupNote, null)
                }
              }}
            />
          ) : null}
          <Input
            label="备份文件夹路径"
            value={dir}
            placeholder="~/OneDrive/PolyCove"
            disabled={!!working}
            onChange={(v) => { set(backupDir, v); set(backupNote, null) }}
          />
          {trimmed ? <Text size="xs" muted>{`目标：${trimmed}/（自动同步）`}</Text> : null}
          <Row gap="xs" justify="between" align="center">
            <Button size="xs" variant="outline" disabled={!!working || dir === read(backupSavedDir)} onPress={() => void saveBackupDir()}>
              {working === 'save' ? '保存中…' : '保存路径'}
            </Button>
            <Button
              size="sm"
              tone="accent"
              icon="upload"
              disabled={!trimmed || !total || !!working || read(busy)}
              onPress={() => void runFolderBackup()}
            >
              {working === 'run' ? '备份中…' : total ? `确认备份（${total} 条）` : '确认备份'}
            </Button>
          </Row>
        </Stack>
      )}
      {note ? <Text size="xs" tone={note.tone}>{note.text}</Text> : null}
    </Box>
  )
}

async function listDriveAccounts() {
  if (read(driveWorking)) return
  set(driveWorking, 'list')
  set(driveTarget, '')
  set(driveNote, null)
  try {
    const result = await plugin.request('pc.driveList')
    if (!result.ok) throw new Error(result.error)
    set(driveAccounts, result.remotes)
    await reloadPhrases()
  } catch (err) {
    set(driveAccounts, [])
    set(driveNote, { tone: 'danger', text: (err as Error).message })
  } finally {
    set(driveWorking, null)
  }
}

async function uploadVocabulary() {
  const remote = read(driveTarget)
  const count = read(phraseCounts).all
  if (read(driveWorking) || !remote || !count || read(snapshot)?.prefs.incognito) return
  set(driveWorking, 'upload')
  set(driveNote, null)
  try {
    const result = await plugin.request('pc.driveBackup', { remote, count }, { timeoutMs: 115000 })
    if (!result.ok) throw new Error(result.error)
    set(driveNote, { tone: 'success', text: `已备份 ${count} 条到 ${result.path}` })
    set(driveTarget, '')
  } catch (err) {
    set(driveNote, { tone: 'danger', text: (err as Error).message })
  } finally {
    set(driveWorking, null)
  }
}

function DriveBackup(total: number) {
  const remotes = read(driveAccounts)
  const remote = read(driveTarget)
  const note = read(driveNote)
  const working = read(driveWorking)
  return (
    <Collapsible title="Google Drive 备份">
      <Stack gap="xs">
        {read(snapshot)?.prefs.incognito ? <Text size="xs" tone="warning">无痕模式下暂停云端备份</Text> : (
          <Stack gap="xs">
            <Button size="xs" variant="outline" icon="refresh" disabled={!!working} onPress={() => void listDriveAccounts()}>
              {working === 'list' ? '检测中…' : '检测 rclone 连接'}
            </Button>
            {remotes?.length ? (
              <Stack gap="xs">
                <Select label="Google Drive 连接" value={remote || ':'} disabled={!!working}
                  options={[{ value: ':', label: '选择备份位置' }, ...remotes.map((name) => ({ value: name, label: name }))]}
                  onChange={(name) => { set(driveTarget, name === ':' ? '' : name); set(driveNote, null) }} />
                {remote ? <Text size="xs" muted>{`目标：${remote}:PolyCove/ · 全部 ${total} 条`}</Text> : null}
                <Button size="sm" icon="upload" disabled={!remote || !total || !!working || read(busy)}
                  onPress={() => void uploadVocabulary()}>{working === 'upload' ? '上传中…' : '确认上传'}</Button>
              </Stack>
            ) : (
              <Text size="xs" muted>{remotes && !note ? '没有找到 Google Drive 连接。' : ''}需在终端运行 rclone config 配置 Google Drive（推荐 drive.file）。</Text>
            )}
          </Stack>
        )}
        {note ? <Text size="xs" tone={note.tone}>{note.text}</Text> : null}
      </Stack>
    </Collapsible>
  )
}

function BackupExportSection() {
  const snap = read(snapshot)
  const isBusy = read(busy) || !snap
  const total = read(phraseCounts).all
  return (
    <Stack gap="sm">
      <Row gap="xs" wrap>
        <Button size="xs" variant="outline" icon="download" disabled={!total} onPress={() => void exportNotes('md')}>导出 MD</Button>
        <Button size="xs" variant="outline" icon="download" disabled={!total} onPress={() => void exportNotes('csv')}>导出 CSV</Button>
        {snap?.digest.hasLegacyNotes ? (
          <Button size="xs" variant="outline" icon="upload" disabled={isBusy} onPress={() => void migrateLegacyNotes()}>导入旧记录</Button>
        ) : null}
      </Row>
      <Text size="xs" muted>{`每次备份导出全部 ${total} 条记录为带日期的 CSV；草稿与密钥不包含在内。`}</Text>
      {LocalBackup(total)}
      {DriveBackup(total)}
      <Text size="xs" muted>{snap?.digest.notesPath ?? '~/.orca/polycove/study-notes.md'}</Text>
    </Stack>
  )
}

async function probeIndexTtsService() {
  if (read(ttsProbing)) return
  set(ttsProbing, true)
  set(ttsProbeNote, null)
  try {
    const res = await plugin.request('pc.ttsProbe', { endpoint: read(indexTtsEndpoint) })
    if (!res.ok) set(ttsProbeNote, { tone: 'danger', text: res.error || '服务不可用' })
    else {
      const langs = res.languages?.length ? ` · 语种 ${res.languages.join('/')}` : ''
      set(ttsProbeNote, { tone: 'success', text: `IndexTTS 在线${res.model ? `（${res.model}）` : ''}${langs}` })
    }
  } catch (err) {
    set(ttsProbeNote, { tone: 'danger', text: (err as Error).message })
  } finally {
    set(ttsProbing, false)
  }
}

async function saveTtsPrefs() {
  if (read(busy) || !read(snapshot)) return
  set(ttsSaveNote, null)
  const snap = await withBusySnapshot(plugin.request('pc.savePrefs', { prefs: collectPrefs('tts') }))
  if (snap) {
    set(ttsSaveNote, snap.lastError
      ? { tone: 'danger', text: `保存失败：${snap.lastError}` }
      : {
          tone: 'success',
          text: snap.prefs.ttsEngine === 'indextts'
            ? `已保存并启用 IndexTTS 2.5 · ${stampNow()}`
            : `已保存，当前使用系统原生语音 · ${stampNow()}`
        })
  }
}

async function loadVoicePacks() {
  try {
    const res = await plugin.request('pc.voicePacks')
    if (res.ok) {
      set(voicePacks, res.packs)
      set(voicePacksLoaded, true)
    }
  } catch {}
}

function IndexTtsSection() {
  const snap = read(snapshot)
  const isBusy = read(busy) || !snap
  const saved = snap?.prefs
  const enabled = read(ttsEngine) === 'indextts'
  const packs = read(voicePacks)
  const curDir = read(indexTtsRefDir).trim()
  const matchedPack = packs.find((p) => p.dir === curDir)
  const showCustom = read(voicePackCustom) || (!!curDir && !matchedPack)
  const selectVal = showCustom ? '__custom__' : (matchedPack ? (matchedPack.dir || '__default__') : (curDir ? '__custom__' : '__default__'))
  const changed = !saved ||
    (read(ttsEngine) !== (saved.ttsEngine === 'indextts' ? 'indextts' : 'system')) ||
    (read(indexTtsEndpoint).trim() || 'http://127.0.0.1:7862') !== (saved.indexTtsEndpoint || 'http://127.0.0.1:7862') ||
    (read(indexTtsModel).trim() || 'models/mlx-IndexTTS-2.5-8bit') !== (saved.indexTtsModel || 'models/mlx-IndexTTS-2.5-8bit') ||
    curDir !== (saved.indexTtsRefDir || '')
  const probeNote = read(ttsProbeNote)
  const saveNote = read(ttsSaveNote)
  const options = packs.length
    ? [
        ...packs.map((p) => ({
          value: p.dir || '__default__',
          label: `${p.label}（${p.langs.map((l) => l.toUpperCase()).join('/')}）`
        })),
        { value: '__custom__', label: '自定义目录…' }
      ]
    : [
        { value: '__default__', label: '温暖女声（默认）' },
        { value: '__custom__', label: '自定义目录…' }
      ]
  return (
    <Box border padding="sm" radius="md" background="card" gap="sm">
      <Row justify="between" align="center" gap="xs" wrap>
        <Heading level={3}>IndexTTS 2.5 语音服务</Heading>
        <Badge tone={changed ? 'warning' : enabled ? 'success' : 'neutral'}>
          {changed ? '尚未保存' : enabled ? '已启用' : '未启用'}
        </Badge>
      </Row>
      <Switch
        label="启用 IndexTTS 2.5（本机高质量，失败自动回退）"
        checked={enabled}
        disabled={isBusy}
        onChange={(on) => {
          set(ttsEngine, on ? 'indextts' : 'system')
          set(ttsSaveNote, null)
          if (on && !read(voicePacksLoaded)) void loadVoicePacks()
        }}
      />
      <Row align="end" gap="xs">
        <Box grow minWidth={0} width={0}>
          <Select
            label="音色包"
            value={selectVal}
            disabled={isBusy}
            options={options}
            onChange={(val) => {
              set(ttsSaveNote, null)
              if (val === '__custom__') {
                set(voicePackCustom, true)
              } else {
                set(voicePackCustom, false)
                set(indexTtsRefDir, val === '__default__' ? '' : val)
              }
            }}
          />
        </Box>
        <IconButton size="xs" variant="ghost" icon="refresh" label="刷新音色包" tooltip="重新扫描 ~/.orca/polycove/speakers*"
          disabled={isBusy} onPress={() => void loadVoicePacks()} />
      </Row>
      {showCustom ? (
        <Input
          label="自定义参考音频目录"
          value={read(indexTtsRefDir)}
          placeholder="~/.orca/polycove/speakers-custom"
          onChange={(v) => { set(indexTtsRefDir, v); set(ttsSaveNote, null) }}
        />
      ) : null}
      <Collapsible title="服务连接与高级路径">
        <Stack gap="xs">
          <Input
            label="服务地址"
            value={read(indexTtsEndpoint)}
            placeholder="http://127.0.0.1:7862"
            onChange={(v) => { set(indexTtsEndpoint, v); set(ttsProbeNote, null); set(ttsSaveNote, null) }}
          />
          <Input
            label="模型路径"
            value={read(indexTtsModel)}
            placeholder="models/mlx-IndexTTS-2.5-8bit"
            onChange={(v) => { set(indexTtsModel, v); set(ttsSaveNote, null) }}
          />
        </Stack>
      </Collapsible>
      <Text size="xs" muted>在 ~/.orca/polycove/ 下新建 speakers-名称/ 放入 ref_en/es/ja/zh.wav 即可出现在下拉框中。</Text>
      <Row gap="xs" justify="between" align="center" wrap>
        <Button size="xs" variant="outline" icon="refresh" disabled={read(ttsProbing)} onPress={() => void probeIndexTtsService()}>
          {read(ttsProbing) ? '检测中…' : '检测服务'}
        </Button>
        <Button size="sm" tone="accent" disabled={isBusy || !changed} onPress={() => void saveTtsPrefs()}>
          {isBusy ? '保存中…' : changed ? '保存语音设置' : '已保存'}
        </Button>
      </Row>
      {probeNote ? <Callout tone={probeNote.tone}>{probeNote.text}</Callout> : null}
      {saveNote ? <Callout tone={saveNote.tone}>{saveNote.text}</Callout> : null}
    </Box>
  )
}

function PhraseControlsSection() {
  const snap = read(snapshot)
  const isBusy = read(busy) || !snap
  const voices = read(catalog)
  const total = read(phraseCounts).all
  const saved = snap?.prefs
  const phraseSave = read(phraseSaveNote)
  const phraseChanged = !saved ||
    read(autoSaveNotes) !== saved.autoSaveNotes ||
    read(targetLang) !== saved.targetLang ||
    read(voiceEn) !== saved.voiceEn ||
    read(voiceEs) !== saved.voiceEs ||
    read(voiceJa) !== saved.voiceJa ||
    (Number(read(speechRate)) || 180) !== saved.speechRate
  return (
    <Stack gap="sm">
      <Row justify="between" align="center" gap="xs">
        <Switch label="自动收录翻译" checked={read(autoSaveNotes)} onChange={(v) => { set(autoSaveNotes, v); set(phraseSaveNote, null) }} />
        {saved && phraseChanged ? <Badge tone="warning">尚未保存</Badge> : null}
      </Row>
      <Box columns={2} gap="sm">
        <Select
          label="对话默认语种"
          value={read(targetLang)}
          options={LANGUAGE_OPTIONS.map((l) => ({ value: l.code, label: l.label }))}
          onChange={(v) => { set(targetLang, v === 'es' || v === 'ja' ? v : 'en'); set(phraseSaveNote, null) }}
        />
        {SpeedPicker('默认倍速')}
      </Box>
      <Text size="xs" muted>
        {`当前朗读引擎：${snap?.prefs.ttsEngine === 'indextts' ? 'IndexTTS 2.5（本机）' : '系统原生语音'} · 可在「引擎 / 设置」中配置 IndexTTS 2.5 服务。`}
      </Text>
      {LANGUAGE_OPTIONS.map(({ code, label }) => {
        const voice = code === 'es' ? voiceEs : code === 'ja' ? voiceJa : voiceEn
        return (
          <Select
            key={code}
            label={`${label} 语音`}
            value={voices[code].some((v) => v.id === read(voice)) ? read(voice) : voices[code][0]?.id}
            options={voices[code].map((v) => ({ value: v.id, label: v.title }))}
            onChange={(v) => { set(voice, v); set(phraseSaveNote, null) }}
          />
        )
      })}
      <Row justify="between" align="center" gap="xs" wrap>
        {total > 0 ? (
          read(confirmWipe) ? (
            <Row align="center" gap="xs" wrap>
              <Button size="xs" tone="danger" disabled={isBusy} onPress={() => void wipeAllPhrases()}>确认删除 {total} 条</Button>
              <Button size="xs" variant="ghost" onPress={() => set(confirmWipe, false)}>取消</Button>
            </Row>
          ) : (
            <Button size="xs" variant="ghost" tone="danger" disabled={isBusy} onPress={() => set(confirmWipe, true)}>清空学习本</Button>
          )
        ) : <Box />}
        <Button size="sm" tone="accent" disabled={isBusy} onPress={() => void saveNoticePrefs('phrase')}>
          {isBusy ? '保存中…' : phraseChanged ? '保存设置' : '已保存'}
        </Button>
      </Row>
      {phraseSave ? <Callout tone={phraseSave.tone}>{phraseSave.text}</Callout> : null}
    </Stack>
  )
}

function filterPhrases(search: string, lang: 'all' | TargetLanguage) {
  set(keyword, search)
  set(langFilter, lang)
  set(cardIndex, 0)
  set(revealMeaning, false)
  void reloadPhrases(search, lang)
}

function Phrasebook(compact: boolean) {
  const list = read(phrases)
  const counts = read(phraseCounts)
  const prefs = read(snapshot)?.prefs
  const notice = read(phraseNotice)
  const filtered = !!read(keyword) || read(langFilter) !== 'all'
  const paused = prefs && (prefs.incognito || !prefs.autoSaveNotes)
  return (
    <Stack gap="sm">
      <Row gap="xs" align="center">
        <Box grow minWidth={0} width={0}>
          <Input
            label="检索"
            labelHidden
            type="search"
            value={read(keyword)}
            placeholder="搜索学习本"
            onChange={(v) => filterPhrases(v, read(langFilter))}
          />
        </Box>
        <Select
          label="语种"
          labelHidden
          value={read(langFilter)}
          options={[
            { value: 'all', label: `全部 (${counts.all})` },
            ...LANGUAGE_OPTIONS.map(({ code, short }) => ({ value: code, label: `${short} (${counts[code]})` }))
          ]}
          onChange={(v) => filterPhrases(read(keyword), v === 'en' || v === 'es' || v === 'ja' ? v : 'all')}
        />
      </Row>
      <Stack gap="xs">
        <Collapsible title="备份与导出" onChange={(open) => {
          if (open && !read(backupLoaded)) void loadBackupInfo()
        }}>
          {BackupExportSection()}
        </Collapsible>
        <Collapsible title="语音与收录设置" onChange={() => set(confirmWipe, false)}>
          {PhraseControlsSection()}
        </Collapsible>
      </Stack>
      {notice ? <Text size="xs" tone={notice.tone}>{notice.text}</Text> : null}
      {paused ? <Text size="xs" tone="warning">{prefs?.incognito ? '无痕模式下暂停收录。' : '已关闭自动收录。'}</Text> : null}
      {list.length === 0 ? (
        filtered ? (
          <EmptyState icon="search" title="没有匹配的记录">
            <Button size="sm" variant="outline" onPress={() => filterPhrases('', 'all')}>清除筛选</Button>
          </EmptyState>
        ) : (
          <EmptyState icon="book" title="暂无学习记录" description={paused ? '恢复自动收录后，在这里复习译文。' : '翻译后，原文和译文会自动收录在这里。'} />
        )
      ) : (
        <Stack gap="md">
          {(compact ? list.slice(0, 6) : list).map((item) => (
            <Stack key={item.id} gap="xs">
              <Separator />
              <Row justify="between" align="center" gap="xs" wrap>
                <Badge tone={langTone(item.lang)}>{item.lang.toUpperCase()}</Badge>
                <Text size="xs" muted>{phraseMeta(item)}</Text>
              </Row>
              <Text weight="semibold">{item.phrase}</Text>
              <Text size="sm" muted>{item.meaning}</Text>
              <Row justify="between" align="center" gap="xs">
                <Row gap="xs">
                  <Button size="xs" variant="ghost" icon="play" onPress={() => void speak(item.phrase, item.lang)}>
                    朗读 {speedLabel(read(speechRate))}
                  </Button>
                  <Button size="xs" variant="ghost" tooltip="以 0.75 倍速朗读" onPress={() => void speak(item.phrase, item.lang, true)}>慢读</Button>
                  <IconButton size="xs" label="停止朗读" variant="ghost" icon="stop" onPress={() => void haltAudio()} />
                </Row>
                <IconButton size="xs" label="删除记录" variant="ghost" icon="delete" tone="danger" onPress={() => void deletePhrase(item.id)} />
              </Row>
            </Stack>
          ))}
        </Stack>
      )}
    </Stack>
  )
}

function EngineSection() {
  const snap = read(snapshot)
  const isBusy = read(busy) || !snap
  const curId = read(engine)
  const meta = findEngine(curId)
  const models = read(localModels)
  const notice = read(engineNotice)
  const local = curId === 'ollama'
  const saved = snap?.prefs
  const changed = !saved || curId !== saved.engine || read(model).trim() !== saved.model ||
    read(endpoint).trim() !== saved.endpoint || !!read(keyDraft).trim()
  return (
    <Stack gap="md">
      <Stack gap="sm">
        <Select
          label="翻译引擎"
          value={curId}
          options={ENGINE_CATALOG.map((item) => ({ value: item.id, label: item.title }))}
          onChange={selectEngine}
        />
        {curId === 'gemini' ? <Callout tone="warning">{meta.note}</Callout> : <Text size="xs" muted>{meta.note}</Text>}
      </Stack>
      <Stack gap="sm">
        {local ? (
          <Row justify="between" gap="xs" align="center" wrap>
            <Text weight="medium" size="sm">本机模型</Text>
            <Button size="xs" icon="refresh" variant="ghost" tooltip="扫描本机模型" disabled={isBusy} onPress={() => void scanModels()}>刷新</Button>
          </Row>
        ) : null}
        {local && models.length > 0 ? (
          <Select
            label="已安装模型"
            labelHidden
            value={models.some((m) => m.name === read(model)) ? read(model) : ''}
            placeholder="选择本机模型"
            options={models.map((m) => ({ value: m.name, label: `${m.name} · ${m.params || `${m.sizeMb} MB`}` }))}
            onChange={(v) => set(model, v)}
          />
        ) : null}
        {!local || !models.length ? (
          <Input label="模型 ID" value={read(model)} placeholder={meta.defaultModel} onChange={(v) => set(model, v)} />
        ) : null}
        <Input label="Endpoint URL" value={read(endpoint)} placeholder={meta.defaultEndpoint} onChange={(v) => set(endpoint, v)} />
        {meta.needsKey ? (
          <Input
            label={snap?.hasKey ? 'API Key（已保存，留空保留）' : 'API Key'}
            type="password"
            value={read(keyDraft)}
            placeholder={snap?.hasKey ? '••••••' : '输入密钥'}
            onChange={(v) => set(keyDraft, v)}
          />
        ) : null}
      </Stack>
      <Collapsible title="高级设置">
        <Stack gap="sm">
          {local && models.length > 0 ? (
            <Input label="模型 ID" value={read(model)} placeholder={meta.defaultModel} onChange={(v) => set(model, v)} />
          ) : null}
          <Box columns={local || curId === 'anthropic' ? 2 : 1} gap="sm">
            <Input label="超时（秒）" value={read(timeoutSec)} onChange={(v) => set(timeoutSec, v)} />
            {local ? <Input label="保活时长" value={read(keepAlive)} onChange={(v) => set(keepAlive, v)} /> : null}
            {curId === 'anthropic' ? <Input label="API 版本" value={read(anthropicVersion)} onChange={(v) => set(anthropicVersion, v)} /> : null}
          </Box>
          {snap?.hasKey ? <Button size="xs" variant="outline" tone="danger" disabled={isBusy} onPress={() => void removeApiKey()}>移除 Key</Button> : null}
        </Stack>
      </Collapsible>
      <Row align="center" justify="between" gap="sm" wrap>
        {saved && changed ? <Badge tone="warning">尚未保存</Badge> : <Box />}
        <Row gap="xs">
          <Button size="sm" variant="outline" disabled={isBusy || changed || (meta.needsKey && !snap?.hasKey)} tooltip="测试已保存的配置" onPress={() => void runProbe()}>测试连接</Button>
          <Button size="sm" tone="accent" disabled={isBusy} onPress={() => void saveEnginePrefs()}>保存</Button>
        </Row>
      </Row>
      {notice ? <Callout tone={notice.tone === 'neutral' ? 'info' : notice.tone}>{notice.text}</Callout> : null}
      <Separator />
      {EngineStatus()}
    </Stack>
  )
}

function SecuritySection() {
  const snap = read(snapshot)
  const isBusy = read(busy) || !snap
  const notice = read(securityNotice)
  const modKey = typeof navigator !== 'undefined' && !/Mac/i.test(navigator.platform) ? 'Alt' : 'Option'
  const saved = snap?.prefs
  const secChanged = !saved ||
    read(incognito) !== saved.incognito ||
    read(guardSecrets) !== saved.guardSecrets ||
    (Number(read(cacheLimit)) || 500) !== saved.cacheLimit
  return (
    <Stack gap="sm">
      <Box border padding="sm" radius="md" background="card" gap="sm">
        <Row justify="between" align="center" gap="xs">
          <Heading level={3}>隐私与缓存</Heading>
          {saved && secChanged ? <Badge tone="warning">尚未保存</Badge> : null}
        </Row>
        <Switch label="无痕模式" checked={read(incognito)} onChange={(v) => { set(incognito, v); set(securityNotice, null) }} />
        <Text size="xs" muted>开启后不保存译文、原文映射和学习记录，并暂停备份。</Text>
        <Switch label="发送到云端前拦截疑似密钥" checked={read(guardSecrets)} onChange={(v) => { set(guardSecrets, v); set(securityNotice, null) }} />
        <Input label="磁盘缓存上限（条）" value={read(cacheLimit)} onChange={(v) => { set(cacheLimit, v); set(securityNotice, null) }} />
        <Row gap="xs" justify="between" align="center" wrap>
          <Button size="xs" variant="outline" disabled={isBusy} onPress={() => void clearCacheNow()}>清空缓存</Button>
          <Button size="sm" tone="accent" disabled={isBusy} onPress={() => void saveNoticePrefs('security')}>
            {isBusy ? '保存中…' : secChanged ? '保存安全设置' : '已保存'}
          </Button>
        </Row>
        {notice ? <Callout tone={notice.tone === 'neutral' ? 'info' : notice.tone}>{notice.text}</Callout> : null}
      </Box>
      <Box border padding="sm" radius="md" background="card" gap="sm">
        <Row justify="between" align="center" gap="xs" wrap>
          <Heading level={3}>聊天框原位翻译</Heading>
          <Badge tone={snap?.debugPortOpen ? 'success' : 'neutral'}>{snap?.debugPortOpen ? `端口 ${snap.debugPort} 已开` : '端口未开'}</Badge>
        </Row>
        <Callout tone="warning">
          原位翻译需要开启 127.0.0.1:{snap?.debugPort ?? 9333} 调试端口（本机进程无认证即可访问）。仅用面板时保持关闭即可。
        </Callout>
        <Switch
          label="启用原位胶囊"
          checked={snap?.overlayEnabled ?? false}
          disabled={isBusy}
          onChange={(on) => void withBusySnapshot(plugin.request('pc.setOverlay', { enabled: on }))}
        />
        {snap?.overlayEnabled ? (
          <Stack gap="xs">
            <Row align="center" justify="between" gap="xs" wrap>
              <Badge tone={snap.bridgeRunning ? 'success' : 'warning'}>{snap.bridgePid ? `PID ${snap.bridgePid}` : '桥接未运行'}</Badge>
              <Button size="xs" variant="outline" disabled={isBusy} onPress={() => void withBusySnapshot(plugin.request('pc.restartBridge'))}>重启桥接</Button>
            </Row>
            <Text size="xs" muted>{modKey} + 回车发送原文，按住 Shift 点击「读」慢速朗读。</Text>
          </Stack>
        ) : null}
        {snap && !snap.debugPortOpen ? (
          <Row gap="xs" wrap>
            <Button size="xs" variant="outline" tone={read(confirmRelaunch) ? 'danger' : 'neutral'} disabled={isBusy} onPress={triggerRelaunch}>
              {read(confirmRelaunch) ? '确认重启并中断当前任务' : `重启 Orca 开启端口 ${snap.debugPort}`}
            </Button>
            {read(confirmRelaunch) ? <Button size="xs" variant="ghost" onPress={() => set(confirmRelaunch, false)}>取消</Button> : null}
          </Row>
        ) : null}
        {snap?.lastError ? <Text size="xs" tone="danger">{snap.lastError}</Text> : null}
      </Box>
      {snap ? (
        <Collapsible title="安全摘要">
          <KeyValue
            label="安全摘要"
            items={[
              { label: '数据目录', value: snap.digest.storeDir, code: true },
              { label: '目录权限', value: snap.digest.dirMode, tone: 'success' },
              { label: '学习记录', value: `${snap.digest.phraseTotal} 条` },
              { label: '译文缓存', value: `${snap.digest.cacheFiles} 条` },
              { label: '原文映射', value: `${snap.digest.originRows} 条` },
              { label: '密钥传递', value: snap.digest.keyPolicy },
              { label: 'URL 策略', value: snap.digest.urlPolicy }
            ]}
          />
        </Collapsible>
      ) : null}
    </Stack>
  )
}

function FlashcardView() {
  const list = read(phrases)
  const idx = read(cardIndex)
  const shown = read(revealMeaning)
  const card = list[idx]
  const filtered = !!read(keyword) || read(langFilter) !== 'all'
  if (!card) {
    return (
      <EmptyState
        icon={filtered ? 'search' : 'book'}
        title={filtered ? '没有匹配的卡片' : '暂无复习卡片'}
        description={filtered ? '调整学习本的筛选条件，或查看全部卡片。' : '学习本中的每条记录都会生成一张闪卡。'}
      >
        {filtered ? (
          <Button size="sm" variant="outline" onPress={() => filterPhrases('', 'all')}>清除筛选</Button>
        ) : (
          <Button size="sm" variant="outline" onPress={() => set(reviewSubTab, 'quick')}>去翻译</Button>
        )}
      </EmptyState>
    )
  }
  const move = (step: number) => {
    set(revealMeaning, false)
    set(cardIndex, (idx + step + list.length) % list.length)
  }
  return (
    <Stack gap="sm">
      <Stack gap="xs">
        <Row justify="between" align="center">
          <Text weight="medium" size="xs" muted>{filtered ? '筛选复习' : '闪卡复习'}</Text>
          <Text size="xs" muted>{idx + 1} / {list.length}</Text>
        </Row>
        <Progress label="复习进度" labelHidden value={(idx + 1) / list.length} />
      </Stack>
      <Box border padding="md" radius="lg" background="card" gap="sm">
        <Row align="center" justify="between" gap="xs" wrap>
          <Badge tone={langTone(card.lang)}>{card.lang.toUpperCase()}</Badge>
          <Text size="xs" muted>{phraseMeta(card)}</Text>
        </Row>
        <Box minHeight={84} justify="center" gap="xs">
          <Heading level={2}>{card.phrase}</Heading>
          {shown ? <Text size="md" muted>{card.meaning}</Text> : null}
        </Box>
        <Stack align="stretch">
          <Button size="sm" variant={shown ? 'outline' : 'solid'} tone="accent" onPress={() => set(revealMeaning, !shown)}>
            {shown ? '隐藏中文释义' : '显示中文释义'}
          </Button>
        </Stack>
      </Box>
      {Playback(card.phrase, card.lang)}
      <Box columns={2} gap="xs">
        <Button size="sm" variant="outline" disabled={list.length < 2} onPress={() => move(-1)}>上一张</Button>
        <Button size="sm" variant="outline" disabled={list.length < 2} onPress={() => move(1)}>下一张</Button>
      </Box>
    </Stack>
  )
}

function LayoutHeader() {
  const mode = read(layoutMode)
  return (
    <Row justify="between" align="center" gap="xs" wrap>
      <Heading level={2}>PolyCove</Heading>
      <Box direction="row" background="muted" padding="xs" gap="none" radius="md">
        {LAYOUT_MODES.map((item) => (
          <Button
            key={item.value}
            size="xs"
            variant={mode === item.value ? 'solid' : 'ghost'}
            tone={mode === item.value ? 'accent' : 'neutral'}
            disabled={read(busy) || !read(snapshot)}
            onPress={() => void changeLayout(item.value)}
          >
            {item.short}
          </Button>
        ))}
      </Box>
    </Row>
  )
}

function Workbench() {
  return (
    <Tabs label="工作台导航" value={read(workbenchTab)} onChange={(v) => {
      set(workbenchTab, v)
      set(confirmWipe, false)
      set(confirmRelaunch, false)
      if (v === 'notes') void reloadPhrases()
      if (v === 'engine' && !read(voicePacksLoaded)) void loadVoicePacks()
    }}>
      <Tab value="translate" label="互译">{TranslatorSection(false)}</Tab>
      <Tab value="notes" label="学习本">{Phrasebook(false)}</Tab>
      <Tab value="engine" label="引擎">
        <Stack gap="md">
          {EngineSection()}
          {IndexTtsSection()}
        </Stack>
      </Tab>
      <Tab value="security" label="安全">{SecuritySection()}</Tab>
    </Tabs>
  )
}

function SettingsDrawers() {
  return (
    <Stack gap="xs">
      <Collapsible title="引擎与模型">{EngineSection()}</Collapsible>
      <Collapsible title="IndexTTS 2.5 语音服务" onChange={(open) => {
        if (open && !read(voicePacksLoaded)) void loadVoicePacks()
      }}>{IndexTtsSection()}</Collapsible>
      <Collapsible title="原位胶囊与安全" onChange={() => set(confirmRelaunch, false)}>{SecuritySection()}</Collapsible>
    </Stack>
  )
}

function Review() {
  return (
    <Tabs label="复习视图" value={read(reviewSubTab)} onChange={(v) => {
      set(reviewSubTab, v)
      set(revealMeaning, false)
      set(confirmWipe, false)
      set(confirmRelaunch, false)
      if (v === 'list' || v === 'cards') void reloadPhrases()
    }}>
      <Tab value="cards" label="闪卡">{FlashcardView()}</Tab>
      <Tab value="list" label="学习本">{Phrasebook(false)}</Tab>
      <Tab value="quick" label="互译">{TranslatorSection(true)}</Tab>
      <Tab value="config" label="设置">{SettingsDrawers()}</Tab>
    </Tabs>
  )
}

export default function Studio() {
  const mode = read(layoutMode)
  const error = read(speechError)
  return (
    <Stack gap={mode === 'compact' ? 'sm' : 'md'}>
      {LayoutHeader()}
      {error ? <Callout tone="danger">{error}</Callout> : null}
      {read(speechNotice) ? <Callout>{read(speechNotice)}</Callout> : null}
      {mode === 'workbench' ? Workbench() : mode === 'review' ? Review() : (
        <Stack gap="sm">
          {TranslatorSection(true)}
          <Stack gap="xs">
            <Collapsible title={`学习本（${read(phraseCounts).all} 条）`} onChange={(open) => {
              set(confirmWipe, false)
              if (open) void reloadPhrases()
            }}>
              {Phrasebook(true)}
            </Collapsible>
            {SettingsDrawers()}
          </Stack>
        </Stack>
      )}
    </Stack>
  )
}
