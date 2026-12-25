import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { createLocalMediaReader, createNativeMediaFetch, createVerifiedMediaReader } from '../media.js'

const CHAT_URL = 'https://api.kimi.com/coding/v1/chat/completions'
const RESPONSES_URL = 'https://api.kimi.com/coding/v1/responses'
const ANTHROPIC_URL = 'https://api.kimi.com/coding/v1/messages'
const GOOGLE_URL = 'https://opencode.ai/inference/google/v1beta/models/gemini-2.5-flash:generateContent'
const NO_ATTACHMENTS = async () => { throw new Error('no attachment store in this test') }

function makeTinyMp4() {
  const mvhd = Buffer.alloc(28)
  mvhd.writeUInt32BE(28, 0); mvhd.write('mvhd', 4, 'ascii'); mvhd.writeUInt32BE(1000, 20); mvhd.writeUInt32BE(2000, 24)
  const moov = Buffer.alloc(8 + mvhd.length)
  moov.writeUInt32BE(moov.length, 0); moov.write('moov', 4, 'ascii'); mvhd.copy(moov, 8)
  return moov
}

const VIDEO = makeTinyMp4()
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1')
const b64 = buf => buf.toString('base64')
const dataUrl = (mime, buf) => 'data:' + mime + ';base64,' + b64(buf)
const NATIVE_NOTE_VIDEO = '[Native video "clip.mp4" is attached directly below as native model input. Perceive it directly without transcription or frame extraction.]'
const NATIVE_NOTE_PDF = '[Native PDF document "doc.pdf" is attached directly below as native model input. Perceive it directly without transcription or frame extraction.]'
const REGULAR_NOTE_VIDEO = '[A file named "clip.mp4" is attached below as a regular file.]'
const REGULAR_NOTE_PDF = '[A file named "doc.pdf" is attached below as a regular file.]'

async function makeDir() {
  const dir = await mkdtemp(join(tmpdir(), 'mm-fallback-'))
  await writeFile(join(dir, 'clip.mp4'), VIDEO)
  await writeFile(join(dir, 'doc.pdf'), PDF)
  return dir
}

function jsonResponse(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json', ...headers } })
}

function errorBody(message, type = 'invalid_request_error') {
  return { error: { type, message } }
}

// Scripted native fetch: records every HTTP attempt (URL, method, headers, parsed JSON body).
function mockFetch(responses) {
  const calls = []
  const baseFetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init)
    const raw = await req.clone().text()
    calls.push({ url: req.url, method: req.method, headers: new Headers(req.headers), raw, body: JSON.parse(raw) })
    const next = responses[calls.length - 1]
    if (next === undefined) throw new Error('unexpected extra upstream request #' + calls.length)
    if (typeof next === 'function') return next(calls.length)
    return next
  }
  baseFetch.calls = calls
  return baseFetch
}

function bridge(baseFetch, dir, settings, logs = [], readMedia = NO_ATTACHMENTS) {
  return createNativeMediaFetch(baseFetch, readMedia, {
    readLocalMedia: createLocalMediaReader(),
    cwd: dir,
    settings,
    logger: { info() {}, warn(message) { logs.push(message) } },
  })
}

function chatPayload(text = '看看 @clip.mp4') {
  return { model: 'glm-5.3-flash', stream: false, messages: [{ role: 'user', content: [{ type: 'text', text }] }] }
}

const CHAT_SETTINGS = { maxVideoDurationSeconds: 10, modelOverrides: ['glm-5.3-flash: video,pdf'] }

