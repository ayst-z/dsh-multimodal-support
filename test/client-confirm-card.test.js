import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

class StubFormModel {
  constructor(scope) { this.scope = scope }
  bind(project) { return { getSnapshot: () => project(), subscribe: () => () => {} } }
  shell() { return { available: true, writable: true } }
  field() { return { text: '', overridden: false, invalid: false } }
  actions() { return {} }
  dispose() {}
}

function createMiniReact() {
  const instances = new Map()
  let current = null, cursor = 0, pending = []
  const ReactStub = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity).filter(c => c !== null && c !== undefined && typeof c !== 'boolean') }),
    useState(init) {
      const inst = current, k = cursor++
      if (!(k in inst.h)) inst.h[k] = { v: typeof init === 'function' ? init() : init }
      const set = next => { const slot = inst.h[k]; const nv = typeof next === 'function' ? next(slot.v) : next; if (!Object.is(nv, slot.v)) slot.v = nv }
      return [inst.h[k].v, set]
    },
    useRef(init) { const inst = current, k = cursor++; if (!(k in inst.h)) inst.h[k] = { v: { current: init } }; return inst.h[k].v },
    useEffect(fn, deps) { queueEffect(fn, deps) },
    useLayoutEffect(fn, deps) { queueEffect(fn, deps) },
    useSyncExternalStore(_sub, get) { return get() },
  }
  function queueEffect(fn, deps) {
    const inst = current, k = cursor++
    const prev = inst.d[k]
    const changed = !prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((d, i) => !Object.is(d, prev.deps[i]))
    inst.d[k] = { deps }
    if (changed) {
      const idx = pending.length
      pending.push(null)
      pending[idx] = () => {
        if (typeof inst.c[k] === 'function') { try { inst.c[k]() } catch {} }
        const clean = fn()
        inst.c[k] = typeof clean === 'function' ? clean : undefined
      }
    }
  }
  function mount(Component, initialProps) {
    let rootProps = initialProps
    const rootKey = 'root:' + (Component.name || 'comp')
    function renderNode(node, path, seen) {
      if (node === null || node === undefined || typeof node !== 'object') return node
      if (Array.isArray(node)) return node.map((n, i) => renderNode(n, path + '/' + i, seen))
      if (typeof node.type === 'function') {
        const key = path + ':' + (node.type.name || 'fn')
        seen.add(key)
        let inst = instances.get(key)
        if (!inst) { inst = { h: [], d: [], c: [] }; instances.set(key, inst) }
        const prevInst = current, prevCur = cursor
        current = inst; cursor = 0
        let out
        try { out = node.type(node.props || {}) } finally { current = prevInst; cursor = prevCur }
        return renderNode(out, key + '/r', seen)
      }
      return { type: node.type, props: node.props || {}, children: (node.children || []).map((c, i) => renderNode(c, path + '/' + i, seen)) }
    }
    function renderOnce() {
      const seen = new Set([rootKey])
      let inst = instances.get(rootKey)
      if (!inst) { inst = { h: [], d: [], c: [] }; instances.set(rootKey, inst) }
      const prevInst = current, prevCur = cursor
      current = inst; cursor = 0
      let out
      try { out = Component(rootProps) } finally { current = prevInst; cursor = prevCur }
      const tree = renderNode(out, rootKey + '/r', seen)
      for (const [key, instX] of instances) {
        if (!seen.has(key)) {
          for (const cl of instX.c) if (typeof cl === 'function') { try { cl() } catch {} }
          instances.delete(key)
        }
      }
      const jobs = pending.splice(0)
      for (const j of jobs) if (typeof j === 'function') j()
      return tree
    }
    let lastTree = renderOnce()
    return {
      tree: () => lastTree,
      update(nextProps) { rootProps = nextProps; lastTree = renderOnce(); return lastTree },
      async flush(rounds = 6) {
        lastTree = renderOnce()
        for (let i = 0; i < rounds; i++) { await new Promise(r => setTimeout(r, 4)); lastTree = renderOnce() }
        return lastTree
      },
      unmount() {
        for (const instX of instances.values()) for (const cl of instX.c) if (typeof cl === 'function') { try { cl() } catch {} }
        instances.clear()
      },
    }
  }
  return { ReactStub, mount }
}

