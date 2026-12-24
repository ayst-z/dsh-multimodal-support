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

function sampleConfigWire() {
  return {
    version: 2,
    providers: [{ id: 'mm', name: 'MiniMax', keyConfigured: true, models: [{ id: 'img1', kind: 'image', adapter: 'openai-images', options: {} }] }],
    active: { image: { providerId: 'mm', modelId: 'img1' }, audio: { providerId: '', modelId: '' }, video: { providerId: '', modelId: '' } },
    behavior: { outputLimit: true, proactiveRead: false, promptPresets: { image: [], audio: [], video: [] }, imageDefaults: { promptOptimization: true } },
  }
}

function defaultBalancePayload() {
  const t0 = Date.now() - 5000
  return {
    ok: true, updatedAt: t0, intervalMs: 300000,
    items: [
      { id: 'moonshot', name: 'Moonshot / Kimi API', status: 'ok', currency: 'CNY', amount: 3.68683, display: '¥3.69', detail: '赠送 ¥3.69 · 现金 ¥0.00', fetchedAt: t0 },
      { id: 'deepseek', name: 'DeepSeek', status: 'error', error: '凭据无效（HTTP 401）', fetchedAt: t0 },
      { id: 'minimax', name: 'MiniMax', status: 'unsupported', error: '需管理员密钥（当前密钥不支持查询余额）', fetchedAt: t0 },
    ],
    unsupported: [{ id: 'minimax', name: 'MiniMax', reason: '需管理员密钥' }],
  }
}

async function setup(opts = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const timers = []
  const clearedTimers = []
  const setIntervalSpy = (fn, ms) => { const h = { fn, ms, id: timers.length + 1 }; timers.push(h); return h }
  const clearIntervalSpy = h => { clearedTimers.push(h) }
  const configWire = sampleConfigWire()
  const globalFetch = async (url, init = {}) => {
    if (String(url).includes('/balance')) throw new Error('unexpected global balance fetch (use injected)')
    return { ok: true, status: 200, json: async () => ({ ok: true, config: structuredClone(configWire) }) }
  }
  const bCalls = []
  let payload = opts.payload || defaultBalancePayload()
  let failBalance = Boolean(opts.failBalance)
  const firstGate = opts.gateFirst ? deferred() : null
  let gateUsed = false
  const balanceFetch = async (url) => {
    const u = String(url)
    if (!u.includes('/balance')) {
      if (u.includes('/pricing')) return { ok: true, status: 200, json: async () => ({ ok: true, prices: [], units: {} }) }
      return { ok: true, status: 200, json: async () => ({ ok: true, summary: {} }) }
    }
    bCalls.push(u)
    if (firstGate && !gateUsed) { gateUsed = true; await firstGate.promise }
    if (failBalance) throw new Error('network down secret sk-leak-test')
    return { ok: true, status: 200, json: async () => structuredClone(payload) }
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } }, innerWidth: 1280, innerHeight: 800 },
    document: { addEventListener() {}, removeEventListener() {}, querySelector() { return null }, querySelectorAll() { return [] } },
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
  const activeLocale = opts.locale || 'zh'
  const ctx = {
    effect(fn) { fn(); return () => {} },
    get() { return undefined },
    locale: {
      register(ns, langs) { for (const [l, d] of Object.entries(langs)) dicts.set(ns + ':' + l, d); return () => {} },
      bind: ns => (key, params) => {
        let v = dicts.get(ns + ':' + activeLocale)?.[key] ?? dicts.get(ns + ':en')?.[key] ?? key
        if (params && typeof v === 'string') v = v.replace(/\{([a-zA-Z]+)\}/g, (w, k) => params[k] !== undefined ? String(params[k]) : w)
        return v
      },
    },
    slots: { inject: (_n, f) => f(), register(o, C) { slotsRegistered.push({ slotName: o.name, opts: o, Component: C }); return () => {} }, entries: () => [] },
    configForms: { get: () => ({ subscribe: () => () => {}, getSnapshot: () => ({ value: {} }) }), whileServed: (_n, f) => f() },
  }
  mod.apply(ctx)
  const entry = slotsRegistered.find(x => x.slotName === 'settings.section' && x.opts.id === 'dsh-multimodal-generation')
  function mountPage() {
    const injected = entry.opts.inject('s1')
    const props = { t: ctx.locale.bind(entry.opts.locale), ...injected, fetchImpl: balanceFetch, openSettings() {} }
    return { m: mini.mount(entry.Component, props), props }
  }
  return {
    mountPage, bCalls, timers, clearedTimers,
    setPayload(p) { payload = p },
    setFail(v) { failBalance = v },
    releaseGate() { firstGate && firstGate.resolve() },
  }
}
function deferred() { let resolve, reject; const promise = new Promise((res, rej) => { resolve = res; reject = rej }); return { promise, resolve, reject } }

