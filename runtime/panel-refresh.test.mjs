import test from 'node:test'
import assert from 'node:assert/strict'
import { startPanelRefresh } from '../src/core/panel-refresh.mjs'

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }

test('slow refreshes never overlap, unchanged snapshots do not redraw, and disposal aborts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const controller = new AbortController()
  let calls = 0, applies = 0, finish, requestSignal
  const loop = startPanelRefresh({
    signal: controller.signal, isVisible: () => true, isBusy: () => false,
    request: (signal) => { calls++; requestSignal = signal; return new Promise(resolve => { finish = resolve }) },
    apply: () => { applies++ }
  })
  t.mock.timers.tick(60000)
  assert.equal(calls, 1)
  finish({ ready: true })
  await flush()
  t.mock.timers.tick(6000)
  assert.equal(calls, 2)
  finish({ ready: true })
  await flush()
  assert.equal(applies, 1)
  t.mock.timers.tick(6000)
  assert.equal(calls, 3)
  loop.dispose()
  assert.equal(requestSignal.aborted, true)
  finish({ ready: false })
  await flush()
  t.mock.timers.tick(60000)
  assert.equal(calls, 3)
  assert.equal(applies, 1)
})

test('hidden and busy panels do not poll; failed requests can recover; closing stops polling', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const controller = new AbortController()
  let visible = false, busy = false, calls = 0, applies = 0, errors = 0
  startPanelRefresh({
    signal: controller.signal, isVisible: () => visible, isBusy: () => busy,
    request: async () => { if (++calls === 1) throw Error('timeout'); return { ready: true } },
    apply: () => { applies++ }, onError: () => { errors++ }
  })
  t.mock.timers.tick(6000)
  assert.equal(calls, 0)
  visible = true
  busy = true
  t.mock.timers.tick(6000)
  assert.equal(calls, 0)
  busy = false
  t.mock.timers.tick(6000)
  await flush()
  assert.equal(errors, 1)
  t.mock.timers.tick(6000)
  await flush()
  assert.equal(applies, 1)
  controller.abort()
  t.mock.timers.tick(60000)
  assert.equal(calls, 2)
})
