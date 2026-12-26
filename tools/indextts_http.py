"""Loopback PolyCove adapter for an existing PyTorch IndexTTS 2.5 installation.

The HTTP process is lightweight. Each synthesis runs in a disposable process so
the model never keeps VRAM after a job. No dependencies beyond IndexTTS's venv.
"""
import argparse
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import time
from urllib.parse import parse_qs, urlsplit
import uuid
import wave

LANGUAGES = {'zh': 'ZH', 'en': 'EN', 'ja': 'JA', 'es': 'ES'}
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


@contextmanager
def worker_process(*args, **kwargs):
    proc = subprocess.Popen(*args, **kwargs)
    try:
        yield proc
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=10)


def audio_name(raw):
    if not isinstance(raw, str) or not re.fullmatch(r'outputs/pc_[a-f0-9]{24}\.wav', raw):
        raise ValueError('Invalid output path')
    return raw.split('/')[-1]


def validate_payload(data):
    if not isinstance(data, dict):
        raise ValueError('Expected a JSON object')
    text = data.get('text')
    if not isinstance(text, str) or not text.strip() or len(text) > 450:
        raise ValueError('Text must contain 1 to 450 characters')
    lang = data.get('language', 'en')
    if lang not in LANGUAGES:
        raise ValueError('Unsupported language')
    raw_ref = data.get('ref_audio')
    if not isinstance(raw_ref, str) or not Path(raw_ref).is_absolute():
        raise ValueError('Reference audio must be an absolute WAV path')
    ref = Path(raw_ref).resolve(strict=True)
    if ref.suffix.lower() != '.wav' or not ref.is_file() or not 44 < ref.stat().st_size < 25 * 1024 * 1024:
        raise ValueError('Reference audio must be a local WAV file smaller than 25 MiB')
    return {'text': text.strip(), 'language': lang, 'ref_audio': str(ref),
            'output_path': 'outputs/' + audio_name(data.get('output_path')),
            'max_tokens': min(1800, max(60, int(data.get('max_tokens', 400)))),
            'incognito': data.get('incognito') is True}


@contextmanager
def gpu_access(config, cancelled):
    if not config.manager_root:
        yield
        return
    if not config.allow_pause_9b:
        raise RuntimeError('GPU manager integration requires explicit --allow-pause-9b authorization')
    sys.path.insert(0, str(config.manager_root))
    from qwen3_tts import tts_core as core
    core.SERVICE = 'PolyCove IndexTTS 2.5'
    guard = core.guard()
    beat = json.loads(guard.HEARTBEAT.read_text(encoding='utf8'))
    if time.time() - guard.HEARTBEAT.stat().st_mtime > 30 or not guard.pid_alive(beat['pid']):
        raise RuntimeError('Model manager is not ready')
    if guard.FLAG.exists() or core.lease_holder():
        raise RuntimeError('Model manager is paused or another service holds the GPU lease')
    if core.comfy_queue() > 0:
        raise RuntimeError('ComfyUI has active work; try again later')
    running = guard.app_running()
    if running is None:
        check = subprocess.run(['tasklist', '/FI', 'IMAGENAME eq com.docker.backend.exe', '/FO', 'CSV', '/NH'],
                               capture_output=True, timeout=60, creationflags=NO_WINDOW)
        if check.returncode or b'com.docker.backend' in check.stdout.lower():
            raise RuntimeError('Cannot verify WeKnora state; GPU lease was not acquired')
    elif running and not guard.freeze_weknora('PolyCove IndexTTS authorized GPU job'):
        raise RuntimeError('Could not freeze WeKnora before borrowing the GPU')
    try:
        with core.gpu_slot(need_mib=0, allow_free=False, note='PolyCove IndexTTS authorized on-demand synthesis'):
            deadline = time.monotonic() + 120
            while time.monotonic() < deadline:
                if cancelled.is_set():
                    raise InterruptedError('Cancelled')
                if core.comfy_queue() > 0:
                    raise RuntimeError('ComfyUI received work; synthesis yielded the GPU')
                probe = subprocess.run(['nvidia-smi', '--query-gpu=memory.free', '--format=csv,noheader,nounits'],
                                       capture_output=True, text=True, timeout=10, creationflags=NO_WINDOW)
                if probe.returncode == 0 and int(probe.stdout.strip().splitlines()[0]) >= 10000:
                    break
                cancelled.wait(3)
            else:
                raise RuntimeError('Not enough free VRAM after acquiring the manager lease')
            yield
    finally:
        # The model manager owns restoration of 9B and unfreezing WeKnora.
        # No model start/stop script is launched by this adapter.
        core.lease_clear()


