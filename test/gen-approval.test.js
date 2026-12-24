import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { applyGeneration, buildGenerationApproval } from '../host/generation.js'

const SIX = ['image_generate', 'image_edit', 'audio_generate', 'audio_edit', 'video_generate', 'video_edit']

async function makeApprovalHost({ withOn = true, userQuestions, pricing } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'mm-gen-approval-'))
  const moHome = path.join(root, 'mo-home')
  await mkdir(path.join(moHome, 'mo-image'), { recursive: true })
  await mkdir(path.join(moHome, 'mo-anything'), { recursive: true })
  await writeFile(path.join(moHome, 'mo-image', 'config.json'), JSON.stringify({
    version: 1,
    providers: [{ id: 'minimax-cn', name: 'MiniMax CN', baseUrl: 'https://api.minimax.cn/v1', apiKeyEnv: 'FAKE_IMG_KEY_ENV', adapter: 'openai-images', protocol: 'openai-images', models: ['MiniMax-H3-Image'] }],
    active: { providerId: 'minimax-cn', model: 'MiniMax-H3-Image' },
    defaults: { quality: 'high', auto: true, width: 1024, height: 1024, promptOptimization: true, outputLimit: true, proactiveRead: false, promptPresets: { image: [], audio: [], video: [] } },
  }))
  await writeFile(path.join(moHome, 'mo-anything', 'config.json'), JSON.stringify({
    version: 1,
    audio: { providers: [{ id: 'minimax-speech', protocol: 'minimax-speech', baseUrl: 'https://api.minimax.cn/v1', models: ['speech-2.8-hd'], options: {}, keyRef: 'k1' }], active: { providerId: 'minimax-speech', model: 'speech-2.8-hd' }, outputLimit: true },
    video: { providers: [{ id: 'minimax-video', protocol: 'minimax-video', baseUrl: 'https://api.minimax.cn', models: ['MiniMax-H3'], options: {}, keyRef: 'k2' }], active: { providerId: 'minimax-video', model: 'MiniMax-H3' }, outputLimit: true },
  }))

  const tools = new Map()
  const listeners = []
  const sections = []
  const ctx = {
    logger: { info() {}, warn() {} },
    tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    effect(fn) { const d = fn(); return () => { try { d?.() } catch {} } },
    get(name) {
      if (name === 'credentials') return { async resolve() { return { value: 'key' } } }
      if (name === 'userQuestions') return userQuestions
      return undefined
    },
    systemPrompt: { section(s) { sections.push(s); return () => {} }, variable() { return () => {} } },
  }
  if (withOn) {
    ctx.on = (event, fn) => {
      const rec = { event, fn }
      listeners.push(rec)
      return () => { const i = listeners.indexOf(rec); if (i !== -1) listeners.splice(i, 1) }
    }
  }
  const gen = applyGeneration(ctx, {
    ...(pricing ? { pricing } : {}),
    directory: path.join(root, 'own'),
    moDirectory: moHome,
    executeImageApi: async () => ({ bytes: Buffer.from('x'), contentType: 'image/png' }),
    generateMedia: async () => ({ bytes: Buffer.from('x'), extension: 'mp3' }),
  })
  await gen.store.read()
  return { gen, tools, listeners, sections }
}

const gateHandlerOf = (h) => h.listeners.find(l => l.event === 'tools/pre-execute')?.fn

test('registers tools/pre-execute listener, tolerates missing ctx.on, and passes non-generation tools straight to next()', async () => {
  const h = await makeApprovalHost()
  const handler = gateHandlerOf(h)
  assert.equal(typeof handler, 'function')

  const allowPrior = { kind: 'allow' }
  const denyPrior = { kind: 'deny', reason: 'other-policy' }
  for (const name of ['image_settings', 'media_settings', 'read_image', 'bash']) {
    let calls = 0
    const got1 = await handler({ name, arguments: {} }, async () => { calls++; return allowPrior })
    assert.equal(got1, allowPrior, name + ' returns next() result by identity on allow')
    const got2 = await handler({ name, arguments: {} }, async () => { calls++; return denyPrior })
    assert.equal(got2, denyPrior, name + ' returns next() result by identity on deny')
    assert.equal(calls, 2)
  }

  // ctx without on: applyGeneration must not throw and still register tools.
  const plain = await makeApprovalHost({ withOn: false })
  assert.equal(plain.listeners.length, 0)
  assert.equal(plain.tools.size, 8)
})

