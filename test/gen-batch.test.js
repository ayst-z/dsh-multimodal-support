import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { applyGeneration } from '../host/generation.js'
import { createPricingStore } from '../host/pricing.js'

const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function makeFakeJobs() {
  const records = []
  return {
    records,
    jobs: {
      start(spec) {
        const id = 'batch-job-' + (records.length + 1)
        const job = { id, updateProgress() {}, append() {} }
        const hooks = spec.run(job)
        records.push({ id, spec, hooks })
        return id
      },
    },
  }
}

async function makeBatchHost({ jobs, pricing, imageImpl, mediaImpl } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'mm-gen-batch-'))
  const moHome = path.join(root, 'mo-home')
  await mkdir(path.join(moHome, 'mo-image'), { recursive: true })
  await mkdir(path.join(moHome, 'mo-anything'), { recursive: true })
  await writeFile(path.join(moHome, 'mo-image', 'config.json'), JSON.stringify({
    version: 1,
    providers: [{ id: 'minimax-cn', name: 'MiniMax CN', baseUrl: 'https://api.minimax.cn/v1', apiKeyEnv: 'FAKE_IMG_KEY_ENV', adapter: 'openai-images', protocol: 'openai-images', models: ['MiniMax-H3-Image'] }],
    active: { providerId: 'minimax-cn', model: 'MiniMax-H3-Image' },
    defaults: { quality: 'high', auto: true, outputLimit: false, promptOptimization: true, promptPresets: { image: [], audio: [], video: [] } },
  }))
  await writeFile(path.join(moHome, 'mo-anything', 'config.json'), JSON.stringify({
    version: 1,
    audio: { providers: [{ id: 'minimax-speech', name: 'MiniMax Speech', protocol: 'minimax-speech', baseUrl: 'https://api.minimax.cn/v1', models: ['speech-2.8-hd'], options: {}, keyRef: 'k1' }], active: { providerId: 'minimax-speech', model: 'speech-2.8-hd' }, outputLimit: false },
    video: { providers: [{ id: 'minimax-video', name: 'MiniMax Video', protocol: 'minimax-video', baseUrl: 'https://api.minimax.cn', models: ['MiniMax-H3'], options: {}, modelOptions: { 'MiniMax-H3': { options: { duration: null } } }, keyRef: 'k2' }], active: { providerId: 'minimax-video', model: 'MiniMax-H3' }, outputLimit: false },
  }))
  const refFile = path.join(root, 'ref.png')
  await writeFile(refFile, TINY_PNG)
  const tools = new Map()
  const imageCalls = []
  const mediaCalls = []
  const ctx = {
    logger: { info() {}, warn() {} },
    tools: { register(t) { tools.set(t.name, t); return () => {} } },
    effect(fn) { return fn() },
    on() {},
    get(name) {
      if (name === 'credentials') return { async resolve() { return { value: 'fake-key' } } }
      if (name === 'jobs') return jobs
      return undefined
    },
    webServer: { register() { return () => {} }, getOrigin() { return 'http://127.0.0.1:61888' } },
    systemPrompt: { section() { return () => {} }, variable() { return () => {} } },
  }
  const gen = applyGeneration(ctx, {
    directory: path.join(root, 'own'), moDirectory: moHome, pricing,
    executeImageApi: async (req) => {
      const callIndex = imageCalls.length + 1
      imageCalls.push(req)
      if (imageImpl) return imageImpl(req, callIndex)
      return { bytes: TINY_PNG, contentType: 'image/png', model: req.model }
    },
    generateMedia: async (req) => {
      mediaCalls.push(req)
      if (mediaImpl) return mediaImpl(req, mediaCalls.length)
      return req.providerId.startsWith('minimax-video')
        ? { bytes: Buffer.from('mp4'), extension: 'mp4', durationSeconds: 5 }
        : { bytes: Buffer.from('mp3'), extension: 'mp3', durationSeconds: 2 }
    },
  })
  await gen.store.read()
  let callSeq = 0
  const exec = (agentId = 'sess-batch') => ({ agent: { id: agentId }, callId: 'call-' + (++callSeq), toolSet: {} })
  const readSettings = async () => { await tools.get('image_settings').execute({ refresh: true }, {}); await tools.get('media_settings').execute({}, {}) }
  return { root, refFile, tools, imageCalls, mediaCalls, exec, readSettings, gen }
}

