// PolyCove CDP 桥接守护：
// - API Key 仅通过 stdin 一次性 JSON 传入内存，绝不进环境变量或磁盘
// - 仅挂载 file://、app://、orca:// 主界面，严禁注入 http://localhost 或外部网页
// - 闭包私有随机会话令牌 + window 仅存不可逆短哈希，恒定时间验签与速率限制
import { execFile } from 'node:child_process'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertDebugPort,
  ensurePrivateDir,
  isLoopbackWs,
  isOrcaShellUrl,
  matchesBridgeProcess,
  quoteForEval,
  readStdinPayload,
  writePrivateFile
} from './guard.mjs'
import { STORE_ROOT } from './phrasebook.mjs'
import { dispatchBridgeRpc, PREFS_FILE } from './translator.mjs'
import { haltSpeech } from './voice.mjs'

const BRIDGE_SCRIPT = fileURLToPath(import.meta.url)
const DEBUG_PORT = assertDebugPort(process.argv[2] || 9333)
const OVERLAY_PATH = process.argv[3]
if (!OVERLAY_PATH) {
  console.error('[polycove-bridge] 缺少 overlay 脚本路径')
  process.exit(1)
}

const PID_PATH = join(STORE_ROOT, 'bridge.pid')
const NAMESPACE = '__polyCove'
const BINDING_NAME = '__pcInvoke'
const CALLBACK_NAME = '__pcResolve'
const SYNC_INTERVAL_MS = 5000

const writeLog = (...parts) => console.log(`[pc-bridge] ${new Date().toISOString()}`, ...parts)

