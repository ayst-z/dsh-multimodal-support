import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { applyGeneration } from '../host/generation.js'

const TINY_PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake-png-body')])
const MP3_BYTES = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]), Buffer.from('fake-mp3-audio-payload')])
const MP4_BYTES = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom', 'ascii'), Buffer.from([0, 0, 0, 0]),
  Buffer.from('isommp42', 'ascii'), Buffer.from('fake-mp4-video'),
])

function makeRes() {
  const stream = new PassThrough()
  const out = { status: 0, headers: {}, body: [] }
  stream.on('data', c => out.body.push(Buffer.from(c)))
  stream.writeHead = (s, h) => { out.status = s; out.headers = h || {}; stream.headersSent = true }
  stream.end = (d) => { if (d !== undefined) stream.write(d); PassThrough.prototype.end.call(stream); return stream }
  stream.out = out
  return stream
}

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } })
}

test('real image and MiniMax audio/video engines run end-to-end through own tools with stubbed fetch and serve presentationMeta URLs', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mm-e2e-real-'))
  const moHome = path.join(root, 'mo-home')
  await mkdir(path.join(moHome, 'mo-image'), { recursive: true })
  await mkdir(path.join(moHome, 'mo-anything'), { recursive: true })
  await writeFile(path.join(moHome, 'mo-image', 'config.json'), JSON.stringify({
    version: 1,
    providers: [{ id: 'minimax-cn', name: 'MiniMax 中国', baseUrl: 'https://api.minimax.cn/v1', apiKeyEnv: 'REF_IMG', protocol: 'openai-images', adapter: 'openai-images', presetId: 'minimax-cn', models: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'] }],
    active: { providerId: 'minimax-cn', model: 'MiniMax-H3-Image' },
    defaults: { quality: 'high', auto: true, width: 1024, height: 1024, outputLimit: true, promptOptimization: true, promptPresets: { image: [], audio: [], video: [] } },
  }))
  await writeFile(path.join(moHome, 'mo-anything', 'config.json'), JSON.stringify({
    version: 1,
    audio: {
      providers: [{ id: 'minimax-speech', protocol: 'minimax-speech', baseUrl: 'https://api.minimax.cn/v1', models: ['speech-2.8-hd', 'speech-2.8-turbo'], keyRef: 'REF_SP' }],
      active: { providerId: 'minimax-speech', model: 'auto' }, outputLimit: true,
    },
    video: {
      providers: [{ id: 'minimax-video', protocol: 'minimax-video', baseUrl: 'https://api.minimax.cn', models: ['MiniMax-H3'], keyRef: 'REF_VD' }],
      active: { providerId: 'minimax-video', model: 'auto' }, outputLimit: true,
    },
  }))

  const httpCalls = []
  const fakeFetch = async (url, init = {}) => {
    const u = String(url)
    const method = String(init.method || 'GET').toUpperCase()
    httpCalls.push({ url: u, method, headers: init.headers || {}, body: init.body })
    if (u.includes('/t2a_v2')) {
      return jsonResponse({ data: { audio: MP3_BYTES.toString('hex') }, extra_info: { audio_length: 1500 }, base_resp: { status_code: 0, status_msg: 'success' } })
    }
    if (u.endsWith('/v2/video_generation') && method === 'POST') {
      return jsonResponse({ task_id: 'task_e2e_1', base_resp: { status_code: 0, status_msg: 'success' } })
    }
    if (u.includes('/v2/query/video_generation/')) {
      return jsonResponse({ task: { id: 'task_e2e_1', status: 'succeeded', content: { url: 'https://cdn.example.net/e2e/out.mp4' } }, base_resp: { status_code: 0 } })
    }
    if (u === 'https://cdn.example.net/e2e/out.mp4') {
      return new Response(MP4_BYTES, { status: 200, headers: { 'content-type': 'video/mp4' } })
    }
    if (u.includes('minimax.cn') && method === 'POST') {
      return jsonResponse({ data: [{ b64_json: TINY_PNG.toString('base64') }] })
    }
    throw new Error('Unexpected network call in test: ' + method + ' ' + u)
  }

  const tools = new Map()
  const routes = []
  const ctx = {
    logger: { info() {}, warn() {} },
    tools: { register(t) { tools.set(t.name, t); return () => tools.delete(t.name) } },
    effect(fn) { const d = fn(); return () => { try { d?.() } catch {} } },
    on() {},
    get(name) {
      if (name === 'credentials') return { async resolve() { return { value: 'real-wiring-fake-key' } }, async describe() { return { configured: true } } }
      return undefined
    },
    webServer: { register(r) { routes.push(r); return () => {} }, getOrigin() { return 'http://127.0.0.1:61707' } },
    systemPrompt: { section() { return () => {} }, variable() { return () => {} } },
  }
  const gen = applyGeneration(ctx, { directory: path.join(root, 'own'), moDirectory: moHome, fetch: fakeFetch })
  await gen.store.read()

  // 1. Image generation through real executeImageApi.
  const imgOut = await tools.get('image_generate').execute({ prompt: '一只戴草帽的猫', size: '1024x1024', output_count: 1, output_index: 1, preferences: { skipped: true } }, {})
  const imgSaved = await readFile(imgOut.path)
  assert.deepEqual(imgSaved, TINY_PNG)
  const imgReq = httpCalls.find(c => c.method === 'POST' && !c.url.includes('video') && !c.url.includes('t2a'))
  assert.ok(imgReq, 'image POST was made')
  assert.equal(imgReq.headers.Authorization || imgReq.headers.authorization, 'Bearer real-wiring-fake-key')
  const imgBody = JSON.parse(String(imgReq.body))
  assert.equal(imgBody.model, 'MiniMax-H3-Image')
  assert.ok(JSON.stringify(imgBody).includes('草帽'))

  // 2. MiniMax speech through real generateMedia -> hex decode -> saved mp3 -> presentationMeta -> HTTP route.
  const audioOut = await tools.get('audio_generate').execute({ prompt: '今天天气真好', model: 'speech-2.8-hd', output_count: 1, output_index: 1, preferences: { skipped: true } }, {})
  assert.deepEqual(await readFile(audioOut.path), MP3_BYTES)
  const aMeta = tools.get('audio_generate').output.presentationMeta({}, audioOut)
  assert.equal(aMeta.dshMultimodalMedia.kind, 'audio')
  assert.ok(aMeta.dshMultimodalMedia.durationSeconds > 0)
  const ttsReq = httpCalls.find(c => c.url.endsWith('/t2a_v2'))
  assert.equal(JSON.parse(String(ttsReq.body)).text, '今天天气真好')
  assert.equal(JSON.parse(String(ttsReq.body)).model, 'speech-2.8-hd')

  const fileRoute = routes.find(r => r.path.endsWith('/files'))
  const audioToken = aMeta.dshMultimodalMedia.token
  const streamRes = makeRes()
  await fileRoute.handler({ method: 'GET', url: '/api/dsh-multimodal-support/files/' + encodeURIComponent(audioToken), headers: { host: '127.0.0.1:61707', range: 'bytes=0-2' } }, streamRes, { principal: { kind: 'owner' } })
  assert.equal(streamRes.out.status, 206)
  assert.equal(Buffer.concat(streamRes.out.body).length, 3)
  assert.deepEqual(Buffer.concat(streamRes.out.body), MP3_BYTES.subarray(0, 3))

  // 3. MiniMax H3 video submit -> poll -> cross-origin CDN download (no auth leak) -> saved mp4.
  const vidOut = await tools.get('video_generate').execute({ prompt: '海浪拍打礁石', model: 'MiniMax-H3', output_count: 1, output_index: 1, preferences: { skipped: true } }, {})
  assert.deepEqual(await readFile(vidOut.path), MP4_BYTES)
  const vMeta = tools.get('video_generate').output.presentationMeta({}, vidOut)
  assert.equal(vMeta.dshMultimodalMedia.kind, 'video')
  const cdnReq = httpCalls.find(c => c.url.startsWith('https://cdn.example.net/'))
  const cdnAuth = cdnReq.headers.Authorization || cdnReq.headers.authorization
  assert.equal(cdnAuth, undefined, 'cross-origin CDN download must not leak bearer token')
})
