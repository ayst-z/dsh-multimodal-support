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

test('read_video/read_audio/read_pdf mirror read_image (file_path, envelope, declared-modality gate) and load_media picks the kind', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-tool-test-'))
  const videoPath = join(dir, 'clip.mp4')
  const audioPath = join(dir, 'voice.wav')
  const documentPath = join(dir, 'doc.pdf')
  const textPath = join(dir, 'notes.txt')
  const brokenPdfPath = join(dir, 'broken.pdf')
  await writeFile(videoPath, tinyMp4(5))
  await writeFile(audioPath, tinyWav(1))
  await writeFile(documentPath, Buffer.from('%PDF-1.4'))
  await writeFile(textPath, 'plain text')
  await writeFile(brokenPdfPath, 'not a pdf')
  const tools = new Map()
  const disposers = []
  const modalities = new Map([
    ['xiaomi/mimo-v2.6-flash', ['text', 'image', 'audio', 'video']],
    ['opencode-go/glm-5.3-flash', ['text', 'image', 'video']],
    ['opencode-go/deepseek-v4.1-flash', ['text', 'image']],
    ['opencode-go-google/gemini-4-argon', ['text', 'image', 'audio', 'video', 'pdf']],
    ['opencode-go-messages/claude-haiku-5-5', ['text', 'image', 'pdf']],
    ['opencode-go-responses/gpt-5.6-luna', ['text', 'image', 'pdf']],
    ['opencode-go-responses/gpt-6-luna', ['text', 'image', 'pdf']],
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
    let overrides = []
    let disabled = []
    applyBridge(ctx, { modelOverrides: { get: () => overrides }, disabledModels: { get: () => disabled } })
    assert.deepEqual([...tools.keys()].sort(), ['listen_audio', 'load_media', 'read_audio', 'read_pdf', 'read_video', 'view_video'])
    assert.match(tools.get('load_media').parameters.properties.file_path.description, /PDF/)
    for (const name of ['read_video', 'read_audio', 'read_pdf']) {
      assert.deepEqual(Object.keys(tools.get(name).parameters.properties), ['file_path'])
      assert.deepEqual(tools.get(name).parameters.required, ['file_path'])
      assert.equal(typeof tools.get(name).execute, 'function')
      assert.equal(typeof tools.get(name).output.render, 'function')
    }
    assert.match(tools.get('read_video').description, /native video input/i)
    assert.match(tools.get('read_audio').description, /native audio input/i)
    assert.match(tools.get('read_pdf').description, /native document input/i)
    assert.match(tools.get('load_media').description, /audio, video, or PDF/i)

    // read_video/read_audio/read_pdf use the same file_path argument and a read_image-style envelope.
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

    // read_pdf uses the same file_path argument and a read_image-style envelope.
    const pdfOut = await tools.get('read_pdf').execute({ file_path: documentPath }, route('opencode-go-google', 'gemini-4-argon'))
    assert.match(pdfOut, /^<path>/)
    assert.match(pdfOut, /<type>pdf<\/type>/)
    assert.match(pdfOut, /application\/pdf PDF document, 8 bytes/)
    assert.equal(tools.get('read_pdf').output.render({}, pdfOut)[0].text, pdfOut)
    const pdfMarker = markerOf(pdfOut)
    assert.deepEqual({ kind: pdfMarker.kind, path: pdfMarker.path, name: pdfMarker.name }, { kind: 'pdf', path: documentPath, name: 'doc.pdf' })
    const pdfCall = tools.get('read_pdf').presentCall({ file_path: documentPath })
    assert.equal(pdfCall.card, 'generic')
    assert.match(pdfCall.title, /^Read PDF /)
    assert.ok(pdfCall.title.includes(documentPath))
    assert.equal(pdfCall.kind, 'read')
    assert.deepEqual(pdfCall.rawInput, { file_path: documentPath })

    // Generic load_media accepts file_path (new) and path (legacy / existing load_media callers), quoted mentions too.
    const genericVideo = await tools.get('load_media').execute({ file_path: videoPath }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.equal(markerOf(genericVideo).kind, 'video')
    const genericAudio = await tools.get('load_media').execute({ path: audioPath }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.equal(markerOf(genericAudio).kind, 'audio')
    const genericPdf = await tools.get('load_media').execute({ file_path: documentPath }, route('opencode-go-google', 'gemini-4-argon'))
    assert.equal(markerOf(genericPdf).kind, 'pdf')
    const quotedOut = await tools.get('load_media').execute({ path: '@"' + videoPath + '"' }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.equal(markerOf(quotedOut).kind, 'video')

    // Modalities declared in model settings are the source of truth; errors teach the modelOverrides remedy.
    await assert.rejects(tools.get('read_audio').execute({ file_path: audioPath }, route('opencode-go', 'glm-5.3-flash')), /Model glm-5\.3-flash does not declare audio input\. Declare it in DSH model settings or add an entry like `glm-5\.3-flash: audio` to modelOverrides\./)
    await assert.rejects(tools.get('read_video').execute({ file_path: videoPath }, route('opencode-go', 'deepseek-v4.1-flash')), /does not declare video input.*modelOverrides/)
    await assert.rejects(tools.get('read_pdf').execute({ file_path: documentPath }, route('xiaomi', 'mimo-v2.6-flash')), /does not declare pdf input/)
    await assert.rejects(tools.get('read_pdf').execute({ file_path: documentPath }, route('opencode-go-google', 'glm-5.3-flash')), /does not declare pdf input/)
    await assert.rejects(tools.get('load_media').execute({ path: videoPath }, route('kimiapi', 'kimi-k3')), /does not declare video input/)

    // modelOverrides grants a modality the model does not declare (OR relation), and disabledModels overrides both.
    overrides = ['mimo-v2.6-flash: pdf']
    assert.equal(markerOf(await tools.get('read_pdf').execute({ file_path: documentPath }, route('xiaomi', 'mimo-v2.6-flash'))).kind, 'pdf')
    disabled = ['mimo-v2.6-flash']
    await assert.rejects(tools.get('read_pdf').execute({ file_path: documentPath }, route('xiaomi', 'mimo-v2.6-flash')), /disabledModels/)
    await assert.rejects(tools.get('read_video').execute({ file_path: videoPath }, route('xiaomi', 'mimo-v2.6-flash')), /disabledModels/)
    disabled = []
    overrides = []
    await assert.rejects(tools.get('read_pdf').execute({ file_path: documentPath }, route('xiaomi', 'mimo-v2.6-flash')), /does not declare pdf input/)

    // Changing the declared modalities is reflected live on the next tool call.
    modalities.set('xiaomi/mimo-v2.6-flash', ['text', 'video'])
    await assert.rejects(tools.get('read_audio').execute({ file_path: audioPath }, route('xiaomi', 'mimo-v2.6-flash')), /does not declare audio input/)
    const stillVideo = await tools.get('read_video').execute({ file_path: videoPath }, route('xiaomi', 'mimo-v2.6-flash'))
    assert.equal(markerOf(stillVideo).kind, 'video')
    const pdfRoute = route('opencode-go-google', 'gemini-4-argon')
    modalities.set('opencode-go-google/gemini-4-argon', ['text', 'image', 'video'])
    await assert.rejects(tools.get('read_pdf').execute({ file_path: documentPath }, pdfRoute), /does not declare pdf input/)
    await assert.rejects(tools.get('load_media').execute({ file_path: documentPath }, pdfRoute), /does not declare pdf input/)
    modalities.set('opencode-go-google/gemini-4-argon', ['text', 'image', 'audio', 'video', 'pdf'])
    assert.equal(markerOf(await tools.get('read_pdf').execute({ file_path: documentPath }, pdfRoute)).kind, 'pdf')

    await assert.rejects(tools.get('load_media').execute({ file_path: textPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported media file type/)
    await assert.rejects(tools.get('load_media').execute({ file_path: documentPath }, route('xiaomi', 'mimo-v2.6-flash')), /does not declare pdf input/)
    await assert.rejects(tools.get('load_media').execute({}, route('xiaomi', 'mimo-v2.6-flash')), /file_path is required/)

    // Specialized tools and legacy aliases still enforce their own kind once the route declares both.
    modalities.set('xiaomi/mimo-v2.6-flash', ['text', 'image', 'audio', 'video'])
    await assert.rejects(tools.get('read_video').execute({ file_path: audioPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported video file type/)
    await assert.rejects(tools.get('view_video').execute({ path: audioPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported video file type/)
    await assert.rejects(tools.get('listen_audio').execute({ path: videoPath }, route('xiaomi', 'mimo-v2.6-flash')), /Unsupported audio file type/)
    await assert.rejects(tools.get('read_pdf').execute({ file_path: videoPath }, pdfRoute), /Unsupported pdf file type/)
    await assert.rejects(tools.get('read_pdf').execute({ path: audioPath }, pdfRoute), /Unsupported pdf file type/)
    await assert.rejects(tools.get('read_pdf').execute({}, pdfRoute), /file_path is required/)
    await assert.rejects(tools.get('read_pdf').execute({ file_path: brokenPdfPath }, pdfRoute), /Unable to read pdf: file content is not a PDF document/)
  } finally { for (const d of disposers.reverse()) if (typeof d === 'function') d() }
})

test('read_video output reaches a Chat Completions model as clean envelope text plus a native follow-up part', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-tool-wire-'))
  const videoPath = join(dir, 'clip.mp4')
  await writeFile(videoPath, tinyMp4(5))
  const tools = new Map(); const disposers = []
  const ctx = { logger: { info() {}, warn() {} }, on() {}, get(name) { return name === 'llm' ? { async resolveModelInfo() { return { inputModalities: ['text', 'video', 'pdf'] } } } : undefined }, effect(fn) { const d = fn(); disposers.push(d); return d }, tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } } }
  const route = { agent: { session: {}, model: { current: () => ({ provider: 'xiaomi', model: 'mimo-v2.6-flash' }) } } }
  try {
    applyBridge(ctx, {})
    const out = await tools.get('read_video').execute({ file_path: videoPath }, route)
    assert.ok(out.includes(MEDIA_TOOL_TAG))
    const body = { model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text: 'watch it' }] }, { role: 'tool', tool_call_id: 'call-1', content: out }] }
    const result = await transformChatBody(body, async () => { throw new Error('none') }, { readLocalMedia: createLocalMediaReader(), cwd: dir, settings: normalizeBridgeOptions({}), modalities: ['video'] })
    assert.equal(result.changed, true)
    assert.equal(result.mediaCount, 1)
    assert.equal(body.messages.length, 3)
    assert.equal(body.messages[1].role, 'tool')
    assert.equal(body.messages[1].tool_call_id, 'call-1')
    const content = body.messages[1].content
    assert.ok(Array.isArray(content))
    assert.ok(content.every(p => p.type === 'text'), 'Chat Completions tool messages carry text only')
    const text = content.find(p => p.type === 'text')
    assert.ok(text)
    assert.ok(!text.text.includes(MEDIA_TOOL_TAG), 'internal marker is stripped before the model sees the tool result')
    assert.match(text.text, /^<path>/)
    assert.match(text.text, /<type>video<\/type>/)
    const followUp = body.messages[2]
    assert.equal(followUp.role, 'user')
    assert.match(followUp.content[0].text, /^\[Native video "clip\.mp4" is attached directly below as native model input\./)
    const video = followUp.content.find(p => p.type === 'video_url')
    assert.ok(video && video.video_url.url.startsWith('data:video/mp4;base64,'))
  } finally { for (const d of disposers.reverse()) if (typeof d === 'function') d() }
})

test('read_pdf output reaches a Chat Completions model as clean envelope text plus a user follow-up file part', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-tool-pdf-wire-'))
  const pdfPath = join(dir, 'doc.pdf')
  const bytes = Buffer.from('%PDF-1.4\n%%EOF\n')
  await writeFile(pdfPath, bytes)
  const tools = new Map(); const disposers = []
  const ctx = { logger: { info() {}, warn() {} }, on() {}, get(name) { return name === 'llm' ? { async resolveModelInfo() { return { inputModalities: ['text', 'video', 'pdf'] } } } : undefined }, effect(fn) { const d = fn(); disposers.push(d); return d }, tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } } }
  const route = { agent: { session: {}, model: { current: () => ({ provider: 'opencode-go-google', model: 'gemini-4-argon' }) } } }
  const readLocalMedia = createLocalMediaReader()
  const settings = normalizeBridgeOptions({})
  try {
    applyBridge(ctx, {})
    const out = await tools.get('read_pdf').execute({ file_path: pdfPath }, route)
    assert.ok(out.includes(MEDIA_TOOL_TAG))
    assert.match(out, /<type>pdf<\/type>/)
    const body = { model: 'gpt-6-luna', messages: [
      { role: 'system', content: 'You are terse.' },
      { role: 'user', content: [{ type: 'text', text: 'read it' }] },
      { role: 'assistant', content: null, tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'read_pdf', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'call-1', content: out },
    ] }
    const result = await transformChatBody(body, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings, modalities: ['pdf'] })
    assert.equal(result.changed, true)
    assert.equal(result.mediaCount, 1)
    assert.equal(body.messages.length, 5)
    const toolMessage = body.messages[3]
    assert.equal(toolMessage.role, 'tool')
    assert.equal(toolMessage.tool_call_id, 'call-1')
    assert.ok(Array.isArray(toolMessage.content))
    assert.ok(toolMessage.content.every(p => p.type === 'text'), 'no file part is placed inside the tool message')
    const text = toolMessage.content[0].text
    assert.ok(!text.includes(MEDIA_TOOL_TAG), 'internal marker is stripped before the model sees the tool result')
    assert.match(text, /^<path>/)
    assert.match(text, /<type>pdf<\/type>/)
    assert.match(text, /application\/pdf PDF document, \d+ bytes/)
    assert.ok(text.startsWith('<path>' + pdfPath + '</path>'))
    const followUp = body.messages[4]
    assert.equal(followUp.role, 'user')
    assert.equal(followUp.content.length, 2)
    assert.equal(followUp.content[0].type, 'text')
    assert.match(followUp.content[0].text, /^\[Native PDF document "doc\.pdf" is attached directly below as native model input\./)
    assert.deepEqual(followUp.content[1], { type: 'file', file: { filename: 'doc.pdf', file_data: 'data:application/pdf;base64,' + bytes.toString('base64') } })
    assert.ok(!JSON.stringify({ messages: body.messages.slice(1) }).includes(MEDIA_TOOL_TAG), 'the marker survives nowhere in the visible conversation')
    assert.ok(body.messages[0].content.includes('[dsh-multimodal-support:native-input]'))
    assert.ok(body.messages[0].content.startsWith('You are terse.'))

    // A video-capable chat model that is not on the PDF allowlist leaves the tool result untouched.
    const plain = { model: 'glm-5.3-flash', messages: [{ role: 'user', content: 'hi' }, { role: 'tool', tool_call_id: 'c1', content: out }] }
    const skipped = await transformChatBody(plain, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings })
    assert.equal(skipped.changed, false)
    assert.equal(skipped.mediaCount, 0)
    assert.equal(plain.messages.length, 2)
    assert.equal(plain.messages[1].content, out)
  } finally { for (const d of disposers.reverse()) if (typeof d === 'function') d() }
})
