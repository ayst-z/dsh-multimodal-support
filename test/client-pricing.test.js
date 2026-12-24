import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createPricingStore, PRICE_UNITS } from '../host/pricing.js'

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

function sampleConfigWire() {
  return {
    version: 2,
    providers: [
      { id: 'mm', name: 'MiniMax', keyConfigured: true, models: [{ id: 'img1', kind: 'image', adapter: 'openai-images', options: {} }, { id: 'vid1', kind: 'video', adapter: 'minimax-video', options: {} }] },
      { id: 'mimo-tts', name: 'MiMo 语音', keyConfigured: true, protocol: 'mimo-tts', models: [{ id: 'spk1', kind: 'audio', adapter: 'mimo-tts', options: {} }] },
    ],
    active: { image: { providerId: 'mm', modelId: 'img1' }, audio: { providerId: 'mimo-tts', modelId: 'spk1' }, video: { providerId: '', modelId: '' } },
    behavior: { outputLimit: true, proactiveRead: false, promptPresets: { image: [], audio: [], video: [] }, imageDefaults: { promptOptimization: true } },
  }
}

function sampleUsageSummary() {
  return {
    currency: 'CNY',
    today: { cost: 0.3, count: 1 }, month: { cost: 3.6, count: 4 }, total: { cost: 12.5, count: 20 },
    byModel: [
      { providerId: 'mm', modelId: 'img1', count: 4, cost: 3.6, quantity: 4, unit: 'image' },
      { providerId: 'mm', modelId: 'unpriced', count: 2, cost: null, quantity: 2, unit: 'image' },
    ],
  }
}

