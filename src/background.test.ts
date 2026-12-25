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

test('worker declines empty and incognito Drive backups before exporting anything', async () => {
  for (const incognito of [false, true]) {
    const host = mockHost({ storage: { prefs: { incognito } } })
    const worker = await mountWorker(bg, { host })
    const result = await worker.request('pc.driveBackup', { remote: 'Sample', count: incognito ? 1 : 0 })
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', incognito ? /无痕/ : /数量/)
    await worker.deactivate()
  }
})

test('worker saves custom backup path and declines empty, relative, and incognito folder backups', async () => {
  const host = mockHost({ storage: { prefs: { incognito: false } } })
  const worker = await mountWorker(bg, { host })

  const badSave = await worker.request('pc.backupSaveDir', { dir: 'relative/path' })
  assert.equal(badSave.ok, false)

  const okSave = await worker.request('pc.backupSaveDir', { dir: '~/OneDrive/PolyCove' })
  assert.equal(okSave.ok, true)
  assert.ok(okSave.dir.endsWith('/OneDrive/PolyCove'))

  const emptyCount = await worker.request('pc.backupRun', { dir: okSave.dir, count: 0 })
  assert.equal(emptyCount.ok, false)
  assert.match(emptyCount.error ?? '', /数量/)

  const relRun = await worker.request('pc.backupRun', { dir: 'relative/path', count: 1 })
  assert.equal(relRun.ok, false)
  assert.match(relRun.error ?? '', /完整路径/)
  await worker.deactivate()

  const incognitoHost = mockHost({ storage: { prefs: { incognito: true } } })
  const incognitoWorker = await mountWorker(bg, { host: incognitoHost })
  const blocked = await incognitoWorker.request('pc.backupRun', { dir: '/tmp/polycove-test', count: 1 })
  assert.equal(blocked.ok, false)
  assert.match(blocked.error ?? '', /无痕/)
  await incognitoWorker.deactivate()
})
