// rclone owns authentication. Only the list of Drive remote names is returned to the panel.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createWorkerChildEnv } from './vault-io'

function runRclone(args: string[], csv?: string): Promise<string> {
  const binary = process.platform === 'darwin'
    ? ['/opt/homebrew/bin/rclone', '/usr/local/bin/rclone'].find((path) => existsSync(path)) || 'rclone'
    : 'rclone'
  const env = createWorkerChildEnv()
  for (const key of ['XDG_CONFIG_HOME', 'RCLONE_CONFIG']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  return new Promise((resolve, reject) => {
    const proc = execFile(binary, [...args, '--ask-password=false'], {
      windowsHide: true, timeout: csv ? 90000 : 5000, env
    }, (err, stdout) => {
      if (!err) return resolve(stdout)
      // Never surface remote diagnostics, which may contain account details.
      reject(new Error(err.code === 'ENOENT' ? '未找到 rclone，请先安装或使用 CSV 导出。'
        : csv ? '上传没有完成，请检查 Google Drive 授权和网络。' : '无法读取 rclone 配置，请检查版本及授权。'))
    })
    proc.stdin?.on('error', () => reject(new Error('备份传输中断')))
    proc.stdin?.end(csv)
  })
}

export async function driveRemotes(): Promise<string[]> {
  const json = await runRclone(['listremotes', '--json', '--type', 'drive', '--exact'])
  let remotes: { name: string; type: string }[]
  try {
    remotes = JSON.parse(json)
    if (!Array.isArray(remotes) || remotes.some((r) => typeof r?.name !== 'string')) throw new Error()
  } catch {
    throw new Error('无法解析 rclone 的连接列表，请检查 rclone 版本。')
  }
  return remotes.filter(({ name, type }) => type === 'drive' &&
    /^[\p{L}\p{N}_][\p{L}\p{N}_. -]{0,99}$/u.test(name) && !/^[A-Za-z]$/.test(name))
    .map(({ name }) => name)
}

export async function backupToDrive(remote: string, csv: string): Promise<string> {
  if (!remote || !(await driveRemotes()).includes(remote)) throw new Error('请重新选择已授权的 Google Drive 连接')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const path = remote + ':PolyCove/PolyCove-' + stamp + '-' + randomUUID().slice(0, 8) + '.csv'
  await runRclone(['rcat', '--immutable', '--size', String(Buffer.byteLength(csv)), path], csv)
  return path
}
