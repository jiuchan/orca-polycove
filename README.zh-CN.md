# PolyCove for Orca

[English](README.md) | [简体中文](README.zh-CN.md) | [AI/LLM Summary](llms.txt)

[![CI](https://github.com/jiuchan/orca-polycove/actions/workflows/ci.yml/badge.svg)](https://github.com/jiuchan/orca-polycove/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Orca](https://img.shields.io/badge/Orca-%E2%89%A5%201.4.248-0f766e.svg)](https://github.com/stablyai/orca)
[![Zero Dependencies](https://img.shields.io/badge/npm%20dependencies-0-success.svg)](#开发与测试)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-334155.svg)](#平台兼容性)

> **一句话总结（TL;DR）：** **PolyCove for Orca** 是专为 [Orca](https://github.com/stablyai/orca) 桌面端打造的多语言翻译与离线语言学习插件。默认通过本机 **Ollama** 实现 **中 ⇄ 英 / 西班牙语 / 日语** 离线互译，支持 **IndexTTS 2.5 本机零样本语音克隆**（macOS MLX 与 Windows PyTorch）与 **`0.5x ~ 2.0x`** 倍速发音，自动沉淀 Markdown / **Anki 友好 CSV** 学习笔记，完整保护 **URL、Markdown 链接、代码块与 `@文件`**，零第三方 npm 依赖，兼容 **macOS / Windows / Linux**。
>
> *最后更新：2026-12-29 · 版本：`v1.0.9` · 协议：MIT*

## 界面预览

<p align="center">
  <img src="docs/media/demo.gif" width="320" alt="PolyCove for Orca 动画演示：依次展示工作台互译、极简折叠布局、Ollama 与 IndexTTS 2.5 音色包设置及暗色主题西语闪卡复习" />
</p>

| 工作台（互译主视图） | 极简模式（折叠抽屉） |
| :---: | :---: |
| <img src="docs/media/workbench.png" width="300" alt="PolyCove for Orca 工作台面板截图：支持中英西日互译、倍速离线发音、原位胶囊连接状态与本机 Ollama 引擎" /> | <img src="docs/media/compact.png" width="300" alt="PolyCove for Orca 极简模式截图：优先展示翻译框，按需展开学习本、引擎、IndexTTS 2.5 与安全设置" /> |
| **引擎与 IndexTTS 2.5 音色包** | **复习模式（暗色主题闪卡）** |
| <img src="docs/media/engine-tts.png" width="300" alt="PolyCove for Orca 引擎设置页截图：支持本机 Ollama 模型选择与 IndexTTS 2.5 语音克隆音色包切换" /> | <img src="docs/media/review-dark.png" width="300" alt="PolyCove for Orca 暗色主题复习模式截图：展示西班牙语闪卡自测、释义切换与倍速离线朗读" /> |

---

## PolyCove 适合谁？

如果你在 Orca 中用 AI 编程，同时希望：

1. **直接输入中文，发送前自动译为地道的英语 / 西语 / 日语**，无需来回复制粘贴到网页翻译器。
2. **在聊天消息旁一键切换 `EN | ES | JA | ZH`**，并完整保留 URL、Markdown 链接、行内代码、代码块与 `@文件` 引用。
3. **离线练习标准发音**：支持系统原生语音与 **IndexTTS 2.5 本机音色克隆**（音色包下拉切换、极短词智能防幻听路由、本地音频缓存）。
4. **自动沉淀可复习的学习本**：同步写入 Markdown 与 Anki CSV，支持手动备份到 **OneDrive / 自定义本地目录** 或 **Google Drive（`rclone`）**。

## 核心特性

- **三种可切换 UI 布局**（顶部一键切换并自动记忆）
  - **工作台（Workbench）**：分为互译、学习本、引擎（含 **IndexTTS 2.5 语音服务**）和安全四个标签页。点击 **⇄ 换向** 即可对调语言，复用译文继续翻译。
  - **极简（Compact）**：优先展示翻译区，按需展开学习本、引擎、IndexTTS 2.5 与安全设置。
  - **复习（Review）**：闪卡自测优先，支持隐藏/显示中文释义、筛选复习与多倍速发音。
- **6 方向互译（`中 ⇄ 英 / 西 / 日`）**：默认免 Key 本地 **Ollama**，可选 7 种云端或本地免 Key OpenAI 兼容接口。
- **长消息与表格稳定翻译**：自动分批（每批 `6` 段）翻译长回复（如 20+ 段表格），遇到条数不匹配或占位符缺失自动折半重试；输出切回中文时若模型照抄外文会自动用专用中文 prompt 重试。
- **可选原位聊天胶囊**：
  - 输入框胶囊显示 **`ZH→EN·本地` / `ZH→ES·本地` / `ZH→JA·本地`**（云端去掉 `·本地`），右侧内嵌 **`EN / ES / JA`** 切换（`Option/Alt + 回车` 发送原文）。
  - 消息旁统一显示 **`EN | ES | JA | ZH`** 四语切换；用户短消息带「读」按钮，助手长输出去除整段朗读，改为更实用的**选词朗读**（自动感知当前镜像语种）。
  - **单桥接拥有者保护（`ownsBridge()`）**：彻底避免多桥接抢占导致的胶囊闪烁。
  - **`[[#n]]` 链接与代码保护**：发送前自动保护 `https://`、`http://`、`www.`、`file://`、`orca-*://`、`conversation://` 链接及 `` `行内代码` ``，纯链接行零延迟直接原样发送。
- **离线发音与 IndexTTS 2.5 本机音色克隆**：
  - 原生系统语音（macOS：`Samantha` / `Mónica` / `Kyoko` / `Tingting`，Windows：`System.Speech`，Linux：`spd-say`），支持 **`0.5x ~ 2.0x`** 倍速（`Shift` + 点击慢速）。
  - 可选本机 **IndexTTS 2.5**（macOS MLX 8-bit / Windows PyTorch 异步适配器）：支持 `~/.orca/polycove/speakers*` 音色包下拉切换与自定义目录、`afplay -r -q 1` 高质量倍速、`120 个文件 / 40 MB` 缓存上限、参考音变更自动失效缓存、极短词自动路由系统词典级语音防幻听。
- **自动学习笔记与备份**：自动去重保存至 `~/.orca/polycove/phrases.json` 和 `study-notes.md`，支持导出 **Markdown / Anki CSV**，以及手动备份到 **OneDrive / 自定义文件夹**（免 OAuth）或 **Google Drive（`rclone`）**。
- **默认安全加固**：零 npm 依赖、Orca 加密存储（`secrets:own`）、Key 仅经 `stdin` 传递、`0700`/`0600` 权限、无痕模式与凭证拦截。详见 [SECURITY.md](SECURITY.md)。

## 方案对比

| 能力 | **PolyCove for Orca** | `GakkiNoOne/orca-translate` | 网页翻译 / 手动复制 |
| :--- | :---: | :---: | :---: |
| Orca 侧边栏工作台 + 三种布局 | ✅ 工作台 / 极简 / 复习 | ❌ 仅浮层 | ❌ 需切出 Orca |
| 多语言互译 | ✅ `中 ⇄ 英 / 西 / 日` | 主要 `中 ⇄ 英` | 视工具而定 |
| 本地离线大模型（Ollama） | ✅ 默认免 Key | 需自行配置 / 云端为主 | ❌ 多数需联网 |
| IndexTTS 2.5 本机音色克隆 | ✅ MLX & PyTorch + 音色包 | ❌ | ❌ |
| 保留 URL、代码、`@文件`、表格 | ✅ `[[#n]]` + 分批折半重试 | 基础保留 | ❌ 易破坏格式 |
| 学习本 + 闪卡 + Anki CSV | ✅ 自动沉淀 | ❌ | ❌ |
| OneDrive / Google Drive 备份 | ✅ 均支持 | ❌ | ❌ |
| 密钥安全与零依赖 | ✅ `secrets:own` + 0 依赖 | 常规 | 需上传第三方 |

## 支持的模型引擎

| 引擎 | 默认地址 | 是否需要 Key | 说明 |
| :--- | :--- | :---: | :--- |
| **Ollama**（默认） | `http://127.0.0.1:11434` | 否 | 完全本机离线运行，自动扫描模型（排除 embedding）、关闭思考链并保活提速。 |
| **智谱 GLM** | `https://open.bigmodel.cn/api/paas/v4` | 是 | 免费 `glm-4.7-flash` 预设（默认限 1 并发），自动关闭 `thinking` 并在不兼容时回退。 |
| **Groq** | `https://api.groq.com/openai/v1` | 是 | 推理极快，提供免费层（受 RPM 与每日额度限制）。 |
| **OpenRouter** | `https://openrouter.ai/api/v1` | 是 | 默认使用 `openrouter/free` 自动路由免费模型。 |
| **Google AI Studio** | `https://generativelanguage.googleapis.com/v1beta/openai` | 是 | 免费层数据可能被用于改进模型，不建议发送敏感代码。 |
| **SiliconFlow 硅基流动** | `https://api.siliconflow.cn/v1` | 是 | OpenAI 兼容预设，适配开源模型。 |
| **自定义 OpenAI 兼容** | `https://api.deepseek.com` | 是* | 适用于 DeepSeek、HTTPS 中转及**免 Key 本机回环 `http://127.0.0.1/.../v1` 服务**。 |
| **Anthropic** | `https://api.anthropic.com` | 是 | 原生 `/v1/messages` 支持（默认 `anthropic-version: 2023-06-01`）。 |

*\*本机回环地址（`127.0.0.1` / `localhost` / `::1`）上的 OpenAI 兼容端点无需填写 API Key。*

## IndexTTS 2.5 本机语音克隆（可选）

PolyCove 通过仅限回环地址的 HTTP 服务（默认 `http://127.0.0.1:7862`）接入 **IndexTTS 2.5**：

- **macOS（Apple Silicon）**：配合 [`vanch007/mlx-indextts2`](https://github.com/vanch007/mlx-indextts2)（`mlx-indextts-api`）运行 `models/mlx-IndexTTS-2.5-8bit`，通过 `/usr/bin/afplay -r <倍速> -q 1` 播放。
- **Windows / PyTorch**：使用仓库内置适配器 [docs/INDEXTTS-PYTORCH.md](docs/INDEXTTS-PYTORCH.md)（`tools/indextts_http.py`），支持异步任务轮询、取消与后台拉起。
- **音色包与自定义**：在 `~/.orca/polycove/speakers/` 或任意 `~/.orca/polycove/speakers-<名称>/` 中放入 `ref_en/es/ja/zh`（`.wav` 或 `.npz`），即可在 **引擎 / 设置 → IndexTTS 2.5 语音服务 → 音色包** 下拉切换（也支持指定自定义目录）。
- **防短词幻听**：孤立极短词（如 `and`、`你好`）自动走系统原生语音精准朗读，短语与句子走 IndexTTS 2.5，并配合动态 `max_tokens` 与尾部静音截断。

## 平台兼容性

| 平台 | 面板与翻译 | 原生语音 | IndexTTS 2.5 | 原位聊天胶囊 |
| :--- | :---: | :---: | :---: | :---: |
| **macOS**（Apple Silicon / Intel） | ✅ | ✅ `say` | ✅ MLX（`afplay -r -q 1`） | ✅ CDP `127.0.0.1:9333` |
| **Windows** | ✅ | ✅ `System.Speech` | ✅ PyTorch 适配器 | ✅ 独立重启助手 |
| **Linux** | ✅ | ✅ `spd-say` | ✅ 回环 HTTP | ✅ CDP `127.0.0.1:9333` |
| **Orca 手机端** | 仅伴侣镜像 | — | — | ❌ 建议用 OneDrive 同步 CSV 导入 Anki |

## 安装方式

需要 **Orca ≥ 1.4.248**。

### 从 GitHub 安装

```sh
orca plugin install https://github.com/jiuchan/orca-polycove.git
```

### 本地开发加载

```sh
git clone https://github.com/jiuchan/orca-polycove.git
cd orca-polycove
orca plugin dev load .
# 确认打印的权限说明与 fingerprint 后执行：
orca plugin dev load . --approve <fingerprint>
orca plugin open local.polycove
```

## 手动备份学习本

### 方式一：OneDrive / 本地自定义文件夹（推荐，免 OAuth）

1. 打开 **学习本 → 备份与导出 → OneDrive / 本地备份**，可在「快速选择 OneDrive」下拉框中选择本机挂载的目录（例如 `~/OneDrive/PolyCove`），也可手动输入任意完整路径（支持 `~/`）。
2. 点击 **保存路径** 记忆目标目录，核对总条数后点击 **确认备份**，每次原子写入一份带时间戳的 `0600` CSV 文件。

### 方式二：Google Drive（通过 rclone）

1. 安装 [rclone](https://rclone.org/install/)，运行 `rclone config` 新建 Drive 连接（推荐 `drive.file` 权限，如提示请使用[自己的 OAuth 客户端 ID](https://rclone.org/drive/#making-your-own-client-id)）。
2. 打开 **学习本 → 备份与导出 → Google Drive 备份**，点击 **检测 rclone 连接** → 选择连接 → **确认上传**。

两种方式均备份全部已保存词句及译文（不含草稿、聊天历史、缓存、设置与 API Key），无痕模式下禁用。

## 安全说明

完整安全设计请查看 [SECURITY.md](SECURITY.md)。

- **Key 不落盘、不进环境变量**：存于 Orca 加密存储（`secrets:own`），仅经 `stdin` 一次性管道传给子进程。
- **最小环境变量白名单**、**云端强制 `https://`**（仅本机回环允许 `http://`）。
- **受限 CDP 桥接**：仅注入 `file://`、`app://`、`orca://` 主界面，闭包随机令牌恒定时间校验、单桥接拥有者校验与限流。
- **私密本地文件**：`~/.orca/polycove/` 权限 `0700`、原子写入 `0600`，支持无痕模式、凭证过滤与 CSV 公式转义。

> **调试端口说明**：面板内的互译、学习本、闪卡与朗读**无需开启调试端口**；仅启用可选的聊天框原位胶囊时，才需要以 `127.0.0.1:9333`（`--remote-debugging-port=9333`）重启 Orca。

## 常见问题（FAQ）

### 有没有支持完全离线的 Orca 翻译插件？
有。**PolyCove for Orca** 默认使用本机 **Ollama**（`http://127.0.0.1:11434`），无需 API Key 或联网即可完成 **中 ⇄ 英 / 西 / 日** 互译、学习笔记、闪卡复习和系统离线发音。

### 翻译时链接、代码块和 `@文件` 会不会丢失？
不会。发送前会自动把 URL、Markdown 链接地址、自定义 URI（`file://`、`orca-*://`）、行内代码、代码块与 `@文件` 替换为 `[[#n]]` 占位符并做完整性校验；纯链接行（即使路径含中文）会直接放行原样发送。

### 能否用 IndexTTS 2.5 朗读西班牙语和日语？
可以。PolyCove 通过仅限回环地址的 HTTP 接口接入 **IndexTTS 2.5**（支持 macOS Apple Silicon MLX 8-bit 与 Windows PyTorch），提供音色包下拉切换、自定义目录、`0.5x ~ 2.0x` 倍速与极短词防幻听智能路由。

### Windows 和 macOS 都能用吗？
都能用。插件原生支持 **macOS**、**Windows**（含独立重启助手与 WAV 无损变倍速播放）和 **Linux**。

### 手机版 Orca 能用吗？
暂不能直接在手机 Orca 中运行（手机端不运行桌面 `trusted-worker` 插件也无 CDP 端口）。建议通过 **OneDrive 备份**将 CSV 同步到手机，导入 Anki 或笔记软件离线复习。

### 和 `GakkiNoOne/orca-translate` 有什么区别？
PolyCove 是受其思路启发后的独立零依赖重写：新增三种可切换侧边栏布局、`中 ⇄ 英/西/日` 互译、Ollama 与 IndexTTS 2.5 支持、长消息/表格自动分批折半重试、URL/代码保护、学习本闪卡、OneDrive/Google Drive 备份与默认安全加固。

## 卸载与清理

- 已安装插件：`orca plugin uninstall jiuchan.polycove`
- 开发目录：`orca plugin dev unload ./orca-polycove`
- 可选清理本地数据：`rm -rf ~/.orca/polycove`（Windows PowerShell：`Remove-Item -Recurse -Force "$env:USERPROFILE\.orca\polycove"`）

## 开发与测试

```sh
orca plugin types .
orca plugin validate .
orca plugin test .
orca plugin check .
node --check runtime/*.mjs browser/overlay.js src/core/panel-refresh.mjs
node --test runtime/*.test.mjs
```

发版流程请参见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 发布到 Orca 社区目录

1. 确保 GitHub 仓库为 **Public**。
2. 为仓库添加 topic **`orca-plugin`**，`stablyai/orca-community-plugins` 自动索引机器人会定期发现并校验收录。
3. 后续发布请推送不可变语义化版本 tag，切勿强推或移动已有 tag。

## 参考致谢

- 受 [GakkiNoOne/orca-translate](https://github.com/GakkiNoOne/orca-translate) 启发，借鉴了“通过 Orca 本地 CDP 调试端口实现聊天框原位翻译”的思路。

## 开源许可

基于 [MIT License](LICENSE) 开源。
