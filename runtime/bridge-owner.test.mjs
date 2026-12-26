import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

test('a superseded bridge exits without deleting the replacement owner record', { timeout: 15000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'pc-owner-'))
  writeFileSync(join(root, 'preferences.json'), JSON.stringify({ overlayEnabled: true }))
  const endpoint = createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(req.url === '/json' ? '[]' : '{}') })
  await new Promise(resolve => endpoint.listen(0, '127.0.0.1', resolve))
  const children = []
  const start = () => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./cdp-bridge.mjs', import.meta.url)), String(endpoint.address().port), fileURLToPath(new URL('../browser/overlay.js', import.meta.url))],
      { env: { ...process.env, POLYCOVE_DATA_DIR: root }, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
    child.stdin.end('{}')
    children.push(child)
    return child
  }
  const owner = () => { try { return JSON.parse(readFileSync(join(root, 'bridge.pid'), 'utf8')).pid } catch { return null } }
  async function waitFor(condition, timeout = 3000) {
    const deadline = Date.now() + timeout
    while (!condition() && Date.now() < deadline) await delay(25)
    assert.ok(condition())
  }
  try {
    const first = start()
    await waitFor(() => owner() === first.pid)
    const second = start()
    await waitFor(() => owner() === second.pid)
    await waitFor(() => first.exitCode !== null, 7000)
    assert.equal(first.exitCode, 0)
    assert.equal(second.exitCode, null)
    assert.equal(owner(), second.pid)
  } finally {
    await Promise.all(children.map(child => child.exitCode !== null ? undefined : new Promise(resolve => { child.once('close', resolve); child.kill() })))
    await new Promise(resolve => endpoint.close(resolve))
    rmSync(root, { recursive: true, force: true })
  }
})
