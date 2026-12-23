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

function sampleGenWire() {
  return {
    version: 2,
    providers: [{
      id: 'mm', name: 'MiniMax', keyConfigured: true, hasKey: true,
      defaultHeaders: [],
      models: [
        { id: 'img1', name: 'img1', kind: 'image', adapter: 'openai-images', baseUrl: 'https://api.minimaxi.com/v1', headers: [], options: {} },
        { id: 'img2', name: 'img2', kind: 'image', adapter: 'openai-images', baseUrl: 'https://api.minimaxi.com/v1', headers: [], options: {} },
        { id: 'spk1', name: 'spk1', kind: 'audio', adapter: 'minimax-speech', baseUrl: 'https://api.minimaxi.com/v1', headers: [], options: {} },
        { id: 'vid1', name: 'vid1', kind: 'video', adapter: 'minimax-video', baseUrl: 'https://api.minimaxi.com', headers: [], options: {} },
      ],
    }],
    active: {
      image: { providerId: 'mm', modelId: 'img1' },
      audio: { providerId: 'mm', modelId: 'auto' },
      video: { providerId: 'mm', modelId: 'vid1' },
    },
    behavior: {
      outputLimit: true, proactiveRead: false,
      promptPresets: { image: [], audio: [], video: [] },
      imageDefaults: { quality: 'high', auto: true, promptOptimization: true },
    },
  }
}

class CardFormModel {
  constructor(scope, specs) {
    CardFormModel.instances.push(this)
    this.scope = scope
    this.specs = specs
    this.edits = []
    this.resets = []
    this.forceOverridden = null
    const v = scope.getSnapshot().value || {}
    this.vals = Object.fromEntries(specs.map(s => [s.field, v[s.field]]))
  }
  shell() { return { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false } }
  field(name) { const v = this.vals[name]; return { text: v === undefined ? '' : String(v), overridden: this.forceOverridden === name, invalid: false } }
  bind() { const model = this; return { getSnapshot: () => ({ ...model.shell(), fields: Object.fromEntries(model.specs.map(s => [s.field, model.field(s.field)])) }), subscribe: () => () => {} } }
  actions() {
    const self = this
    return {
      edit(f, v) { self.edits.push([f, v]); self.vals[f] = v === 'true' ? true : v === 'false' ? false : v },
      resetField(f) { self.resets.push(f) }, save() {}, discard() {},
    }
  }
  dispose() {}
}
CardFormModel.instances = []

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
      if (node.props && node.props.ref && typeof node.props.ref === 'object') node.props.ref.current = { focus() {}, contains() { return false }, querySelector() { return null }, querySelectorAll() { return [] } }
      return { type: node.type, props: node.props || {}, children: (node.children || []).map((c, i) => renderNode(c, path + '/' + i, seen)) }
    }
    function renderOnce() {
      const rootKey = 'root'
      const seen = new Set([rootKey])
      let inst = instances.get(rootKey)
      if (!inst) { inst = { h: [], d: [], c: [] }; instances.set(rootKey, inst) }
      const prevInst = current, prevCur = cursor
      current = inst; cursor = 0
      let out
      try { out = Component(rootProps) } finally { current = prevInst; cursor = prevCur }
      const tree = renderNode(out, rootKey + '/r', seen)
      const jobs = pending.splice(0)
      for (const j of jobs) j()
      return tree
    }
    let lastTree = renderOnce()
    return {
      tree: () => lastTree,
      update(nextProps) { rootProps = nextProps; lastTree = renderOnce(); return lastTree },
      async flush(rounds = 5) {
        lastTree = renderOnce()
        for (let i = 0; i < rounds; i++) { await new Promise(r => setTimeout(r, 4)); lastTree = renderOnce() }
        return lastTree
      },
    }
  }
  return { ReactStub, mount }
}