function walkAll(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return
  if (Array.isArray(node)) { for (const n of node) walkAll(n, visit); return }
  visit(node)
  for (const c of node.children || []) walkAll(c, visit)
}
function findAll(tree, pred) { const out = []; walkAll(tree, n => { if (pred(n)) out.push(n) }); return out }
function findOne(tree, pred) { return findAll(tree, pred)[0] }
function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return (node.children || []).map(textOf).join('')
}
function click(node) { assert.ok(node, 'expected clickable node'); node.props.onClick({ stopPropagation() {}, preventDefault() {} }) }

const CONFIRM_Q_ID = 'confirm-generation-7f3a-uuid'

function makeQuestion(id = CONFIRM_Q_ID, intentKind = 'approval') {
  return {
    id, intent: { kind: intentKind }, header: '生成确认', question: '是否执行本次生成？',
    detail: '兜底详情文本：模型 MiniMax，预估 ¥1.20，超时 120 秒',
    options: [{ label: '允许执行' }, { label: '拒绝' }],
  }
}

function makeInfo(overrides = {}) {
  const longPrompt1 = '画一只穿宇航服的橘猫站在月球上，背景是深蓝色星空与地球，细腻写实光影，超高细节\n第二行补充：不要文字水印 ' + '细节描述'.repeat(60) + 'UNIQUE_TAIL_99'
  return {
    id: CONFIRM_Q_ID, toolName: 'image_generate', actionZh: '图像生成', actionEn: 'Image generation',
    providerName: 'MiniMax', providerId: 'minimax-cn', model: 'm3', modelZh: '海螺 H3 生图', modelEn: 'MiniMax H3 Image',
    count: 4,
    tasks: [
      { index: 0, prompt: longPrompt1, size: '1024x1536', quality: 'hd', options: { style: 'vivid' }, params: { seed: 42 }, refs: [{ kind: 'image', labelZh: '参考图', labelEn: 'Reference', count: 1, names: ['ref-a.png'] }], rawArgs: { prompt: longPrompt1, size: '1024x1536', secretOpt: 'rawMarkerAlpha' } },
      { index: 1, prompt: '第二张小兔宇航员', size: '1024x1024', quality: '', options: {}, params: {}, refs: [], rawArgs: { prompt: '第二张小兔宇航员', count: 1 } },
    ],
    pricing: { configured: true, textZh: '预估费用：¥1.20（4 张 × ¥0.30/张）', textEn: 'Estimated cost: ¥1.20' },
    timeoutSeconds: 120, showFullPrompt: true, showRefs: true, createdAt: Date.now(),
    preferences: { aspect: '3:4', resolution: '2K', style: '写实摄影', count: 2, prompt: '自动扩写', extraSix: 'should-not-show' },
    ...overrides,
  }
}

