// PolyCove 综合测试套件：安全守卫、全新协议、多语言学习本、离线倍速朗读、
// 智谱 thinking 关闭与回退、Live Ollama 三语翻译、注入层编译与原创性检查。
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const TEMP_STORE = mkdtempSync(join(tmpdir(), 'pc-suite-'))
process.env.POLYCOVE_DATA_DIR = TEMP_STORE

const guard = await import('./guard.mjs')
const translator = await import('./translator.mjs')
const phrasebook = await import('./phrasebook.mjs')
const voice = await import('./voice.mjs')

test.after(() => {
  try { rmSync(TEMP_STORE, { recursive: true, force: true }) } catch {}
})

test('endpoint guard enforces https for cloud and loopback http only for ollama', () => {
  assert.equal(guard.assertSafeEndpoint('http://127.0.0.1:11434/', 'ollama'), 'http://127.0.0.1:11434')
  assert.equal(guard.assertSafeEndpoint('http://localhost:11434', 'ollama'), 'http://localhost:11434')
  assert.throws(() => guard.assertSafeEndpoint('http://10.0.0.5:11434', 'ollama'))
  assert.throws(() => guard.assertSafeEndpoint('http://open.bigmodel.cn/api/paas/v4', 'zhipu'))
  assert.throws(() => guard.assertSafeEndpoint('https://u:p@api.groq.com/openai/v1', 'groq'))
  assert.throws(() => guard.assertSafeEndpoint('https://api.groq.com/openai/v1?x=1', 'groq'))
})

test('shell url, ws loopback, and bridge process checks are strict', () => {
  assert.equal(guard.isOrcaShellUrl('file:///Applications/Orca.app/out/renderer/index.html'), true)
  assert.equal(guard.isOrcaShellUrl('http://localhost:3000'), false)
  assert.equal(guard.isLoopbackWs('ws://127.0.0.1:9333/devtools/browser/1', 9333), true)
  assert.equal(guard.isLoopbackWs('ws://evil.host:9333/devtools/browser/1', 9333), false)
  assert.equal(guard.matchesBridgeProcess('/Orca /x/polycove/runtime/cdp-bridge.mjs 9333', '/x/polycove/runtime/cdp-bridge.mjs'), true)
  assert.equal(guard.matchesBridgeProcess('/usr/bin/python3 app.py', '/x/polycove/runtime/cdp-bridge.mjs'), false)
})

test('token parity and {"results":[...]} JSON extractor work cleanly', () => {
  const raw = '<think>plan</think>\n```json\n{"results":["Check [[#0]] and [[#1]]"]}\n```'
  assert.deepEqual(translator.extractResultsArray(raw, 1), ['Check [[#0]] and [[#1]]'])
  assert.equal(guard.verifyTokenParity('请看 [[#0]] 和 [[#1]]', 'Check [[#1]] and [[#0]]'), true)
  assert.equal(guard.verifyTokenParity('请看 [[#0]] 和 [[#1]]', 'Check [[#0]]'), false)
  assert.equal(guard.verifyTokenParity('请看 [[#0]]', 'Check [[#0]] [[#0]]'), false)
})

test('prototype pollution blocked on dictionary and pc:toggle-chat', async () => {
  const parsed = JSON.parse('{"__proto__":{"boom":1},"ok":true}')
  const clean = guard.sanitizeDictionary(parsed)
  assert.equal(Object.getPrototypeOf(clean), null)
  assert.equal(({}).boom, undefined)
  const bad = await translator.dispatchBridgeRpc({ action: 'pc:toggle-chat', chatId: '__proto__', active: true }, '')
  assert.equal(bad.ok, false)
})

test('isolated env removes host secrets and credential scanner blocks cloud leaks', async () => {
  const env = guard.buildIsolatedEnv({ PATH: '/usr/bin', OPENAI_API_KEY: 'sk-secret', GITHUB_TOKEN: 'ghp_secret' })
  assert.equal(env.ELECTRON_RUN_AS_NODE, '1')
  assert.equal(env.OPENAI_API_KEY, undefined)
  assert.equal(env.GITHUB_TOKEN, undefined)
  await assert.rejects(
    () => translator.runTranslation({
      engine: 'groq',
      endpoint: 'https://api.groq.com/openai/v1',
      model: 'openai/gpt-oss-120b',
      guardSecrets: true,
      incognito: true
    }, 'gsk_dummy', 'zh2en', ['泄露 ghp_1234567890abcdefghijklmnop']),
    /疑似凭证/
  )
})