test('内联视频遇 400：自动改为普通 file part 重发一次，并原样返回第二次成功响应', async () => {
  const dir = await makeDir()
  const second = jsonResponse(200, { id: 'chatcmpl-fallback', choices: [{ message: { role: 'assistant', content: 'ok' } }] })
  const baseFetch = mockFetch([jsonResponse(400, errorBody('video input not supported')), second])
  const logs = []
  const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS, logs)
  const payload = chatPayload()
  const response = await nativeFetch(new Request(CHAT_URL, {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: { authorization: 'Bearer test-key', 'content-type': 'application/json', 'x-custom': 'keep-me' },
  }))

  assert.equal(response, second)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { id: 'chatcmpl-fallback', choices: [{ message: { role: 'assistant', content: 'ok' } }] })
  assert.equal(baseFetch.calls.length, 2)
  const [first, retry] = baseFetch.calls

  // First attempt: native video_url was inlined by our transform.
  const firstParts = first.body.messages[0].content
  assert.deepEqual(firstParts.at(-2), { type: 'text', text: NATIVE_NOTE_VIDEO })
  assert.equal(firstParts.at(-1).type, 'video_url')
  assert.equal(firstParts.at(-1).video_url.url, dataUrl('video/mp4', VIDEO))

  // Second attempt: the media part was swapped for the ordinary file part and its
  // native note was rewritten to a regular-file note. Nothing else changed.
  const retryParts = retry.body.messages[0].content
  assert.deepEqual(retryParts.at(-2), { type: 'text', text: REGULAR_NOTE_VIDEO })
  assert.deepEqual(retryParts.at(-1), { type: 'file', file: { filename: 'clip.mp4', file_data: dataUrl('video/mp4', VIDEO) } })
  assert.equal(retryParts.some(part => part.type === 'video_url' || part.type === 'input_audio'), false)
  assert.deepEqual(retryParts.slice(0, -2), firstParts.slice(0, -2))
  assert.deepEqual(retryParts.slice(0, -2), [{ type: 'text', text: '看看 @clip.mp4' }])
  assert.equal(retry.raw.includes('[Native video'), false)
  assert.equal(retryParts.some(part => typeof part.text === 'string' && part.text.includes('[Native video')), false)
  assert.deepEqual({ ...retry.body, messages: undefined }, { ...first.body, messages: undefined })
  assert.equal(retry.body.messages[0].content[0].text, '看看 @clip.mp4')

  // URL, method, headers and model are preserved.
  assert.equal(retry.url, first.url)
  assert.equal(retry.url, CHAT_URL)
  assert.equal(retry.method, 'POST')
  assert.equal(retry.headers.get('authorization'), 'Bearer test-key')
  assert.equal(retry.headers.get('content-type'), 'application/json')
  assert.equal(retry.headers.get('x-custom'), 'keep-me')
  assert.equal(logs.some(line => /retrying once with 1 regular file part/.test(line)), true)
  assert.equal(logs.some(line => /retry succeeded/.test(line)), true)
})

test('URL 字符串 + init 调用形式同样保留 headers/method，并回退成功', async () => {
  const dir = await makeDir()
  const second = jsonResponse(200, { id: 'ok-from-init' })
  const baseFetch = mockFetch([jsonResponse(413, errorBody('request entity too large')), second])
  const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
  const response = await nativeFetch(CHAT_URL, {
    method: 'POST',
    headers: { authorization: 'Bearer init-key', 'x-trace': 'abc' },
    body: JSON.stringify(chatPayload('听 @clip.mp4')),
  })
  assert.equal(response, second)
  assert.equal(baseFetch.calls.length, 2)
  const [first, retry] = baseFetch.calls
  assert.equal(retry.method, 'POST')
  assert.equal(retry.url, CHAT_URL)
  assert.equal(retry.headers.get('authorization'), 'Bearer init-key')
  assert.equal(retry.headers.get('x-trace'), 'abc')
  assert.equal(first.body.messages[0].content.at(-1).type, 'video_url')
  assert.equal(retry.body.messages[0].content.at(-1).type, 'file')
  assert.deepEqual(first.body.messages[0].content.at(-2), { type: 'text', text: NATIVE_NOTE_VIDEO })
  assert.deepEqual(retry.body.messages[0].content.at(-2), { type: 'text', text: REGULAR_NOTE_VIDEO })
})

test('两次都失败：总请求数不超过 2，并原样返回第一次错误响应', async () => {
  const dir = await makeDir()
  const first = jsonResponse(400, errorBody('file too large'))
  const second = jsonResponse(413, errorBody('still too large', 'server_error'))
  const baseFetch = mockFetch([first, second])
  const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(chatPayload()), headers: { authorization: 'Bearer x' } }))
  assert.equal(response, first)
  assert.equal(response.status, 400)
  assert.deepEqual(await response.json(), errorBody('file too large'))
  assert.equal(baseFetch.calls.length, 2)
  assert.equal(baseFetch.calls[1].body.messages[0].content.at(-1).type, 'file')
})

