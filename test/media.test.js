import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { isMediaKindAllowed } from '../options.js'
import {
  MEDIA_TOOL_TAG,
  createNativeMediaFetch,
  createLocalMediaReader,
  createVerifiedMediaReader,
  extractMediaPathCandidates,
  isTargetChatUrl,
  transformChatBody,
} from '../media.js'

const audio = Buffer.from('ID3-test-audio-payload')
const video = Buffer.from('ftypisom-test-video-payload')
const sha256 = buf => createHash('sha256').update(buf).digest('hex')
const GO_CHAT = 'https://opencode.ai/inference/go/openai/v1/chat/completions'
const KIMI_CHAT = 'https://api.kimi.com/coding/v1/chat/completions'
const UNCHECKED = { allowUnknownDuration: true, maxVideoDurationSeconds: 0, maxAudioDurationSeconds: 0 }

function fileHandle({ name = 'sample.mp3', size = audio.length, hash = sha256(audio).slice(0, 8), path }) {
  return `[File ${JSON.stringify(name)} (${size} bytes, sha256:${hash}): verbatim read-only copy saved at ${JSON.stringify(path)}. Read that path with your file tools when its contents are needed; copy it to a writable location before modifying it.]`
}

async function makeStore() {
  const base = await mkdtemp(join(tmpdir(), 'mm-store-'))
  const root = join(base, 'attachments', 'v1')
  const audioPath = join(root, 'files', 'aa', sha256(audio), 'sample.mp3')
  const videoPath = join(root, 'files', 'bb', sha256(video), 'clip.mp4')
  await mkdir(dirname(audioPath), { recursive: true })
  await mkdir(dirname(videoPath), { recursive: true })
  await writeFile(audioPath, audio)
  await writeFile(videoPath, video)
  return { root, audioPath, videoPath, readMedia: createVerifiedMediaReader(root) }
}

test('modality/override gating and HTTPS chat endpoints are narrow', () => {
  assert.equal(isMediaKindAllowed({ model: 'glm-5.3-flash', kind: 'video', modalities: ['video'] }), true)
  assert.equal(isMediaKindAllowed({ model: 'k3-256k', kind: 'video', modalities: ['text'] }), false)
  assert.equal(isMediaKindAllowed({ model: 'mimo-v2.6-flash', kind: 'audio', settings: { modelOverrides: ['mimo-v2.6-flash: audio'] } }), true)
  assert.equal(isMediaKindAllowed({ model: 'glm-5.3-flash', kind: 'audio' }), false)
  assert.equal(isTargetChatUrl(GO_CHAT), true)
  assert.equal(isTargetChatUrl(KIMI_CHAT), true)
  assert.equal(isTargetChatUrl('http://opencode.ai/chat/completions'), false)
  assert.equal(isTargetChatUrl('https://evil.example.com/chat/completions'), false)
})

test('verified handles attach audio on MiMo and video on video models only', async () => {
  const { audioPath, videoPath, readMedia } = await makeStore()
  const handles = fileHandle({ path: audioPath }) + '\n' + fileHandle({ name: 'clip.mp4', size: video.length, hash: sha256(video).slice(0, 8), path: videoPath })
  const omni = { model: 'mimo-v2.6-flash', messages: [{ role: 'user', content: [{ type: 'text', text: handles }] }] }
  assert.deepEqual(await transformChatBody(omni, readMedia, { settings: { ...UNCHECKED, modelOverrides: ['mimo-v2.6-flash: audio,video', 'glm-5.3-flash: video'] } }), { changed: true, mediaCount: 2 })
  const vidOnly = { model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text: handles }] }] }
  assert.deepEqual(await transformChatBody(vidOnly, readMedia, { settings: { ...UNCHECKED, modelOverrides: ['mimo-v2.6-flash: audio,video', 'glm-5.3-flash: video'] } }), { changed: true, mediaCount: 1 })
  assert.equal(vidOnly.messages[0].content.length, 2)
})

test('verified reader rejects outside-store or wrong-hash handles', async () => {
  const { audioPath, readMedia } = await makeStore()
  const outside = join(tmpdir(), 'mm-outside-' + process.pid + '.mp3')
  await writeFile(outside, audio)
  await assert.rejects(readMedia({ path: outside, bytes: audio.length, digest: sha256(audio).slice(0, 8), media: { kind: 'audio' } }), /outside/)
  await assert.rejects(readMedia({ path: audioPath, bytes: audio.length + 1, digest: sha256(audio).slice(0, 8), media: { kind: 'audio' } }), /SHA-256|size/)
})

