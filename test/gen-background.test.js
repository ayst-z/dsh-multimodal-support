import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { applyGeneration } from '../host/generation.js'
import { API_PREFIX } from '../host/routes.js'

const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function makeFakeJobs({ throwOnStart } = {}) {
  const started = []
  let seq = 0
  return {
    started,
    jobs: {
      start(spec) {
        if (throwOnStart) throw throwOnStart
        const id = 'media-generation-test-' + (++seq)
        const progress = []
        const job = { id, append() {}, updateProgress(line) { progress.push(line) } }
        const hooks = spec.run(job)
        const record = { id, spec, hooks, progress }
        started.push(record)
        return id
      },
    },
  }
}

async function makeHost(t, { fakeJobs, useCtxJobsProp = false, executeImageApi, generateMedia } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'mm-gen-bg-'))
  const moHome = path.join(root, 'mo-home')
  await mkdir(path.join(moHome, 'mo-image'), { recursive: true })
  await mkdir(path.join(moHome, 'mo-anything'), { recursive: true })
  await writeFile(path.join(moHome, 'mo-image', 'config.json'), JSON.stringify({
    version: 1,
    providers: [{ id: 'minimax-cn', name: 'MiniMax CN', baseUrl: 'https://api.minimax.cn/v1', apiKeyEnv: 'FAKE_IMG_KEY_ENV', adapter: 'openai-images', protocol: 'openai-images', models: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'] }],
    active: { providerId: 'minimax-cn', model: 'MiniMax-H3-Image' },
    defaults: { quality: 'high', auto: true, width: 1024, height: 1024, promptOptimization: true, outputLimit: true, proactiveRead: false, promptPresets: { image: [], audio: [], video: [] } },
  }))
  await writeFile(path.join(moHome, 'mo-anything', 'config.json'), JSON.stringify({
    version: 1,
    audio: {
      providers: [{ id: 'minimax-speech', name: 'MiniMax Speech', protocol: 'minimax-speech', baseUrl: 'https://api.minimax.cn/v1', models: ['speech-2.8-hd', 'speech-2.8-turbo'], options: {}, keyRef: 'fake-speech-ref' }],
      active: { providerId: 'minimax-speech', model: 'auto' }, outputLimit: true,
    },
    video: {
      providers: [{ id: 'minimax-video', name: 'MiniMax Video', protocol: 'minimax-video', baseUrl: 'https://api.minimax.cn', models: ['MiniMax-H3'], options: {}, modelOptions: { 'MiniMax-H3': { options: { duration: null, resolution: null, ratio: null } } }, keyRef: 'fake-video-ref' }],
      active: { providerId: 'minimax-video', model: 'auto' }, outputLimit: true,
    },
  }))
  const refFile = path.join(root, 'ref.png')
  await writeFile(refFile, TINY_PNG)

  const tools = new Map()
  const imageCalls = []
  const mediaCalls = []
  const ctx = {
    logger: { info() {}, warn() {} },
    tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    effect(fn) { const dispose = fn(); return () => { try { dispose?.() } catch {} } },
    on() {},
    get(service) {
      if (service === 'credentials') return { async resolve() { return { value: 'resolved-fake-api-key' } }, async describe() { return { configured: true } } }
      if (service === 'jobs') return !useCtxJobsProp && fakeJobs ? fakeJobs.jobs : undefined
      return undefined
    },
    webServer: { register() { return () => {} }, getOrigin() { return 'http://127.0.0.1:61707' } },
    systemPrompt: { section() { return () => {} }, variable() { return () => {} } },
  }
  if (useCtxJobsProp && fakeJobs) ctx.jobs = fakeJobs.jobs
  const gen = applyGeneration(ctx, {
    directory: path.join(root, 'own'),
    moDirectory: moHome,
    executeImageApi: async (req) => {
      imageCalls.push(req)
      return executeImageApi ? executeImageApi(req) : { bytes: TINY_PNG, contentType: 'image/png', model: req.model }
    },
    generateMedia: async (req) => {
      mediaCalls.push(req)
      if (generateMedia) return generateMedia(req)
      return req.providerId.startsWith('minimax-video')
        ? { bytes: Buffer.from('fake-mp4-bytes'), extension: 'mp4', durationSeconds: 5 }
        : { bytes: Buffer.from('fake-mp3-bytes'), extension: 'mp3', durationSeconds: 2.5 }
    },
  })
  await gen.store.read()
  let callSeq = 0
  const makeExec = (session = {}, { agentId = 'session-bg-owner', ...rest } = {}) => ({
    agent: { id: agentId, session },
    callId: 'call-bg-' + (++callSeq),
    toolSet: {},
    ...rest,
  })
  return { root, refFile, tools, ctx, gen, imageCalls, mediaCalls, makeExec }
}

const makeTrackedHost = makeHost
test('image_generate returns running immediately with job spec identity and later resolves inline result text', async () => {
  const fake = makeFakeJobs()
  const gate = deferred()
  let settled = false
  gate.promise.then(() => { settled = true }, () => { settled = true })
  const h = await makeTrackedHost(null, {
    fakeJobs: fake,
    executeImageApi: () => gate.promise,
  })
  const tool = h.tools.get('image_generate')
  const session = {}
  const agentId = 'session-owner-42'

  // Unread settings handoff returns needsSettings without creating a job.
  const handoff = await tool.execute({ preferences: { skipped: true },  prompt: '猫', output_count: 1, output_index: 1 }, h.makeExec(session, { agentId }))
  assert.equal(handoff.needsSettings, true)
  assert.equal(fake.started.length, 0)
  await h.tools.get('image_settings').execute({ refresh: true }, h.makeExec(session, { agentId }))
  assert.equal(fake.started.length, 0, 'image_settings stays synchronous and never starts jobs')

  const longPrompt = '画一只在月球上弹吉他的柴犬，背景是璀璨星河与极光，电影级光影与超高清细节。'.repeat(4)
  const exec = h.makeExec(session, { agentId, rootCallId: 'root-call-9' })
  const running = await tool.execute({ preferences: { skipped: true },  prompt: longPrompt, output_count: 1, output_index: 1 }, exec)
  assert.equal(settled, false, 'execute resolved while upstream generation promise is still pending')
  assert.equal(running.status, 'running')
  assert.equal(running.jobId, 'media-generation-test-1')
  assert.equal(running.kind, 'image')
  assert.equal(running.model, 'MiniMax-H3-Image')
  assert.match(running.hint, /job_output/)
  assert.match(running.hint, /job_kill/)

  assert.equal(fake.started.length, 1)
  const rec = fake.started[0]
  assert.equal(rec.spec.kind, 'media-generation')
  assert.equal(rec.spec.owner, agentId)
  assert.deepEqual(rec.spec.toolCall, { callId: exec.callId, rootCallId: 'root-call-9' })
  assert.equal(rec.spec.outputLimitBytes, 65536)
  assert.ok(rec.spec.label.startsWith('生成图片 · MiniMax-H3-Image · '))
  assert.equal(rec.spec.label.split(' · ').at(-1).length, 60, 'prompt summary is capped at 60 chars')
  assert.ok(rec.progress.includes('图像生成中 · MiniMax-H3-Image'))

  const render = tool.output.render({}, running)
  assert.equal(render.length, 1)
  assert.match(render[0].text, /media-generation-test-1/)
  assert.equal(tool.output.presentationMeta({}, running), null)
  assert.ok(!tool.output.schema.required?.includes('path'))

  gate.resolve({ bytes: TINY_PNG, contentType: 'image/png', model: 'MiniMax-H3-Image' })
  const outcome = await rec.hooks.done
  assert.equal(outcome.status, 'completed')
  assert.ok(outcome.result.startsWith('![生成图片](http://127.0.0.1:61707' + API_PREFIX + '/files/'))
  const filePath = outcome.result.split('生成图片本地路径：')[1]?.trim()
  assert.ok(filePath && existsSync(filePath), 'saved file exists on disk')
  assert.ok(Buffer.byteLength(outcome.result, 'utf8') < 2048)
})

test('all six generation/edit tools run in background and produce the expected completion text formats', async () => {
  const fake = makeFakeJobs()
  const h = await makeTrackedHost(null, { fakeJobs: fake, useCtxJobsProp: true })
  const cases = [
    { name: 'image_generate', kind: 'image', model: 'MiniMax-H3-Image', label: '生成图片', args: { preferences: { skipped: true }, prompt: '星空', output_count: 1, output_index: 1 } },
    { name: 'image_edit', kind: 'image', model: 'MiniMax-H3-Image', label: '编辑图片', args: { preferences: { skipped: true }, prompt: '把天改蓝', images: [h.refFile], output_count: 1, output_index: 1 } },
    { name: 'audio_generate', kind: 'audio', model: 'speech-2.8-hd', label: '生成音频', args: { preferences: { skipped: true }, prompt: '你好世界', model: 'speech-2.8-hd', output_count: 1, output_index: 1 } },
    { name: 'audio_edit', kind: 'audio', model: 'speech-2.8-hd', label: '编辑音频', args: { preferences: { skipped: true }, prompt: '调整音色与语速', audios: ['https://cdn.example.test/in.mp3'], model: 'speech-2.8-hd', output_count: 1, output_index: 1 } },
    { name: 'video_generate', kind: 'video', model: 'MiniMax-H3', label: '生成视频', args: { preferences: { skipped: true }, prompt: '海浪拍打礁石', model: 'MiniMax-H3', output_count: 1, output_index: 1 } },
    { name: 'video_edit', kind: 'video', model: 'MiniMax-H3', label: '编辑视频', args: { preferences: { skipped: true }, prompt: '镜头缓慢推进', images: [h.refFile], model: 'MiniMax-H3', output_count: 1, output_index: 1 } },
  ]
  const jobIds = new Set()
  for (const c of cases) {
    const session = {}
    if (c.kind === 'image') await h.tools.get('image_settings').execute({ refresh: true }, h.makeExec(session))
    else await h.tools.get('media_settings').execute({ kind: c.kind }, h.makeExec(session))
    const before = fake.started.length
    const tool = h.tools.get(c.name)
    const running = await tool.execute(c.args, h.makeExec(session, { agentId: 'owner-' + c.name }))
    assert.equal(running.status, 'running', c.name + ' returns running')
    assert.equal(running.kind, c.kind)
    assert.equal(running.model, c.model)
    assert.equal(fake.started.length, before + 1, c.name + ' creates exactly one job')
    const rec = fake.started.at(-1)
    assert.equal(rec.spec.owner, 'owner-' + c.name)
    assert.ok(rec.spec.label.startsWith(c.label + ' · ' + c.model))
    jobIds.add(running.jobId)

    const outcome = await rec.hooks.done
    assert.equal(outcome.status, 'completed', c.name + ' completes: ' + (outcome.result || outcome.detail))
    if (c.kind === 'image') {
      assert.match(outcome.result, /^!\[生成图片\]\(http:\/\/127\.0\.0\.1:61707\/api\/dsh-multimodal-support\/files\/[^\n]+\)\n生成图片本地路径：.+/)
    } else {
      const label = c.kind === 'audio' ? '音频' : '视频'
      assert.ok(outcome.result.includes(label + '本地路径：'))
      assert.ok(outcome.result.includes('链接：' + API_PREFIX + '/files/'))
      assert.ok(outcome.result.includes(c.kind === 'audio' ? '时长：2.5 秒' : '时长：5 秒'))
    }
    assert.ok(Buffer.byteLength(outcome.result, 'utf8') < 2048)
    assert.equal(tool.output.presentationMeta({}, running), null)
    assert.match(tool.output.render(c.args, running)[0].text, /后台生成任务/)
  }
  assert.equal(jobIds.size, 6, 'six independent job ids')
})

test('background failures settle done with failed status and readable detail/result without rejecting', async () => {
  const fake = makeFakeJobs()
  const h = await makeTrackedHost(null, {
    fakeJobs: fake,
    executeImageApi: async () => { throw Object.assign(new Error('upstream 400 rejected: invalid size'), { status: 400, submissionState: 'rejected' }) },
    generateMedia: async () => { throw new Error('provider task failed: engine busy') },
  })
  const s1 = {}
  await h.tools.get('image_settings').execute({ refresh: true }, h.makeExec(s1))
  await h.tools.get('image_generate').execute({ preferences: { skipped: true },  prompt: '猫', output_count: 1, output_index: 1 }, h.makeExec(s1))
  const imgOut = await fake.started.at(-1).hooks.done
  assert.equal(imgOut.status, 'failed')
  assert.match(imgOut.detail, /400/)
  assert.match(imgOut.detail, /upstream 400 rejected/)
  assert.match(imgOut.result, /失败/)
  assert.match(imgOut.result, /HTTP 400/)

  const s2 = {}
  await h.tools.get('media_settings').execute({ kind: 'video' }, h.makeExec(s2))
  await h.tools.get('video_generate').execute({ preferences: { skipped: true },  prompt: '海浪拍打礁石', model: 'MiniMax-H3', output_count: 1, output_index: 1 }, h.makeExec(s2))
  const vidOut = await fake.started.at(-1).hooks.done
  assert.equal(vidOut.status, 'failed')
  assert.match(vidOut.detail, /engine busy/)
  assert.match(vidOut.result, /生成视频失败/)
})

test('job hooks cancel aborts upstream signal and settles killed idempotently', async () => {
  const fake = makeFakeJobs()
  const seenSignals = []
  const h = await makeTrackedHost(null, {
    fakeJobs: fake,
    executeImageApi: (req) => new Promise((resolve, reject) => {
      seenSignals.push(req.signal)
      if (req.signal.aborted) return reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      req.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })
    }),
  })
  const session = {}
  await h.tools.get('image_settings').execute({ refresh: true }, h.makeExec(session))
  const running = await h.tools.get('image_generate').execute({ preferences: { skipped: true },  prompt: '猫', output_count: 1, output_index: 1 }, h.makeExec(session))
  assert.equal(running.status, 'running')
  assert.equal(seenSignals.length, 1)
  assert.equal(seenSignals[0].aborted, false)
  const rec = fake.started[0]
  rec.hooks.cancel('用户取消了任务')
  rec.hooks.cancel('重复取消不应报错')
  assert.equal(seenSignals[0].aborted, true, 'upstream received abort signal')
  const outcome = await rec.hooks.done
  assert.equal(outcome.status, 'killed')
  assert.match(outcome.detail, /用户取消了任务/)
})

