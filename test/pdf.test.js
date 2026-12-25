import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { apply as applyBridge } from '../multimodal.js'
import {
  GUIDANCE_TAG,
  MEDIA_TOOL_TAG,
  createLocalMediaReader,
  createNativeMediaFetch,
  createVerifiedMediaReader,
  mediaKindForPath,
  transformAnthropicBody,
  transformChatBody,
  transformGoogleBody,
  transformResponsesBody,
} from '../media.js'
import { BRIDGE_DEFAULTS, durationVerdict, isMediaKindAllowed, maxBytesFor, normalizeBridgeOptions } from '../options.js'

const PDF_BYTES = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1')
const PDF_BASE64 = PDF_BYTES.toString('base64')
const PDF_DATA_URL = 'data:application/pdf;base64,' + PDF_BASE64
const NOT_PDF = Buffer.from('this is definitely not a PDF document')
const PDF_MEDIA = { kind: 'pdf', format: 'pdf', mime: 'application/pdf' }
const UNEXPECTED = async () => { throw new Error('no attachment read was expected') }
const PDF_MODELS = ['gpt-6-luna', 'claude-haiku-5-5', 'gemini-4-argon']
const pdfSettings = (extra = {}) => normalizeBridgeOptions({ modelOverrides: PDF_MODELS.map(m => m + ': pdf'), ...extra })
const NATIVE_NOTE = /^\[Native PDF document "paper\.pdf" is attached directly below as native model input\./
const sha256 = buffer => createHash('sha256').update(buffer).digest('hex')

function envelopeFor(pdfPath) {
  const body = [
    '<path>' + pdfPath + '</path>',
    '<type>pdf</type>',
    '<content>',
    'application/pdf PDF document, ' + PDF_BYTES.length + ' bytes',
    '</content>',
  ].join('\n')
  const marker = MEDIA_TOOL_TAG + ' ' + JSON.stringify({ kind: 'pdf', path: pdfPath, name: 'paper.pdf', bytes: PDF_BYTES.length })
  return { body, marker, full: body + '\n' + marker }
}

function fileHandle(name, bytes, digest, path) {
  return '[File ' + JSON.stringify(name) + ' (' + bytes + ' bytes, sha256:' + digest.slice(0, 8) + '): verbatim read-only copy saved at ' + JSON.stringify(path) + '. Read that path with your file tools when its contents are needed; copy it to a writable location before modifying it.]'
}

function fakeBridgeContext(tools, disposers) {
  return {
    logger: { info() {}, warn() {} }, on() {}, get() { return undefined },
    effect(fn) { const d = fn(); disposers.push(d); return d },
    tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } },
  }
}

