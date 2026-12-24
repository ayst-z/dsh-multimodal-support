import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { applyGeneration } from '../host/generation.js'

const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

async function makeHost(t, overrides = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'mm-host-tools-'))
  const moHome = path.join(root, 'mo-home')
  await mkdir(path.join(moHome, 'mo-image'), { recursive: true })
  await mkdir(path.join(moHome, 'mo-anything'), { recursive: true })
  const imgFixture = {
    version: 1,
    providers: [{ id: 'minimax-cn', name: 'MiniMax CN', baseUrl: 'https://api.minimax.cn/v1', apiKeyEnv: 'FAKE_IMG_KEY_ENV', adapter: 'openai-images', protocol: 'openai-images', models: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'] }],
    active: { providerId: 'minimax-cn', model: 'MiniMax-H3-Image' },
    defaults: { quality: 'high', auto: true, width: 1024, height: 1024, promptOptimization: true, outputLimit: true, proactiveRead: false, promptPresets: { image: [], audio: [], video: [] } },
  }
  const mediaFixture = {
    version: 1,
    audio: {
      providers: [
        { id: 'minimax-speech', name: 'MiniMax Speech', protocol: 'minimax-speech', baseUrl: 'https://api.minimax.cn/v1', models: ['speech-2.8-hd', 'speech-2.8-turbo'], options: {}, keyRef: 'fake-speech-ref' },
        { id: 'minimax-music', name: 'MiniMax Music', protocol: 'minimax-music', baseUrl: 'https://api.minimax.cn/v1', models: ['music-3.0', 'music-2.6'], options: {}, keyRef: 'fake-music-ref' },
      ],
      active: { providerId: 'minimax-speech', model: 'auto' }, outputLimit: true,
    },
    video: {
      providers: [
        { id: 'minimax-video', name: 'MiniMax Video', protocol: 'minimax-video', baseUrl: 'https://api.minimax.cn', models: ['MiniMax-H3'], options: {}, modelOptions: { 'MiniMax-H3': { options: { duration: null, resolution: null, ratio: null } } }, keyRef: 'fake-video-ref' },
        { id: 'minimax-video-fast', name: 'MiniMax Video Fast', protocol: 'minimax-video-fast', baseUrl: 'https://api.minimax.cn', models: ['MiniMax-H3-Highspeed', 'MiniMax-H3-Lite', 'MiniMax-H3-Max'], options: {}, keyRef: 'fake-vfast-ref' },
      ],
      active: { providerId: 'minimax-video', model: 'auto' }, outputLimit: true,
    },
  }
  await writeFile(path.join(moHome, 'mo-image', 'config.json'), JSON.stringify(imgFixture))
  await writeFile(path.join(moHome, 'mo-anything', 'config.json'), JSON.stringify(mediaFixture))

  const tools = new Map()
  const routes = []
  const sections = []
  const variables = []
  const imageCalls = []
  const mediaCalls = []
  const ctx = {
    logger: { info() {}, warn() {} },
    tools: {
      register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) },
      get(name) { return tools.get(name) },
    },
    effect(fn) { const dispose = fn(); return () => { try { dispose?.() } catch {} } },
    on() {},
    get(service) {
      if (service === 'credentials') return { async resolve() { return { value: 'resolved-fake-api-key' } }, async describe() { return { configured: true } } }
      return undefined
    },
    webServer: { register(route) { routes.push(route); return () => {} }, getOrigin() { return 'http://127.0.0.1:61707' } },
    systemPrompt: {
      section(section) { sections.push(section); return () => {} },
      variable(name, fn) { variables.push({ name, fn }); return () => {} },
    },
  }
  const gen = applyGeneration(ctx, {
    directory: path.join(root, 'own'),
    moDirectory: moHome,
    executeImageApi: async (req) => {
      imageCalls.push(req)
      if (overrides.failNextImage) { overrides.failNextImage = false; throw Object.assign(new Error('upstream 400 rejected'), { status: 400, submissionState: 'rejected' }) }
      return { bytes: TINY_PNG, contentType: 'image/png', model: req.model, size: '1024x1024' }
    },
    generateMedia: async (req) => {
      mediaCalls.push(req)
      return req.providerId.startsWith('minimax-video')
        ? { bytes: Buffer.from('fake-mp4-bytes'), extension: 'mp4' }
        : { bytes: Buffer.from('fake-mp3-bytes'), extension: 'mp3' }
    },
  })
  return { gen, tools, routes, sections, variables, imageCalls, mediaCalls, root, execOf: (session, toolSet) => ({ agent: { session }, toolSet }) }
}

