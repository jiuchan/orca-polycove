// PolyCove 面板测试：验证三种 UI 布局模式切换、翻译与倍速朗读、闪卡复习、引擎预设。
import { assert, mockHost, mount, test } from 'orca/testing'
import type { FlowSnapshot } from './contracts'
import * as studio from './studio'

test('long IndexTTS jobs show progress and remain stoppable without a pending panel request', async () => {
  let stopped = false
  const view = await mount(studio, { host: mockHost({ requests: {
    ...defaultRequests,
    'pc.speak': () => ({ ok: true, engine: 'indextts', pending: true }),
    'pc.haltSpeech': () => { stopped = true; return { ok: true } }
  } }) })
  try {
    await view.type({ label: '原文' }, '这是后台语音合成测试。')
    await view.press({ text: '朗读中文' })
    assert.ok(view.find({ text: /IndexTTS 正在合成/ }))
    await view.post('pc.speechState', { state: 'playing' })
    assert.ok(view.find({ text: '已开始朗读' }))
    await view.press({ label: '停止朗读' })
    assert.equal(stopped, true)
    assert.equal(view.find({ text: '已开始朗读' }), null)
    assert.deepEqual(view.errors, [])
  } finally { await view.unmount() }
})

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

test('direction swap reuses the translation and keeps an untranslated draft intact', async () => {
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.translate': () => ({ ok: true, text: 'Buenos días', ms: 23 })
  } })
  const view = await mount(studio, { host, theme: 'dark' })
  await view.select({ label: '方向' }, 'zh2es')
  await view.type({ label: '原文' }, '早上好', { submit: true })
  await view.press({ text: '⇄ 换向' })
  assert.equal(view.valueOf({ label: '方向' }), 'es2zh')
  assert.equal(view.valueOf({ label: '原文' }), 'Buenos días')
  assert.equal(view.valueOf({ label: '译文' }), '早上好')
  await view.type({ label: '原文' }, 'Hola', { replace: true })
  assert.equal(view.valueOf({ label: '译文' }), '')
  await view.press({ text: '⇄ 换向' })
  assert.equal(view.valueOf({ label: '原文' }), 'Hola')
  await view.press({ label: '清空' })
  assert.equal(view.valueOf({ label: '原文' }), '')
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('review keeps answers hidden until revealed, including after switching cards', async () => {
  const view = await mount(studio, { host: mockHost({ requests: defaultRequests }) })
  await view.press({ text: '复习' })
  assert.equal(view.valueOf({ label: '复习视图' }), 'cards')
  assert.equal(view.find({ text: sampleItems[0].meaning }), null)
  await view.press({ text: '显示中文释义' })
  await view.press({ text: '隐藏中文释义' })
  assert.equal(view.find({ text: sampleItems[0].meaning }), null)
  await view.press({ text: '显示中文释义' })
  await view.press({ text: '下一张' })
  assert.equal(view.find({ text: sampleItems[1].meaning }), null)
  await view.select({ label: '复习视图' }, 'list')
  assert.ok(view.find({ text: sampleItems[1].meaning }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('a filtered empty phrasebook can reset its search and cancel a wipe', async () => {
  let wipes = 0
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.phrasesQuery': (query) => {
      const all = defaultRequests['pc.phrasesQuery']()
      return query.keyword ? { ...all, items: [], matched: 0 } : all
    },
    'pc.phrasesWipe': () => { wipes++; return { ok: true } }
  } })
  const view = await mount(studio, { host })
  await view.select({ label: '工作台导航' }, 'notes')
  await view.type({ label: '检索' }, 'xyz')
  await view.press({ text: '清除筛选' })
  assert.equal(view.valueOf({ label: '检索' }), '')
  assert.ok(view.find({ text: sampleItems[0].phrase }))
  await view.toggle({ label: '语音与收录设置' })
  await view.press({ text: '清空学习本' })
  await view.press({ text: '取消' })
  assert.equal(wipes, 0)
  assert.ok(view.find({ text: sampleItems[0].phrase }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('layout changes and security saves do not commit the draft engine', async () => {
  const saved: FlowSnapshot['prefs'][] = []
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.savePrefs': ({ prefs }) => {
      saved.push(prefs)
      return { ...sampleSnap, prefs }
    }
  } })
  const view = await mount(studio, { host })
  await view.select({ label: '工作台导航' }, 'engine')
  await view.select({ label: '翻译引擎' }, 'zhipu')
  await view.select({ label: '工作台导航' }, 'security')
  await view.toggle({ label: '无痕模式' })
  await view.press({ text: '极简' })
  assert.deepEqual(saved[0], { ...sampleSnap.prefs, layoutMode: 'compact' })
  await view.press({ text: '工作台' })
  await view.press({ text: '保存安全设置' })
  assert.deepEqual(saved[2], { ...sampleSnap.prefs, incognito: true })
  await view.select({ label: '工作台导航' }, 'engine')
  assert.equal(view.valueOf({ label: '翻译引擎' }), 'zhipu')
  await view.press({ text: '保存' })
  assert.equal(saved[3].engine, 'zhipu')
  assert.equal(saved[3].incognito, true)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('compact translator keeps slow playback and stop next to the rate control', async () => {
  let slow = false
  let stopped = false
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.speak': (request) => { slow = !!request.slow; return { ok: true } },
    'pc.haltSpeech': () => { stopped = true; return { ok: true } }
  } })
  const view = await mount(studio, { host, theme: 'dark' })
  await view.press({ text: '极简' })
  await view.select({ label: '方向' }, 'ja2zh')
  await view.type({ label: '原文' }, 'おはよう')
  await view.select({ label: '倍速' }, '225')
  await view.press({ text: '慢读' })
  await view.press({ label: '停止朗读' })
  assert.ok(slow && stopped)
  assert.equal(view.valueOf({ label: '倍速' }), '225')
  await view.toggle({ label: '引擎与模型' })
  await view.toggle({ label: '高级设置' })
  assert.equal(view.valueOf({ label: '超时（秒）' }), '45')
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('both fields copy exact text and speak the language on their side', async () => {
  const copied: string[] = []
  const speech: string[] = []
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.copy': ({ text }) => { copied.push(text); return { ok: true } },
    'pc.translate': () => ({ ok: true, text: 'Buenos días' }),
    'pc.speak': ({ text, lang }) => { speech.push(lang + '/' + text); return { ok: true } }
  } })
  const view = await mount(studio, { host, theme: 'dark' })
  assert.ok(view.find({ label: '复制原文' })?.disabled)
  assert.ok(view.find({ text: '回译' })?.disabled)
  await view.select({ label: '方向' }, 'zh2es')
  await view.type({ label: '原文' }, '  早上好\n')
  await view.press({ label: '复制原文' })
  assert.equal(view.find({ label: '复制原文' })?.props.icon, 'check')
  await view.press({ text: '朗读中文' })
  await view.press({ text: '翻译' })
  await view.press({ label: '复制译文' })
  await view.press({ text: '朗读西语' })
  assert.deepEqual(copied, ['  早上好\n', 'Buenos días'])
  assert.deepEqual(speech, ['zh/早上好', 'es/Buenos días'])
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('back-translation uses the inverse direction, keeps the pair, and clears stale previews', async () => {
  const sent: unknown[] = []
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.translate': (input) => {
      sent.push(input)
      return { ok: true, text: input.preview ? '確認してください' : '请检查' }
    }
  } })
  const view = await mount(studio, { host })
  await view.press({ text: '复习' })
  await view.select({ label: '复习视图' }, 'quick')
  await view.select({ label: '方向' }, 'ja2zh')
  await view.type({ label: '原文' }, 'ご確認ください', { submit: true })
  await view.press({ text: '回译' })
  assert.deepEqual(sent, [
    { text: 'ご確認ください', dir: 'ja2zh' },
    { text: '请检查', dir: 'zh2ja', preview: true }
  ])
  assert.ok(view.find({ text: '確認してください' }))
  assert.equal(view.valueOf({ label: '方向' }), 'ja2zh')
  assert.equal(view.valueOf({ label: '原文' }), 'ご確認ください')
  assert.equal(view.valueOf({ label: '译文' }), '请检查')
  await view.type({ label: '原文' }, '！')
  assert.equal(view.find({ text: '回译对照' }), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('either field can save an edited vocabulary pair without changing the text or requiring auto-save', async () => {
  const pairs: unknown[] = []
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.snapshot': () => ({ ...sampleSnap, prefs: { ...sampleSnap.prefs, autoSaveNotes: false } }),
    'pc.translate': () => ({ ok: true, text: '请保持简洁' }),
    'pc.addPhrase': (input) => { pairs.push(input); return { ok: true, merged: pairs.length === 2 } }
  } })
  const view = await mount(studio, { host })
  await view.select({ label: '方向' }, 'en2zh')
  await view.type({ label: '原文' }, 'Keep it concise', { submit: true })
  for (const side of ['source', 'result']) {
    await view.press({ testId: 'save-' + side })
    assert.equal(view.valueOf({ label: '英语词句' }), 'Keep it concise')
    assert.equal(view.valueOf({ label: '中文释义' }), '请保持简洁')
    await view.type({ label: '英语词句' }, 'concise', { replace: true })
    await view.type({ label: '中文释义' }, '简洁', { replace: true })
    await view.press({ text: '加入学习本' })
    assert.equal(view.valueOf({ label: '原文' }), 'Keep it concise')
    assert.equal(view.valueOf({ label: '译文' }), '请保持简洁')
  }
  assert.ok(view.find({ text: '学习本中已有这条记录' }))
  const expected = { phrase: 'concise', meaning: '简洁', dir: 'en2zh' }
  assert.deepEqual(pairs, [expected, expected])
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('untouched drafts can be added manually without translation and incognito disables saving', async () => {
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.copy': () => ({ ok: false, error: '剪贴板不可用' }),
    'pc.addPhrase': () => ({ ok: false, error: '凭证已拦截' })
  } })
  const view = await mount(studio, { host })
  await view.press({ text: '极简' })
  await view.type({ label: '原文' }, '词典')
  await view.press({ label: '复制原文' })
  assert.ok(view.find({ text: '剪贴板不可用' }))
  await view.press({ testId: 'save-source' })
  assert.ok(view.find({ text: '加入学习本' })?.disabled)
  await view.type({ label: '英语词句' }, 'dictionary')
  await view.press({ text: '加入学习本' })
  assert.ok(view.find({ text: '凭证已拦截' }))
  assert.equal(view.valueOf({ label: '英语词句' }), 'dictionary')
  await view.press({ text: '取消' })
  await view.post('pc.updated', { ...sampleSnap, prefs: { ...sampleSnap.prefs, incognito: true } })
  assert.ok(view.find({ testId: 'save-source' })?.disabled)
  assert.equal(view.valueOf({ label: '原文' }), '词典')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('OneDrive / local backup supports detected shortcut, custom path save, and explicit confirmation', async () => {
  const saved: string[] = []
  const backups: unknown[] = []
  let checks = 0
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.backupInfo': () => {
      checks++
      return {
        ok: true,
        dir: '',
        detected: [{ label: 'OneDrive', path: '/Users/demo/OneDrive/PolyCove' }]
      }
    },
    'pc.backupSaveDir': (input) => {
      saved.push(input.dir)
      return { ok: true, dir: input.dir }
    },
    'pc.backupRun': (input) => {
      backups.push(input)
      return { ok: true, path: `${input.dir}/example.csv` }
    }
  } })
  const view = await mount(studio, { host })
  await view.select({ label: '工作台导航' }, 'notes')
  await view.toggle({ label: '备份与导出' })
  assert.equal(checks, 1)
  assert.ok(view.find({ text: '确认备份（2 条）' })?.disabled)
  await view.select({ label: '快速选择 OneDrive' }, '/Users/demo/OneDrive/PolyCove')
  assert.equal(view.valueOf({ label: '备份文件夹路径' }), '/Users/demo/OneDrive/PolyCove')
  await view.press({ text: '保存路径' })
  assert.deepEqual(saved, ['/Users/demo/OneDrive/PolyCove'])
  assert.equal(backups.length, 0)
  await view.press({ text: '确认备份（2 条）' })
  assert.deepEqual(backups, [{ dir: '/Users/demo/OneDrive/PolyCove', count: 2 }])
  assert.ok(view.find({ text: /已备份 2 条/ }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('OneDrive / local backup stays disabled in incognito mode', async () => {
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.snapshot': () => ({ ...sampleSnap, prefs: { ...sampleSnap.prefs, incognito: true } }),
    'pc.backupInfo': () => ({ ok: true, dir: '', detected: [] })
  } })
  const view = await mount(studio, { host })
  await view.select({ label: '工作台导航' }, 'notes')
  await view.toggle({ label: '备份与导出' })
  assert.ok(view.find({ text: /无痕模式下暂停备份/ }))
  assert.equal(view.find({ text: /确认备份/ }), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('Drive backup requires detection, an explicit destination and confirmation for the whole phrasebook', async () => {
  const backups: unknown[] = []
  let checks = 0
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.driveList': () => { checks++; return { ok: true, remotes: ['My Drive', 'Study'] } },
    'pc.driveBackup': (input) => {
      backups.push(input)
      return { ok: true, path: 'Study:PolyCove/example.csv' }
    }
  } })
  const view = await mount(studio, { host })
  await view.select({ label: '工作台导航' }, 'notes')
  await view.toggle({ label: '备份与导出' })
  await view.toggle({ label: 'Google Drive 备份' })
  assert.equal(checks, 0)
  await view.press({ text: '检测 rclone 连接' })
  assert.equal(checks, 1)
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.errors, [])
  assert.ok(view.find({ text: '确认上传' })?.disabled)
  await view.select({ label: 'Google Drive 连接' }, 'Study')
  assert.ok(view.find({ text: /Study:PolyCove/ }))
  assert.ok(view.find({ text: /全部 2 条/ }))
  assert.equal(backups.length, 0)
  await view.press({ text: '确认上传' })
  assert.deepEqual(backups, [{ remote: 'Study', count: 2 }])
  assert.ok(view.find({ text: /已备份 2 条/ }))
  assert.ok(view.find({ text: '确认上传' })?.disabled)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('Drive backup gives setup instructions for missing accounts and stays off in incognito', async () => {
  for (const incognito of [false, true]) {
    const host = mockHost({ requests: {
      ...defaultRequests,
      'pc.snapshot': () => ({ ...sampleSnap, prefs: { ...sampleSnap.prefs, incognito } }),
      'pc.driveList': () => ({ ok: true, remotes: [] })
    } })
    const view = await mount(studio, { host })
    await view.select({ label: '工作台导航' }, 'notes')
    await view.toggle({ label: '备份与导出' })
    await view.toggle({ label: 'Google Drive 备份' })
    if (incognito) {
      assert.ok(view.find({ text: /无痕模式下暂停云端备份/ }))
      assert.equal(view.find({ text: '检测 rclone 连接' }), null)
    } else {
      await view.press({ text: '检测 rclone 连接' })
      assert.ok(view.find({ text: /rclone config/ }))
    }
    assert.equal(view.find({ text: '确认上传' }), null)
    assert.deepEqual(view.errors, [])
    await view.unmount()
  }
})