test('preferences gate returns needs_questions with exact rule question ids before handoff/precheck without side effects', async () => {
  const fake = makeFakeJobs()
  const h = await makeBatchHost({ jobs: fake.jobs })
  const expected = {
    image_generate: { kind: 'image', ids: ['aspect', 'resolution', 'style', 'count', 'prompt'] },
    image_edit: { kind: 'image', ids: ['scope', 'count', 'prompt'] },
    video_generate: { kind: 'video', ids: ['aspect', 'resolution', 'duration', 'style', 'audio'] },
    video_edit: { kind: 'video', ids: ['scope', 'count', 'prompt'] },
    audio_generate: { kind: 'audio', ids: ['style', 'duration', 'vocal', 'count'] },
    audio_edit: { kind: 'audio', ids: ['scope', 'count', 'prompt'] },
  }
  for (const [name, exp] of Object.entries(expected)) {
    const tool = h.tools.get(name)
    // No preferences AND empty preferences {} both return needs_questions before prechecks (even missing images/audios).
    for (const prefs of [undefined, {}]) {
      const out = await tool.execute({ ...(prefs ? { preferences: prefs } : {}), prompt: '测试' }, h.exec('q-' + name))
      assert.equal(out.status, 'needs_questions', name + ' -> needs_questions')
      assert.equal(out.kind, exp.kind)
      assert.equal(out.tool, name)
      assert.match(out.note, /ask_user_question/)
      assert.equal(out.rules.kind, exp.kind)
      assert.deepEqual(out.rules.questions.map(q => q.id), exp.ids)
      for (const q of out.rules.questions) {
        assert.ok(q.header && q.question)
        assert.equal(q.multi_select, false)
        assert.ok(Array.isArray(q.options) && q.options.length >= 2)
        assert.ok(q.options.every(o => o.label && o.description))
      }
      assert.match(tool.output.render({}, out)[0].text, /needs_questions/)
      assert.equal(tool.output.presentationMeta({}, out), null)
      if (name === 'image_generate') {
        assert.equal(out.rules.sizeTable['2K']['3:4'], '1536x2048')
        assert.equal(out.rules.sizeTable['1K']['1:1'], '1024x1024')
        assert.equal(out.rules.sizeTable['4K']['16:9'], '4096x2304')
      }
      if (name === 'audio_generate') assert.match(out.rules.instructions, /冰糖.*voice|voice.*冰糖/s)
    }
  }
  assert.equal(fake.records.length, 0)
  assert.equal(h.imageCalls.length, 0)
  assert.equal(h.mediaCalls.length, 0)
  assert.equal((await h.gen.pricing.readUsage()).length, 0)
})

test('preferences skipped:true or non-empty object proceeds to single background job with unchanged result text', async () => {
  const fake = makeFakeJobs()
  const h = await makeBatchHost({ jobs: fake.jobs })
  for (const prefs of [{ skipped: true }, { aspect: '3:4', resolution: '2K' }]) {
    const running = await h.tools.get('image_generate').execute({ prompt: '单张猫', preferences: prefs }, h.exec())
    assert.equal(running.status, 'running')
    assert.equal(running.count, undefined)
    const done = await fake.records.at(-1).hooks.done
    assert.equal(done.status, 'completed')
    assert.ok(done.result.startsWith('![生成图片](') && !done.result.includes('已生成'))
    assert.match(done.result, /生成图片本地路径：/)
  }
  assert.equal(h.imageCalls.length, 2)
})

