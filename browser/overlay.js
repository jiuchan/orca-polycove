// PolyCove 界面注入层（全新原创重写）：
// - 全新胶囊式 UI 设计（.pc-pill / .pc-capsule，语种色标 EN 翠绿 / ES 琥珀 / JA 靛蓝）
// - 采用 MutationObserver 防抖 + 低频兜底刷新，更流畅省资源
// - 全新 [[#n]] 占位符与 <segN>...</segN> 格式编解码器，全部译文通过纯文本节点安全插入
// - 闭包接收受随机令牌保护的 invoke，window 上不暴露调用入口或明文密钥
(invoke) => {
  const STYLE_ID = 'polycove-overlay-style'
  const HIDE_ATTR = 'data-pc-muted'
  const EDITOR_SELECTOR = '[data-native-chat-prompt-editor]'
  const MOD_KEY = /Mac/i.test(navigator.platform) ? 'Option' : 'Alt'
  const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype'])
  const HAN_REGEX = /[\u3400-\u9fff\uf900-\ufaff]/
  const HAN_ALL = /[\u3400-\u9fff\uf900-\ufaff]/g
  const KANA_REGEX = /[\u3040-\u30ff]/
  const KANA_ALL = /[\u3040-\u30ff]/g
  const SPANISH_MARK = /[¿¡ñÑáéíóúÁÉÍÓÚüÜ]/
  const SKIP_TAGS = 'pre,svg,button,math,.katex,script,style,textarea,input,img'
  const INLINE_TAGS = new Set(['A', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'MARK', 'SPAN', 'SMALL', 'SUB', 'SUP', 'ABBR', 'CODE', 'KBD', 'BR', 'IMG'])
  const OPAQUE_TAGS = new Set(['CODE', 'KBD', 'BR', 'IMG'])
  const BLOCK_TAGS = 'p,div,ul,ol,li,table,pre,blockquote,h1,h2,h3,h4,h5,h6,section,details,hr,tr,td,th'
  const BADGE_LABEL = { en: 'EN', es: 'ES', ja: 'JA' }
  const LANG_NAME = { en: '英语', es: '西班牙语', ja: '日语' }

  const validKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 256 && !FORBIDDEN.has(k)
  const delay = (ms) => new Promise((r) => setTimeout(r, ms))
  const rpc = (payload, timeoutMs = 45000) =>
    typeof invoke === 'function'
      ? invoke(payload, timeoutMs)
      : Promise.resolve({ ok: false, error: '桥接服务尚未连接' })
  const dirToLang = (lang) => (lang === 'es' ? 'zh2es' : lang === 'ja' ? 'zh2ja' : 'zh2en')
  const dirFromLang = (lang) => (lang === 'es' ? 'es2zh' : lang === 'ja' ? 'ja2zh' : 'en2zh')

  const cloneChatMap = (raw) => {
    const out = Object.create(null)
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const k of Object.keys(raw)) {
        if (validKey(k) && raw[k] === true) out[k] = true
      }
    }
    return out
  }

  let activeChats = Object.create(null)
  let engineId = 'ollama'
  let targetLang = 'en'
  let ready = false
  let incognito = true
  let sending = false
  let replaying = false
  let toast = null
  const pillSet = new Set()
  const messageCache = new Map()

  const detectLang = (text) => {
    const sample = String(text || '')
    const kanaCount = (sample.match(KANA_ALL) || []).length
    const latinCount = (sample.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g) || []).length
    const hanCount = (sample.match(HAN_ALL) || []).length
    if (kanaCount >= 2) return 'ja'
    if (hanCount >= 2 && hanCount >= latinCount * 0.1) return 'zh'
    if (latinCount >= 2 && (SPANISH_MARK.test(sample) || (targetLang === 'es' && latinCount >= 4))) return 'es'
    if (latinCount >= 2) return 'en'
    if (hanCount >= 1) return 'zh'
    if (kanaCount >= 1) return 'ja'
    return null
  }

  const shouldInterceptInput = (text) => {
    const sample = String(text || '')
    if (targetLang === 'ja') {
      if (KANA_REGEX.test(sample) && (sample.match(KANA_ALL) || []).length >= 2) return false
      return HAN_REGEX.test(sample)
    }
    return HAN_REGEX.test(sample) && !KANA_REGEX.test(sample)
  }

  const findChatId = (el) => {
    const raw = el?.closest?.('[data-native-chat-composer-scope]')?.dataset?.nativeChatComposerScope || null
    return validKey(raw) ? raw : null
  }

  const isChatEnabled = (el) => {
    const id = findChatId(el)
    return Boolean(id && activeChats[id] === true)
  }

  const flipChatFlag = (chatId, active) => {
    if (!validKey(chatId)) return Promise.resolve(false)
    if (active) activeChats[chatId] = true
    else delete activeChats[chatId]
    return rpc({ action: 'pc:toggle-chat', chatId, active: Boolean(active) }, 8000).then((res) => {
      if (res?.ok && res.chats) activeChats = cloneChatMap(res.chats)
      return Boolean(res?.ok)
    })
  }

  const switchTargetLang = (nextLang) => {
    const clean = nextLang === 'es' || nextLang === 'ja' ? nextLang : 'en'
    if (clean === targetLang) return Promise.resolve(true)
    const prev = targetLang
    targetLang = clean
    toast = null
    pillSet.forEach(refreshPill)
    return rpc({ action: 'pc:set-lang', lang: clean }, 8000).then((res) => {
      if (!res?.ok) {
        targetLang = prev
        showToast('切换语种失败', 'error', 5000, res?.error)
        return false
      }
      targetLang = res.targetLang === 'es' || res.targetLang === 'ja' ? res.targetLang : clean
      pillSet.forEach(refreshPill)
      return true
    }).catch(() => {
      targetLang = prev
      showToast('切换语种失败', 'error', 5000)
      return false
    })
  }

  const syncBridgeState = () => rpc({ action: 'pc:state' }, 8000).then((res) => {
    if (!res?.ok) return
    incognito = res.incognito !== false
    engineId = typeof res.engine === 'string' ? res.engine : 'ollama'
    targetLang = res.targetLang === 'es' || res.targetLang === 'ja' ? res.targetLang : 'en'
    ready = res.ready === true || res.needsKey === false || res.hasKey === true
    if (res.chats) activeChats = cloneChatMap(res.chats)
    pillSet.forEach(refreshPill)
  }).catch(() => {})

  // ---- 全新胶囊式样式 ----
  document.getElementById(STYLE_ID)?.remove()
  const styleEl = document.createElement('style')
  styleEl.id = STYLE_ID
  styleEl.textContent = `
[${HIDE_ATTR}] { display: none !important; }
.pc-pill-group {
  -webkit-app-region: no-drag;
  display: inline-flex; align-items: center; height: 24px; margin: 0 3px;
  border-radius: 999px; overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--border, #d0d7de) 75%, transparent);
  background: color-mix(in srgb, var(--background, #fff) 80%, transparent);
  backdrop-filter: blur(8px);
  color: var(--muted-foreground, #64748b); opacity: .78;
  transition: opacity .15s, border-color .15s, color .15s, background .15s;
}
.pc-pill-group:hover { opacity: 1; background: color-mix(in srgb, var(--accent, #e2e8f0) 65%, transparent); }
.pc-pill-group[data-active="1"][data-lang="en"] { opacity: 1; color: #0f766e; border-color: #14b8a666; background: #14b8a614; }
.pc-pill-group[data-active="1"][data-lang="es"] { opacity: 1; color: #b45309; border-color: #f59e0b66; background: #f59e0b14; }
.pc-pill-group[data-active="1"][data-lang="ja"] { opacity: 1; color: #4338ca; border-color: #6366f166; background: #6366f114; }
.pc-pill-group[data-phase="working"] { opacity: 1; animation: pc-pulse 1s ease-in-out infinite; }
.pc-pill-group[data-phase="failed"] { opacity: 1; color: #dc2626; border-color: #ef444466; background: #ef444412; }
.pc-pill {
  -webkit-app-region: no-drag;
  display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 7px 0 10px;
  border: 0; background: transparent; cursor: pointer; white-space: nowrap;
  font: 550 11px/1 system-ui, -apple-system, sans-serif; color: inherit;
}
.pc-pill-lang {
  -webkit-app-region: no-drag;
  height: 22px; padding: 0 7px 0 4px; border: 0;
  border-left: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  background: transparent; color: inherit; cursor: pointer; outline: none;
  font: 600 10px/1 system-ui, -apple-system, sans-serif;
}
.pc-pill-lang:disabled { cursor: default; opacity: .5; }
.pc-pill-lang option { color: #0f172a; background: #fff; }
.pc-capsule {
  position: absolute; z-index: 30; display: inline-flex; align-items: center;
  height: 18px; padding: 0 2px; gap: 1px; border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--border, #cbd5e1) 80%, transparent);
  background: color-mix(in srgb, var(--background, #fff) 88%, transparent);
  backdrop-filter: blur(8px); box-shadow: 0 1px 4px rgba(15, 23, 42, .08);
  opacity: .72; transition: opacity .15s, transform .15s;
  font: 550 10px/14px system-ui, -apple-system, sans-serif; user-select: none;
}
[data-native-chat-message-author]:hover > .pc-capsule, .pc-capsule:hover { opacity: 1; }
.pc-capsule button {
  all: unset; cursor: pointer; padding: 0 5px; height: 14px; border-radius: 999px;
  color: var(--muted-foreground, #64748b); display: inline-flex; align-items: center;
}
.pc-capsule button:hover:not([disabled]) { background: color-mix(in srgb, var(--accent, #e2e8f0) 60%, transparent); }
.pc-capsule button[data-selected="1"][data-lang="en"] { background: #14b8a626; color: #0f766e; }
.pc-capsule button[data-selected="1"][data-lang="es"] { background: #f59e0b26; color: #b45309; }
.pc-capsule button[data-selected="1"][data-lang="ja"] { background: #6366f126; color: #4338ca; }
.pc-capsule button[data-selected="1"][data-lang="zh"] { background: var(--accent, #e2e8f0); color: var(--foreground, #0f172a); }
.pc-capsule button[disabled] { cursor: default; opacity: .4; }
.pc-capsule[data-phase="working"] { animation: pc-pulse 1s ease-in-out infinite; }
.pc-capsule[data-phase="failed"] { border-color: #ef4444; }
.pc-plain { white-space: pre-wrap; }
.pc-selection {
  position: fixed; z-index: 2147483646; max-width: calc(100vw - 16px); box-sizing: border-box;
  padding: 4px; border: 1px solid var(--border, #cbd5e1); border-radius: 10px;
  background: var(--background, #fff); color: var(--foreground, #172033);
  box-shadow: 0 4px 18px rgba(15, 23, 42, .14); -webkit-app-region: no-drag;
  font: 12px/1.5 system-ui, sans-serif;
}
.pc-selection > div { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; }
.pc-selection :is(button, select) {
  font: inherit; border: 0; color: inherit; background: transparent; cursor: pointer;
  border-radius: 6px; padding: 4px 6px;
}
.pc-selection :is(button, select):hover { background: var(--accent, #edf2f7); }
.pc-selection button:disabled { opacity: .45; cursor: default; }
.pc-selection textarea {
  display: block; box-sizing: border-box; width: 100%; margin: 5px 0; color: inherit;
  background: transparent; border: 1px solid var(--border, #cbd5e1); border-radius: 6px;
  font: inherit; padding: 6px; resize: vertical; max-height: 35vh;
}
.pc-selection textarea[hidden] { display: none; }
.pc-selection [role=status]:not(:empty) { display: block; padding: 4px 6px; max-width: 260px; overflow-wrap: anywhere; }
.pc-selection [data-error="1"] { color: var(--destructive, #c2410c); }
@keyframes pc-pulse { 50% { opacity: .35; } }
[data-native-chat-message-author] > div:has(> time) { opacity: 1 !important; pointer-events: auto !important; }`
  ;(document.head || document.documentElement).appendChild(styleEl)

  // ---- 输入框胶囊 ----
  function locateComposer(editor) {
    let cur = editor
    for (let depth = 0; depth < 12 && cur; depth++) {
      cur = cur.parentElement
      if (cur?.querySelector('button[aria-label="附加文件"],button[aria-label="Attach files"],button[aria-label="Attach file"]')) return cur
    }
    return null
  }

  function refreshPill(group) {
    const activeToast = toast && toast.expiresAt > Date.now() ? toast : null
    const phase = sending ? 'working' : activeToast?.level === 'error' ? 'failed' : ''
    const isLocal = engineId === 'ollama'
    const tag = BADGE_LABEL[targetLang] || 'EN'
    const pair = `ZH→${tag}`
    const label = sending ? '转换中…' : activeToast ? activeToast.text : ready ? `${pair}${isLocal ? '·本地' : ''}` : `${pair}（缺Key）`
    const chatId = group.dataset.chatId || ''
    const on = Boolean(chatId && activeChats[chatId] === true)
    group.dataset.active = on ? '1' : '0'
    group.dataset.lang = targetLang
    group.dataset.phase = phase
    const pill = group.querySelector('.pc-pill')
    if (pill) {
      if (pill.textContent !== label) pill.textContent = label
      pill.title = activeToast?.detail || (!ready
        ? '请在 PolyCove 面板填写 API Key，或切换为免 Key 本地 Ollama'
        : on
          ? `发送前自动译为${LANG_NAME[targetLang]}（${engineId}），按 ${MOD_KEY}+回车发送原文`
          : `点击开启本对话自动翻译（${pair} · ${engineId}）`)
    }
    const langSelect = group.querySelector('.pc-pill-lang')
    if (langSelect) {
      if (langSelect.value !== targetLang) langSelect.value = targetLang
      langSelect.disabled = sending
      langSelect.title = `切换目标语种（当前：${LANG_NAME[targetLang]}）`
    }
  }

  function showToast(text, level = 'info', duration = 8000, detail) {
    toast = { text, level, expiresAt: Date.now() + duration, detail }
    pillSet.forEach(refreshPill)
    setTimeout(() => pillSet.forEach(refreshPill), duration + 60)
  }

  function mountPills() {
    for (const editor of document.querySelectorAll(EDITOR_SELECTOR)) {
      if (!editor.getBoundingClientRect().width) continue
      const shell = locateComposer(editor)
      if (!shell) continue
      const attachBtn = shell.querySelector('button[aria-label="附加文件"],button[aria-label="Attach files"],button[aria-label="Attach file"]')
      if (!attachBtn?.parentElement) continue
      for (const stale of shell.querySelectorAll('.pc-pill')) {
        if (!stale.closest('.pc-pill-group')) stale.remove()
      }
      let group = shell.querySelector('.pc-pill-group')
      if (!group) {
        group = document.createElement('span')
        group.className = 'pc-pill-group'
        group.addEventListener('pointerdown', (e) => e.stopPropagation())
        const pill = document.createElement('button')
        pill.type = 'button'
        pill.className = 'pc-pill'
        pill.addEventListener('click', (e) => {
          e.preventDefault()
          e.stopPropagation()
          if (sending) return
          const chatId = group.dataset.chatId
          if (!validKey(chatId)) return
          flipChatFlag(chatId, !(activeChats[chatId] === true)).then(() => pillSet.forEach(refreshPill))
          toast = null
          pillSet.forEach(refreshPill)
        })
        const langSelect = document.createElement('select')
        langSelect.className = 'pc-pill-lang'
        langSelect.setAttribute('aria-label', '切换翻译目标语种')
        for (const [code, short] of [['en', 'EN'], ['es', 'ES'], ['ja', 'JA']]) {
          const opt = document.createElement('option')
          opt.value = code
          opt.textContent = short
          langSelect.appendChild(opt)
        }
        langSelect.addEventListener('click', (e) => e.stopPropagation())
        langSelect.addEventListener('change', (e) => {
          e.stopPropagation()
          if (sending) return
          void switchTargetLang(langSelect.value)
        })
        group.append(pill, langSelect)
        pillSet.add(group)
      }
      group.dataset.chatId = findChatId(editor) || ''
      const permBtn = shell.querySelector('button[aria-label^="权限"],button[aria-label^="Permission"]')
      const anchor = permBtn?.parentElement && permBtn.parentElement !== shell ? permBtn.parentElement : attachBtn
      if (group.previousElementSibling !== anchor) anchor.after(group)
      refreshPill(group)
    }
    for (const p of pillSet) if (!p.isConnected) pillSet.delete(p)
  }

  function hasOpenAutocomplete(editor) {
    if (editor.getAttribute('aria-expanded') === 'true') return true
    return [...document.querySelectorAll('[role="option"]')].some((node) => /-option-\d+$/.test(node.id) && node.getBoundingClientRect().width > 0)
  }

  // ---- 文档段落与 [[#n]] 编解码 ----
  const isBareText = (node) => node.type === 'text' && !(node.marks && node.marks.length)
  // 在纯文本内保护 URL、自定义 URI 与行内代码，防止小模型改写或吞掉链接
  const PROTECTED_TEXT_REGEX = /`[^`\n]+`|(?:https?|file|conversation|orca-[a-z-]+):\/\/[^\s<>()\[\]{}"'，。！？；：、（）【】《》]+|\bwww\.[^\s<>()\[\]{}"'，。！？；：、（）【】《》]+/gi

  function tokenizeProtectedText(raw, kept) {
    let out = ''
    let cursor = 0
    let match
    PROTECTED_TEXT_REGEX.lastIndex = 0
    while ((match = PROTECTED_TEXT_REGEX.exec(raw))) {
      let token = match[0]
      let end = match.index + token.length
      // 保留 URL 末尾紧跟的英文句末标点，避免被吞进链接占位符
      if (!token.startsWith('`')) {
        const trimmed = token.replace(/[.,;:!?]+$/, '')
        if (trimmed) {
          end -= (token.length - trimmed.length)
          token = trimmed
        }
      }
      out += raw.slice(cursor, match.index)
      out += `[[#${kept.length}]]`
      kept.push({ type: 'text', text: token })
      cursor = end
      PROTECTED_TEXT_REGEX.lastIndex = end
    }
    out += raw.slice(cursor)
    return out
  }

  function extractDocSegments(docJson) {
    const segments = []
    const traverse = (node, trail) => {
      if (!node || node.type === 'codeBlock') return
      const children = node.content
      if (!Array.isArray(children) || !children.length) return
      const flat = children.every((child) => child.type === 'text' || !Array.isArray(child.content))
      if (flat && node.type !== 'doc') {
        let text = ''
        const kept = []
        for (const child of children) {
          if (isBareText(child)) text += tokenizeProtectedText(child.text, kept)
          else { text += `[[#${kept.length}]]`; kept.push(child) }
        }
        // 只根据去掉占位符后的真实文字判断是否需要翻译，避免纯链接/纯代码被误拦截
        if (shouldInterceptInput(text.replace(/\[\[#\d+\]\]/g, ''))) segments.push({ trail, text, kept })
        return
      }
      children.forEach((child, idx) => traverse(child, trail.concat(idx)))
    }
    traverse(docJson, [])
    return segments
  }

  function restoreDocNodes(translated, kept) {
    const out = []
    const used = new Set()
    const matcher = /\[\[#(\d+)\]\]/g
    let cursor = 0
    let hit
    const appendNode = (node) => {
      if (!node) return
      const last = out[out.length - 1]
      if (isBareText(node) && last && isBareText(last)) last.text += node.text
      else out.push(node)
    }
    const appendText = (s) => { if (s) appendNode({ type: 'text', text: s }) }
    while ((hit = matcher.exec(translated))) {
      appendText(translated.slice(cursor, hit.index))
      const idx = Number(hit[1])
      if (!kept[idx] || used.has(idx)) throw new Error('译文占位符 [[#n]] 不匹配')
      used.add(idx)
      appendNode({ ...kept[idx] })
      cursor = matcher.lastIndex
    }
    appendText(translated.slice(cursor))
    if (used.size !== kept.length) throw new Error('译文遗漏了内联链接、附件或引用')
    return out
  }

  async function interceptAndSend(el, modifiers) {
    const ed = el.editor
    if (!ed || sending) return
    const originalDoc = ed.getJSON()
    const originalText = ed.getText()
    const segments = extractDocSegments(originalDoc)
    if (!segments.length) return
    sending = true
    pillSet.forEach(refreshPill)
    try { ed.setEditable(false) } catch {}
    let errorMsg = null
    let nextDoc = null
    const direction = dirToLang(targetLang)
    try {
      const res = await rpc({ action: 'pc:translate', dir: direction, segments: segments.map((s) => s.text) }, 120000)
      if (!res?.ok) throw new Error(res?.error || '翻译失败')
      nextDoc = JSON.parse(JSON.stringify(originalDoc))
      segments.forEach((seg, idx) => {
        let targetNode = nextDoc
        for (const step of seg.trail) targetNode = targetNode.content[step]
        targetNode.content = restoreDocNodes(res.results[idx], seg.kept)
      })
    } catch (err) {
      errorMsg = err?.message || String(err)
    }
    try { ed.setEditable(true) } catch {}
    sending = false
    if (errorMsg) {
      showToast('翻译失败', 'error', 12000, `${errorMsg}\n原文仍保留在输入框：可重试或按 ${MOD_KEY}+回车直发原文`)
      return
    }
    if (ed.getText() !== originalText) {
      showToast('文本已变动，已取消发送', 'error', 8000)
      return
    }
    ed.commands.setContent(nextDoc, { emitUpdate: true })
    const sentText = ed.getText()
    rpc({ action: 'pc:store-origin', phrase: sentText, zh: originalText, dir: direction }, 8000).catch(() => {})
    await delay(60)
    replaying = true
    try {
      el.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true,
        metaKey: Boolean(modifiers.meta), ctrlKey: Boolean(modifiers.ctrl)
      }))
    } finally {
      replaying = false
    }
    await delay(500)
    if (ed.getText() === sentText && sentText.trim()) showToast('译文已填入，按回车发出', 'info', 6000)
    pillSet.forEach(refreshPill)
  }

  const handleKeydown = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || replaying) return
    const el = e.target?.closest?.(EDITOR_SELECTOR)
    if (!el || e.isComposing || e.keyCode === 229) return
    if (sending) { e.preventDefault(); e.stopImmediatePropagation(); return }
    if (!isChatEnabled(el) || !ready || e.altKey) return
    const ed = el.editor
    if (!ed || !shouldInterceptInput(ed.getText()) || hasOpenAutocomplete(el)) return
    if (!extractDocSegments(ed.getJSON()).length) return
    e.preventDefault()
    e.stopImmediatePropagation()
    interceptAndSend(el, { meta: e.metaKey, ctrl: e.ctrlKey })
  }

  const handleSendClick = (e) => {
    if (!ready || replaying) return
    const btn = e.target?.closest?.('button[aria-label="发送"],button[aria-label="Send"]')
    if (!btn) return
    let editor = null
    for (let p = btn.parentElement, depth = 0; p && depth < 12 && !editor; p = p.parentElement, depth++) {
      editor = p.querySelector(EDITOR_SELECTOR)
    }
    if (!editor?.editor || !isChatEnabled(editor)) return
    if (sending) { e.preventDefault(); e.stopImmediatePropagation(); return }
    if (!shouldInterceptInput(editor.editor.getText())) return
    if (!extractDocSegments(editor.editor.getJSON()).length) return
    e.preventDefault()
    e.stopImmediatePropagation()
    interceptAndSend(editor, {})
  }

  document.addEventListener('keydown', handleKeydown, true)
  document.addEventListener('click', handleSendClick, true)

  // ---- 消息内嵌胶囊与安全 DOM 替换 ----
  const isInlineNode = (n) => n.nodeType === 3 || (n.nodeType === 1 && INLINE_TAGS.has(n.tagName) && !n.querySelector(BLOCK_TAGS))

  function collectInlineRuns(root) {
    const groups = []
    const walk = (el) => {
      if (el.nodeType !== 1 || el.matches(SKIP_TAGS)) return
      let bucket = []
      const commit = () => {
        if (bucket.length && /[A-Za-zÀ-ÖØ-öø-ÿ\u3040-\u30ff\u3400-\u9fff]{2,}/.test(bucket.map((n) => n.textContent).join(''))) {
          groups.push(bucket)
        }
        bucket = []
      }
      for (const child of [...el.childNodes]) {
        if (isInlineNode(child)) bucket.push(child)
        else { commit(); walk(child) }
      }
      commit()
    }
    walk(root)
    return groups
  }

  function serializeRun(nodes, vault) {
    let out = ''
    for (const node of nodes) {
      if (node.nodeType === 3) out += node.data
      else if (node.nodeType === 1 && OPAQUE_TAGS.has(node.tagName)) {
        out += `[[#${vault.length}]]`
        vault.push({ node })
      } else if (node.nodeType === 1) {
        const idx = vault.length
        vault.push({ shell: node.cloneNode(false) })
        out += `<seg${idx}>${serializeRun([...node.childNodes], vault)}</seg${idx}>`
      }
    }
    return out
  }

  function hydrateRun(text, vault) {
    const frag = document.createDocumentFragment()
    const frames = [{ node: frag, idx: -1 }]
    const seen = new Set()
    const tokenRe = /<seg(\d+)>|<\/seg(\d+)>|\[\[#(\d+)\]\]/g
    let cursor = 0
    let match
    const head = () => frames[frames.length - 1]
    while ((match = tokenRe.exec(text))) {
      if (match.index > cursor) head().node.append(text.slice(cursor, match.index))
      cursor = tokenRe.lastIndex
      if (match[1] !== undefined) {
        const idx = Number(match[1])
        if (vault[idx]?.shell && !seen.has(idx) && frames.length <= 8) {
          seen.add(idx)
          const shell = vault[idx].shell.cloneNode(false)
          if (shell.tagName === 'A') shell.removeAttribute('href')
          head().node.append(shell)
          frames.push({ node: shell, idx })
        }
      } else if (match[2] !== undefined) {
        if (frames.length > 1 && head().idx === Number(match[2])) frames.pop()
      } else {
        const idx = Number(match[3])
        if (vault[idx]?.node && !seen.has(idx)) {
          seen.add(idx)
          head().node.append(vault[idx].node)
        }
      }
    }
    if (cursor < text.length) head().node.append(text.slice(cursor))
    vault.forEach((slot, idx) => { if (slot.node && !seen.has(idx)) frag.append(slot.node) })
    return frag
  }

  function cloneWithTranslations(sourceEl, translatedList, offset) {
    const cloned = sourceEl.cloneNode(true)
    cloned.classList.add('pc-mirror')
    cloned.removeAttribute('data-native-chat-find-entry')
    cloned.removeAttribute(HIDE_ATTR)
    let cursor = offset
    for (const run of collectInlineRuns(cloned)) {
      const value = translatedList[cursor++]
      if (typeof value !== 'string') return null
      const vault = []
      serializeRun(run, vault)
      const parent = run[0].parentNode
      if (!parent) continue
      const anchor = document.createTextNode('')
      parent.insertBefore(anchor, run[0])
      run.forEach((n) => n.remove())
      parent.replaceChild(hydrateRun(value, vault), anchor)
    }
    cloned.addEventListener('click', (e) => {
      const hit = e.target.closest('a,button')
      if (!hit || !cloned.contains(hit)) return
      const idx = [...cloned.querySelectorAll('a,button')].indexOf(hit)
      const original = idx >= 0 ? [...sourceEl.querySelectorAll('a,button')][idx] : null
      if (original) { e.preventDefault(); e.stopPropagation(); original.click() }
    }, true)
    return { cloned, nextOffset: cursor }
  }

  const getAgentBlocks = (m) => [...m.children].filter((c) => c.hasAttribute('data-native-chat-find-entry'))
  const getUserBubble = (m) => [...m.children].find((c) => /rounded-xl/.test(c.className) && !c.classList.contains('pc-mirror'))
  const getUserTextBlock = (m) => {
    const bubble = getUserBubble(m)
    if (!bubble) return null
    return [...bubble.children].find((c) => !c.classList.contains('pc-mirror') && c.querySelector('p,pre,ul,ol,h1,h2,h3,blockquote')) || bubble
  }

  function getTranslationEntry(record, lang) {
    if (!record || !lang || lang === record.origin) return null
    return record.translations?.[lang] || null
  }

  function syncMirrorVisibility(blocks, record) {
    const valid = blocks.filter(Boolean)
    if (!valid.length) return
    const entry = getTranslationEntry(record, record?.selected)
    const showAlt = Boolean(entry && (entry.plain !== null || entry.segments !== null))
    const hasMirror = (el) => el.nextElementSibling?.classList.contains('pc-mirror')
    const needsRebuild = showAlt && (!valid.every(hasMirror) || record.renderedLang !== record.selected)
    if (needsRebuild) {
      valid.forEach((el) => { if (hasMirror(el)) el.nextElementSibling.remove() })
      if (entry.plain !== null) {
        const last = valid[valid.length - 1]
        const box = document.createElement('div')
        box.className = `${last.className} pc-mirror`
        const inner = document.createElement('div')
        inner.className = 'pc-plain'
        inner.textContent = entry.plain
        box.append(inner)
        valid.slice(0, -1).forEach((el) => el.after(Object.assign(document.createElement('div'), { className: 'pc-mirror' })))
        last.after(box)
        record.renderedLang = record.selected
      } else {
        let offset = 0
        let builtOk = true
        for (const el of valid) {
          const built = cloneWithTranslations(el, entry.segments, offset)
          if (!built) {
            delete record.translations[record.selected]
            record.selected = record.origin
            record.renderedLang = null
            builtOk = false
            break
          }
          offset = built.nextOffset
          el.after(built.cloned)
        }
        if (builtOk) record.renderedLang = record.selected
      }
    }
    const activeEntry = getTranslationEntry(record, record?.selected)
    const active = Boolean(activeEntry && (activeEntry.plain !== null || activeEntry.segments !== null))
    if (!active && record) record.renderedLang = null
    valid.forEach((el) => {
      active ? el.setAttribute(HIDE_ATTR, '') : el.removeAttribute(HIDE_ATTR)
      const mirror = hasMirror(el) ? el.nextElementSibling : null
      if (mirror) active ? mirror.removeAttribute(HIDE_ATTR) : mirror.setAttribute(HIDE_ATTR, '')
    })
  }

  function highlightCapsule(capsule, record) {
    capsule.querySelectorAll('button').forEach((btn) => {
      btn.dataset.selected = btn.dataset.lang === record.selected ? '1' : '0'
    })
  }

  function isAgentStreaming(msgEl) {
    let scope = msgEl
    for (let i = 0; i < 25 && scope && !scope.querySelector(EDITOR_SELECTOR); i++) scope = scope.parentElement
    if (!scope?.querySelector('button[aria-label="停止代理"],button[aria-label="Stop agent"]')) return false
    const list = scope.querySelectorAll('[data-native-chat-message-author="agent"]')
    return list[list.length - 1] === msgEl
  }

  function speakFromMsg(msgEl, isUser, record, slow) {
    const blocks = isUser ? [getUserTextBlock(msgEl)].filter(Boolean) : getAgentBlocks(msgEl)
    if (!blocks.length) return
    const activeLang = record.selected || record.origin || 'en'
    let text = ''
    if (activeLang === record.origin) {
      text = blocks.map((b) => b.innerText || b.textContent || '').join('\n').trim()
    } else {
      const entry = getTranslationEntry(record, activeLang)
      if (entry?.plain) text = entry.plain.trim()
      else if (Array.isArray(entry?.segments) && entry.segments.length) text = entry.segments.join('\n').trim()
    }
    if (!text) text = blocks.map((b) => b.innerText || b.textContent || '').join('\n').trim()
    if (text) rpc({ action: 'pc:speak', text, lang: activeLang, slow: Boolean(slow) }, 65000).catch(() => {})
  }

  async function translateSegmentsViaBridge(segs, fromLang, toLang) {
    if (fromLang === toLang) return segs
    if (fromLang === 'zh') {
      const res = await rpc({ action: 'pc:translate', dir: dirToLang(toLang), segments: segs }, 120000)
      if (!res?.ok || !Array.isArray(res.results)) throw new Error(res?.error || '翻译失败')
      return res.results
    }
    const toZh = await rpc({ action: 'pc:translate', dir: dirFromLang(fromLang), segments: segs }, 120000)
    if (!toZh?.ok || !Array.isArray(toZh.results)) throw new Error(toZh?.error || '翻译失败')
    if (toLang === 'zh') return toZh.results
    const toTarget = await rpc({ action: 'pc:translate', dir: dirToLang(toLang), segments: toZh.results }, 120000)
    if (!toTarget?.ok || !Array.isArray(toTarget.results)) throw new Error(toTarget?.error || '翻译失败')
    return toTarget.results
  }

  async function switchMessageLang(msgEl, capsule, key, nextLang, isUser) {
    const record = messageCache.get(key)
    if (!record || record.loading) return
    if (!record.translations) record.translations = Object.create(null)
    if (nextLang !== record.origin && !getTranslationEntry(record, nextLang)) {
      const blocks = isUser ? [getUserTextBlock(msgEl)].filter(Boolean) : getAgentBlocks(msgEl)
      if (!blocks.length) return
      const fullText = blocks.map((b) => b.innerText || '').join('\n\n').trim()
      record.loading = true
      capsule.dataset.phase = 'working'
      try {
        let entry = { plain: null, segments: null }
        if (isUser && nextLang === 'zh') {
          const hit = await rpc({ action: 'pc:lookup-origin', phrase: fullText })
          if (hit?.ok && hit.zh) entry.plain = hit.zh
        }
        if (entry.plain === null) {
          const segs = blocks.flatMap((b) => collectInlineRuns(b.cloneNode(true)).map((r) => serializeRun(r, [])))
          if (!segs.length) throw new Error('无可用文本段落')
          if (record.origin !== 'zh' && nextLang !== 'zh') {
            const zhCached = record.translations.zh
            let zhSegs = zhCached?.segments || null
            if (!zhSegs) {
              const zhSource = zhCached?.plain ? [zhCached.plain] : null
              if (zhSource) {
                const res = await rpc({ action: 'pc:translate', dir: dirToLang(nextLang), segments: zhSource }, 120000)
                if (!res?.ok || !res.results?.[0]) throw new Error(res?.error || '翻译失败')
                entry.plain = res.results[0]
              } else {
                const toZh = await rpc({ action: 'pc:translate', dir: dirFromLang(record.origin), segments: segs }, 120000)
                if (!toZh?.ok || !Array.isArray(toZh.results)) throw new Error(toZh?.error || '翻译失败')
                record.translations.zh = { plain: null, segments: toZh.results }
                zhSegs = toZh.results
              }
            }
            if (entry.plain === null && zhSegs) {
              const res = await rpc({ action: 'pc:translate', dir: dirToLang(nextLang), segments: zhSegs }, 120000)
              if (!res?.ok || !Array.isArray(res.results)) throw new Error(res?.error || '翻译失败')
              entry.segments = res.results
            }
          } else {
            entry.segments = await translateSegmentsViaBridge(segs, record.origin, nextLang)
          }
          const translated = (entry.plain ?? entry.segments?.join('\n') ?? '').trim()
          if (translated && fullText && (record.origin === 'zh' || nextLang === 'zh')) {
            const foreignLang = record.origin === 'zh' ? nextLang : record.origin
            const direction = record.origin === 'zh' ? dirToLang(nextLang) : dirFromLang(record.origin)
            const phrase = record.origin === 'zh' ? translated : fullText
            const meaning = record.origin === 'zh' ? fullText : translated
            rpc({ action: 'pc:record-phrase', phrase, meaning, lang: foreignLang, dir: direction }, 8000).catch(() => {})
          }
        }
        record.translations[nextLang] = entry
        capsule.dataset.phase = ''
        capsule.title = ''
      } catch (err) {
        capsule.dataset.phase = 'failed'
        capsule.title = `翻译失败：${err?.message || err}（点击重试）`
        showToast('翻译失败，请重试', 'error', 8000, err?.message || String(err))
        return
      } finally {
        record.loading = false
      }
    }
    record.selected = nextLang
    highlightCapsule(capsule, record)
    if (msgEl.isConnected) syncMirrorVisibility(isUser ? [getUserTextBlock(msgEl)] : getAgentBlocks(msgEl), record)
  }

  function createCapsule(onPick, onSpeak, showSpeak = true) {
    const cap = document.createElement('div')
    cap.className = 'pc-capsule'
    for (const [lang, label] of [['en', 'EN'], ['es', 'ES'], ['ja', 'JA'], ['zh', 'ZH']]) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.dataset.lang = lang
      btn.textContent = label
      btn.title = `切换为${lang === 'zh' ? '中文' : LANG_NAME[lang]}`
      cap.append(btn)
    }
    if (showSpeak) {
      const audioBtn = document.createElement('button')
      audioBtn.type = 'button'
      audioBtn.dataset.lang = 'speak'
      audioBtn.textContent = '读'
      audioBtn.title = '按当前所选语言朗读（按住 Shift 慢速）'
      cap.append(audioBtn)
    }
    for (const evt of ['pointerdown', 'mousedown']) cap.addEventListener(evt, (e) => e.stopPropagation())
    cap.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const btn = e.target.closest('button')
      if (!btn || btn.disabled) return
      if (btn.dataset.lang === 'speak') onSpeak(e.shiftKey)
      else onPick(btn.dataset.lang)
    })
    return cap
  }

  function scanAgentMessages() {
    for (const msgEl of document.querySelectorAll('[data-native-chat-message-author="agent"]')) {
      if (!msgEl.offsetParent) continue
      const timeEl = msgEl.querySelector(':scope > * time, :scope time')
      const blocks = getAgentBlocks(msgEl)
      let capsule = msgEl.querySelector(':scope > .pc-capsule')
      const origin = timeEl && blocks.length ? detectLang(blocks.map((b) => b.textContent || '').join('\n')) : null
      const key = `a:${blocks.map((b) => b.getAttribute('data-native-chat-find-entry')).join('|')}`
      if (!timeEl || (!origin && !messageCache.has(key))) {
        capsule?.remove()
        continue
      }
      if (!messageCache.has(key)) messageCache.set(key, { selected: origin, origin, translations: Object.create(null), renderedLang: null })
      const record = messageCache.get(key)
      if (!capsule || capsule.dataset.key !== key || capsule.dataset.multi !== '2' || capsule.dataset.speak !== '0') {
        capsule?.remove()
        capsule = createCapsule((lang) => switchMessageLang(msgEl, capsule, key, lang, false), (slow) => speakFromMsg(msgEl, false, record, slow), false)
        capsule.dataset.key = key
        capsule.dataset.multi = '2'
        capsule.dataset.speak = '0'
        msgEl.append(capsule)
        highlightCapsule(capsule, record)
      }
      syncMirrorVisibility(blocks, record)
      const live = isAgentStreaming(msgEl)
      capsule.querySelectorAll('button').forEach((btn) => {
        const disabled = live && btn.dataset.lang !== record.origin
        if (btn.disabled !== disabled) {
          btn.disabled = disabled
          btn.title = disabled ? '正在生成中，完成后可用' : (btn.dataset.lang === 'speak' ? '按当前所选语言朗读（Shift 慢速）' : '')
        }
      })
      const msgRect = msgEl.getBoundingClientRect()
      const timeRect = timeEl.getBoundingClientRect()
      capsule.style.left = `${Math.round(timeRect.right - msgRect.left + 12)}px`
      capsule.style.top = `${Math.round(timeRect.top - msgRect.top + (timeRect.height - 18) / 2)}px`
    }
  }

  function scanUserMessages() {
    for (const msgEl of document.querySelectorAll('[data-native-chat-message-author="user"]')) {
      if (!msgEl.offsetParent) continue
      const bubble = getUserBubble(msgEl)
      const textEl = getUserTextBlock(msgEl)
      const key = `u:${msgEl.dataset.nativeChatMessageId || ''}`
      let capsule = msgEl.querySelector(':scope > .pc-capsule')
      const origin = textEl ? detectLang(textEl.textContent || '') : null
      if (!bubble || !textEl || key === 'u:' || (!messageCache.has(key) && !origin)) {
        capsule?.remove()
        continue
      }
      if (!messageCache.has(key)) messageCache.set(key, { selected: origin, origin, translations: Object.create(null), renderedLang: null })
      const record = messageCache.get(key)
      if (!capsule || capsule.dataset.key !== key || capsule.dataset.multi !== '2' || capsule.dataset.speak !== '1') {
        capsule?.remove()
        capsule = createCapsule((lang) => switchMessageLang(msgEl, capsule, key, lang, true), (slow) => speakFromMsg(msgEl, true, record, slow), true)
        capsule.dataset.key = key
        capsule.dataset.multi = '2'
        capsule.dataset.speak = '1'
        msgEl.append(capsule)
        highlightCapsule(capsule, record)
      }
      syncMirrorVisibility([textEl], record)
      capsule.style.top = `${bubble.offsetTop - 21}px`
      capsule.style.right = `${Math.max(0, msgEl.clientWidth - (bubble.offsetLeft + bubble.offsetWidth))}px`
    }
  }

  // 仅在同一条消息或同一个输入框中选词时显示。选中文字本身不会触发请求。
  let selectionBar = null
  function dismissSelection() {
    selectionBar?.remove()
    selectionBar = null
  }

  function showSelection(event) {
    if (selectionBar?.contains(event.target)) return
    if (event.type === 'mouseup' && event.button !== 0) return
    if (event.type === 'keyup' && !event.shiftKey && !((event.metaKey || event.ctrlKey) && event.key === 'a')) return
    dismissSelection()
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return
    const range = selection.getRangeAt(0)
    const element = (node) => node.nodeType === 1 ? node : node.parentElement
    const scope = element(range.commonAncestorContainer)?.closest(`${EDITOR_SELECTOR},[data-native-chat-message-author]`)
    if (!scope || element(range.startContainer)?.closest('button,input,textarea,.pc-capsule')) return
    const selected = selection.toString()
    const text = selected.trim()
    if (!text) return
    const rect = range.getBoundingClientRect()
    const composer = scope.matches(EDITOR_SELECTOR)
    const origin = composer ? 'compose' : 'message'
    const msgKey = !composer ? scope.querySelector(':scope > .pc-capsule')?.dataset?.key : null
    const shownLang = msgKey ? messageCache.get(msgKey)?.selected : null
    const guess = shownLang && !KANA_REGEX.test(text) && (shownLang === 'es' || shownLang === 'ja' || shownLang === 'en') && !HAN_REGEX.test(text)
      ? shownLang
      : shownLang === 'ja' && !SPANISH_MARK.test(text)
        ? 'ja'
        : KANA_REGEX.test(text) ? 'ja' : HAN_REGEX.test(text) ? 'zh' :
          SPANISH_MARK.test(text) || targetLang === 'es' ? 'es' : 'en'
    const bar = document.createElement('div')
    bar.className = 'pc-selection'
    bar.setAttribute('role', 'group')
    bar.setAttribute('aria-label', 'PolyCove 选词工具')
    const actions = document.createElement('div')
    const choice = document.createElement('select')
    choice.setAttribute('aria-label', '选词翻译方向')
    for (const foreign of ['en', 'es', 'ja']) {
      for (const dir of [dirToLang(foreign), dirFromLang(foreign)]) {
        const option = document.createElement('option')
        option.value = dir
        option.textContent = dir.toUpperCase().replace('2', ' → ')
        choice.append(option)
      }
    }
    choice.value = guess === 'zh' ? dirToLang(targetLang) : dirFromLang(guess)
    actions.append(choice)
    const other = document.createElement('textarea')
    other.setAttribute('aria-label', '选词译文')
    other.placeholder = '输入对应译文，或点击「翻译」'
    other.rows = 3
    other.hidden = true
    const status = document.createElement('span')
    status.setAttribute('role', 'status')
    const position = () => {
      const left = Math.min(rect.left, window.innerWidth - bar.offsetWidth - 8)
      const above = rect.top - bar.offsetHeight - 7
      const below = Math.min(rect.bottom + 7, window.innerHeight - bar.offsetHeight - 8)
      bar.style.left = `${Math.max(8, left)}px`
      bar.style.top = `${Math.max(8, above >= 8 ? above : below)}px`
    }
    const note = (message, error = false) => {
      status.textContent = message
      status.dataset.error = error ? '1' : '0'
      position()
    }
    const button = (label, action) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.textContent = label
      btn.addEventListener('mousedown', (e) => e.preventDefault())
      btn.addEventListener('click', async (e) => {
        e.stopPropagation()
        try { await action(e) } catch (err) { note(err?.message || '操作失败', true) }
      })
      actions.append(btn)
      return btn
    }
    choice.onchange = () => { other.hidden = true; other.value = ''; note('') }
    button('复制', async () => {
      await navigator.clipboard.writeText(selected)
      note('已复制')
    })
    const translate = button('翻译', async () => {
      if (!scope.isConnected) return dismissSelection()
      translate.disabled = choice.disabled = save.disabled = other.disabled = true
      note('正在翻译…')
      try {
        const res = await rpc({ action: 'pc:translate', dir: choice.value, segments: [text] }, 120000)
        if (!res?.ok || !res.results?.[0]) throw new Error(res?.error || '翻译失败')
        other.value = res.results[0]
        other.hidden = false
        note('')
      } finally {
        translate.disabled = choice.disabled = other.disabled = false
        save.disabled = incognito
      }
    })
    const speakBtn = button('朗读', async (e) => {
      speakBtn.disabled = true
      note('准备中…')
      try {
        const res = await rpc({ action: 'pc:speak', text, lang: choice.value.split('2')[0], slow: e.shiftKey }, 65000)
        if (!res?.ok) throw new Error(res?.error || '朗读失败')
        note('')
      } finally {
        speakBtn.disabled = false
      }
    })
    speakBtn.title = '朗读选中文字，按住 Shift 慢读'
    const save = button('收录', async () => {
      if (!other.value.trim()) {
        other.hidden = false
        note('请补充译文后再次点击「收录」')
        other.focus()
        return
      }
      const dir = choice.value
      const pair = dir.startsWith('zh2') ? { phrase: other.value, meaning: text } : { phrase: text, meaning: other.value }
      save.disabled = true
      try {
        const res = await rpc({ action: 'pc:add-phrase', dir, origin, ...pair }, 8000)
        if (!res?.ok) throw new Error(res?.error || '收录失败')
        note(res.merged ? '学习本中已有这条记录' : '已加入学习本')
      } finally { save.disabled = incognito }
    })
    save.disabled = incognito
    save.title = incognito ? '无痕模式下暂停收录' : '将选中文字和译文加入学习本'
    button('×', dismissSelection).setAttribute('aria-label', '关闭选词工具')
    bar.append(actions, other, status)
    document.body.append(bar)
    selectionBar = bar
    position()
  }

  function dismissOutside(event) {
    if (selectionBar && !selectionBar.contains(event.target)) dismissSelection()
  }
  function dismissOnKey(event) {
    if (event.key === 'Escape') dismissSelection()
    else if (!event.shiftKey && !event.metaKey && !event.ctrlKey) dismissOutside(event)
  }
  document.addEventListener('pointerdown', dismissOutside, true)
  document.addEventListener('scroll', dismissOutside, true)
  document.addEventListener('keydown', dismissOnKey, true)
  document.addEventListener('mouseup', showSelection, true)
  document.addEventListener('keyup', showSelection, true)
  window.addEventListener('resize', dismissSelection)

  const refreshAll = () => {
    mountPills()
    scanAgentMessages()
    scanUserMessages()
  }

  // MutationObserver 防抖 + 低频兜底刷新
  let scheduled = null
  const scheduleRefresh = () => {
    if (scheduled !== null) return
    scheduled = setTimeout(() => { scheduled = null; refreshAll() }, 220)
  }
  const observer = new MutationObserver(scheduleRefresh)
  if (document.body) observer.observe(document.body, { childList: true, subtree: true })

  refreshAll()
  syncBridgeState()
  let ticks = 0
  const keepalive = setInterval(() => {
    refreshAll()
    if (++ticks % 10 === 0) syncBridgeState()
  }, 1500)

  return () => {
    dismissSelection()
    document.removeEventListener('pointerdown', dismissOutside, true)
    document.removeEventListener('scroll', dismissOutside, true)
    document.removeEventListener('keydown', dismissOnKey, true)
    document.removeEventListener('mouseup', showSelection, true)
    document.removeEventListener('keyup', showSelection, true)
    window.removeEventListener('resize', dismissSelection)
    observer.disconnect()
    clearInterval(keepalive)
    if (scheduled !== null) clearTimeout(scheduled)
    document.removeEventListener('keydown', handleKeydown, true)
    document.removeEventListener('click', handleSendClick, true)
    pillSet.forEach((p) => p.remove())
    document.querySelectorAll('.pc-pill-group,.pc-pill,.pc-capsule,.pc-mirror').forEach((n) => n.remove())
    document.querySelectorAll(`[${HIDE_ATTR}]`).forEach((n) => n.removeAttribute(HIDE_ATTR))
    styleEl.remove()
  }
}
