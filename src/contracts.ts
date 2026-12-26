// PolyCove 面板与后台 worker 的统一类型契约（pc.* 命名空间）。
export {}

export type TargetLanguage = 'en' | 'es' | 'ja'
export type SpeechLanguage = TargetLanguage | 'zh'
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
    title: 'Ollama',
    defaultEndpoint: 'http://127.0.0.1:11434',
    defaultModel: 'qwen3.5:9b-q4_K_M',
    needsKey: false,
    note: '默认在本机运行，无需 API Key。'
  },
  {
    id: 'zhipu',
    title: '智谱 GLM',
    defaultEndpoint: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4.7-flash',
    needsKey: true,
    note: '默认使用 glm-4.7-flash，自动关闭深度思考。'
  },
  {
    id: 'groq',
    title: 'Groq',
    defaultEndpoint: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-120b',
    needsKey: true,
    note: '免费额度按分钟和每日用量限制。'
  },
  {
    id: 'openrouter',
    title: 'OpenRouter',
    defaultEndpoint: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
    needsKey: true,
    note: '默认自动选择可用的免费模型。'
  },
  {
    id: 'gemini',
    title: 'Google Gemini',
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
    title: 'OpenAI 兼容',
    defaultEndpoint: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
    needsKey: true,
    note: '默认连接 DeepSeek，可填写兼容 OpenAI 的 HTTPS 地址。'
  },
  {
    id: 'anthropic',
    title: 'Anthropic',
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
  { value: 'zh2en', label: '中文 → 英语', lang: 'en' },
  { value: 'en2zh', label: '英语 → 中文', lang: 'en' },
  { value: 'zh2es', label: '中文 → 西语', lang: 'es' },
  { value: 'es2zh', label: '西语 → 中文', lang: 'es' },
  { value: 'zh2ja', label: '中文 → 日语', lang: 'ja' },
  { value: 'ja2zh', label: '日语 → 中文', lang: 'ja' }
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

export type TtsEngineId = 'system' | 'indextts'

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
  ttsEngine?: TtsEngineId
  indexTtsEndpoint?: string
  indexTtsModel?: string
  indexTtsRefDir?: string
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
  pending?: boolean
  error?: string
  engine?: TtsEngineId
  cached?: boolean
  fallback?: boolean
  fallbackReason?: string
  voice?: string
  lang?: SpeechLanguage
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
    'pc.translate': { input: { text: string; dir: TranslationDirection; preview?: boolean }; output: TranslationOutcome }
    'pc.copy': { input: { text: string }; output: { ok: boolean; error?: string } }
    'pc.addPhrase': {
      input: { phrase: string; meaning: string; dir: TranslationDirection }
      output: { ok: boolean; error?: string; merged?: boolean }
    }
    'pc.ollamaModels': { input: { endpoint?: string }; output: { ok: boolean; error?: string; models: OllamaModelEntry[] } }
    'pc.clearCache': { output: { ok: boolean; cacheRemoved: number; originsCleared: boolean } }
    'pc.phrasesQuery': { input: { keyword?: string; lang?: 'all' | TargetLanguage; limit?: number }; output: PhraseQueryResult }
    'pc.phrasesRemove': { input: { id: string }; output: { ok: boolean; error?: string; total?: number } }
    'pc.phrasesWipe': { output: { ok: boolean; removed?: number; error?: string } }
    'pc.phrasesExport': { input: { format: 'md' | 'csv' }; output: PhraseExportResult }
    'pc.driveList': { output: { ok: boolean; remotes: string[]; error?: string } }
    'pc.driveBackup': {
      input: { remote: string; count: number }
      output: { ok: boolean; path?: string; error?: string }
    }
    'pc.backupInfo': {
      output: { ok: boolean; dir: string; detected: { label: string; path: string }[]; error?: string }
    }
    'pc.backupSaveDir': {
      input: { dir: string }
      output: { ok: boolean; dir: string; error?: string }
    }
    'pc.backupRun': {
      input: { dir: string; count: number }
      output: { ok: boolean; path?: string; error?: string }
    }
    'pc.importLegacy': { output: { ok: boolean; imported: number; total?: number; error?: string } }
    'pc.speak': { input: { text: string; lang?: SpeechLanguage; voice?: string; rate?: number; speed?: number; slow?: boolean }; output: SpeechOutcome }
    'pc.ttsProbe': { input: { endpoint?: string }; output: { ok: boolean; model?: string; languages?: string[]; error?: string } }
    'pc.voicePacks': { output: { ok: boolean; packs: { label: string; dir: string; langs: string[] }[] } }
    'pc.haltSpeech': { output: { ok: boolean } }
    'pc.voices': { output: { ok: boolean; catalog: VoiceCatalog } }
    'pc.restartBridge': { output: FlowSnapshot }
    'pc.relaunchHost': { output: FlowSnapshot }
  }
  interface PluginPanelEvents {
    'pc.updated': FlowSnapshot
    'pc.speechState': { state: 'synthesizing' | 'playing' | 'stopped' | 'error'; error?: string; fallbackReason?: string }
  }
}