test('image_generate tasks run concurrently in ONE job, save 3 files, record 3 usage rows sharing jobId and render multi markdown', async () => {
  const fake = makeFakeJobs()
  const pricing = createPricingStore({ directory: await mkdtemp(path.join(tmpdir(), 'mm-bp-')) })
  pricing.writePrices([{ providerId: 'minimax-cn', modelId: 'MiniMax-H3-Image', unit: 'image', price: 0.3, currency: 'CNY' }])
  const gates = []
  let inFlight = 0, maxInFlight = 0
  const h = await makeBatchHost({
    jobs: fake.jobs, pricing,
    imageImpl: async () => {
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight)
      const g = deferred()
      gates.push(g)
      const res = await g.promise
      inFlight--
      return res
    },
  })
  const running = await h.tools.get('image_generate').execute({
    preferences: { skipped: true }, output_count: 5,
    tasks: [{ prompt: '猫一' }, { prompt: '猫二', size: '1024x1024' }, { prompt: '猫三' }],
  }, h.exec('multi-1'))
  assert.equal(running.status, 'running')
  assert.equal(running.count, 3)
  assert.match(running.hint, /3 个任务/)
  assert.equal(fake.records.length, 1, 'one job for the whole batch')
  assert.match(fake.records[0].spec.label, /3 个任务/)
  await new Promise(r => setImmediate(r))
  assert.equal(h.imageCalls.length, 3, 'all three upstream calls started concurrently')
  assert.equal(maxInFlight, 3, 'all three were simultaneously in flight')
  assert.equal(gates.length, 3)
  for (const g of gates) g.resolve({ bytes: TINY_PNG, contentType: 'image/png', model: 'MiniMax-H3-Image' })
  const done = await fake.records[0].hooks.done
  assert.equal(done.status, 'completed')
  assert.ok(done.result.startsWith('已生成 3/3 张图片'))
  assert.equal((done.result.match(/!\[生成图片\]\(/g) || []).length, 3)
  assert.equal((done.result.match(/生成图片本地路径：/g) || []).length, 3)
  const usage = await pricing.readUsage()
  assert.equal(usage.length, 3, 'one usage record per task, not one for batch')
  assert.ok(usage.every(u => u.jobId === fake.records[0].id && u.quantity === 1 && u.cost === 0.3))
})

test('batch mixed success/fail settles completed with per-item lines; all-failed settles failed with first error detail', async () => {
  const fake = makeFakeJobs()
  const pricing = createPricingStore({ directory: await mkdtemp(path.join(tmpdir(), 'mm-bp2-')) })
  let mode = 'mixed'
  const h = await makeBatchHost({
    jobs: fake.jobs, pricing,
    imageImpl: async (_req, nth) => {
      if (mode === 'mixed' && nth === 2) throw new Error('第二张上游拒绝')
      if (mode === 'fail') throw new Error('全军覆没-' + nth)
      return { bytes: TINY_PNG, contentType: 'image/png' }
    },
  })
  await h.tools.get('image_generate').execute({ preferences: { skipped: true }, tasks: [{ prompt: 'a' }, { prompt: 'b' }] }, h.exec())
  const mixed = await fake.records[0].hooks.done
  assert.equal(mixed.status, 'completed')
  assert.ok(mixed.result.includes('已生成 1/2 张图片'))
  assert.ok(mixed.result.includes('任务 2 失败：') && mixed.result.includes('第二张上游拒绝'))
  assert.equal((await pricing.readUsage()).length, 1)

  mode = 'fail'
  await h.tools.get('image_generate').execute({ preferences: { skipped: true }, tasks: [{ prompt: 'a' }, { prompt: 'b' }] }, h.exec())
  const failed = await fake.records[1].hooks.done
  assert.equal(failed.status, 'failed')
  assert.match(failed.detail, /^全军覆没-\d/)
  assert.ok(failed.result.includes('已生成 0/2 张图片'))
  assert.equal((await pricing.readUsage()).length, 1, 'failed tasks are not recorded as completed usage')
})

