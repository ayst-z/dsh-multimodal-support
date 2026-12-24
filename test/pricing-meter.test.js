import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { PRICE_UNITS, createPricingStore } from '../host/pricing.js'
import { applyGeneration } from '../host/generation.js'

const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const tmpDir = (prefix = 'mm-pricing-') => mkdtemp(path.join(tmpdir(), prefix))

test('PRICE_UNITS shape and default empty price list -> no_price and auto_model', async () => {
  assert.deepEqual(PRICE_UNITS, {
    image: { zh: '张', en: 'image' }, second: { zh: '秒', en: 'second' }, '1k_chars': { zh: '千字符', en: '1k chars' }, track: { zh: '首', en: 'track' }, call: { zh: '次', en: 'call' },
  })
  const s = createPricingStore({ directory: await tmpDir() })
  assert.deepEqual(s.readPrices(), [])
  const np = s.estimate({ toolName: 'image_generate', args: {}, providerId: 'p1', modelId: 'm1' })
  assert.equal(np.configured, false)
  assert.equal(np.reason, 'no_price')
  assert.ok(np.textZh.includes('未配置价目表') && np.textZh.includes('获取官方价格'))
  assert.ok(np.textEn.includes('No price list configured'))
  for (const m of ['auto', '']) {
    const am = s.estimate({ toolName: 'image_generate', args: {}, providerId: 'p1', modelId: m })
    assert.equal(am.reason, 'auto_model')
    assert.ok(am.textZh.includes('Auto'))
  }
})

test('writePrices validates fields, dedups keeping last, persists atomically and defaults currency', async () => {
  const dir = await tmpDir()
  const s = createPricingStore({ directory: dir })
  const badRows = [
    { providerId: '', modelId: 'm', unit: 'image', price: 1 },
    { providerId: 'p', modelId: '', unit: 'image', price: 1 },
    { providerId: 'p', modelId: 'm', unit: 'unknown', price: 1 },
    { providerId: 'p', modelId: 'm', unit: 'image', price: -1 },
    { providerId: 'p', modelId: 'm', unit: 'image', price: NaN },
    { providerId: 'p', modelId: 'm', unit: 'image', price: '0.3' },
    { providerId: 'p', modelId: 'm', unit: 'image', price: 1, currency: 'cn' },
    { providerId: 'p', modelId: 'm', unit: 'image', price: 1, currency: 'CN' },
  ]
  for (const row of badRows) assert.throws(() => s.writePrices([row]))
  assert.throws(() => s.writePrices('not-array'))
  const out = s.writePrices([
    { providerId: 'p1', modelId: 'm1', unit: 'image', price: 0.2 },
    { providerId: 'p1', modelId: 'm2', unit: 'call', price: 1, currency: 'USD' },
    { providerId: 'p1', modelId: 'm1', unit: 'image', price: 0.35, currency: 'HKD' },
  ])
  assert.equal(out.length, 2)
  assert.equal(out.find(r => r.modelId === 'm1').price, 0.35)
  assert.equal(out.find(r => r.modelId === 'm1').currency, 'HKD')
  out.length = 0
  assert.equal(s.readPrices().length, 2)
  const rawFile = JSON.parse(await readFile(path.join(dir, 'pricing.json'), 'utf8'))
  assert.equal(rawFile.version, 1)
  assert.equal(rawFile.prices.length, 2)
  const s2 = createPricingStore({ directory: dir })
  assert.equal(s2.readPrices().length, 2)
  s2.writePrices([{ providerId: 'p1', modelId: 'm1', unit: 'image', price: 0.5, currency: 'USD' }])
  assert.ok(s2.estimate({ toolName: 'image_generate', args: {}, providerId: 'p1', modelId: 'm1' }).textZh.includes('$0.50'))
})