test('回退请求网络抛错时也返回第一次错误响应', async () => {
  const dir = await makeDir()
  const first = jsonResponse(400, errorBody('invalid video', 'invalid_request_error'))
  const baseFetch = mockFetch([first, () => { throw new Error('socket hang up') }])
  const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(chatPayload()) }))
  assert.equal(response, first)
  assert.deepEqual(await response.json(), errorBody('invalid video', 'invalid_request_error'))
  assert.equal(baseFetch.calls.length, 2)
})

function sseStream(chunks, counter) {
  let index = 0
  return new ReadableStream({
    pull(controller) {
      counter.pulls += 1
      if (index < chunks.length) controller.enqueue(new TextEncoder().encode(chunks[index++]))
      else controller.close()
    },
  })
}

test('成功流式响应零影响：原样返回同一对象，不 clone、不读取、不 buffer', async () => {
  const dir = await makeDir()
  const counter = { pulls: 0 }
  const chunks = ['data: {"choices":[{"delta":{"content":"hi"}}]}\n\n', 'data: [DONE]\n\n']
  const streaming = new Response(sseStream(chunks, counter), { status: 200, headers: { 'content-type': 'text/event-stream' } })
  const originalClone = streaming.clone
  let cloned = 0
  streaming.clone = (...args) => { cloned += 1; return originalClone.apply(streaming, args) }
  const baseFetch = mockFetch([streaming])
  const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
  const payload = { ...chatPayload(), stream: true }
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(payload), headers: { accept: 'text/event-stream' } }))

  assert.equal(response, streaming)
  assert.equal(response.bodyUsed, false)
  assert.equal(cloned, 0)
  // Response construction may prefetch one chunk; the bridge itself must not drain the stream.
  assert.ok(counter.pulls <= 1, 'bridge must not buffer the successful stream, pulls=' + counter.pulls)
  const pullsBeforeRead = counter.pulls
  assert.equal(baseFetch.calls.length, 1)
  assert.equal(baseFetch.calls[0].body.messages[0].content.at(-1).type, 'video_url')
  assert.equal(await response.text(), chunks.join(''))
  assert.ok(counter.pulls > pullsBeforeRead, 'remaining chunks are pulled lazily by the caller')
})

test('回退后成功的流式响应也原样透传，不提前读取', async () => {
  const dir = await makeDir()
  const counter = { pulls: 0 }
  const chunks = ['data: {"choices":[{"delta":{"content":"fallback stream"}}]}\n\n', 'data: [DONE]\n\n']
  const streaming = new Response(sseStream(chunks, counter), { status: 200, headers: { 'content-type': 'text/event-stream' } })
  const baseFetch = mockFetch([jsonResponse(413, errorBody('payload too large')), streaming])
  const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify({ ...chatPayload(), stream: true }) }))
  assert.equal(response, streaming)
  assert.equal(response.bodyUsed, false)
  assert.ok(counter.pulls <= 1, 'bridge must not buffer the fallback stream, pulls=' + counter.pulls)
  const pullsBeforeRead = counter.pulls
  assert.equal(baseFetch.calls.length, 2)
  assert.deepEqual(baseFetch.calls[1].body.messages[0].content.at(-2), { type: 'text', text: REGULAR_NOTE_VIDEO })
  assert.equal(baseFetch.calls[1].body.messages[0].content.at(-1).type, 'file')
  assert.equal(await response.text(), chunks.join(''))
  assert.ok(counter.pulls > pullsBeforeRead)
})

