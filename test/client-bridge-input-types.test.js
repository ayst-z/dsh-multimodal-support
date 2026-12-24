import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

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

function createMiniReact() {
  const instances = new Map()
  let current = null, cursor = 0, pending = []
  const ReactStub = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false && c !== true) }),
    useState(init) {
      const inst = current, k = cursor++
      if (!(k in inst.h)) inst.h[k] = { v: typeof init === 'function' ? init() : init }
      return [inst.h[k].v, next => { const slot = inst.h[k]; const nv = typeof next === 'function' ? next(slot.v) : next; if (!Object.is(nv, slot.v)) slot.v = nv }]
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
    if (changed) { const job = () => { if (typeof inst.c[k] === 'function') { try { inst.c[k]() } catch {} }; const clean = fn(); inst.c[k] = typeof clean === 'function' ? clean : undefined }; pending.push(job) }
  }
  function mount(Component, initialProps) {
    let rootProps = initialProps
    function renderNode(node, path) {
      if (node === null || node === undefined || typeof node !== 'object') return node
      if (Array.isArray(node)) return node.map((n, i) => renderNode(n, path + '/' + i))
      if (typeof node.type === 'function') {
        const key = path + ':' + (node.type.name || 'fn')
        let inst = instances.get(key)
        if (!inst) { inst = { h: [], d: [], c: [] }; instances.set(key, inst) }
        const prevInst = current, prevCur = cursor
        current = inst; cursor = 0
        let out
        try { out = node.type(node.props || {}) } finally { current = prevInst; cursor = prevCur }
        return renderNode(out, key + '/r')
      }
      return { type: node.type, props: node.props || {}, children: (node.children || []).map((c, i) => renderNode(c, path + '/' + i)) }
    }
    function renderOnce() {
      let inst = instances.get('root')
      if (!inst) { inst = { h: [], d: [], c: [] }; instances.set('root', inst) }
      const prevInst = current, prevCur = cursor
      current = inst; cursor = 0
      let out
      try { out = Component(rootProps) } finally { current = prevInst; cursor = prevCur }
      const tree = renderNode(out, 'root/r')
      const jobs = pending.splice(0)
      for (const j of jobs) j()
      return tree
    }
    let lastTree = renderOnce()
    return {
      tree: () => lastTree,
      update(nextProps) { rootProps = nextProps; lastTree = renderOnce(); return lastTree },
      async flush(rounds = 8) {
        lastTree = renderOnce()
        for (let i = 0; i < rounds; i++) { await new Promise(r => setTimeout(r, 4)); lastTree = renderOnce() }
        return lastTree
      },
    }
  }
  return { ReactStub, mount }
}

async function setup(opts = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const calls = []
  const modelsPayload = opts.modelsPayload || [
    { provider: 'minimax', providerName: 'MiniMax', id: 'MiniMax-M4', name: 'MiniMax M4', declared: ['text', 'image', 'video'] },
    { provider: 'opencode-go', providerName: 'OpenCode Go', id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', declared: ['text', 'image'] },
    { provider: 'xiaomi', providerName: 'Xiaomi', id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', declared: ['text', 'image'] },
  ]
  const fetchImpl = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase()
    calls.push({ url: String(url), method })
    if (String(url).includes('/bridge/models')) {
      if (opts.fetchError) throw new Error(opts.fetchError)
      return { ok: true, status: 200, json: async () => ({ ok: true, models: modelsPayload, unavailable: false }) }
    }
    if (String(url).includes('/api/dsh-multimodal-support/config')) return { ok: true, status: 200, json: async () => ({ ok: true, config: {} }) }
    const payload = opts.responses && opts.responses[String(url)]
    if (payload) return { ok: payload.ok !== false, status: payload.status || 200, json: async () => payload }
    throw new Error('unexpected fetch ' + url)
  }
  const mini = createMiniReact()
  const primitiveStub = {
    SettingsFormModel: class { bind() { return { getSnapshot: () => ({}), subscribe: () => () => {} } } shell() { return {} } field() { return {} } actions() { return {} } dispose() {} },
    SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField', settingsTextField: field => ({ field }), Checkbox: 'Checkbox',
    DisclosureRow: 'DisclosureRow', TextShimmer: 'TextShimmer', InspectButton: 'InspectButton',
    MenuSurface: 'MenuSurface', MenuGroup: 'MenuGroup', StateDot: 'StateDot', Toast: 'Toast',
    IconChevronDownOutlineRegular: 'IconChevronDownOutlineRegular', IconCheckOutlineRegular: 'IconCheckOutlineRegular',
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } } },
    fetch: fetchImpl,
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout, clearTimeout, queueMicrotask,
  }
  vm.runInNewContext(code, sandbox)
  const mod = loadedModule.factory(id => id === 'react' ? mini.ReactStub : primitiveStub)
  const slotsRegistered = []
  const dicts = new Map()
  const scope = { getSnapshot: () => ({ status: 'ready', value: { enableBridge: true, mediaPreview: true }, user: {}, writable: true, revision: 1 }), subscribe: () => () => {} }
  const ctx = {
    effect(fn) { fn(); return () => {} },
    get() { return undefined },
    locale: {
      register(ns, langs) { for (const [l, d] of Object.entries(langs)) dicts.set(ns + ':' + l, d); return () => {} },
      bind: ns => (key, params) => {
        let v = dicts.get(ns + ':zh')?.[key] ?? dicts.get(ns + ':en')?.[key] ?? key
        if (params && typeof v === 'string') v = v.replace(/\{([a-zA-Z]+)\}/g, (w, k) => params[k] !== undefined ? String(params[k]) : w)
        return v
      },
    },
    slots: { inject: (_n, fn) => fn(), register: (o, Component) => { slotsRegistered.push({ slotName: o.name, opts: o, Component }); return () => {} }, entries: () => [] },
    configForms: { get: () => scope, whileServed: (_ns, fn) => fn() },
  }
  mod.apply(ctx)
  return { mod, mini, slotsRegistered, ctx, calls, dicts, modelsPayload }
}

