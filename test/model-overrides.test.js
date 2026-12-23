import assert from 'node:assert/strict'
import test from 'node:test'
import { MultimodalConfig } from '../config.js'
import { createNativeMediaFetch } from '../media.js'
import { createWorkingDirectoryBridge } from '../multimodal.js'
import { isMediaKindAllowed, isModelDisabled, modelOverrideKinds, normalizeBridgeOptions, parseModelOverride } from '../options.js'

test('parseModelOverride splits on the first colon and validates target and modalities', () => {
  assert.deepEqual(parseModelOverride(' MyModel: video, pdf '), { target: 'mymodel', provider: null, model: 'mymodel', kinds: ['video', 'pdf'] })
  assert.deepEqual(parseModelOverride(' Prov/Model-X: audio '), { target: 'prov/model-x', provider: 'prov', model: 'model-x', kinds: ['audio'] })
  for (const bad of ['', '   ', 'noColon', ': video', 'x:', 'x: image', 'x: video,', 'x: video,,pdf', 'x: video,video', 'a/b/c: video', 'p/: video', '/m: video', 'bad target: video', 'x:y: video', null, 42]) {
    assert.throws(() => parseModelOverride(bad), undefined, String(bad))
  }
})

test('modelOverrides matching: provider/model exact vs bare model cross-provider, union of matching entries', () => {
  const list = ['shared: video', 'prov-a/shared: pdf', 'other-only/x: audio']
  assert.deepEqual([...modelOverrideKinds(list, 'prov-a', 'shared')].sort(), ['pdf', 'video'])
  assert.deepEqual([...modelOverrideKinds(list, 'prov-b', 'shared')], ['video'])
  assert.deepEqual([...modelOverrideKinds(list, undefined, 'shared')], ['video'])
  assert.deepEqual([...modelOverrideKinds(list, 'prov-a', 'SHARED')].sort(), ['pdf', 'video']) // case-insensitive
  assert.equal(modelOverrideKinds(['prov-a/shared: pdf'], undefined, 'shared').size, 0)
})

test('MultimodalConfig modelOverrides schema rejects invalid lists, ignores legacy extra* keys, and survives toJSON rebuild', () => {
  const good = MultimodalConfig({ modelOverrides: ['m: video,pdf', 'prov/m2: audio'] })
  assert.deepEqual(good.modelOverrides.get(), ['m: video,pdf', 'prov/m2: audio'])
  const badLists = [[''], ['  '], ['x: image'], ['x: video', 'x: pdf'], ['x: video', 'x: video'], ['x: pdf,'], ['bad'], ['x: audio,video', 'X: video']]
  for (const bad of badLists) assert.throws(() => MultimodalConfig({ modelOverrides: bad }), undefined, JSON.stringify(bad))
  assert.throws(() => MultimodalConfig({ modelOverrides: 'x: video' }))

  // Legacy residual keys are stripped cleanly instead of failing load.
  const legacy = MultimodalConfig({ extraVideoModels: ['a'], extraAudioModels: ['b'], extraPdfModels: ['c'] })
  assert.equal('extraVideoModels' in MultimodalConfig.dict, false)
  assert.deepEqual(legacy.modelOverrides.get(), [])
  assert.deepEqual(normalizeBridgeOptions(legacy).modelOverrides, []) // residual keys ignored at runtime
  assert.equal(isMediaKindAllowed({ model: 'a', kind: 'video', settings: { extraVideoModels: ['a'] } }), false)

  // Settings service serializes schemas via toJSON() and rebuilds the transform from source text.
  const json = JSON.stringify(MultimodalConfig.toJSON())
  const cbMatch = json.match(/"callback":"((?:\\.|[^"\\])*)"/g) ?? []
  assert.ok(cbMatch.length >= 1, 'modelOverrides transform callback is serialized as source')
  const sources = cbMatch.map(m => JSON.parse('"' + m.slice('"callback":"'.length, -1) + '"'))
  const ours = sources.find(s => s.includes('validateModelOverrides'))
  assert.ok(ours, 'found self-contained modelOverrides validator source')
  const rebuilt = (0, eval)('(' + ours + ')')
  assert.doesNotThrow(() => rebuilt(['ok/model: video']))
  assert.throws(() => rebuilt(['bad: image']))
})