test('415 Unsupported Media Type 触发回退，并改写 note 后返回第二次响应', async () => {
  const dir = await makeDir()
  const second = jsonResponse(200, { id: 'recovered-415' })
  const baseFetch = mockFetch([jsonResponse(415, errorBody('Unsupported Media Type')), second])
  const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(chatPayload()) }))
  assert.equal(response, second)
  assert.equal(baseFetch.calls.length, 2)
  assert.equal(baseFetch.calls[0].body.messages[0].content.at(-1).type, 'video_url')
  assert.deepEqual(baseFetch.calls[1].body.messages[0].content.at(-2), { type: 'text', text: REGULAR_NOTE_VIDEO })
  assert.deepEqual(baseFetch.calls[1].body.messages[0].content.at(-1), { type: 'file', file: { filename: 'clip.mp4', file_data: dataUrl('video/mp4', VIDEO) } })
})

test('非媒体 4xx（401/403/404/405/409/429 等）不触发回退，错误响应体保持未读可读', async () => {
  const dir = await makeDir()
  const cases = [
    [401, errorBody('invalid api key', 'authentication_error')],
    [403, errorBody('forbidden', 'permission_error')],
    // Even a media-looking error body must not revive a non-media status.
    [404, errorBody('invalid_request_error: file too large')],
    [405, errorBody('invalid_request_error: method not allowed')],
    [409, errorBody('invalid_request_error: conflict')],
    [429, errorBody('rate limit exceeded', 'rate_limit_exceeded')],
  ]
  for (const [status, body] of cases) {
    const first = jsonResponse(status, body)
    const baseFetch = mockFetch([first])
    const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
    const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(chatPayload()) }))
    assert.equal(response, first, 'status ' + status)
    assert.equal(baseFetch.calls.length, 1, 'status ' + status + ' must not retry')
    assert.equal(baseFetch.calls[0].body.messages[0].content.at(-1).type, 'video_url', 'status ' + status)
    assert.equal(response.bodyUsed, false, 'status ' + status + ' error body must not be read')
    assert.deepEqual(await response.json(), body, 'status ' + status)
  }
})

test('上传句柄附件（note 内嵌在原文本中）回退时同样只改写该 note', async () => {
  const base = await mkdtemp(join(tmpdir(), 'mm-fallback-handle-'))
  const root = join(base, 'attachments', 'v1')
  const sha = createHash('sha256').update(VIDEO).digest('hex')
  const videoPath = join(root, 'files', 'bb', sha, 'clip.mp4')
  await mkdir(dirname(videoPath), { recursive: true })
  await writeFile(videoPath, VIDEO)
  const readMedia = createVerifiedMediaReader(root)
  const second = jsonResponse(200, { id: 'handle-fallback' })
  const baseFetch = mockFetch([jsonResponse(400, errorBody('video input not supported')), second])
  const nativeFetch = bridge(baseFetch, base, CHAT_SETTINGS, [], readMedia)
  const handle = '[File "clip.mp4" (' + VIDEO.length + ' bytes, sha256:' + sha.slice(0, 8) + '): verbatim read-only copy saved at ' + JSON.stringify(videoPath) + '. Read that path with your file tools when its contents are needed; copy it to a writable location before modifying it.]'
  const payload = { model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text: '看看 ' + handle }] }] }
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(payload), headers: { authorization: 'Bearer x' } }))
  assert.equal(response, second)
  assert.equal(baseFetch.calls.length, 2)
  const firstContent = baseFetch.calls[0].body.messages[0].content
  const retryContent = baseFetch.calls[1].body.messages[0].content
  assert.equal(firstContent.length, 2)
  assert.deepEqual(firstContent[0], { type: 'text', text: '看看 ' + NATIVE_NOTE_VIDEO })
  assert.deepEqual(firstContent[1], { type: 'video_url', video_url: { url: dataUrl('video/mp4', VIDEO) } })
  assert.deepEqual(retryContent[0], { type: 'text', text: '看看 ' + REGULAR_NOTE_VIDEO })
  assert.deepEqual(retryContent[1], { type: 'file', file: { filename: 'clip.mp4', file_data: dataUrl('video/mp4', VIDEO) } })
  assert.equal(JSON.stringify(retryContent).includes('[Native video'), false)
})

