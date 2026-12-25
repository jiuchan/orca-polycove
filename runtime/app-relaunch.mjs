// PolyCove 跨平台 Orca 重启助手（macOS / Windows）：
// 写入短时 relaunch-window.json 让桥接守护跨重启保活，退出主进程后携带调试端口重启。
import { execFile, spawn } from 'node:child_process'
import { accessSync, constants, rmSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { assertDebugPort, writePrivateFile } from './guard.mjs'
import { STORE_ROOT } from './phrasebook.mjs'

const EXECUTABLE = process.argv[2]
const PORT = assertDebugPort(process.argv[3] || 9333)
const IS_WIN = process.platform === 'win32'
const WINDOW_FLAG = join(STORE_ROOT, 'relaunch-window.json')

const log = (...args) => console.log(`[pc-relaunch] ${new Date().toISOString()}`, ...args)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const exec = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { windowsHide: true, timeout: 10_000 }, (err, stdout) => resolve(err ? '' : String(stdout)))
})

function verifyExecutable(path) {
  if (!path || !isAbsolute(path)) throw new Error('主程序路径非法')
  accessSync(path, constants.X_OK)
  if (process.platform === 'darwin' && !/\.app\/Contents\/MacOS\/[^/]+$/.test(path)) {
    throw new Error('macOS 主程序必须位于 .app/Contents/MacOS/ 内')
  }
}

async function isPortOpen() {
  try {
    return (await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(1000) })).ok
  } catch {
    return false
  }
}

async function findHostPids() {
  if (IS_WIN) {
    const safeName = basename(EXECUTABLE).replace(/'/g, "''")
    const script = `Get-CimInstance Win32_Process -Filter "Name='${safeName}'" | ForEach-Object { "$($_.ProcessId)\`t$($_.CommandLine)" }`
    const raw = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])
    return raw.split(/\r?\n/)
      .map((line) => line.split('\t'))
      .filter(([pid, cmd]) => pid && cmd && !/--type=|\.m?js"?(\s|$)/i.test(cmd))
      .map(([pid]) => Number(pid))
      .filter((n) => Number.isInteger(n) && n > 0)
  }
  const raw = await exec('/bin/ps', ['-axo', 'pid=,command='])
  return raw.split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(.*)$/))
    .filter((m) => m && (m[2] === EXECUTABLE || m[2].startsWith(`${EXECUTABLE} `)))
    .map((m) => Number(m[1]))
    .filter((n) => Number.isInteger(n) && n > 0)
}

async function gracefulShutdown() {
  const pids = await findHostPids()
  if (!pids.length) return
  log('正在退出宿主进程', pids.join(','))
  if (IS_WIN) {
    for (const pid of pids) await exec('taskkill.exe', ['/PID', String(pid)])
  } else {
    const bundle = EXECUTABLE.slice(0, EXECUTABLE.indexOf('.app/') + 4)
    await exec('/usr/bin/osascript', ['-e', `tell application ${JSON.stringify(bundle)} to quit`])
  }
  for (let i = 0; i < 20; i++) {
    await wait(500)
    if (!(await findHostPids()).length) return
  }
  log('超时未退出，强制结束')
  for (const pid of await findHostPids()) {
    if (IS_WIN) await exec('taskkill.exe', ['/F', '/PID', String(pid)])
    else try { process.kill(pid, 'SIGKILL') } catch {}
  }
  await wait(1000)
}

function respawnHost() {
  const cleanEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^(ELECTRON_|ORCA_|NODE_OPTIONS$)/i.test(key))
  )
  const child = spawn(EXECUTABLE, [`--remote-debugging-port=${PORT}`, `--remote-allow-origins=http://127.0.0.1:${PORT}`], {
    detached: true,
    stdio: 'ignore',
    env: cleanEnv
  })
  child.on('error', (err) => log('重启失败', err.message))
  child.unref()
  log('已重新拉起 Orca')
}

try {
  verifyExecutable(EXECUTABLE)
} catch (err) {
  log('校验失败', err.message)
  process.exit(1)
}

if (await isPortOpen()) {
  log(`端口 ${PORT} 已就绪，无需重启`)
  process.exit(0)
}

writePrivateFile(WINDOW_FLAG, JSON.stringify({ until: Date.now() + 90_000 }))
await gracefulShutdown()
respawnHost()
for (let i = 0; i < 120; i++) {
  if (await isPortOpen()) {
    try { rmSync(WINDOW_FLAG, { force: true }) } catch {}
    log(`端口 ${PORT} 已就绪`)
    process.exit(0)
  }
  await wait(500)
}
try { rmSync(WINDOW_FLAG, { force: true }) } catch {}
log('等待超时')
process.exit(1)
