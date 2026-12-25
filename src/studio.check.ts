import { defineCheck } from 'orca/testing'

export default defineCheck({
  workbench: {
    storage: { overlayEnabled: false }
  },
  compact: {
    storage: {
      overlayEnabled: false,
      prefs: {
        engine: 'ollama',
        endpoint: 'http://127.0.0.1:11434',
        model: 'qwen3.5:9b-q4_K_M',
        timeoutSec: 45,
        incognito: false,
        guardSecrets: true,
        ollamaKeepAlive: '10m',
        cacheLimit: 500,
        anthropicVersion: '2023-06-01',
        targetLang: 'ja',
        autoSaveNotes: true,
        voiceEn: 'Samantha',
        voiceEs: 'Mónica',
        voiceJa: 'Kyoko',
        speechRate: 180,
        layoutMode: 'compact'
      }
    }
  },
  review: {
    storage: {
      overlayEnabled: false,
      prefs: {
        engine: 'ollama',
        endpoint: 'http://127.0.0.1:11434',
        model: 'qwen3.5:9b-q4_K_M',
        timeoutSec: 45,
        incognito: false,
        guardSecrets: true,
        ollamaKeepAlive: '10m',
        cacheLimit: 500,
        anthropicVersion: '2023-06-01',
        targetLang: 'es',
        autoSaveNotes: true,
        voiceEn: 'Samantha',
        voiceEs: 'Mónica',
        voiceJa: 'Kyoko',
        speechRate: 180,
        layoutMode: 'review'
      }
    }
  }
})