test('all six generation tools return kind ask with detailed zh/en parameter cards and audit reason', async () => {
  const h = await makeApprovalHost()
  const handler = gateHandlerOf(h)
  const cases = [
    { name: 'image_generate', zh: '图像生成', en: 'Image generation', args: { prompt: '一只猫\n  在   月亮上', output_count: 2, output_index: 1, size: '1024x1536', quality: 'high', preferences: { skipped: true } } },
    { name: 'image_edit', zh: '图像编辑', en: 'Image editing', args: { prompt: '把背景换成蓝色', images: ['/data/ref-1.png', 'C:\\pics\\ref-2.jpg'], output_count: 1, output_index: 1, preferences: { skipped: true } } },
    { name: 'audio_generate', zh: '音频生成', en: 'Audio generation', args: { prompt: '今天天气很好', options: { voice: 'female-gentle', style: 'warm' }, output_count: 1, output_index: 1, preferences: { skipped: true } } },
    { name: 'audio_edit', zh: '音频编辑', en: 'Audio editing', args: { prompt: '增强人声', audios: ['https://cdn.example.test/voice-clip.mp3?token=abc'], options: { voice: 'deep-male' }, output_count: 1, output_index: 1, preferences: { skipped: true } } },
    { name: 'video_generate', zh: '视频生成', en: 'Video generation', args: { prompt: '海浪拍岸', model: 'MiniMax-H3', options: { duration: 6, resolution: '1080p' }, output_count: 1, output_index: 1, inspect_result: true, preferences: { skipped: true } } },
    { name: 'video_edit', zh: '视频编辑', en: 'Video editing', args: { prompt: '镜头拉远', model: 'MiniMax-H3', videos: ['https://cdn.example.test/in.mp4'], options: { format: 'mp4', style: 'film' }, output_count: 4, output_index: 3, preferences: { skipped: true } } },
  ]
  for (const c of cases) {
    const exec = { name: c.name, arguments: c.args, callId: 'call-1' }
    const d = await handler(exec, async () => ({ kind: 'allow' }))
    assert.equal(d.kind, 'ask', c.name + ' returns ask')
    assert.match(d.reason, /Confirm/)
    const { zh, en } = d.displayReason
    assert.ok(zh.includes(c.zh) && en.includes(c.en), c.name + ' shows localized action')
    const model = c.args.model || (c.name.startsWith('image') ? 'MiniMax-H3-Image' : c.name.startsWith('audio') ? 'speech-2.8-hd' : 'MiniMax-H3')
    assert.ok(zh.includes(model) && en.includes(model), c.name + ' shows model ' + model)
    const count = c.args.output_count || 1
    if (count > 1) {
      assert.ok(zh.includes('数量：' + count) && (en.includes(count + ' tasks') || en.includes(count + ' deliverables')), c.name + ' shows batch quantity')
    } else {
      assert.ok(zh.includes('output_count=1') && en.includes('output_count=1'))
      assert.ok(zh.includes('output_index=' + (c.args.output_index || 1)))
    }
    if (c.args.prompt) {
      const collapsed = c.args.prompt.replace(/\s+/g, ' ').trim()
      assert.ok(zh.includes(collapsed) && en.includes(collapsed), c.name + ' collapses whitespace in prompt')
    }
    if (c.args.options?.voice) assert.ok(zh.includes('voice=' + c.args.options.voice) && en.includes('voice=' + c.args.options.voice))
    if (c.args.options?.style) assert.ok(zh.includes('style=' + c.args.options.style))
    if (c.args.images) { assert.ok(zh.includes('ref-1.png') && zh.includes('ref-2.jpg'), 'reference basenames shown') }
    if (c.args.audios) assert.ok(zh.includes('voice-clip.mp3'), 'audio basename without query shown')
    if (c.args.videos) assert.ok(zh.includes('in.mp4'))
    if (c.args.inspect_result) assert.ok(zh.includes('inspect_result=true') && en.includes('inspect_result=true'))
    assert.ok(zh.includes('可能消耗账户额度'))
    assert.ok(en.includes('account credits'))
    assert.ok(zh.length <= 1100 && en.length <= 1100, c.name + ' title length within budget: ' + zh.length + '/' + en.length)
    assert.ok(zh.includes('\n') && en.includes('\n'))
  }
})