function makePanelProps(t, opts = {}) {
  const state = {
    available: true, writable: true, dirty: Boolean(opts.dirty), saving: Boolean(opts.saving), failed: false, invalid: false,
    fields: {
      modelOverrides: { text: opts.overrides === undefined ? 'mimo-v2.6-flash: video,audio' : opts.overrides, overridden: false, invalid: false },
      disabledModels: { text: opts.disabledModels || '', overridden: false, invalid: false },
    },
  }
  const calls = { edits: [], saves: 0, discards: 0 }
  const store = { subscribe: () => () => {}, getSnapshot: () => state }
  const props = {
    t,
    store,
    actions: {
      edit: (field, value) => { calls.edits.push([field, value]) },
      save: () => { calls.saves += 1 },
      discard: () => { calls.discards += 1 },
    },
  }
  return { state, calls, props }
}

test('modelOverridesWithToggle expands bare entries across providers and never changes sibling rows', async () => {
  const s = await setup()
  const { modelOverridesWithToggle, parseBridgeOverridesDraft, bridgeOverrideKindsFor, bridgeModelDisabled, groupBridgeModels } = s.mod.bridgeInternals
  const models = s.modelsPayload
  const next = modelOverridesWithToggle('mimo-v2.6-flash: video,audio', models, 'opencode-go', 'mimo-v2.6-flash', 'audio', false)
  assert.equal(next, 'opencode-go/mimo-v2.6-flash: video\nxiaomi/mimo-v2.6-flash: video,audio')
  const added = modelOverridesWithToggle(next, models, 'xiaomi', 'mimo-v2.6-flash', 'pdf', true)
  assert.equal(added, 'opencode-go/mimo-v2.6-flash: video\nxiaomi/mimo-v2.6-flash: video,audio,pdf')
  const removedLast = modelOverridesWithToggle(added, models, 'xiaomi', 'mimo-v2.6-flash', 'audio', false)
  assert.equal(removedLast, 'opencode-go/mimo-v2.6-flash: video\nxiaomi/mimo-v2.6-flash: video,pdf')
  const untouched = modelOverridesWithToggle('glm-5.4: pdf\nminimax/MiniMax-M4: audio', models, 'minimax', 'MiniMax-M4', 'audio', false)
  assert.equal(untouched, 'glm-5.4: pdf')
  assert.equal(modelOverridesWithToggle('bad line', models, 'minimax', 'MiniMax-M4', 'audio', true), null)
  assert.equal(modelOverridesWithToggle('', models, 'minimax', 'MiniMax-M4', 'image', true), null)
  const parsed = parseBridgeOverridesDraft('mimo: video,audio\nxiaomi/mimo: pdf')
  assert.equal(parsed.valid, true)
  assert.deepEqual([...bridgeOverrideKindsFor(parsed.entries, 'xiaomi', 'mimo')].sort(), ['audio', 'pdf', 'video'])
  assert.deepEqual([...bridgeOverrideKindsFor(parsed.entries, 'opencode-go', 'mimo')].sort(), ['audio', 'video'])
  assert.equal(parseBridgeOverridesDraft('a: video\na: audio').valid, false)
  assert.equal(bridgeModelDisabled('mimo-v2.6-flash', 'opencode-go', 'mimo-v2.6-flash'), true)
  assert.equal(bridgeModelDisabled('xiaomi/mimo-v2.6-flash', 'xiaomi', 'mimo-v2.6-flash'), true)
  assert.equal(bridgeModelDisabled('minimax', 'opencode-go', 'mimo-v2.6-flash'), false)
  assert.deepEqual([...groupBridgeModels(models).map(g => g.provider)], ['minimax', 'opencode-go', 'xiaomi'])
})

