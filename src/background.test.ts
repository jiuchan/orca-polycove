// PolyCove 后台 worker 单元测试。
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as bg from './background'

test('defaults to local Ollama, workbench layout, and secure options', async () => {
  const worker = await mountWorker(bg, { host: mockHost() })
  const snap = await worker.request('pc.snapshot')
  assert.equal(snap.overlayEnabled, false)
  assert.equal(snap.needsKey, false)
  assert.equal(snap.ready, true)
  assert.equal(snap.prefs.engine, 'ollama')
  assert.equal(snap.prefs.layoutMode, 'workbench')
  assert.equal(snap.prefs.targetLang, 'en')
  assert.equal(snap.prefs.guardSecrets, true)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('rejects insecure http:// endpoint for cloud engines', async () => {
  const worker = await mountWorker(bg, { host: mockHost() })
  const snap = await worker.request('pc.savePrefs', {
    prefs: {
      engine: 'zhipu',
      endpoint: 'http://open.bigmodel.cn/api/paas/v4',
      model: 'glm-4.7-flash',
      timeoutSec: 30,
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
    }
  })
  assert.ok(snap.lastError && /https/.test(snap.lastError))
  assert.equal(snap.prefs.engine, 'ollama')
  await worker.deactivate()
})

test('clamps rate, timeout, and reads secret from encrypted slot', async () => {
  const host = mockHost({
    storage: {
      overlayEnabled: false,
      prefs: {
        engine: 'anthropic',
        endpoint: '',
        model: '',
        timeoutSec: 999,
        incognito: true,
        guardSecrets: true,
        ollamaKeepAlive: 'bad',
        cacheLimit: 99999,
        anthropicVersion: 'bad',
        targetLang: 'ja',
        autoSaveNotes: false,
        voiceEn: 'Samantha',
        voiceEs: 'Mónica',
        voiceJa: 'Kyoko',
        speechRate: 999,
        layoutMode: 'review'
      }
    },
    secrets: { engineApiKey: 'sk-ant-test' }
  })
  const worker = await mountWorker(bg, { host })
  const snap = await worker.request('pc.snapshot')
  assert.equal(snap.hasKey, true)
  assert.equal(snap.prefs.timeoutSec, 120)
  assert.equal(snap.prefs.cacheLimit, 5000)
  assert.equal(snap.prefs.speechRate, 380)
  assert.equal(snap.prefs.layoutMode, 'review')
  assert.equal(snap.prefs.targetLang, 'ja')
  await worker.deactivate()
})