async function setupCards(opts = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  CardFormModel.instances = []
  const wire = structuredClone(opts.wire || sampleGenWire())
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase()
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, method, body })
    if (method === 'PUT') {
      if (body && Array.isArray(body.providers)) {
        wire.providers = structuredClone(body.providers)
        if (body.active) wire.active = structuredClone(body.active)
        if (body.behavior) wire.behavior = structuredClone(body.behavior)
        wire.version = 2
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, config: structuredClone(wire) }) }
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, config: structuredClone(wire) }) }
  }
  const ReactStub = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false && c !== true) }),
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
    useRef: init => ({ current: init }),
    useEffect() {}, useLayoutEffect() {},
    useSyncExternalStore: (_s, get) => get(),
  }
  const primitiveStub = {
    SettingsFormModel: CardFormModel,
    SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField',
    settingsTextField: field => ({ field }),
    DisclosureRow: 'DisclosureRow', TextShimmer: 'TextShimmer', InspectButton: 'InspectButton',
    MenuSurface: 'MenuSurface', MenuGroup: 'MenuGroup', StateDot: 'StateDot', Toast: 'Toast',
    IconChevronDownOutlineRegular: 'IconChevronDownOutlineRegular', IconCheckOutlineRegular: 'IconCheckOutlineRegular',
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } } },
    fetch: opts.fetchImpl || fetchImpl,
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout, clearTimeout, queueMicrotask,
  }
  vm.runInNewContext(code, sandbox)
  const mod = loadedModule.factory(id => id === 'react' ? ReactStub : primitiveStub)
  const slotsRegistered = []
  const dicts = new Map()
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
    slots: {
      inject: (_n, fn) => fn(),
      register: (o, C) => { slotsRegistered.push({ slotName: o.name, opts: o, Component: C }); return () => {} },
      entries: () => [],
    },
    configForms: {
      get: ns => ({
        getSnapshot: () => ({ status: 'ready', value: ns === 'dsh-multimodal' ? { enableBridge: true, mediaPreview: true } : { rules: '' }, user: {}, writable: true, revision: 1 }),
        subscribe: () => () => {},
      }),
      whileServed: (_ns, fn) => fn(),
    },
  }
  mod.apply(ctx)
  const mountGenRow = initialProps => {
    const mx = createMiniReact()
    const mMod = loadedModule.factory(id => id === 'react' ? mx.ReactStub : primitiveStub)
    return mx.mount(mMod.genInternals.GenerationRowCard, initialProps)
  }
  return { mod, slotsRegistered, models: CardFormModel.instances, ctx, ReactStub, calls, getWire: () => wire, mountGenRow }
}


