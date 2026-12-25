# PolyCove for Orca

[English](README.md) | [简体中文](README.zh-CN.md)

[![CI](https://github.com/jiuchan/orca-polycove/actions/workflows/ci.yml/badge.svg)](https://github.com/jiuchan/orca-polycove/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Orca](https://img.shields.io/badge/Orca-%E2%89%A5%201.4.248-0f766e.svg)](https://github.com/stablyai/orca)
[![Zero Dependencies](https://img.shields.io/badge/npm%20dependencies-0-success.svg)](#开发与测试)

**PolyCove for Orca** 是专为 [Orca](https://github.com/stablyai/orca) 打造的多语言翻译与离线学习工作台插件（零第三方 npm 依赖、默认本机离线）。

支持 **中 ⇄ 英 / 西班牙语 / 日语** 互译、**`0.5x ~ 2.0x` 倍速离线发音**、自动沉淀 Markdown 与 Anki 友好 CSV 学习笔记，并提供**三种可一键切换的 UI 布局**。

---

## 核心特性

- **三种可切换 UI 布局**（顶部一键切换并自动记忆）
  - **工作台（Workbench）**：概览状态卡片 + 互译、学习本、引擎、安全四个标签页。
  - **极简（Compact）**：单屏紧凑输入输出 + 学习本/引擎/安全折叠抽屉。
  - **复习（Review）**：闪卡自测优先，支持隐藏/显示中文释义、翻卡与即时离线朗读。
- **多语言互译**：支持 `中 ⇄ 英`、`中 ⇄ 西`、`中 ⇄ 日` 共 6 个方向。
- **离线发音与倍速控制**：调用系统原生语音（macOS：`Samantha` / `Mónica` / `Kyoko`，Windows：`System.Speech`，Linux：`spd-say`），支持 **`0.5x`、`0.75x`、`1.0x`、`1.25x`、`1.5x`、`2.0x`** 倍速（聊天消息按住 `Shift` 点击「读」可快速使用 `0.75x`）。
- **自动学习笔记**：翻译内容自动去重并累加次数，同步保存至 `~/.orca/polycove/phrases.json` 和可读的 `~/.orca/polycove/study-notes.md`；支持按语种筛选、关键词检索、导出 **Markdown** 与 **Anki 友好 CSV**。
- **可选胶囊式原位注入**：基于 `MutationObserver` 与半透明磨砂胶囊 UI（`PC EN / ES / JA`，语种色标区分），发送前自动翻译（`Option/Alt + 回车`发送原文），消息旁一键切换译文与朗读；通过 `[[#n]]` 占位符和 `<segN>` 标签完整保留代码块、`@文件` 与排版。
- **默认安全加固**：详见 [安全说明](#安全说明) 与 [SECURITY.md](SECURITY.md)。

## 支持的模型引擎

| 引擎 | 默认地址 | 是否需要 Key | 说明 |
| :--- | :--- | :---: | :--- |
| **Ollama**（默认） | `http://127.0.0.1:11434` | 否 | 完全本机离线运行，自动扫描模型（排除 embedding）、关闭思考链并保活提速。 |
| **智谱 GLM** | `https://open.bigmodel.cn/api/paas/v4` | 是 | 免费 `glm-4.7-flash` 预设（默认限 1 并发），自动关闭 `thinking` 并在不兼容时回退。 |
| **Groq** | `https://api.groq.com/openai/v1` | 是 | 推理极快，提供免费层（受 RPM 与每日额度限制）。 |
| **OpenRouter** | `https://openrouter.ai/api/v1` | 是 | 默认使用 `openrouter/free` 自动路由免费模型。 |
| **Google AI Studio** | `https://generativelanguage.googleapis.com/v1beta/openai` | 是 | 免费层数据可能被用于改进模型，不建议发送敏感代码。 |
| **SiliconFlow 硅基流动** | `https://api.siliconflow.cn/v1` | 是 | OpenAI 兼容预设，适配开源模型。 |
| **自定义 OpenAI 兼容** | `https://api.deepseek.com` | 是 | 适用于 DeepSeek 及其他 HTTPS 兼容接口。 |
| **Anthropic** | `https://api.anthropic.com` | 是 | 原生 `/v1/messages` 支持（默认 `anthropic-version: 2023-06-01`）。 |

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

## 安全说明

完整安全设计请查看 [SECURITY.md](SECURITY.md)。

- **Key 不落盘、不进环境变量**：API Key 存于 Orca 加密存储（`secrets:own`），仅经 `stdin` 一次性管道传给子进程内存。
- **最小环境变量白名单**：翻译与桥接子进程仅继承必要的系统环境变量。
- **严格传输策略**：云端接口强制 `https://` 并禁止重定向；仅本机 Ollama 允许回环地址 `http://`（`127.0.0.1` / `localhost` / `::1`）。
- **受限 CDP 桥接**：仅注入 `file://`、`app://`、`orca://` 主界面，拒绝 `http://localhost` 与外部网页；闭包私有随机令牌恒定时间校验并限流。
- **私密本地文件与防泄漏**：`~/.orca/polycove/` 权限 `0700`，原子写入 `0600`；支持**无痕模式**（不落盘）；云端请求与学习本自动过滤疑似凭证，CSV 导出自动转义公式前缀。

> **调试端口说明**：面板内的互译、学习本、闪卡复习和离线朗读**无需开启任何调试端口**。只有启用可选的聊天框原位胶囊时，才需要以 `127.0.0.1:9333`（`--remote-debugging-port=9333`）重启 Orca（CDP 对本机进程无内置鉴权）；不需要原位按钮时保持关闭即可。

## 卸载与清理

1. 禁用或卸载插件（非重启窗口期会自动停止桥接守护与朗读进程）：
   - 已安装插件：`orca plugin uninstall jiuchan.polycove`
   - 开发目录：`orca plugin dev unload ./orca-polycove`
2. 可选清理本地数据、缓存和笔记：
   - macOS / Linux：`rm -rf ~/.orca/polycove`
   - Windows（PowerShell）：`Remove-Item -Recurse -Force "$env:USERPROFILE\.orca\polycove"`

## 开发与测试

```sh
orca plugin types .
orca plugin validate .
orca plugin test .
orca plugin check .
```

独立运行 Node.js（22+）语法检查与测试套件：

```sh
node --check runtime/*.mjs browser/overlay.js
node --test runtime/suite.test.mjs
```

发版流程请参见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 发布到 Orca 社区目录

1. 确保 GitHub 仓库为 **Public**。
2. 为仓库添加 topic **`orca-plugin`**，`stablyai/orca-community-plugins` 自动索引机器人会定期发现并校验收录（无需手动提 PR）。
3. 后续发布请推送新的不可变语义化版本 tag，切勿强推或移动已有 tag。

## 参考致谢

- 受 [GakkiNoOne/orca-translate](https://github.com/GakkiNoOne/orca-translate) 启发，借鉴了“通过 Orca 本地 CDP 调试端口实现聊天框原位翻译”的思路。PolyCove 为独立重写项目，采用全新模块化架构、加固安全模型、多语言翻译与离线发音、学习本及三种可切换 UI 布局。

## 开源许可

基于 [MIT License](LICENSE) 开源。
