import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { registerGenerationRoutes, API_PREFIX } from '../host/routes.js'

function fakeRes() {
  const stream = new PassThrough()
  const out = { status: 0, headers: {}, body: [] }
  stream.on('data', chunk => out.body.push(Buffer.from(chunk)))
  stream.writeHead = (status, headers) => { out.status = status; out.headers = headers || {}; stream.headersSent = true }
  stream.end = (data) => { if (data !== undefined) stream.write(data); PassThrough.prototype.end.call(stream); return stream }
  stream.out = out
  return stream
}
function fakeReq(method, url) {
  return { method, url, headers: { host: '127.0.0.1:61707' }, async *[Symbol.asyncIterator]() {} }
}
const ownerPeer = { principal: { kind: 'owner' } }
const jsonOf = res => JSON.parse(Buffer.concat(res.out.body).toString('utf8'))
function makeCtx(routes) {
  return {
    webServer: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path) }, getOrigin() { return 'http://127.0.0.1:61707' } },
    get() { return undefined },
  }
}

test('confirmations route serves structured payloads to the owner only, 404 for unknown ids, 405 for writes', async () => {
  const routes = new Map()
  const confirmations = new Map()
  const payload = { id: 'confirm-generation-abc', toolName: 'image_generate', count: 2, tasks: [{ index: 1, prompt: '猫 A' }, { index: 2, prompt: '猫 B' }], pricing: { configured: false, textZh: '未配置价目表', textEn: 'No price list configured' }, timeoutSeconds: 120, preferences: { aspect: '3:4' } }
  confirmations.set(payload.id, payload)
  const dispose = registerGenerationRoutes(makeCtx(routes), { store: { async publicView() { return {} } }, signer: { verify() { return '' } }, confirmations })
  const route = routes.get(API_PREFIX + '/confirmations')
  try {
    assert.ok(route, 'confirmations prefix route registered')
    assert.equal(route.auth, 'required')
    const ok = fakeRes()
    await route.handler(fakeReq('GET', API_PREFIX + '/confirmations/' + payload.id), ok, ownerPeer)
    assert.equal(ok.out.status, 200)
    const body = jsonOf(ok)
    assert.equal(body.ok, true)
    assert.equal(body.confirmation.id, payload.id)
    assert.equal(body.confirmation.count, 2)
    assert.equal(body.confirmation.tasks[1].prompt, '猫 B')
    assert.equal(body.confirmation.preferences.aspect, '3:4')
    assert.ok(!JSON.stringify(body).includes('apiKey'), 'payload never carries credentials')

    const missing = fakeRes()
    await route.handler(fakeReq('GET', API_PREFIX + '/confirmations/confirm-generation-nope'), missing, ownerPeer)
    assert.equal(missing.out.status, 404)
    assert.equal(jsonOf(missing).ok, false)

    const post = fakeRes()
    await route.handler(fakeReq('POST', API_PREFIX + '/confirmations/' + payload.id), post, ownerPeer)
    assert.equal(post.out.status, 405)

    // Non-owner peer is rejected by the private route auth guard.
    const stranger = fakeRes()
    await route.handler(fakeReq('GET', API_PREFIX + '/confirmations/' + payload.id), stranger, { principal: { kind: 'user', id: 'other' } })
    assert.ok(stranger.out.status === 401 || stranger.out.status === 403, 'non-owner rejected: ' + stranger.out.status)
  } finally { dispose() }
})
