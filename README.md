# PolyCove for Orca

[English](README.md) | [简体中文](README.zh-CN.md) | [AI/LLM Summary](llms.txt)

[![CI](https://github.com/jiuchan/orca-polycove/actions/workflows/ci.yml/badge.svg)](https://github.com/jiuchan/orca-polycove/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Orca](https://img.shields.io/badge/Orca-%E2%89%A5%201.4.248-0f766e.svg)](https://github.com/stablyai/orca)
[![Zero Dependencies](https://img.shields.io/badge/npm%20dependencies-0-success.svg)](#development)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-334155.svg)](#platform-compatibility)

> **TL;DR:** **PolyCove for Orca** is an open-source, local-first multilingual translation and language-learning plugin for the [Orca](https://github.com/stablyai/orca) desktop IDE. It translates **Chinese ⇄ English / Spanish / Japanese** offline via **Ollama** (or 7 optional APIs), adds **IndexTTS 2.5 local voice cloning** (macOS MLX & Windows PyTorch) with **0.5x–2.0x** speed control, saves phrases to Markdown and **Anki CSV**, protects **URLs, Markdown links, `@files`, and code blocks**, and runs with **zero npm dependencies** on **macOS, Windows, and Linux**.
>
> *Last updated: 2026-12-29 · Version: `v1.0.9` · License: MIT*

## Screenshots

<p align="center">
  <img src="docs/media/demo.gif" width="320" alt="PolyCove for Orca animated tour cycling through Workbench translator, Compact drawer layout, local Ollama and IndexTTS 2.5 engine settings, and dark-theme Spanish flashcard review" />
</p>

| Workbench (Translator) | Compact (Collapsible Drawers) |
| :---: | :---: |
| <img src="docs/media/workbench.png" width="300" alt="PolyCove for Orca Workbench panel showing Chinese to English translation, offline speech speed control, inline overlay connected badge, and local Ollama engine status" /> | <img src="docs/media/compact.png" width="300" alt="PolyCove for Orca Compact layout with translator-first UI and collapsible drawers for phrasebook, models, IndexTTS 2.5, and security" /> |
| **Engines & IndexTTS 2.5 Voice Packs** | **Review (Dark Theme Flashcards)** |
| <img src="docs/media/engine-tts.png" width="300" alt="PolyCove for Orca Engines tab showing local Ollama model selection and IndexTTS 2.5 voice cloning service with switchable voice packs" /> | <img src="docs/media/review-dark.png" width="300" alt="PolyCove for Orca Review layout in dark mode displaying a Spanish flashcard with reveal meaning button and offline speech playback" /> |

---

## What Is PolyCove for Orca?

PolyCove is built for developers and language learners who chat inside Orca and want to:

1. **Write in Chinese and send natural English, Spanish, or Japanese** directly inside Orca's chat composer without copy-pasting to a browser tab.
2. **Switch any chat message between `EN | ES | JA | ZH` inline**, while keeping URLs, Markdown links, code blocks, inline code, and `@file` references intact.
3. **Practice real pronunciation offline** with native OS speech or **IndexTTS 2.5 zero-shot voice cloning** (custom voice packs, smart routing for short words to prevent TTS hallucinations, and local caching).
4. **Automatically build a searchable study notebook** in Markdown and Anki-ready CSV, with manual backup to **OneDrive / custom local folders** or **Google Drive (`rclone`)**.

## Key Features

- **Three Switchable UI Layouts** (persisted across sessions)
  - **Workbench**: Dedicated tabs for translation, phrasebook, engines (LLM + IndexTTS 2.5), and security. Click **⇄ 换向** to swap directions and reuse the translation.
  - **Compact**: Translator-first layout with collapsible drawers for phrasebook, engines, and security.
  - **Review**: Flashcard-first self-testing mode with reveal/hide meaning, deck filtering, and instant speed-controlled playback.
- **6-Direction Translation (`ZH ⇄ EN / ES / JA`)**: Powered by local **Ollama** by default, with optional cloud or local OpenAI-compatible relays.
- **Resilient Long-Message & Table Translation**: Automatically chunks large replies (e.g., 20+ segment Markdown tables), bisects batches on item-count mismatch or placeholder drift, and retries echoed foreign prose with a dedicated Chinese prompt.
- **Inline Chat Capsule Overlay (Optional)**:
  - Composer capsule displays **`ZH→EN·本地` / `ZH→ES·本地` / `ZH→JA·本地`** (cloud omits `·本地`) with an embedded **`EN / ES / JA`** switcher (`Option/Alt + Enter` sends the original text).
  - Message capsules switch between **`EN | ES | JA | ZH`** inline; user messages include a quick read-aloud button, while long assistant replies omit full-message playback in favor of clean **selection-based read-aloud**.
  - Selection toolbar lets you **copy, translate, read aloud, or save** any highlighted phrase with automatic language awareness inside translated mirrors.
  - **Strict preservation via `[[#n]]` placeholders**: Protects `https://`, `http://`, `www.`, `file://`, `orca-*://`, `conversation://` links, inline code, code blocks, and `@file` references; pure URLs bypass translation entirely.
- **Offline Speech & IndexTTS 2.5 Voice Cloning**:
  - Instant native OS speech (`Samantha` / `Mónica` / `Kyoko` / `Tingting` on macOS, `System.Speech` on Windows, `spd-say` on Linux).
  - Optional local **IndexTTS 2.5** integration (macOS MLX 8-bit & Windows PyTorch async adapter) with auto-discovered voice packs (`~/.orca/polycove/speakers*`), custom directories, **`0.5x`–`2.0x`** speed control (`afplay -r -q 1` on macOS), bounded local caching (`120` files / `40 MB`), and automatic fallback to native speech.
- **Automatic Study Notebook & Backups**: Deduplicates saved phrases into `~/.orca/polycove/phrases.json` and readable `~/.orca/polycove/study-notes.md`. Export **Markdown** / **Anki CSV**, or manually back up to **OneDrive / custom folders** (zero OAuth) or **Google Drive (`rclone`, `drive.file`)**.
- **Hardened Security by Default**: Zero third-party npm dependencies, encrypted secret vault (`secrets:own`), stdin-only key passing, loopback-only plain HTTP, and `0700`/`0600` private storage. See [SECURITY.md](SECURITY.md).

## How PolyCove Compares

| Capability | **PolyCove for Orca** | `GakkiNoOne/orca-translate` | Browser / Manual Copy-Paste |
| :--- | :---: | :---: | :---: |
| Orca sidebar workbench + 3 layouts | ✅ Workbench / Compact / Review | ❌ Overlay only | ❌ Outside Orca |
| Multilingual support | ✅ `ZH ⇄ EN / ES / JA` | Primarily `ZH ⇄ EN` | Varies |
| Local offline LLM (Ollama) | ✅ Default, zero API key | Limited / external API | ❌ Usually cloud |
| IndexTTS 2.5 local voice cloning | ✅ MLX & PyTorch + voice packs | ❌ | ❌ |
| Preserves URLs, code, `@files`, tables | ✅ `[[#n]]` + chunk/bisect retry | Basic | ❌ Manual cleanup |
| Study notebook + flashcards + Anki CSV | ✅ Automatic | ❌ | ❌ |
| OneDrive / Google Drive manual backup | ✅ Both supported | ❌ | ❌ |
| Secret storage & security hardening | ✅ `secrets:own`, `stdin`, `0700/0600` | Standard | Third-party cloud |
| Third-party npm dependencies | **0** | Varies | N/A |

## Supported Translation Engines

| Engine | Default Endpoint | Key Required | Notes |
| :--- | :--- | :---: | :--- |
| **Ollama** *(default)* | `http://127.0.0.1:11434` | No | Fully offline & private; auto-discovers models (excludes embeddings), disables thinking mode, and keeps models warm. |
| **Zhipu GLM** | `https://open.bigmodel.cn/api/paas/v4` | Yes | Free `glm-4.7-flash` preset (1 concurrent request default); auto-disables `thinking` with graceful fallback. |
| **Groq** | `https://api.groq.com/openai/v1` | Yes | Fast inference with a free tier (RPM/daily limits). |
| **OpenRouter** | `https://openrouter.ai/api/v1` | Yes | Defaults to `openrouter/free` auto-router. |
| **Google AI Studio** | `https://generativelanguage.googleapis.com/v1beta/openai` | Yes | Free tier inputs may be used for model improvement; avoid sending secrets. |
| **SiliconFlow** | `https://api.siliconflow.cn/v1` | Yes | OpenAI-compatible preset for open-weight models. |
| **OpenAI-Compatible** | `https://api.deepseek.com` | Yes* | Works with DeepSeek, HTTPS relays, and **keyless local loopback `http://127.0.0.1/.../v1` servers**. |
| **Anthropic** | `https://api.anthropic.com` | Yes | Native `/v1/messages` support (`anthropic-version: 2023-06-01` default). |

*\*Loopback OpenAI-compatible endpoints on `127.0.0.1` / `localhost` / `::1` do not require an API key.*

## Local IndexTTS 2.5 Voice Cloning (Optional)

PolyCove supports **IndexTTS 2.5** over a loopback-only HTTP endpoint (`http://127.0.0.1:7862`):

- **macOS (Apple Silicon)**: Run [`vanch007/mlx-indextts2`](https://github.com/vanch007/mlx-indextts2) (`mlx-indextts-api`) with `models/mlx-IndexTTS-2.5-8bit`. Plays via `/usr/bin/afplay -r <rate> -q 1`.
- **Windows / PyTorch**: Use the included adapter in [docs/INDEXTTS-PYTORCH.md](docs/INDEXTTS-PYTORCH.md) (`tools/indextts_http.py`), with async job polling, cancellation, and managed local startup.
- **Voice Packs & Customization**: Drop `ref_en`, `ref_es`, `ref_ja`, or `ref_zh` (`.wav` or precomputed `.npz`) into `~/.orca/polycove/speakers/` or any `~/.orca/polycove/speakers-<name>/` folder, then pick it from the **音色包** dropdown under **Engine / Settings → IndexTTS 2.5 语音服务**.
- **Anti-Hallucination Routing**: Short isolated words (e.g., `and`, `你好`) automatically route to instant native OS speech to avoid autoregressive GPT prompt leakage and trailing repetitions.

## Platform Compatibility

| Platform | Panel & Translation | Native Speech | IndexTTS 2.5 | Inline Chat Overlay |
| :--- | :---: | :---: | :---: | :---: |
| **macOS** (Apple Silicon / Intel) | ✅ | ✅ `say` | ✅ MLX (`afplay -r -q 1`) | ✅ CDP `127.0.0.1:9333` |
| **Windows** | ✅ | ✅ `System.Speech` | ✅ PyTorch adapter | ✅ Independent relaunch helper |
| **Linux** | ✅ | ✅ `spd-say` | ✅ Loopback HTTP | ✅ CDP `127.0.0.1:9333` |
| **Orca Mobile** | Companion only | N/A | N/A | ❌ Use OneDrive CSV / Anki on mobile |

## Installation

Requires **Orca ≥ 1.4.248**.

### Install from GitHub

```sh
orca plugin install https://github.com/jiuchan/orca-polycove.git
```

### Local Development

```sh
git clone https://github.com/jiuchan/orca-polycove.git
cd orca-polycove
orca plugin dev load .
# Review the printed permissions and fingerprint, then approve:
orca plugin dev load . --approve <fingerprint>
orca plugin open local.polycove
```

## Manual Phrasebook Backup

### Option 1: OneDrive / custom local folder (recommended, zero OAuth)

1. Open **学习本 → 备份与导出 → OneDrive / 本地备份**. Pick a detected OneDrive folder from the dropdown (for example `~/OneDrive/PolyCove`), or enter any absolute / `~/` folder path.
2. Click **保存路径** to remember the destination, verify the total count, and click **确认备份** to write a new timestamped CSV file atomically.

### Option 2: Google Drive (via rclone)

1. Install [rclone](https://rclone.org/install/) on the Orca host, run `rclone config`, and create a Drive remote (recommended scope: `drive.file`). Use [your own OAuth client ID](https://rclone.org/drive/#making-your-own-client-id) if prompted.
2. Open **学习本 → 备份与导出 → Google Drive 备份**, click **检测 rclone 连接**, select the remote, and click **确认上传**.

Each backup exports **all saved vocabulary and translation pairs** (language, phrase, meaning, date, source, hit count). Drafts, chat history, caches, settings, and API keys are excluded. Backups are manual and blocked in incognito mode.

## Security

Full details live in [SECURITY.md](SECURITY.md).

- **Secrets stay off disk & `process.env`**: API keys live in Orca's encrypted vault (`secrets:own`) and pass to helper processes once via `stdin`.
- **Minimal child environment**: Helper processes inherit only an explicit allowlist of standard OS variables.
- **Strict transport policy**: Cloud endpoints must use `https://` with redirects disabled; plain `http://` is restricted to loopback (`127.0.0.1` / `localhost` / `::1`).
- **Scoped CDP bridge**: Attaches exclusively to `file://`, `app://`, or `orca://` Orca shell pages, uses a closure-scoped random token (`timingSafeEqual`), enforces single-owner retirement (`ownsBridge()`), and rate-limits requests.
- **Private storage & guards**: `~/.orca/polycove/` uses mode `0700` with atomic `0600` files, supports **Incognito mode**, blocks detected credential patterns from cloud requests/notes/backups, and escapes CSV formula prefixes.

> **Debug Port Disclosure**: Panel translation, phrasebook, flashcards, and speech work **without any debug port**. Only the optional in-chat capsule overlay requires relaunching Orca with `--remote-debugging-port=9333` on `127.0.0.1` (CDP has no built-in auth against local processes). Keep the overlay disabled if you do not need inline chat buttons.

## Frequently Asked Questions (FAQ)

### Is there an offline translator plugin for Orca IDE?
Yes. **PolyCove for Orca** defaults to local **Ollama** (`http://127.0.0.1:11434`), requiring no API key or internet connection for **Chinese ⇄ English, Spanish, and Japanese** translation, study notes, flashcards, and OS speech synthesis.

### Does PolyCove preserve URLs, code blocks, and `@file` mentions when translating?
Yes. Before translation, PolyCove replaces URLs, Markdown link targets, custom URIs (`file://`, `orca-*://`), inline code, code blocks, and `@file` references with `[[#n]]` placeholders and verifies token parity before replacing the composer content. Pure link lines bypass translation automatically.

### Can PolyCove use IndexTTS 2.5 for natural Spanish and Japanese pronunciation?
Yes. PolyCove supports local **IndexTTS 2.5** over loopback HTTP (`127.0.0.1:7862`), working with both `mlx-indextts2` on Apple Silicon and the included PyTorch adapter on Windows. It supports switchable voice packs, `0.5x–2.0x` playback speed, automatic caching, and native OS speech fallback.

### Does PolyCove work on Windows and macOS?
Yes. PolyCove supports **macOS**, **Windows** (including an independent relaunch helper for the debug port and `System.Speech` / WAV rate-scaling playback), and **Linux**.

### Does PolyCove work in the Orca mobile app?
Not directly, because Orca's mobile client does not run desktop `trusted-worker` Node.js plugins or expose a CDP debugging port. To review vocabulary on your phone, back up the phrasebook to **OneDrive** and import the CSV into Anki or any notes app.

### How is PolyCove different from `GakkiNoOne/orca-translate`?
PolyCove is an independent, zero-dependency rewrite inspired by the CDP overlay concept. It adds three switchable sidebar layouts, `ZH ⇄ EN / ES / JA` translation, local Ollama & IndexTTS 2.5 support, automatic chunk/bisect retry for tables, URL/code placeholder protection, study flashcards, Anki CSV export, OneDrive/Drive backup, and hardened security defaults.

## Uninstalling & Cleanup

1. Disable or unload the plugin:
   - Installed: `orca plugin uninstall jiuchan.polycove`
   - Development folder: `orca plugin dev unload ./orca-polycove`
2. Optional: delete local study notes, caches, and logs:
   - macOS / Linux: `rm -rf ~/.orca/polycove`
   - Windows (PowerShell): `Remove-Item -Recurse -Force "$env:USERPROFILE\.orca\polycove"`

## Development

```sh
orca plugin types .
orca plugin validate .
orca plugin test .
orca plugin check .
node --check runtime/*.mjs browser/overlay.js src/core/panel-refresh.mjs
node --test runtime/*.test.mjs
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for release instructions.

## Publishing to the Orca Community Catalog

1. Keep this GitHub repository **public**.
2. Add the repository topic **`orca-plugin`** so the automated `stablyai/orca-community-plugins` indexer can discover and validate releases.
3. Push new semantic version tags without modifying or force-pushing existing tags.

## Acknowledgements

- Inspired by [GakkiNoOne/orca-translate](https://github.com/GakkiNoOne/orca-translate) for the idea of using Orca's local CDP debugging endpoint to add inline chat translation controls.

## License

Licensed under the [MIT License](LICENSE).
