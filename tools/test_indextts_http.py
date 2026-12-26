import argparse
from contextlib import contextmanager
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request
import wave

import indextts_http as adapter
import launch_indextts_http as launcher


class AdapterTests(unittest.TestCase):
    def test_background_launcher_uses_windowless_python_on_windows(self):
        import os
        with tempfile.TemporaryDirectory() as folder:
            python = Path(folder) / 'python.exe'
            pythonw = Path(folder) / 'pythonw.exe'
            pythonw.touch()
            self.assertEqual(launcher.background_python(str(python)), str(pythonw if os.name == 'nt' else python))
            pythonw.unlink()
            self.assertEqual(launcher.background_python(str(python)), str(python))

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.ref = self.root / 'ref_en.wav'
        with wave.open(str(self.ref), 'wb') as wav:
            wav.setparams((1, 2, 22050, 0, 'NONE', 'not compressed'))
            wav.writeframes(b'\0\0' * 22050)
        self.config = argparse.Namespace(root=self.root, device='cpu', manager_root=None, allow_pause_9b=False, timeout=3)
        self.payload = {'text': 'An adapter integration test.', 'language': 'en', 'ref_audio': str(self.ref),
                        'output_path': 'outputs/pc_' + 'a' * 24 + '.wav'}

    def tearDown(self):
        self.temp.cleanup()

    def test_output_traversal_and_invalid_references_are_rejected(self):
        self.assertEqual(adapter.audio_name(self.payload['output_path']), 'pc_' + 'a' * 24 + '.wav')
        for path in ('../secret.wav', 'outputs/../secret.wav', '/absolute.wav', 'outputs\\pc_' + 'a' * 24 + '.wav'):
            with self.assertRaises(ValueError):
                adapter.audio_name(path)
        for update in ({'ref_audio': 'relative.wav'}, {'language': 'xx'}, {'text': 'x' * 451}, {'ref_audio': str(self.root)}):
            with self.assertRaises(ValueError):
                adapter.validate_payload({**self.payload, **update})

    def test_cancelled_worker_exits_before_gpu_lease_is_released(self):
        entered = threading.Event()
        process = []
        order = []

        @contextmanager
        def gpu(*_):
            order.append('lease_acquired')
            try:
                yield
            finally:
                self.assertIsNotNone(process[0].poll())
                order.append('lease_released')

        jobs = adapter.Jobs(self.config)
        real_worker = adapter.worker_process

        @contextmanager
        def fake_worker(*_, **kwargs):
            with real_worker([sys.executable, '-c', 'import time; time.sleep(30)'], **kwargs) as child:
                process.append(child)
                entered.set()
                yield child

        with patch.object(adapter, 'gpu_access', gpu), patch.object(adapter, 'worker_process', fake_worker):
            job_id = jobs.submit(self.payload)
            self.assertTrue(entered.wait(3))
            with self.assertRaises(BlockingIOError):
                jobs.submit(self.payload)
            jobs.cancel(job_id)
            deadline = time.monotonic() + 5
            while jobs.status(job_id)['state'] in ('queued', 'running') and time.monotonic() < deadline:
                time.sleep(0.02)
            jobs.thread.join(3)
            self.assertEqual(jobs.status(job_id)['state'], 'cancelled')
            self.assertEqual(order, ['lease_acquired', 'lease_released'])
        self.assertFalse(list(jobs.output.glob('*.json')))

    def test_http_health_async_status_and_audio_paths(self):
        jobs = adapter.Jobs(self.config)
        server = adapter.ThreadingHTTPServer(('127.0.0.1', 0), adapter.make_handler(jobs))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f'http://127.0.0.1:{server.server_port}'
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            health = json.load(opener.open(base + '/health'))
            self.assertEqual(health['backend'], 'pytorch')
            self.assertTrue(health['on_demand'])
            with patch.object(jobs, 'execute', lambda *_: None):
                request = urllib.request.Request(base + '/generate', data=json.dumps(self.payload).encode(),
                                                 headers={'Content-Type': 'application/json'})
                with opener.open(request) as response:
                    self.assertEqual(response.status, 202)
                    job_id = json.load(response)['job_id']
                self.assertEqual(json.load(opener.open(base + '/jobs/' + job_id))['state'], 'queued')
                opener.open(urllib.request.Request(base + '/jobs/' + job_id, method='DELETE')).close()
                self.assertTrue(jobs.jobs[job_id]['cancel'].is_set())
            with self.assertRaises(urllib.error.HTTPError) as error:
                opener.open(base + '/audio?path=../secret.wav')
            self.assertEqual(error.exception.code, 400)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(3)


if __name__ == '__main__':
    unittest.main()