def run_worker(request_file):
    data = json.loads(Path(request_file).read_text(encoding='utf8'))
    def watch_parent():
        if os.name == 'nt':
            import ctypes
            from ctypes import wintypes
            kernel = ctypes.WinDLL('kernel32', use_last_error=True)
            kernel.OpenProcess.restype = wintypes.HANDLE
            kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
            kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
            handle = kernel.OpenProcess(0x00100000, False, data['parent_pid'])
            if handle:
                kernel.WaitForSingleObject(handle, 0xFFFFFFFF)
            os._exit(130)
        else:
            while os.getppid() == data['parent_pid']:
                time.sleep(1)
            os._exit(130)
    threading.Thread(target=watch_parent, daemon=True).start()
    root = Path(data['root']).resolve()
    os.chdir(root)
    sys.path.insert(0, str(root))
    os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', USE_MODELSCOPE='true', TOKENIZERS_PARALLELISM='false')
    import torch
    torch.set_num_threads(4)
    torch.manual_seed(1234)
    from indextts.infer_v2_5 import IndexTTS2
    tts = IndexTTS2(cfg_path='checkpoints/config.yaml', model_dir='checkpoints', device=data['device'],
                    use_bf16=data['device'].startswith('cuda'), use_cuda_kernel=False,
                    use_deepspeed=False, use_qwen_emo=False)
    tts.infer(spk_audio_prompt=data['ref_audio'], text=data['text'], lang=LANGUAGES[data['language']],
              output_path=data['wav_path'], max_mel_tokens=data['max_tokens'], verbose=False)
    with wave.open(data['wav_path'], 'rb') as wav:
        if wav.getnframes() < wav.getframerate() // 5 or wav.getsampwidth() != 2:
            raise RuntimeError('Synthesis returned an invalid PCM WAV')


class Jobs:
    def __init__(self, config):
        self.config = config
        self.output = config.root / 'outputs' / 'polycove'
        self.output.mkdir(parents=True, exist_ok=True)
        self.jobs = {}
        self.lock = threading.Lock()
        self.thread = None

    def submit(self, data):
        payload = validate_payload(data)
        with self.lock:
            if any(job['state'] in ('queued', 'running') for job in self.jobs.values()):
                raise BlockingIOError('An IndexTTS job is already running; stop it or wait for completion')
            # Bound in-memory metadata; generated files have a separate count limit.
            while len(self.jobs) >= 120:
                del self.jobs[next(iter(self.jobs))]
            job_id = uuid.uuid4().hex
            self.jobs[job_id] = {'state': 'queued', 'cancel': threading.Event(), 'payload': payload}
        self.thread = threading.Thread(target=self.execute, args=(job_id,), daemon=True)
        self.thread.start()
        return job_id

    def status(self, job_id):
        with self.lock:
            job = self.jobs[job_id]
            return {key: job[key] for key in ('state', 'error', 'output_path', 'seconds') if key in job}

    def cancel(self, job_id):
        with self.lock:
            self.jobs[job_id]['cancel'].set()

    def execute(self, job_id):
        job = self.jobs[job_id]
        payload = job['payload']
        request_file = self.output / (job_id + '.json')
        logfile = self.output / (job_id + '.log')
        wav = self.output / audio_name(payload['output_path'])
        proc = None
        started = time.monotonic()
        try:
            job['state'] = 'running'
            with gpu_access(self.config, job['cancel']):
                if job['cancel'].is_set():
                    raise InterruptedError('Cancelled')
                # Without managed access, CUDA must already have sufficient free memory.
                if self.config.device.startswith('cuda') and not self.config.manager_root:
                    probe = subprocess.run(['nvidia-smi', '--query-gpu=memory.free', '--format=csv,noheader,nounits'],
                                           capture_output=True, text=True, timeout=10, creationflags=NO_WINDOW)
                    if probe.returncode or int(probe.stdout.strip().splitlines()[0]) < 10000:
                        raise RuntimeError('Not enough free VRAM; arrange GPU access in the model manager or use CPU mode')
                request_file.write_text(json.dumps({**payload, 'root': str(self.config.root),
                    'device': self.config.device, 'wav_path': str(wav), 'parent_pid': os.getpid()}, ensure_ascii=False), encoding='utf8')
                with open(os.devnull if payload['incognito'] else logfile, 'wb') as log:
                    with worker_process([sys.executable, '-u', str(Path(__file__).resolve()), '--worker', str(request_file)],
                                        cwd=self.config.root, stdout=log, stderr=subprocess.STDOUT,
                                        creationflags=NO_WINDOW) as proc:
                        deadline = time.monotonic() + self.config.timeout
                        next_queue_check = time.monotonic() + 10
                        while proc.poll() is None:
                            if job['cancel'].wait(0.5):
                                raise InterruptedError('Cancelled')
                            if time.monotonic() > deadline:
                                raise TimeoutError('IndexTTS synthesis timed out')
                            if self.config.manager_root and time.monotonic() > next_queue_check:
                                from qwen3_tts import tts_core as core
                                if core.comfy_queue() > 0:
                                    raise RuntimeError('ComfyUI received work; synthesis yielded the GPU')
                                next_queue_check = time.monotonic() + 10
                        if proc.returncode:
                            raise RuntimeError('IndexTTS worker failed; check the adapter job log')
            job['output_path'] = payload['output_path']
            job['state'] = 'done'
        except InterruptedError:
            job['state'] = 'cancelled'
        except Exception as error:
            job.update(state='failed', error=str(error)[:300])
        finally:
            if proc is not None and proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=10)
            request_file.unlink(missing_ok=True)
            if job['state'] != 'done':
                wav.unlink(missing_ok=True)
            job.pop('payload', None)
            job['seconds'] = round(time.monotonic() - started, 3)
            for pattern in ('pc_*.wav', '*.log'):
                files = sorted(self.output.glob(pattern), key=lambda p: p.stat().st_mtime)
                for old in files[:-120]:
                    if old != wav:
                        old.unlink(missing_ok=True)


