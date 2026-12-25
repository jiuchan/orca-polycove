# PolyCove for Orca

[English](README.md) | [简体中文](README.zh-CN.md)

[![CI](https://github.com/jiuchan/orca-polycove/actions/workflows/ci.yml/badge.svg)](https://github.com/jiuchan/orca-polycove/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Orca](https://img.shields.io/badge/Orca-%E2%89%A5%201.4.248-0f766e.svg)](https://github.com/stablyai/orca)
[![Zero Dependencies](https://img.shields.io/badge/npm%20dependencies-0-success.svg)](#development)

**PolyCove for Orca** is a local-first multilingual translation and offline language-learning workbench plugin for [Orca](https://github.com/stablyai/orca).

Translate between **Chinese ⇄ English / Spanish / Japanese**, practice pronunciation offline at **0.5x–2.0x** speed, collect reusable phrases automatically into Markdown/Anki notes, and switch between **three distinct UI layouts**—with zero third-party npm dependencies.

---

## Features

- **Three Switchable UI Layouts** (persisted across sessions)
  - **Workbench** keeps translation, the phrasebook, engine settings, and security in separate tabs. Use **⇄ 换向** to swap languages and reuse the translation as your next input.
  - **Compact** puts the translator first and folds the phrasebook and settings into expandable sections.
  - **Review** opens on a flashcard. Reveal or hide its meaning, listen at your preferred speed, or filter the deck from the phrasebook tab.
- **Multilingual Translation**: `ZH ⇄ EN`, `ZH ⇄ ES` (Spanish), and `ZH ⇄ JA` (Japanese).
- **Text actions** appear above both fields. Copy a field, listen in its language, or choose **收录** to edit a vocabulary pair before saving it. **翻译** translates the input. **回译** shows a separate back-translation for comparison and leaves the original pair intact.
- **Offline Speech with Speed Multipliers**: Uses native OS speech synthesis (`Samantha` / `Mónica` / `Kyoko` on macOS, `System.Speech` on Windows, `spd-say` on Linux) with **`0.5x`, `0.75x`, `1.0x`, `1.25x`, `1.5x`, and `2.0x`** speed options (`Shift` + click for quick `0.75x`).
- **Automatic Study Notebook**: Deduplicates translated phrases with hit counts into `~/.orca/polycove/phrases.json` and a readable `~/.orca/polycove/study-notes.md`. Filter by language, search keywords, and export to **Markdown** or **Anki-friendly CSV**.
- **Optional In-Chat Capsule Overlay**: Uses `MutationObserver` and a frosted capsule UI (`PC EN` / `ES` / `JA` with language-coded accents) to translate before sending (`Option/Alt + Enter` sends the original text) and toggle translations inline. Code blocks, `@files`, and formatting stay intact via `[[#n]]` placeholders and `<segN>` tags.
- With the overlay enabled, select text in a chat draft or reply to copy, translate, read aloud, or save it. Selection alone sends no request. You can edit the meaning before saving.
- [Manual backup to OneDrive / local folders or Google Drive](#manual-phrasebook-backup) saves the phrasebook as a dated CSV file.
- **Hardened Security by Default**: See [Security](#security) and [SECURITY.md](SECURITY.md).

## Supported Engines

| Engine | Default Endpoint | Key Required | Notes |
| :--- | :--- | :---: | :--- |
| **Ollama** *(default)* | `http://127.0.0.1:11434` | No | Fully offline & private; auto-discovers models (excludes embeddings), disables thinking mode, and keeps models warm. |
| **Zhipu GLM** | `https://open.bigmodel.cn/api/paas/v4` | Yes | Free `glm-4.7-flash` preset (1 concurrent request default); auto-disables `thinking` with graceful fallback. |
| **Groq** | `https://api.groq.com/openai/v1` | Yes | Fast inference with a free tier (RPM/daily limits). |
| **OpenRouter** | `https://openrouter.ai/api/v1` | Yes | Defaults to `openrouter/free` auto-router. |
| **Google AI Studio** | `https://generativelanguage.googleapis.com/v1beta/openai` | Yes | Free tier inputs may be used for model improvement; avoid sending secrets. |
| **SiliconFlow** | `https://api.siliconflow.cn/v1` | Yes | OpenAI-compatible preset for open-weight models. |
| **OpenAI-Compatible** | `https://api.deepseek.com` | Yes | Works with DeepSeek and custom HTTPS relays. |
| **Anthropic** | `https://api.anthropic.com` | Yes | Native `/v1/messages` support (`anthropic-version: 2023-06-01` default). |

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

## Manual phrasebook backup

### Option 1: OneDrive / custom local folder (recommended, zero OAuth)

1. Open **学习本 → 备份与导出 → OneDrive / 本地备份**. Pick a detected OneDrive folder from the dropdown (for example `~/OneDrive/PolyCove`), or enter any absolute / `~/` folder path.
2. Click **保存路径** to remember the destination, verify the total count, and click **确认备份** to write a new timestamped CSV file atomically.

### Option 2: Google Drive (via rclone)

1. Install [rclone](https://rclone.org/install/) on the Orca host. Run `rclone config` and follow the [Google Drive setup](https://rclone.org/drive/) to create a Google Drive connection named, for example, `study-drive`. Choose the limited `drive.file` scope and complete Google sign-in. Use [your own OAuth client ID](https://rclone.org/drive/#making-your-own-client-id) if prompted.
2. Open **学习本 → 备份与导出 → Google Drive 备份** and click **检测 rclone 连接**. This lists local Google Drive connections. Choose one that points to a private location.
3. Check the destination and total, then click **确认上传**. Each click creates a new timestamped CSV in the connection’s `PolyCove/` folder. The success message shows the path.

Each backup includes **all saved vocabulary and translation pairs**, even when a search or language filter is active. The CSV contains language, phrase, meaning, date, source, and hit count. Drafts, chat history, caches, settings, and API keys are excluded. To include records from an older installation, first review and import them with **导入旧记录**.

Backups are manual and unavailable in incognito mode. The CSV is readable by anyone with access to the file or synced folder. Deleting local entries leaves existing backups in place.

## Security

PolyCove is designed to minimize attack surface and protect credentials. Full details live in [SECURITY.md](SECURITY.md).

- **Secrets stay off disk & `process.env`**: API keys live in Orca's encrypted vault (`secrets:own`) and pass to helper processes once via `stdin`.
- **Minimal child environment**: Helper processes inherit only an explicit allowlist of standard OS variables.
- **Strict transport policy**: Cloud endpoints must use `https://` with redirects disabled; plain `http://` is restricted to loopback (`127.0.0.1` / `localhost` / `::1`) for local Ollama.
- **Scoped CDP bridge**: The optional overlay attaches exclusively to `file://`, `app://`, or `orca://` Orca shell pages (never `http://localhost` or external pages), uses a closure-scoped random token (`timingSafeEqual`), and enforces rate limits.
- **Private storage & guards**: `~/.orca/polycove/` uses mode `0700` with atomic `0600` files. Supports **Incognito mode** (no disk writes), blocks common secret patterns from cloud requests and study notes, and neutralizes CSV formula prefixes.

> **Debug Port Disclosure**: Panel translation, phrasebook, flashcards, and offline speech work **without any debug port**. Only the optional in-chat capsule overlay requires relaunching Orca with `--remote-debugging-port=9333` on `127.0.0.1` (CDP has no built-in auth against local processes). Keep the overlay disabled if you do not need inline chat buttons.

## Uninstalling & Cleanup

1. Disable or unload the plugin (PolyCove automatically terminates its bridge daemon and active speech process outside relaunch windows):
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
```

Standalone Node.js (22+) syntax and unit checks:

```sh
node --check runtime/*.mjs browser/overlay.js
node --test runtime/suite.test.mjs
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for release instructions.

## Publishing to the Orca Community Catalog

1. Keep this GitHub repository **public**.
2. Add the repository topic **`orca-plugin`** so the automated `stablyai/orca-community-plugins` indexer can discover and validate releases.
3. Push new semantic version tags without modifying or force-pushing existing tags.

## Acknowledgements

- Inspired by [GakkiNoOne/orca-translate](https://github.com/GakkiNoOne/orca-translate) for the idea of using Orca's local CDP debugging endpoint to add inline chat translation controls. PolyCove is an independent rewrite with a modular architecture, hardened security model, multilingual translation and speech support, study notebook, and redesigned switchable UI layouts.

## License

Licensed under the [MIT License](LICENSE).