test('多媒体回退只改写被转换媒体的 note，PDF 的 native note 与 part 保持原样', async () => {
  const dir = await makeDir()
  const second = jsonResponse(200, { id: 'mixed-fallback' })
  const baseFetch = mockFetch([jsonResponse(400, errorBody('video rejected')), second])
  const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(chatPayload('看 @clip.mp4 和 @doc.pdf')) }))
  assert.equal(response, second)
  assert.equal(baseFetch.calls.length, 2)
  const firstParts = baseFetch.calls[0].body.messages[0].content
  const retryParts = baseFetch.calls[1].body.messages[0].content
  assert.deepEqual(firstParts, [
    { type: 'text', text: '看 @clip.mp4 和 @doc.pdf' },
    { type: 'text', text: NATIVE_NOTE_VIDEO },
    { type: 'text', text: NATIVE_NOTE_PDF },
    { type: 'video_url', video_url: { url: dataUrl('video/mp4', VIDEO) } },
    { type: 'file', file: { filename: 'doc.pdf', file_data: dataUrl('application/pdf', PDF) } },
  ])
  assert.deepEqual(retryParts, [
    { type: 'text', text: '看 @clip.mp4 和 @doc.pdf' },
    { type: 'text', text: REGULAR_NOTE_VIDEO },
    { type: 'text', text: NATIVE_NOTE_PDF },
    { type: 'file', file: { filename: 'clip.mp4', file_data: dataUrl('video/mp4', VIDEO) } },
    { type: 'file', file: { filename: 'doc.pdf', file_data: dataUrl('application/pdf', PDF) } },
  ])
  assert.deepEqual(retryParts[4], firstParts[4])
  assert.equal(retryParts.some(part => part.text === NATIVE_NOTE_PDF), true)
  assert.equal(retryParts.some(part => typeof part.text === 'string' && part.text.includes('[Native video')), false)
})

test('未被内联的纯文本请求遇 400 不触发二次发送', async () => {
  const dir = await makeDir()
  const first = jsonResponse(400, errorBody('bad request'))
  const baseFetch = mockFetch([first])
  const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
  const payload = { model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text: '只是一段纯文本，没有媒体。' }] }] }
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(payload), headers: { authorization: 'Bearer x' } }))
  assert.equal(response, first)
  assert.equal(baseFetch.calls.length, 1)
  assert.deepEqual(baseFetch.calls[0].body, payload)
})

test('超过本地桥接体积上限的媒体：不内联、不触发回退，但给模型追加文件格式/时长/体积调用标准提示', async () => {
  const dir = await makeDir()
  const first = jsonResponse(400, errorBody('bad request'))
  const baseFetch = mockFetch([first])
  const nativeFetch = bridge(baseFetch, dir, { ...CHAT_SETTINGS, maxVideoSizeMiB: 0.000001 })
  const payload = chatPayload('大文件 @clip.mp4')
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(payload) }))
  assert.equal(response, first)
  assert.equal(baseFetch.calls.length, 1)
  const raw = baseFetch.calls[0].raw
  assert.equal(raw.includes('video_url'), false, 'oversized video is not inlined')
  assert.ok(raw.includes('was not attached as native video input: file size'), 'explains the size failure')
  assert.ok(raw.includes('Media call standard for video input — file formats: .mp4, .mov, .avi; maximum duration: 10 s; maximum size:'), 'states format, duration and size standards')
  assert.ok(raw.includes('combined media budget per request:'), 'states combined budget standard')
  assert.equal(baseFetch.calls[0].body.messages[0].content.length, 2, 'one text part plus one failure notice')
})

test('5xx 响应体含 invalid_request_error / file too large 信号时触发回退', async () => {
  const dir = await makeDir()
  for (const [label, body] of [
    ['invalid_request_error', errorBody('invalid_request_error: unsupported media', 'invalid_request_error')],
    ['file too large', { error: { message: 'File too large for this endpoint' } }],
  ]) {
    const second = jsonResponse(200, { id: 'recovered-' + label })
    const baseFetch = mockFetch([jsonResponse(500, body), second])
    const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
    const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(chatPayload()) }))
    assert.equal(response, second, label)
    assert.equal(baseFetch.calls.length, 2, label)
    assert.deepEqual(baseFetch.calls[1].body.messages[0].content.at(-2), { type: 'text', text: REGULAR_NOTE_VIDEO }, label)
    assert.equal(baseFetch.calls[1].body.messages[0].content.at(-1).type, 'file', label)
  }
})

