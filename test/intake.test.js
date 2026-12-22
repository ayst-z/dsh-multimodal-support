import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { NATIVE_INTAKE_PATH, createNativeIntakeHandler } from '../intake.js'
import { normalizeBridgeOptions } from '../options.js'
import { createLocalMediaReader, transformChatBody } from '../media.js'

function tinyMp4(seconds = 5) {
  const mvhd = Buffer.alloc(28)
  mvhd.writeUInt32BE(28, 0); mvhd.write('mvhd', 4, 'ascii'); mvhd.writeUInt32BE(1000, 20); mvhd.writeUInt32BE(seconds * 1000, 24)
  const moov = Buffer.alloc(8 + mvhd.length)
  moov.writeUInt32BE(moov.length, 0); moov.write('moov', 4, 'ascii'); mvhd.copy(moov, 8)
  return moov
}

const ROUTES = {
  's-xiaomi': { provider: 'xiaomi', model: 'mimo-v2.6-flash' },
  's-glm': { provider: 'opencode-go', model: 'glm-5.3-flash' },
  's-text': { provider: 'kimiapi', model: 'kimi-k3' },
  's-wrong-provider': { provider: 'kimiapi', model: 'mimo-v2.6-flash' },
}

async function setup(overrides = {}) {
  const uploadRoot = await mkdtemp(join(tmpdir(), 'mm-intake-test-'))
  const handler = createNativeIntakeHandler({
    settingsNow: () => normalizeBridgeOptions(overrides),
    resolveSession: id => ROUTES[id],
    uploadRoot,
    logger: { info() {}, warn() {} },
  })
  return { uploadRoot, handler }
}

async function invoke(handler, { method = 'GET', url = NATIVE_INTAKE_PATH, headers = {}, body, peer = { principal: { kind: 'owner' } } } = {}) {
  const payload = body === undefined ? [] : [Buffer.isBuffer(body) ? body : Buffer.from(body)]
  const req = Readable.from(payload)
  req.method = method
  req.url = url
  req.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  let status = 0
  let text = ''
  const res = {
    writeHead(code) { status = code },
    end(value) { text = value === undefined ? '' : String(value) },
  }
  await handler(req, res, peer)
  let json
  try { json = JSON.parse(text) } catch { json = undefined }
  return { status, text, json }
}

const uploadHeaders = (sessionId, name) => ({ 'x-dsh-session-id': sessionId, 'x-dsh-media-name': encodeURIComponent(name) })

test('native intake advertises capabilities for the session current route and model', async () => {
  const { handler } = await setup()
  const xiaomi = await invoke(handler, { url: NATIVE_INTAKE_PATH + '?sessionId=s-xiaomi' })
  assert.equal(xiaomi.status, 200)
  assert.deepEqual({ ok: xiaomi.json.ok, provider: xiaomi.json.provider, model: xiaomi.json.model, video: xiaomi.json.video, audio: xiaomi.json.audio }, { ok: true, provider: 'xiaomi', model: 'mimo-v2.6-flash', video: true, audio: true })

  const glm = await invoke(handler, { url: NATIVE_INTAKE_PATH + '?sessionId=s-glm' })
  assert.equal(glm.json.video, true)
  assert.equal(glm.json.audio, false)

  for (const id of ['s-text', 's-wrong-provider', 'missing', '']) {
    const caps = await invoke(handler, { url: NATIVE_INTAKE_PATH + '?sessionId=' + id })
    assert.equal(caps.status, 200)
    assert.equal(caps.json.ok, true)
    assert.equal(caps.json.video, false, id)
    assert.equal(caps.json.audio, false, id)
  }

  const off = await setup({ enableBridge: false })
  const disabled = await invoke(off.handler, { url: NATIVE_INTAKE_PATH + '?sessionId=s-xiaomi' })
  assert.equal(disabled.json.video, false)
  assert.equal(disabled.json.audio, false)
})