test('prior deny or ask from next() is preserved and never overridden', async () => {
  const h = await makeApprovalHost()
  const handler = gateHandlerOf(h)
  const deny = { kind: 'deny', reason: 'sandbox-deny' }
  assert.equal(await handler({ name: 'image_generate', arguments: { prompt: 'x' } }, async () => deny), deny)
  const ask = { kind: 'ask', reason: 'prior-ask' }
  assert.equal(await handler({ name: 'video_generate', arguments: { prompt: 'x' } }, async () => ask), ask)
})

test('system prompt contains mandatory approval rule and omits it when generation tools unregistered; descriptions carry notice', async () => {
  const h = await makeApprovalHost()
  const section = h.sections.find(s => s.name === 'dsh-multimodal-support:image-prompt')
  assert.ok(section, 'image-prompt section mounted without adding duplicate sections')
  assert.equal(h.sections.length, 1)
  const text = section.text({ agent: { session: {} } })
  assert.match(text, /生成前询问与强制确认规则/)
  assert.match(text, /needs_questions/)
  assert.match(text, /rules\.questions/)
  assert.match(text, /画幅\/分辨率\/风格\/数量\/提示词/)
  assert.match(text, /画幅\/分辨率\/时长\/风格\/是否含音频/)
  assert.match(text, /preferences/)
  assert.match(text, /多级确认卡/)
  assert.match(text, /tasks 数组/)
  assert.match(text, /不得重试、改参数或换工具绕过/)
  assert.match(text, /ask_user_question/)
  assert.match(text, /按原参数重新确认/)
  assert.match(text, /修改参数后重试/)
  assert.match(text, /取消本次生成/)
  assert.match(text, /允许执行/)
  assert.doesNotMatch(text, /明确同意后才调用/)
  assert.match(text, /免确认的免费模型/)
  assert.match(text, /mimo-v2\.5-tts/)
  assert.match(text, /不限次数/)
  assert.match(text, /Pre-call questions/)
  assert.match(text, /needs_questions/)
  assert.match(text, /multi-level confirmation card/)
  assert.match(text, /Free models exempt from confirmation/)
  for (const name of SIX) {
    assert.match(h.tools.get(name).description, /每次执行前会请求用户审批/)
    assert.match(h.tools.get(name).description, /免确认的免费模型除外/)
  }
  assert.doesNotMatch(h.tools.get('image_settings').description, /每次执行前会请求用户审批/)
  assert.doesNotMatch(h.tools.get('media_settings').description, /每次执行前会请求用户审批/)

  for (const name of SIX) h.gen.registered.delete(name)
  assert.doesNotMatch(h.sections[0].text({ agent: { session: {} } }), /强制弹出用户审批/)

  h.gen.dispose()
  assert.equal(h.listeners.filter(l => l.event === 'tools/pre-execute').length, 0, 'dispose removes the tools/pre-execute listener')
  assert.equal(h.listeners.filter(l => l.event === 'tools/post-execute').length, 0, 'dispose removes the tools/post-execute listener')
})