test('PDF recognition requires the %PDF- magic and honours maxPdfBytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-pdf-reader-'))
  const pdfPath = join(dir, 'paper.PDF')
  const badPath = join(dir, 'fake.pdf')
  const shortPath = join(dir, 'short.pdf')
  await writeFile(pdfPath, PDF_BYTES)
  await writeFile(badPath, NOT_PDF)
  await writeFile(shortPath, Buffer.from('%PDF'))
  assert.deepEqual(mediaKindForPath('a/b.PDF'), PDF_MEDIA)
  const readLocalMedia = createLocalMediaReader()
  const good = await readLocalMedia(pdfPath, dir, { maxPdfBytes: PDF_BYTES.length })
  assert.equal(good.media.kind, 'pdf')
  assert.equal(good.path, await realpath(pdfPath))
  assert.deepEqual(good.data, PDF_BYTES)
  await assert.rejects(readLocalMedia(badPath, dir), /file content is not a PDF document/)
  await assert.rejects(readLocalMedia(shortPath, dir), /file content is not a PDF document/)
  await assert.rejects(createLocalMediaReader({ maxPdfBytes: PDF_BYTES.length - 1 })(pdfPath, dir), /exceeds the size limit/)
  await assert.rejects(readLocalMedia(pdfPath, dir, { maxPdfBytes: PDF_BYTES.length - 1 }), /exceeds the size limit/)

  // Verified attachment-store reader: PDF magic is checked after size and SHA-256 verification.
  const base = await mkdtemp(join(tmpdir(), 'mm-pdf-store-'))
  const root = join(base, 'attachments', 'v1')
  const stored = join(root, 'files', 'cc', sha256(PDF_BYTES), 'paper.pdf')
  const badStored = join(root, 'files', 'dd', sha256(NOT_PDF), 'fake.pdf')
  await mkdir(dirname(stored), { recursive: true })
  await mkdir(dirname(badStored), { recursive: true })
  await writeFile(stored, PDF_BYTES)
  await writeFile(badStored, NOT_PDF)
  const readMedia = createVerifiedMediaReader(root)
  assert.deepEqual(await readMedia({ path: stored, bytes: PDF_BYTES.length, digest: sha256(PDF_BYTES), media: PDF_MEDIA }), PDF_BYTES)
  await assert.rejects(readMedia({ path: stored, bytes: PDF_BYTES.length, digest: sha256(PDF_BYTES), media: PDF_MEDIA, maxBytes: PDF_BYTES.length - 1 }), /exceeds the size limit/)
  await assert.rejects(readMedia({ path: badStored, bytes: NOT_PDF.length, digest: sha256(NOT_PDF), media: PDF_MEDIA }), /not a PDF document/)
  await assert.rejects(createVerifiedMediaReader(root, { maxPdfBytes: PDF_BYTES.length - 1 })({ path: stored, bytes: PDF_BYTES.length, digest: sha256(PDF_BYTES), media: PDF_MEDIA }), /exceeds the size limit/)

  // Size is unlimited by default; PDF still has its own configurable budget and never probes duration.
  assert.equal(BRIDGE_DEFAULTS.maxPdfSizeMiB, 0)
  assert.equal(maxBytesFor('pdf', BRIDGE_DEFAULTS), Number.POSITIVE_INFINITY)
  assert.equal(maxBytesFor('pdf', normalizeBridgeOptions({})), Number.POSITIVE_INFINITY)
  assert.equal(maxBytesFor('pdf', normalizeBridgeOptions({ maxPdfSizeMiB: 32 })), 32 * 1024 * 1024)
  assert.equal(maxBytesFor('pdf', normalizeBridgeOptions({ maxPdfSizeMiB: 0 })), Number.POSITIVE_INFINITY)
  assert.equal(maxBytesFor('pdf', normalizeBridgeOptions({ maxPdfSizeMiB: 0.5 })), 512 * 1024)
  assert.deepEqual(durationVerdict(PDF_BYTES, PDF_MEDIA, { maxVideoDurationSeconds: 1, maxAudioDurationSeconds: 1, allowUnknownDuration: false }), { allowed: true })
})