test('registers exactly 8 own generation tools without mo_ names or read tools, and mounts private routes + prompt section', async () => {
  const h = await makeHost()
  await h.gen.store.read()
  assert.deepEqual([...h.tools.keys()].sort(), [
    'audio_edit', 'audio_generate', 'image_edit', 'image_generate', 'image_settings', 'media_settings', 'video_edit', 'video_generate',
  ].sort())
  for (const [name, tool] of h.tools) {
    assert.ok(!name.startsWith('mo_'))
    assert.ok(!/mo_image_|mo_audio_|mo_video_|mo_media_/.test(tool.description), name + ' description must not reference mo_ tool names')
  }
  assert.match(h.tools.get('video_generate').description, /read_video/)
  assert.match(h.tools.get('audio_generate').description, /read_audio/)
  assert.match(h.tools.get('video_generate').description, /ffmpeg.*read_image|read_image.*ffmpeg/s)
  assert.ok(h.routes.some(r => r.path === '/api/dsh-multimodal-support/config' && r.auth === 'required'))
  assert.ok(h.routes.some(r => r.path === '/api/dsh-multimodal-support/files' && r.auth === 'required'))
  assert.equal(h.sections.length, 1)
  assert.equal(h.sections[0].name, 'dsh-multimodal-support:image-prompt')
  const secText = h.sections[0].text({ agent: { session: {} } })
  assert.ok(secText.includes('<dsh-image-prompt>') && secText.includes('MiniMax-H3-Image'))
  assert.ok(!secText.includes('mo_image_'))
  assert.equal(h.variables.length, 1)
})

