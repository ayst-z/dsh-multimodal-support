import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  GUIDANCE_TAG,
  MEDIA_TOOL_TAG,
  bridgeProtocolForUrl,
  createLocalMediaReader,
  createNativeMediaFetch,
  googleModelFromUrl,
  isAudioMediaModel,
  isNativeMediaModel,
  transformAnthropicBody,
  transformGoogleBody,
  transformResponsesBody,
} from '../media.js'

const UNCHECKED = { allowUnknownDuration: true, maxVideoDurationSeconds: 0, maxAudioDurationSeconds: 0, includeHistory: true }

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'mm-proto-'))
  await writeFile(join(dir, 'clip.mp4'), Buffer.from('ftypisom-test-video'))
  await writeFile(join(dir, 'voice.wav'), Buffer.from('RIFF-test-audio'))
  return { dir, readLocalMedia: createLocalMediaReader() }
}

function marker(kind, name) {
  return [MEDIA_TOOL_TAG, JSON.stringify({ kind, path: name, name })].join(String.fromCharCode(10))
}

test('protocol classifier recognises bridged endpoint families only', () => {
  assert.equal(bridgeProtocolForUrl('https://opencode.ai/inference/go/openai/v1/chat/completions'), 'chat')
  assert.equal(bridgeProtocolForUrl('https://opencode.ai/inference/go/openai/v1/responses'), 'responses')
  assert.equal(bridgeProtocolForUrl('https://opencode.ai/inference/go/anthropic/v1/messages'), 'anthropic')
  assert.equal(bridgeProtocolForUrl('https://opencode.ai/inference/go/google/v1beta/models/gemini-4-argon:generateContent'), 'google')
  assert.equal(bridgeProtocolForUrl('https://opencode.ai/inference/go/google/v1beta/models/gemini-4-argon:streamGenerateContent?alt=sse'), 'google')
  assert.equal(bridgeProtocolForUrl('https://api.xiaomimimo.com/v1/responses'), 'responses')
  assert.equal(bridgeProtocolForUrl('https://api.moonshot.cn/v1/responses'), undefined)
  assert.equal(bridgeProtocolForUrl('http://opencode.ai/chat/completions'), undefined)
  assert.equal(bridgeProtocolForUrl('https://opencode.ai/v1/embeddings'), undefined)
  assert.equal(googleModelFromUrl('https://opencode.ai/inference/go/google/v1beta/models/gemini-4-argon:streamGenerateContent?alt=sse'), 'gemini-4-argon')
})

test('allowlists cover every bridged video/audio model and not unverified responses video', () => {
  for (const id of ['qwen3.8-flash', 'qwen4-max', 'minimax-m3', 'gemini-4-argon', 'mimo-v2.6-pro-ultraspeed']) assert.equal(isNativeMediaModel(id), true, id)
  assert.equal(isNativeMediaModel('muse-ember-1.1'), false)
  assert.equal(isAudioMediaModel('gemini-4-argon'), true)
  assert.equal(isAudioMediaModel('mimo-v2.6-pro-ultraspeed'), true)
  assert.equal(isAudioMediaModel('qwen3.8-flash'), false)
})

test('Anthropic messages user text gets a native base64 video block and guidance', async () => {
  const { dir, readLocalMedia } = await fixture()
  const body = { model: 'qwen3.8-flash', system: [{ type: 'text', text: 'be brief' }], messages: [{ role: 'user', content: [{ type: 'text', text: '看 clip.mp4' }] }] }
  const r = await transformAnthropicBody(body, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: UNCHECKED })
  assert.equal(r.changed, true)
  assert.equal(r.mediaCount, 1)
  const blocks = body.messages[0].content
  assert.equal(blocks.at(-1).type, 'video')
  assert.equal(blocks.at(-1).source.type, 'base64')
  assert.equal(blocks.at(-1).source.media_type, 'video/mp4')
  assert.equal(blocks.at(-1).source.data, Buffer.from('ftypisom-test-video').toString('base64'))
  assert.ok(body.system.some(b => typeof b.text === 'string' && b.text.includes(GUIDANCE_TAG)))
  assert.ok(body.system.some(b => b.text === 'be brief'))
})

test('Anthropic tool_result media becomes an adjacent follow-up user message', async () => {
  const { dir, readLocalMedia } = await fixture()
  const body = { model: 'minimax-m3', messages: [
    { role: 'user', content: [{ type: 'text', text: 'load it' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'view_video', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: marker('video', 'clip.mp4') }] },
  ] }
  const r = await transformAnthropicBody(body, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: UNCHECKED })
  assert.equal(r.changed, true)
  assert.equal(body.messages.length, 4)
  assert.equal(body.messages[2].content[0].type, 'tool_result')
  const followUp = body.messages[3]
  assert.equal(followUp.role, 'user')
  assert.equal(followUp.content[1].type, 'video')
  assert.equal(followUp.content[0].type, 'text')
})

