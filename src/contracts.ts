// PolyCove 面板与后台 worker 的统一类型契约（pc.* 命名空间）。
export {}

export type TargetLanguage = 'en' | 'es' | 'ja'
export type TranslationDirection = 'zh2en' | 'en2zh' | 'zh2es' | 'es2zh' | 'zh2ja' | 'ja2zh'
export type UiLayoutMode = 'workbench' | 'compact' | 'review'
export type EngineId = 'ollama' | 'zhipu' | 'groq' | 'openrouter' | 'gemini' | 'siliconflow' | 'openai' | 'anthropic'

export type EngineCatalogItem = {
  id: EngineId
  title: string
  defaultEndpoint: string
  defaultModel: string
  needsKey: boolean
  note: string
}

export const ENGINE_CATALOG: readonly EngineCatalogItem[] = [
  {
    id: 'ollama',
    title: 'Ollama 本机离线（推荐 · 免 Key）',
    defaultEndpoint: 'http://127.0.0.1:11434',
    defaultModel: 'qwen3.5:9b-q4_K_M',
    needsKey: false,
    note: '完全本机运行，零费用、无限次、数据不出本机，自动关闭思考链提速。'
  },
  {
    id: 'zhipu',
    title: '智谱 GLM（免费 glm-4.7-flash）',
    defaultEndpoint: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4.7-flash',
    needsKey: true,
    note: '官方 API 输入/输出免费，默认限 1 并发；已自动关闭 thinking 加速。'
  },
  {
    id: 'groq',
    title: 'Groq（永久免费层 · 极快）',
    defaultEndpoint: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-120b',
    needsKey: true,
    note: '免信用卡，推理极快，存在分钟与每日额度上限。'
  },
  {
    id: 'openrouter',
    title: 'OpenRouter（free 自动路由）',
    defaultEndpoint: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
    needsKey: true,
    note: '免信用卡；纯免费账号通常约 50 次/天，模型池动态轮换。'
  },
  {
    id: 'gemini',
    title: 'Google AI Studio / Gemini',
    defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    needsKey: true,
    note: '提示：免费层数据可能被用于改进模型，不建议发敏感代码。'
  },
  {
    id: 'siliconflow',
    title: 'SiliconFlow 硅基流动',
    defaultEndpoint: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    needsKey: true,
    note: '部分开源模型提供免费或活动额度，请以平台最新政策为准。'
  },
  {
    id: 'openai',
    title: '自定义 OpenAI 兼容（含 DeepSeek）',
    defaultEndpoint: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
    needsKey: true,
    note: '云端必须使用 https://。DeepSeek 按量计费但成本极低。'
  },
  {
    id: 'anthropic',
    title: 'Anthropic（/v1/messages）',
    defaultEndpoint: 'https://api.anthropic.com',
    defaultModel: 'claude-opus-5-5',
    needsKey: true,
    note: '默认使用 anthropic-version: 2023-06-01 以提升中转兼容性。'
  }
]

export const LANGUAGE_OPTIONS: readonly { code: TargetLanguage; label: string; short: string; defaultVoice: string }[] = [
  { code: 'en', label: '英语 (EN)', short: 'EN', defaultVoice: 'Samantha' },
  { code: 'es', label: '西班牙语 (ES)', short: 'ES', defaultVoice: 'Mónica' },
  { code: 'ja', label: '日语 (JA)', short: 'JA', defaultVoice: 'Kyoko' }
]

export const DIRECTION_CATALOG: readonly { value: TranslationDirection; label: string; lang: TargetLanguage }[] = [
  { value: 'zh2en', label: '中 → 英', lang: 'en' },
  { value: 'en2zh', label: '英 → 中', lang: 'en' },
  { value: 'zh2es', label: '中 → 西', lang: 'es' },
  { value: 'es2zh', label: '西 → 中', lang: 'es' },
  { value: 'zh2ja', label: '中 → 日', lang: 'ja' },
  { value: 'ja2zh', label: '日 → 中', lang: 'ja' }
]

export const PLAYBACK_SPEEDS: readonly { factor: number; wpm: string; label: string }[] = [
  { factor: 0.5, wpm: '90', label: '0.5x' },
  { factor: 0.75, wpm: '135', label: '0.75x' },
  { factor: 1, wpm: '180', label: '1.0x' },
  { factor: 1.25, wpm: '225', label: '1.25x' },
  { factor: 1.5, wpm: '270', label: '1.5x' },
  { factor: 2, wpm: '360', label: '2.0x' }
]