test('image_edit, audio_generate and video_generate tasks run concurrently and format media paths/links', async () => {
  const fake = makeFakeJobs()
  const h = await makeBatchHost({ jobs: fake.jobs })
  const rEdit = await h.tools.get('image_edit').execute({ preferences: { skipped: true }, tasks: [
    { prompt: '改蓝', images: [h.refFile] }, { prompt: '改红', images: [h.refFile] },
  ] }, h.exec())
  assert.equal(rEdit.status, 'running')
  for (let i = 0; i < 50 && h.imageCalls.length < 2; i++) await new Promise(r => setTimeout(r, 10))
  assert.equal(h.imageCalls.length, 2)
  const dEdit = await fake.records.at(-1).hooks.done
  assert.equal(dEdit.status, 'completed')
  assert.ok(dEdit.result.includes('已生成 2/2 张图片'))

  const rAudio = await h.tools.get('audio_generate').execute({ preferences: { skipped: true }, tasks: [
    { prompt: '第一句台词', model: 'speech-2.8-hd' }, { prompt: '第二句台词', model: 'speech-2.8-hd' },
  ] }, h.exec())
  assert.equal(rAudio.kind, 'audio')
  const dAudio = await fake.records.at(-1).hooks.done
  assert.equal(dAudio.status, 'completed')
  assert.ok(dAudio.result.startsWith('已生成 2/2 个音频') && dAudio.result.includes('音频本地路径：') && dAudio.result.includes('链接：/api/'))

  const rVid = await h.tools.get('video_generate').execute({ preferences: { skipped: true }, tasks: [
    { prompt: '海浪', options: { duration: 5 } }, { prompt: '山峰', options: { duration: 6 } },
  ] }, h.exec())
  assert.equal(rVid.kind, 'video')
  const dVid = await fake.records.at(-1).hooks.done
  assert.equal(dVid.status, 'completed')
  assert.ok(dVid.result.startsWith('已生成 2/2 个视频') && dVid.result.includes('视频本地路径：'))
})

test('tasks preflight failure rejects whole batch without creating job or calling upstream; empty tasks rejected', async () => {
  const fake = makeFakeJobs()
  const h = await makeBatchHost({ jobs: fake.jobs })
  const genImg = h.tools.get('image_generate')
  await assert.rejects(() => genImg.execute({ preferences: { skipped: true }, tasks: [{ prompt: 'ok' }, { prompt: '   ' }] }, h.exec()), /prompt/)
  await assert.rejects(() => genImg.execute({ preferences: { skipped: true }, tasks: [{ prompt: 'ok' }, { prompt: 'ok2', model: 'bad-model' }] }, h.exec()), /模型|model/i)
  await assert.rejects(() => h.tools.get('image_edit').execute({ preferences: { skipped: true }, tasks: [{ prompt: 'a', images: [h.refFile] }, { prompt: 'b' }] }, h.exec()), /参考图/)
  await assert.rejects(() => h.tools.get('audio_edit').execute({ preferences: { skipped: true }, tasks: [{ prompt: 'a', audios: ['https://x.test/1.mp3'] }, { prompt: 'b' }] }, h.exec()), /audios/)
  await assert.rejects(() => h.tools.get('video_edit').execute({ preferences: { skipped: true }, tasks: [{ prompt: 'a' }] }, h.exec()), /参考/)
  await assert.rejects(() => genImg.execute({ preferences: { skipped: true }, tasks: [] }, h.exec()), /tasks/)
  await assert.rejects(() => genImg.execute({ preferences: { skipped: true }, output_count: 0 }, h.exec()), /output_count/)
  await assert.rejects(() => genImg.execute({ preferences: { skipped: true }, output_count: 1.5 }, h.exec()), /output_count/)
  assert.equal(fake.records.length, 0)
  assert.equal(h.imageCalls.length, 0)
  assert.equal(h.mediaCalls.length, 0)
})

test('output_count:3 expands to 3 concurrent same-prompt tasks without batch_confirmation', async () => {
  const fake = makeFakeJobs()
  const h = await makeBatchHost({ jobs: fake.jobs })
  const running = await h.tools.get('image_generate').execute({ preferences: { skipped: true }, prompt: '同一只猫', output_count: 3, output_index: 1 }, h.exec())
  assert.equal(running.count, 3)
  assert.equal(fake.records.length, 1)
  const done = await fake.records[0].hooks.done
  assert.equal(done.status, 'completed')
  assert.ok(done.result.startsWith('已生成 3/3 张图片'))
  assert.equal(h.imageCalls.length, 3)
  assert.ok(h.imageCalls.every(c => c.prompt === '同一只猫'))
  const paths = done.result.split('\n').filter(l => l.startsWith('生成图片本地路径：')).map(l => l.slice('生成图片本地路径：'.length))
  assert.equal(new Set(paths).size, 3, 'three distinct saved files')
})