test('native intake stages an allowed video into the plugin upload directory and returns its path', async () => {
  const { handler, uploadRoot } = await setup()
  const payload = tinyMp4(5)
  const result = await invoke(handler, { method: 'POST', headers: { ...uploadHeaders('s-xiaomi', 'My Clip (1).mp4'), 'content-type': 'application/octet-stream' }, body: payload })
  assert.equal(result.status, 200, result.text)
  assert.equal(result.json.ok, true)
  assert.equal(result.json.kind, 'video')
  assert.equal(result.json.name, 'My Clip (1).mp4')
  assert.equal(result.json.bytes, payload.length)
  const rel = relative(uploadRoot, result.json.path)
  assert.ok(rel && !rel.startsWith('..') && !rel.includes(':' + sep), 'path stays inside uploadRoot: ' + rel)
  assert.match(rel, /^[0-9a-f]{16}[\\/]My_Clip__1_.mp4$/)
  const stored = await readFile(result.json.path)
  assert.deepEqual(stored, payload)

  // A traversal-shaped display name is reduced to a basename inside the plugin directory.
  const evil = await invoke(handler, { method: 'POST', headers: uploadHeaders('s-xiaomi', '../../evil.mp4'), body: payload })
  assert.equal(evil.status, 200)
  const evilRel = relative(uploadRoot, evil.json.path)
  assert.ok(evilRel && !evilRel.startsWith('..'), 'sanitized path stays inside uploadRoot: ' + evilRel)
})

test('native intake refuses unsupported route/model kinds, bad types, oversize, overlong and unauthenticated requests', async () => {
  const { handler, uploadRoot } = await setup()
  const mp4 = tinyMp4(5)

  const textModel = await invoke(handler, { method: 'POST', headers: uploadHeaders('s-text', 'clip.mp4'), body: mp4 })
  assert.equal(textModel.status, 422)
  assert.equal(textModel.json.code, 'unsupported')
  assert.equal((await readdir(uploadRoot)).length, 0)

  const wrongProvider = await invoke(handler, { method: 'POST', headers: uploadHeaders('s-wrong-provider', 'clip.mp4'), body: mp4 })
  assert.equal(wrongProvider.status, 422)

  // glm bridges video only, so audio cannot be staged natively for it.
  const audio = await invoke(handler, { method: 'POST', headers: uploadHeaders('s-glm', 'voice.wav'), body: Buffer.from('RIFF') })
  assert.equal(audio.status, 422)
  assert.equal(audio.json.code, 'unsupported')

  const pdf = await invoke(handler, { method: 'POST', headers: uploadHeaders('s-xiaomi', 'doc.pdf'), body: mp4 })
  assert.equal(pdf.status, 400)
  assert.equal(pdf.json.code, 'bad-type')

  const empty = await invoke(handler, { method: 'POST', headers: uploadHeaders('s-xiaomi', 'clip.mp4'), body: Buffer.alloc(0) })
  assert.equal(empty.status, 400)
  assert.equal(empty.json.code, 'empty')

  const forbidden = await invoke(handler, { method: 'POST', headers: uploadHeaders('s-xiaomi', 'clip.mp4'), body: mp4, peer: { principal: { kind: 'guest' } } })
  assert.equal(forbidden.status, 403)
  const method = await invoke(handler, { method: 'DELETE' })
  assert.equal(method.status, 405)

  const tiny = await setup({ maxVideoSizeMiB: 0.000001 })
  const tooLarge = await invoke(tiny.handler, { method: 'POST', headers: uploadHeaders('s-xiaomi', 'clip.mp4'), body: tinyMp4(5) })
  assert.equal(tooLarge.status, 413)
  assert.equal(tooLarge.json.code, 'too-large')

  const short = await setup({ maxVideoDurationSeconds: 10 })
  const tooLong = await invoke(short.handler, { method: 'POST', headers: uploadHeaders('s-xiaomi', 'clip.mp4'), body: tinyMp4(60) })
  assert.equal(tooLong.status, 422)
  assert.equal(tooLong.json.code, 'duration')
  assert.match(tooLong.json.error, /exceeds the configured limit of 10s/)
  assert.equal((await readdir(short.uploadRoot)).length, 0)
})

test('the staged composer mention round-trips through the request bridge as native media', async () => {
  const { handler } = await setup()
  const payload = tinyMp4(5)
  const staged = await invoke(handler, { method: 'POST', headers: uploadHeaders('s-glm', 'My Clip (1).mp4'), body: payload })
  assert.equal(staged.status, 200, staged.text)
  const text = '@"' + staged.json.path + '" '
  const body = { model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text }] }] }
  const result = await transformChatBody(body, async () => { throw new Error('none') }, { readLocalMedia: createLocalMediaReader(), cwd: process.cwd(), settings: normalizeBridgeOptions({}) })
  assert.equal(result.changed, true)
  assert.equal(result.mediaCount, 1)
  const parts = body.messages[0].content
  const video = parts.find(p => p.type === 'video_url')
  assert.ok(video)
  assert.ok(video.video_url.url.startsWith('data:video/mp4;base64,'))
  assert.ok(parts.some(p => p.type === 'text' && /Native video/.test(p.text)))
})