test('PDF user paths encode natively in all four protocols', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-pdf-user-'))
  const pdfPath = join(dir, 'paper.pdf')
  await writeFile(pdfPath, PDF_BYTES)
  const readLocalMedia = createLocalMediaReader()
  const settings = pdfSettings()

  // OpenAI Chat Completions: a `file` content part inside the user message.
  const chat = { model: 'gpt-6-luna', messages: [{ role: 'system', content: 'be brief' }, { role: 'user', content: [{ type: 'text', text: 'Summarize paper.pdf' }] }] }
  const chatResult = await transformChatBody(chat, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(chatResult, { changed: true, mediaCount: 1 })
  const chatParts = chat.messages[1].content
  assert.deepEqual(chatParts.map(p => p.type), ['text', 'text', 'file'])
  assert.equal(chatParts[0].text, 'Summarize paper.pdf')
  assert.match(chatParts[1].text, NATIVE_NOTE)
  assert.deepEqual(chatParts[2], { type: 'file', file: { filename: 'paper.pdf', file_data: PDF_DATA_URL } })
  assert.ok(chat.messages[0].content.includes(GUIDANCE_TAG))

  // OpenAI Responses: an `input_file` content part with a data URL file_data.
  const responses = { model: 'gpt-6-luna', input: [{ role: 'system', content: [{ type: 'input_text', text: 'be brief' }] }, { role: 'user', content: [{ type: 'input_text', text: 'Summarize paper.pdf' }] }] }
  const responsesResult = await transformResponsesBody(responses, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(responsesResult, { changed: true, mediaCount: 1 })
  const inputParts = responses.input[1].content
  assert.deepEqual(inputParts.map(p => p.type), ['input_text', 'input_text', 'input_file'])
  assert.equal(inputParts[0].text, 'Summarize paper.pdf')
  assert.match(inputParts[1].text, NATIVE_NOTE)
  assert.deepEqual(inputParts[2], { type: 'input_file', filename: 'paper.pdf', file_data: PDF_DATA_URL })
  assert.ok(responses.input[0].content.some(p => typeof p.text === 'string' && p.text.includes(GUIDANCE_TAG)))

  // Anthropic Messages: a base64 `document` block (both string and block-array user content).
  const anthropic = { model: 'claude-haiku-5-5', system: 'be brief', messages: [{ role: 'user', content: 'Summarize paper.pdf' }] }
  const anthropicResult = await transformAnthropicBody(anthropic, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(anthropicResult, { changed: true, mediaCount: 1 })
  const anthropicBlocks = anthropic.messages[0].content
  assert.deepEqual(anthropicBlocks.map(b => b.type), ['text', 'text', 'document'])
  assert.equal(anthropicBlocks[0].text, 'Summarize paper.pdf')
  assert.match(anthropicBlocks[1].text, NATIVE_NOTE)
  assert.deepEqual(anthropicBlocks[2], { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: PDF_BASE64 } })
  assert.ok(anthropic.system.startsWith('be brief'))
  assert.ok(anthropic.system.includes(GUIDANCE_TAG))
  const anthropicArray = { model: 'claude-haiku-5-5', messages: [{ role: 'user', content: [{ type: 'text', text: 'Summarize paper.pdf' }] }] }
  const anthropicArrayResult = await transformAnthropicBody(anthropicArray, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(anthropicArrayResult, { changed: true, mediaCount: 1 })
  assert.deepEqual(anthropicArray.messages[0].content.map(b => b.type), ['text', 'text', 'document'])
  assert.deepEqual(anthropicArray.messages[0].content[2], { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: PDF_BASE64 } })

  // Google generateContent: an inlineData part with mimeType application/pdf.
  const google = { systemInstruction: 'be brief', contents: [{ role: 'user', parts: [{ text: 'Summarize paper.pdf' }] }] }
  const googleResult = await transformGoogleBody(google, UNEXPECTED, { readLocalMedia, cwd: dir, settings, model: 'gemini-4-argon' })
  assert.deepEqual(googleResult, { changed: true, mediaCount: 1 })
  const googleParts = google.contents[0].parts
  assert.equal(googleParts.length, 3)
  assert.equal(googleParts[0].text, 'Summarize paper.pdf')
  assert.match(googleParts[1].text, NATIVE_NOTE)
  assert.deepEqual(googleParts[2], { inlineData: { mimeType: 'application/pdf', data: PDF_BASE64 } })
  assert.ok(google.systemInstruction.parts[0].text.startsWith('be brief'))
  assert.ok(google.systemInstruction.parts[0].text.includes(GUIDANCE_TAG))
})

test('verified PDF attachment handles attach once and bad magic handles are ignored', async () => {
  const base = await mkdtemp(join(tmpdir(), 'mm-pdf-handle-'))
  const root = join(base, 'attachments', 'v1')
  const stored = join(root, 'files', 'aa', sha256(PDF_BYTES), 'paper.pdf')
  const badStored = join(root, 'files', 'bb', sha256(NOT_PDF), 'fake.pdf')
  await mkdir(dirname(stored), { recursive: true })
  await mkdir(dirname(badStored), { recursive: true })
  await writeFile(stored, PDF_BYTES)
  await writeFile(badStored, NOT_PDF)
  const readMedia = createVerifiedMediaReader(root)
  const settings = pdfSettings()

  const handle = '[File "paper.pdf" (' + PDF_BYTES.length + ' bytes, sha256:' + sha256(PDF_BYTES).slice(0, 8) + '): verbatim read-only copy saved at ' + JSON.stringify(stored) + '. Read that path with your file tools when its contents are needed; copy it to a writable location before modifying it.]'
  const body = { model: 'gpt-6-luna', messages: [{ role: 'user', content: [{ type: 'text', text: 'Read this upload:\n' + handle }] }] }
  const result = await transformChatBody(body, readMedia, { settings })
  assert.deepEqual(result, { changed: true, mediaCount: 1 })
  const parts = body.messages[0].content
  assert.deepEqual(parts.map(p => p.type), ['text', 'file'])
  assert.ok(!parts[0].text.includes('verbatim read-only copy'), 'the upload handle is replaced by the native note')
  assert.ok(parts[0].text.endsWith('[Native PDF document "paper.pdf" is attached directly below as native model input. Perceive it directly without transcription or frame extraction.]'))
  assert.deepEqual(parts[1], { type: 'file', file: { filename: 'paper.pdf', file_data: PDF_DATA_URL } })

  // With both readers active and a same-named file in cwd, the upload is still attached only once,
  // and re-running the transform over the handle-converted body does not attach it again.
  const cwdDir = await mkdtemp(join(tmpdir(), 'mm-pdf-handle-cwd-'))
  await writeFile(join(cwdDir, 'paper.pdf'), PDF_BYTES)
  const bothBody = { model: 'gpt-6-luna', messages: [{ role: 'user', content: [{ type: 'text', text: 'Read this upload:\n' + handle }] }] }
  const readLocalMedia = createLocalMediaReader()
  const bothResult = await transformChatBody(bothBody, readMedia, { settings, readLocalMedia, cwd: cwdDir })
  assert.deepEqual(bothResult, { changed: true, mediaCount: 1 })
  const bothParts = bothBody.messages[0].content
  assert.deepEqual(bothParts.map(p => p.type), ['text', 'file'])
  assert.ok(bothParts[0].text.endsWith('[Native PDF document "paper.pdf" is attached directly below as native model input. Perceive it directly without transcription or frame extraction.]'))
  assert.deepEqual(bothParts[1], { type: 'file', file: { filename: 'paper.pdf', file_data: PDF_DATA_URL } })
  const againResult = await transformChatBody(bothBody, readMedia, { settings, readLocalMedia, cwd: cwdDir })
  assert.deepEqual(againResult, { changed: false, mediaCount: 0 })
  assert.equal(bothBody.messages[0].content.filter(p => p.type === 'file').length, 1)

  const badHandle = fileHandle('fake.pdf', NOT_PDF.length, sha256(NOT_PDF), badStored)
  const badText = 'Read this upload:\n' + badHandle
  const badBody = { model: 'gpt-6-luna', messages: [{ role: 'user', content: [{ type: 'text', text: badText }] }] }
  const badResult = await transformChatBody(badBody, readMedia, { settings })
  assert.deepEqual(badResult, { changed: true, mediaCount: 0 }, 'bad format leaves media unattached but adds a model-visible standard hint')
  assert.equal(badBody.messages[0].content[0].text, badText)
  const badNotice = badBody.messages[0].content[1].text
  assert.match(badNotice, /was not attached as native PDF document input: .*not a PDF document/)
  assert.match(badNotice, /Media call standard for PDF input — file formats: \.pdf; maximum duration: unlimited; maximum size: unlimited per file/)
})

test('PDF tool results encode natively in all four protocols and strip the marker', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-pdf-tool-'))
  const pdfPath = join(dir, 'paper.pdf')
  await writeFile(pdfPath, PDF_BYTES)
  const realPdfPath = await realpath(pdfPath)
  const { body: envelopeBody, full: toolEnvelope } = envelopeFor(realPdfPath)
  const readLocalMedia = createLocalMediaReader()
  const settings = pdfSettings()

  // OpenAI Chat Completions: text-only tool message, then a user follow-up carrying file + note.
  const chat = { model: 'gpt-6-luna', messages: [
    { role: 'user', content: [{ type: 'text', text: 'read the attachment' }] },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_pdf', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: toolEnvelope },
  ] }
  const chatResult = await transformChatBody(chat, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(chatResult, { changed: true, mediaCount: 1 })
  assert.equal(chat.messages.length, 4)
  const chatTool = chat.messages[2]
  assert.equal(chatTool.role, 'tool')
  assert.equal(chatTool.tool_call_id, 'c1')
  assert.ok(Array.isArray(chatTool.content))
  assert.deepEqual(chatTool.content.map(p => p.type), ['text'])
  assert.equal(chatTool.content[0].text, envelopeBody)
  const chatFollowUp = chat.messages[3]
  assert.equal(chatFollowUp.role, 'user')
  assert.deepEqual(chatFollowUp.content.map(p => p.type), ['text', 'file'])
  assert.match(chatFollowUp.content[0].text, NATIVE_NOTE)
  assert.deepEqual(chatFollowUp.content[1], { type: 'file', file: { filename: 'paper.pdf', file_data: PDF_DATA_URL } })
  assert.ok(!JSON.stringify(chat.messages.slice(1)).includes(MEDIA_TOOL_TAG))

  // OpenAI Responses: output stays a content-part array with input_file appended.
  const responses = { model: 'gpt-6-luna', input: [
    { role: 'system', content: [{ type: 'input_text', text: 'be brief' }] },
    { role: 'user', content: [{ type: 'input_text', text: 'read the attachment' }] },
    { type: 'function_call_output', call_id: 'c1', output: toolEnvelope },
  ] }
  const responsesResult = await transformResponsesBody(responses, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(responsesResult, { changed: true, mediaCount: 1 })
  assert.equal(responses.input.length, 3)
  const toolItem = responses.input[2]
  assert.equal(toolItem.type, 'function_call_output')
  assert.equal(toolItem.call_id, 'c1')
  assert.deepEqual(toolItem.output.map(p => p.type), ['input_text', 'input_file'])
  assert.equal(toolItem.output[0].text, envelopeBody)
  assert.deepEqual(toolItem.output[1], { type: 'input_file', filename: 'paper.pdf', file_data: PDF_DATA_URL })
  assert.ok(!JSON.stringify(toolItem).includes(MEDIA_TOOL_TAG))
  assert.ok(responses.input[0].content.some(p => typeof p.text === 'string' && p.text.includes(GUIDANCE_TAG)))

  // Anthropic Messages: tool_result keeps clean text, an adjacent user message carries the document block.
  const anthropic = { model: 'claude-haiku-5-5', messages: [
    { role: 'user', content: [{ type: 'text', text: 'read the attachment' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'read_pdf', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: toolEnvelope }] },
  ] }
  const anthropicResult = await transformAnthropicBody(anthropic, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(anthropicResult, { changed: true, mediaCount: 1 })
  assert.equal(anthropic.messages.length, 4)
  const resultBlock = anthropic.messages[2].content[0]
  assert.equal(resultBlock.type, 'tool_result')
  assert.equal(resultBlock.tool_use_id, 't1')
  assert.equal(resultBlock.content, envelopeBody)
  const anthropicFollowUp = anthropic.messages[3]
  assert.equal(anthropicFollowUp.role, 'user')
  assert.deepEqual(anthropicFollowUp.content.map(b => b.type), ['text', 'document'])
  assert.match(anthropicFollowUp.content[0].text, NATIVE_NOTE)
  assert.deepEqual(anthropicFollowUp.content[1], { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: PDF_BASE64 } })
  assert.ok(!JSON.stringify(anthropic.messages.slice(1)).includes(MEDIA_TOOL_TAG))
  assert.ok(anthropic.system.includes(GUIDANCE_TAG))

  // Anthropic tool_result whose content is a text-block array also strips cleanly.
  const anthropicBlocks = { model: 'claude-haiku-5-5', messages: [
    { role: 'user', content: [{ type: 'text', text: 'read the attachment' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 't2', name: 'read_pdf', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: [{ type: 'text', text: toolEnvelope }] }] },
  ] }
  const anthropicBlocksResult = await transformAnthropicBody(anthropicBlocks, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(anthropicBlocksResult, { changed: true, mediaCount: 1 })
  assert.equal(anthropicBlocks.messages.length, 4)
  assert.deepEqual(anthropicBlocks.messages[2].content[0].content, [{ type: 'text', text: envelopeBody }])
  assert.deepEqual(anthropicBlocks.messages[3].content[1], { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: PDF_BASE64 } })

  // Google generateContent: inlineData PDF goes into functionResponse.parts, response text is cleaned.
  const google = { contents: [
    { role: 'user', parts: [{ text: 'read the attachment' }] },
    { role: 'model', parts: [{ functionCall: { name: 'read_pdf', args: {} } }] },
    { role: 'user', parts: [{ functionResponse: { name: 'read_pdf', response: { output: toolEnvelope } } }] },
  ] }
  const googleResult = await transformGoogleBody(google, UNEXPECTED, { readLocalMedia, cwd: dir, settings, model: 'gemini-4-argon' })
  assert.deepEqual(googleResult, { changed: true, mediaCount: 1 })
  assert.equal(google.contents.length, 3)
  const fr = google.contents[2].parts[0].functionResponse
  assert.equal(fr.response.output, envelopeBody)
  assert.deepEqual(fr.parts, [{ inlineData: { mimeType: 'application/pdf', data: PDF_BASE64 } }])
  assert.ok(!JSON.stringify(google.contents).includes(MEDIA_TOOL_TAG))
  assert.ok(google.systemInstruction.parts.some(p => typeof p.text === 'string' && p.text.includes(GUIDANCE_TAG)))

  // Every tool-result path is one-shot: running the same transform over the converted body adds nothing.
  const reruns = [
    () => transformChatBody(chat, UNEXPECTED, { readLocalMedia, cwd: dir, settings }),
    () => transformResponsesBody(responses, UNEXPECTED, { readLocalMedia, cwd: dir, settings }),
    () => transformAnthropicBody(anthropic, UNEXPECTED, { readLocalMedia, cwd: dir, settings }),
    () => transformAnthropicBody(anthropicBlocks, UNEXPECTED, { readLocalMedia, cwd: dir, settings }),
    () => transformGoogleBody(google, UNEXPECTED, { readLocalMedia, cwd: dir, settings, model: 'gemini-4-argon' }),
  ]
  for (const rerun of reruns) assert.deepEqual(await rerun(), { changed: false, mediaCount: 0 })
  assert.equal(JSON.stringify(chat).split('"type":"file"').length - 1, 1)
  assert.equal(JSON.stringify(anthropic).split('"type":"document"').length - 1, 1)
  assert.equal(JSON.stringify(anthropicBlocks).split('"type":"document"').length - 1, 1)
  assert.equal(responses.input[2].output.filter(p => p.type === 'input_file').length, 1)
  assert.equal(google.contents[2].parts[0].functionResponse.parts.filter(p => p.inlineData?.mimeType === 'application/pdf').length, 1)
})

test('Chat PDF follow-ups trail the whole tool run and existing native parts are not re-attached', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-pdf-parallel-'))
  const pdfPath = join(dir, 'paper.pdf')
  await writeFile(pdfPath, PDF_BYTES)
  const realPdfPath = await realpath(pdfPath)
  const { body: envelopeBody, full: toolEnvelope } = envelopeFor(realPdfPath)
  const readLocalMedia = createLocalMediaReader()
  const settings = pdfSettings()
  const body = { model: 'gpt-6-luna', messages: [
    { role: 'user', content: [{ type: 'text', text: 'read both' }] },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_pdf', arguments: '{}' } }, { id: 'c2', type: 'function', function: { name: 'get_time', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: [{ type: 'text', text: toolEnvelope }] },
    { role: 'tool', tool_call_id: 'c2', content: '12:00' },
  ] }
  const result = await transformChatBody(body, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(result, { changed: true, mediaCount: 1 })
  assert.deepEqual(body.messages.map(m => m.role), ['user', 'assistant', 'tool', 'tool', 'user'])
  assert.equal(body.messages[2].tool_call_id, 'c1')
  assert.equal(body.messages[3].tool_call_id, 'c2')
  assert.deepEqual(body.messages[2].content.map(p => p.type), ['text'])
  assert.equal(body.messages[2].content[0].text, envelopeBody)
  assert.equal(body.messages[3].content, '12:00')
  const followUp = body.messages[4]
  assert.equal(followUp.role, 'user')
  assert.deepEqual(followUp.content.map(p => p.type), ['text', 'file'])
  assert.match(followUp.content[0].text, NATIVE_NOTE)
  assert.deepEqual(followUp.content[1], { type: 'file', file: { filename: 'paper.pdf', file_data: PDF_DATA_URL } })

  const alreadyChat = [{ type: 'text', text: toolEnvelope }, { type: 'file', file: { filename: 'paper.pdf', file_data: PDF_DATA_URL } }]
  const dupChat = { model: 'gpt-6-luna', messages: [{ role: 'tool', tool_call_id: 'c1', content: alreadyChat }] }
  const dupChatResult = await transformChatBody(dupChat, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(dupChatResult, { changed: false, mediaCount: 0 })
  assert.equal(dupChat.messages.length, 1)
  assert.equal(dupChat.messages[0].content.filter(p => p.type === 'file').length, 1)

  const alreadyResponses = [{ type: 'input_text', text: toolEnvelope }, { type: 'input_file', filename: 'paper.pdf', file_data: PDF_DATA_URL }]
  const dupResponses = { model: 'gpt-6-luna', input: [{ type: 'function_call_output', call_id: 'c1', output: alreadyResponses }] }
  const dupResponsesResult = await transformResponsesBody(dupResponses, UNEXPECTED, { readLocalMedia, cwd: dir, settings })
  assert.deepEqual(dupResponsesResult, { changed: false, mediaCount: 0 })
  assert.equal(dupResponses.input.length, 1)
  assert.equal(dupResponses.input[0].output.filter(p => p.type === 'input_file').length, 1)
})

test('modelOverrides and declared modalities gate transforms and the read_pdf tool by provider, model and size', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-pdf-gate-'))
  const pdfPath = join(dir, 'paper.pdf')
  await writeFile(pdfPath, PDF_BYTES)
  const realPdfPath = await realpath(pdfPath)
  const readLocalMedia = createLocalMediaReader()
  const settings = pdfSettings()

  const overrideSettings = normalizeBridgeOptions({ modelOverrides: ['gpt-6-luna: pdf', 'other/gpt-6-luna: pdf'] })
  for (const id of ['gpt-6-luna', 'GPT-6-Luna']) assert.equal(isMediaKindAllowed({ model: id, kind: 'pdf', settings: overrideSettings }), true, id)
  assert.equal(isMediaKindAllowed({ provider: 'other', model: 'gpt-6-luna', kind: 'pdf', settings: overrideSettings }), true)
  for (const id of ['glm-5.3-flash', 'mimo-v2.6-flash', 'unknown-model', '', undefined]) assert.equal(isMediaKindAllowed({ model: id, kind: 'pdf', settings: overrideSettings }), false, String(id))
  assert.equal(isMediaKindAllowed({ model: 'custom-pdf', kind: 'pdf', settings: { modelOverrides: ['custom-pdf: pdf'] } }), true)
  assert.equal(isMediaKindAllowed({ model: 'gpt-6-luna', kind: 'pdf', settings: { modelOverrides: ['gpt-6-luna: pdf'], disabledModels: ['gpt-6-luna'] } }), false)
  assert.equal(isMediaKindAllowed({ model: 'gpt-6-luna', kind: 'pdf', modalities: ['text', 'pdf'], settings: { disabledModels: ['gpt-6-luna'] } }), false)

  // A video-capable but not PDF-capable model leaves every protocol's PDF untouched.
  const chat = { model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text: 'paper.pdf' }] }] }
  assert.deepEqual(await transformChatBody(chat, UNEXPECTED, { readLocalMedia, cwd: dir, settings }), { changed: false, mediaCount: 0 })
  assert.deepEqual(chat.messages[0].content, [{ type: 'text', text: 'paper.pdf' }])
  const responses = { model: 'glm-5.3-flash', input: [{ role: 'user', content: [{ type: 'input_text', text: 'paper.pdf' }] }] }
  assert.deepEqual(await transformResponsesBody(responses, UNEXPECTED, { readLocalMedia, cwd: dir, settings }), { changed: false, mediaCount: 0 })
  assert.equal(responses.input[0].content.length, 1)
  const anthropic = { model: 'qwen3.8-flash', messages: [{ role: 'user', content: 'paper.pdf' }] }
  assert.deepEqual(await transformAnthropicBody(anthropic, UNEXPECTED, { readLocalMedia, cwd: dir, settings }), { changed: false, mediaCount: 0 })
  assert.equal(anthropic.messages[0].content, 'paper.pdf')
  const google = { contents: [{ role: 'user', parts: [{ text: 'paper.pdf' }] }] }
  assert.deepEqual(await transformGoogleBody(google, UNEXPECTED, { readLocalMedia, cwd: dir, settings, model: 'glm-5.3-flash' }), { changed: false, mediaCount: 0 })
  assert.equal(google.contents[0].parts.length, 1)

  // modelOverrides opts a custom model in; disabledModels opts an overridden model out.
  const extraSettings = normalizeBridgeOptions({ modelOverrides: ['custom-pdf: pdf'] })
  const custom = { model: 'custom-pdf', messages: [{ role: 'user', content: [{ type: 'text', text: 'paper.pdf' }] }] }
  assert.deepEqual(await transformChatBody(custom, UNEXPECTED, { readLocalMedia, cwd: dir, settings: extraSettings }), { changed: true, mediaCount: 1 })
  assert.deepEqual(custom.messages[0].content.map(p => p.type), ['text', 'text', 'file'])
  const disabled = { model: 'gpt-6-luna', messages: [{ role: 'user', content: [{ type: 'text', text: 'paper.pdf' }] }] }
  assert.deepEqual(await transformChatBody(disabled, UNEXPECTED, { readLocalMedia, cwd: dir, settings: pdfSettings({ disabledModels: ['gpt-6-luna'] }) }), { changed: false, mediaCount: 0 })

  // Per-request maxPdfSizeMiB: an oversized PDF is not attached by the transform path.
  const tooSmall = pdfSettings({ maxPdfSizeMiB: 0.000001 })
  const smallBody = { model: 'gpt-6-luna', messages: [{ role: 'user', content: [{ type: 'text', text: 'paper.pdf' }] }] }
  assert.deepEqual(await transformChatBody(smallBody, UNEXPECTED, { readLocalMedia, cwd: dir, settings: tooSmall }), { changed: true, mediaCount: 0 })
  assert.match(smallBody.messages[0].content[1].text, /was not attached as native PDF document input: .*exceeds the configured size limit/)
  assert.match(smallBody.messages[0].content[1].text, /Media call standard for PDF input — file formats: \.pdf; maximum duration: unlimited; maximum size:/)
  const toolEnvelope = envelopeFor(realPdfPath).full
  const smallTool = { model: 'gpt-6-luna', messages: [{ role: 'tool', tool_call_id: 'c1', content: toolEnvelope }] }
  assert.deepEqual(await transformChatBody(smallTool, UNEXPECTED, { readLocalMedia, cwd: dir, settings: tooSmall }), { changed: false, mediaCount: 0 })
  assert.equal(smallTool.messages.length, 1)

  // read_pdf tool: declared modalities or modelOverrides (provider/model exact vs bare model), disabledModels, and maxPdfSizeMiB.
  const tools = new Map(); const disposers = []
  applyBridge(fakeBridgeContext(tools, disposers), { modelOverrides: ['opencode-go-responses/gpt-6-luna: pdf'] })
  const route = (provider, model) => ({ agent: { session: {}, model: { current: () => ({ provider, model }) } } })
  try {
    await assert.rejects(tools.get('read_pdf').execute({ file_path: realPdfPath }, route('xiaomi', 'mimo-v2.6-flash')), /does not declare pdf input/)
    await assert.rejects(tools.get('read_pdf').execute({ file_path: realPdfPath }, route('opencode-go-google', 'glm-5.3-flash')), /does not declare pdf input/)
    await assert.rejects(tools.get('read_pdf').execute({ file_path: realPdfPath }, route('opencode-go', 'gpt-6-luna')), /does not declare pdf input/)
    const allowedOut = await tools.get('read_pdf').execute({ file_path: realPdfPath }, route('opencode-go-responses', 'gpt-6-luna'))
    assert.match(allowedOut, /<type>pdf<\/type>/)
    assert.ok(allowedOut.includes('application/pdf PDF document, ' + PDF_BYTES.length + ' bytes'))
    const markerLine = allowedOut.split('\n').find(line => line.startsWith(MEDIA_TOOL_TAG + ' '))
    assert.ok(markerLine)
    assert.deepEqual(JSON.parse(markerLine.slice(MEDIA_TOOL_TAG.length + 1)), { kind: 'pdf', path: realPdfPath, name: 'paper.pdf', bytes: PDF_BYTES.length })
  } finally { for (const d of disposers.reverse()) if (typeof d === 'function') d() }

  const sizeTools = new Map(); const sizeDisposers = []
  applyBridge(fakeBridgeContext(sizeTools, sizeDisposers), { modelOverrides: ['gemini-4-argon: pdf'], maxPdfSizeMiB: 0.000001 })
  try {
    await assert.rejects(sizeTools.get('read_pdf').execute({ file_path: realPdfPath }, route('opencode-go-google', 'gemini-4-argon')), /Unable to read pdf: .*exceeds the size limit/)
  } finally { for (const d of sizeDisposers.reverse()) if (typeof d === 'function') d() }
})

