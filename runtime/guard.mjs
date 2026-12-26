// PolyCove 安全守卫原语：目录与文件权限收紧、原子写入、网络策略、凭证识别、
// 环境变量白名单、stdin 一次性载荷读取与占位符校验。
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const IS_WINDOWS = process.platform === 'win32'
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const PERMITTED_ENV = [
  'PATH', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'TMPDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL', 'LC_CTYPE',
  'SYSTEMROOT', 'WINDIR', 'APPDATA', 'LOCALAPPDATA', 'COMSPEC',
  'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE',
  'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'
]

const CREDENTIAL_PATTERNS = [
  { tag: '私钥块', pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { tag: 'API Key (sk-)', pattern: /\bsk-(?:ant-|or-|proj-)?[A-Za-z0-9_-]{20,}\b/ },
  { tag: 'Groq Key', pattern: /\bgsk_[A-Za-z0-9]{20,}\b/ },
  { tag: 'GitHub Token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { tag: 'AWS Key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { tag: 'Google Key', pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { tag: 'Slack Token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { tag: 'Stripe Live Key', pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/ },
  { tag: 'JWT 令牌', pattern: /\beyJ[A-Za-z0-9_-]{12,}\.eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/ },
  { tag: '密钥配置项', pattern: /(?:API_KEY|SECRET_KEY|ACCESS_TOKEN|PRIVATE_KEY|CLIENT_SECRET|PASSWORD)\s*[:=]\s*['"]?[A-Za-z0-9_/+=.-]{12,}/i }
]

export function ensurePrivateDir(dirPath) {
  mkdirSync(dirPath, { recursive: true, mode: 0o700 })
  if (!IS_WINDOWS) {
    try { chmodSync(dirPath, 0o700) } catch {}
  }
}

export function writePrivateFile(filePath, content) {
  const parent = dirname(filePath)
  ensurePrivateDir(parent)
  const staged = join(parent, `.pc-tmp-${process.pid}-${randomBytes(6).toString('hex')}`)
  try {
    writeFileSync(staged, content, { encoding: 'utf8', mode: 0o600 })
    renameSync(staged, filePath)
    if (!IS_WINDOWS) {
      try { chmodSync(filePath, 0o600) } catch {}
    }
  } catch (err) {
    try { rmSync(staged, { force: true }) } catch {}
    throw err
  }
}

export function isValidRecordKey(key, limit = 256) {
  return typeof key === 'string' && key.length > 0 && key.length <= limit && !FORBIDDEN_KEYS.has(key) && !/[\0\r\n]/.test(key)
}

export function sanitizeDictionary(raw, maxEntries = 5000) {
  const dict = Object.create(null)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return dict
  let count = 0
  for (const key of Object.keys(raw)) {
    if (!isValidRecordKey(key)) continue
    dict[key] = raw[key]
    if (++count >= maxEntries) break
  }
  return dict
}

export function isLocalLoopback(hostname) {
  const host = String(hostname || '').toLowerCase()
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]'
}

export function assertSafeEndpoint(rawUrl, engineId) {
  const trimmed = String(rawUrl || '').trim()
  if (!trimmed) throw new Error('接口地址不能为空')
  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error(`接口地址格式无效：${trimmed.slice(0, 80)}`)
  }
  if (parsed.username || parsed.password) throw new Error('接口地址不允许包含用户名或密码')
  if (parsed.search || parsed.hash) throw new Error('接口地址不允许包含查询参数或锚点')
  if (engineId === 'ollama' || (engineId === 'openai' && parsed.protocol === 'http:' && isLocalLoopback(parsed.hostname))) {
    if (parsed.protocol === 'http:' && !isLocalLoopback(parsed.hostname)) {
      throw new Error('Ollama 明文 HTTP 仅允许本机回环地址（127.0.0.1 / localhost / ::1）')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`不支持的协议：${parsed.protocol}`)
    }
  } else if (parsed.protocol !== 'https:') {
    throw new Error('云端接口必须使用 https:// 以防止 API Key 明文传输')
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`
}

export function assertDebugPort(value) {
  const port = Number(value)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`端口必须在 1024–65535 之间：${value}`)
  }
  return port
}

export function isLoopbackWs(rawUrl, expectedPort) {
  try {
    const parsed = new URL(String(rawUrl || ''))
    return parsed.protocol === 'ws:' && isLocalLoopback(parsed.hostname) && Number(parsed.port) === Number(expectedPort)
  } catch {
    return false
  }
}

export function isOrcaShellUrl(url) {
  return /^(?:file|app|orca):\/\//i.test(String(url || ''))
}

export function findCredentialTags(text) {
  const input = String(text || '')
  const matched = []
  for (const rule of CREDENTIAL_PATTERNS) {
    if (rule.pattern.test(input)) matched.push(rule.tag)
  }
  return matched
}

export function buildIsolatedEnv(source = process.env) {
  const env = { ELECTRON_RUN_AS_NODE: '1' }
  for (const key of PERMITTED_ENV) {
    if (typeof source[key] === 'string' && source[key].length > 0) env[key] = source[key]
  }
  return env
}

export function readStdinPayload(maxBytes = 256 * 1024, timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve(null)
    const parts = []
    let bytes = 0
    let finished = false
    const conclude = (value) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      process.stdin.removeAllListeners('data')
      process.stdin.removeAllListeners('end')
      process.stdin.removeAllListeners('error')
      try { process.stdin.pause() } catch {}
      resolve(value)
    }
    const timer = setTimeout(() => conclude(null), timeoutMs)
    process.stdin.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > maxBytes) return conclude(null)
      parts.push(chunk)
    })
    process.stdin.on('end', () => {
      try {
        const raw = Buffer.concat(parts).toString('utf8').trim()
        conclude(raw ? JSON.parse(raw) : null)
      } catch {
        conclude(null)
      }
    })
    process.stdin.on('error', () => conclude(null))
    process.stdin.resume()
  })
}

export function stripModelWrapper(raw) {
  const noThink = String(raw ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fenced = noThink.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return fenced ? fenced[1].trim() : noThink
}

/** 校验 [[#n]] 占位符在译文中无遗漏、无重复、无篡改 */
export function verifyTokenParity(source, translated) {
  const gather = (text) => {
    const tokens = []
    const regex = /\[\[#(\d+)\]\]/g
    let match
    while ((match = regex.exec(String(text ?? '')))) tokens.push(Number(match[1]))
    return tokens.sort((a, b) => a - b)
  }
  const left = gather(source)
  if (!left.length) return true
  const right = gather(translated)
  return left.length === right.length && left.every((n, i) => n === right[i])
}

export function quoteForEval(value) {
  return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

export function matchesBridgeProcess(cmdLine, bridgeScriptPath) {
  const cmd = String(cmdLine || '')
  const target = String(bridgeScriptPath || '')
  if (!cmd || !target) return false
  return cmd.includes(target) || (cmd.includes('polycove') && cmd.includes('cdp-bridge.mjs'))
}