def make_handler(jobs):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def send_json(self, status, payload):
            content = json.dumps(payload, ensure_ascii=False).encode('utf8')
            self.send_response(status)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(content)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(content)

        def do_GET(self):
            url = urlsplit(self.path)
            try:
                if url.path == '/health':
                    return self.send_json(200, {'ok': True, 'model': 'IndexTTS-2.5', 'backend': 'pytorch',
                        'device': jobs.config.device, 'on_demand': True, 'supported_languages': list(LANGUAGES)})
                if re.fullmatch(r'/jobs/[a-f0-9]{32}', url.path):
                    return self.send_json(200, jobs.status(url.path.split('/')[-1]))
                if url.path == '/audio':
                    name = audio_name(parse_qs(url.query).get('path', [''])[0])
                    wav = jobs.output / name
                    if not wav.is_file():
                        return self.send_json(404, {'error': 'Audio not found'})
                    content = wav.read_bytes()
                    self.send_response(200)
                    self.send_header('Content-Type', 'audio/wav')
                    self.send_header('Content-Length', str(len(content)))
                    self.send_header('Cache-Control', 'no-store')
                    self.end_headers()
                    self.wfile.write(content)
                    return
                self.send_json(404, {'error': 'Not found'})
            except KeyError:
                self.send_json(404, {'error': 'Job not found'})
            except (ValueError, OSError) as error:
                self.send_json(400, {'error': str(error)[:200]})

        def do_POST(self):
            if self.path != '/generate':
                return self.send_json(404, {'error': 'Not found'})
            try:
                if self.headers.get_content_type() != 'application/json':
                    raise ValueError('Content-Type must be application/json')
                length = int(self.headers.get('Content-Length', 0))
                if not 0 < length <= 32768:
                    raise ValueError('Invalid request size')
                job_id = jobs.submit(json.loads(self.rfile.read(length)))
                self.send_json(202, {'ok': True, 'job_id': job_id})
            except BlockingIOError as error:
                self.send_json(409, {'error': str(error)})
            except (ValueError, OSError) as error:
                self.send_json(400, {'error': str(error)[:200]})

        def do_DELETE(self):
            url = urlsplit(self.path)
            try:
                if re.fullmatch(r'/jobs/[a-f0-9]{32}', url.path):
                    jobs.cancel(url.path.split('/')[-1])
                elif url.path == '/audio':
                    (jobs.output / audio_name(parse_qs(url.query).get('path', [''])[0])).unlink(missing_ok=True)
                else:
                    return self.send_json(404, {'error': 'Not found'})
                self.send_json(200, {'ok': True})
            except KeyError:
                self.send_json(404, {'error': 'Job not found'})
            except (ValueError, OSError) as error:
                self.send_json(400, {'error': str(error)[:200]})
    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path)
    parser.add_argument('--port', type=int, default=7862)
    parser.add_argument('--device', choices=['cpu', 'cuda:0'], default='cpu')
    parser.add_argument('--manager-root', type=Path)
    parser.add_argument('--allow-pause-9b', action='store_true', help='Explicitly authorize manager leases that pause 9B')
    parser.add_argument('--timeout', type=int, default=900)
    parser.add_argument('--worker', type=Path)
    config = parser.parse_args()
    if config.worker:
        return run_worker(config.worker)
    if not config.root or not (config.root / 'checkpoints/config.yaml').is_file():
        parser.error('--root must point to an existing IndexTTS installation with checkpoints/config.yaml')
    if config.manager_root and (config.device != 'cuda:0' or not config.allow_pause_9b):
        parser.error('--manager-root requires --device cuda:0 --allow-pause-9b')
    config.root = config.root.resolve()
    jobs = Jobs(config)
    server = ThreadingHTTPServer(('127.0.0.1', config.port), make_handler(jobs))
    print(json.dumps({'ready': True, 'endpoint': f'http://127.0.0.1:{config.port}', 'device': config.device}), flush=True)
    try:
        server.serve_forever()
    finally:
        for job in list(jobs.jobs.values()):
            job['cancel'].set()
        if jobs.thread:
            jobs.thread.join(15)
        server.server_close()


if __name__ == '__main__':
    main()