test('zhipu disables thinking mode and gracefully falls back on 400', async () => {
  const orig = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    calls.push({ url, redirect: init.redirect, body })
    if (calls.length === 1) {
      return new Response(JSON.stringify({ error: { message: 'unsupported thinking parameter' } }), { status: 400 })
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"results":["Hola"]}' } }] }), { status: 200 })
  }
  try {
    const res = await translator.runTranslation({
      engine: 'zhipu',
      endpoint: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'glm-4.7-flash',
      incognito: true
    }, 'zhipu_key_123', 'zh2es', ['你好'])
    assert.deepEqual(res.results, ['Hola'])
    assert.equal(calls.length, 2)
    assert.equal(calls[0].redirect, 'error')
    assert.deepEqual(calls[0].body.thinking, { type: 'disabled' })
    assert.equal(calls[1].body.thinking, undefined)
  } finally {
    globalThis.fetch = orig
  }
})

test('phrasebook deduplicates, filters by language, blocks secrets, sets 0600, escapes CSV', () => {
  phrasebook.wipePhrases()
  assert.equal(phrasebook.recordPhrase({ phrase: 'sk-1234567890abcdefghijklmnop', meaning: '密钥', lang: 'en' }).saved, false)
  phrasebook.recordPhrase({ phrase: '=1+1 <seg0>test</seg0> [[#0]]', meaning: '公式测试', lang: 'en', dir: 'zh2en', origin: 'compose' })
  assert.equal(phrasebook.recordPhrase({ phrase: '=1+1 test', meaning: '公式测试', lang: 'en', dir: 'zh2en', origin: 'message' }).merged, true)
  phrasebook.recordPhrase({ phrase: 'Revisa este error', meaning: '检查错误', lang: 'es', dir: 'zh2es', origin: 'studio' })
  phrasebook.recordPhrase({ phrase: 'このバグを確認してください', meaning: '确认这个 bug', lang: 'ja', dir: 'zh2ja', origin: 'studio' })

  assert.equal(phrasebook.queryPhrases().total, 3)
  assert.equal(phrasebook.queryPhrases({ lang: 'es' }).matched, 1)
  assert.equal(phrasebook.queryPhrases({ lang: 'ja' }).matched, 1)
  assert.equal(phrasebook.queryPhrases().counts.en, 1)
  if (process.platform !== 'win32') {
    assert.equal(statSync(phrasebook.PHRASES_FILE).mode & 0o777, 0o600)
    assert.equal(statSync(phrasebook.NOTES_MD_FILE).mode & 0o777, 0o600)
  }
  const csv = phrasebook.exportPhrases('csv')
  assert.ok(csv.content.includes('"\'=1+1 test"'))
  assert.ok(csv.content.includes('"ES"') && csv.content.includes('"JA"'))
  phrasebook.wipePhrases()
})

test('incognito mode skips writing phrases and origin map to disk', async () => {
  guard.writePrivateFile(translator.PREFS_FILE, JSON.stringify({ engine: 'ollama', incognito: true, autoSaveNotes: true }))
  await translator.dispatchBridgeRpc({ action: 'pc:store-origin', phrase: 'Secret reply', zh: '保密消息', dir: 'zh2en' }, '')
  assert.equal(existsSync(translator.ORIGIN_MAP_FILE), false)
  assert.equal(phrasebook.countPhrases(), 0)
  const hit = await translator.dispatchBridgeRpc({ action: 'pc:lookup-origin', phrase: 'Secret reply' }, '')
  assert.equal(hit.zh, '保密消息')
})

