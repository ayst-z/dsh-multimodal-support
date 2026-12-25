import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply as applyBridge } from '../multimodal.js'
import { apply as applySession } from '../opencode-session-header.js'
import { apply as applyGenerationRow, inject as generationInject, resolveGenerationOptions } from '../generation.js'
import { apply as applyRoot } from '../index.js'
import { MultimodalConfig, SessionHeaderConfig } from '../config.js'
import { MEDIA_TOOL_TAG, createLocalMediaReader, createNativeMediaFetch, transformChatBody } from '../media.js'
import { normalizeBridgeOptions, mediaStandardsHint } from '../options.js'

function tinyMp4(seconds = 5) {
  const mvhd = Buffer.alloc(28)
  mvhd.writeUInt32BE(28, 0); mvhd.write('mvhd', 4, 'ascii'); mvhd.writeUInt32BE(1000, 20); mvhd.writeUInt32BE(seconds * 1000, 24)
  const moov = Buffer.alloc(8 + mvhd.length)
  moov.writeUInt32BE(moov.length, 0); moov.write('moov', 4, 'ascii'); mvhd.copy(moov, 8)
  return moov
}

test('manifest has exactly three component rows (bridge, session header, media generation), enabled by default, and schemas have 18+5 volatile fields', async () => {
  const text = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(text, /id: dsh-multimodal\s*\n\s*name: 'dsh-multimodal-support'/)
  assert.match(text, /id: dsh-opencode-session-header\s*\n\s*name: 'dsh-multimodal-support\/opencode-session-header'/)
  assert.match(text, /id: dsh-multimodal-generation\s*\n\s*name: 'dsh-multimodal-support\/generation'/)
  assert.equal((text.match(/^\s*- id: /gm) || []).length, 3, 'bundle patch inserts exactly three component rows')
  assert.doesNotMatch(text, /disabled:\s*true/)
  const b = MultimodalConfig({})
  assert.equal(Object.keys(MultimodalConfig.dict).length, 18)
  assert.equal(b.mediaPreview.get(), true)
  assert.equal(b.mediaAutoplay.get(), false)
  assert.equal(b.maxVideoSizeMiB.get(), 0)
  assert.equal(b.maxAudioSizeMiB.get(), 0)
  assert.equal(b.maxPdfSizeMiB.get(), 0)
  assert.equal(b.maxTotalMediaSizeMiB.get(), 0)
  assert.deepEqual(b.modelOverrides.get(), [])
  for (const gone of ['extraVideoModels', 'extraAudioModels', 'extraPdfModels']) assert.equal(gone in MultimodalConfig.dict, false)
  assert.equal(b.maxVideoDurationSeconds.get(), 600)
  assert.equal(SessionHeaderConfig({}).prefix.get(), 'ses_dsh_')
})

test('model-facing media standards hint lists file format, duration and size (50 MiB video cap example)', () => {
  const settings = normalizeBridgeOptions({ maxVideoSizeMiB: 50 })
  const video = mediaStandardsHint('video', settings)
  assert.match(video, /file formats: \.mp4, \.mov, \.avi/)
  assert.match(video, /maximum duration: 600 s/)
  assert.match(video, /maximum size: 50 MiB per file/)
  assert.match(video, /combined media budget per request: unlimited/)
  const audio = mediaStandardsHint('audio', settings)
  assert.match(audio, /file formats: \.mp3, \.wav, \.m4a, \.aac/)
  assert.match(audio, /maximum duration: 1800 s/)
  assert.match(audio, /maximum size: unlimited per file/)
  const pdf = mediaStandardsHint('pdf', settings)
  assert.match(pdf, /file formats: \.pdf/)
  assert.match(pdf, /maximum duration: unlimited/)
  const all = mediaStandardsHint(undefined, settings)
  assert.ok(all.includes('Media call standard for video input') && all.includes('Media call standard for audio input') && all.includes('Media call standard for PDF input'))
})