test('estimate handles image, video second/call, audio 1k_chars/track and no_quantity and exact example text', async () => {
  const s = createPricingStore({ directory: await tmpDir() })
  s.writePrices([
    { providerId: 'img', modelId: 'm-img', unit: 'image', price: 0.3, currency: 'CNY' },
    { providerId: 'img', modelId: 'm-call', unit: 'call', price: 0.5, currency: 'CNY' },
    { providerId: 'vid', modelId: 'm-vid-s', unit: 'second', price: 0.5, currency: 'CNY' },
    { providerId: 'vid', modelId: 'm-vid-c', unit: 'call', price: 2, currency: 'CNY' },
    { providerId: 'aud', modelId: 'm-tts', unit: '1k_chars', price: 2, currency: 'CNY' },
    { providerId: 'aud', modelId: 'm-mus', unit: 'track', price: 0.8, currency: 'CNY' },
    { providerId: 'aud', modelId: 'm-aud-s', unit: 'second', price: 0.1, currency: 'CNY' },
  ])
  const single = s.estimate({ toolName: 'image_generate', args: { output_count: 1 }, providerId: 'img', modelId: 'm-img' })
  assert.equal(single.textZh, '预估费用：¥0.30（1 张 × ¥0.30/张）')
  assert.equal(single.textEn, 'Estimated cost: ¥0.30 (1 image × ¥0.30/image)')
  assert.equal(s.estimate({ toolName: 'image_edit', args: { output_count: 3 }, providerId: 'img', modelId: 'm-call' }).quantity, 3)
  const vs = s.estimate({ toolName: 'video_generate', args: { output_count: 2, options: { duration: 4 } }, providerId: 'vid', modelId: 'm-vid-s' })
  assert.equal(vs.quantity, 8)
  assert.equal(vs.cost, 4)
  assert.equal(s.estimate({ toolName: 'video_edit', args: { output_count: 3 }, providerId: 'vid', modelId: 'm-vid-c' }).quantity, 3)
  const nq = s.estimate({ toolName: 'video_generate', args: { output_count: 1 }, providerId: 'vid', modelId: 'm-vid-s' })
  assert.equal(nq.configured, true)
  assert.equal(nq.reason, 'no_quantity')
  assert.match(nq.textZh, /已配置单价（¥0\.50\/秒），但本次未指定时长，无法估算费用。/)
  const chars = s.estimate({ toolName: 'audio_generate', args: { prompt: '字'.repeat(1234) }, providerId: 'aud', modelId: 'm-tts' })
  assert.equal(chars.quantity, 1.23)
  assert.equal(chars.cost, 2.46)
  assert.equal(s.estimate({ toolName: 'audio_generate', args: { prompt: 'a' }, providerId: 'aud', modelId: 'm-tts' }).quantity, 0.01)
  assert.equal(s.estimate({ toolName: 'audio_edit', args: { prompt: 'ab', output_count: 2 }, providerId: 'aud', modelId: 'm-mus' }).quantity, 2)
  assert.equal(s.estimate({ toolName: 'audio_generate', args: {}, providerId: 'aud', modelId: 'm-aud-s' }).reason, 'no_quantity')
  // Batch estimate: output_count > 1 multiplies; tasks sums per-task quantities and formats task count.
  const oc2 = s.estimate({ toolName: 'image_generate', args: { output_count: 2 }, providerId: 'img', modelId: 'm-img' })
  assert.equal(oc2.quantity, 2)
  assert.equal(oc2.cost, 0.6)
  assert.ok(oc2.textZh.includes('预估费用：¥0.60'))
  const bt = s.estimate({ toolName: 'image_generate', args: { tasks: [{ prompt: 'a' }, { prompt: 'b' }] }, providerId: 'img', modelId: 'm-img' })
  assert.equal(bt.quantity, 2)
  assert.equal(bt.cost, 0.6)
  assert.ok(bt.textZh.includes('2 个任务') && bt.textZh.includes('¥0.60'))
  assert.ok(bt.textEn.includes('2 tasks'))
  const btChars = s.estimate({ toolName: 'audio_generate', args: { tasks: [{ prompt: '字'.repeat(1000) }, { prompt: '字'.repeat(1000) }] }, providerId: 'aud', modelId: 'm-tts' })
  assert.equal(btChars.quantity, 2)
  assert.equal(btChars.cost, 4)
  assert.equal(s.estimate({ toolName: 'video_generate', args: { tasks: [{ options: { duration: 6 } }, {}] }, providerId: 'vid', modelId: 'm-vid-s' }).reason, 'no_quantity')
  assert.equal(s.estimate({ toolName: 'image_generate', args: { tasks: [{ prompt: 'a' }] }, providerId: 'img', modelId: 'missing' }).reason, 'no_price')
})

test('recordUsage persists priced and unpriced entries; readUsage reloads them', async () => {
  const dir = await tmpDir()
  const s = createPricingStore({ directory: dir })
  s.writePrices([{ providerId: 'p', modelId: 'm1', unit: 'image', price: 0.5, currency: 'CNY' }])
  const e1 = await s.recordUsage({ toolName: 'image_generate', args: { output_count: 2 }, providerId: 'p', modelId: 'm1', result: { path: '/x.png' }, jobId: 'job-1' })
  assert.equal(e1.kind, 'image')
  assert.equal(e1.quantity, 2)
  assert.equal(e1.cost, 1)
  assert.equal(e1.jobId, 'job-1')
  assert.equal(e1.status, 'completed')
  const e2 = await s.recordUsage({ toolName: 'video_generate', args: {}, providerId: 'p', modelId: 'unknown', result: {} })
  assert.equal(e2.kind, 'video')
  assert.equal(e2.unitPrice, null)
  assert.equal(e2.cost, null)
  assert.equal(e2.jobId, null)
  assert.ok(existsSync(path.join(dir, 'usage.json')))
  const fresh = createPricingStore({ directory: dir })
  assert.equal((await fresh.readUsage()).length, 2)
})

