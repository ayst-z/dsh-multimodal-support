import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply as applyBridge } from '../multimodal.js'
import { MEDIA_TOOL_TAG } from '../media.js'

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

test('load_media picks the native kind from the extension and enforces route/model capability', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-tool-test-'))
  const videoPath = join(dir, 'clip.mp4')
  const audioPath = join(dir, 'voice.wav')
  const documentPath = join(dir, 'doc.pdf')
  await writeFile(videoPath, tinyMp4(5))
  await writeFile(audioPath, tinyWav(1))
  await writeFile(documentPath, Buffer.from('%PDF-1.4'))
  const tools = new Map()
  const disposers = []
  const ctx = { logger: { info() {}, warn() {} }, on() {}, get() { return undefined }, effect(fn) { const d = fn(); disposers.push(d); return d }, tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } } }
  const route = (provider, model) => ({ agent: { session: {}, model: { current: () => ({ provider, model }) } } })
  try {
    applyBridge(ctx, {})
    assert.deepEqual([...tools.keys()].sort(), ['listen_audio', 'load_media', 'view_video'])
    assert.match(tools.get('load_media').description, /audio or video/i)

    // MiMo bridges both kinds: the same unified tool loads either one natively.
    const videoOut = await tools.get('load_media').execute({ path: videoPath }, route('xiaomi', 'mimo-v2.6-flash'))
    const videoMarker = JSON.parse(videoOut.split('\n')[0].slice(MEDIA_TOOL_TAG.length + 1))
    assert.equal(videoMarker.kind, 'video')
    assert.equal(videoMarker.path, videoPath)
    assert.equal(videoMarker.name, 'clip.mp4')
    const audioOut = await tools.get('load_media').execute({ path: audioPath }, route('xiaomi', 'mimo-v2.6-flash'))
    const audioMarker = JSON.parse(audioOut.split('\n')[0].slice(MEDIA_TOOL_TAG.length + 1))
    assert.equal(audioMarker.kind, 'audio')
    assert.equal(audioMarker.path, audioPath)
    assert.match(audioOut, /direct hearing/)

    // Quoted mentions copied from a user message (e.g. @"C:\\...\\clip.mp4") are accepted too.
    const quotedOut = await tools.get('load_media').execute({ path: '@"' + videoPath + '"' }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.equal(JSON.parse(quotedOut.split('\n')[0].slice(MEDIA_TOOL_TAG.length + 1)).kind, 'video')

    // A video-only route accepts the video through the same tool but refuses audio natively.
    await assert.rejects(tools.get('load_media').execute({ path: audioPath }, route('opencode-go', 'glm-5.3-flash')), /not an enabled audio model/)
    // A model without native video on its route is refused rather than silently treated as vision frames.
    await assert.rejects(tools.get('load_media').execute({ path: videoPath }, route('kimiapi', 'kimi-k3')), /not an enabled video model/)
    await assert.rejects(tools.get('load_media').execute({ path: documentPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported media file type/)
    await assert.rejects(tools.get('load_media').execute({}, route('xiaomi', 'mimo-v2.6-flash')), /path is required/)

    // The specialized tools still enforce their own kind.
    await assert.rejects(tools.get('view_video').execute({ path: audioPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported video file type/)
    await assert.rejects(tools.get('listen_audio').execute({ path: videoPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported audio file type/)
  } finally { for (const d of disposers.reverse()) if (typeof d === 'function') d() }
})
