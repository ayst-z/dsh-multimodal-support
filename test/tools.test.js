import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply as applyBridge } from '../multimodal.js'
import { MEDIA_TOOL_TAG, createLocalMediaReader, transformChatBody } from '../media.js'
import { normalizeBridgeOptions } from '../options.js'

function tinyMp4(seconds = 5) {
  const mvhd = Buffer.alloc(28)
  mvhd.writeUInt32BE(28, 0); mvhd.write('mvhd', 4, 'ascii'); mvhd.writeUInt32BE(1000, 20); mvhd.writeUInt32BE(seconds * 1000, 24)
  const moov = Buffer.alloc(8 + mvhd.length)
  moov.writeUInt32BE(moov.length, 0); moov.write('moov', 4, 'ascii'); mvhd.copy(moov, 8)
  return moov
}

function tinyWav(seconds = 1) {
  const dataLen = 8000 * seconds
  const buffer = Buffer.alloc(44 + dataLen)
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + dataLen, 4); buffer.write('WAVE', 8)
  buffer.write('fmt ', 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(8000, 24); buffer.writeUInt32LE(8000, 28); buffer.writeUInt16LE(1, 32); buffer.writeUInt16LE(8, 34)
  buffer.write('data', 36); buffer.writeUInt32LE(dataLen, 40)
  return buffer
}

function markerOf(output) {
  const line = output.split('\n').find(l => l.startsWith(MEDIA_TOOL_TAG + ' '))
  assert.ok(line, 'marker line present')
  return JSON.parse(line.slice(MEDIA_TOOL_TAG.length + 1))
}

