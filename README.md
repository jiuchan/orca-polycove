# PolyCove for Orca

**PolyCove for Orca** is a multilingual translation and offline language-learning workbench plugin for [Orca](https://github.com/stablyai/orca) — zero npm dependencies, local-first by default, with three switchable UI layouts.

面向 [Orca](https://github.com/stablyai/orca) 的原创多语言翻译与离线学习工作台插件（零第三方依赖、默认本机离线、三种可切换 UI 布局）。

---

## Features / 核心特性

- **Three Switchable UI Layouts / 三种可切换布局**（顶部一键切换并持久化）
  - **Workbench（工作台）**: status bar card + tabbed translation, phrasebook, engine, and security views.
  - **Compact（极简）**: single-screen translator with collapsible drawers for phrasebook, engine, and security.
  - **Review（复习）**: flashcard-first mode with reveal/hide meaning, card flipping, and instant audio playback.
- **Multilingual Translation / 多语言互译**: `ZH ⇄ EN`, `ZH ⇄ ES` (Spanish), `ZH ⇄ JA` (Japanese).
- **Offline Speech & Multipliers / 离线发音与倍速**: Uses OS TTS (`Samantha` / `Mónica` / `Kyoko` on macOS, `System.Speech` on Windows, `spd-say` on Linux) with **`0.5x ~ 2.0x`** speed control (`Shift` + click for quick `0.75x`).
- **Local-First & Free Cloud Presets / 本地优先与免费接口**:
  - **Ollama** (default, keyless, fully offline, auto-disables thinking & keeps model warm)
  - **Zhipu GLM** (free `glm-4.7-flash`, auto-disables thinking with fallback)
  - **Groq / OpenRouter / Gemini / SiliconFlow / OpenAI-compatible (DeepSeek, etc.) / Anthropic**
- **Study Notes & Export / 自动学习本与导出**: Automatically deduplicates phrases into `~/.orca/polycove/phrases.json` and `~/.orca/polycove/study-notes.md`, supports language filtering, Markdown export, Anki-friendly CSV export, and optional one-click legacy note import.
- **Optional Capsule Overlay / 可选胶囊式原位注入**: Uses `MutationObserver` + frosted pill UI (`PC EN/ES/JA`), `[[#n]]` placeholders and `<segN>` tags to keep `@files`, inline code, and formatting intact.

## Installation / 安装

Requires **Orca >= 1.4.248**.

### From GitHub

```sh
orca plugin install https://github.com/jiuchan/orca-polycove.git
```

### Local Development

```sh
git clone https://github.com/jiuchan/orca-polycove.git
cd orca-polycove
orca plugin dev load .
# Review the permissions and fingerprint, then:
orca plugin dev load . --approve <fingerprint>
orca plugin open local.polycove
```

## Security & Debug Port Notice / 安全说明

See [SECURITY.md](SECURITY.md) for the full security design.

- Panel translation, phrasebook, flashcards, and offline speech work **without opening any debug port**.
- Only the optional in-chat capsule overlay requires relaunching Orca with `127.0.0.1:9333` (`--remote-debugging-port=9333`), which has no built-in CDP auth for local processes. Leave it disabled if you do not need inline buttons.

## Uninstalling & Cleanup / 卸载与清理

1. If the overlay is enabled, turn it off in **Security** first (or simply disable/unload the plugin—PolyCove stops its bridge daemon automatically outside relaunch windows).
2. Remove the plugin:
   - Installed: `orca plugin uninstall jiuchan.polycove`
   - Development folder: `orca plugin dev unload ./orca-polycove`
3. Optional: remove local data, caches, and notes:
   - macOS / Linux: `rm -rf ~/.orca/polycove`
   - Windows (PowerShell): `Remove-Item -Recurse -Force "$env:USERPROFILE\.orca\polycove"`

## Publishing to GitHub & Orca Community Catalog / 发布到社区

1. Create a **public** GitHub repository (your GitHub username/org must not start with `orca` or use reserved names like `stablyai`, `official`, `anthropic`, `openai`, `github`; the repository name itself can optionally include `orca`).
2. Push this repository and tag `v1.0.0`.
3. Add the GitHub topic **`orca-plugin`** to the repository — the automated indexer for `stablyai/orca-community-plugins` discovers, validates, and catalogs repositories tagged with `orca-plugin` (no manual PR needed).

## Acknowledgements / 参考致谢

- Inspired by [GakkiNoOne/orca-translate](https://github.com/GakkiNoOne/orca-translate) for the idea of using Orca's local CDP debugging endpoint to add inline chat translation controls. PolyCove is independently rewritten with a modular architecture, hardened security model, multilingual translation/speech support, study notebook, and redesigned switchable UI layouts.

## License

[MIT](LICENSE)
