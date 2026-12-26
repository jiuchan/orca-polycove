# 1.0.4

- Resolve a real Node executable on Windows instead of invoking runtime helpers through the Orca CLI wrapper.
- Support keyless OpenAI-compatible HTTP services on loopback addresses while preserving cloud authentication and transport checks.
- Scan `/v1/models` for OpenAI-compatible endpoints and correct mistakenly selected local Ollama settings.
- Serialize component-panel refreshes, skip polling while hidden or busy, cancel requests on disposal, and avoid rendering identical snapshots.
- Add an on-demand PyTorch IndexTTS 2.5 HTTP adapter, asynchronous speech status, cancellation, optional local service startup, and Windows WAV playback speed control. Existing synchronous MLX endpoints remain supported.

See [PyTorch setup](INDEXTTS-PYTORCH.md). The adapter does not download models. GPU manager integration is optional and requires explicit permission to pause 9B; no machine-specific paths, authorization files, model weights, reference voices, or generated audio are distributed.

Validation: 18 component tests, 24 standalone Node tests, and 3 Python adapter tests passed; one live Ollama test skipped because no Ollama model was installed. Static component checks and manifest validation passed. The existing full background TypeScript suite stalled and is not counted as passing.

Local integration acceptance used an existing Windows/CUDA IndexTTS 2.5 installation. The plugin returned a pending speech response in 0.18 seconds, and the managed GPU job produced a PCM WAV after loading and synthesis. This verifies the tested local setup; CPU synthesis and every supported language were not re-tested in this release. Earlier panel suspension was not consistently reproducible; the refresh lifecycle fixes passed layout, translation, and hide/reopen checks without a further suspension during observation.