test('image needsSettings handshake, same-step guard, fixed/Auto model rules, provider check and prompt preset semantics', async () => {
  const h = await makeHost()
  const genTool = h.tools.get('image_generate')
  const settingsTool = h.tools.get('image_settings')
  const session = {}

  const first = await genTool.execute({ preferences: { skipped: true },  prompt: 'a cat', output_count: 1, output_index: 1 }, h.execOf(session, {}))
  assert.equal(first.needsSettings, true)
  assert.equal(h.imageCalls.length, 0)

  const read1 = await settingsTool.execute({ refresh: true }, h.execOf(session, {}))
  assert.equal(read1.model, 'MiniMax-H3-Image')
  assert.equal(read1.provider, 'minimax-cn')
  assert.equal(read1.sizeMode, 'auto')
  assert.ok(typeof read1.revision === 'number')

  // Same step object: settings read in this step cannot be applied by parallel calls in the same step.
  const stepObj = {}
  const s1 = {}
  await settingsTool.execute({}, h.execOf(s1, stepObj))
  const sameStep = await genTool.execute({ preferences: { skipped: true },  prompt: 'cat', output_count: 1, output_index: 1 }, h.execOf(s1, stepObj))
  assert.equal(sameStep.needsSettings, true)

  // Next step proceeds; mismatch provider / model rejected without submitting.
  await assert.rejects(() => genTool.execute({ preferences: { skipped: true },  prompt: 'cat', model: 'other', output_count: 1, output_index: 1 }, h.execOf(s1, {})), /模型|mismatch|配置不匹配/)
  await assert.rejects(() => genTool.execute({ preferences: { skipped: true },  prompt: 'cat', provider: 'someone-else', output_count: 1, output_index: 1 }, h.execOf(s1, {})), /提供商/)
  assert.equal(h.imageCalls.length, 0)

  const ok = await genTool.execute({ preferences: { skipped: true },  prompt: 'cat', size: '1024x1536', output_count: 1, output_index: 1 }, h.execOf(s1, {}))
  assert.ok(ok.path.endsWith('.png'))
  assert.equal(h.imageCalls.length, 1)
  assert.equal(h.imageCalls[0].model, 'MiniMax-H3-Image')
  assert.equal(h.imageCalls[0].size, '1024x1536')
  assert.equal(h.imageCalls[0].apiKey, 'resolved-fake-api-key')
  const md = genTool.output.render({}, ok)
  assert.match(md[0].text, /^!\[.*\]\(http:\/\/127\.0\.0\.1:61707\/api\/dsh-multimodal-support\/files\//)
  const meta = genTool.output.presentationMeta({}, ok)
  assert.equal(meta.dshMultimodalImage.path, ok.path)

  // Repeated calls and omitted output_count now succeed without slot locks.
  const repeat = await genTool.execute({ preferences: { skipped: true }, prompt: 'cat', output_count: 1, output_index: 1 }, h.execOf(s1, {}))
  assert.ok(repeat.path)
  const defaultCount = await genTool.execute({ preferences: { skipped: true }, prompt: 'cat' }, h.execOf(s1, {}))
  assert.ok(defaultCount.path, 'omitted output_count defaults to 1')

  // Batch output_count=2 submits concurrently without batch_confirmation; deprecated fields are ignored.
  const s3 = {}
  await settingsTool.execute({ refresh: true }, h.execOf(s3, {}))
  const beforeBatch = h.imageCalls.length
  const batchOut = await genTool.execute({ preferences: { skipped: true }, prompt: 'batch', output_count: 2, output_index: 1 }, h.execOf(s3, {}))
  assert.equal(batchOut.batch_confirmation, undefined)
  assert.equal(batchOut.total, 2)
  assert.equal(batchOut.succeeded, 2)
  assert.ok(batchOut.items.every(i => i.ok && i.payload.path))
  assert.equal(h.imageCalls.length, beforeBatch + 2)
  assert.match(genTool.output.render({}, batchOut).map(b => b.text || '').join('\n'), /已生成 2\/2 张图片/)

  // Delta & unchanged & refresh semantics on image_settings.
  const s4 = {}
  const full = await settingsTool.execute({}, h.execOf(s4, {}))
  assert.equal(full.revision, 1)
  const unchanged = await settingsTool.execute({}, h.execOf(s4, {}))
  assert.equal(unchanged.unchanged, true)
  const cfgNow = await h.gen.store.read()
  await h.gen.store.saveSections({ behavior: { ...cfgNow.behavior, imageDefaults: { ...cfgNow.behavior.imageDefaults, promptOptimization: cfgNow.behavior.imageDefaults?.promptOptimization === false } } })
  const delta = await settingsTool.execute({}, h.execOf(s4, {}))
  assert.equal(delta.baseRevision, 1)
  assert.ok(delta.changes && Object.keys(delta.changes).length > 0, 'delta carries changed fields')
  const refreshed = await settingsTool.execute({ refresh: true }, h.execOf(s4, {}))
  assert.ok(refreshed.model && !refreshed.unchanged)

  // Auto mode: catalog exposes models & editModelIndexes; generate requires a catalog model.
  const cfgAuto = await h.gen.store.read()
  await h.gen.store.saveSections({ active: { image: { providerId: 'minimax-cn', modelId: 'auto' } } })
  const catalog = await settingsTool.execute({ refresh: true }, h.execOf({}, {}))
  assert.equal(catalog.model, 'auto')
  assert.deepEqual(catalog.models, ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'])
  assert.ok(Array.isArray(catalog.editModelIndexes) || catalog.editModelIndexes === 'all')
  assert.ok(!('editModels' in catalog))
  const autoOut = await genTool.execute({ preferences: { skipped: true },  prompt: 'bird', model: 'MiniMax-H3-Image-Highspeed', output_count: 1, output_index: 1 }, {})
  assert.equal(autoOut.model, 'MiniMax-H3-Image-Highspeed')
  await assert.rejects(() => genTool.execute({ preferences: { skipped: true },  prompt: 'bird', output_count: 1, output_index: 1 }, {}), /Auto 模式/)
  await assert.rejects(() => genTool.execute({ preferences: { skipped: true },  prompt: 'bird', model: 'not-in-list', output_count: 1, output_index: 1 }, {}), /Auto 模式/)
})

test('image_edit reference gate and media_settings promptGuide/options + media Auto/fixed, reference and presentationMeta contracts', async () => {
  const h = await makeHost()
  const editImg = h.tools.get('image_edit')
  await assert.rejects(() => editImg.execute({ preferences: { skipped: true },  prompt: 'change sky', output_count: 1, output_index: 1 }, {}), /参考图/)
  const refFile = path.join(h.root, 'ref.png')
  await writeFile(refFile, TINY_PNG)
  const edited = await editImg.execute({ preferences: { skipped: true },  prompt: '把背景改成蓝色，其余保持不变', images: [refFile], output_count: 1, output_index: 1 }, {})
  assert.ok(edited.path)
  assert.equal(h.imageCalls[0].kind, 'edit')
  assert.equal(h.imageCalls[0].images.length, 1)
  assert.ok(Buffer.isBuffer(h.imageCalls[0].images[0].buffer) || h.imageCalls[0].images[0].buffer instanceof Uint8Array)

  // Reference image validation rejects non-image file contents.
  const badRef = path.join(h.root, 'bad.png')
  await writeFile(badRef, 'not a png at all')
  await assert.rejects(() => editImg.execute({ preferences: { skipped: true },  prompt: 'x', images: [badRef], output_count: 1, output_index: 1 }, {}), /不是有效图片/)

  const ms = h.tools.get('media_settings')
  // Candidate query for MiniMax-H3 returns Auto options (duration/resolution/ratio set to null in fixture) and promptGuide.
  const videoCand = (await ms.execute({ kind: 'video', model: 'MiniMax-H3' }, {})).video
  assert.equal(videoCand.model, 'MiniMax-H3')
  assert.equal(typeof videoCand.promptGuide, 'string')
  assert.ok(videoCand.promptGuide.length > 10)
  assert.ok('duration' in (videoCand.options || {}), 'null option override is delegated as Auto parameter')

  const audioCatalog = await ms.execute({ kind: 'audio' }, {})
  assert.equal(audioCatalog.audio.model, 'auto')
  assert.deepEqual(audioCatalog.audio.models, ['speech-2.8-hd', 'speech-2.8-turbo'])
  await assert.rejects(() => ms.execute({ model: 'speech-2.8-hd' }, {}), /kind/)

  const audioGen = h.tools.get('audio_generate')
  const audioEdit = h.tools.get('audio_edit')
  const videoGen = h.tools.get('video_generate')
  const videoEdit = h.tools.get('video_edit')

  // Reference misuse gates run before handoff and before network.
  await assert.rejects(() => audioGen.execute({ preferences: { skipped: true },  prompt: 'hi', audios: ['https://x.test/a.mp3'] }, {}), /audio_edit/)
  await assert.rejects(() => audioEdit.execute({ preferences: { skipped: true },  prompt: 'hi' }, {}), /audios/)
  await assert.rejects(() => videoGen.execute({ preferences: { skipped: true },  prompt: 'hi', images: [refFile] }, {}), /video_edit/)
  await assert.rejects(() => videoEdit.execute({ preferences: { skipped: true },  prompt: 'hi' }, {}), /参考/)

  // Model Auto enforcement without session handoff (exec without session).
  await assert.rejects(() => audioGen.execute({ preferences: { skipped: true },  prompt: '你好', output_count: 1, output_index: 1 }, {}), /Model Auto/)
  await assert.rejects(() => audioGen.execute({ preferences: { skipped: true },  prompt: '你好', model: 'unknown-model', output_count: 1, output_index: 1 }, {}), /Model Auto/)
  const okAudio = await audioGen.execute({ preferences: { skipped: true },  prompt: '你好世界', model: 'speech-2.8-hd', output_count: 1, output_index: 1 }, {})
  assert.ok(okAudio.path.endsWith('.mp3'))
  assert.equal(h.mediaCalls.at(-1).providerId, 'minimax-speech')
  assert.equal(h.mediaCalls.at(-1).apiKey, 'resolved-fake-api-key')
  assert.equal(audioGen.output.presentationMeta({}, okAudio).dshMultimodalMedia.kind, 'audio')
  assert.match(audioGen.output.presentationMeta({}, okAudio).dshMultimodalMedia.url, /^\/api\/dsh-multimodal-support\/files\//)

  // Invalid Auto option rejected before submission.
  const beforeBadOpt = h.mediaCalls.length
  await assert.rejects(() => audioGen.execute({ preferences: { skipped: true },  model: 'speech-2.8-hd', prompt: '你好', options: { totallyUnknownOption: 123 }, output_count: 1, output_index: 1 }, {}), /Unsupported option|Media settings mismatch/)
  assert.equal(h.mediaCalls.length, beforeBadOpt)

  // Video Auto + options + presentationMeta duration shape.
  const okVideo = await videoGen.execute({ preferences: { skipped: true },  prompt: '海浪拍打礁石', model: 'MiniMax-H3', output_count: 1, output_index: 1 }, {})
  assert.ok(okVideo.path.endsWith('.mp4'))
  const vmeta = videoGen.output.presentationMeta({}, okVideo)
  assert.equal(vmeta.dshMultimodalMedia.kind, 'video')
  assert.ok(vmeta.dshMultimodalMedia.token)
  assert.equal(videoGen.output.render({}, { ...okVideo, needsSettings: true }).length, 1)

  // Media needsSettings handshake with a session.
  const msession = {}
  const handoff = await videoGen.execute({ preferences: { skipped: true },  prompt: 'cat runs', model: 'MiniMax-H3' }, h.execOf(msession, {}))
  assert.equal(handoff.needsSettings, true)
  assert.equal(h.mediaCalls.length, 2, 'no new media submission during needsSettings handoff')
  await ms.execute({ kind: 'video' }, h.execOf(msession, {}))
  const afterRead = await videoGen.execute({ preferences: { skipped: true },  prompt: 'cat runs', model: 'MiniMax-H3', output_count: 1, output_index: 1 }, h.execOf(msession, {}))
  assert.ok(afterRead.path)

  // Fixed model mode: omit model succeeds; mismatched model is rejected.
  const cfgFixed = await h.gen.store.read()
  await h.gen.store.saveSections({ active: { video: { providerId: 'minimax-video', modelId: 'MiniMax-H3' } } })
  await assert.rejects(() => videoGen.execute({ preferences: { skipped: true },  prompt: 'x', model: 'MiniMax-H3-Highspeed', output_count: 1, output_index: 1 }, {}), /fixed|fixed model|fixed the model|当前/)
  const fixedOk = await videoGen.execute({ preferences: { skipped: true },  prompt: 'x', output_count: 1, output_index: 1 }, {})
  assert.equal(fixedOk.model, 'MiniMax-H3')
})
