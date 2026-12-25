// PolyCove 多语言学习本（phrases.json + 自动同步 study-notes.md）：
// 支持英语 / 西班牙语 / 日语，自动去重计数、关键词与语种筛选、凭证过滤与防公式注入 CSV 导出。
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ensurePrivateDir, findCredentialTags, writePrivateFile } from './guard.mjs'

export const STORE_ROOT = process.env.POLYCOVE_DATA_DIR || join(homedir(), '.orca', 'polycove')
export const PHRASES_FILE = join(STORE_ROOT, 'phrases.json')
export const NOTES_MD_FILE = join(STORE_ROOT, 'study-notes.md')

const MAX_PHRASES = 2000
const MAX_FIELD_LEN = 4000
const ALLOWED_LANGS = new Set(['en', 'es', 'ja'])
const ALLOWED_ORIGINS = new Set(['compose', 'message', 'studio'])

const ORIGIN_TAG = {
  compose: '对话发送',
  message: '消息译文',
  studio: '工作台'
}

export function langOfDirection(dir) {
  if (dir === 'zh2es' || dir === 'es2zh') return 'es'
  if (dir === 'zh2ja' || dir === 'ja2zh') return 'ja'
  return 'en'
}

export function stripStudyNoise(raw) {
  return String(raw ?? '')
    .replace(/!?\[[^\]\n]*\]\((?:orca-[a-z-]+|file):[^)\s]*\)/g, ' ')
    .replace(/<\/?seg\d+>/g, '')
    .replace(/\[\[#\d+\]\]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_FIELD_LEN)
}

function digestEntry(lang, phrase, meaning) {
  return createHash('sha256')
    .update(`${lang}\0${phrase.toLowerCase().replace(/\s+/g, ' ').trim()}\0${meaning.replace(/\s+/g, ' ').trim()}`)
    .digest('hex')
    .slice(0, 32)
}

function readAll() {
  try {
    const parsed = JSON.parse(readFileSync(PHRASES_FILE, 'utf8'))
    if (!Array.isArray(parsed)) return []
    return parsed.filter((row) => row && typeof row.id === 'string' && typeof row.phrase === 'string' && typeof row.meaning === 'string')
  } catch {
    return []
  }
}

function pad2(n) { return String(n).padStart(2, '0') }
function dayStamp(ts) {
  const d = new Date(Number(ts) || Date.now())
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}
function clockStamp(ts) {
  const d = new Date(Number(ts) || Date.now())
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function formatStudyMarkdown(items) {
  const doc = [
    '# PolyCove 多语言学习笔记',
    '',
    `> 共收录 ${items.length} 条表达（英语 / 西班牙语 / 日语），重复出现的句子自动累加复习次数。`,
    ''
  ]
  if (!items.length) {
    doc.push('_暂无记录，在 PolyCove 工作台或对话中翻译后会自动归档至此。_', '')
    return doc.join('\n')
  }
  const ordered = [...items].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
  let lastDay = ''
  for (const row of ordered) {
    const day = dayStamp(row.updatedAt)
    if (day !== lastDay) {
      lastDay = day
      doc.push(`## ${day}`, '')
    }
    const badge = (row.lang || 'en').toUpperCase()
    const meta = [ORIGIN_TAG[row.origin] || '翻译', clockStamp(row.updatedAt), row.hits > 1 ? `重复 ${row.hits} 次` : '', row.engineModel || '']
      .filter(Boolean)
      .join(' · ')
    doc.push(`- **[${badge}]** ${row.phrase.replace(/\r?\n/g, '\n  ')}`)
    doc.push(`  - 释义：${row.meaning.replace(/\r?\n/g, '\n  ')}`)
    doc.push(`  - *${meta}*`)
    doc.push('')
  }
  return doc.join('\n')
}

function escapeCsvCell(value) {
  let str = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`
  return `"${str.replace(/"/g, '""')}"`
}

export function formatStudyCsv(items) {
  const ordered = [...items].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
  const header = ['Language', 'Phrase', 'Meaning', 'Date', 'Source', 'Hits'].map(escapeCsvCell).join(',')
  const body = ordered.map((row) => [
    (row.lang || 'en').toUpperCase(),
    row.phrase,
    row.meaning,
    dayStamp(row.updatedAt),
    ORIGIN_TAG[row.origin] || row.origin || '',
    String(row.hits || 1)
  ].map(escapeCsvCell).join(','))
  return `\uFEFF${header}\n${body.join('\n')}\n`
}

function persist(items) {
  ensurePrivateDir(STORE_ROOT)
  writePrivateFile(PHRASES_FILE, JSON.stringify(items, null, 2))
  writePrivateFile(NOTES_MD_FILE, formatStudyMarkdown(items))
}

function isMeaningfulPhrase(phrase, lang) {
  return lang === 'ja'
    ? /[\u3040-\u30ff\u4e00-\u9fff]/.test(phrase)
    : /[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/.test(phrase)
}

export function recordPhrase({ phrase, meaning, lang, dir = 'zh2en', origin = 'studio', engineModel = '', manual = false }) {
  const safeLang = ALLOWED_LANGS.has(lang) ? lang : langOfDirection(dir)
  const cleanPhrase = stripStudyNoise(phrase)
  const cleanMeaning = stripStudyNoise(meaning)
  if (!cleanPhrase || !cleanMeaning) return { saved: false, reason: 'empty' }
  if (!isMeaningfulPhrase(cleanPhrase, safeLang) && !(manual && /^[A-Za-zÀ-ÖØ-öø-ÿ]$/.test(cleanPhrase))) return { saved: false, reason: 'invalid-phrase' }
  if (findCredentialTags(cleanPhrase).length > 0 || findCredentialTags(cleanMeaning).length > 0) {
    return { saved: false, reason: 'credential-blocked' }
  }
  const safeOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'studio'
  const safeModel = String(engineModel || '').slice(0, 80)
  const key = digestEntry(safeLang, cleanPhrase, cleanMeaning)
  const now = Date.now()
  const items = readAll()
  const found = items.find((item) => item.key === key)
  if (found) {
    // 手动重复收录不增加复习次数，也不修改原有来源。
    if (manual) return { saved: true, total: items.length, merged: true }
    found.hits = (Number(found.hits) || 1) + 1
    found.updatedAt = now
    found.origin = safeOrigin
    if (safeModel) found.engineModel = safeModel
  } else {
    items.push({
      id: `pc-${now.toString(36)}-${randomBytes(4).toString('hex')}`,
      key,
      lang: safeLang,
      phrase: cleanPhrase,
      meaning: cleanMeaning,
      dir,
      origin: safeOrigin,
      engineModel: safeModel,
      updatedAt: now,
      hits: 1
    })
  }
  items.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
  const capped = items.slice(0, MAX_PHRASES)
  persist(capped)
  return { saved: true, total: capped.length, merged: !!found }
}

export function addVocabulary({ phrase, meaning, dir, origin = 'studio' }, prefs) {
  if (prefs.incognito) return { ok: false, error: '无痕模式下无法收录到学习本' }
  if (!/^(?:zh2(?:en|es|ja)|(?:en|es|ja)2zh)$/.test(dir)) return { ok: false, error: '翻译方向无效' }
  if (typeof phrase !== 'string' || typeof meaning !== 'string' || !phrase.trim() || !meaning.trim()) {
    return { ok: false, error: '请填写外语和中文释义' }
  }
  if (phrase.length > MAX_FIELD_LEN || meaning.length > MAX_FIELD_LEN) {
    return { ok: false, error: `每栏最多 ${MAX_FIELD_LEN} 个字符，请摘录较短的内容` }
  }
  if (findCredentialTags(phrase).length || findCredentialTags(meaning).length) {
    return { ok: false, error: '内容含有疑似凭证，已阻止收录' }
  }
  const entry = recordPhrase({ phrase, meaning, dir, lang: langOfDirection(dir), origin, manual: true })
  if (!entry.saved) return { ok: false, error: '请检查外语词句和中文释义是否有效' }
  return { ok: true, merged: entry.merged }
}

export function queryPhrases({ keyword = '', lang = 'all', limit = 40 } = {}) {
  const all = readAll().sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
  const term = String(keyword || '').trim().toLowerCase()
  const targetLang = ALLOWED_LANGS.has(lang) ? lang : 'all'
  const matched = all.filter((row) => {
    if (targetLang !== 'all' && row.lang !== targetLang) return false
    if (!term) return true
    return row.phrase.toLowerCase().includes(term) || row.meaning.toLowerCase().includes(term)
  })
  const counts = { all: all.length, en: 0, es: 0, ja: 0 }
  for (const row of all) {
    if (row.lang === 'es') counts.es++
    else if (row.lang === 'ja') counts.ja++
    else counts.en++
  }
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 40))
  return {
    ok: true,
    total: all.length,
    matched: matched.length,
    counts,
    items: matched.slice(0, safeLimit).map(({ key: _k, ...rest }) => rest),
    notesPath: NOTES_MD_FILE
  }
}

