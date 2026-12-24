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

function baseWire(extraConfirmation) {
  return {
    version: 2,
    providers: [{ id: 'mm', name: 'MiniMax', keyConfigured: true, models: [{ id: 'img1', kind: 'image', adapter: 'openai-images', options: {} }] }],
    active: { image: { providerId: 'mm', modelId: 'img1' }, audio: { providerId: '', modelId: '' }, video: { providerId: '', modelId: '' } },
    behavior: {
      outputLimit: true, proactiveRead: false,
      outputLimits: { image: true, audio: true, video: false },
      promptPresets: { image: [{ id: 'p1', name: 'P1', content: '{prompt}' }], audio: [], video: [] },
      imageDefaults: { promptOptimization: true, quality: 'high' },
      customBehaviorMarker: 'keep-me',
      ...(extraConfirmation ? { confirmation: structuredClone(extraConfirmation) } : {}),
    },
  }
}

async function setupConfirm(opts = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  let wire = opts.wire || baseWire(opts.confirmation)
  const configPuts = []
  const globalFetch = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase()
    if (method === 'PUT') {
      const body = JSON.parse(String(init.body))
      configPuts.push(structuredClone(body))
      wire = structuredClone({ ...wire, ...body, version: 2 })
      return { ok: true, status: 200, json: async () => ({ ok: true, config: structuredClone(wire) }) }
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, config: structuredClone(wire) }) }
  }
  const cardFetch = async url => {
    const u = String(url)
    if (u.includes('/pricing')) return { ok: true, status: 200, json: async () => ({ ok: true, prices: [] }) }
    if (u.includes('/usage')) return { ok: true, status: 200, json: async () => ({ ok: true, summary: {} }) }
    return { ok: true, status: 200, json: async () => ({ ok: true, items: [] }) }
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } } },
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
    fetch: globalFetch, setTimeout, clearTimeout,
    setInterval: () => ({ unref() {} }), clearInterval() {}, queueMicrotask, URL,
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
  const injected = entry.opts.inject('s1')
  const props = { t: ctx.locale.bind(entry.opts.locale), ...injected, fetchImpl: cardFetch, openSettings() {} }
  const m = mini.mount(entry.Component, props)
  await m.flush(3)
  click(findOne(m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await m.flush(2)
  return { m, store: injected.store, configPuts, entry }
}

test('确认与询问卡：位置在生成行为后/余额前，默认值渲染（120 秒、四开关全开、skipModels=mimo-tts），改超时为 0 与 60 保存合并且保留其它 behavior', async () => {
  const s = await setupConfirm()
  const groups = findAll(s.m.tree(), n => n.props?.['data-gen-settings-group']).map(n => n.props['data-gen-settings-group'])
  assert.ok(groups.indexOf('confirmation') > groups.indexOf('behavior') && groups.indexOf('confirmation') < groups.indexOf('balance'), 'confirmation card sits between behavior and balance cards')
  const card = findOne(s.m.tree(), n => n.props?.['data-gen-settings-group'] === 'confirmation')
  assert.ok(card.props.className.includes('mmgen-nat-groupCard'))
  assert.ok(textOf(card).includes('默认 mimo-tts, mimo-v2.5-tts：小米 MiMo TTS 免费模型无限调用不确认。'), 'hint text updated default')
  assert.ok(textOf(card).includes('确认与询问'))
  assert.equal(findOne(card, n => n.props?.['data-confirm-timeout'])?.props.value, '120')
  assert.equal(findOne(card, n => n.props?.['data-confirm-skipModels'])?.props.value, 'mimo-tts, mimo-v2.5-tts')
  for (const attr of ['data-confirm-showCost', 'data-confirm-showFullPrompt', 'data-confirm-showRefs', 'data-confirm-hintAfterReject']) {
    const sw = findOne(card, n => n.props?.[attr])
    assert.ok(sw && sw.props['aria-checked'] === true, attr + ' default on')
  }

  findOne(s.m.tree(), n => n.props?.['data-confirm-timeout']).props.onChange({ target: { value: '0' } })
  await s.m.flush(4)
  let lastBody = s.configPuts.at(-1)
  assert.equal(lastBody.behavior.confirmation.timeoutSeconds, 0, 'timeout 0 saved')
  assert.equal(lastBody.behavior.confirmation.showCost, true, 'other confirmation flags preserved')
  assert.equal(lastBody.behavior.confirmation.skipModels, 'mimo-tts, mimo-v2.5-tts')
  assert.equal(lastBody.behavior.customBehaviorMarker, 'keep-me', 'other behavior fields preserved')
  assert.deepEqual(JSON.parse(JSON.stringify(lastBody.behavior.outputLimits)), { image: true, audio: true, video: false })

  findOne(s.m.tree(), n => n.props?.['data-confirm-timeout']).props.onChange({ target: { value: '60' } })
  await s.m.flush(4)
  lastBody = s.configPuts.at(-1)
  assert.equal(lastBody.behavior.confirmation.timeoutSeconds, 60)
  assert.equal(s.store.getSnapshot().wire.behavior.confirmation.timeoutSeconds, 60, 'store wire updated')
  // Toast feedback surfaced
  assert.ok(findOne(s.m.tree(), n => n.type === 'Toast'), 'save feedback toast shown')
})

test('确认与询问开关：四个开关切换各自保存正确且其余开关状态保留（往返两轮）', async () => {
  const s = await setupConfirm()
  const items = [
    ['data-confirm-showCost', 'showCost', 'settings-confirm-showCost'],
    ['data-confirm-showFullPrompt', 'showFullPrompt', 'settings-confirm-showFullPrompt'],
    ['data-confirm-showRefs', 'showRefs', 'settings-confirm-showRefs'],
    ['data-confirm-hintAfterReject', 'hintAfterReject', 'settings-confirm-hintAfterReject'],
  ]
  const expected = { showCost: true, showFullPrompt: true, showRefs: true, hintAfterReject: true }
  for (let round = 0; round < 2; round++) {
    for (const [attr, key, switchId] of items) {
      const sw = findOne(s.m.tree(), n => n.props?.[attr] === '1')
      assert.equal(sw.props['data-switch'], switchId)
      assert.equal(sw.props.role, 'switch')
      click(sw)
      expected[key] = !expected[key]
      await s.m.flush(4)
      const c = s.configPuts.at(-1).behavior.confirmation
      for (const [, k2] of items) assert.equal(c[k2], expected[k2], k2 + ' state correct after toggling ' + key)
    }
  }
})

test('skipModels：点保存按钮 trim 保存且后续 blur 不重复 PUT；Enter 保存换行值；blur 保存允许空字符串', async () => {
  const s = await setupConfirm()
  const input = () => findOne(s.m.tree(), n => n.props?.['data-confirm-skipModels'])
  input().props.onChange({ target: { value: '  mimo-tts, free-model ' } })
  await s.m.flush(1)
  const beforeClick = s.configPuts.length
  click(findOne(s.m.tree(), n => n.props?.['data-confirm-skipSave'] === '1'))
  await s.m.flush(4)
  assert.equal(s.configPuts.length, beforeClick + 1, 'save button triggers one PUT')
  assert.equal(s.configPuts.at(-1).behavior.confirmation.skipModels, 'mimo-tts, free-model', 'value trimmed')
  input().props.onBlur()
  await s.m.flush(2)
  assert.equal(s.configPuts.length, beforeClick + 1, 'redundant blur after save skipped')

  input().props.onChange({ target: { value: ' alpha-1\n beta-2  ' } })
  await s.m.flush(1)
  input().props.onKeyDown({ key: 'Enter', preventDefault() {} })
  await s.m.flush(4)
  assert.equal(s.configPuts.at(-1).behavior.confirmation.skipModels, 'alpha-1\n beta-2', 'Enter saves trimmed multiline value')

  input().props.onChange({ target: { value: '' } })
  await s.m.flush(1)
  input().props.onBlur()
  await s.m.flush(4)
  assert.equal(s.configPuts.at(-1).behavior.confirmation.skipModels, '', 'empty string allowed = no exemptions')
})

test('已有 wire.behavior.confirmation 回显与局部合并；buildV2PutBody 支持部分 confirmation 补丁合并', async () => {
  const existing = { timeoutSeconds: 300, showCost: false, showFullPrompt: true, showRefs: false, hintAfterReject: true, skipModels: 'free-a, free-b' }
  const s = await setupConfirm({ confirmation: existing })
  const card = () => findOne(s.m.tree(), n => n.props?.['data-gen-settings-group'] === 'confirmation')
  assert.equal(findOne(card(), n => n.props?.['data-confirm-timeout']).props.value, '300')
  assert.equal(findOne(card(), n => n.props?.['data-confirm-skipModels']).props.value, 'free-a, free-b')
  assert.equal(findOne(card(), n => n.props?.['data-confirm-showCost']).props['aria-checked'], false)
  assert.equal(findOne(card(), n => n.props?.['data-confirm-showRefs']).props['aria-checked'], false)
  assert.equal(findOne(card(), n => n.props?.['data-confirm-showFullPrompt']).props['aria-checked'], true)

  // Toggle showCost back on -> rest of existing confirmation preserved
  click(findOne(card(), n => n.props?.['data-confirm-showCost']))
  await s.m.flush(4)
  const c1 = s.configPuts.at(-1).behavior.confirmation
  assert.equal(c1.showCost, true)
  assert.equal(c1.timeoutSeconds, 300)
  assert.equal(c1.showRefs, false)
  assert.equal(c1.skipModels, 'free-a, free-b')

  // Direct partial patch via store.putSections: buildV2PutBody merges confirmation with prior wire
  await s.store.putSections({ behavior: { confirmation: { timeoutSeconds: 0 } } })
  await s.m.flush(2)
  const sentPatch = s.configPuts.at(-1).behavior.confirmation
  assert.equal(sentPatch.timeoutSeconds, 0)
  assert.equal(sentPatch.showRefs, false, 'partial patch merged other confirmation keys from wire')
  assert.equal(sentPatch.showCost, true)
  assert.equal(s.configPuts.at(-1).behavior.customBehaviorMarker, 'keep-me')
})

test('确认与询问英文文案', async () => {
  const s = await setupConfirm({ locale: 'en' })
  const card = findOne(s.m.tree(), n => n.props?.['data-gen-settings-group'] === 'confirmation')
  assert.ok(textOf(card).includes('Confirmation'))
  assert.ok(textOf(card).includes('Confirmation timeout'))
  assert.ok(textOf(card).includes('120 s'))
  assert.ok(textOf(card).includes('Never'))
  assert.ok(textOf(card).includes('Show estimated cost and price list hints'))
  assert.ok(textOf(card).includes('Models that skip confirmation'))
  assert.ok(textOf(card).includes('On timeout this generation is cancelled automatically'))
})
