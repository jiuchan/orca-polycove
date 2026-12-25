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