test('judgment chain: (declared OR override) AND NOT disabledModels', () => {
  const settings = { modelOverrides: ['m: pdf'], disabledModels: [] }
  assert.equal(isMediaKindAllowed({ model: 'm', kind: 'video', modalities: ['video'], settings }), true)
  assert.equal(isMediaKindAllowed({ model: 'm', kind: 'pdf', modalities: ['video'], settings }), true)
  assert.equal(isMediaKindAllowed({ model: 'm', kind: 'audio', modalities: ['video'], settings }), false)
  const blocked = { modelOverrides: ['m: pdf'], disabledModels: ['M'] }
  assert.equal(isModelDisabled('p', 'm', blocked), true)
  assert.equal(isMediaKindAllowed({ provider: 'p', model: 'm', kind: 'pdf', modalities: ['pdf', 'video'], settings: blocked }), false)
})

test('createWorkingDirectoryBridge resolves, caches and failure-falls-back model modalities through llm/stream wrap', async () => {
  const calls = []
  const llm = { async resolveModelInfo(provider, model) {
    calls.push(provider + '/' + model)
    if (model === 'flaky' && calls.filter(c => c === provider + '/' + model).length === 1) throw new Error('catalog unavailable')
    return { inputModalities: model === 'vid' ? ['text', 'video'] : ['text'] }
  } }
  const ctx = { get(name) { return name === 'llm' ? llm : undefined } }
  const bridge = createWorkingDirectoryBridge(ctx)
  async function runOnce(provider, model) {
    const seen = []
    const source = (async function* () {
      await Promise.resolve()
      seen.push({ modalities: bridge.currentModalities(), provider: bridge.currentProvider() })
      yield 'chunk'
    })()
    const out = []
    for await (const item of bridge.wrap({ provider, model }, () => source)) out.push(item)
    assert.deepEqual(out, ['chunk'])
    return seen[0]
  }
  assert.deepEqual(await runOnce('prov', 'vid'), { modalities: ['text', 'video'], provider: 'prov' })
  assert.deepEqual(await runOnce('prov', 'vid'), { modalities: ['text', 'video'], provider: 'prov' })
  assert.equal(calls.filter(c => c === 'prov/vid').length, 1, 'resolveModelInfo memoized per provider/model')
  assert.deepEqual(await runOnce('prov', 'flaky'), { modalities: undefined, provider: 'prov' }, 'failure falls back to undefined instead of throwing')
  assert.deepEqual(await runOnce('prov', 'flaky'), { modalities: ['text'], provider: 'prov' }, 'failure is not cached forever; later request retries')
})

test('fetch bridge uses declared modalities from the request context and forwards unapproved or matrix-blocked media unchanged', async () => {
  const sent = []
  const fakeReader = async (candidate) => ({
    data: Buffer.from(candidate.endsWith('.wav') ? 'RIFFfake' : 'ftypisomfake'),
    path: candidate,
    media: candidate.endsWith('.wav') ? { kind: 'audio', format: 'wav', mime: 'audio/wav' } : { kind: 'video', format: 'mp4', mime: 'video/mp4' },
  })
  const native = createNativeMediaFetch(async (url, init) => { sent.push(init.body); return new Response('{}') }, async () => { throw new Error('none') }, {
    readLocalMedia: fakeReader,
    settings: { allowUnknownDuration: true, maxVideoDurationSeconds: 0, maxAudioDurationSeconds: 0 },
    resolveModalities: () => ['video'],
    resolveProvider: () => 'prov-a',
  })
  const chatUrl = 'https://opencode.ai/inference/go/openai/v1/chat/completions'
  await native(chatUrl, { method: 'POST', body: JSON.stringify({ model: 'any-model', messages: [{ role: 'user', content: [{ type: 'text', text: 'see clip.mp4' }] }] }) })
  assert.equal(JSON.parse(sent[0]).messages[0].content.at(-1).type, 'video_url', 'declared video modality enables bridging without overrides')
  const audioBody = JSON.stringify({ model: 'any-model', messages: [{ role: 'user', content: [{ type: 'text', text: 'hear a.wav' }] }] })
  await native(chatUrl, { method: 'POST', body: audioBody })
  assert.equal(sent[1], audioBody, 'undeclared audio without override is not bridged')

  const anthropicSent = []
  const anthropicNative = createNativeMediaFetch(async (url, init) => { anthropicSent.push(init.body); return new Response('{}') }, async () => { throw new Error('none') }, {
    readLocalMedia: fakeReader,
    settings: { allowUnknownDuration: true, maxAudioDurationSeconds: 0, modelOverrides: ['m: audio'] },
    resolveModalities: () => ['audio'],
  })
  const anthropicAudio = JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'hear a.wav' }] })
  await anthropicNative('https://opencode.ai/inference/go/anthropic/v1/messages', { method: 'POST', body: anthropicAudio })
  assert.equal(anthropicSent[0], anthropicAudio, 'Anthropic protocol matrix blocks audio even with modality + override')
})
