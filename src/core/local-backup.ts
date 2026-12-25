// 本地文件夹 / OneDrive 同步目录备份工具：零 OAuth、零外部依赖，原子写入 CSV。
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'

export type DetectedFolder = { label: string; path: string }

const IS_WIN = process.platform === 'win32'

export function normalizeBackupDir(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (trimmed.includes('\0')) throw new Error('备份路径包含非法字符')
  let expanded = trimmed
  if (trimmed === '~') {
    expanded = homedir()
  } else if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    expanded = join(homedir(), trimmed.slice(2))
  }
  if (!isAbsolute(expanded)) throw new Error('请输入完整路径（或以 ~/ 开头，例如 ~/OneDrive/PolyCove）')
  return resolve(expanded)
}

function addCandidate(list: DetectedFolder[], seen: Set<string>, label: string, baseDir: string): void {
  try {
    if (!existsSync(baseDir) || !statSync(baseDir).isDirectory()) return
    const real = realpathSync(baseDir)
    if (seen.has(real)) return
    seen.add(real)
    list.push({ label, path: join(baseDir, 'PolyCove') })
  } catch {
    // 忽略无权限或损坏的符号链接
  }
}

export function detectOneDrivePaths(): DetectedFolder[] {
  const found: DetectedFolder[] = []
  const seen = new Set<string>()
  const home = homedir()

  if (process.platform === 'darwin') {
    // 优先展示 ~/OneDrive 快捷路径，其次扫描 CloudStorage 下所有 OneDrive 挂载目录
    addCandidate(found, seen, 'OneDrive', join(home, 'OneDrive'))
    const cloudRoot = join(home, 'Library', 'CloudStorage')
    try {
      const entries = readdirSync(cloudRoot).filter((name) => name.startsWith('OneDrive'))
      entries.sort((a, b) => {
        const aShared = /SharedLibraries/i.test(a) ? 1 : 0
        const bShared = /SharedLibraries/i.test(b) ? 1 : 0
        return aShared - bShared || a.localeCompare(b)
      })
      for (const name of entries) {
        addCandidate(found, seen, name, join(cloudRoot, name))
      }
    } catch {
      // 未创建 CloudStorage 目录时跳过
    }
  } else if (IS_WIN) {
    for (const key of ['OneDriveConsumer', 'OneDrive', 'OneDriveCommercial']) {
      const val = process.env[key]
      if (val) addCandidate(found, seen, basename(val) || key, val)
    }
  } else {
    addCandidate(found, seen, 'OneDrive', join(home, 'OneDrive'))
  }

  return found
}

export function backupToFolder(rawDir: string, csv: string): string {
  const dir = normalizeBackupDir(rawDir)
  if (!dir) throw new Error('请先填写备份文件夹路径')
  if (existsSync(dir)) {
    if (!statSync(dir).isDirectory()) throw new Error('目标路径已存在且不是文件夹')
  } else {
    mkdirSync(dir, { recursive: true })
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const target = join(dir, `PolyCove-${stamp}-${randomUUID().slice(0, 8)}.csv`)
  const temp = join(dir, `.pc-tmp-${process.pid}-${randomBytes(6).toString('hex')}`)
  try {
    writeFileSync(temp, csv, { encoding: 'utf8', mode: 0o600 })
    renameSync(temp, target)
    return target
  } catch (err) {
    try { rmSync(temp, { force: true }) } catch {}
    throw new Error(`写入备份文件失败：${(err as Error).message}`)
  }
}