test('BridgeInputTypesPanel renders five native checkbox types per model with declared-locked and overridden states', async () => {
  const s = await setup()
  const reg = s.slotsRegistered.find(x => x.slotName === 'settings.models.footer' && x.opts.id === 'dsh-multimodal-input-types')
  assert.ok(reg, 'input-types footer slot registered')
  assert.equal(reg.opts.order, 10)
  assert.equal(reg.opts.locale, 'settings.dshMultimodalUi')
  const t = s.ctx.locale.bind(reg.opts.locale)
  const { calls, props } = makePanelProps(t)
  const m = s.mini.mount(reg.Component, props)
  const tree = await m.flush(12)
  assert.ok(findOne(tree, n => n.props && n.props['data-bridge-input-types'] === '1'))
  assert.ok(s.calls.some(c => c.url === '/api/dsh-multimodal-support/bridge/models' && c.method === 'GET'), 'model catalog fetched')
  assert.equal(findAll(tree, n => n.props && n.props['data-bridge-provider']).length, 3, 'three provider groups')
  assert.equal(findAll(tree, n => n.props && n.props['data-bridge-model-row']).length, 3, 'three model rows')
  const rowFor = key => findOne(tree, n => n.props && n.props['data-bridge-model-row'] === key)
  const boxesFor = key => findAll(rowFor(key), n => n.type === 'Checkbox')
  const mimo = boxesFor('opencode-go/mimo-v2.6-flash')
  assert.deepEqual(mimo.map(b => b.props.label), ['文本', '图片', '音频', '视频', 'PDF'])
  assert.deepEqual(mimo.map(b => b.props.checked), [true, true, true, true, false])
  assert.deepEqual(mimo.map(b => b.props.disabled), [true, true, false, false, false])
  const nativeVideo = boxesFor('minimax/MiniMax-M4')
  assert.deepEqual(nativeVideo.map(b => b.props.checked), [true, true, false, true, false])
  assert.deepEqual(nativeVideo.map(b => b.props.disabled), [true, true, false, true, false], 'native declared video is checked and locked')
  // toggle audio off for opencode-go only
  const audioBtn = findOne(rowFor('opencode-go/mimo-v2.6-flash'), n => n.type === 'Checkbox' && n.props.label === '音频')
  audioBtn.props.onChange(false)
  assert.equal(calls.edits.length, 1)
  assert.equal(calls.edits[0][0], 'modelOverrides')
  assert.equal(calls.edits[0][1], 'opencode-go/mimo-v2.6-flash: video\nxiaomi/mimo-v2.6-flash: video,audio')
  // disabled models badge and disabled checkboxes
  const d = makePanelProps(t, { disabledModels: 'opencode-go/mimo-v2.6-flash' })
  const m2 = s.mini.mount(reg.Component, d.props)
  const tree2 = await m2.flush(2)
  const row2 = findOne(tree2, n => n.props && n.props['data-bridge-model-row'] === 'opencode-go/mimo-v2.6-flash')
  assert.ok(textOf(row2).includes('已被 disabledModels 排除'))
  assert.ok(findAll(row2, n => n.type === 'Checkbox').every(b => b.props.disabled === true))
})

test('BridgeInputTypesPanel shows dirty actions, save/discard handlers, and error/loading states', async () => {
  const s = await setup({ fetchError: 'offline' })
  const reg = s.slotsRegistered.find(x => x.slotName === 'settings.models.footer' && x.opts.id === 'dsh-multimodal-input-types')
  const t = s.ctx.locale.bind(reg.opts.locale)
  const { calls, props } = makePanelProps(t, { dirty: true })
  const m = s.mini.mount(reg.Component, props)
  const tree = await m.flush(12)
  const err = findOne(tree, n => n.props && n.props['data-bridge-input-error'] === '1')
  assert.ok(err, 'error state rendered')
  assert.ok(textOf(err).includes('无法加载模型列表') && textOf(err).includes('offline'))
  const raw = await m.flush(2)
  const saveBtn = findOne(raw, n => n.props && n.props['data-bridge-input-save'] === '1')
  assert.ok(saveBtn, 'dirty save button rendered')
  assert.ok(textOf(raw).includes('有未保存的改动'))
  saveBtn.props.onClick()
  assert.equal(calls.saves, 1)
  const discardBtn = findOne(raw, n => n.props && n.props['data-bridge-input-discard'] === '1')
  discardBtn.props.onClick()
  assert.equal(calls.discards, 1)
})

test('BridgeInputTypesPanel disables checkboxes when draft modelOverrides is invalid', async () => {
  const s = await setup()
  const reg = s.slotsRegistered.find(x => x.slotName === 'settings.models.footer' && x.opts.id === 'dsh-multimodal-input-types')
  const t = s.ctx.locale.bind(reg.opts.locale)
  const { props } = makePanelProps(t, { overrides: 'broken line' })
  const m = s.mini.mount(reg.Component, props)
  const tree = await m.flush(12)
  assert.ok(findOne(tree, n => n.props && n.props['data-bridge-input-invalid'] === '1'))
  assert.ok(findAll(tree, n => n.type === 'Checkbox').every(b => b.props.disabled === true))
})