test('falls back to the synchronous path when jobs are missing or jobs.start throws', async () => {
  // 1. No jobs service at all -> synchronous result with path.
  const h1 = await makeTrackedHost(null, {})
  const s1 = {}
  await h1.tools.get('image_settings').execute({ refresh: true }, h1.makeExec(s1))
  const out1 = await h1.tools.get('image_generate').execute({ preferences: { skipped: true },  prompt: '猫', output_count: 1, output_index: 1 }, h1.makeExec(s1))
  assert.ok(out1.path && out1.path.endsWith('.png'))
  assert.equal(out1.status, undefined)
  assert.equal(h1.imageCalls.length, 1)
  assert.ok(h1.tools.get('image_generate').output.presentationMeta({}, out1).dshMultimodalImage)

  // 2. jobs.start throws admission error -> synchronous fallback, upstream called exactly once.
  const fake2 = makeFakeJobs({ throwOnStart: Object.assign(new Error('limit reached'), { code: 'JOB_LIMIT_REACHED' }) })
  const h2 = await makeTrackedHost(null, { fakeJobs: fake2 })
  const s2 = {}
  await h2.tools.get('image_settings').execute({ refresh: true }, h2.makeExec(s2))
  const out2 = await h2.tools.get('image_generate').execute({ preferences: { skipped: true },  prompt: '猫', output_count: 1, output_index: 1 }, h2.makeExec(s2))
  assert.ok(out2.path && existsSync(out2.path))
  assert.equal(out2.status, undefined)
  assert.equal(h2.imageCalls.length, 1, 'upstream not duplicated by failed background attempt')

  // 3. jobs.start throws JOB_CONTROLLER_UNAVAILABLE for media -> synchronous fallback too.
  const fake3 = makeFakeJobs({ throwOnStart: Object.assign(new Error('no controller'), { code: 'JOB_CONTROLLER_UNAVAILABLE' }) })
  const h3 = await makeTrackedHost(null, { fakeJobs: fake3 })
  const s3 = {}
  await h3.tools.get('media_settings').execute({ kind: 'audio' }, h3.makeExec(s3))
  const out3 = await h3.tools.get('audio_generate').execute({ preferences: { skipped: true },  prompt: '你好世界', model: 'speech-2.8-hd', output_count: 1, output_index: 1 }, h3.makeExec(s3))
  assert.ok(out3.path.endsWith('.mp3'))
  assert.equal(h3.mediaCalls.length, 1)
})