test('5xx 响应体没有媒体拒绝信号时不回退，错误响应体仍可读', async () => {
  const dir = await makeDir()
  const first = jsonResponse(500, { error: { type: 'server_error', message: 'internal failure' } })
  const baseFetch = mockFetch([first])
  const nativeFetch = bridge(baseFetch, dir, CHAT_SETTINGS)
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(chatPayload()) }))
  assert.equal(response, first)
  assert.equal(baseFetch.calls.length, 1)
  assert.deepEqual(await response.json(), { error: { type: 'server_error', message: 'internal failure' } })
})

test('Responses：input_video 被拒后回退为 input_file', async () => {
  const dir = await makeDir()
  const second = jsonResponse(200, { id: 'resp-fallback', output: [] })
  const baseFetch = mockFetch([jsonResponse(400, errorBody('unsupported video input')), second])
  const nativeFetch = bridge(baseFetch, dir, { maxVideoDurationSeconds: 10, modelOverrides: ['gpt-5: video'] })
  const payload = { model: 'gpt-5', input: [{ role: 'user', content: [{ type: 'input_text', text: 'watch @clip.mp4' }] }] }
  const response = await nativeFetch(new Request(RESPONSES_URL, { method: 'POST', body: JSON.stringify(payload), headers: { authorization: 'Bearer x' } }))
  assert.equal(response, second)
  assert.equal(baseFetch.calls.length, 2)
  // ensureResponsesGuidance prepends a system item, so the user item is not always first.
  const userContent = body => body.input.find(item => item.role === 'user').content
  const firstParts = userContent(baseFetch.calls[0].body)
  const retryParts = userContent(baseFetch.calls[1].body)
  assert.deepEqual(firstParts.at(-2), { type: 'input_text', text: NATIVE_NOTE_VIDEO })
  assert.deepEqual(firstParts.at(-1), { type: 'input_video', video_url: dataUrl('video/mp4', VIDEO) })
  assert.deepEqual(retryParts.at(-2), { type: 'input_text', text: REGULAR_NOTE_VIDEO })
  assert.deepEqual(retryParts.at(-1), { type: 'input_file', filename: 'clip.mp4', file_data: dataUrl('video/mp4', VIDEO) })
  assert.equal(retryParts.some(part => part.type === 'input_video'), false)
  assert.deepEqual(retryParts.slice(0, -2), firstParts.slice(0, -2))
  assert.deepEqual(retryParts.slice(0, -2), [{ type: 'input_text', text: 'watch @clip.mp4' }])
  const systemOf = body => body.input.find(item => item.role === 'system')
  assert.deepEqual(systemOf(baseFetch.calls[1].body), systemOf(baseFetch.calls[0].body))
  assert.equal(baseFetch.calls[1].raw.includes('[Native video'), false)
})

test('Anthropic：native video 被拒后回退为 document base64', async () => {
  const dir = await makeDir()
  const second = jsonResponse(200, { id: 'msg-fallback', type: 'message', content: [] })
  const baseFetch = mockFetch([jsonResponse(400, errorBody('video block not supported')), second])
  const nativeFetch = bridge(baseFetch, dir, { maxVideoDurationSeconds: 10, modelOverrides: ['k3-256k: video'] })
  const payload = { model: 'k3-256k', max_tokens: 128, messages: [{ role: 'user', content: [{ type: 'text', text: 'watch @clip.mp4' }] }] }
  const response = await nativeFetch(new Request(ANTHROPIC_URL, { method: 'POST', body: JSON.stringify(payload), headers: { 'x-api-key': 'anthropic-key', 'anthropic-version': '2023-06-01' } }))
  assert.equal(response, second)
  assert.equal(baseFetch.calls.length, 2)
  const firstParts = baseFetch.calls[0].body.messages[0].content
  const retryParts = baseFetch.calls[1].body.messages[0].content
  assert.deepEqual(firstParts.at(-2), { type: 'text', text: NATIVE_NOTE_VIDEO })
  assert.deepEqual(firstParts.at(-1), { type: 'video', source: { type: 'base64', media_type: 'video/mp4', data: b64(VIDEO) } })
  assert.deepEqual(retryParts.at(-2), { type: 'text', text: REGULAR_NOTE_VIDEO })
  assert.deepEqual(retryParts.at(-1), { type: 'document', source: { type: 'base64', media_type: 'video/mp4', data: b64(VIDEO) } })
  assert.equal(retryParts.some(part => part.type === 'video'), false)
  assert.deepEqual(retryParts.slice(0, -2), firstParts.slice(0, -2))
  assert.deepEqual(retryParts.slice(0, -2), [{ type: 'text', text: 'watch @clip.mp4' }])
  const retryCall = baseFetch.calls[1]
  assert.equal(retryCall.headers.get('x-api-key'), 'anthropic-key')
  assert.equal(retryCall.headers.get('anthropic-version'), '2023-06-01')
  assert.equal(baseFetch.calls[0].body.system, baseFetch.calls[1].body.system)
  assert.equal(retryCall.raw.includes('[Native video'), false)
})