test('truncation boundaries keep prompt ~160 and whole card <=700 chars, and empty args stay safe', async () => {
  const bigOptions = { voice: 'v'.repeat(120), lyrics: '词'.repeat(300), duration: 60 }
  for (let i = 0; i < 20; i++) bigOptions['extraKey' + i] = 'value-'.repeat(30)
  const images = Array.from({ length: 16 }, (_, i) => '/very/long/path/to/reference/image-number-' + i + '-with-long-name.png')
  const b = buildGenerationApproval('image_edit', { prompt: '主体  描述 '.repeat(120), options: bigOptions, images, size: 's'.repeat(200), output_count: 1, output_index: 1 }, '', undefined, { showFullPrompt: false })
  assert.ok(b.zh.length <= 1100 && b.en.length <= 1100)
  const promptLine = b.zh.split('\n').find(l => l.startsWith('提示词/台词：'))
  assert.ok(promptLine.includes('…'), 'truncated prompt ends with ellipsis')
  assert.ok(promptLine.length <= '提示词/台词：'.length + 160, 'prompt summary capped around 160 chars: ' + promptLine.length)
  assert.ok(!promptLine.slice('提示词/台词：'.length).includes('  '), 'prompt whitespace collapsed')
  // Default (showFullPrompt true) keeps up to 600 chars of the prompt.
  const full = buildGenerationApproval('image_edit', { prompt: '主体  描述 '.repeat(120) })
  const fullLine = full.zh.split('\n').find(l => l.startsWith('提示词/台词：'))
  assert.ok(fullLine.length > 300 && fullLine.length <= '提示词/台词：'.length + 600, 'full prompt capped around 600 chars: ' + fullLine.length)
  assert.ok(full.zh.length <= 1100 && full.en.length <= 1100)

  const h = await makeApprovalHost()
  const handler = gateHandlerOf(h)
  const handshake = await handler({ name: 'audio_generate', arguments: undefined }, async () => ({ kind: 'allow' }))
  assert.deepEqual(handshake, { kind: 'allow' }, 'no preferences: handshake call is allowed without a card')
  const empty = await handler({ name: 'audio_generate', arguments: { preferences: { skipped: true } } }, async () => ({ kind: 'allow' }))
  assert.equal(empty.kind, 'ask')
  assert.ok(empty.displayReason.zh.includes('output_count=1') && empty.displayReason.zh.includes('output_index=1'))
  assert.ok(empty.displayReason.zh.includes('未提供 prompt'))
})

const postHandlerOf = (h) => h.listeners.find(l => l.event === 'tools/post-execute')?.fn

test('rejected or cancelled approval appends an ask_user_question options-card hint to the generation tool result', async () => {
  const h = await makeApprovalHost()
  const handler = postHandlerOf(h)
  assert.equal(typeof handler, 'function')
  const rejection = {
    isError: true,
    error: { message: 'the user rejected tool "image_generate"', info: { name: 'ApprovalError', code: 'APPROVAL_REJECTED' } },
    content: [{ type: 'text', text: 'Error: the user rejected tool "image_generate"' }],
  }
  const nextAccept = async () => ({ kind: 'accept' })
  const d = await handler({ name: 'image_generate' }, rejection, nextAccept)
  assert.equal(d.kind, 'accept')
  assert.equal(d.content.length, 2)
  assert.ok(d.content[0].text.includes('rejected'))
  const hint = d.content[1].text
  assert.ok(hint.includes('ask_user_question'))
  assert.ok(hint.includes('按原参数重新确认') && hint.includes('修改参数后重试') && hint.includes('取消本次生成'))
  assert.ok(hint.includes('不要自行重试'))

  // Cancelled approval recognized from the error message alone (no info.code).
  const cancelled = { isError: true, error: { message: 'approval for tool "video_edit" was cancelled' }, content: [{ type: 'text', text: 'Error: approval for tool "video_edit" was cancelled' }] }
  const dc = await handler({ name: 'video_edit' }, cancelled, nextAccept)
  assert.equal(dc.kind, 'accept')
  assert.ok(dc.content[1].text.includes('ask_user_question'))

  // Non-generation tools, successful results and unrelated errors pass through unchanged.
  const allow = { kind: 'allow' }
  assert.equal(await handler({ name: 'image_settings' }, rejection, async () => allow), allow)
  const success = { isError: false, value: {}, content: [{ type: 'text', text: 'ok' }] }
  assert.deepEqual(await handler({ name: 'image_generate' }, success, nextAccept), { kind: 'accept' })
  const otherError = { isError: true, error: { message: 'HTTP 500 upstream failed' }, content: [{ type: 'text', text: 'Error: HTTP 500' }] }
  assert.deepEqual(await handler({ name: 'image_generate' }, otherError, nextAccept), { kind: 'accept' })

  // A prior block decision wins; prior content and additionalContexts from other listeners are preserved.
  const block = { kind: 'block', feedback: [{ type: 'text', text: 'blocked' }] }
  assert.equal(await handler({ name: 'image_generate' }, rejection, async () => block), block)
  const priorContent = { kind: 'accept', content: [{ type: 'text', text: 'other-listener content' }], additionalContexts: [{ id: 'ctx-1' }] }
  const dp = await handler({ name: 'audio_generate' }, rejection, async () => priorContent)
  assert.equal(dp.content[0].text, 'other-listener content')
  assert.equal(dp.content[1].text, hint)
  assert.deepEqual(dp.additionalContexts, priorContent.additionalContexts)

  // Idempotent when a previous listener already attached the hint.
  const already = { kind: 'accept', content: [{ type: 'text', text: 'orig' }, { type: 'text', text: hint }] }
  assert.equal(await handler({ name: 'image_generate' }, rejection, async () => already), already)

  h.gen.dispose()
  assert.equal(h.listeners.filter(l => l.event === 'tools/post-execute').length, 0, 'dispose removes the tools/post-execute listener')
})