test('output_count batch creates one job without batch_confirmation; preflight failures still create none', async () => {
  const fake = makeFakeJobs()
  const h = await makeTrackedHost(null, { fakeJobs: fake })
  const session = {}
  await h.tools.get('image_settings').execute({ refresh: true }, h.makeExec(session))

  const batchRun = await h.tools.get('image_generate').execute({ preferences: { skipped: true }, prompt: '批量海报', output_count: 2, output_index: 1 }, h.makeExec(session))
  assert.equal(batchRun.batch_confirmation, undefined)
  assert.equal(batchRun.status, 'running')
  assert.equal(batchRun.count, 2)
  assert.equal(fake.started.length, 1, 'batch starts a single background job')
  const doneBatch = await fake.started[0].hooks.done
  assert.equal(doneBatch.status, 'completed')
  assert.match(doneBatch.result, /已生成 2\/2 张图片/)

  const beforeFailJobs = fake.started.length
  const beforeFailCalls = h.imageCalls.length
  const otherSession = {}
  await h.tools.get('image_settings').execute({ refresh: true }, h.makeExec(otherSession))
  await assert.rejects(() => h.tools.get('image_generate').execute({ preferences: { skipped: true }, prompt: '猫', model: 'wrong-model', output_count: 1 }, h.makeExec(otherSession)), /模型|model/i)
  await assert.rejects(() => h.tools.get('image_edit').execute({ preferences: { skipped: true }, prompt: '改图' }, h.makeExec(otherSession)), /参考图/)
  await assert.rejects(() => h.tools.get('image_generate').execute({ preferences: { skipped: true }, tasks: Array.from({ length: 9 }, (_, i) => ({ prompt: 't' + i })) }, h.makeExec(otherSession)), /tasks/)
  assert.equal(fake.started.length, beforeFailJobs, 'preflight failures create no jobs')
  assert.equal(h.imageCalls.length, beforeFailCalls, 'preflight failures never call upstream')

  const defaultOne = await h.tools.get('image_generate').execute({ preferences: { skipped: true }, prompt: '猫' }, h.makeExec(otherSession))
  assert.equal(defaultOne.status, 'running', 'omitted output_count defaults to 1')
  await fake.started.at(-1).hooks.done
})

test('media needsSettings handoff with session creates no background job', async () => {
  const fake = makeFakeJobs()
  const h = await makeTrackedHost(null, { fakeJobs: fake })
  const out = await h.tools.get('video_generate').execute({ preferences: { skipped: true },  prompt: '海浪拍打礁石', model: 'MiniMax-H3', output_count: 1, output_index: 1 }, h.makeExec({}, { agentId: 's-media-handoff' }))
  assert.equal(out.needsSettings, true)
  assert.equal(fake.started.length, 0)
})