test('voice helper supports multipliers 0.5x~2.0x and unicode voice names safely', async () => {
  assert.equal(voice.prepareSpeechText('Hi <seg0>team</seg0> [[#0]] `ok`\x00'), 'Hi team ok')
  assert.equal(voice.resolveWpm({ speed: 0.5 }), 90)
  assert.equal(voice.resolveWpm({ slow: true }), 135)
  assert.equal(voice.resolveWpm({ speed: 1.5 }), 270)
  assert.equal(voice.resolveWpm({ speed: 2 }), 360)
  assert.equal(voice.resolveWpm({ rate: 999 }), 380)
  assert.equal(voice.safeVoiceId('Mónica', 'es'), 'Mónica')
  assert.equal(voice.safeVoiceId('Samantha; rm -rf /', 'en'), 'Samantha')
  const catalog = await voice.discoverVoices()
  assert.ok(catalog.en.length > 0 && catalog.es.length > 0 && catalog.ja.length > 0)
})

test('live Ollama translates zh2en, zh2es, and zh2ja with [[#0]] preserved', async (t) => {
  let models
  try {
    models = await translator.probeOllamaModels('http://127.0.0.1:11434')
  } catch {
    t.skip('Ollama 未运行')
    return
  }
  if (!models.length) { t.skip('Ollama 未安装模型'); return }
  const model = models[0].name
  const prefs = { engine: 'ollama', endpoint: 'http://127.0.0.1:11434', model, timeoutSec: 60, incognito: true }
  const en = await translator.runTranslation(prefs, '', 'zh2en', ['请检查 `src/background.ts` 不要改 [[#0]]'])
  const es = await translator.runTranslation(prefs, '', 'zh2es', ['请检查 `src/background.ts` 里的超时逻辑'])
  const ja = await translator.runTranslation(prefs, '', 'zh2ja', ['请检查 `src/background.ts` 里的超时逻辑'])
  assert.ok(en.results[0].includes('[[#0]]') && en.results[0].includes('src/background.ts'), en.results[0])
  assert.ok(es.results[0].includes('src/background.ts'), es.results[0])
  assert.ok(/[\u3040-\u30ff]/.test(ja.results[0]) && ja.results[0].includes('src/background.ts'), ja.results[0])
})