test('size, duration, total-budget and switch settings govern inlining and tools', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mm-settings-test-'))
  const vp = join(dir, 'short.mp4')
  const longVp = join(dir, 'long.mp4')
  await writeFile(vp, tinyMp4(5))
  await writeFile(longVp, tinyMp4(60))
  const readLocalMedia = createLocalMediaReader()
  const baseBody = () => ({ model: 'glm-5.3-flash', messages: [{ role: 'user', content: [{ type: 'text', text: '看 short.mp4 和 long.mp4' }] }] })
  const run = async settings => {
    const body = baseBody()
    const r = await transformChatBody(body, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: { modelOverrides: ['glm-5.3-flash: video'], ...settings } })
    return { r, parts: body.messages[0].content }
  }
  const limited = await run({ maxVideoDurationSeconds: 30 })
  assert.equal(limited.r.mediaCount, 1)
  const tooSmall = await run({ maxVideoSizeMiB: 0.000001 })
  assert.equal(tooSmall.r.mediaCount, 0)
  assert.equal(tooSmall.r.changed, true, 'size failure adds model-facing standards notice')
  assert.ok(tooSmall.parts.some(p => p.type === 'text' && p.text.includes('Media call standard for video input')))
  assert.ok(tooSmall.parts.some(p => p.type === 'text' && p.text.includes('maximum duration: 600 s')))
  assert.ok(tooSmall.parts.some(p => p.type === 'text' && p.text.includes('maximum size:')))
  const budget = await run({ maxVideoDurationSeconds: 0, maxTotalMediaSizeMiB: 0.00004 })
  assert.equal(budget.r.mediaCount, 1)
  const off = await run({ enableBridge: false })
  assert.equal(off.r.changed, false)
  const noScan = await run({ autoScanUserPaths: false })
  assert.equal(noScan.r.changed, false)
  const excluded = await run({ disabledModels: ['glm-5.3-flash'] })
  assert.equal(excluded.r.changed, false)
  const undeclared = await transformChatBody(baseBody(), async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: {} })
  assert.equal(undeclared.changed, false) // no static model list and no declared modalities -> untouched

  const hist = await transformChatBody({ model: 'glm-5.3-flash', messages: [
    { role: 'user', content: [{ type: 'text', text: '先看 short.mp4' }] },
    { role: 'user', content: [{ type: 'text', text: '再看 long.mp4' }] },
  ] }, async () => { throw new Error('none') }, { readLocalMedia, cwd: dir, settings: { includeHistory: false, modelOverrides: ['glm-5.3-flash: video'] } })
  assert.equal(hist.mediaCount, 1)

  const hostSwitchCalls = []
  const nf = createNativeMediaFetch(async (url, init) => { hostSwitchCalls.push(init.body); return new Response('ok') }, async () => { throw new Error('none') }, { readLocalMedia, resolveSettings: () => ({ targetHosts: ['relay.example.com'], modelOverrides: ['custom-v: video'] }) })
  const bodyStr = JSON.stringify({ model: 'custom-v', messages: [{ role: 'user', content: [{ type: 'text', text: '看 short.mp4' }] }] })
  await nf('https://relay.example.com/chat/completions', { method: 'POST', body: bodyStr })
  assert.equal(hostSwitchCalls.length, 1)
  await nf('https://opencode.ai/chat/completions', { method: 'POST', body: bodyStr })
  assert.equal(hostSwitchCalls.length, 2) // second call did not rewrite body
  assert.equal(hostSwitchCalls[1], bodyStr)

  // Volatile refs update without re-calling apply (tools read live config)
  let maxSec = 120
  const rawConfig = { enableBridge: { get: () => true }, maxVideoDurationSeconds: { get: () => maxSec }, modelOverrides: ['glm-5.3-flash: video'] }
  const tools = new Map()
  const disposers = []
  const ctx = { logger: { info() {}, warn() {} }, on() {}, get() { return undefined }, effect(fn) { const d = fn(); disposers.push(d); return d }, tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } } }
  try {
    applyBridge(ctx, rawConfig)
    const exec = { agent: { session: {}, model: { current: () => ({ provider: 'opencode-go', model: 'glm-5.3-flash' }) } } }
    const okOut = await tools.get('view_video').execute({ path: longVp }, exec)
    assert.match(okOut, new RegExp(MEDIA_TOOL_TAG.replace(/[\[\]]/g, '\\$&')))
    maxSec = 10 // simulate a settings save updating the volatile ref
    await assert.rejects(tools.get('view_video').execute({ path: longVp }, exec), /exceeds the configured limit of 10s/)
  } finally { for (const d of disposers.reverse()) if (typeof d === 'function') d() }
})

