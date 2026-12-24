import assert from 'node:assert/strict'
import test from 'node:test'
import { BRIDGE_MODELS_PATH, normalizeDeclaredModalities, collectBridgeModels, registerBridgeModelRoutes } from '../host/bridge-models.js'

function fakeLlm() {
  return {
    listProviders: () => [
      { id: 'opencode-go', name: 'OpenCode Go' },
      { id: 'kimi-coding', name: 'Kimi Coding' },
      { id: 'broken', name: 'Broken' },
      { id: 'slow', name: 'Slow' },
    ],
    async listModels(provider) {
      if (provider === 'broken') throw new Error('boom')
      if (provider === 'slow') return []
      if (provider === 'opencode-go') return [
        { id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', inputModalities: ['text', 'image', 'video', 'audio', 'bogus', 'video'] },
        { id: 'glm-5.3-flash' },
      ]
      return [{ id: 'k3.2-flash', name: 'K3.2 Flash', inputModalities: ['text', 'image'] }]
    },
    async resolveModelInfo(provider, model) {
      if (provider === 'opencode-go' && model === 'glm-5.3-flash') return { inputModalities: ['text', 'image', 'video'] }
      return { inputModalities: ['text'] }
    },
  }
}

test('normalizeDeclaredModalities keeps known unique modalities in order', () => {
  assert.deepEqual(normalizeDeclaredModalities(['image', 'text', 'image', 'video', 'nope', 7, 'pdf', 'audio']), ['image', 'text', 'video', 'pdf', 'audio'])
  assert.deepEqual(normalizeDeclaredModalities(undefined), [])
  assert.deepEqual(normalizeDeclaredModalities('text'), [])
})

test('collectBridgeModels reads listed modalities and falls back to resolveModelInfo; one failing provider does not break the list', async () => {
  const result = await collectBridgeModels(fakeLlm())
  assert.equal(result.unavailable, false)
  assert.deepEqual(result.warnings, ['broken'])
  assert.deepEqual(result.models, [
    { provider: 'opencode-go', providerName: 'OpenCode Go', id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', declared: ['text', 'image', 'video', 'audio'] },
    { provider: 'opencode-go', providerName: 'OpenCode Go', id: 'glm-5.3-flash', name: 'glm-5.3-flash', declared: ['text', 'image', 'video'] },
    { provider: 'kimi-coding', providerName: 'Kimi Coding', id: 'k3.2-flash', name: 'K3.2 Flash', declared: ['text', 'image'] },
  ])
})

test('collectBridgeModels reports unavailable when no llm service is present', async () => {
  assert.deepEqual(await collectBridgeModels(undefined), { models: [], unavailable: true, warnings: [] })
})

test('registerBridgeModelRoutes serves a private GET-only route returning normalized model metadata', async () => {
  const routes = []
  const llm = fakeLlm()
  const ctx = {
    webServer: { register(route) { routes.push(route); return () => {} }, getOrigin: () => 'http://127.0.0.1:5173' },
    get(name) {
      if (name === 'connection') return { admit: () => ({}) }
      if (name === 'llm') return llm
      return undefined
    },
  }
  const dispose = registerBridgeModelRoutes(ctx)
  assert.equal(typeof dispose, 'function')
  assert.equal(routes.length, 1)
  const route = routes[0]
  assert.equal(route.kind, 'exact')
  assert.equal(route.path, BRIDGE_MODELS_PATH)
  assert.equal(route.auth, 'required')
  assert.equal(BRIDGE_MODELS_PATH, '/api/dsh-multimodal-support/bridge/models')

  const call = async method => {
    let status = 0; let raw = ''
    const res = { writeHead(code) { status = code }, end(body) { raw = String(body || '') } }
    await route.handler({ method, headers: { host: '127.0.0.1:5173' }, url: BRIDGE_MODELS_PATH }, res, { principal: { kind: 'owner' } })
    return { status, body: raw ? JSON.parse(raw) : null }
  }
  const ok = await call('GET')
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.equal(ok.body.unavailable, false)
  assert.equal(ok.body.models.length, 3)
  assert.deepEqual(ok.body.models[1], { provider: 'opencode-go', providerName: 'OpenCode Go', id: 'glm-5.3-flash', name: 'glm-5.3-flash', declared: ['text', 'image', 'video'] })
  assert.equal(JSON.stringify(ok.body).includes('apiKey'), false)
  const post = await call('POST')
  assert.equal(post.status, 405)
  assert.equal(post.body.ok, false)
})