test('read_video/read_audio mirror read_image (file_path, envelope, declared-modality gate) and load_media picks the kind', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-tool-test-'))
  const videoPath = join(dir, 'clip.mp4')
  const audioPath = join(dir, 'voice.wav')
  const documentPath = join(dir, 'doc.pdf')
  await writeFile(videoPath, tinyMp4(5))
  await writeFile(audioPath, tinyWav(1))
  await writeFile(documentPath, Buffer.from('%PDF-1.4'))
  const tools = new Map()
  const disposers = []
  const modalities = new Map([
    ['xiaomi/mimo-v2.6-flash', ['text', 'image', 'audio', 'video']],
    ['opencode-go/glm-5.3-flash', ['text', 'image', 'video']],
    ['opencode-go/deepseek-v4.1-flash', ['text', 'image']],
  ])
  const llm = { async resolveModelInfo(provider, model) { return { inputModalities: modalities.get(provider + '/' + model) } } }
  const ctx = {
    logger: { info() {}, warn() {} }, on() {},
    get(name) { return name === 'llm' ? llm : undefined },
    effect(fn) { const d = fn(); disposers.push(d); return d },
    tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } },
  }
  const route = (provider, model) => ({ agent: { session: {}, model: { current: () => ({ provider, model }) } } })
  try {
    applyBridge(ctx, {})
    assert.deepEqual([...tools.keys()].sort(), ['listen_audio', 'load_media', 'read_audio', 'read_video', 'view_video'])
    for (const name of ['read_video', 'read_audio']) {
      assert.deepEqual(Object.keys(tools.get(name).parameters.properties), ['file_path'])
      assert.deepEqual(tools.get(name).parameters.required, ['file_path'])
      assert.equal(typeof tools.get(name).execute, 'function')
      assert.equal(typeof tools.get(name).output.render, 'function')
    }
    assert.match(tools.get('read_video').description, /native video input/i)
    assert.match(tools.get('read_audio').description, /native audio input/i)
    assert.match(tools.get('load_media').description, /audio or video/i)

    // read_video/read_audio use the same file_path argument and a read_image-style envelope.
    const videoOut = await tools.get('read_video').execute({ file_path: videoPath }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.match(videoOut, /^<path>/)
    assert.match(videoOut, /<type>video<\/type>/)
    assert.match(videoOut, /video\/mp4 video, \d+ bytes, 5\.0 s/)
    assert.equal(tools.get('read_video').output.render({}, videoOut)[0].text, videoOut)
    const videoMarker = markerOf(videoOut)
    assert.deepEqual({ kind: videoMarker.kind, path: videoMarker.path, name: videoMarker.name }, { kind: 'video', path: videoPath, name: 'clip.mp4' })

    const audioOut = await tools.get('read_audio').execute({ file_path: audioPath }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.match(audioOut, /<type>audio<\/type>/)
    assert.match(audioOut, /audio\/wav audio, \d+ bytes/)
    const audioMarker = markerOf(audioOut)
    assert.equal(audioMarker.kind, 'audio')
    assert.equal(audioMarker.path, audioPath)

    // Generic load_media accepts file_path (new) and path (legacy / existing load_media callers), quoted mentions too.
    const genericVideo = await tools.get('load_media').execute({ file_path: videoPath }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.equal(markerOf(genericVideo).kind, 'video')
    const genericAudio = await tools.get('load_media').execute({ path: audioPath }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.equal(markerOf(genericAudio).kind, 'audio')
    const quotedOut = await tools.get('load_media').execute({ path: '@"' + videoPath + '"' }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.equal(markerOf(quotedOut).kind, 'video')

    // Route allowlist gates exactly like the bridge.
    await assert.rejects(tools.get('read_audio').execute({ file_path: audioPath }, route('opencode-go', 'glm-5.3-flash')), /not an enabled audio model/)
    await assert.rejects(tools.get('read_video').execute({ file_path: videoPath }, route('opencode-go', 'deepseek-v4.1-flash')), /not an enabled video model/)
    await assert.rejects(tools.get('load_media').execute({ path: videoPath }, route('kimiapi', 'kimi-k3')), /not an enabled video model/)

    // On an allowlisted route the model's declared input modalities are authoritative, like read_image.
    modalities.set('xiaomi/mimo-v2.6-flash', ['text', 'video'])
    await assert.rejects(tools.get('read_audio').execute({ file_path: audioPath }, route('xiaomi', 'mimo-v2.6-flash')), /does not declare audio input/)
    const stillVideo = await tools.get('read_video').execute({ file_path: videoPath }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.equal(markerOf(stillVideo).kind, 'video')

    await assert.rejects(tools.get('load_media').execute({ file_path: documentPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported media file type/)
    await assert.rejects(tools.get('load_media').execute({}, route('xiaomi', 'mimo-v2.6-flash')), /file_path is required/)

    // Specialized tools and legacy aliases still enforce their own kind once the route declares both.
    modalities.set('xiaomi/mimo-v2.6-flash', ['text', 'image', 'audio', 'video'])
    await assert.rejects(tools.get('read_video').execute({ file_path: audioPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported video file type/)
    await assert.rejects(tools.get('view_video').execute({ path: audioPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported video file type/)
    await assert.rejects(tools.get('listen_audio').execute({ path: videoPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported audio file type/)
  } finally { for (const d of disposers.reverse()) if (typeof d === 'function') d() }
})

test('read_video output reaches a Chat Completions model as clean envelope text plus native video part', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-tool-wire-'))
  const videoPath = join(dir, 'clip.mp4')
  await writeFile(videoPath, tinyMp4(5))
  const tools = new Map(); const disposers = []
  const ctx = { logger: { info() {}, warn() {} }, on() {}, get() { return undefined }, effect(fn) { const d = fn(); disposers.push(d); return d }, tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } } }
  const route = { agent: { session: {}, model: { current: () => ({ provider: 'xiaomi', model: 'mimo-v2.6-flash' }) } } }
  try {
    applyBridge(ctx, {})
    const out = await tools.get('read_video').execute({ file_path: videoPath }, route)
    assert.ok(out.includes(MEDIA_TOOL_TAG))
    const body = { model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text: 'watch it' }] }, { role: 'tool', tool_call_id: 'call-1', content: out }] }
    const result = await transformChatBody(body, async () => { throw new Error('none') }, { readLocalMedia: createLocalMediaReader(), cwd: dir, settings: normalizeBridgeOptions({}) })
    assert.equal(result.changed, true)
    assert.equal(result.mediaCount, 1)
    const content = body.messages[1].content
    const text = content.find(p => p.type === 'text')
    assert.ok(text)
    assert.ok(!text.text.includes(MEDIA_TOOL_TAG), 'internal marker is stripped before the model sees the tool result')
    assert.match(text.text, /^<path>/)
    assert.match(text.text, /<type>video<\/type>/)
    const video = content.find(p => p.type === 'video_url')
    assert.ok(video && video.video_url.url.startsWith('data:video/mp4;base64,'))
  } finally { for (const d of disposers.reverse()) if (typeof d === 'function') d() }
})