test('tool markers enforce kind binding and model capability', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-marker-'))
  const vp = join(dir, 'clip.mp4'); const ap = join(dir, 'a.wav')
  await writeFile(vp, video); await writeFile(ap, audio)
  const readLocalMedia = createLocalMediaReader()
  const good = { model: 'k3.2-flash', messages: [{ role: 'tool', content: MEDIA_TOOL_TAG + ' ' + JSON.stringify({ kind: 'video', path: vp }) }] }
  assert.equal((await transformChatBody(good, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: { ...UNCHECKED, modelOverrides: ['k3.2-flash: video'] } })).mediaCount, 1)
  const badKind = { model: 'k3.2-flash', messages: [{ role: 'tool', content: MEDIA_TOOL_TAG + ' ' + JSON.stringify({ kind: 'video', path: ap }) }] }
  assert.equal((await transformChatBody(badKind, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: UNCHECKED })).mediaCount, 0)
})

test('fetch bridge converts target hosts, keeps auth, skips auxiliary purposes and non-Request bodies', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-fetch-'))
  await writeFile(join(dir, 'c.mp4'), makeTinyMp4())
  let received
  let purpose = undefined
  const nativeFetch = createNativeMediaFetch(async (req) => { received = req; return new Response('{}') }, async () => { throw new Error('none') }, { readLocalMedia: createLocalMediaReader(), resolveCwd: () => dir, resolvePurpose: () => purpose, settings: { maxVideoDurationSeconds: 10, modelOverrides: ['glm-5.3-flash: video'] } })
  const payload = JSON.stringify({ model: 'glm-5.3-flash', stream: true, messages: [{ role: 'user', content: [{ type: 'text', text: 'see @c.mp4' }] }] })
  await nativeFetch(new Request(KIMI_CHAT, { method: 'POST', body: payload, headers: { authorization: 'Bearer x' } }))
  assert.equal(received.headers.get('authorization'), 'Bearer x')
  assert.equal(JSON.parse(await received.text()).messages[0].content.at(-1).type, 'video_url')
  purpose = 'compaction'
  await nativeFetch(new Request(KIMI_CHAT, { method: 'POST', body: payload }))
  assert.equal(await received.text(), payload)
})

test('fetch bridge honors an aborted stop signal and never sends the upstream request', async () => {
  let baseCalls = 0
  const nativeFetch = createNativeMediaFetch(async () => { baseCalls++; return new Response('{}') }, async () => { throw new Error('none') }, { readLocalMedia: createLocalMediaReader(), resolveCwd: () => '/tmp', settings: { modelOverrides: ['glm-5.3-flash: video'], allowUnknownDuration: true, maxVideoDurationSeconds: 0 } })
  const controller = new AbortController()
  controller.abort()
  const payload = JSON.stringify({ model: 'glm-5.3-flash', stream: true, messages: [{ role: 'user', content: [{ type: 'text', text: 'see @c.mp4' }] }] })
  await assert.rejects(() => nativeFetch(new Request(KIMI_CHAT, { method: 'POST', body: payload, signal: controller.signal })), error => error && error.name === 'AbortError')
  assert.equal(baseCalls, 0, 'aborted request is not forwarded upstream')
})

test('path candidate extraction ignores http urls and captures quoted spaces', () => {
  assert.deepEqual(extractMediaPathCandidates('听 @"/tmp/voice note.wav"，别看 https://example.com/x.mp3，看 `clip.mp4`'), ['/tmp/voice note.wav', 'clip.mp4'])
})

function makeTinyMp4() {
  const mvhd = Buffer.alloc(28)
  mvhd.writeUInt32BE(28, 0); mvhd.write('mvhd', 4, 'ascii'); mvhd.writeUInt32BE(1000, 20); mvhd.writeUInt32BE(2000, 24)
  const moov = Buffer.alloc(8 + mvhd.length)
  moov.writeUInt32BE(moov.length, 0); moov.write('moov', 4, 'ascii'); mvhd.copy(moov, 8)
  return moov
}

test('unsupported media format comes back to the model with the call standard instead of silently inlining', async () => {
  const handle = '[File "clip.webm" (123 bytes, sha256:abcdef12): verbatim read-only copy saved at "C:/tmp/clip.webm". Read that path with your file tools when its contents are needed; copy it to a writable location before modifying it.]'
  const body = { model: 'mimo-v2.6-flash', messages: [{ role: 'user', content: [{ type: 'text', text: handle }] }] }
  assert.deepEqual(await transformChatBody(body, async () => { throw new Error('should not read unsupported format') }, { settings: { modelOverrides: ['mimo-v2.6-flash: video'] } }), { changed: true, mediaCount: 0 })
  assert.equal(body.messages[0].content[0].text, handle, 'original file handle stays visible')
  const notice = body.messages[0].content[1].text
  assert.match(notice, /file format "\.webm" is not supported/)
  assert.match(notice, /Media call standard for video input — file formats: \.mp4, \.mov, \.avi; maximum duration: 600 s; maximum size: unlimited per file/)
})
