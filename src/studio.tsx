// PolyCove 面板（全新原创 UI，支持三种可切换布局模式）：
// 1. workbench（卡片式学习工作台）
// 2. compact（极简工具风：单屏输入 + 折叠抽屉）
// 3. review（沉浸复习风：闪卡自测优先，隐藏/显示释义 + 翻卡 + 离线朗读）
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Collapsible,
  EmptyState,
  files,
  Heading,
  Input,
  KeyValue,
  plugin,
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
  type TargetLanguage,
  type TranslationDirection,
  type UiLayoutMode,
  type VoiceCatalog
} from './contracts'

const snapshot = atom<FlowSnapshot | null>(null)
const busy = atom(false)
const layoutMode = atom<UiLayoutMode>('workbench')
const workbenchTab = atom('translate')
const reviewSubTab = atom('list')

// 翻译输入输出
const dir = atom<TranslationDirection>('zh2en')
const sourceText = atom('')
const resultText = atom('')
const metaHint = atom<string | null>(null)
const translateError = atom<string | null>(null)

// 学习本与闪卡复习
const phrases = atom<PhraseItem[]>([])
const phraseCounts = atom({ all: 0, en: 0, es: 0, ja: 0 })
const keyword = atom('')
const langFilter = atom<'all' | TargetLanguage>('all')
const phraseNotice = atom<{ tone: 'success' | 'danger' | 'neutral'; text: string } | null>(null)
const cardIndex = atom(0)
const revealMeaning = atom(false)

// 偏好设置
const targetLang = atom<TargetLanguage>('en')
const autoSaveNotes = atom(true)
const voiceEn = atom('Samantha')
const voiceEs = atom('Mónica')
const voiceJa = atom('Kyoko')
const speechRate = atom('180')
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
  set(incognito, p.incognito)
  set(guardSecrets, p.guardSecrets)
  set(cacheLimit, String(p.cacheLimit))
}

function collectPrefs(): FlowPreferences {
  return {
    engine: read(engine),
    endpoint: read(endpoint).trim(),
    model: read(model).trim(),
    timeoutSec: Number(read(timeoutSec)) || 45,
    incognito: read(incognito),
    guardSecrets: read(guardSecrets),
    ollamaKeepAlive: read(keepAlive).trim() || '10m',
    cacheLimit: Number(read(cacheLimit)) || 500,
    anthropicVersion: read(anthropicVersion).trim() || '2023-06-01',
    targetLang: read(targetLang),
    autoSaveNotes: read(autoSaveNotes),
    voiceEn: read(voiceEn).trim() || 'Samantha',
    voiceEs: read(voiceEs).trim() || 'Mónica',
    voiceJa: read(voiceJa).trim() || 'Kyoko',
    speechRate: Number(read(speechRate)) || 180,
    layoutMode: read(layoutMode)
  }
}