async function setupCard(opts = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const effectDisposers = []
  const dicts = new Map()
  const slotsRegistered = []
  let disposedFlags = 0
  const locale = opts.locale || 'zh'
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } } },
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
    fetch: async () => ({ ok: false, status: 404, json: async () => ({ ok: false }) }),
    setTimeout, clearTimeout, setInterval: () => ({ unref() {} }), clearInterval() {}, queueMicrotask, URL,
  }
  vm.runInNewContext(code, sandbox)
  const mini = createMiniReact()
  const primitiveStub = {
    SettingsFormModel: StubFormModel, SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField', settingsTextField: f => ({ field: f }),
    DisclosureRow: 'DisclosureRow', TextShimmer: 'TextShimmer', InspectButton: 'InspectButton', IconBrowseOutlineRegular: 'IconBrowseOutlineRegular',
    MenuSurface: 'MenuSurface', MenuGroup: 'MenuGroup', StateDot: 'StateDot', Toast: 'Toast',
    IconCheckOutlineRegular: 'IconCheckOutlineRegular', IconChevronDownOutlineRegular: 'IconChevronDownOutlineRegular', IconChevronRightOutlineRegular: 'IconChevronRightOutlineRegular',
  }
  const mod = loadedModule.factory(id => id === 'react' ? mini.ReactStub : primitiveStub)
  const ctx = {
    effect(fn) { const d = fn(); effectDisposers.push(d); return d },
    get() { return undefined },
    locale: {
      register(ns, langs) { for (const [l, d] of Object.entries(langs)) dicts.set(ns + ':' + l, d); return () => {} },
      bind: ns => (key, params) => {
        let v = dicts.get(ns + ':' + locale)?.[key] ?? dicts.get(ns + ':en')?.[key] ?? key
        if (params && typeof v === 'string') v = v.replace(/\{([a-zA-Z]+)\}/g, (w, k) => params[k] !== undefined ? String(params[k]) : w)
        return v
      },
    },
    slots: {
      inject: (_n, f) => f(),
      register(o, C) { slotsRegistered.push({ slotName: o.name, opts: o, Component: C }); return () => { disposedFlags++ } },
      entries: () => [],
    },
    configForms: { get: () => ({ subscribe: () => () => {}, getSnapshot: () => ({ value: {} }) }), whileServed: (_n, f) => f() },
  }
  mod.apply(ctx)
  const reg = slotsRegistered.find(s => s.slotName === 'conversation.composer')
  const ctxBind = ns => ctx.locale.bind(ns)
  function mountConfirm(pi, fetchImpl, extra = {}) {
    const q = pi.questions[0]
    const props = { matched: pi, pendingInteraction: pi, t: ctxBind(reg.opts.locale || 'dsh-multimodal-support-gen'), fetchImpl, ...extra }
    const m = mini.mount(reg.Component, props)
    return m
  }
  return { reg, mountConfirm, dicts, effectDisposers, getDisposedCount: () => disposedFlags, setDisposedCount: v => { disposedFlags = v } }
}

function makePi(q = makeQuestion(), answerImpl) {
  const calls = []
  const answer = answerImpl || (async payload => { calls.push(payload); return true })
  return { questions: [q], answer: answerImpl ? answer : async payload => { calls.push(payload); return true }, calls }
}

test('注册：conversation.composer chain 插槽 priority -20 且 select 只接管 confirm-generation* + approval intent；effect dispose 可注销', async () => {
  const s = await setupCard()
  assert.ok(s.reg, 'conversation.composer slot registered')
  assert.equal(s.reg.opts.name, 'conversation.composer')
  assert.equal(s.reg.opts.priority, -20, 'priority -20 beats user-questions 0 and approval 1')
  assert.equal(typeof s.reg.opts.select, 'function')
  const q1 = makeQuestion()
  const pi1 = makePi(q1)
  assert.equal(s.reg.opts.select({ pendingInteraction: pi1 }), pi1, 'confirm-generation* + approval matched')
  assert.equal(s.reg.opts.select({ pendingInteraction: makePi(makeQuestion('other-question-1')) }), null, 'unrelated question id ignored')
  assert.equal(s.reg.opts.select({ pendingInteraction: makePi(makeQuestion('confirm-generation-x', 'plan-review')) }), null, 'non-approval intent ignored')
  assert.equal(s.reg.opts.select({ pendingInteraction: { questions: [{ header: 'no id' }] } }), null)
  assert.equal(s.reg.opts.select({ pendingInteraction: null }), null)
  assert.equal(s.getDisposedCount(), 0)
  for (const d of s.effectDisposers.reverse()) if (typeof d === 'function') d()
  assert.ok(s.getDisposedCount() >= 1, 'effect disposer runs slot registration cleanup')
})

