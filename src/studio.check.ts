import { defineCheck } from 'orca/testing'
import type { PhraseQueryResult } from './contracts'

const empty = {
  ok: true,
  total: 0,
  matched: 0,
  counts: { all: 0, en: 0, es: 0, ja: 0 },
  items: [],
  notesPath: '~/.orca/polycove/study-notes.md'
}

const reviewItems: PhraseQueryResult = {
  ...empty,
  total: 1,
  matched: 1,
  counts: { all: 1, en: 0, es: 1, ja: 0 },
  items: [{
    id: 'example', lang: 'es', phrase: '¿Nos vemos mañana?', meaning: '明天见吗？',
    dir: 'zh2es', origin: 'studio', engineModel: 'ollama', updatedAt: 1767204000000, hits: 2
  }]
}

const emptyRequests = { 'pc.phrasesQuery': () => empty }
const reviewStorage = { overlayEnabled: false, prefs: { layoutMode: 'review', targetLang: 'es' } }

export default defineCheck({
  workbench: { storage: { overlayEnabled: false }, requests: emptyRequests },
  compact: {
    storage: { overlayEnabled: false, prefs: { layoutMode: 'compact', targetLang: 'ja', speechRate: 225 } },
    requests: emptyRequests
  },
  review: {
    storage: reviewStorage,
    requests: { 'pc.phrasesQuery': () => reviewItems },
    theme: 'dark'
  },
  reviewEmpty: { storage: reviewStorage, requests: emptyRequests }
})