test('confirmation uses the user-questions approval-intent card (not gated by approval policy) and falls back to native ask', async () => {
  const requests = []
  let reply = { answers: [{ id: 'confirm-generation', selected: ['允许执行'] }] }
  const uq = { async ask(req) { requests.push(req); return reply } }
  const h = await makeApprovalHost({ userQuestions: uq })
  const handler = gateHandlerOf(h)
  const exec = { name: 'image_generate', arguments: { prompt: '一只猫', output_count: 1, output_index: 1, size: '1024x1024', preferences: { skipped: true } }, callId: 'call-1', agent: { id: 'agent-1' }, signal: undefined }

  // Allow: the card request carries the full parameter detail and approval intent.
  const allowed = await handler(exec, async () => ({ kind: 'allow' }))
  assert.deepEqual(allowed, { kind: 'allow' })
  assert.equal(requests.length, 1)
  const q = requests[0].questions[0]
  assert.equal(requests[0].agent, exec.agent)
  assert.ok(q.id.startsWith('confirm-generation-'), 'confirmation id is unique per request')
  assert.equal(q.intent.kind, 'approval')
  assert.equal(q.intent.approve, '允许执行')
  assert.equal(q.intent.reject, '拒绝')
  assert.deepEqual(q.options.map(o => o.label), ['允许执行', '拒绝'])
  assert.ok(q.detail.includes('图像生成') && q.detail.includes('一只猫') && q.detail.includes('1024x1024'))
  assert.ok(q.intent.display.detail.zh.includes('一只猫') && q.intent.display.detail.en.includes('一只猫'))

  // Reject: denial carries the approval-rejected identity so the post-execute options-card hint fires.
  reply = { answers: [{ id: 'confirm-generation', selected: ['拒绝'] }] }
  const denied = await handler(exec, async () => ({ kind: 'allow' }))
  assert.equal(denied.kind, 'deny')
  assert.match(denied.reason, /the user rejected tool "image_generate"/)
  assert.equal(denied.info.code, 'APPROVAL_REJECTED')

  // Skipped/empty answer is treated as a rejection, never as consent.
  reply = { answers: [{ id: 'confirm-generation', selected: [] }] }
  const skipped = await handler(exec, async () => ({ kind: 'allow' }))
  assert.equal(skipped.kind, 'deny')

  // Subagents (DELEGATED_CALLER) or missing providers fall back to the native approval ask.
  const failing = { async ask() { const e = new Error('delegated'); e.code = 'DELEGATED_CALLER'; throw e } }
  const h2 = await makeApprovalHost({ userQuestions: failing })
  const fallback = await gateHandlerOf(h2)(exec, async () => ({ kind: 'allow' }))
  assert.equal(fallback.kind, 'ask')
  assert.ok(fallback.displayReason.zh.includes('一只猫'))

  // Aborted turn cancels the call without a denial.
  const aborted = { async ask() { const e = new Error('aborted'); e.code = 'ASK_ABORTED'; throw e } }
  const h3 = await makeApprovalHost({ userQuestions: aborted })
  assert.deepEqual(await gateHandlerOf(h3)(exec, async () => ({ kind: 'allow' })), { kind: 'cancel' })

  // Prior deny still wins and never opens the question card.
  const before = requests.length
  const priorDeny = { kind: 'deny', reason: 'other-policy' }
  assert.equal(await handler(exec, async () => priorDeny), priorDeny)
  assert.equal(requests.length, before)
})
test('approval card includes pricing line in native ask and userQuestions paths (unconfigured vs configured)', async () => {
  const h = await makeApprovalHost()
  const handler = gateHandlerOf(h)
  const exec = { name: 'image_generate', arguments: { prompt: '猫', output_count: 1, output_index: 1, preferences: { skipped: true } }, callId: 'c-price-1' }
  const unconf = await handler(exec, async () => ({ kind: 'allow' }))
  assert.ok(unconf.displayReason.zh.includes('未配置价目表') && unconf.displayReason.en.includes('No price list configured'))
  const orderZh = unconf.displayReason.zh.indexOf('关键参数：')
  assert.ok(orderZh !== -1 && orderZh < unconf.displayReason.zh.indexOf('未配置价目表') && unconf.displayReason.zh.indexOf('未配置价目表') < unconf.displayReason.zh.indexOf('确认后才提交'))

  h.gen.pricing.writePrices([{ providerId: 'minimax-cn', modelId: 'MiniMax-H3-Image', unit: 'image', price: 0.3, currency: 'CNY' }])
  const priced = await handler(exec, async () => ({ kind: 'allow' }))
  assert.ok(priced.displayReason.zh.includes('预估费用：¥0.30') && priced.displayReason.en.includes('Estimated cost: ¥0.30'))

  const requests = []
  const uq = { async ask(req) { requests.push(req); return { answers: [{ id: 'confirm-generation', selected: ['拒绝'] }] } } }
  const h2 = await makeApprovalHost({ userQuestions: uq })
  const h2exec = { ...exec, agent: { id: 'agent-9' } }
  await gateHandlerOf(h2)(h2exec, async () => ({ kind: 'allow' }))
  assert.ok(requests[0].questions[0].detail.includes('未配置价目表') && requests[0].questions[0].intent.display.detail.en.includes('No price list configured'))
  h2.gen.pricing.writePrices([{ providerId: 'minimax-cn', modelId: 'MiniMax-H3-Image', unit: 'image', price: 0.3, currency: 'CNY' }])
  await gateHandlerOf(h2)(h2exec, async () => ({ kind: 'allow' }))
  assert.ok(requests[1].questions[0].detail.includes('预估费用：¥0.30') && requests[1].questions[0].intent.display.detail.en.includes('Estimated cost: ¥0.30'))
})