test('一级摘要与二/三级折叠：大标题含数量、模型、费用、超时、preferences chips(<=5)、任务列表与标签；二/三级逐层展开', async () => {
  const s = await setupCard()
  const info = makeInfo()
  const fetchImpl = async url => {
    assert.equal(url, '/api/dsh-multimodal-support/confirmations/' + encodeURIComponent(CONFIRM_Q_ID))
    return { ok: true, status: 200, json: async () => ({ ok: true, confirmation: info }) }
  }
  const pi = makePi()
  const m = s.mountConfirm(pi, fetchImpl)
  await m.flush(4)
  const tree = m.tree()
  assert.ok(textOf(tree).includes('等待确认'))
  assert.equal(textOf(findOne(tree, n => n.props?.['data-confirm-action'])), '图像生成')
  assert.equal(textOf(findOne(tree, n => n.props?.['data-confirm-title'])), '生成 4 张图片')
  assert.ok(textOf(findOne(tree, n => n.props?.['data-confirm-model'])).includes('MiniMax / 海螺 H3 生图'))
  assert.equal(textOf(findOne(tree, n => n.props?.['data-confirm-count'])), '4 张')
  assert.ok(textOf(findOne(tree, n => n.props?.['data-confirm-cost'])).includes('¥1.20'))
  assert.ok(textOf(findOne(tree, n => n.props?.['data-confirm-timeout'])).includes('120') && textOf(findOne(tree, n => n.props?.['data-confirm-timeout'])).includes('不扣额度'))
  const prefBox = findOne(tree, n => n.props?.['data-confirm-preferences'])
  assert.ok(prefBox && textOf(prefBox).includes('用户选择'))
  const chips = findAll(prefBox, n => n.props?.['data-pref-chip'])
  assert.equal(chips.length, 5, 'preferences chips capped at 5')
  assert.ok(textOf(prefBox).includes('aspect: 3:4') && !textOf(prefBox).includes('extraSix'))

  // Tasks summary & truncation tags
  const taskRows = findAll(tree, n => n.props?.['data-confirm-task'])
  assert.equal(taskRows.length, 2)
  assert.ok(textOf(taskRows[0]).includes('#1') && textOf(taskRows[1]).includes('#2'))
  assert.ok(findOne(taskRows[0], n => n.props?.['data-task-size']) && textOf(findOne(taskRows[0], n => n.props?.['data-task-size'])).includes('1024x1536'))
  assert.ok(findOne(taskRows[0], n => n.props?.['data-task-quality']))
  assert.equal(textOf(tree).includes('UNIQUE_TAIL_99'), false, 'full long prompt tail not in collapsed DOM')

  // Level 2 collapsed initially; Level 3 button absent until Level 2 opens
  assert.equal(findOne(tree, n => n.props?.['data-confirm-detail-panel']), undefined, 'level 2 closed by default')
  assert.equal(findOne(tree, n => n.props?.['data-confirm-toggle-raw']), undefined, 'level 3 toggle not visible before level 2 expands')
  click(findOne(tree, n => n.props?.['data-confirm-toggle-detail'] === '1'))
  await m.flush(2)
  const t2 = m.tree()
  assert.ok(findOne(t2, n => n.props?.['data-confirm-detail-panel']))
  const fullP = findOne(t2, n => n.props?.['data-confirm-full-prompt'] === '0')
  assert.ok(textOf(fullP).includes('UNIQUE_TAIL_99') && textOf(fullP).includes('第二行补充'), 'full prompt with newlines shown in level 2')
  assert.ok(textOf(t2).includes('ref-a.png'), 'reference file names shown')
  assert.ok(textOf(findOne(t2, n => n.props?.['data-confirm-bg-note'])).includes('job_kill'))
  assert.equal(findOne(t2, n => n.props?.['data-confirm-raw-json']), undefined, 'raw JSON pre hidden until level 3 clicked')

  click(findOne(t2, n => n.props?.['data-confirm-toggle-raw'] === '1'))
  await m.flush(2)
  const pre = findOne(m.tree(), n => n.props?.['data-confirm-raw-json'])
  assert.ok(pre && pre.type === 'pre')
  const parsed = JSON.parse(textOf(pre))
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0].secretOpt, 'rawMarkerAlpha')
  m.unmount()
})

