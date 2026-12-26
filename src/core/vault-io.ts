// 后台安全文件与环境工具：0700/0600 原子写盘、最小 env 白名单与端点安全校验。
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, openSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { EngineId } from '../contracts'

const IS_WIN = process.platform === 'win32'
const LOG_CAP_BYTES = 2 * 1024 * 1024

const MINIMAL_ENV_ALLOWLIST = [
  'PATH', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'TMPDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL', 'LC_CTYPE',
  'SYSTEMROOT', 'WINDIR', 'APPDATA', 'LOCALAPPDATA', 'COMSPEC',
  'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE',
  'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'
]

export function ensureDir0700(dirPath: string): void {
  mkdirSync(dirPath, { recursive: true, mode: 0o700 })
  if (!IS_WIN) {
    try { chmodSync(dirPath, 0o700) } catch {}
  }
}

export function writeFile0600(filePath: string, content: string): void {
  const dir = dirname(filePath)
  ensureDir0700(dir)
  const temp = join(dir, `.pc-tmp-${process.pid}-${randomBytes(6).toString('hex')}`)
  try {
    writeFileSync(temp, content, { encoding: 'utf8', mode: 0o600 })
    renameSync(temp, filePath)
    if (!IS_WIN) {
      try { chmodSync(filePath, 0o600) } catch {}
    }
  } catch (err) {
    try { rmSync(temp, { force: true }) } catch {}
    throw err
  }
}

export function openRotatingLog(filePath: string, dirPath: string): number {
  ensureDir0700(dirPath)
  try {
    if (statSync(filePath).size > LOG_CAP_BYTES) rmSync(filePath, { force: true })
  } catch {}
  return openSync(filePath, 'a', 0o600)
}

export function createWorkerChildEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ELECTRON_RUN_AS_NODE: '1' }
  for (const key of MINIMAL_ENV_ALLOWLIST) {
    const val = process.env[key]
    if (typeof val === 'string' && val.length > 0) env[key] = val
  }
  return env
}

export function createRelaunchEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ELECTRON_RUN_AS_NODE: '1' }
  for (const [key, val] of Object.entries(process.env)) {
    if (typeof val === 'string' && !/^(POLYCOVE|ORCA_TRANSLATE|NODE_OPTIONS$)/i.test(key)) {
      env[key] = val
    }
  }
  return env
}

function isLoopbackName(hostname: string): boolean {
  const h = hostname.toLowerCase()
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]'
}

export function requiresApiKey(engine: EngineId, endpoint: string): boolean {
  if (engine === 'ollama') return false
  try {
    const url = new URL(endpoint)
    if (engine === 'openai' && url.protocol === 'http:' && isLoopbackName(url.hostname) && !url.username && !url.password) return false
  } catch {}
  return true
}

export function validateEndpoint(raw: string, engine: EngineId, fallback: string): string {
  const text = raw.trim() || fallback
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new Error(`接口地址格式无效：${text.slice(0, 80)}`)
  }
  if (url.username || url.password) throw new Error('接口地址不能包含用户名或密码')
  if (url.search || url.hash) throw new Error('接口地址不能包含查询参数或锚点')
  if (engine === 'ollama' || (engine === 'openai' && url.protocol === 'http:' && isLoopbackName(url.hostname))) {
    if (url.protocol === 'http:' && !isLoopbackName(url.hostname)) {
      throw new Error('Ollama 明文 HTTP 仅允许本机回环地址（127.0.0.1 / localhost / ::1）')
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`不支持的协议：${url.protocol}`)
    }
  } else if (url.protocol !== 'https:') {
    throw new Error('云端接口必须使用 https:// 以防止 API Key 明文传输')
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}
