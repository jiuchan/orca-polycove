import { test, assert } from 'orca/testing'
import { resolveHostAppBinary } from './runtime-paths'
import { dirname, join } from 'node:path'

test('Windows CLI and Bun plugin runtime resolve to the desktop executable', () => {
  if (process.platform !== 'win32') return
  const desktop = process.env.LOCALAPPDATA + '\\Programs\\orca\\Orca.exe'
  const base = dirname(desktop)
  assert.equal(resolveHostAppBinary(join(base, 'resources', 'bin', 'orca.exe')), desktop)
  assert.equal(resolveHostAppBinary(join(base, 'resources', 'runtime', 'bun-aot', 'orca-runtime.exe')), desktop)
})
