import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { synthesizeIndexTtsWav, wavWithPlaybackRate, backgroundPython } from './indextts.mjs'

function wav() {
  const data = Buffer.alloc(44 + 22050 * 2)
  data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22)
  data.writeUInt32LE(22050, 24); data.writeUInt32LE(44100, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34)
  data.write('data', 36); data.writeUInt32LE(data.length - 44, 40)
  return data
}

test('Windows service startup selects the windowless interpreter when available', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pc-pythonw-'))
  const python = join(dir, 'python.exe'), pythonw = join(dir, 'pythonw.exe')
  try {
    assert.equal(backgroundPython(python, 'win32'), python)
    writeFileSync(pythonw, '')
    assert.equal(backgroundPython(python, 'win32'), pythonw)
    assert.equal(backgroundPython(python, 'linux'), python)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Windows playback rate changes a temporary PCM header without altering cached audio', () => {
  const original = wav()
  const changed = wavWithPlaybackRate(original, 0.75)
  assert.equal(original.readUInt32LE(24), 22050)
  assert.equal(changed.readUInt32LE(24), 16538)
  assert.equal(changed.readUInt32LE(28), 16538 * 2)
  assert.deepEqual(changed.subarray(44), original.subarray(44))
})

async function fixture(handler, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'pc-tts-test-'))
  writeFileSync(join(dir, 'ref_en.wav'), wav())
  const server = createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try { await fn({ endpoint: `http://127.0.0.1:${server.address().port}`, refDir: dir, incognito: true, text: 'A speech adapter test.', lang: 'en' }) }
  finally { await new Promise(resolve => server.close(resolve)); rmSync(dir, { recursive: true, force: true }) }
}

test('PyTorch async jobs are polled and downloaded while legacy 200 remains supported', async () => {
  for (const asynchronous of [true, false]) {
    const paths = []
    await fixture((req, res) => {
      paths.push(req.method + ' ' + req.url.split('?')[0])
      res.setHeader('Content-Type', 'application/json')
      if (req.url === '/health') return res.end(JSON.stringify({ ok: true }))
      if (req.url === '/generate') { res.statusCode = asynchronous ? 202 : 200; return res.end(JSON.stringify({ job_id: 'a'.repeat(32) })) }
      if (req.url.startsWith('/jobs/')) return res.end(JSON.stringify({ state: 'done' }))
      if (req.method === 'DELETE') return res.end('{}')
      res.setHeader('Content-Type', 'audio/wav'); res.end(wav())
    }, async (options) => {
      const result = await synthesizeIndexTtsWav(options)
      try { assert.equal(readFileSync(result.wavPath).subarray(0, 4).toString(), 'RIFF'); assert.equal(result.temporary, true) }
      finally { rmSync(result.wavPath, { force: true }) }
    })
    assert.equal(paths.includes('GET /jobs/' + 'a'.repeat(32)), asynchronous)
    assert.ok(paths.includes('DELETE /audio'))
  }
})

test('aborting synthesis cancels the remote job and never downloads or plays audio', async () => {
  const controller = new AbortController()
  let cancelled = false, downloaded = false
  await fixture((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/health') return res.end(JSON.stringify({ ok: true }))
    if (req.url === '/generate') { res.statusCode = 202; return res.end(JSON.stringify({ job_id: 'b'.repeat(32) })) }
    if (req.url.startsWith('/jobs/')) {
      if (req.method === 'DELETE') { cancelled = true; return res.end('{}') }
      res.end(JSON.stringify({ state: 'running' })); setImmediate(() => controller.abort()); return
    }
    if (req.method === 'GET') downloaded = true
    res.end('{}')
  }, async (options) => {
    await assert.rejects(synthesizeIndexTtsWav({ ...options, signal: controller.signal }), { name: 'AbortError' })
  })
  assert.equal(cancelled, true)
  assert.equal(downloaded, false)
})
