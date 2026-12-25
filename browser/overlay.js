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
    if (hanCount >= 4 && hanCount >= latinCount * 0.1) return 'zh'
    if (latinCount >= 6 && (SPANISH_MARK.test(sample) || (targetLang === 'es' && latinCount >= 8))) return 'es'
    return latinCount >= 12 ? 'en' : null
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

  const syncBridgeState = () => rpc({ action: 'pc:state' }, 8000).then((res) => {
    if (!res?.ok) return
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
.pc-pill {
  -webkit-app-region: no-drag;
  display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 10px;
  margin: 0 3px; border-radius: 999px; cursor: pointer; white-space: nowrap;
  border: 1px solid color-mix(in srgb, var(--border, #d0d7de) 75%, transparent);
  background: color-mix(in srgb, var(--background, #fff) 80%, transparent);
  backdrop-filter: blur(8px);
  font: 550 11px/1 system-ui, -apple-system, sans-serif;
  color: var(--muted-foreground, #64748b); opacity: .72;
  transition: opacity .15s, border-color .15s, color .15s, background .15s;
}
.pc-pill:hover { opacity: 1; background: color-mix(in srgb, var(--accent, #e2e8f0) 65%, transparent); }
.pc-pill[data-active="1"][data-lang="en"] { opacity: 1; color: #0f766e; border-color: #14b8a666; background: #14b8a614; }
.pc-pill[data-active="1"][data-lang="es"] { opacity: 1; color: #b45309; border-color: #f59e0b66; background: #f59e0b14; }
.pc-pill[data-active="1"][data-lang="ja"] { opacity: 1; color: #4338ca; border-color: #6366f166; background: #6366f114; }
.pc-pill[data-phase="working"] { opacity: 1; animation: pc-pulse 1s ease-in-out infinite; }
.pc-pill[data-phase="failed"] { opacity: 1; color: #dc2626; border-color: #ef444466; background: #ef444412; }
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
  all: unset; cursor: pointer; padding: 0 7px; height: 14px; border-radius: 999px;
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

  function refreshPill(pill) {
    const activeToast = toast && toast.expiresAt > Date.now() ? toast : null
    const phase = sending ? 'working' : activeToast?.level === 'error' ? 'failed' : ''
    const isLocal = engineId === 'ollama'
    const tag = BADGE_LABEL[targetLang] || 'EN'
    const label = sending ? '转换中…' : activeToast ? activeToast.text : ready ? `PC ${tag}${isLocal ? '·本机' : ''}` : `PC ${tag}（缺Key）`
    const chatId = pill.dataset.chatId || ''
    const on = Boolean(chatId && activeChats[chatId] === true)
    pill.dataset.active = on ? '1' : '0'
    pill.dataset.lang = targetLang
    pill.dataset.phase = phase
    if (pill.textContent !== label) pill.textContent = label
    pill.title = activeToast?.detail || (!ready
      ? '请在 PolyCove 面板填写 API Key，或切换为免 Key 本地 Ollama'
      : on
        ? `PolyCove（${engineId}）：发送前自动译为${LANG_NAME[targetLang]}，按 ${MOD_KEY}+回车发送原文`
        : `PolyCove（${engineId}）：点击开启本对话自动翻译（目标：${LANG_NAME[targetLang]}）`)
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
      let pill = shell.querySelector('.pc-pill')
      if (!pill) {
        pill = document.createElement('button')
        pill.type = 'button'
        pill.className = 'pc-pill'
        pill.addEventListener('pointerdown', (e) => e.stopPropagation())
        pill.addEventListener('click', (e) => {
          e.preventDefault()
          e.stopPropagation()
          if (sending) return
          const chatId = pill.dataset.chatId
          if (!validKey(chatId)) return
          flipChatFlag(chatId, !(activeChats[chatId] === true)).then(() => pillSet.forEach(refreshPill))
          toast = null
          pillSet.forEach(refreshPill)
        })
        pillSet.add(pill)
      }
      pill.dataset.chatId = findChatId(editor) || ''
      const permBtn = shell.querySelector('button[aria-label^="权限"],button[aria-label^="Permission"]')
      const anchor = permBtn?.parentElement && permBtn.parentElement !== shell ? permBtn.parentElement : attachBtn
      if (pill.previousElementSibling !== anchor) anchor.after(pill)
      refreshPill(pill)
    }
    for (const p of pillSet) if (!p.isConnected) pillSet.delete(p)
  }

  function hasOpenAutocomplete(editor) {
    if (editor.getAttribute('aria-expanded') === 'true') return true
    return [...document.querySelectorAll('[role="option"]')].some((node) => /-option-\d+$/.test(node.id) && node.getBoundingClientRect().width > 0)
  }

  // ---- 文档段落与 [[#n]] 编解码 ----
  const isBareText = (node) => node.type === 'text' && !(node.marks && node.marks.length)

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
          if (isBareText(child)) text += child.text
          else { text += `[[#${kept.length}]]`; kept.push(child) }
        }
        if (shouldInterceptInput(text)) segments.push({ trail, text, kept })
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
    const appendText = (s) => { if (s) out.push({ type: 'text', text: s }) }
    while ((hit = matcher.exec(translated))) {
      appendText(translated.slice(cursor, hit.index))
      const idx = Number(hit[1])
      if (!kept[idx] || used.has(idx)) throw new Error('译文占位符 [[#n]] 不匹配')
      used.add(idx)
      out.push(kept[idx])
      cursor = matcher.lastIndex
    }
    appendText(translated.slice(cursor))
    if (used.size !== kept.length) throw new Error('译文遗漏了内联附件或引用')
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

  function syncMirrorVisibility(blocks, record) {
    const valid = blocks.filter(Boolean)
    if (!valid.length) return
    const showAlt = Boolean(record && record.selected !== record.origin && (record.plain !== null || record.segments !== null))
    const hasMirror = (el) => el.nextElementSibling?.classList.contains('pc-mirror')
    if (showAlt && !valid.every(hasMirror)) {
      valid.forEach((el) => { if (hasMirror(el)) el.nextElementSibling.remove() })
      if (record.plain !== null) {
        const last = valid[valid.length - 1]
        const box = document.createElement('div')
        box.className = `${last.className} pc-mirror`
        const inner = document.createElement('div')
        inner.className = 'pc-plain'
        inner.textContent = record.plain
        box.append(inner)
        valid.slice(0, -1).forEach((el) => el.after(Object.assign(document.createElement('div'), { className: 'pc-mirror' })))
        last.after(box)
      } else {
        let offset = 0
        for (const el of valid) {
          const built = cloneWithTranslations(el, record.segments, offset)
          if (!built) { record.segments = null; record.selected = record.origin; break }
          offset = built.nextOffset
          el.after(built.cloned)
        }
      }
    }
    const active = Boolean(record && record.selected !== record.origin && (record.plain !== null || record.segments !== null))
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
    let text = ''
    let lang = record.origin === 'zh' ? targetLang : record.origin
    if (record.origin !== 'zh') {
      text = blocks.map((b) => b.innerText || b.textContent || '').join('\n').trim()
    } else if (Array.isArray(record.segments) && record.segments.length) {
      text = record.segments.join('\n').trim()
      lang = targetLang
    } else {
      text = blocks.map((b) => b.innerText || b.textContent || '').join('\n').trim()
      lang = 'en'
    }
    if (text) rpc({ action: 'pc:speak', text, lang, slow: Boolean(slow) }, 10000).catch(() => {})
  }

  async function switchMessageLang(msgEl, capsule, key, nextLang, isUser) {
    const record = messageCache.get(key)
    if (!record || record.loading) return
    if (nextLang !== record.origin && record.plain === null && record.segments === null) {
      const blocks = isUser ? [getUserTextBlock(msgEl)].filter(Boolean) : getAgentBlocks(msgEl)
      if (!blocks.length) return
      const fullText = blocks.map((b) => b.innerText || '').join('\n\n').trim()
      record.loading = true
      capsule.dataset.phase = 'working'
      try {
        if (isUser) {
          const hit = await rpc({ action: 'pc:lookup-origin', phrase: fullText })
          if (hit?.ok && hit.zh) record.plain = hit.zh
        }
        if (record.plain === null) {
          const segs = blocks.flatMap((b) => collectInlineRuns(b.cloneNode(true)).map((r) => serializeRun(r, [])))
          if (!segs.length) throw new Error('无可用文本段落')
          const foreignLang = record.origin === 'zh' ? targetLang : record.origin
          const direction = record.origin === 'zh' ? dirToLang(targetLang) : dirFromLang(record.origin)
          const res = await rpc({ action: 'pc:translate', dir: direction, segments: segs }, 120000)
          if (!res?.ok) throw new Error(res?.error || '翻译失败')
          record.segments = res.results
          const translated = res.results.join('\n').trim()
          const phrase = record.origin === 'zh' ? translated : fullText
          const meaning = record.origin === 'zh' ? fullText : translated
          if (phrase && meaning) {
            rpc({ action: 'pc:record-phrase', phrase, meaning, lang: foreignLang, dir: direction }, 8000).catch(() => {})
          }
        }
        capsule.dataset.phase = ''
        capsule.title = ''
      } catch (err) {
        capsule.dataset.phase = 'failed'
        capsule.title = `翻译失败：${err?.message || err}（点击重试）`
        return
      } finally {
        record.loading = false
      }
    }
    record.selected = nextLang
    highlightCapsule(capsule, record)
    if (msgEl.isConnected) syncMirrorVisibility(isUser ? [getUserTextBlock(msgEl)] : getAgentBlocks(msgEl), record)
  }

  function createCapsule(foreignLang, onPick, onSpeak) {
    const cap = document.createElement('div')
    cap.className = 'pc-capsule'
    for (const [lang, label] of [[foreignLang, BADGE_LABEL[foreignLang] || 'EN'], ['zh', 'ZH']]) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.dataset.lang = lang
      btn.textContent = label
      cap.append(btn)
    }
    const audioBtn = document.createElement('button')
    audioBtn.type = 'button'
    audioBtn.dataset.lang = 'speak'
    audioBtn.textContent = '读'
    audioBtn.title = '按设定倍速朗读（按住 Shift 用 0.75x 慢速）'
    cap.append(audioBtn)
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
      if (!messageCache.has(key)) messageCache.set(key, { selected: origin, origin, plain: null, segments: null })
      const record = messageCache.get(key)
      const foreign = record.origin === 'zh' ? targetLang : (record.origin || 'en')
      if (!capsule || capsule.dataset.key !== key || capsule.dataset.foreign !== foreign) {
        capsule?.remove()
        capsule = createCapsule(foreign, (lang) => switchMessageLang(msgEl, capsule, key, lang, false), (slow) => speakFromMsg(msgEl, false, record, slow))
        capsule.dataset.key = key
        capsule.dataset.foreign = foreign
        msgEl.append(capsule)
        highlightCapsule(capsule, record)
      }
      syncMirrorVisibility(blocks, record)
      const live = isAgentStreaming(msgEl)
      capsule.querySelectorAll('button').forEach((btn) => {
        const disabled = live && btn.dataset.lang !== record.origin
        if (btn.disabled !== disabled) {
          btn.disabled = disabled
          btn.title = disabled ? '正在生成中，完成后可用' : (btn.dataset.lang === 'speak' ? '按设定倍速朗读（Shift 慢速）' : '')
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
      if (!bubble || !textEl || key === 'u:' || (!messageCache.has(key) && (!origin || origin === 'zh'))) {
        capsule?.remove()
        continue
      }
      if (!messageCache.has(key)) messageCache.set(key, { selected: origin, origin, plain: null, segments: null })
      const record = messageCache.get(key)
      const foreign = record.origin === 'zh' ? targetLang : (record.origin || 'en')
      if (!capsule || capsule.dataset.key !== key || capsule.dataset.foreign !== foreign) {
        capsule?.remove()
        capsule = createCapsule(foreign, (lang) => switchMessageLang(msgEl, capsule, key, lang, true), (slow) => speakFromMsg(msgEl, true, record, slow))
        capsule.dataset.key = key
        capsule.dataset.foreign = foreign
        msgEl.append(capsule)
        highlightCapsule(capsule, record)
      }
      syncMirrorVisibility([textEl], record)
      capsule.style.top = `${bubble.offsetTop - 21}px`
      capsule.style.right = `${Math.max(0, msgEl.clientWidth - (bubble.offsetLeft + bubble.offsetWidth))}px`
    }
  }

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
    observer.disconnect()
    clearInterval(keepalive)
    if (scheduled !== null) clearTimeout(scheduled)
    document.removeEventListener('keydown', handleKeydown, true)
    document.removeEventListener('click', handleSendClick, true)
    pillSet.forEach((p) => p.remove())
    document.querySelectorAll('.pc-pill,.pc-capsule,.pc-mirror').forEach((n) => n.remove())
    document.querySelectorAll(`[${HIDE_ATTR}]`).forEach((n) => n.removeAttribute(HIDE_ATTR))
    styleEl.remove()
  }
}