test('usageSummary computes local today/month/total and byModel (cost only from priced entries)', async () => {
  const dir = await tmpDir()
  const now = new Date(2026, 5, 15, 12, 0, 0).getTime()
  const mk = (id, ts, cost, quantity = 1) => ({ id, ts, tool: 'image_generate', kind: 'image', providerId: 'p', modelId: 'm1', quantity, unit: 'image', unitPrice: cost === null ? null : 0.3, currency: 'CNY', cost, jobId: null, status: 'completed' })
  const entries = [
    mk('a', new Date(2026, 5, 15, 1, 0, 0).getTime(), 0.3, 1),
    mk('b', now, null, 2),
    mk('c', new Date(2026, 5, 14, 23, 0, 0).getTime(), 0.2, 1),
    mk('d', new Date(2026, 4, 31, 23, 0, 0).getTime(), 0.5, 2),
  ]
  await writeFile(path.join(dir, 'usage.json'), JSON.stringify({ version: 1, entries }), 'utf8')
  const sum = await createPricingStore({ directory: dir }).usageSummary(now)
  assert.equal(sum.currency, 'CNY')
  assert.deepEqual(sum.today, { cost: 0.3, count: 2 })
  assert.deepEqual(sum.month, { cost: 0.5, count: 3 })
  assert.deepEqual(sum.total, { cost: 1, count: 4 })
  assert.deepEqual(sum.byModel[0], { providerId: 'p', modelId: 'm1', count: 4, cost: 1, quantity: 6, unit: 'image' })
})

test('usage entries cap at 5000 dropping oldest and concurrent recordUsage does not lose writes', async () => {
  const dir = await tmpDir()
  const seeded = Array.from({ length: 5000 }, (_, i) => ({ id: 'e' + i, ts: i, cost: null }))
  await writeFile(path.join(dir, 'usage.json'), JSON.stringify({ version: 1, entries: seeded }), 'utf8')
  const s = createPricingStore({ directory: dir })
  await s.recordUsage({ toolName: 'image_generate', args: {}, providerId: 'p', modelId: 'm', result: {} })
  const list = await s.readUsage()
  assert.equal(list.length, 5000)
  assert.equal(list[0].id, 'e1')
  await Promise.all(Array.from({ length: 5 }, (_, i) => s.recordUsage({ toolName: 'image_generate', args: {}, providerId: 'p', modelId: 'm', result: {}, jobId: 'parallel-' + i })))
  const after = await s.readUsage()
  assert.equal(after.length, 5000)
  for (let i = 0; i < 5; i++) assert.ok(after.some(e => e.jobId === 'parallel-' + i))
})

test('corrupted pricing.json and usage.json fall back to empty with fixed log messages', async () => {
  const dir = await tmpDir()
  await writeFile(path.join(dir, 'pricing.json'), '{broken', 'utf8')
  await writeFile(path.join(dir, 'usage.json'), 'not-json', 'utf8')
  const logs = []
  const s = createPricingStore({ directory: dir, log: m => logs.push(m) })
  assert.deepEqual(s.readPrices(), [])
  assert.equal(s.estimate({ toolName: 'image_generate', args: {}, providerId: 'p', modelId: 'm' }).reason, 'no_price')
  assert.deepEqual(await s.readUsage(), [])
  assert.equal((await s.usageSummary()).total.count, 0)
  assert.ok(logs.includes('pricing.json 损坏或格式无效，已按空价目表处理'))
  assert.ok(logs.includes('usage.json 损坏或格式无效，已按空用量记录处理'))
})