test('overlay compiles cleanly, avoids dangerous DOM APIs, and has zero legacy identifiers', () => {
  const overlaySrc = readFileSync(new URL('../browser/overlay.js', import.meta.url), 'utf8').trim().replace(/;+$/, '')
  const bridgeSrc = readFileSync(new URL('./cdp-bridge.mjs', import.meta.url), 'utf8')
  const factory = new Function(`return (${overlaySrc})`)
  assert.equal(typeof factory(), 'function')
  assert.ok(!/\binnerHTML\b|\bouterHTML\b|\beval\s*\(|\bdocument\.write\b/.test(overlaySrc))
  assert.ok(!/orcaTranslate|otr-|otrl-|tr:translate|⟦|linguaflow|LinguaFlow/.test(overlaySrc))
  assert.ok(!/orcaTranslate|__orcaTrLocal|ORCA_TRANSLATE_KEY|linguaflow|LinguaFlow/.test(bridgeSrc))
})

test('manual vocabulary saves support disabled auto-save, guard secrets and never inflate duplicate hits', async () => {
  phrasebook.wipePhrases()
  guard.writePrivateFile(translator.PREFS_FILE, JSON.stringify({ autoSaveNotes: false, incognito: false }))
  const item = { action: 'pc:add-phrase', dir: 'es2zh', phrase: 'Buenos días', meaning: '早上好', origin: 'compose' }
  assert.deepEqual(await translator.dispatchBridgeRpc(item, ''), { ok: true, merged: false })
  assert.deepEqual(await translator.dispatchBridgeRpc({ ...item, dir: 'zh2es' }, ''), { ok: true, merged: true })
  const data = phrasebook.queryPhrases()
  assert.equal(data.total, 1)
  assert.equal(data.items[0].hits, 1)
  assert.equal(data.items[0].lang, 'es')
  assert.equal(data.items[0].origin, 'compose')
  assert.match(readFileSync(phrasebook.NOTES_MD_FILE, 'utf8'), /Buenos días/)
  for (const bad of [
    { phrase: '' }, { dir: 'bad' }, { meaning: 'ghp_1234567890abcdefghijklmnop' },
    { phrase: 'x'.repeat(4001) }, { phrase: 'sk-1234567890abcdefghijklmnop' }
  ]) {
    assert.equal((await translator.dispatchBridgeRpc({ ...item, ...bad }, '')).ok, false)
  }
  guard.writePrivateFile(translator.PREFS_FILE, JSON.stringify({ incognito: true }))
  assert.equal((await translator.dispatchBridgeRpc({ ...item, phrase: 'Hola' }, '')).ok, false)
  assert.equal(phrasebook.countPhrases(), 1)
  phrasebook.wipePhrases()
})

test('the CLI can save a vocabulary pair but never auto-saves a back-translation', async () => {
  const { execFileSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const file = fileURLToPath(new URL('./translator.mjs', import.meta.url))
  const run = (cmd, input) => JSON.parse(execFileSync(process.execPath, [file, cmd], {
    input: JSON.stringify(input), env: { ...process.env, POLYCOVE_DATA_DIR: TEMP_STORE }
  }))
  const prefs = { engine: 'ollama', autoSaveNotes: true, incognito: false }
  guard.writePrivateFile(translator.PREFS_FILE, JSON.stringify(prefs))
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ message: { content: '{"results":["小词典"]}' } }))
    await translator.runTranslation(prefs, '', 'en2zh', ['Mini dictionary'])
  } finally { globalThis.fetch = original }
  const pair = { text: 'Mini dictionary', dir: 'en2zh' }
  const preview = run('--translate', { ...pair, preview: true })
  assert.equal(preview.text, '小词典')
  assert.equal(phrasebook.countPhrases(), 0)
  assert.equal(run('--translate', pair).ok, true)
  assert.equal(phrasebook.countPhrases(), 1)
  const entry = { phrase: 'Mini dictionary', meaning: '小词典', dir: 'en2zh' }
  assert.equal(run('--phrase-add', entry).merged, true)
  assert.equal(phrasebook.queryPhrases().items[0].hits, 1)
  guard.writePrivateFile(translator.PREFS_FILE, JSON.stringify({ ...prefs, incognito: true }))
  assert.equal(run('--phrase-add', { ...entry, phrase: 'Pocket dictionary' }).ok, false)
  assert.equal(phrasebook.countPhrases(), 1)
  assert.equal(voice.inferSpeechLang('早上好', 'zh'), 'zh')
  phrasebook.wipePhrases()
})

test('Drive CSV exports only study columns and blocks even previously saved credentials', () => {
  phrasebook.wipePhrases()
  const item = { lang: 'ja', phrase: 'こんにちは', meaning: '你好', origin: 'studio', engineModel: 'not-in-backup' }
  phrasebook.recordPhrase(item)
  const csv = phrasebook.exportPhrases('csv', { drive: true })
  assert.equal(csv.count, 1)
  assert.match(csv.content, /"JA","こんにちは","你好"/)
  assert.doesNotMatch(csv.content, /not-in-backup/)
  for (const key of ['phrase', 'meaning']) {
    const row = { ...item, id: 'legacy', [key]: 'sk-1234567890abcdefghijklmnop' }
    guard.writePrivateFile(phrasebook.PHRASES_FILE, JSON.stringify([row]))
    const result = phrasebook.exportPhrases('csv', { drive: true })
    assert.equal(result.ok, false)
    assert.equal(result.content, undefined)
    assert.match(result.error, /疑似凭证/)
  }
  phrasebook.wipePhrases()
})

test('pc:set-lang validates language code and preserves existing preferences', async () => {
  const prev = existsSync(translator.PREFS_FILE) ? readFileSync(translator.PREFS_FILE, 'utf8') : null
  try {
    guard.writePrivateFile(translator.PREFS_FILE, JSON.stringify({ engine: 'ollama', targetLang: 'en', overlayEnabled: true, layoutMode: 'compact' }))
    const bad = await translator.dispatchBridgeRpc({ action: 'pc:set-lang', lang: 'fr' }, '')
    assert.equal(bad.ok, false)
    const ok = await translator.dispatchBridgeRpc({ action: 'pc:set-lang', lang: 'ja' }, '')
    assert.equal(ok.ok, true)
    assert.equal(ok.targetLang, 'ja')
    const saved = JSON.parse(readFileSync(translator.PREFS_FILE, 'utf8'))
    assert.equal(saved.targetLang, 'ja')
    assert.equal(saved.overlayEnabled, true)
    assert.equal(saved.layoutMode, 'compact')
  } finally {
    if (prev !== null) guard.writePrivateFile(translator.PREFS_FILE, prev)
  }
})