test('Google contents get inlineData parts and systemInstruction guidance', async () => {
  const { dir, readLocalMedia } = await fixture()
  const body = { contents: [{ role: 'user', parts: [{ text: '看 clip.mp4 和 voice.wav' }] }], systemInstruction: 'be brief' }
  const r = await transformGoogleBody(body, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: UNCHECKED, model: 'gemini-4-argon' })
  assert.equal(r.mediaCount, 2)
  const parts = body.contents[0].parts
  const inline = parts.filter(p => p.inlineData)
  assert.equal(inline.length, 2)
  assert.deepEqual(inline.map(p => p.inlineData.mimeType).sort(), ['audio/wav', 'video/mp4'])
  assert.ok(body.systemInstruction.parts[0].text.includes(GUIDANCE_TAG))
  assert.ok(body.systemInstruction.parts[0].text.startsWith('be brief'))
})

test('Google functionResponse carries media inside functionResponse.parts', async () => {
  const { dir, readLocalMedia } = await fixture()
  const body = { contents: [
    { role: 'user', parts: [{ text: 'load it' }] },
    { role: 'model', parts: [{ functionCall: { name: 'view_video', args: {} } }] },
    { role: 'user', parts: [{ functionResponse: { name: 'view_video', response: { output: marker('video', 'clip.mp4') } } }] },
  ] }
  const r = await transformGoogleBody(body, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: UNCHECKED, model: 'gemini-4-argon' })
  assert.equal(r.mediaCount, 1)
  const fr = body.contents[2].parts[0].functionResponse
  assert.equal(fr.parts.length, 1)
  assert.equal(fr.parts[0].inlineData.mimeType, 'video/mp4')
})

test('Responses input gets input_video / input_audio parts for MiMo', async () => {
  const { dir, readLocalMedia } = await fixture()
  const body = { model: 'mimo-v2.6-flash', input: [{ role: 'user', content: [{ type: 'input_text', text: '看 clip.mp4 和 voice.wav' }] }] }
  const r = await transformResponsesBody(body, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: UNCHECKED })
  assert.equal(r.mediaCount, 2)
  const user = body.input.find(i => i.role === 'user')
  const parts = user.content
  const video = parts.find(p => p.type === 'input_video')
  const audio = parts.find(p => p.type === 'input_audio')
  assert.ok(video.video_url.startsWith('data:video/mp4;base64,'))
  assert.ok(audio.audio_url.startsWith('data:audio/wav;base64,'))
})

test('Responses function_call_output gains a native media part', async () => {
  const { dir, readLocalMedia } = await fixture()
  const body = { model: 'mimo-v2.6-flash', input: [
    { role: 'user', content: [{ type: 'input_text', text: 'load it' }] },
    { type: 'function_call_output', call_id: 'c1', output: marker('audio', 'voice.wav') },
  ] }
  const r = await transformResponsesBody(body, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: UNCHECKED })
  assert.equal(r.mediaCount, 1)
  const toolItem = body.input.find(i => i.type === 'function_call_output')
  assert.equal(Array.isArray(toolItem.output), true)
  assert.equal(toolItem.output[1].type, 'input_audio')
})

test('fetch bridge dispatches by endpoint family and leaves non-target hosts untouched', async () => {
  const { dir, readLocalMedia } = await fixture()
  const seen = []
  const nf = createNativeMediaFetch(async (url, init) => { seen.push(typeof url === 'string' ? url : url.url); return new Response('{}') }, async () => { throw new Error('none') }, { readLocalMedia, resolveCwd: () => dir, settings: { maxVideoDurationSeconds: 0, maxAudioDurationSeconds: 0, allowUnknownDuration: true } })

  await nf('https://opencode.ai/inference/go/anthropic/v1/messages', { method: 'POST', body: JSON.stringify({ model: 'qwen3.8-flash', messages: [{ role: 'user', content: [{ type: 'text', text: '看 clip.mp4' }] }] }) })
  await nf('https://opencode.ai/inference/go/google/v1beta/models/gemini-4-argon:streamGenerateContent?alt=sse', { method: 'POST', body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: '看 clip.mp4' }] }] }) })
  await nf('https://api.xiaomimimo.com/v1/responses', { method: 'POST', body: JSON.stringify({ model: 'mimo-v2.6-flash', input: [{ role: 'user', content: [{ type: 'input_text', text: '听 voice.wav' }] }] }) })
  await nf('https://api.moonshot.cn/v1/responses', { method: 'POST', body: JSON.stringify({ model: 'kimi-k3.1-pro', input: [{ role: 'user', content: [{ type: 'input_text', text: '看 clip.mp4' }] }] }) })
  await nf('https://opencode.ai/inference/go/anthropic/v1/messages', { method: 'POST', body: JSON.stringify({ model: 'mimo-v2.6-flash', messages: [{ role: 'user', content: [{ type: 'text', text: '听 voice.wav' }] }] }) })
  assert.equal(seen.length, 5)
  assert.equal(seen[3], 'https://api.moonshot.cn/v1/responses')
})
