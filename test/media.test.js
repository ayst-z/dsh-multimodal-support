import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import {
  MEDIA_TOOL_TAG,
  createNativeMediaFetch,
  createLocalMediaReader,
  createVerifiedMediaReader,
  extractMediaPathCandidates,
  isAudioMediaModel,
  isNativeMediaModel,
  isTargetChatUrl,
  transformChatBody,
} from '../media.js'

const audio = Buffer.from('ID3-test-audio-payload')
const video = Buffer.from('ftypisom-test-video-payload')
const sha256 = buf => createHash('sha256').update(buf).digest('hex')
const GO_CHAT = 'https://opencode.ai/inference/go/openai/v1/chat/completions'
const KIMI_CHAT = 'https://api.kimi.com/coding/v1/chat/completions'

function fileHandle({ name = 'sample.mp3', size = audio.length, hash = sha256(audio).slice(0, 8), path }) {
  return `[File ${JSON.stringify(name)} (${size} bytes, sha256:${hash}): verbatim read-only copy saved at ${JSON.stringify(path)}. Read that path with your file tools when its contents are needed; copy it to a writable location before modifying it.]`
}

async function makeStore() {
  const base = await mkdtemp(join(tmpdir(), 'mm-support-store-'))
  const root = join(base, 'attachments', 'v1')
  const audioPath = join(root, 'files', 'aa', sha256(audio), 'sample.mp3')
  const videoPath = join(root, 'files', 'bb', sha256(video), 'clip.mp4')
  await mkdir(dirname(audioPath), { recursive: true })
  await mkdir(dirname(videoPath), { recursive: true })
  await writeFile(audioPath, audio)
  await writeFile(videoPath, video)
  return { root, audioPath, videoPath, readMedia: createVerifiedMediaReader(root) }
}

test('allowlists and HTTPS chat endpoints are narrow', () => {
  assert.equal(isNativeMediaModel('glm-5.3-flash'), true)
  assert.equal(isNativeMediaModel('k3.2-flash'), true)
  assert.equal(isNativeMediaModel('k3-256k'), false)
  assert.equal(isAudioMediaModel('mimo-v2.6-flash'), true)
  assert.equal(isAudioMediaModel('glm-5.3-flash'), false)
  assert.equal(isTargetChatUrl(GO_CHAT), true)
  assert.equal(isTargetChatUrl(KIMI_CHAT), true)
  assert.equal(isTargetChatUrl('http://opencode.ai/inference/go/openai/v1/chat/completions'), false)
  assert.equal(isTargetChatUrl('https://api.kimi.com/coding/v1/messages'), false)
  assert.equal(isTargetChatUrl('https://evil.example.com/chat/completions'), false)
})

test('verified handles attach audio on MiMo and video on video models, never audio on video-only models', async () => {
  const { audioPath, videoPath, readMedia } = await makeStore()
  const handles = fileHandle({ path: audioPath }) + '\n' + fileHandle({ name: 'clip.mp4', size: video.length, hash: sha256(video).slice(0, 8), path: videoPath })
  const omni = { model: 'mimo-v2.6-flash', messages: [{ role: 'user', content: [{ type: 'text', text: handles }] }] }
  assert.deepEqual(await transformChatBody(omni, readMedia), { changed: true, mediaCount: 2 })
  assert.equal(omni.messages[0].content[1].input_audio.data, audio.toString('base64'))
  assert.equal(omni.messages[0].content[2].type, 'video_url')

  const vidOnly = { model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text: handles }] }] }
  assert.deepEqual(await transformChatBody(vidOnly, readMedia), { changed: true, mediaCount: 1 })
  assert.equal(vidOnly.messages[0].content.length, 2)
  assert.equal(vidOnly.messages[0].content[1].type, 'video_url')
})

test('verified reader rejects files outside the object store or with wrong hash', async () => {
  const { audioPath, readMedia } = await makeStore()
  const outside = join(tmpdir(), 'mm-outside-' + process.pid + '.mp3')
  await writeFile(outside, audio)
  await assert.rejects(readMedia({ path: outside, bytes: audio.length, digest: sha256(audio).slice(0, 8), media: { kind: 'audio' } }), /outside/)
  await assert.rejects(readMedia({ path: audioPath, bytes: audio.length + 1, digest: sha256(audio).slice(0, 8), media: { kind: 'audio' } }), /SHA-256|size/)
})