async function reloadPhrases(nextKeyword?: string, nextLang?: 'all' | TargetLanguage): Promise<void> {
  try {
    const res = await plugin.request('pc.phrasesQuery', {
      keyword: nextKeyword ?? read(keyword),
      lang: nextLang ?? read(langFilter),
      limit: 50
    })
    if (res.ok) {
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
  void plugin.request('pc.snapshot').then((snap) => {
    set(snapshot, snap)
    hydratePrefs(snap)
    if (snap.prefs.engine === 'ollama' && snap.ollamaOnline) void scanModels(true)
  }).catch(() => undefined)
  void reloadPhrases('', 'all')
  void reloadVoices()
  const poll = setInterval(() => {
    if (!read(busy)) void plugin.request('pc.snapshot').then((snap) => set(snapshot, snap)).catch(() => undefined)
  }, 6000)
  ctx.subscriptions.push({ dispose: () => clearInterval(poll) })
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
  if (read(layoutMode) === next) return
  set(layoutMode, next)
  set(revealMeaning, false)
  if (next === 'review') void reloadPhrases()
  if (read(snapshot)) {
    await plugin.request('pc.savePrefs', { prefs: collectPrefs() }).then((s) => set(snapshot, s)).catch(() => undefined)
  }
}

function selectEngine(nextId: string): void {
  const next = (ENGINE_CATALOG.some((x) => x.id === nextId) ? nextId : 'ollama') as EngineId
  const prevMeta = findEngine(read(engine))
  const nextMeta = findEngine(next)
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
  if (!silent) set(engineNotice, { tone: 'neutral', text: '正在扫描本机 Ollama 模型…' })
  try {
    const res = await plugin.request('pc.ollamaModels', { endpoint: read(endpoint).trim() })
    if (res.ok) {
      set(localModels, res.models)
      if (!silent) set(engineNotice, { tone: 'success', text: `已发现 ${res.models.length} 个可用模型` })
      if (res.models.length && !res.models.some((m) => m.name === read(model))) set(model, res.models[0].name)
    } else if (!silent) {
      set(engineNotice, { tone: 'danger', text: `扫描失败：${res.error ?? '无法连接 Ollama'}` })
    }
  } catch (err) {
    if (!silent) set(engineNotice, { tone: 'danger', text: `扫描失败：${(err as Error)?.message ?? err}` })
  }
}

async function saveEnginePrefs(): Promise<void> {
  if (read(busy)) return
  const key = read(keyDraft).trim()
  set(engineNotice, null)
  const snap = await withBusySnapshot(plugin.request('pc.savePrefs', {
    prefs: collectPrefs(),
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
    text: !meta.needsKey ? '已保存（本地免 Key）' : key ? '已保存，API Key 已加密存储' : '已保存'
  })
}

async function saveNoticePrefs(target: 'phrase' | 'security'): Promise<void> {
  if (read(busy)) return
  const snap = await withBusySnapshot(plugin.request('pc.savePrefs', { prefs: collectPrefs() }))
  const note = snap.lastError
    ? { tone: 'danger' as const, text: `保存失败：${snap.lastError}` }
    : { tone: 'success' as const, text: target === 'phrase' ? '学习与发音设置已保存' : '安全设置已保存' }
  if (target === 'phrase') set(phraseNotice, note)
  else set(securityNotice, note)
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

async function executeTranslate(): Promise<void> {
  if (read(busy)) return
  const text = read(sourceText).trim()
  if (!text) return
  set(busy, true)
  set(translateError, null)
  set(metaHint, '处理中…')
  try {
    const res = await plugin.request('pc.translate', { text, dir: read(dir) })
    if (res.ok) {
      set(resultText, res.text ?? '')
      set(metaHint, `${res.cached ? '命中缓存' : `${res.ms} ms`} · ${res.model ?? ''}`)
      void reloadPhrases()
    } else {
      set(metaHint, null)
      set(translateError, res.error ?? '翻译失败')
    }
  } catch (err) {
    set(metaHint, null)
    set(translateError, (err as Error)?.message ?? String(err))
  } finally {
    set(busy, false)
  }
}

async function speak(text: string, lang: TargetLanguage, slow = false): Promise<void> {
  const cleaned = text.trim()
  if (!cleaned) return
  const voice = lang === 'es' ? read(voiceEs) : lang === 'ja' ? read(voiceJa) : read(voiceEn)
  try {
    const res = await plugin.request('pc.speak', {
      text: cleaned,
      lang,
      voice,
      rate: Number(read(speechRate)) || 180,
      slow
    })
    if (!res.ok) set(phraseNotice, { tone: 'danger', text: res.error ?? '朗读失败' })
  } catch (err) {
    set(phraseNotice, { tone: 'danger', text: `朗读失败：${(err as Error)?.message ?? err}` })
  }
}

async function haltAudio(): Promise<void> {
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
    const res = await plugin.request('pc.phrasesWipe')
    if (res.ok) {
      set(phrases, [])
      set(phraseCounts, { all: 0, en: 0, es: 0, ja: 0 })
      set(cardIndex, 0)
      set(phraseNotice, { tone: 'success', text: `已清空 ${res.removed ?? 0} 条记录` })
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

// ---- 可复用的模块视图 ----
function TranslatorSection(compact: boolean) {
  const snap = read(snapshot)
  const isBusy = read(busy)
  const curDir = read(dir)
  const dirMeta = DIRECTION_CATALOG.find((x) => x.value === curDir) ?? DIRECTION_CATALOG[0]
  const foreignText = (curDir.startsWith('zh2') ? read(resultText) : read(sourceText)).trim()
  const speakTitle = dirMeta.lang === 'es' ? '朗读西语' : dirMeta.lang === 'ja' ? '朗读日语' : '朗读英语'
  const err = read(translateError)
  const hint = read(metaHint)
  return (
    <Stack gap={compact ? 'xs' : 'sm'}>
      <Row justify="between" align="center" wrap gap="xs">
        <Select
          label="方向"
          labelHidden
          value={curDir}
          options={DIRECTION_CATALOG.map((x) => ({ value: x.value, label: x.label }))}
          onChange={(v) => set(dir, (DIRECTION_CATALOG.some((x) => x.value === v) ? v : 'zh2en') as TranslationDirection)}
        />
        <Badge tone={snap?.prefs.engine === 'ollama' ? 'success' : 'neutral'}>
          {snap ? `${snap.prefs.engine} · ${snap.prefs.model}` : '…'}
        </Badge>
      </Row>
      <Textarea
        label="原文"
        labelHidden={compact}
        value={read(sourceText)}
        placeholder="输入待翻译文本（Cmd/Ctrl+Enter 执行）"
        rows={compact ? 3 : 4}
        onChange={(v) => set(sourceText, v)}
        onSubmit={() => void executeTranslate()}
      />
      <Row gap="xs" align="center" wrap>
        <Button size={compact ? 'xs' : 'sm'} disabled={isBusy || !read(sourceText).trim()} onPress={() => void executeTranslate()}>
          {isBusy ? '翻译中…' : '翻译'}
        </Button>
        <Button size={compact ? 'xs' : 'sm'} variant="outline" disabled={isBusy} onPress={() => {
          set(sourceText, ''); set(resultText, ''); set(metaHint, null); set(translateError, null)
        }}>
          清空
        </Button>
        {hint ? <Text size="xs" muted>{hint}</Text> : null}
      </Row>
      {err ? <Callout tone="danger" title="翻译失败">{err}</Callout> : null}
      <Textarea
        label="译文"
        labelHidden={compact}
        value={read(resultText)}
        placeholder="译文显示在此处"
        rows={compact ? 3 : 4}
      />
      <Row gap="xs" align="center" wrap>
        <Button size="xs" variant="outline" icon="play" disabled={!foreignText} onPress={() => void speak(foreignText, dirMeta.lang, false)}>
          {speakTitle}
        </Button>
        <Select
          label="倍速"
          labelHidden
          value={PLAYBACK_SPEEDS.some((s) => s.wpm === read(speechRate)) ? read(speechRate) : '180'}
          options={PLAYBACK_SPEEDS.map((s) => ({ value: s.wpm, label: s.label }))}
          onChange={(v) => set(speechRate, v)}
        />
        <Button size="xs" variant="outline" disabled={!foreignText} onPress={() => void speak(foreignText, dirMeta.lang, true)}>
          0.75x
        </Button>
        <Button size="xs" variant="ghost" icon="stop" onPress={() => void haltAudio()}>
          停止
        </Button>
      </Row>
    </Stack>
  )
}

function PhraseControlsSection() {
  const snap = read(snapshot)
  const isBusy = read(busy)
  const voices = read(catalog)
  const notice = read(phraseNotice)
  return (
    <Stack gap="xs">
      <Switch label="自动归档到本地多语言学习文档" checked={read(autoSaveNotes)} onChange={(v) => set(autoSaveNotes, v)} />
      <Row gap="xs">
        <Select
          label="对话默认语种"
          value={read(targetLang)}
          options={LANGUAGE_OPTIONS.map((l) => ({ value: l.code, label: l.label }))}
          onChange={(v) => set(targetLang, (v === 'es' || v === 'ja' ? v : 'en') as TargetLanguage)}
        />
        <Select
          label="默认倍速"
          value={PLAYBACK_SPEEDS.some((s) => s.wpm === read(speechRate)) ? read(speechRate) : '180'}
          options={PLAYBACK_SPEEDS.map((s) => ({ value: s.wpm, label: s.label }))}
          onChange={(v) => set(speechRate, v)}
        />
      </Row>
      <Select
        label="英语语音 (EN)"
        value={voices.en.some((v) => v.id === read(voiceEn)) ? read(voiceEn) : voices.en[0].id}
        options={voices.en.map((v) => ({ value: v.id, label: v.title }))}
        onChange={(v) => set(voiceEn, v)}
      />
      <Row gap="xs">
        <Select
          label="西语语音 (ES)"
          value={voices.es.some((v) => v.id === read(voiceEs)) ? read(voiceEs) : voices.es[0].id}
          options={voices.es.map((v) => ({ value: v.id, label: v.title }))}
          onChange={(v) => set(voiceEs, v)}
        />
        <Select
          label="日语语音 (JA)"
          value={voices.ja.some((v) => v.id === read(voiceJa)) ? read(voiceJa) : voices.ja[0].id}
          options={voices.ja.map((v) => ({ value: v.id, label: v.title }))}
          onChange={(v) => set(voiceJa, v)}
        />
      </Row>
      <Row gap="xs" wrap>
        <Button size="xs" disabled={isBusy} onPress={() => void saveNoticePrefs('phrase')}>保存设置</Button>
        <Button size="xs" variant="outline" icon="download" onPress={() => void exportNotes('md')}>导出 MD</Button>
        <Button size="xs" variant="outline" icon="download" onPress={() => void exportNotes('csv')}>导出 CSV</Button>
        {snap?.digest.hasLegacyNotes ? (
          <Button size="xs" variant="outline" disabled={isBusy} onPress={() => void migrateLegacyNotes()}>导入旧记录</Button>
        ) : null}
      </Row>
      {notice ? <Text size="xs" tone={notice.tone}>{notice.text}</Text> : null}
    </Stack>
  )
}

function PhraseListSection(compact: boolean) {
  const list = read(phrases)
  const counts = read(phraseCounts)
  const snap = read(snapshot)
  return (
    <Stack gap="xs">
      {snap?.prefs.incognito ? (
        <Callout tone="warning">无痕模式已开启，新翻译不会写入学习文档。</Callout>
      ) : null}
      <Row gap="xs" align="center">
        <Input
          label="检索"
          labelHidden
          type="search"
          value={read(keyword)}
          placeholder="检索外语或中文…"
          onChange={(v) => { set(keyword, v); void reloadPhrases(v) }}
        />
        <Select
          label="语种"
          labelHidden
          value={read(langFilter)}
          options={[
            { value: 'all', label: `全部 (${counts.all})` },
            { value: 'en', label: `EN (${counts.en})` },
            { value: 'es', label: `ES (${counts.es})` },
            { value: 'ja', label: `JA (${counts.ja})` }
          ]}
          onChange={(v) => {
            const next = (v === 'en' || v === 'es' || v === 'ja' ? v : 'all') as 'all' | TargetLanguage
            set(langFilter, next)
            set(cardIndex, 0)
            void reloadPhrases(read(keyword), next)
          }}
        />
      </Row>
      {list.length === 0 ? (
        <EmptyState icon="book" title="暂无学习记录" description="翻译任意句子后会自动收录于此。" />
      ) : (
        <Stack gap="xs">
          {(compact ? list.slice(0, 6) : list).map((item) => (
            <Card key={item.id}>
              <Stack gap="xs">
                <Row gap="xs" align="center" wrap>
                  <Badge tone={langTone(item.lang)}>{item.lang.toUpperCase()}</Badge>
                  <Text size="sm" weight="medium">{item.phrase}</Text>
                </Row>
                <Text size="xs" muted>{item.meaning}</Text>
                <Row justify="between" align="center" wrap gap="xs">
                  <Text size="xs" muted>{phraseMeta(item)}</Text>
                  <Row gap="xs">
                    <Button size="xs" variant="outline" onPress={() => void speak(item.phrase, item.lang, false)}>
                      读 ({speedLabel(read(speechRate))})
                    </Button>
                    <Button size="xs" variant="ghost" onPress={() => void speak(item.phrase, item.lang, true)}>0.75x</Button>
                    <Button size="xs" variant="ghost" tone="danger" onPress={() => void deletePhrase(item.id)}>删</Button>
                  </Row>
                </Row>
              </Stack>
            </Card>
          ))}
        </Stack>
      )}
      <Row justify="between" align="center" wrap gap="xs">
        <Text size="xs" muted>{snap?.digest.notesPath ?? '~/.orca/polycove/study-notes.md'}</Text>
        {counts.all > 0 ? (
          <Button size="xs" variant="ghost" tone="danger" onPress={() => void wipeAllPhrases()}>清空学习本</Button>
        ) : null}
      </Row>
    </Stack>
  )
}

function EngineSection() {
  const snap = read(snapshot)
  const isBusy = read(busy)
  const curId = read(engine)
  const meta = findEngine(curId)
  const models = read(localModels)
  const notice = read(engineNotice)
  return (
    <Stack gap="sm">
      <Select
        label="翻译引擎"
        value={curId}
        options={ENGINE_CATALOG.map((item) => ({ value: item.id, label: item.title }))}
        onChange={selectEngine}
      />
      <Callout tone={curId === 'gemini' ? 'warning' : curId === 'ollama' ? 'success' : 'neutral'}>{meta.note}</Callout>
      {curId === 'ollama' ? (
        <Stack gap="xs">
          <Row gap="xs" align="center">
            <Button size="xs" variant="outline" disabled={isBusy} onPress={() => void scanModels(false)}>扫描本机模型</Button>
            <Badge tone={snap?.ollamaOnline ? 'success' : 'warning'}>{snap?.ollamaOnline ? 'Ollama 在线' : '未连接'}</Badge>
          </Row>
          {models.length > 0 ? (
            <Select
              label="已安装模型"
              value={models.some((m) => m.name === read(model)) ? read(model) : models[0].name}
              options={models.map((m) => ({ value: m.name, label: `${m.name}（${m.params || `${m.sizeMb}MB`}${m.thinking ? ' · 自动关思考' : ''}）` }))}
              onChange={(v) => set(model, v)}
            />
          ) : null}
        </Stack>
      ) : null}
      <Input label="Endpoint URL" value={read(endpoint)} placeholder={meta.defaultEndpoint} onChange={(v) => set(endpoint, v)} />
      <Input label="模型 ID" value={read(model)} placeholder={meta.defaultModel} onChange={(v) => set(model, v)} />
      <Row gap="xs">
        <Input label="超时（秒）" value={read(timeoutSec)} onChange={(v) => set(timeoutSec, v)} />
        {curId === 'ollama' ? <Input label="保活时长" value={read(keepAlive)} onChange={(v) => set(keepAlive, v)} /> : null}
        {curId === 'anthropic' ? <Input label="API 版本" value={read(anthropicVersion)} onChange={(v) => set(anthropicVersion, v)} /> : null}
      </Row>
      {meta.needsKey ? (
        <Input
          label={snap?.hasKey ? 'API Key（已加密保存，填新值覆盖）' : 'API Key（仅经 stdin 内存传递）'}
          type="password"
          value={read(keyDraft)}
          placeholder={snap?.hasKey ? '••••••' : 'sk-...'}
          onChange={(v) => set(keyDraft, v)}
        />
      ) : (
        <Text size="xs" muted>本地 Ollama 离线直连，无需 API Key。</Text>
      )}
      <Row gap="xs" align="center" wrap>
        <Button size="xs" disabled={isBusy} onPress={() => void saveEnginePrefs()}>保存</Button>
        <Button size="xs" variant="outline" disabled={isBusy || (meta.needsKey && !snap?.hasKey)} onPress={() => void runProbe()}>测试</Button>
        {snap?.hasKey ? <Button size="xs" variant="outline" disabled={isBusy} onPress={() => void removeApiKey()}>移除 Key</Button> : null}
        <Badge tone={meta.needsKey ? (snap?.hasKey ? 'success' : 'neutral') : 'success'}>
          {meta.needsKey ? (snap?.hasKey ? '已配 Key' : '缺 Key') : '免 Key'}
        </Badge>
      </Row>
      {notice ? <Text size="xs" tone={notice.tone}>{notice.text}</Text> : null}
    </Stack>
  )
}

function SecuritySection() {
  const snap = read(snapshot)
  const isBusy = read(busy)
  const notice = read(securityNotice)
  const modKey = typeof navigator !== 'undefined' && !/Mac/i.test(navigator.platform) ? 'Alt' : 'Option'
  return (
    <Stack gap="sm">
      <Switch
        label="启用聊天框原位胶囊（PC EN/ES/JA）"
        checked={snap?.overlayEnabled ?? false}
        disabled={!snap || isBusy}
        onChange={(on) => void withBusySnapshot(plugin.request('pc.setOverlay', { enabled: on }))}
      />
      <Callout tone="warning" title="调试端口提示">
        原位胶囊需开启 127.0.0.1:{snap?.debugPort ?? 9333}（无内置鉴权）。如仅在面板中使用翻译与学习本，可保持关闭。
      </Callout>
      <Row gap="xs" align="center" wrap>
        {snap && !snap.debugPortOpen ? (
          <Button size="xs" disabled={isBusy} onPress={triggerRelaunch}>
            {read(confirmRelaunch) ? '确认重启？当前任务会中断' : `重启 Orca（端口 ${snap.debugPort}）`}
          </Button>
        ) : null}
        {snap?.overlayEnabled ? (
          <Button size="xs" variant="outline" disabled={isBusy} onPress={() => void withBusySnapshot(plugin.request('pc.restartBridge'))}>重启桥接</Button>
        ) : null}
        <Badge tone={snap?.debugPortOpen ? 'success' : 'neutral'}>{snap?.debugPortOpen ? `端口 ${snap.debugPort} 开` : '端口未开'}</Badge>
        {snap?.overlayEnabled ? <Badge tone={snap.bridgeRunning ? 'success' : 'warning'}>{snap.bridgePid ? `PID ${snap.bridgePid}` : '守护未跑'}</Badge> : null}
      </Row>
      <Text size="xs" muted>按 {modKey}+回车发送原文；按住 Shift 点消息旁「读」使用 0.75x 慢速。</Text>
      <Separator />
      <Switch label="无痕模式（译文、映射与学习本均不落盘）" checked={read(incognito)} onChange={(v) => set(incognito, v)} />
      <Switch label="云端发送前拦截疑似 API Key / 私钥" checked={read(guardSecrets)} onChange={(v) => set(guardSecrets, v)} />
      <Input label="磁盘缓存上限（条）" value={read(cacheLimit)} onChange={(v) => set(cacheLimit, v)} />
      <Row gap="xs" wrap>
        <Button size="xs" disabled={isBusy} onPress={() => void saveNoticePrefs('security')}>保存安全设置</Button>
        <Button size="xs" variant="outline" disabled={isBusy} onPress={() => void clearCacheNow()}>清空缓存</Button>
      </Row>
      {notice ? <Text size="xs" tone={notice.tone}>{notice.text}</Text> : null}
      {snap ? (
        <KeyValue
          label="安全摘要"
          items={[
            { label: '数据目录', value: snap.digest.storeDir, code: true },
            { label: '目录权限', value: snap.digest.dirMode, tone: 'success' },
            { label: '学习记录', value: `${snap.digest.phraseTotal} 条` },
            { label: '译文缓存', value: `${snap.digest.cacheFiles} 条` },
            { label: '原文映射', value: `${snap.digest.originRows} 条` },
            { label: 'Key 传递', value: snap.digest.keyPolicy },
            { label: 'URL 策略', value: snap.digest.urlPolicy }
          ]}
        />
      ) : null}
      {snap?.lastError ? <Text size="xs" tone="danger">{snap.lastError}</Text> : null}
    </Stack>
  )
}

function FlashcardView() {
  const list = read(phrases)
  const idx = read(cardIndex)
  const shown = read(revealMeaning)
  const card = list.length ? list[idx % list.length] : null
  if (!card) {
    return (
      <Card title="今日复习卡">
        <EmptyState icon="book" title="学习本还是空的" description="先在下方「互译」或聊天框翻译几句，这里会自动生成闪卡。" />
      </Card>
    )
  }
  const safeIdx = idx % list.length
  return (
    <Box border padding="sm" radius="md" background="card" gap="sm">
      <Row justify="between" align="center">
        <Badge tone={langTone(card.lang)}>{card.lang.toUpperCase()} · {safeIdx + 1}/{list.length}</Badge>
        <Text size="xs" muted>{phraseMeta(card)}</Text>
      </Row>
      <Heading level={3}>{card.phrase}</Heading>
      {shown ? (
        <Box background="muted" padding="xs" radius="sm">
          <Text size="sm">{card.meaning}</Text>
        </Box>
      ) : (
        <Button size="xs" variant="outline" onPress={() => set(revealMeaning, true)}>显示中文释义</Button>
      )}
      <Row justify="between" align="center" wrap gap="xs">
        <Row gap="xs">
          <Button size="xs" icon="play" onPress={() => void speak(card.phrase, card.lang, false)}>朗读 ({speedLabel(read(speechRate))})</Button>
          <Button size="xs" variant="outline" onPress={() => void speak(card.phrase, card.lang, true)}>0.75x</Button>
          <Button size="xs" variant="ghost" icon="stop" onPress={() => void haltAudio()}>停</Button>
        </Row>
        <Row gap="xs">
          <Button size="xs" variant="outline" onPress={() => { set(revealMeaning, false); set(cardIndex, (safeIdx - 1 + list.length) % list.length) }}>上一张</Button>
          <Button size="xs" variant="outline" onPress={() => { set(revealMeaning, false); set(cardIndex, (safeIdx + 1) % list.length) }}>下一张</Button>
        </Row>
      </Row>
    </Box>
  )
}

export default function Studio() {
  const snap = read(snapshot)
  const mode = read(layoutMode)
  const counts = read(phraseCounts)

  const statusTone = !snap ? 'neutral' : snap.overlayEnabled && snap.bridgeRunning && snap.debugPortOpen && snap.ready ? 'success' : snap.ready ? 'accent' : 'neutral'
  const statusText = !snap ? '连接中' : snap.overlayEnabled && snap.bridgeRunning && snap.debugPortOpen && snap.ready ? '原位已连' : snap.ollamaOnline && snap.prefs.engine === 'ollama' ? '本机就绪' : snap.ready ? '就绪' : '待配置'

  return (
    <Stack gap="sm">
      <Row justify="between" align="center">
        <Heading level={2}>PolyCove</Heading>
        <Badge tone={statusTone}>{statusText}</Badge>
      </Row>

      <Row gap="xs" align="center" wrap>
        {LAYOUT_MODES.map((item) => (
          <Button
            key={item.value}
            size="xs"
            variant={mode === item.value ? 'solid' : 'ghost'}
            onPress={() => void changeLayout(item.value)}
          >
            {item.short}
          </Button>
        ))}
        <Badge tone={langTone(read(targetLang))}>{read(targetLang).toUpperCase()}</Badge>
      </Row>

      {mode === 'workbench' ? (
        <Stack gap="sm">
          <Box border padding="xs" radius="md" background="muted">
            <Row justify="between" align="center" wrap gap="xs">
              <Text size="xs" weight="medium">{snap ? `${snap.prefs.engine} · ${snap.prefs.model}` : '初始化中'}</Text>
              <Text size="xs" muted>已收录 {counts.all} 条（EN {counts.en} / ES {counts.es} / JA {counts.ja}）</Text>
            </Row>
          </Box>
          <Tabs label="工作台导航" value={read(workbenchTab)} onChange={(v) => { set(workbenchTab, v); if (v === 'notes') void reloadPhrases() }}>
            <Tab value="translate" label="互译" icon="globe">
              {TranslatorSection(false)}
            </Tab>
            <Tab value="notes" label="学习本" icon="book">
              <Stack gap="sm">
                <Card title="语种与发音">{PhraseControlsSection()}</Card>
                {PhraseListSection(false)}
              </Stack>
            </Tab>
            <Tab value="engine" label="引擎" icon="settings">
              {EngineSection()}
            </Tab>
            <Tab value="security" label="安全" icon="plug">
              {SecuritySection()}
            </Tab>
          </Tabs>
        </Stack>
      ) : null}

      {mode === 'compact' ? (
        <Stack gap="xs">
          {TranslatorSection(true)}
          <Separator />
          <Collapsible title={`学习本（${counts.all} 条）`}>
            <Stack gap="xs">
              {PhraseControlsSection()}
              {PhraseListSection(true)}
            </Stack>
          </Collapsible>
          <Collapsible title="引擎与模型">
            {EngineSection()}
          </Collapsible>
          <Collapsible title="原位胶囊与安全">
            {SecuritySection()}
          </Collapsible>
        </Stack>
      ) : null}

      {mode === 'review' ? (
        <Stack gap="sm">
          {FlashcardView()}
          <Tabs label="复习视图" value={read(reviewSubTab)} onChange={(v) => { set(reviewSubTab, v); if (v === 'list') void reloadPhrases() }}>
            <Tab value="list" label="列表" icon="book">
              <Stack gap="sm">
                {PhraseControlsSection()}
                {PhraseListSection(false)}
              </Stack>
            </Tab>
            <Tab value="quick" label="互译" icon="globe">
              {TranslatorSection(true)}
            </Tab>
            <Tab value="config" label="配置" icon="settings">
              <Stack gap="sm">
                {EngineSection()}
                <Separator />
                {SecuritySection()}
              </Stack>
            </Tab>
          </Tabs>
        </Stack>
      ) : null}
    </Stack>
  )
}