test('session header component reads volatile settings live on every request', () => {
  let prefix = 'p_one_'
  let handler
  const ctx = { on(ev, fn) { handler = fn }, effect() {} }
  applySession(ctx, { prefix: { get: () => prefix }, providers: { get: () => ['opencode-go'] }, matchHost: { get: () => '' }, header: { get: () => 'x-opencode-session' }, traceFile: { get: () => '' } })
  const next = () => 'ok'
  const h1 = new Headers()
  handler({ provider: 'opencode-go', baseURL: 'https://other', sessionId: 'session-abc' }, h1, next)
  assert.equal(h1.get('x-opencode-session'), 'p_one_abc')
  prefix = 'p_two_'
  const h2 = new Headers()
  handler({ provider: 'opencode-go', baseURL: 'https://other', sessionId: 'session-abc' }, h2, next)
  assert.equal(h2.get('x-opencode-session'), 'p_two_abc')
})

test('media generation is its own third component row: root apply only bridges, generation.js registers the 8 tools exactly once', async () => {
  const rootDir = await mkdtemp(join(tmpdir(), 'mm-row-split-'))
  const GEN_TOOLS = ['audio_edit', 'audio_generate', 'image_edit', 'image_generate', 'image_settings', 'media_settings', 'video_edit', 'video_generate']
  const registrations = []
  const makeCtx = () => {
    const tools = new Map()
    const disposers = []
    const ctx = {
      logger: { info() {}, warn() {} },
      on() {},
      get() { return undefined },
      effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return dispose },
      tools: { register(def) { registrations.push(def.name); tools.set(def.name, def); return () => tools.delete(def.name) } },
    }
    return { ctx, tools, disposeAll() { for (const d of disposers.splice(0).reverse()) { try { d() } catch {} } } }
  }

  assert.deepEqual(generationInject, ['tools'])
  assert.deepEqual(resolveGenerationOptions({ directory: 'x' }), { directory: 'x' }, 'row config is used directly')
  assert.deepEqual(resolveGenerationOptions({ generation: { directory: 'x' } }), { directory: 'x' }, 'legacy nested generation object still accepted')
  assert.deepEqual(resolveGenerationOptions(undefined), {})

  // Bundle root keeps its original export surface but no longer mounts generation tools.
  const a = makeCtx()
  try {
    applyRoot(a.ctx, {})
    for (const name of GEN_TOOLS) assert.equal(a.tools.has(name), false, name + ' must not be registered by the bundle root')
    assert.ok(a.tools.has('read_video'), 'bridge tools are still registered by the root row')
  } finally { a.disposeAll() }

  // The third row owns generation: one registration per tool, nothing else.
  const b = makeCtx()
  try {
    const handle = applyGenerationRow(b.ctx, { directory: join(rootDir, 'own'), moDirectory: join(rootDir, 'mo-home') })
    assert.ok(handle && typeof handle.dispose === 'function')
    assert.deepEqual([...b.tools.keys()].sort(), [...GEN_TOOLS].sort())
    for (const name of GEN_TOOLS) assert.equal(registrations.filter(n => n === name).length, 1, name + ' registered exactly once')
    await handle.store.read()
  } finally { b.disposeAll() }
})