test('余额卡：设置 tab 挂载时拉取、loading→数据、ok 金额/明细/更新时间/状态点、失败与不支持灰字、脚注文案与 aria-live', async () => {
  const s = await setup({ gateFirst: true })
  const { m } = s.mountPage()
  await m.flush(2)
  assert.equal(findOne(m.tree(), n => n.props?.['data-gen-settings-group'] === 'balance'), undefined, 'models tab does not render balance card')
  assert.equal(s.bCalls.length, 0)

  click(findOne(m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await m.flush(1)
  const cardLoading = findOne(m.tree(), n => n.props?.['data-gen-settings-group'] === 'balance')
  assert.ok(cardLoading, 'balance card rendered on settings tab')
  assert.ok(textOf(cardLoading).includes('正在查询余额…'), 'loading text shown before first fetch resolves')
  s.releaseGate()
  await m.flush(4)
  const card = findOne(m.tree(), n => n.props?.['data-gen-settings-group'] === 'balance')
  assert.equal(s.bCalls.length, 1)
  assert.equal(s.bCalls[0], '/api/dsh-multimodal-support/balance')
  const list = findOne(card, n => n.props?.role === 'status')
  assert.equal(list.props['aria-live'], 'polite')
  const ms = findOne(card, n => n.props?.['data-balance-item'] === 'moonshot')
  assert.equal(ms.props['data-balance-status'], 'ok')
  assert.ok(textOf(ms).includes('Moonshot'))
  assert.equal(findOne(ms, n => n.props?.['data-balance-amount'])?.children?.[0], '¥3.69')
  assert.ok(textOf(ms).includes('赠送 ¥3.69 · 现金 ¥0.00'))
  assert.ok(/更新于 \d{2}:\d{2}:\d{2}/.test(textOf(ms)), 'updated local time shown: ' + textOf(ms))
  const ds = findOne(card, n => n.props?.['data-balance-item'] === 'deepseek')
  assert.equal(ds.props['data-balance-status'], 'error')
  assert.ok(textOf(ds).includes('凭据无效（HTTP 401）'))
  const mm = findOne(card, n => n.props?.['data-balance-item'] === 'minimax')
  assert.equal(mm.props['data-balance-status'], 'unsupported')
  const foot = findOne(card, n => n.props?.['data-balance-footnote'] === '1')
  assert.equal(textOf(foot), '仅显示提供官方余额查询接口的供应商；小米 MiMo TTS、OpenCode Go 等未提供接口的暂不显示。')
  m.unmount()
})

test('余额卡：手动刷新按钮请求 ?refresh=1 并更新金额；60s 自动轮询与切 tab/卸载清理定时器', async () => {
  const s = await setup()
  const { m } = s.mountPage()
  await m.flush(3)
  click(findOne(m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await m.flush(4)
  const iv1 = s.timers.filter(t => t.ms === 60000)
  assert.equal(iv1.length, 1, 'one 60s balance polling interval registered')

  const next = defaultBalancePayload()
  next.items[0].amount = 88.88
  next.items[0].display = '¥88.88'
  s.setPayload(next)
  click(findOne(m.tree(), n => n.props?.['data-balance-refresh'] === '1'))
  await m.flush(4)
  assert.ok(s.bCalls.includes('/api/dsh-multimodal-support/balance?refresh=1'), 'refresh button fetched ?refresh=1')
  assert.ok(textOf(findOne(m.tree(), n => n.props?.['data-balance-amount'])).includes('¥88.88'), 'updated amount displayed after manual refresh')

  // Interval tick triggers background poll
  const beforeTick = s.bCalls.length
  iv1[0].fn()
  await m.flush(3)
  assert.ok(s.bCalls.length > beforeTick, '60s interval callback triggered balance fetch')

  // Switching away from settings tab unmounts card and clears its interval
  click(findOne(m.tree(), n => n.props?.['data-gen-tab'] === 'models'))
  await m.flush(2)
  assert.ok(s.clearedTimers.includes(iv1[0]), 'leaving settings tab cleared balance interval')

  // Return mounts fresh interval; component unmount clears it too
  click(findOne(m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await m.flush(3)
  const ivs = s.timers.filter(t => t.ms === 60000 && !s.clearedTimers.includes(t))
  assert.equal(ivs.length, 1, 'returning to settings mounts a new active interval')
  m.unmount()
  assert.ok(s.clearedTimers.includes(ivs[0]), 'unmount cleared balance interval')
})

test('余额卡：首次加载网络错误显示错误文案不崩且保留脚注；空列表与英文 locale 文案', async () => {
  const sFail = await setup({ failBalance: true })
  const f = sFail.mountPage()
  click(findOne(f.m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await f.m.flush(4)
  assert.ok(textOf(f.m.tree()).includes('余额查询暂不可用，请稍后重试'), 'error fallback text shown')
  assert.ok(findOne(f.m.tree(), n => n.props?.['data-balance-footnote'] === '1'), 'footnote still rendered in error state')
  assert.ok(!textOf(f.m.tree()).includes('sk-leak-test'), 'raw network error text/secret never rendered')
  f.m.unmount()

  const sEmpty = await setup({ payload: { ok: true, updatedAt: Date.now(), intervalMs: 300000, items: [] } })
  const e = sEmpty.mountPage()
  click(findOne(e.m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await e.m.flush(4)
  assert.ok(textOf(e.m.tree()).includes('暂无可显示的余额账户'), 'empty state text shown')
  e.m.unmount()

  const sEn = await setup({ locale: 'en' })
  const en = sEn.mountPage()
  click(findOne(en.m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await en.m.flush(4)
  assert.ok(textOf(en.m.tree()).includes('Account balances'), 'English card title')
  assert.ok(textOf(en.m.tree()).includes('Only providers with an official balance API are shown'), 'English footnote')
  en.m.unmount()
})