test('fetch bridge rewrites PDF-only models for every protocol and forwards disallowed models unchanged', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-pdf-fetch-'))
  await writeFile(join(dir, 'paper.pdf'), PDF_BYTES)
  const seen = []
  const nativeFetch = createNativeMediaFetch(async (url, init) => { seen.push(JSON.parse(init.body)); return new Response('{}') }, UNEXPECTED, { readLocalMedia: createLocalMediaReader(), resolveCwd: () => dir, settings: pdfSettings() })
  const chatUrl = 'https://opencode.ai/inference/go/openai/v1/chat/completions'
  const responsesUrl = 'https://opencode.ai/inference/go/openai/v1/responses'
  const anthropicUrl = 'https://opencode.ai/inference/go/anthropic/v1/messages'
  const googleUrl = 'https://opencode.ai/inference/go/google/v1beta/models/gemini-4-argon:streamGenerateContent?alt=sse'
  await nativeFetch(chatUrl, { method: 'POST', body: JSON.stringify({ model: 'gpt-6-luna', messages: [{ role: 'user', content: [{ type: 'text', text: 'paper.pdf' }] }] }) })
  await nativeFetch(responsesUrl, { method: 'POST', body: JSON.stringify({ model: 'gpt-6-luna', input: [{ role: 'user', content: [{ type: 'input_text', text: 'paper.pdf' }] }] }) })
  await nativeFetch(anthropicUrl, { method: 'POST', body: JSON.stringify({ model: 'claude-haiku-5-5', messages: [{ role: 'user', content: 'paper.pdf' }] }) })
  await nativeFetch(googleUrl, { method: 'POST', body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'paper.pdf' }] }] }) })
  assert.equal(seen.length, 4)
  assert.deepEqual(seen[0].messages[0].content.at(-1), { type: 'file', file: { filename: 'paper.pdf', file_data: PDF_DATA_URL } })
  const fetchedResponsesUser = seen[1].input.find(item => item.role === 'user')
  assert.deepEqual(fetchedResponsesUser.content.at(-1), { type: 'input_file', filename: 'paper.pdf', file_data: PDF_DATA_URL })
  assert.deepEqual(seen[2].messages[0].content.at(-1), { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: PDF_BASE64 } })
  assert.deepEqual(seen[3].contents[0].parts.at(-1), { inlineData: { mimeType: 'application/pdf', data: PDF_BASE64 } })
  const original = JSON.stringify({ model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text: 'paper.pdf' }] }] })
  await nativeFetch(chatUrl, { method: 'POST', body: original })
  assert.equal(JSON.stringify(seen[4]), original)
})