export function removePhrase(id) {
  const target = String(id || '')
  if (!/^pc-[a-z0-9-]+$/i.test(target)) return { ok: false, error: '条目 ID 无效' }
  const all = readAll()
  const next = all.filter((row) => row.id !== target)
  if (next.length === all.length) return { ok: false, error: '条目不存在' }
  persist(next)
  return { ok: true, total: next.length }
}

export function wipePhrases() {
  const removed = readAll().length
  try { if (existsSync(PHRASES_FILE)) rmSync(PHRASES_FILE, { force: true }) } catch {}
  try { if (existsSync(NOTES_MD_FILE)) rmSync(NOTES_MD_FILE, { force: true }) } catch {}
  return { ok: true, removed }
}

export function exportPhrases(format = 'md', { drive = false } = {}) {
  const all = readAll()
  if (drive && all.some((row) => findCredentialTags(row.phrase).length || findCredentialTags(row.meaning).length)) {
    return { ok: false, error: '学习本中含疑似凭证，已阻止上传。请先检查并移除相关记录。' }
  }
  if (format === 'csv') {
    return {
      ok: true,
      suggestedName: 'polycove-study-notes.csv',
      mimeType: 'text/csv;charset=utf-8',
      content: formatStudyCsv(all),
      count: all.length
    }
  }
  return {
    ok: true,
    suggestedName: 'polycove-study-notes.md',
    mimeType: 'text/markdown;charset=utf-8',
    content: formatStudyMarkdown(all),
    count: all.length
  }
}

export function countPhrases() {
  return readAll().length
}
