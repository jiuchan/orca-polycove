import { execFile } from 'node:child_process'

type ClipboardCommand = [string, string[]]

// Only write on a panel button press. Never put the user's text in a command or read the clipboard.
function commands(): ClipboardCommand[] {
  if (process.platform === 'darwin') return [['/usr/bin/pbcopy', []]]
  if (process.platform === 'win32') {
    return [['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference='Stop'; [Console]::InputEncoding=[Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())"]]]
  }
  const candidates: ClipboardCommand[] = []
  if (process.env.WAYLAND_DISPLAY) candidates.push(['wl-copy', ['--type', 'text/plain;charset=utf-8']])
  candidates.push(['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']])
  return candidates
}

export async function copyText(text: string): Promise<{ ok: boolean; error?: string }> {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: '没有可复制的内容' }
  const { PATH, SYSTEMROOT, WINDIR, TEMP, USERPROFILE, HOME, DISPLAY, XAUTHORITY, WAYLAND_DISPLAY, XDG_RUNTIME_DIR } = process.env
  const env = {
    PATH, SYSTEMROOT, WINDIR, TEMP, USERPROFILE, HOME, DISPLAY, XAUTHORITY,
    WAYLAND_DISPLAY, XDG_RUNTIME_DIR, LANG: 'en_US.UTF-8'
  }
  for (const [binary, args] of commands()) {
    const ok = await new Promise<boolean>((resolve) => {
      const proc = execFile(binary, args, { env, timeout: 5000, windowsHide: true }, (err) => resolve(!err))
      proc.stdin?.on('error', () => resolve(false))
      proc.stdin?.end(text, 'utf8')
    })
    if (ok) return { ok: true }
  }
  return { ok: false, error: '无法写入系统剪贴板，请选中文字并使用复制快捷键' }
}