async function makeIntegrationHost({ jobs, pricing, failUpstream = false } = {}) {
  const root = await tmpDir('mm-pricing-int-')
  const moHome = path.join(root, 'mo-home')
  await mkdir(path.join(moHome, 'mo-image'), { recursive: true })
  await mkdir(path.join(moHome, 'mo-anything'), { recursive: true })
  await writeFile(path.join(moHome, 'mo-image', 'config.json'), JSON.stringify({
    version: 1, providers: [{ id: 'minimax-cn', name: 'MiniMax CN', baseUrl: 'https://api.minimax.cn/v1', adapter: 'openai-images', protocol: 'openai-images', apiKeyEnv: 'FAKE_IMG_KEY_ENV', models: ['MiniMax-H3-Image'] }], active: { providerId: 'minimax-cn', model: 'MiniMax-H3-Image' }, defaults: { outputLimit: false, promptOptimization: true, promptPresets: { image: [], audio: [], video: [] } },
  }))
  await writeFile(path.join(moHome, 'mo-anything', 'config.json'), JSON.stringify({
    version: 1, audio: { providers: [{ id: 'minimax-speech', protocol: 'minimax-speech', baseUrl: 'https://api.minimax.cn/v1', models: ['speech-2.8-hd'], options: {}, keyRef: 'k1' }], active: { providerId: 'minimax-speech', model: 'speech-2.8-hd' }, outputLimit: false },
  }))
  const tools = new Map()
  const logs = []
  const ctx = {
    logger: { info(m) { logs.push(String(m)) }, warn() {} },
    tools: { register(t) { tools.set(t.name, t); return () => {} } },
    effect(fn) { return fn() },
    on() {},
    get(name) { if (name === 'jobs') return jobs; if (name === 'credentials') return { async resolve() { return { value: 'key' } } }; return undefined },
    webServer: { register() { return () => {} }, getOrigin() { return 'http://127.0.0.1:1234' } },
    systemPrompt: { section() { return () => {} }, variable() { return () => {} } },
  }
  applyGeneration(ctx, {
    log: (m) => logs.push(String(m)),
    directory: path.join(root, 'own'), moDirectory: moHome, pricing,
    executeImageApi: async () => { if (failUpstream) throw new Error('upstream boom'); return { bytes: TINY_PNG, contentType: 'image/png' } },
    generateMedia: async () => ({ bytes: Buffer.from('mp3'), extension: 'mp3' }),
  })
  return { tools, logs }
}

test('tools.js records usage once on background job and sync fallback, never on failure, and isolates pricing errors', async () => {
  const pricing = createPricingStore({ directory: await tmpDir('p-int-') })
  pricing.writePrices([{ providerId: 'minimax-cn', modelId: 'MiniMax-H3-Image', unit: 'image', price: 0.3, currency: 'CNY' }])
  const hooksList = []
  const jobs = { start(spec) { const job = { id: 'bg-job-' + (hooksList.length + 1), updateProgress() {} }; const hooks = spec.run(job); hooksList.push(hooks); return job.id } }
  const h1 = await makeIntegrationHost({ jobs, pricing })
  const r1 = await h1.tools.get('image_generate').execute({ preferences: { skipped: true },  prompt: '猫' }, { agent: { id: 'sess-1' }, callId: 'c1' })
  assert.equal(r1.status, 'running')
  assert.equal((await hooksList[0].done).status, 'completed')
  let list = await pricing.readUsage()
  assert.equal(list.length, 1)
  assert.equal(list[0].jobId, 'bg-job-1')
  assert.equal(list[0].cost, 0.3)

  const audio = await h1.tools.get('audio_generate').execute({ preferences: { skipped: true },  prompt: '你好世界', model: 'speech-2.8-hd' }, { agent: { id: 'sess-2' }, callId: 'c2' })
  assert.equal(audio.status, 'running')
  await hooksList[1].done
  const h2 = await makeIntegrationHost({ jobs: undefined, pricing })
  const syncOut = await h2.tools.get('image_generate').execute({ preferences: { skipped: true },  prompt: '狗' }, { agent: { id: 'sess-3' }, callId: 'c3' })
  assert.ok(syncOut.path)
  list = await pricing.readUsage()
  assert.equal(list.length, 3)
  assert.equal(list[1].kind, 'audio')
  assert.equal(list[1].cost, null)
  assert.equal(list[2].jobId, null)

  const hFail = await makeIntegrationHost({ jobs: undefined, pricing, failUpstream: true })
  await assert.rejects(() => hFail.tools.get('image_generate').execute({ preferences: { skipped: true },  prompt: '猫' }, { agent: { id: 's4' }, callId: 'c4' }), /upstream boom/)
  assert.equal((await pricing.readUsage()).length, 3)

  const brokenPricing = { estimate: () => null, async recordUsage() { throw new Error('disk full simulated') } }
  const hBroken = await makeIntegrationHost({ jobs: undefined, pricing: brokenPricing })
  const ok = await hBroken.tools.get('image_generate').execute({ preferences: { skipped: true },  prompt: '猫' }, { agent: { id: 's5' }, callId: 'c5' })
  assert.ok(ok.path)
  assert.ok(hBroken.logs.some(l => l.includes('pricing recordUsage failed')))
})