async function setupPricing(t, opts = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'mm-client-pricing-'))
  const store = createPricingStore({ directory: dir })
  if (opts.seed) store.writePrices(opts.seed)
  const cleanups = []
  t.after(async () => {
    for (const fn of cleanups) { try { fn() } catch {} }
    try { store.dispose?.() } catch {}
    await rm(dir, { recursive: true, force: true })
  })
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const timers = []
  const setIntervalSpy = (fn, ms) => { const h = { fn, ms }; timers.push(h); return h }
  const clearIntervalSpy = () => {}
  const configWire = sampleConfigWire()
  const globalFetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, config: structuredClone(configWire) }) })
  const puts = []
  const state = { failGet: Boolean(opts.failGet), failPut: false, failUsage: Boolean(opts.failUsage), usage: opts.usage || sampleUsageSummary() }
  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('/balance')) return { ok: true, status: 200, json: async () => ({ ok: true, items: [] }) }
    if (u.includes('/pricing')) {
      const method = String(init.method || 'GET').toUpperCase()
      if (method === 'GET') {
        if (state.failGet) return { ok: false, status: 500, json: async () => ({ ok: false }) }
        return { ok: true, status: 200, json: async () => ({ ok: true, prices: store.readPrices(), units: PRICE_UNITS }) }
      }
      const body = JSON.parse(String(init.body))
      puts.push(body)
      if (state.failPut) return { ok: false, status: 400, json: async () => ({ ok: false, error: 'validation stack detail secret' }) }
      try {
        const next = store.writePrices(body.prices)
        return { ok: true, status: 200, json: async () => ({ ok: true, prices: next }) }
      } catch (err) {
        return { ok: false, status: 400, json: async () => ({ ok: false, error: String(err.message) }) }
      }
    }
    if (u.includes('/usage')) {
      if (state.failUsage) return { ok: false, status: 500, json: async () => ({ ok: false }) }
      return { ok: true, status: 200, json: async () => ({ ok: true, summary: structuredClone(state.usage) }) }
    }
    return { ok: true, json: async () => ({ ok: true }) }
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } } },
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
    fetch: globalFetch, setTimeout, clearTimeout, setInterval: setIntervalSpy, clearInterval: clearIntervalSpy, queueMicrotask, URL,
    localStorage: { getItem: () => null, setItem() {} },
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
  const dicts = new Map()
  const slotsRegistered = []
  const locale = opts.locale || 'zh'
  const ctx = {
    effect(fn) { fn(); return () => {} },
    get() { return undefined },
    locale: {
      register(ns, langs) { for (const [l, d] of Object.entries(langs)) dicts.set(ns + ':' + l, d); return () => {} },
      bind: ns => (key, params) => {
        let v = dicts.get(ns + ':' + locale)?.[key] ?? dicts.get(ns + ':en')?.[key] ?? key
        if (params && typeof v === 'string') v = v.replace(/\{([a-zA-Z]+)\}/g, (w, k) => params[k] !== undefined ? String(params[k]) : w)
        return v
      },
    },
    slots: { inject: (_n, f) => f(), register(o, C) { slotsRegistered.push({ slotName: o.name, opts: o, Component: C }); return () => {} }, entries: () => [] },
    configForms: { get: () => ({ subscribe: () => () => {}, getSnapshot: () => ({ value: {} }) }), whileServed: (_n, f) => f() },
  }
  mod.apply(ctx)
  const entry = slotsRegistered.find(x => x.slotName === 'settings.section' && x.opts.id === 'dsh-multimodal-generation')
  function mountSettings() {
    const props = { t: ctx.locale.bind(entry.opts.locale), ...entry.opts.inject('s1'), fetchImpl, openSettings() {} }
    const m = mini.mount(entry.Component, props)
    cleanups.push(() => m.unmount())
    click(findOne(m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
    return m
  }
  return { mountSettings, puts, state, store }
}
function setPricingField(tree, name, value) {
  const el = findOne(tree, n => n.props?.['data-pricing-field'] === name)
  assert.ok(el, 'pricing field found: ' + name)
  el.props.onChange({ target: { value } })
}

test('价目表卡：默认空态精确提示文案、添加单价表单 PUT 载荷 { providerId, modelId, unit, price, currency } 与保存后渲染行', async t => {
  const s = await setupPricing(t, { usage: { currency: 'CNY', today: { cost: 0, count: 0 }, month: { cost: 0, count: 0 }, total: { cost: 0, count: 0 }, byModel: [] } })
  const m = s.mountSettings()
  await m.flush(4)
  const empty = findOne(m.tree(), n => n.props?.['data-pricing-empty'] === '1')
  assert.ok(empty, 'default pricing empty state rendered')
  assert.equal(textOf(empty), '尚未配置价目表。添加模型单价后，生成确认卡会显示预估费用；未配置时确认卡会提示你前往供应商获取官方价格后填写。')
  assert.ok(findOne(m.tree(), n => n.props?.['data-usage-empty'] === '1'), 'empty usage hint shown with zero usage')

  click(findOne(m.tree(), n => n.props?.['data-pricing-add'] === '1'))
  await m.flush(1)
  assert.ok(findOne(m.tree(), n => n.props?.['data-pricing-form'] === '1'), 'add form opened')
  setPricingField(m.tree(), 'providerId', 'mm')
  setPricingField(m.tree(), 'modelId', 'img1')
  setPricingField(m.tree(), 'unit', 'image')
  setPricingField(m.tree(), 'price', '0.3')
  await m.flush(1)
  click(findOne(m.tree(), n => n.props?.['data-pricing-save'] === '1'))
  await m.flush(4)

  assert.equal(s.puts.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(s.puts[0])), { prices: [{ providerId: 'mm', modelId: 'img1', unit: 'image', price: 0.3, currency: 'CNY' }] })
  assert.equal(findOne(m.tree(), n => n.props?.['data-pricing-form']), undefined, 'form closed after successful PUT')
  const row = findOne(m.tree(), n => n.props?.['data-pricing-row'])
  assert.ok(row, 'price row rendered')
  assert.ok(textOf(row).includes('MiniMax') && textOf(row).includes('img1'))
  assert.equal(textOf(findOne(row, n => n.props?.['data-pricing-unit-price'] === '1')), '¥0.30/张')
  assert.ok(textOf(findOne(m.tree(), n => n.props?.['data-pricing-status'])) .includes('价目表已保存'))
  assert.equal(findOne(m.tree(), n => n.props?.['data-pricing-empty']), undefined, 'empty text removed once rows exist')
})

test('价目表卡：已有条目渲染、行内编辑保存整表、删除 PUT 剩余条目', async t => {
  const seed = [
    { providerId: 'mm', modelId: 'img1', unit: 'image', price: 0.3, currency: 'CNY' },
    { providerId: 'mimo-tts', modelId: 'spk1', unit: 'second', price: 2, currency: 'CNY' },
  ]
  const s = await setupPricing(t, { seed })
  const m = s.mountSettings()
  await m.flush(4)
  assert.equal(findAll(m.tree(), n => n.props?.['data-pricing-row']).length, 2)
  assert.ok(textOf(m.tree()).includes('¥2.00/秒'))

  click(findOne(m.tree(), n => n.props?.['data-pricing-edit'] === '0'))
  await m.flush(1)
  assert.equal(findOne(m.tree(), n => n.props?.['data-pricing-field'] === 'modelId').props.value, 'img1')
  assert.equal(findOne(m.tree(), n => n.props?.['data-pricing-field'] === 'price').props.value, '0.3')
  setPricingField(m.tree(), 'price', '0.45')
  await m.flush(1)
  click(findOne(m.tree(), n => n.props?.['data-pricing-save'] === '1'))
  await m.flush(4)
  assert.equal(s.puts.at(-1).prices.length, 2)
  assert.equal(s.puts.at(-1).prices[0].price, 0.45)
  assert.equal(s.puts.at(-1).prices[1].modelId, 'spk1', 'other row preserved in full-table PUT')
  assert.ok(textOf(m.tree()).includes('¥0.45/张'))

  click(findOne(m.tree(), n => n.props?.['data-pricing-delete'] === '1'))
  await m.flush(4)
  assert.equal(s.puts.at(-1).prices.length, 1, 'delete submits remaining rows')
  assert.equal(findAll(m.tree(), n => n.props?.['data-pricing-row']).length, 1)
})