test('插件卡贴近原生：分组卡片 border-l1 / radius-lg、label 12px secondary、原生 36×20 Switch，无硬编码紫/透明度假样式，字段与分组不变', async () => {
  const s = await setupCards()
  const rowSlots = s.slotsRegistered.filter(x => x.slotName === 'plugins.row.config')
  assert.equal(rowSlots.length, 3)
  const bridge = rowSlots.find(r => r.opts.key.endsWith('#dsh-multimodal'))
  const session = rowSlots.find(r => r.opts.key.endsWith('#dsh-opencode-session-header'))
  const renderRow = (reg, t) => {
    const face = reg.opts.inject()
    const tree = reg.Component({ edit: face.edit, resetField: face.resetField, save: face.save, discard: face.discard, useFormStore: sel => sel(face.hooks.formStore.getSnapshot()), view: 'page', t })
    return { tree, face }
  }
  const bT = s.ctx.locale.bind(bridge.opts.locale)
  const b = renderRow(bridge, bT)
  assert.equal(b.tree.type, 'SettingsForm')
  const bCss = findOne(b.tree, n => n.type === 'style')?.children?.join('') || ''
  for (const token of [
    '.dmm-label{font-size:12px;font-weight:400;line-height:18px;color:var(--dsw-alias-label-secondary)}',
    'border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg)',
    '.dmm-groups{display:flex;flex-direction:column;gap:28px',
    '.dmm-group{display:flex;flex-direction:column;gap:10px',
    'width:36px;height:20px;padding:2px',
    'background:var(--dsw-alias-brand-primary)',
    'background:var(--dsw-alias-switch-thumb)',
    'transform:translateX(16px)',
    'border-radius:var(--dsw-radius-md)',
  ]) assert.ok(bCss.includes(token), 'card native CSS present: ' + token)
  for (const bad of ['#4f46e5', 'opacity:.72', '--dsw-alias-border-default', 'rgba(128,128,128']) {
    assert.ok(!bCss.includes(bad), 'self-drawn legacy CSS removed: ' + bad)
  }
  assert.equal(findAll(b.tree, n => n.props?.className === 'dmm-card').length, 3, 'three native group cards for bridge')
  const bGroupTitles = findAll(b.tree, n => n.props?.className === 'dmm-section-title').map(textOf)
  assert.deepEqual(bGroupTitles.map(String), ['桥接开关', '体积与时长限制', '域名、模型覆盖与排除'])
  const switches = findAll(b.tree, n => n.props?.role === 'switch')
  assert.equal(switches.length, 9, 'all 9 bridge switch fields still rendered as native switches')
  assert.ok(switches.every(sw => sw.type === 'button' && sw.props.className === 'dmm-switch'))
  assert.ok(switches.every(sw => sw.props['aria-checked'] === true || sw.props['aria-checked'] === false))
  assert.ok(switches.every(sw => findOne(sw, c => c.props?.className === 'dmm-switchThumb')))
  assert.equal(findAll(b.tree, n => n.type === 'input' && n.props?.type === 'checkbox').length, 0, 'no raw checkbox self-drawn controls')
  assert.equal(findAll(b.tree, n => n.type === 'SettingsValueField').length, 8, '8 value fields preserved (incl. maxPdfSizeMiB)')
  assert.ok(findOne(b.tree, n => n.type === 'SettingsValueField' && n.props?.id === 'dmm-maxPdfSizeMiB'), 'maxPdfSizeMiB spec rendered')
  assert.equal(typeof b.tree.props.onSave, 'function')
  assert.equal(typeof b.tree.props.onDiscard, 'function')
  assert.equal(b.tree.props.labels.save, '保存设置')
  assert.ok(findOne(b.tree, n => n.type === 'textarea' && n.props?.id === 'dmm-modelOverrides'), 'modelOverrides textarea preserved')
  // Toggle stages opposite boolean string through SettingsFormModel edit
  const enableSw = findOne(b.tree, n => n.props?.['data-dmm-switch'] === 'enableBridge')
  assert.equal(enableSw.props['aria-checked'], true)
  enableSw.props.onClick()
  const bridgeModel = s.models.find(m => m.specs.some(sp => sp.field === 'enableBridge'))
  assert.deepEqual(bridgeModel.edits.at(-1), ['enableBridge', 'false'])
  // rulesField onChange passes (field, value) not (value) and reset passes field name not click event
  findOne(b.tree, n => n.type === 'textarea' && n.props?.id === 'dmm-modelOverrides').props.onChange({ target: { value: 'glm: video' } })
  assert.deepEqual(bridgeModel.edits.at(-1), ['modelOverrides', 'glm: video'])
  bridgeModel.forceOverridden = 'enableBridge'
  const bOver = renderRow(bridge, bT).tree
  const enableRow = findOne(bOver, n => n.props?.className === 'dmm-field dmm-switchRow' && findOne(n, c => c.props?.['data-dmm-switch'] === 'enableBridge'))
  const resetBtn = findOne(enableRow, n => n.props?.className === 'dmm-reset')
  resetBtn.props.onClick({})
  assert.deepEqual(bridgeModel.resets, ['enableBridge'])
  // Session rulesField textarea signature too
  const sesModel = s.models.find(m => m.specs.some(sp => sp.field === 'rules'))
  findOne(renderRow(session, s.ctx.locale.bind(session.opts.locale)).tree, n => n.type === 'textarea' && n.props?.id === 'dmm-rules').props.onChange({ target: { value: 'header=x-a;value={sessionId}' } })
  assert.deepEqual(sesModel.edits.at(-1), ['rules', 'header=x-a;value={sessionId}'])

  const ses = renderRow(session, s.ctx.locale.bind(session.opts.locale))
  assert.equal(ses.tree.type, 'SettingsForm')
  assert.equal(findAll(ses.tree, n => n.props?.className === 'dmm-card').length, 2, 'session two cards (rules + legacy group)')
  assert.deepEqual(findAll(ses.tree, n => n.props?.className === 'dmm-section-title').map(textOf).map(String), ['旧版默认规则（仅当上方规则列表为空时生效）'])
  assert.ok(findOne(ses.tree, n => n.type === 'textarea' && n.props?.id === 'dmm-rules'))
  assert.equal(findAll(ses.tree, n => n.type === 'SettingsValueField').length, 5)

  // Bundle page tab bar uses native SegmentedControl-like geometry, not bordered boxes
  const bundle = s.slotsRegistered.find(r => r.slotName === 'plugins.bundle.config')
  const bTree = bundle.Component({})
  const tabs = findAll(bTree, n => n.props?.role === 'tab')
  assert.equal(tabs.length, 2)
  assert.equal(tabs[0].props['aria-selected'], true)
  assert.equal(tabs[1].props['aria-selected'], false)
  const bundleCss = findAll(bTree, n => n.type === 'style').map(n => n.children?.join('') || '').join('')
  assert.ok(bundleCss.includes('grid-auto-columns:1fr'))
  assert.ok(bundleCss.includes('height:28px;padding:0 16px'))
})
test('第三组件行配置卡（plugins.row.config）: 注册 key、summary 纯文本、kind Auto/固定写 active、outputLimit/proactiveRead 开关写入、完整设置跳转', async () => {
  const s = await setupCards()
  const rowSlots = s.slotsRegistered.filter(x => x.slotName === 'plugins.row.config')
  const reg = rowSlots.find(r => r.opts.key === 'dsh-multimodal-support#dsh-multimodal-generation')
  assert.ok(reg, 'third row config registered with exact key')
  assert.equal(reg.opts.name, 'plugins.row.config')
  assert.equal(reg.opts.locale, 'dsh-multimodal-support-gen')

  // view:summary renders plain text safe inside <p class=detailDesc>
  const summaryProps = { ...reg.opts.inject('s1'), view: 'summary', t: s.ctx.locale.bind(reg.opts.locale) }
  const sm = s.mountGenRow(summaryProps)
  assert.equal(typeof sm.tree(), 'string')
  assert.ok(sm.tree().includes('生成模型') || sm.tree().includes('图像'))

  // view:page form
  let jumped = null
  const injected = reg.opts.inject('s1')
  const props = { ...injected, view: 'page', openSettings: id => { jumped = id }, t: s.ctx.locale.bind(reg.opts.locale) }
  const m = s.mountGenRow(props)
  await m.flush(5)
  assert.ok(injected.store.getSnapshot().config?.image?.providers?.length > 0, 'store loaded v2 wire via GET /config')
  assert.ok(findOne(m.tree(), n => n.props?.['data-gen-row-card'] === '1'))
  const kindBlocks = findAll(m.tree(), n => n.props?.['data-gen-row-kind']).map(n => n.props['data-gen-row-kind'])
  assert.ok(findOne(m.tree(), n => n.props?.['data-gen-row-model'] === 'image'), 'image fixed shows model select')
  assert.ok(findOne(m.tree(), n => n.props?.['data-gen-row-model'] === 'image'), 'image fixed shows model select')

  // Change image model via select -> writeActive v2 PUT active.image.modelId
  findOne(m.tree(), n => n.props?.['data-gen-row-model'] === 'image').props.onChange({ target: { value: 'img2' } })
  await m.flush(4)
  let lastPut = s.calls.filter(c => c.method === 'PUT').at(-1).body
  assert.equal(lastPut.active.image.modelId, 'img2')
  assert.equal(lastPut.active.image.providerId, 'mm')
  assert.equal(lastPut.active.audio.modelId, 'auto', 'audio active untouched by image write')

  // Audio Auto -> 固定 writes first AUDIO-kind model (spk1), never cross-kind image model
  clickNode(findOne(findOne(m.tree(), n => n.props?.['data-gen-row-seg'] === 'audio'), n => n.props?.['data-row-segment'] === 'fixed'))
  await m.flush(4)
  lastPut = s.calls.filter(c => c.method === 'PUT').at(-1).body
  assert.equal(lastPut.active.audio.modelId, 'spk1')
  assert.equal(lastPut.active.image.modelId, 'img2', 'image active preserved across audio write')

  // Image back to Auto
  clickNode(findOne(findOne(m.tree(), n => n.props?.['data-gen-row-seg'] === 'image'), n => n.props?.['data-row-segment'] === 'auto'))
  await m.flush(4)
  lastPut = s.calls.filter(c => c.method === 'PUT').at(-1).body
  assert.equal(lastPut.active.image.modelId, 'auto')

  // Quick switches: proactiveRead -> behavior.proactiveRead true; outputLimit -> writes behavior patch
  clickNode(findOne(m.tree(), n => n.props?.['data-switch'] === 'row-proactiveRead'))
  await m.flush(5)
  lastPut = s.calls.filter(c => c.method === 'PUT').at(-1).body
  assert.equal(lastPut.behavior.proactiveRead, true, 'proactiveRead switch wrote behavior.proactiveRead')
  const putBeforeOut = s.calls.filter(c => c.method === 'PUT').length
  clickNode(findOne(m.tree(), n => n.props?.['data-switch'] === 'row-outputLimit'))
  await m.flush(5)
  const outPuts = s.calls.filter(c => c.method === 'PUT')
  assert.equal(outPuts.length, putBeforeOut + 1, 'outputLimit switch issued one PUT')
  assert.ok(outPuts.at(-1).body.behavior, 'outputLimit patch serialized into v2 behavior')

  // Bottom link jumps to full Generation settings section
  const openBtn = findOne(m.tree(), n => n.props?.['data-gen-row-open-settings'] === '1')
  assert.equal(textOf(openBtn), '打开完整生成设置 →')
  clickNode(openBtn)
  assert.equal(jumped, 'dsh-multimodal-generation')
})

function clickNode(node) { assert.ok(node && typeof node.props?.onClick === 'function', 'clickable node found'); node.props.onClick({ stopPropagation() {}, preventDefault() {} }) }