test('IndexTTS endpoint guard blocks non-loopback HTTP and resolves reference audio safely', async () => {
  const indextts = await import('./indextts.mjs')
  assert.equal(indextts.validateIndexTtsEndpoint('http://127.0.0.1:7862/'), 'http://127.0.0.1:7862')
  assert.throws(() => indextts.validateIndexTtsEndpoint('http://example.com:7862'), /回环/)
  assert.throws(() => indextts.validateIndexTtsEndpoint('http://127.0.0.1:7862?foo=1'), /查询参数/)
  const res = await indextts.probeIndexTts('http://example.com:7862')
  assert.equal(res.ok, false)
  assert.throws(() => indextts.spawnWavPlayer('relative.wav', 180), /无效/)
  assert.equal(indextts.isTooShortForIndexTts('and', 'en'), true)
  assert.equal(indextts.isTooShortForIndexTts('customization', 'en'), false)
  assert.equal(indextts.isTooShortForIndexTts('How are you?', 'en'), false)
  assert.equal(indextts.isTooShortForIndexTts('你好', 'zh'), true)
})

test('translateWithSplit automatically bisects batches when model returns mismatched item count', async () => {
  let calls = 0
  const results = await translator.translateWithSplit(async (payload) => {
    calls++
    const { inputs } = JSON.parse(payload)
    // 模拟 4 段合并返回 3 条（条数不匹配），折半为 2+2 后正常返回
    if (inputs.length >= 4) return JSON.stringify({ results: inputs.slice(0, 3) })
    return JSON.stringify({ results: inputs.map((s) => `ZH:${s}`) })
  }, ['a', 'b', 'c', 'd'])
  assert.deepEqual(results, ['ZH:a', 'ZH:b', 'ZH:c', 'ZH:d'])
  assert.equal(calls, 3)
})

test('overlay protects URLs, markdown links, inline code and skips pure URL lines', () => {
  const src = readFileSync(new URL('../browser/overlay.js', import.meta.url), 'utf8')
  const start = src.indexOf('const isBareText =')
  const end = src.indexOf('async function interceptAndSend')
  assert.ok(start > 0 && end > start)
  const build = new Function('shouldInterceptInput', `${src.slice(start, end)}; return { extractDocSegments, restoreDocNodes }`)
  const { extractDocSegments, restoreDocNodes } = build((t) => /[\u3400-\u9fff]/.test(t))

  const doc1 = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '帮我看看 https://github.com/a/b?x=1&y=2，还有 [文档](https://example.com/docs).' }] }] }
  const segs1 = extractDocSegments(doc1)
  assert.equal(segs1.length, 1)
  assert.equal(segs1[0].text, '帮我看看 [[#0]]，还有 [文档]([[#1]]).')
  const restored = restoreDocNodes('Please check [[#0]], and [docs]([[#1]]).', segs1[0].kept)
  assert.deepEqual(restored, [{ type: 'text', text: 'Please check https://github.com/a/b?x=1&y=2, and [docs](https://example.com/docs).' }])

  // 纯链接（即使路径含中文）也不应被拦截翻译
  const doc2 = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'https://example.com/中文路径' }] }] }
  assert.equal(extractDocSegments(doc2).length, 0)

  // 行内代码同样被保护
  const doc3 = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '执行 `npm test` 检查' }] }] }
  const segs3 = extractDocSegments(doc3)
  assert.equal(segs3[0].text, '执行 [[#0]] 检查')
  assert.deepEqual(restoreDocNodes('Run [[#0]] to verify', segs3[0].kept), [{ type: 'text', text: 'Run `npm test` to verify' }])
})
