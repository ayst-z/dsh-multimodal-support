import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { registerGenerationRoutes, API_PREFIX } from '../host/routes.js'
import { createPricingStore, PRICE_UNITS } from '../host/pricing.js'

function fakeRes() {
  const stream = new PassThrough()
  const out = { status: 0, headers: {}, body: [] }
  stream.on('data', chunk => out.body.push(Buffer.from(chunk)))
  stream.writeHead = (status, headers) => { out.status = status; out.headers = headers || {}; stream.headersSent = true }
  stream.end = (data) => { if (data !== undefined) stream.write(data); PassThrough.prototype.end.call(stream); return stream }
  stream.out = out
  return stream
}
function fakeReq(method, url, body, headers = {}) {
  const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))
  return {
    method, url, headers: { host: '127.0.0.1:61707', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    async *[Symbol.asyncIterator]() { if (payload) yield payload },
  }
}
const ownerPeer = { principal: { kind: 'owner' } }
const textOf = res => Buffer.concat(res.out.body).toString('utf8')
const jsonOf = res => JSON.parse(textOf(res))

function makeCtx(routes) {
  return {
    webServer: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path) }, getOrigin() { return 'http://127.0.0.1:61707' } },
    get() { return undefined },
  }
}

test('pricing/usage routes with REAL pricing store: default empty + PRICE_UNITS map, PUT prices & dedup/default currency, validation 400, usage summary, 405/auth, missing pricing tolerance', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mm-pricing-routes-'))
  const pricing = createPricingStore({ directory: dir })
  const routes = new Map()
  const dispose = registerGenerationRoutes(makeCtx(routes), { store: { async publicView() { return {} } }, signer: { verify() { return '' } }, pricing })
  const pricingRoute = routes.get(API_PREFIX + '/pricing')
  const usageRoute = routes.get(API_PREFIX + '/usage')
  try {
    assert.ok(pricingRoute && usageRoute)
    assert.equal(pricingRoute.auth, 'required')

    // Default GET empty + exact PRICE_UNITS map from host/pricing.js
    const g1 = fakeRes()
    await pricingRoute.handler(fakeReq('GET', API_PREFIX + '/pricing'), g1, ownerPeer)
    assert.equal(g1.out.status, 200)
    const b1 = jsonOf(g1)
    assert.equal(b1.ok, true)
    assert.deepEqual(Array.from(b1.prices), [])
    assert.equal(b1.units.image.zh, '张')
    assert.equal(b1.units['1k_chars'].zh, '千字符')

    // PUT valid prices (second omits currency -> default CNY) and read back + disk shape
    const pRows = [
      { providerId: 'mm', modelId: 'img1', unit: 'image', price: 0.3, currency: 'CNY' },
      { providerId: 'mm', modelId: 'img1', unit: 'image', price: 0.25, currency: 'CNY' }, // duplicate provider+model -> last wins
      { providerId: 'mimo', modelId: 'spk', unit: 'second', price: 0.02 },
    ]
    const p1 = fakeRes()
    await pricingRoute.handler(fakeReq('PUT', API_PREFIX + '/pricing', { prices: pRows }), p1, ownerPeer)
    assert.equal(p1.out.status, 200)
    const pb = jsonOf(p1)
    assert.equal(pb.ok, true)
    assert.equal(pb.prices.length, 2, 'dedup by providerId+modelId keeps last')
    assert.equal(pb.prices[0].price, 0.25)
    assert.equal(pb.prices[1].currency, 'CNY')
    const disk = JSON.parse(await readFile(path.join(dir, 'pricing.json'), 'utf8'))
    assert.equal(disk.version, 1)
    assert.equal(disk.prices.length, 2)

    // Validation errors -> 400 with readable message and no stack
    const badUnit = fakeRes()
    await pricingRoute.handler(fakeReq('PUT', API_PREFIX + '/pricing', { prices: [{ providerId: 'mm', modelId: 'x', unit: 'bogus', price: 1 }] }), badUnit, ownerPeer)
    assert.equal(badUnit.out.status, 400)
    assert.equal(jsonOf(badUnit).ok, false)
    assert.ok(typeof jsonOf(badUnit).error === 'string' && jsonOf(badUnit).error.length > 0)
    assert.ok(!textOf(badUnit).includes('at '), 'no stack trace in 400 response')
    const badPrice = fakeRes()
    await pricingRoute.handler(fakeReq('PUT', API_PREFIX + '/pricing', { prices: [{ providerId: 'mm', modelId: 'x', unit: 'image', price: -1 }] }), badPrice, ownerPeer)
    assert.equal(badPrice.out.status, 400)
    const badShape = fakeRes()
    await pricingRoute.handler(fakeReq('PUT', API_PREFIX + '/pricing', { prices: 'nope' }), badShape, ownerPeer)
    assert.equal(badShape.out.status, 400)

    // Record usage in real store -> GET /usage summary
    await pricing.recordUsage({ toolName: 'image_generate', args: { output_count: 1 }, providerId: 'mm', modelId: 'img1', status: 'completed' })
    const u1 = fakeRes()
    await usageRoute.handler(fakeReq('GET', API_PREFIX + '/usage'), u1, ownerPeer)
    assert.equal(u1.out.status, 200)
    const ub = jsonOf(u1)
    assert.equal(ub.ok, true)
    assert.equal(ub.summary.today.count, 1)
    assert.equal(ub.summary.today.cost, 0.25)
    assert.equal(ub.summary.byModel[0].modelId, 'img1')

    // 405s
    const postP = fakeRes()
    await pricingRoute.handler(fakeReq('POST', API_PREFIX + '/pricing', { prices: [] }), postP, ownerPeer)
    assert.equal(postP.out.status, 405)
    const delU = fakeRes()
    await usageRoute.handler(fakeReq('DELETE', API_PREFIX + '/usage'), delU, ownerPeer)
    assert.equal(delU.out.status, 405)

    // Auth rejection and cross-origin 403
    const noPeer = fakeRes()
    await pricingRoute.handler(fakeReq('GET', API_PREFIX + '/pricing'), noPeer)
    assert.ok(noPeer.out.status === 401 || noPeer.out.status === 403 || noPeer.out.status === 503)
    const evil = fakeRes()
    await pricingRoute.handler(fakeReq('GET', API_PREFIX + '/pricing', undefined, { origin: 'http://evil.example' }), evil, ownerPeer)
    assert.equal(evil.out.status, 403)
  } finally { dispose(); pricing.dispose?.() }

  // Missing pricing parameter tolerance (legacy callers)
  const routes2 = new Map()
  const dispose2 = registerGenerationRoutes(makeCtx(routes2), { store: { async publicView() { return {} } }, signer: { verify() { return '' } } })
  try {
    const pr2 = routes2.get(API_PREFIX + '/pricing'), ur2 = routes2.get(API_PREFIX + '/usage')
    const g2 = fakeRes()
    await pr2.handler(fakeReq('GET', API_PREFIX + '/pricing'), g2, ownerPeer)
    assert.equal(g2.out.status, 200)
    assert.deepEqual(Array.from(jsonOf(g2).prices), [])
    assert.ok(jsonOf(g2).units && jsonOf(g2).units.image)
    const putMissing = fakeRes()
    await pr2.handler(fakeReq('PUT', API_PREFIX + '/pricing', { prices: [] }), putMissing, ownerPeer)
    assert.ok(putMissing.out.status === 503 || putMissing.out.status === 400)
    const uMissing = fakeRes()
    await ur2.handler(fakeReq('GET', API_PREFIX + '/usage'), uMissing, ownerPeer)
    assert.equal(uMissing.out.status, 200)
    assert.equal(jsonOf(uMissing).summary.today.count, 0)
    assert.deepEqual(Array.from(jsonOf(uMissing).summary.byModel), [])
  } finally { dispose2() }
  await rm(dir, { recursive: true, force: true })
})
