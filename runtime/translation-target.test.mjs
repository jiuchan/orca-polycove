import test from 'node:test'
import assert from 'node:assert/strict'
import { isUntranslatedProse, runTranslation, loadPrefs } from './translator.mjs'
import { createServer } from 'node:http'

test('live local model translates the previously failing version announcement into Chinese', { skip: process.env.POLYCOVE_LIVE_TRANSLATION !== '1' }, async (t) => {
  const prefs = loadPrefs()
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(prefs.endpoint).hostname)) return t.skip('Local endpoint required')
  const source = ['Fixed in <seg0>1.0.7</seg0>, installed and pushed.', 'The model had returned unchanged English and cached it as Chinese. The plugin now retries that case and shows an error if it still fails.', 'Verified: clicking <seg0>ZH</seg0> on the affected output now displays Chinese.']
  const result = await runTranslation({ ...prefs, incognito: true }, '', 'en2zh', source)
  assert.equal(result.results.length, source.length)
  for (const line of result.results) assert.match(line, /[\u3400-\u9fff]/)
})

test('Chinese targets detect echoed English prose without rejecting identifiers, code, or Chinese output', () => {
  const source = 'Five competing bridge processes caused the flashing.'
  assert.equal(isUntranslatedProse(source, source, 'en2zh'), true)
  assert.equal(isUntranslatedProse(source, '五个桥接进程导致闪烁。', 'en2zh'), false)
  assert.equal(isUntranslatedProse('<seg0>Fix pushed to GitHub</seg0>.', '<seg0>Fix pushed to GitHub</seg0>.', 'en2zh'), true)
  for (const code of ['IndexTTS', 'API token', 'const value = someFunction(argument);', 'https://example.com/the/is/are']) {
    assert.equal(isUntranslatedProse(code, code, 'en2zh'), false)
  }
  assert.equal(isUntranslatedProse(source, source, 'zh2en'), false)
})

test('an echoed Chinese translation is retried and persistent echoes are rejected', async () => {
  for (const recover of [true, false]) {
    let calls = 0
    const text = 'The original output remains unchanged after selecting Chinese.'
    const server = createServer(async (req, res) => {
      let body = ''; for await (const chunk of req) body += chunk
      const payload = JSON.parse(body)
      calls++
      const inputs = JSON.parse(payload.messages[1].content).inputs
      const results = recover && calls > 1 ? inputs.map(() => '选择中文后，原始输出没有变化。') : inputs
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results }) } }] }))
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const promise = runTranslation({ engine: 'openai', endpoint: `http://127.0.0.1:${server.address().port}/v1`, model: 'test', incognito: true }, '', 'en2zh', [text])
      if (recover) assert.match((await promise).results[0], /中文/)
      else await assert.rejects(promise, /未翻译的原文/)
      assert.equal(calls, 2)
    } finally { await new Promise(resolve => server.close(resolve)) }
  }
})
