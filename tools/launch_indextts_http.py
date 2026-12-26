"""Start one configured loopback adapter in the background, outside Windows Jobs."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import subprocess
import sys
import urllib.request


def background_python(executable):
    # Windows venv python.exe redirects to another console executable; that
    # child can allocate a terminal even if its outer launcher was detached.
    windowless = Path(executable).with_name('pythonw.exe')
    return str(windowless) if os.name == 'nt' and windowless.is_file() else executable


def main():
    config_path = Path(sys.argv[1]).resolve()
    config = json.loads(config_path.read_text(encoding='utf8'))
    endpoint = f"http://127.0.0.1:{int(config.get('port', 7862))}"
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(endpoint + '/health', timeout=2) as response:
            if json.load(response).get('backend') == 'pytorch':
                print('Adapter is already running')
                return
    except (OSError, ValueError):
        pass
    script = Path(config['script']).resolve(strict=True)
    root = Path(config['root']).resolve(strict=True)
    command = [background_python(sys.executable), '-u', str(script), '--root', str(root), '--port', str(config.get('port', 7862)),
               '--device', config.get('device', 'cpu')]
    if config.get('manager_root'):
        if config.get('allow_pause_9b') is not True:
            raise ValueError('Manager integration has not been authorized')
        command += ['--manager-root', config['manager_root'], '--allow-pause-9b']
    kwargs = {}
    if os.name == 'nt':
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.GetCurrentProcess.restype = wintypes.HANDLE
        kernel.IsProcessInJob.argtypes = [wintypes.HANDLE, wintypes.HANDLE, ctypes.POINTER(wintypes.BOOL)]
        inside = wintypes.BOOL()
        if not kernel.IsProcessInJob(kernel.GetCurrentProcess(), None, ctypes.byref(inside)):
            raise ctypes.WinError(ctypes.get_last_error())
        kwargs['creationflags'] = 0x08000000 | 0x00000200 | (0x01000000 if inside.value else 0)
        kwargs['startupinfo'] = subprocess.STARTUPINFO()
        kwargs['startupinfo'].dwFlags |= subprocess.STARTF_USESHOWWINDOW
        kwargs['startupinfo'].wShowWindow = 0
    else:
        kwargs['start_new_session'] = True
    with (config_path.parent / 'polycove-http.log').open('ab') as logfile:
        child = subprocess.Popen(command, cwd=root, stdin=subprocess.DEVNULL, stdout=logfile, stderr=subprocess.STDOUT, **kwargs)
    print(json.dumps({'pid': child.pid, 'endpoint': endpoint}))


if __name__ == '__main__':
    main()