test('用量与费用卡：今日/本月/累计统计、byModel 分组、cost 为 null 不计费用但保留次数、刷新按钮与空态', async t => {
  const s = await setupPricing(t)
  const m = s.mountSettings()
  await m.flush(4)
  assert.ok(findOne(m.tree(), n => n.props?.['data-gen-settings-group'] === 'usage'))
  const todayBox = findOne(m.tree(), n => n.props?.['data-usage-stat'] === 'today')
  assert.equal(textOf(findOne(todayBox, n => n.props?.['data-usage-cost'])), '¥0.30')
  assert.ok(textOf(findOne(todayBox, n => n.props?.['data-usage-count'])).includes('1 次'))
  const monthBox = findOne(m.tree(), n => n.props?.['data-usage-stat'] === 'month')
  assert.equal(textOf(findOne(monthBox, n => n.props?.['data-usage-cost'])), '¥3.60')
  const totalBox = findOne(m.tree(), n => n.props?.['data-usage-stat'] === 'total')
  assert.equal(textOf(findOne(totalBox, n => n.props?.['data-usage-cost'])), '¥12.50')
  assert.ok(textOf(findOne(totalBox, n => n.props?.['data-usage-count'])).includes('20 次'))
  const unpricedRow = findOne(m.tree(), n => n.props?.['data-usage-model'] === 'mm/unpriced')
  assert.equal(textOf(findOne(unpricedRow, n => n.props?.['data-usage-model-cost'])), '—', 'cost null renders dash, not NaN')
  assert.ok(textOf(findOne(unpricedRow, n => n.props?.['data-usage-model-count'])).includes('2'), 'unpriced count still shown')

  // Refresh fetches again
  click(findOne(m.tree(), n => n.props?.['data-usage-refresh'] === '1'))
  await m.flush(3)
  assert.ok(textOf(m.tree()).includes('¥0.30'))
})

test('价目表与用量错误态：加载/保存失败固定短文案、不显示后端原始错误文本或堆栈', async t => {
  const s = await setupPricing(t, { failGet: true, failUsage: true })
  const m = s.mountSettings()
  await m.flush(4)
  assert.equal(textOf(findOne(m.tree(), n => n.props?.['data-pricing-error'])), '价目表加载失败，请稍后重试')
  assert.ok(textOf(m.tree()).includes('用量数据加载失败，请稍后重试'))

  // Recover GET, then fail PUT with verbose backend message
  s.state.failGet = false
  s.state.failPut = true
  click(findOne(m.tree(), n => n.props?.['data-pricing-add'] === '1'))
  await m.flush(1)
  setPricingField(m.tree(), 'providerId', 'mm')
  setPricingField(m.tree(), 'modelId', 'img1')
  setPricingField(m.tree(), 'price', '1')
  await m.flush(1)
  click(findOne(m.tree(), n => n.props?.['data-pricing-save'] === '1'))
  await m.flush(4)
  assert.equal(textOf(findOne(m.tree(), n => n.props?.['data-pricing-error'])), '价目表保存失败，请检查条目后重试')
  assert.ok(!textOf(m.tree()).includes('validation stack detail secret'), 'raw backend error/stack never shown')
})

test('价目表与用量英文 locale 文案', async t => {
  const s = await setupPricing(t, { locale: 'en' })
  const m = s.mountSettings()
  await m.flush(4)
  assert.ok(textOf(m.tree()).includes('Price list'))
  assert.ok(textOf(m.tree()).includes('Add price'))
  assert.ok(textOf(m.tree()).includes('No prices configured yet.'))
  assert.ok(textOf(m.tree()).includes('Usage & cost'))
  assert.ok(textOf(m.tree()).includes('Today') && textOf(m.tree()).includes('All time'))
})
