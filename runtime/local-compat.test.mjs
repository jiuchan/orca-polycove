import test from 'node:test'
import assert from 'node:assert/strict'
import { assertSafeEndpoint } from './guard.mjs'
import { engineRequiresKey, probeOllamaModels } from './translator.mjs'
import { createServer } from 'node:http'
test('local OpenAI endpoints use the local server without a dummy API key', () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    const url = `http://${host}:11442/v1`
    assert.equal(assertSafeEndpoint(url, 'openai'), url)
    assert.equal(engineRequiresKey('openai', url), false)
  }
})
test('cloud authentication and transport guards remain enforced', () => {
  for (const url of ['http://example.com/v1', 'http://192.168.1.2/v1', 'http://127.0.0.1.evil.example/v1', 'http://user:pass@localhost/v1']) {
    assert.throws(() => assertSafeEndpoint(url, 'openai'))
    assert.equal(engineRequiresKey('openai', url), true)
  }
  assert.equal(engineRequiresKey('openai', 'https://api.deepseek.com'), true)
  assert.throws(() => assertSafeEndpoint('http://localhost:11442/v1', 'anthropic'))
})
test('scanning OpenAI-compatible endpoints calls /v1/models rather than /v1/api/tags', async () => {
  const paths = []
  const server = createServer((req, res) => {
    paths.push(req.url)
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/v1/models') res.end(JSON.stringify({ data: [{ id: 'Qwen3.5-9B' }] }))
    else { res.statusCode = 404; res.end('{}') }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const models = await probeOllamaModels(`http://127.0.0.1:${server.address().port}/v1`)
    assert.equal(models[0].name, 'Qwen3.5-9B')
    assert.deepEqual(paths, ['/v1/models'])
  } finally { await new Promise(resolve => server.close(resolve)) }
})
