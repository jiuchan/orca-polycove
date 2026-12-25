// PolyCove 面板测试：验证三种 UI 布局模式切换、翻译与倍速朗读、闪卡复习、引擎预设。
import { assert, mockHost, mount, test } from 'orca/testing'
import type { FlowSnapshot } from './contracts'
import * as studio from './studio'

const sampleSnap: FlowSnapshot = {
  overlayEnabled: false,
  bridgeRunning: false,
  bridgePid: null,
  debugPortOpen: false,
  debugPort: 9333,
  hasKey: false,
  needsKey: false,
  ready: true,
  ollamaOnline: true,
  prefs: {
    engine: 'ollama',
    endpoint: 'http://127.0.0.1:11434',
    model: 'qwen3.5:9b-q4_K_M',
    timeoutSec: 45,
    incognito: false,
    guardSecrets: true,
    ollamaKeepAlive: '10m',
    cacheLimit: 500,
    anthropicVersion: '2023-06-01',
    targetLang: 'en',
    autoSaveNotes: true,
    voiceEn: 'Samantha',
    voiceEs: 'Mónica',
    voiceJa: 'Kyoko',
    speechRate: 180,
    layoutMode: 'workbench'
  },
  digest: {
    storeDir: '~/.orca/polycove',
    notesPath: '~/.orca/polycove/study-notes.md',
    dirMode: '0700',
    cacheFiles: 0,
    originRows: 0,
    phraseTotal: 2,
    keyPolicy: '仅经 stdin 一次性管道传入内存',
    urlPolicy: '云端强制 HTTPS',
    hasLegacyNotes: false
  },
  lastError: null
}

const sampleItems = [
  {
    id: 'pc-a',
    lang: 'en' as const,
    phrase: 'Ship the minimal loop first',
    meaning: '先上线最小闭环',
    dir: 'zh2en' as const,
    origin: 'compose' as const,
    engineModel: 'qwen3.5:9b-q4_K_M',
    updatedAt: Date.now(),
    hits: 2
  },
  {
    id: 'pc-b',
    lang: 'ja' as const,
    phrase: '動作確認をお願いします',
    meaning: '请帮忙确认是否正常运行',
    dir: 'zh2ja' as const,
    origin: 'studio' as const,
    engineModel: 'qwen3.5:9b-q4_K_M',
    updatedAt: Date.now() - 1000,
    hits: 1
  }
]

const defaultRequests = {
  'pc.snapshot': () => sampleSnap,
  'pc.savePrefs': (input: { prefs: FlowSnapshot['prefs'] }) => ({ ...sampleSnap, prefs: input.prefs }),
  'pc.ollamaModels': () => ({ ok: true, models: [] }),
  'pc.voices': () => ({
    ok: true,
    catalog: {
      en: [{ id: 'Samantha', locale: 'en_US', lang: 'en' as const, title: 'Samantha（美音）' }],
      es: [{ id: 'Mónica', locale: 'es_ES', lang: 'es' as const, title: 'Mónica（西班牙）' }],
      ja: [{ id: 'Kyoko', locale: 'ja_JP', lang: 'ja' as const, title: 'Kyoko（日语）' }]
    }
  }),
  'pc.phrasesQuery': () => ({
    ok: true,
    total: 2,
    matched: 2,
    counts: { all: 2, en: 1, es: 0, ja: 1 },
    items: sampleItems,
    notesPath: '~/.orca/polycove/study-notes.md'
  })
}

test('workbench mode translates and speaks at selected multiplier', async () => {
  let spoken: unknown = null
  const host = mockHost({
    requests: {
      ...defaultRequests,
      'pc.translate': () => ({ ok: true, text: 'Keep it concise', cached: false, ms: 380, model: 'qwen3.5:9b-q4_K_M', dir: 'zh2en' }),
      'pc.speak': (input) => { spoken = input; return { ok: true, voice: 'Samantha', lang: 'en', wpm: 270, chars: 15 } }
    }
  })
  const view = await mount(studio, { host })
  await view.type({ label: '原文' }, '保持简洁')
  await view.press({ text: '翻译' })
  assert.equal(view.valueOf({ label: '译文' }), 'Keep it concise')
  await view.select({ label: '倍速' }, '270')
  await view.press({ text: '朗读英语' })
  assert.equal((spoken as { rate: number; text: string }).rate, 270)
  assert.equal((spoken as { rate: number; text: string }).text, 'Keep it concise')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('switches seamlessly between compact and review flashcard modes', async () => {
  const host = mockHost({ requests: defaultRequests })
  const view = await mount(studio, { host })

  await view.press({ text: '极简' })
  assert.ok(view.find({ text: /学习本（2 条）/ }))

  await view.press({ text: '复习' })
  assert.ok(view.find({ text: 'Ship the minimal loop first' }))
  await view.press({ text: '显示中文释义' })
  assert.ok(view.find({ text: '先上线最小闭环' }))
  await view.press({ text: '下一张' })
  assert.ok(view.find({ text: '動作確認をお願いします' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('engine tab includes zhipu glm-4.7-flash preset while keeping ollama default', async () => {
  const host = mockHost({ requests: defaultRequests })
  const view = await mount(studio, { host })
  await view.select({ label: '工作台导航' }, 'engine')
  await view.select({ label: '翻译引擎' }, 'zhipu')
  assert.equal(view.valueOf({ label: 'Endpoint URL' }), 'https://open.bigmodel.cn/api/paas/v4')
  assert.equal(view.valueOf({ label: '模型 ID' }), 'glm-4.7-flash')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