test('IndexTTS 2.5 service card supports voice pack switching, custom path, and independent save', async () => {
  const saved: FlowSnapshot['prefs'][] = []
  const host = mockHost({ requests: {
    ...defaultRequests,
    'pc.voicePacks': () => ({
      ok: true,
      packs: [
        { label: '温暖女声（默认）', dir: '', langs: ['en', 'es', 'ja', 'zh'] },
        { label: '沉稳男声', dir: '~/.orca/polycove/speakers-male', langs: ['en', 'es', 'ja', 'zh'] }
      ]
    }),
    'pc.ttsProbe': () => ({ ok: true, model: 'models/mlx-IndexTTS-2.5-8bit', languages: ['zh', 'en', 'ja', 'es'] }),
    'pc.savePrefs': ({ prefs }) => {
      saved.push(prefs)
      return { ...sampleSnap, prefs }
    }
  } })
  const view = await mount(studio, { host })
  await view.select({ label: '工作台导航' }, 'engine')
  assert.ok(view.find({ text: 'IndexTTS 2.5 语音服务' }))
  assert.ok(view.find({ text: '已保存' })?.disabled)
  await view.toggle({ label: '启用 IndexTTS 2.5（本机高质量，失败自动回退）' })
  await view.select({ label: '音色包' }, '~/.orca/polycove/speakers-male')
  assert.ok(view.find({ text: '尚未保存' }))
  await view.press({ text: '检测服务' })
  assert.ok(view.find({ text: /IndexTTS 在线/ }))
  await view.press({ text: '保存语音设置' })
  assert.equal(saved.length, 1)
  assert.equal(saved[0].ttsEngine, 'indextts')
  assert.equal(saved[0].indexTtsRefDir, '~/.orca/polycove/speakers-male')
  assert.ok(view.find({ text: /已保存并启用 IndexTTS 2\.5/ }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