export const LAYOUT_MODES: readonly { value: UiLayoutMode; label: string; short: string }[] = [
  { value: 'workbench', label: '卡片工作台', short: '工作台' },
  { value: 'compact', label: '极简工具风', short: '极简' },
  { value: 'review', label: '沉浸复习风', short: '复习' }
]

export type FlowPreferences = {
  engine: EngineId
  endpoint: string
  model: string
  timeoutSec: number
  incognito: boolean
  guardSecrets: boolean
  ollamaKeepAlive: string
  cacheLimit: number
  anthropicVersion: string
  targetLang: TargetLanguage
  autoSaveNotes: boolean
  voiceEn: string
  voiceEs: string
  voiceJa: string
  speechRate: number
  layoutMode: UiLayoutMode
}

export type PhraseItem = {
  id: string
  lang: TargetLanguage
  phrase: string
  meaning: string
  dir: TranslationDirection
  origin: 'compose' | 'message' | 'studio'
  engineModel: string
  updatedAt: number
  hits: number
}

export type VoiceDescriptor = {
  id: string
  locale: string
  lang: TargetLanguage
  title: string
}

export type VoiceCatalog = {
  en: VoiceDescriptor[]
  es: VoiceDescriptor[]
  ja: VoiceDescriptor[]
}

export type FlowSecurityDigest = {
  storeDir: string
  notesPath: string
  dirMode: string
  cacheFiles: number
  originRows: number
  phraseTotal: number
  keyPolicy: string
  urlPolicy: string
  hasLegacyNotes: boolean
}

export type FlowSnapshot = {
  overlayEnabled: boolean
  bridgeRunning: boolean
  bridgePid: number | null
  debugPortOpen: boolean
  debugPort: number
  hasKey: boolean
  needsKey: boolean
  ready: boolean
  ollamaOnline: boolean
  prefs: FlowPreferences
  digest: FlowSecurityDigest
  lastError: string | null
}

export type ProbeOutcome = {
  ok: boolean
  error?: string
  text?: string
  ms?: number
  model?: string
  engine?: EngineId
}

export type TranslationOutcome = {
  ok: boolean
  error?: string
  text?: string
  cached?: boolean
  ms?: number
  model?: string
  dir?: TranslationDirection
}

export type OllamaModelEntry = {
  name: string
  sizeMb: number
  params: string
  quant: string
  thinking: boolean
}

export type PhraseQueryResult = {
  ok: boolean
  error?: string
  total: number
  matched: number
  counts: { all: number; en: number; es: number; ja: number }
  items: PhraseItem[]
  notesPath: string
}

export type PhraseExportResult = {
  ok: boolean
  error?: string
  suggestedName?: string
  mimeType?: string
  content?: string
  count?: number
}

export type SpeechOutcome = {
  ok: boolean
  error?: string
  voice?: string
  lang?: TargetLanguage
  wpm?: number
  chars?: number
}

declare module 'orca' {
  interface PluginRequests {
    'pc.snapshot': { output: FlowSnapshot }
    'pc.setOverlay': { input: { enabled: boolean }; output: FlowSnapshot }
    'pc.savePrefs': { input: { prefs: FlowPreferences; apiKey?: string }; output: FlowSnapshot }
    'pc.removeKey': { output: FlowSnapshot }
    'pc.probe': { output: ProbeOutcome }
    'pc.translate': { input: { text: string; dir: TranslationDirection }; output: TranslationOutcome }
    'pc.ollamaModels': { input: { endpoint?: string }; output: { ok: boolean; error?: string; models: OllamaModelEntry[] } }
    'pc.clearCache': { output: { ok: boolean; cacheRemoved: number; originsCleared: boolean } }
    'pc.phrasesQuery': { input: { keyword?: string; lang?: 'all' | TargetLanguage; limit?: number }; output: PhraseQueryResult }
    'pc.phrasesRemove': { input: { id: string }; output: { ok: boolean; error?: string; total?: number } }
    'pc.phrasesWipe': { output: { ok: boolean; removed?: number; error?: string } }
    'pc.phrasesExport': { input: { format: 'md' | 'csv' }; output: PhraseExportResult }
    'pc.importLegacy': { output: { ok: boolean; imported: number; total?: number; error?: string } }
    'pc.speak': { input: { text: string; lang?: TargetLanguage; voice?: string; rate?: number; speed?: number; slow?: boolean }; output: SpeechOutcome }
    'pc.haltSpeech': { output: { ok: boolean } }
    'pc.voices': { output: { ok: boolean; catalog: VoiceCatalog } }
    'pc.restartBridge': { output: FlowSnapshot }
    'pc.relaunchHost': { output: FlowSnapshot }
  }
  interface PluginPanelEvents {
    'pc.updated': FlowSnapshot
  }
}