test('Google：inlineData 本身就是普通内联文件形式，不用 octet-stream 重贴标签、不发重复请求', async () => {
  const dir = await makeDir()
  const first = jsonResponse(400, errorBody('unsupported mime type'))
  const baseFetch = mockFetch([first])
  const nativeFetch = bridge(baseFetch, dir, { maxVideoDurationSeconds: 10, modelOverrides: ['gemini-2.5-flash: video'] })
  const payload = { contents: [{ role: 'user', parts: [{ text: 'watch @clip.mp4' }] }] }
  const response = await nativeFetch(new Request(GOOGLE_URL, { method: 'POST', body: JSON.stringify(payload), headers: { 'x-goog-api-key': 'google-key' } }))
  assert.equal(response, first)
  assert.equal(baseFetch.calls.length, 1)
  const firstParts = baseFetch.calls[0].body.contents[0].parts
  assert.deepEqual(firstParts.at(-2), { text: NATIVE_NOTE_VIDEO })
  assert.deepEqual(firstParts.at(-1), { inlineData: { mimeType: 'video/mp4', data: b64(VIDEO) } })
  assert.equal(baseFetch.calls[0].raw.includes('application/octet-stream'), false)
})

test('PDF 的 native part 本身就是普通文件通道：被拒时不发内容相同的重复请求', async () => {
  const dir = await makeDir()
  const first = jsonResponse(400, errorBody('file too large'))
  const baseFetch = mockFetch([first])
  const nativeFetch = bridge(baseFetch, dir, { maxVideoDurationSeconds: 10, modelOverrides: ['glm-5.3-flash: video,pdf'] })
  const payload = chatPayload('读一下 @doc.pdf')
  const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(payload) }))
  assert.equal(response, first)
  assert.equal(baseFetch.calls.length, 1)
  const parts = baseFetch.calls[0].body.messages[0].content
  assert.deepEqual(parts.at(-1), { type: 'file', file: { filename: 'doc.pdf', file_data: dataUrl('application/pdf', PDF) } })
  assert.deepEqual(await response.json(), errorBody('file too large'))
})

test('console.error 在没有 logger 时记录回退日志', async () => {
  const dir = await makeDir()
  const second = jsonResponse(200, { id: 'ok' })
  const baseFetch = mockFetch([jsonResponse(422, errorBody('unprocessable media type')), second])
  const nativeFetch = createNativeMediaFetch(baseFetch, NO_ATTACHMENTS, { readLocalMedia: createLocalMediaReader(), cwd: dir, settings: CHAT_SETTINGS })
  const lines = []
  const original = console.error
  console.error = (...args) => { lines.push(args.join(' ')) }
  try {
    const response = await nativeFetch(new Request(CHAT_URL, { method: 'POST', body: JSON.stringify(chatPayload()) }))
    assert.equal(response, second)
  } finally {
    console.error = original
  }
  assert.equal(lines.length, 2)
  assert.match(lines[0], /HTTP 422.*retrying once with 1 regular file part/)
  assert.match(lines[1], /retry succeeded after HTTP 422/)
})