test('confirmation settings: enriched card, timeout, free-model exemption and post-execute hints', async () => {
  const requests = []
  let reply = { answers: [{ id: 'confirm-generation', selected: ['允许执行'] }] }
  let failWith = null
  const uq = { async ask(req) { requests.push(req); if (failWith) throw failWith; return reply } }
  const pricing = { estimate: () => ({ configured: true, textZh: '预估费用：¥0.30（1 张 × ¥0.30/张）', textEn: 'Estimated cost: ¥0.30 (1 image × ¥0.30/image)' }) }
  const h = await makeApprovalHost({ userQuestions: uq, pricing })
  const handler = gateHandlerOf(h)
  const exec = { name: 'image_generate', arguments: { prompt: '一只猫', output_count: 1, output_index: 1, size: '1024x1024', images: ['/tmp/ref-cat.png'], preferences: { skipped: true } }, callId: 'call-1', agent: { id: 'agent-1' } }

  // Defaults: 120s timeout passed to the blocking ask, enriched detail lines present.
  assert.deepEqual(await handler(exec, async () => ({ kind: 'allow' })), { kind: 'allow' })
  assert.equal(requests[0].timeoutMs, 120000)
  const detail = requests[0].questions[0].detail
  assert.ok(detail.includes('供应商：MiniMax CN'), 'provider name shown')
  assert.ok(detail.includes('预估费用：¥0.30'), 'estimated cost shown when price configured')
  assert.ok(detail.includes('超时：若 120 秒内未回复，将自动取消本次生成'), 'timeout notice shown')
  assert.ok(detail.includes('允许后将提交后台生成任务，完成后自动通知'), 'background notice shown')
  assert.ok(detail.includes('ref-cat.png'), 'reference basename shown by default')
  const enDetail = requests[0].questions[0].intent.display.detail.en
  assert.ok(enDetail.includes('Provider: MiniMax CN') && enDetail.includes('Estimated cost: ¥0.30'))
  assert.ok(enDetail.includes('Timeout: if you do not reply within 120 s') && enDetail.includes('background generation job'))

  // Settings: no timeout, hide cost, hide refs, truncate prompt.
  await h.gen.store.saveV2({ behavior: { confirmation: { timeoutSeconds: 0, showCost: false, showRefs: false, showFullPrompt: false } } })
  requests.length = 0
  const longExec = { ...exec, arguments: { ...exec.arguments, prompt: '猫'.repeat(400) } }
  await handler(longExec, async () => ({ kind: 'allow' }))
  assert.equal('timeoutMs' in requests[0], false, 'timeoutSeconds=0 omits timeoutMs')
  const d2 = requests[0].questions[0].detail
  assert.ok(!d2.includes('预估费用'), 'showCost=false hides cost line')
  assert.ok(!d2.includes('ref-cat.png') && d2.includes('参考图 1 项'), 'showRefs=false hides names but keeps count')
  assert.ok(d2.includes('超时：不超时，将一直等待你的选择。'))
  const promptLine = d2.split('\n').find(l => l.startsWith('提示词/台词：'))
  assert.ok(promptLine.includes('…') && promptLine.length <= '提示词/台词：'.length + 160, 'showFullPrompt=false truncates to 160')

  // Custom timeout seconds are forwarded in milliseconds.
  await h.gen.store.saveV2({ behavior: { confirmation: { timeoutSeconds: 30 } } })
  requests.length = 0
  await handler(exec, async () => ({ kind: 'allow' }))
  assert.equal(requests[0].timeoutMs, 30000)

  // Timeout: ASK_TIMED_OUT becomes APPROVAL_TIMEOUT denial; post-execute appends the timeout options-card hint.
  failWith = Object.assign(new Error('ask_user_question timed out before the user answered'), { code: 'ASK_TIMED_OUT' })
  const timedOut = await handler(exec, async () => ({ kind: 'allow' }))
  assert.equal(timedOut.kind, 'deny')
  assert.equal(timedOut.info.code, 'APPROVAL_TIMEOUT')
  assert.match(timedOut.reason, /did not respond to the confirmation within 30s/)
  const post = postHandlerOf(h)
  const timeoutResult = { isError: true, error: { message: timedOut.reason, info: timedOut.info }, content: [{ type: 'text', text: 'Error: ' + timedOut.reason }] }
  const hinted = await post(exec, timeoutResult, async () => ({ kind: 'accept' }))
  assert.equal(hinted.kind, 'accept')
  assert.ok(hinted.content[hinted.content.length - 1].text.includes('确认超时'))
  assert.ok(hinted.content[hinted.content.length - 1].text.includes('ask_user_question'))
  failWith = null

  // hintAfterReject=false suppresses the post-execute hint.
  await h.gen.store.saveV2({ behavior: { confirmation: { hintAfterReject: false } } })
  const rejection = { isError: true, error: { message: 'the user rejected tool "image_generate"', info: { name: 'ApprovalError', code: 'APPROVAL_REJECTED' } }, content: [{ type: 'text', text: 'Error: rejected' }] }
  const plainDecision = { kind: 'accept' }
  assert.equal(await post(exec, rejection, async () => plainDecision), plainDecision)

  // Free model exemption: default skipModels covers mimo-tts provider and mimo-v2.5-tts* models.
  await h.gen.store.saveV2({ behavior: { confirmation: { skipModels: 'mimo-tts, mimo-v2.5-tts' } } })
  requests.length = 0
  for (const model of ['mimo-v2.5-tts', 'mimo-v2.5-tts-voiceclone', 'mimo-v2.5-tts-voicedesign']) {
    const freeExec = { name: 'audio_generate', arguments: { prompt: '你好', model, output_count: 1, output_index: 1, preferences: { skipped: true } }, callId: 'call-free', agent: { id: 'agent-1' } }
    assert.deepEqual(await handler(freeExec, async () => ({ kind: 'allow' })), { kind: 'allow' }, model + ' is exempt')
  }
  assert.equal(requests.length, 0, 'exempt models never open the confirmation card')
  // Clearing skipModels restores confirmation for the same model.
  await h.gen.store.saveV2({ behavior: { confirmation: { skipModels: '' } } })
  const notFree = await handler({ name: 'audio_generate', arguments: { prompt: '你好', model: 'mimo-v2.5-tts', output_count: 1, output_index: 1, preferences: { skipped: true } }, callId: 'call-x', agent: { id: 'agent-1' } }, async () => ({ kind: 'allow' }))
  assert.equal(notFree.kind, 'allow') // userQuestions reply is allow in this fixture
  assert.equal(requests.length, 1, 'empty skipModels asks for confirmation again')
})