test('一级未配置价目表琥珀警示与超时 0 不超时文案；preferences.skipped 时不显示 chips；英文文案', async () => {
  const s = await setupCard()
  const info = makeInfo({ toolName: 'video_generate', count: 2, timeoutSeconds: 0, pricing: { configured: false, textZh: '' }, preferences: { skipped: true, count: 2 }, modelZh: '海螺视频' })
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, confirmation: info }) })
  const m = s.mountConfirm(makePi(), fetchImpl)
  await m.flush(4)
  assert.equal(textOf(findOne(m.tree(), n => n.props?.['data-confirm-title'])), '生成 2 个视频')
  const warn = findOne(m.tree(), n => n.props?.['data-confirm-pricing-warning'])
  assert.ok(warn, 'amber missing-price warning box shown')
  assert.ok(textOf(warn).includes('未配置价目表') && textOf(warn).includes('设置 → 生成 → 设置 → 价目表') && textOf(warn).includes('向供应商获取官方价格'))
  assert.equal(textOf(findOne(m.tree(), n => n.props?.['data-confirm-timeout'])), '不超时，将一直等待')
  assert.equal(findOne(m.tree(), n => n.props?.['data-confirm-preferences']), undefined, 'skipped preferences ignored')
  m.unmount()

  const se = await setupCard({ locale: 'en' })
  const infoEn = makeInfo({ toolName: 'video_generate', count: 2 })
  const me = se.mountConfirm(makePi(), async () => ({ ok: true, json: async () => ({ ok: true, confirmation: infoEn }) }))
  await me.flush(4)
  assert.equal(textOf(findOne(me.tree(), n => n.props?.['data-confirm-title'])), 'Generate 2 videos')
  assert.ok(textOf(me.tree()).includes('View full prompt & parameters'))
  assert.ok(textOf(findOne(me.tree(), n => n.props?.['data-confirm-allow'])) === 'Allow execution')
  assert.equal(textOf(findOne(me.tree(), n => n.props?.['data-confirm-reject'])), 'Reject')
  assert.ok(textOf(findOne(me.tree(), n => n.props?.['data-confirm-preferences'])).includes('Your choices'))
  me.unmount()
})