test('local path mentions attach once and tool markers enforce kind and model capability', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-support-local-'))
  const vp = join(dir, 'clip.mp4')
  const ap = join(dir, 'tone.wav')
  await writeFile(vp, video)
  await writeFile(ap, audio)
  const readLocalMedia = createLocalMediaReader()
  const userBody = { model: 'mimo-v2.6-pro', messages: [{ role: 'user', content: [{ type: 'text', text: '看 @clip.mp4 和 ./tone.wav' }] }, { role: 'user', content: [{ type: 'text', text: join(dir, 'clip.mp4') }] }] }
  const ur = await transformChatBody(userBody, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir })
  assert.equal(ur.mediaCount, 2)
  assert.equal(userBody.messages[1].content.length, 1)

  const markerVideo = MEDIA_TOOL_TAG + ' ' + JSON.stringify({ kind: 'video', path: vp })
  const vbody = { model: 'k3.2-flash', messages: [{ role: 'tool', content: markerVideo }] }
  const vr = await transformChatBody(vbody, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir })
  assert.equal(vr.mediaCount, 1)
  assert.equal(vbody.messages[0].content[1].type, 'video_url')

  const mismatch = { model: 'k3.2-flash', messages: [{ role: 'tool', content: MEDIA_TOOL_TAG + ' ' + JSON.stringify({ kind: 'video', path: ap }) }] }
  const mr = await transformChatBody(mismatch, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir })
  assert.equal(mr.mediaCount, 0)
})

test('fetch bridge converts target hosts only, keeps auth, strips stale content-length, skips auxiliary calls', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-support-fetch-'))
  await writeFile(join(dir, 'voice.wav'), audio)
  const calls = []
  const nativeFetch = createNativeMediaFetch(async (url, init) => { calls.push({ url, init }); return new Response('ok') }, async () => { throw new Error('none') }, {
    readLocalMedia: createLocalMediaReader(), resolveCwd: () => dir, resolvePurpose: () => undefined,
  })
  const body = JSON.stringify({ model: 'mimo-v2.6-flash', messages: [{ role: 'user', content: [{ type: 'text', text: 'listen @voice.wav' }] }] })
  await nativeFetch(GO_CHAT, { method: 'POST', body, headers: { authorization: 'Bearer secret', 'content-length': String(body.length) } })
  assert.equal(calls[0].init.headers.has('content-length'), false)
  assert.equal(calls[0].init.headers.get('authorization'), 'Bearer secret')
  assert.equal(JSON.parse(calls[0].init.body).messages[0].content.at(-1).type, 'input_audio')

  await nativeFetch('https://other.example.com/v1/chat/completions', { method: 'POST', body })
  assert.equal(calls[1].init.body, body)
})

test('fetch bridge also handles Request instances and auxiliary purpose skips', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-support-req-'))
  await writeFile(join(dir, 'c.mp4'), video)
  let seen
  let purpose = 'session-title'
  const nativeFetch = createNativeMediaFetch(async req => { seen = req; return new Response('{}') }, async () => { throw new Error('none') }, { readLocalMedia: createLocalMediaReader(), resolveCwd: () => dir, resolvePurpose: () => purpose })
  const payload = JSON.stringify({ model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text: 'see @c.mp4' }] }] })
  await nativeFetch(new Request(KIMI_CHAT, { method: 'POST', body: payload, headers: { 'content-type': 'application/json' } }))
  assert.equal(await seen.text(), payload)
  purpose = undefined
  await nativeFetch(new Request(KIMI_CHAT, { method: 'POST', body: payload, headers: { 'content-type': 'application/json' } }))
  const parsed = JSON.parse(await seen.text())
  assert.equal(parsed.messages[0].content.at(-1).type, 'video_url')
})

test('path candidate extraction ignores http urls and captures quoted spaces', () => {
  const got = extractMediaPathCandidates('听 @"/tmp/voice note.wav"，别看 https://example.com/x.mp3，看 `clip.mp4`')
  assert.deepEqual(got, ['/tmp/voice note.wav', 'clip.mp4'])
})