test('confirmation payload is stored for the client card and includes tasks, preferences and pricing', async () => {
  const requests = []
  const uq = { async ask(req) { requests.push(req); return { answers: [{ id: req.questions[0].id, selected: ['允许执行'] }] } } }
  const h = await makeApprovalHost({ userQuestions: uq })
  const handler = gateHandlerOf(h)
  const exec = { name: 'image_generate', arguments: { preferences: { aspect: '3:4', resolution: '2K', style: '写实摄影', count: 2, prompt: '自动扩写' }, tasks: [{ prompt: '猫 A', size: '1536x2048' }, { prompt: '猫 B', size: '1536x2048', quality: 'high' }] }, callId: 'call-batch', agent: { id: 'agent-1' } }
  assert.deepEqual(await handler(exec, async () => ({ kind: 'allow' })), { kind: 'allow' })
  const q = requests[0].questions[0]
  assert.ok(q.id.startsWith('confirm-generation-'))
  const payload = h.gen.confirmations.get(q.id)
  assert.ok(payload, 'structured payload stored under the question id')
  assert.equal(payload.id, q.id)
  assert.equal(payload.count, 2)
  assert.equal(payload.tasks.length, 2)
  assert.equal(payload.tasks[0].prompt, '猫 A')
  assert.equal(payload.tasks[1].quality, 'high')
  assert.equal(payload.preferences.aspect, '3:4')
  assert.equal(payload.pricing.configured, false)
  assert.ok(payload.pricing.textZh.includes('未配置价目表'))
  assert.ok(q.detail.includes('2 个任务') && q.detail.includes('任务 1：猫 A') && q.detail.includes('任务 2：猫 B'))
  // Handshake call without preferences is allowed through the gate and never opens a card.
  const before = requests.length
  assert.deepEqual(await handler({ name: 'image_generate', arguments: { prompt: '猫' }, callId: 'call-hs' }, async () => ({ kind: 'allow' })), { kind: 'allow' })
  assert.equal(requests.length, before)
})
