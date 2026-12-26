// 解析 Orca 插件运行期路径与可用 Node 模式二进制（规避 CLI wrapper 拦截）。
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const IS_WIN = process.platform === 'win32'
const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

export const DEBUG_PORT = 9333
export const STORE_DIR = join(homedir(), '.orca', 'polycove')
export const STORE_LABEL = IS_WIN ? '%USERPROFILE%\\.orca\\polycove' : '~/.orca/polycove'
export const NOTES_LABEL = IS_WIN ? '%USERPROFILE%\\.orca\\polycove\\study-notes.md' : '~/.orca/polycove/study-notes.md'
export const LEGACY_NOTES_FILE = join(homedir(), '.orca', 'orca-translate-local', 'notebook.json')

export const PATHS = {
  prefs: join(STORE_DIR, 'preferences.json'),
  cacheDir: join(STORE_DIR, 'cache'),
  origins: join(STORE_DIR, 'origin-map.json'),
  phrases: join(STORE_DIR, 'phrases.json'),
  pid: join(STORE_DIR, 'bridge.pid'),
  relaunchWindow: join(STORE_DIR, 'relaunch-window.json'),
  bridgeLog: join(STORE_DIR, 'bridge.log'),
  relaunchLog: join(STORE_DIR, 'relaunch.log'),
  bridgeScript: join(ROOT_DIR, 'runtime', 'cdp-bridge.mjs'),
  translatorScript: join(ROOT_DIR, 'runtime', 'translator.mjs'),
  indexTtsScript: join(ROOT_DIR, 'runtime', 'indextts.mjs'),
  relaunchScript: join(ROOT_DIR, 'runtime', 'app-relaunch.mjs'),
  overlayScript: join(ROOT_DIR, 'browser', 'overlay.js')
}

export function resolveHostAppBinary(exe = process.execPath): string {
  if (IS_WIN && /\\resources\\runtime\\bun-aot\\orca-runtime\.exe$/i.test(exe)) {
    const desktop = join(dirname(exe), '..', '..', '..', 'Orca.exe')
    if (existsSync(desktop)) return desktop
  }
  if (IS_WIN && /\\resources\\bin\\orca(?:\.cmd|\.bat|\.exe)?$/i.test(exe)) {
    const desktop = join(dirname(exe), '..', '..', 'Orca.exe')
    if (existsSync(desktop)) return desktop
  }
  if (process.platform === 'darwin') {
    const marker = exe.indexOf('.app/Contents/')
    if (marker >= 0) {
      const bundle = exe.slice(0, marker + 4)
      return join(bundle, 'Contents', 'MacOS', basename(bundle, '.app'))
    }
  }
  return exe
}

export function resolveNodeRuntimeBinary(): string {
  if (IS_WIN) {
    for (const entry of (process.env.PATH || '').split(';')) {
      const folder = entry.trim().replace(/^"|"$/g, '')
      if (!folder) continue
      const node = join(folder, 'node.exe')
      if (existsSync(node)) return node
    }
  }
  const exe = process.execPath
  if (process.platform === 'darwin') {
    const marker = exe.indexOf('.app/Contents/')
    if (marker >= 0) {
      const bundle = exe.slice(0, marker + 4)
      const helper = join(bundle, 'Contents', 'Frameworks', 'Orca Helper (Plugin).app', 'Contents', 'MacOS', 'Orca Helper (Plugin)')
      if (existsSync(helper)) return helper
      const appMain = join(bundle, 'Contents', 'MacOS', basename(bundle, '.app'))
      if (existsSync(appMain)) return appMain
    }
  }
  if (IS_WIN && /\\resources\\bin\\orca(?:\.cmd|\.bat|\.exe)?$/i.test(exe)) {
    const appMain = join(dirname(exe), '..', '..', 'Orca.exe')
    if (existsSync(appMain)) return appMain
  }
  return exe
}