function queryCommandLine(pid) {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`], { windowsHide: true, timeout: 3000 }, (err, out) => resolve(err ? '' : String(out)))
    } else {
      execFile('/bin/ps', ['-o', 'command=', '-p', String(pid)], { timeout: 3000 }, (err, out) => resolve(err ? '' : String(out)))
    }
  })
}

async function stopPreviousInstance() {
  let prevPid
  try { prevPid = JSON.parse(readFileSync(PID_PATH, 'utf8')).pid } catch { return }
  if (!Number.isInteger(prevPid) || prevPid <= 0 || prevPid === process.pid) return
  const cmdLine = await queryCommandLine(prevPid)
  if (matchesBridgeProcess(cmdLine, BRIDGE_SCRIPT)) {
    try { process.kill(prevPid, 'SIGTERM') } catch {}
  }
}

function constantTimeMatch(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  const a = Buffer.from(left, 'utf8')
  const b = Buffer.from(right, 'utf8')
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b)
}

function makeWindowLimiter(maxHits, spanMs) {
  const stamps = []
  return () => {
    const now = Date.now()
    while (stamps.length && now - stamps[0] > spanMs) stamps.shift()
    if (stamps.length >= maxHits) return false
    stamps.push(now)
    return true
  }
}

function isBridgeEnabled() {
  try { return JSON.parse(readFileSync(PREFS_FILE, 'utf8')).overlayEnabled === true } catch { return false }
}

function compileOverlayBootstrap(active, token) {
  const source = readFileSync(OVERLAY_PATH, 'utf8').trim().replace(/;+$/, '')
  const rev = JSON.stringify(createHash('sha256').update(source).digest('hex').slice(0, 12))
  const sig = JSON.stringify(createHash('sha256').update(token).digest('hex').slice(0, 12))
  const tokenLiteral = quoteForEval(token)
  return `(() => {
  const host = window.${NAMESPACE} || (window.${NAMESPACE} = {})
  if (!host.awaiting) host.awaiting = new Map()
  window.${CALLBACK_NAME} = (reqId, payload) => {
    const slot = host.awaiting.get(reqId)
    if (!slot) return
    host.awaiting.delete(reqId)
    clearTimeout(slot.timer)
    slot.resolve(payload || {})
  }
  const teardown = () => {
    if (host.dispose) { try { host.dispose() } catch (err) { console.error('[polycove]', err) } }
    host.dispose = null
  }
  if (${active ? 'true' : 'false'}) {
    if (host.rev === ${rev} && host.sig === ${sig}) return 'unchanged'
    teardown()
    const secret = ${tokenLiteral}
    const invoke = (body, timeoutMs = 45000) => new Promise((resolve) => {
      if (typeof window.${BINDING_NAME} !== 'function') return resolve({ ok: false, error: '桥接服务尚未就绪' })
      const reqId = 'pc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10)
      const timer = setTimeout(() => {
        if (host.awaiting.delete(reqId)) resolve({ ok: false, error: '请求超时（' + Math.round(timeoutMs / 1000) + 's）' })
      }, timeoutMs)
      host.awaiting.set(reqId, { resolve, timer })
      try {
        window.${BINDING_NAME}(JSON.stringify({ ...body, reqId, auth: secret }))
      } catch {
        if (host.awaiting.delete(reqId)) { clearTimeout(timer); resolve({ ok: false, error: '消息投递失败' }) }
      }
    })
    host.rev = ${rev}
    host.sig = ${sig}
    try { host.dispose = (${source}\n)(invoke) } catch (err) { console.error('[polycove]', err) }
    return 'mounted'
  }
  const existed = Boolean(host.dispose)
  teardown()
  host.rev = null
  host.sig = null
  return existed ? 'unmounted' : 'idle'
})()`
}

const initPayload = (await readStdinPayload(64 * 1024, 3000)) || {}
const API_KEY = typeof initPayload.key === 'string' ? initPayload.key : ''

ensurePrivateDir(STORE_ROOT)
await stopPreviousInstance()
writePrivateFile(PID_PATH, JSON.stringify({ pid: process.pid, port: DEBUG_PORT, script: BRIDGE_SCRIPT, at: Date.now() }))

function shutdown(code = 0) {
  haltSpeech()
  try {
    if (JSON.parse(readFileSync(PID_PATH, 'utf8')).pid === process.pid) rmSync(PID_PATH, { force: true })
  } catch {}
  process.exit(code)
}
process.on('SIGTERM', () => shutdown(0))
process.on('SIGINT', () => shutdown(0))

const sessions = new Map()
const reported = new Map()
let endpointAlive = true
let syncing = false

function attachSession(target, browserWs) {
  const existing = sessions.get(target.id)
  if (existing && (existing.ws.readyState === WebSocket.OPEN || existing.ws.readyState === WebSocket.CONNECTING)) return existing
  const safeBrowser = browserWs && isLoopbackWs(browserWs, DEBUG_PORT) ? browserWs : null
  const safePage = isLoopbackWs(target.webSocketDebuggerUrl, DEBUG_PORT) ? target.webSocketDebuggerUrl : null
  const wsUrl = safeBrowser || safePage
  if (!wsUrl) return null

  const multiplexed = Boolean(safeBrowser)
  const sessionToken = randomBytes(24).toString('hex')
  const allowTranslate = makeWindowLimiter(60, 10_000)
  const allowSpeak = makeWindowLimiter(20, 10_000)
  const ws = new WebSocket(wsUrl)
  const waiters = new Map()
  let seq = 0
  let attachedSid = null

  const transmit = (method, params, sid = attachedSid) => {
    const id = ++seq
    try { ws.send(JSON.stringify(sid ? { id, sessionId: sid, method, params } : { id, method, params })) } catch {}
    return id
  }

  let markReady
  const ready = new Promise((resolve) => { markReady = resolve })
  const enableRuntime = () => {
    transmit('Runtime.enable', {})
    transmit('Runtime.addBinding', { name: BINDING_NAME })
    markReady(true)
  }

  ws.onopen = () => {
    if (!multiplexed) return enableRuntime()
    const id = transmit('Target.attachToTarget', { targetId: target.id, flatten: true }, null)
    waiters.set(id, (packet) => {
      attachedSid = packet?.result?.sessionId || null
      if (!attachedSid) {
        markReady(false)
        try { ws.close() } catch {}
        return
      }
      enableRuntime()
    })
  }

  ws.onmessage = (event) => {
    let packet
    try { packet = JSON.parse(event.data) } catch { return }
    if (packet.method === 'Target.detachedFromTarget') {
      try { ws.close() } catch {}
      return
    }
    if (packet.id && waiters.has(packet.id)) {
      const cb = waiters.get(packet.id)
      waiters.delete(packet.id)
      cb(packet)
      return
    }
    if (packet.method !== 'Runtime.bindingCalled' || packet.params?.name !== BINDING_NAME) return
    if (multiplexed && packet.sessionId && packet.sessionId !== attachedSid) return
    const raw = packet.params.payload
    if (typeof raw !== 'string' || raw.length > 256 * 1024) return
    let body
    try { body = JSON.parse(raw) } catch { return }
    if (!body || typeof body !== 'object') return
    if (typeof body.reqId !== 'string' || !/^pc-[a-z0-9-]+$/i.test(body.reqId)) return
    if (!constantTimeMatch(body.auth, sessionToken)) {
      writeLog('已拒绝未授权绑定调用')
      return
    }
    const respond = (payload) => transmit('Runtime.evaluate', {
      expression: `window.${CALLBACK_NAME} && window.${CALLBACK_NAME}(${quoteForEval(body.reqId)}, ${quoteForEval(payload)})`
    })
    if (body.action === 'pc:translate' && !allowTranslate()) {
      return respond({ ok: false, error: '请求过快，请稍后再试' })
    }
    if (body.action === 'pc:speak' && !allowSpeak()) {
      return respond({ ok: false, error: '朗读触发过快，请稍候' })
    }
    const clean = { ...body }
    delete clean.auth
    const t0 = Date.now()
    dispatchBridgeRpc(clean, API_KEY)
      .then((res) => {
        if (clean.action === 'pc:translate') {
          writeLog(`${clean.dir} ${Array.isArray(clean.segments) ? clean.segments.length : 0}段 ${res.cached ? '缓存' : `${Date.now() - t0}ms`}`)
        }
        respond(res)
      })
      .catch((err) => {
        writeLog(`${String(clean.action).slice(0, 32)} 失败 (${Date.now() - t0}ms): ${String(err?.message || err).slice(0, 160)}`)
        respond({ ok: false, error: String(err?.message || err).slice(0, 240) })
      })
  }

  const cleanup = () => {
    if (sessions.get(target.id)?.ws === ws) sessions.delete(target.id)
    markReady(false)
    for (const cb of waiters.values()) cb(null)
    waiters.clear()
  }
  ws.onclose = cleanup
  ws.onerror = () => {
    try { ws.close() } catch {}
    cleanup()
  }

  const evaluate = async (expression, timeoutMs = 4000) => {
    if (!(await ready) || ws.readyState !== WebSocket.OPEN) return null
    return new Promise((resolve) => {
      const id = transmit('Runtime.evaluate', { expression, returnByValue: true })
      const timer = setTimeout(() => { if (waiters.delete(id)) resolve(null) }, timeoutMs)
      waiters.set(id, (packet) => {
        clearTimeout(timer)
        if (!packet) return resolve(null)
        const ex = packet.result?.exceptionDetails
        resolve(ex ? `ERR ${String(ex.exception?.description || ex.text).slice(0, 160)}` : packet.result?.result?.value ?? null)
      })
    })
  }

  const record = { ws, evaluate, sessionToken }
  sessions.set(target.id, record)
  return record
}

async function syncOnce() {
  if (syncing) return
  syncing = true
  try {
    const active = isBridgeEnabled()
    let targets
    let browserWs = null
    try {
      const [listRes, verRes] = await Promise.all([
        fetch(`http://127.0.0.1:${DEBUG_PORT}/json`, { signal: AbortSignal.timeout(1500) }),
        fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`, { signal: AbortSignal.timeout(1500) }).catch(() => null)
      ])
      targets = await listRes.json()
      if (verRes?.ok) browserWs = (await verRes.json())?.webSocketDebuggerUrl || null
    } catch {
      if (!active) return shutdown(0)
      if (endpointAlive) writeLog(`等待调试端口 ${DEBUG_PORT}`)
      endpointAlive = false
      return
    }
    if (!endpointAlive) writeLog(`已连接调试端口 ${DEBUG_PORT}`)
    endpointAlive = true
    if (!Array.isArray(targets)) return
    const alive = new Set()
    for (const target of targets) {
      if (!target || target.type !== 'page' || !isOrcaShellUrl(target.url)) continue
      alive.add(target.id)
      const session = attachSession(target, browserWs)
      if (!session) continue
      let code
      try { code = compileOverlayBootstrap(active, session.sessionToken) } catch (err) { writeLog('读取 overlay 失败', err.message); return }
      const outcome = await session.evaluate(code)
      if (outcome !== null && reported.get(target.id) !== outcome && outcome !== 'unchanged') {
        writeLog(`page(${target.id.slice(0, 8)}) -> ${outcome}`)
      }
      if (outcome !== null) reported.set(target.id, outcome)
    }
    for (const id of reported.keys()) {
      if (!alive.has(id)) reported.delete(id)
    }
    if (!active) {
      writeLog('已停用，正常退出')
      return shutdown(0)
    }
  } finally {
    syncing = false
  }
}

writeLog(`启动 pid=${process.pid} port=${DEBUG_PORT} key=${API_KEY ? 'present' : 'absent'}`)
await syncOnce()
setInterval(syncOnce, SYNC_INTERVAL_MS)