test('作答与键盘：允许/拒绝调用 matched.answer 指定载荷；提交中禁用；失败恢复可点；Enter/Esc 在非输入/按钮焦点时触发', async () => {
  const s = await setupCard()
  const info = makeInfo({ tasks: [makeInfo().tasks[0]] })
  const fetchImpl = async () => ({ ok: true, json: async () => ({ ok: true, confirmation: info }) })
  const piAllow = makePi()
  const m1 = s.mountConfirm(piAllow, fetchImpl)
  await m1.flush(4)
  click(findOne(m1.tree(), n => n.props?.['data-confirm-allow'] === '1'))
  await m1.flush(2)
  assert.deepEqual(JSON.parse(JSON.stringify(piAllow.calls)), [{ answers: [{ id: CONFIRM_Q_ID, selected: ['允许执行'] }] }])
  assert.equal(findOne(m1.tree(), n => n.props?.['data-confirm-allow'] === '1').props.disabled, true)
  assert.equal(findOne(m1.tree(), n => n.props?.['data-confirm-reject'] === '1').props.disabled, true)
  m1.unmount()

  // Reject via click + keyboard behavior
  const piKey = makePi()
  const m2 = s.mountConfirm(piKey, fetchImpl)
  await m2.flush(4)
  click(findOne(m2.tree(), n => n.props?.['data-confirm-reject'] === '1'))
  await m2.flush(2)
  assert.deepEqual(JSON.parse(JSON.stringify(piKey.calls)), [{ answers: [{ id: CONFIRM_Q_ID, selected: ['拒绝'] }] }])
  m2.unmount()

  const piK2 = makePi()
  const m3 = s.mountConfirm(piK2, fetchImpl)
  await m3.flush(4)
  const rootKey = () => findOne(m3.tree(), n => n.props?.['data-gen-confirm-card']).props.onKeyDown
  rootKey()({ key: 'Enter', target: { tagName: 'BUTTON' }, preventDefault() {} })
  assert.equal(piK2.calls.length, 0, 'Enter on button ignored (native button handles it)')
  rootKey()({ key: 'Enter', target: { tagName: 'DIV' }, preventDefault() {} })
  assert.equal(piK2.calls.length, 1)
  assert.deepEqual(Array.from(piK2.calls[0].answers[0].selected), ['允许执行'])
  m3.unmount()

  const piEsc = makePi()
  const mEsc = s.mountConfirm(piEsc, fetchImpl)
  await mEsc.flush(4)
  const escKey = findOne(mEsc.tree(), n => n.props?.['data-gen-confirm-card']).props.onKeyDown
  escKey({ key: 'Escape', target: { tagName: 'INPUT' }, preventDefault() {} })
  assert.equal(piEsc.calls.length, 0, 'Esc inside input ignored')
  escKey({ key: 'Escape', target: { tagName: 'DIV' }, preventDefault() {} })
  assert.equal(piEsc.calls.length, 1)
  assert.deepEqual(Array.from(piEsc.calls[0].answers[0].selected), ['拒绝'])
  mEsc.unmount()

  // Failure restores buttons
  let failNext = true
  let releaseGate = null
  const callsF = []
  const piFail = {
    questions: [makeQuestion()],
    answer: payload => {
      callsF.push(payload)
      if (!failNext) return Promise.resolve(true)
      return new Promise((resolve, reject) => { releaseGate = err => err ? reject(err) : resolve(true) })
    },
  }
  const mF = s.mountConfirm(piFail, fetchImpl)
  await mF.flush(4)
  click(findOne(mF.tree(), n => n.props?.['data-confirm-allow'] === '1'))
  await mF.flush(1)
  assert.equal(findOne(mF.tree(), n => n.props?.['data-confirm-allow'] === '1').props.disabled, true, 'disabled while submitting (pending promise)')
  releaseGate(new Error('rpc down'))
  await mF.flush(4)
  assert.equal(findOne(mF.tree(), n => n.props?.['data-confirm-allow'] === '1').props.disabled, false, 'buttons re-enabled after failure')
  assert.ok(findOne(mF.tree(), n => n.props?.role === 'alert'))
  failNext = false
  click(findOne(mF.tree(), n => n.props?.['data-confirm-reject'] === '1'))
  await mF.flush(3)
  assert.deepEqual(JSON.parse(JSON.stringify(callsF.at(-1))), { answers: [{ id: CONFIRM_Q_ID, selected: ['拒绝'] }] })
  mF.unmount()
})

test('回退：确认详情 GET 404 或网络失败时显示 question.detail 兜底文本且允许/拒绝按钮仍可用', async () => {
  const s = await setupCard()
  const q = makeQuestion()
  const pi = makePi(q)
  const m404 = s.mountConfirm(pi, async () => ({ ok: false, status: 404, json: async () => ({ ok: false }) }))
  await m404.flush(4)
  const fb = findOne(m404.tree(), n => n.props?.['data-confirm-detail-fallback'] === '1')
  assert.ok(fb, 'fallback detail block rendered on 404')
  assert.equal(textOf(fb), q.detail)
  const allowBtn = findOne(m404.tree(), n => n.props?.['data-confirm-allow'] === '1')
  assert.ok(allowBtn && allowBtn.props.disabled === false, 'allow button usable in fallback')
  click(allowBtn)
  await m404.flush(2)
  assert.deepEqual(JSON.parse(JSON.stringify(pi.calls)), [{ answers: [{ id: CONFIRM_Q_ID, selected: ['允许执行'] }] }])
  m404.unmount()

  const pi2 = makePi(q)
  const mNet = s.mountConfirm(pi2, async () => { throw new Error('network error') })
  await mNet.flush(4)
  assert.ok(textOf(findOne(mNet.tree(), n => n.props?.['data-confirm-detail-fallback'])) === q.detail, 'fallback detail shown on network failure')
  const rejBtn = findOne(mNet.tree(), n => n.props?.['data-confirm-reject'] === '1')
  assert.equal(rejBtn.props.disabled, false)
  click(rejBtn)
  await mNet.flush(2)
  assert.deepEqual(Array.from(pi2.calls[0].answers[0].selected), ['拒绝'])
  mNet.unmount()
})