test('no quantity cap: tasks and output_count above 8 are accepted and run concurrently', async () => {
  const fake = makeFakeJobs()
  const h = await makeBatchHost({ jobs: fake.jobs })
  const tasks = Array.from({ length: 10 }, (_, i) => ({ prompt: '任务' + (i + 1) }))
  const running = await h.tools.get('image_generate').execute({ preferences: { skipped: true }, tasks }, h.exec())
  assert.equal(running.count, 10)
  assert.equal(fake.records.length, 1)
  const done = await fake.records[0].hooks.done
  assert.equal(done.status, 'completed')
  assert.ok(done.result.startsWith('已生成 10/10 张图片'))
  assert.equal(h.imageCalls.length, 10)
  const running2 = await h.tools.get('image_generate').execute({ preferences: { skipped: true }, prompt: '同一只猫', output_count: 9 }, h.exec())
  assert.equal(running2.count, 9)
  const done2 = await fake.records[1].hooks.done
  assert.equal(done2.status, 'completed')
  assert.ok(done2.result.startsWith('已生成 9/9 张图片'))
  assert.equal(h.imageCalls.length, 19)
})


test('per-task output_count is ignored: no extra copies and no over-reported usage', async () => {
  const fake = makeFakeJobs()
  const pricing = createPricingStore({ directory: await mkdtemp(path.join(tmpdir(), 'mm-bp-nocap-')) })
  pricing.writePrices([{ providerId: 'minimax-cn', modelId: 'MiniMax-H3-Image', unit: 'image', price: 0.3, currency: 'CNY' }])
  const h = await makeBatchHost({ jobs: fake.jobs, pricing })
  const running = await h.tools.get('image_generate').execute({ preferences: { skipped: true }, tasks: [{ prompt: 'a', output_count: 5 }, { prompt: 'b', output_count: 3 }] }, h.exec('nocap-1'))
  assert.equal(running.count, 2)
  const done = await fake.records[0].hooks.done
  assert.equal(done.status, 'completed')
  assert.ok(done.result.startsWith('已生成 2/2 张图片'))
  assert.equal(h.imageCalls.length, 2, 'per-task output_count does not create extra upstream calls')
  const usage = await pricing.readUsage()
  assert.equal(usage.length, 2, 'only actual successful tasks are recorded')
  assert.ok(usage.every(u => u.quantity === 1 && u.cost === 0.3 && u.jobId === fake.records[0].id), 'usage quantity is 1 per task, never inflated')
})

test('sync fallback (no jobs service) returns batch object and output.render renders multiple items with presentationMeta null', async () => {
  let failSecond = false
  let failCounter = 0
  const h = await makeBatchHost({
    jobs: undefined,
    imageImpl: async () => { if (failSecond) { failCounter++; if (failCounter === 2) throw new Error('第二份失败') } return { bytes: TINY_PNG, contentType: 'image/png' } },
  })
  const out = await h.tools.get('image_generate').execute({ preferences: { skipped: true }, tasks: [{ prompt: 'a' }, { prompt: 'b' }] }, h.exec())
  assert.equal(out.status, undefined)
  assert.equal(out.total, 2)
  assert.equal(out.succeeded, 2)
  const imgTool = h.tools.get('image_generate')
  const blocks = imgTool.output.render({}, out)
  const text = blocks.map(b => b.text || '').join('\n')
  assert.match(text, /已生成 2\/2 张图片/)
  assert.equal(blocks.filter(b => b.text?.startsWith('![生成图片](')).length, 2)
  assert.equal(imgTool.output.presentationMeta({}, out), null)

  failSecond = true
  failCounter = 0
  const partial = await imgTool.execute({ preferences: { skipped: true }, tasks: [{ prompt: 'c' }, { prompt: 'd' }] }, h.exec())
  const pText = imgTool.output.render({}, partial).map(b => b.text || '').join('\n')
  assert.ok(pText.includes('已生成 1/2 张图片') && pText.includes('任务 2 失败：'))

  const aud = await h.tools.get('audio_generate').execute({ preferences: { skipped: true }, output_count: 2, prompt: '你好' }, h.exec())
  assert.equal(aud.succeeded, 2)
  const audText = h.tools.get('audio_generate').output.render({}, aud).map(b => b.text || '').join('\n')
  assert.ok(audText.includes('已生成 2/2 个音频') && audText.includes('音频本地路径：'))
  assert.equal(h.tools.get('audio_generate').output.presentationMeta({}, aud), null)
})
