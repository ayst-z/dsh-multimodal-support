import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createMediaConfigStore } from '../host/config-store.js'
import { createPreviewSigner } from '../host/http-util.js'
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

function fakeReq(method, url, body, headers = {}) {
  const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))
  return {
    method, url, headers: { host: '127.0.0.1:61707', ...headers },
    async *[Symbol.asyncIterator]() { if (payload) yield payload },
  }
}

const ownerPeer = { principal: { kind: 'owner' } }
const textOf = res => Buffer.concat(res.out.body).toString('utf8')

test('v2 config GET/PUT and tokenized Range media routes enforce auth, local checks, credential stripping and 206 ranges', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mm-v2-routes-'))
  const vault = new Map()
  const credService = {
    async set(ref, value) { vault.set(ref, value) },
    async resolve(ref) { return vault.has(ref) ? { value: vault.get(ref) } : undefined },
    async describe(ref) { return { configured: vault.has(ref) } },
  }
  const store = createMediaConfigStore({ directory: dir, moDirectory: path.join(dir, 'empty-mo'), credentials: () => credService })
  await store.saveV2({
    version: 2,
    providers: [{
      id: 'p1', name: 'P1', adapter: 'openai-images', baseUrl: 'https://api.example.invalid/v1',
      apiKey: 'super-secret-plaintext-key', secretId: 'AKID_super_secret_id',
      defaultHeaders: [{ name: 'X-P', value: '1' }],
      models: [{ id: 'm1', name: 'M1', kind: 'image', adapter: 'openai-images', baseUrl: 'https://api.example.invalid/v1' }],
    }],
    active: { image: { providerId: 'p1', modelId: 'm1' } },
    behavior: { outputLimit: true, proactiveRead: false },
  })
  const signer = createPreviewSigner(dir)
  const routes = new Map()
  const ctx = {
    webServer: {
      register(route) { routes.set(route.path, route); return () => routes.delete(route.path) },
      getOrigin() { return 'http://127.0.0.1:61707' },
    },
    get() { return undefined },
  }
  registerGenerationRoutes(ctx, { store, signer })
  const cfgRoute = routes.get(API_PREFIX + '/config')
  const fileRoute = routes.get(API_PREFIX + '/files')
  assert.ok(cfgRoute && fileRoute)
  assert.equal(cfgRoute.auth, 'required')
  assert.equal(fileRoute.auth, 'required')

  const noPeerRes = fakeRes()
  await cfgRoute.handler(fakeReq('GET', API_PREFIX + '/config'), noPeerRes, undefined)
  assert.equal(noPeerRes.out.status, 503)

  const getRes = fakeRes()
  await cfgRoute.handler(fakeReq('GET', API_PREFIX + '/config'), getRes, ownerPeer)
  assert.equal(getRes.out.status, 200)
  assert.ok(!textOf(getRes).includes('super-secret-plaintext-key'))
  assert.ok(!textOf(getRes).includes('AKID_super_secret_id'))
  const getBody = JSON.parse(textOf(getRes))
  assert.equal(getBody.config.version, 2)
  assert.equal(getBody.config.providers[0].models[0].id, 'm1')
  assert.equal(getBody.config.active.image.modelId, 'm1')
  assert.equal(getBody.config.providers[0].hasSecretId, true)

  const evilRes = fakeRes()
  await cfgRoute.handler(fakeReq('GET', API_PREFIX + '/config', undefined, { origin: 'http://evil.example' }), evilRes, ownerPeer)
  assert.equal(evilRes.out.status, 403)
  const viewerRes = fakeRes()
  await cfgRoute.handler(fakeReq('GET', API_PREFIX + '/config'), viewerRes, { principal: { kind: 'viewer' } })
  assert.equal(viewerRes.out.status, 403)

  const ctRes = fakeRes()
  await cfgRoute.handler(fakeReq('PUT', API_PREFIX + '/config', '{}', { 'content-type': 'text/plain' }), ctRes, ownerPeer)
  assert.equal(ctRes.out.status, 415)

  // v2 部分更新：只改 active.image.modelId 与 behavior.outputLimit，不动 providers 与已存凭据。
  const putRes = fakeRes()
  await cfgRoute.handler(fakeReq('PUT', API_PREFIX + '/config', {
    active: { image: { providerId: 'p1', modelId: 'm1' } },
    behavior: { outputLimit: false },
  }, { 'content-type': 'application/json' }), putRes, ownerPeer)
  assert.equal(putRes.out.status, 200)
  const putBody = JSON.parse(textOf(putRes))
  assert.equal(putBody.config.behavior.outputLimit, false)
  assert.equal(putBody.config.providers.length, 1)
  assert.equal(putBody.config.providers[0].keyConfigured, true)

  // 整份 v2 PUT（含新模型参数选项与请求头）。
  const fullPut = structuredClone(putBody.config)
  fullPut.providers[0].models[0].options = { quality: 'high' }
  fullPut.providers[0].models[0].headers = [{ name: 'X-Custom', value: 'v' }]
  const fullRes = fakeRes()
  await cfgRoute.handler(fakeReq('PUT', API_PREFIX + '/config', fullPut, { 'content-type': 'application/json' }), fullRes, ownerPeer)
  assert.equal(fullRes.out.status, 200)
  const afterFull = JSON.parse(textOf(fullRes)).config
  assert.deepEqual(afterFull.providers[0].models[0].options, { quality: 'high' })
  assert.ok(!textOf(fullRes).includes('super-secret-plaintext-key'))

  // Token 化文件路由 Range / 416 / 篡改 / 白名单。
  const mediaFile = path.join(dir, 'video-test.mp4')
  await writeFile(mediaFile, Buffer.from('0123456789abcdef'))
  const token = signer.sign(mediaFile)
  const okRes = fakeRes()
  await fileRoute.handler(fakeReq('GET', API_PREFIX + '/files/' + encodeURIComponent(token), undefined, { range: 'bytes=2-5' }), okRes, ownerPeer)
  assert.equal(okRes.out.status, 206)
  assert.equal(okRes.out.headers['Content-Range'], 'bytes 2-5/16')
  assert.equal(Buffer.concat(okRes.out.body).toString('utf8'), '2345')

  const badRangeRes = fakeRes()
  await fileRoute.handler(fakeReq('GET', API_PREFIX + '/files/' + encodeURIComponent(token), undefined, { range: 'bytes=99-' }), badRangeRes, ownerPeer)
  assert.equal(badRangeRes.out.status, 416)
  const tamperedRes = fakeRes()
  await fileRoute.handler(fakeReq('GET', API_PREFIX + '/files/' + token.slice(0, -2) + 'AA'), tamperedRes, ownerPeer)
  assert.equal(tamperedRes.out.status, 404)
  const txtFile = path.join(dir, 'notes.txt')
  await writeFile(txtFile, 'hello')
  const txtRes = fakeRes()
  await fileRoute.handler(fakeReq('GET', API_PREFIX + '/files/' + encodeURIComponent(signer.sign(txtFile))), txtRes, ownerPeer)
  assert.equal(txtRes.out.status, 404)
})
