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
  const domRefs = new Map()
  const focusLog = []
  let current = null, cursor = 0, dirty = true, pending = []
  function mockDomFor(path, node) {
    if (domRefs.has(path)) return domRefs.get(path)
    const el = {
      path, node, focusCalls: 0,
      focus() { el.focusCalls++; focusLog.push(path) },
      contains() { return false },
      closest() { return null },
      querySelector() { return null },
      querySelectorAll() { return [] },
      scrollIntoView() {},
      addEventListener() {}, removeEventListener() {},
      getAttribute(k) { return node.props ? node.props[k] : undefined },
    }
    domRefs.set(path, el)
    return el
  }
  const ReactStub = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity).filter(c => c !== null && c !== undefined && typeof c !== 'boolean') }),
    useState(init) {
      const inst = current, k = cursor++
      if (!(k in inst.h)) inst.h[k] = { v: typeof init === 'function' ? init() : init }
      const set = next => {
        const slot = inst.h[k]
        const nv = typeof next === 'function' ? next(slot.v) : next
        if (!Object.is(nv, slot.v)) { slot.v = nv; dirty = true }
      }
      return [inst.h[k].v, set]
    },
    useRef(init) {
      const inst = current, k = cursor++
      if (!(k in inst.h)) inst.h[k] = { v: { current: init } }
      return inst.h[k].v
    },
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
      pending.push({ run: null })
      pending[idx].run = () => {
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
      if (node.props && node.props.ref && typeof node.props.ref === 'object') {
        node.props.ref.current = mockDomFor(path, node)
      }
      return { type: node.type, props: node.props || {}, children: (node.children || []).map((c, i) => renderNode(c, path + '/' + i, seen)) }
    }
    function renderOnce() {
      dirty = false
      const batch = pending; pending = []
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
      void batch
      for (const j of jobs) j.run()
      return tree
    }
    let lastTree = renderOnce()
    return {
      get dirty() { return dirty },
      tree: () => lastTree,
      update(nextProps) { rootProps = nextProps; lastTree = renderOnce(); return lastTree },
      async flush(rounds = 6) {
        lastTree = renderOnce()
        for (let i = 0; i < rounds; i++) {
          await new Promise(r => setTimeout(r, 4))
          lastTree = renderOnce()
        }
        return lastTree
      },
      unmount() {
        for (const instX of instances.values()) for (const cl of instX.c) if (typeof cl === 'function') { try { cl() } catch {} }
        instances.clear()
      },
    }
  }
  return { ReactStub, mount, focusLog }
}

function walkAll(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return
  if (Array.isArray(node)) { for (const n of node) walkAll(n, visit); return }
  visit(node)
  for (const c of node.children || []) walkAll(c, visit)
  if (node.props && node.props.collapsedContent) walkAll(node.props.collapsedContent, visit)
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

function sampleConfig() {
  return {
    version: 1,
    image: {
      version: 1,
      providers: [
        { id: 'minimax-cn', name: 'MiniMax 中国', adapter: 'openai-images', baseUrl: 'https://api.minimax.cn/v1', models: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed', 'm3', 'm4', 'm5'], hasKey: true, names: { 'MiniMax-H3-Image': '海螺 H3 生图' } },
      ],
      active: { providerId: 'minimax-cn', model: 'MiniMax-H3-Image' },
      defaults: {
        quality: 'high', auto: true, width: 1024, height: 1024, promptOptimization: true, outputLimit: true, proactiveRead: false,
        promptPresetId: '',
        promptPresets: {
          image: [{ id: 'pre1', name: '三视图', content: '角色：{prompt}，白底' }, { id: 'pre2', name: '固定海报', content: '固定海报模板' }],
          audio: [{ id: 'apre1', name: '开场白', content: '晚上好，{prompt}' }],
          video: [],
        },
      },
    },
    audio: {
      providers: [{ id: 'sp', name: '语音供应商', protocol: 'minimax-speech', baseUrl: 'https://api.minimax.cn/v1', models: ['speech-2.8-hd'], keyConfigured: true }],
      active: { providerId: 'sp', model: 'auto' }, outputLimit: true,
    },
    video: { providers: [], active: { providerId: '', model: '' }, outputLimit: true },
  }
}

async function setup(opts = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const calls = []
  const storage = new Map()
  const initialCfg = opts.config !== undefined ? opts.config : sampleConfig()
  let serverCfg = structuredClone(initialCfg)
  let putBehavior = opts.putBehavior || null
  const fetchImpl = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase()
    const bodyObj = init.body ? JSON.parse(String(init.body)) : undefined
    const rec = { url, method, headers: init.headers || {}, body: bodyObj }
    calls.push(rec)
    if (method === 'GET') return { ok: true, status: 200, json: async () => ({ ok: true, config: structuredClone(serverCfg) }) }
    if (method === 'PUT') {
      if (putBehavior) {
        const r = await putBehavior(rec)
        if (r !== undefined) return r
      }
      // Apply patch like host saveSections (public view approximation).
      const sections = bodyObj.section ? { [bodyObj.section]: bodyObj.config } : bodyObj
      for (const k of ['image', 'audio', 'video']) {
        if (sections[k]) {
          const cleanProviders = sections[k].providers.map(p => {
            const copy = { ...p }
            if (copy.apiKey) { copy.hasKey = true; copy.keyConfigured = true }
            delete copy.apiKey
            return copy
          })
          serverCfg[k] = { ...serverCfg[k], ...sections[k], providers: cleanProviders }
        }
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, config: structuredClone(serverCfg) }) }
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) }
  }
  const docListeners = new Map()
  const doc = {
    activeElement: null,
    addEventListener(n, f) { if (!docListeners.has(n)) docListeners.set(n, new Set()); docListeners.get(n).add(f) },
    removeEventListener(n, f) { docListeners.get(n)?.delete(f) },
    querySelector() { return null },
    querySelectorAll() { return [] },
    createElement() { return { getContext: () => null } },
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } }, innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
    document: doc,
    fetch: opts.fetchImpl || fetchImpl,
    localStorage: { getItem: k => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, String(v)) },
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, URL,
    File: class TestFile { constructor(parts, name, init = {}) { this.parts = parts; this.name = name; this.type = init.type || ''; this.size = 10 } },
  }
  vm.runInNewContext(code, sandbox)
  const mini = createMiniReact()
  const primitiveStub = {
    SettingsFormModel: StubFormModel, SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField', settingsTextField: f => ({ field: f }),
    DisclosureRow: 'DisclosureRow', TextShimmer: 'TextShimmer', InspectButton: 'InspectButton', IconBrowseOutlineRegular: 'IconBrowseOutlineRegular',
    MenuSurface: 'MenuSurface', MenuGroup: 'MenuGroup', StateDot: 'StateDot', Toast: 'Toast', Input: 'input',
    IconCheckOutlineRegular: 'IconCheckOutlineRegular', IconChevronDownOutlineRegular: 'IconChevronDownOutlineRegular', IconChevronRightOutlineRegular: 'IconChevronRightOutlineRegular',
  }
  const mod = loadedModule.factory(id => id === 'react' ? mini.ReactStub : primitiveStub)
  const dicts = new Map()
  const slotsRegistered = []
  const disposers = []
  const activeLocale = opts.locale || 'zh'
  const ctx = {
    effect(fn) { const d = fn(); if (typeof d === 'function') disposers.push(d); return () => {} },
    get(name) { return opts.services ? opts.services[name] : undefined },
    locale: {
      register(ns, langs) { for (const [l, d] of Object.entries(langs)) dicts.set(ns + ':' + l, d); return () => {} },
      bind: ns => (key, params) => {
        let v = dicts.get(ns + ':' + activeLocale)?.[key] ?? dicts.get(ns + ':en')?.[key] ?? key
        if (params && typeof v === 'string') v = v.replace(/\{([a-zA-Z]+)\}/g, (w, k) => params[k] !== undefined ? String(params[k]) : w)
        return v
      },
    },
    slots: {
      inject: (_name, fn) => fn(),
      register: (opts, Component) => { slotsRegistered.push({ slotName: opts.name, opts, Component }); return () => {} },
      entries: name => slotsRegistered.filter(s => s.slotName === name).map(s => ({ options: s.opts })),
    },
    configForms: {
      get: () => ({ subscribe: () => () => {}, getSnapshot: () => ({ status: 'ready', value: opts.bridgeValue || {}, user: {}, writable: true, revision: 1 }) }),
      whileServed: (_ns, mount) => mount(),
    },
  }
  mod.apply(ctx)
  function mountEntry(pred, extraProps = {}, sessionId = 'session-1') {
    const entry = slotsRegistered.find(s => pred(s))
    assert.ok(entry, 'entry registered')
    const injected = entry.opts.inject ? entry.opts.inject(sessionId) : {}
    const props = { t: ctx.locale.bind(entry.opts.locale), sessionId, ...injected, ...extraProps }
    return { entry, m: mini.mount(entry.Component, props), props }
  }
  return { mod, mini, ctx, slotsRegistered, calls, doc, mountEntry, activeLocale }
}

function deferred() { let resolve, reject; const promise = new Promise((res, rej) => { resolve = res; reject = rej }); return { promise, resolve, reject } }

async function ensureGroupPanelOpen(m) {
  for (let i = 0; i < 4; i++) {
    await m.flush(2)
    if (findOne(m.tree(), n => n.props?.['data-gen-group-panel'] === '1')) return
    const kindMenu = findOne(m.tree(), n => n.props?.['data-gen-kind-menu'])
    const backBtn = kindMenu && findOne(kindMenu, n => n.props?.['data-gen-panel-back'] === '1')
    if (backBtn) { click(backBtn); continue }
    const toggle = findOne(m.tree(), n => n.props?.['data-gen-group-toggle'] === '1')
    assert.ok(toggle, 'group trigger present')
    click(toggle)
  }
  await m.flush(2)
}
async function openKindMenu(m, kind) {
  await ensureGroupPanelOpen(m)
  const sel = findOne(m.tree(), n => n.props?.['data-gen-panel-selector'] === kind)
  assert.ok(sel, 'panel selector for ' + kind)
  click(sel)
  await m.flush(2)
}

test('A (seat group): one native trigger shadowing mo seat at priority -10; click opens MenuSurface panel with vertical 3 kind selectors (image→audio→video), not 3 composer triggers', async () => {
  const s0 = await setup()
  const slotsRegistered = s0.slotsRegistered
  const seats = slotsRegistered.filter(s => s.slotName === 'conversation.input.right')
  assert.equal(seats.length, 1, 'one merged generation seat group registered')
  const ours = seats[0]
  assert.equal(ours.opts.id, 'mo-anything-model-seat')
  assert.equal(ours.opts.order, 10)
  assert.equal(ours.opts.priority, -10)

  const moEntry = { options: { id: 'mo-anything-model-seat', order: 10, priority: 0 }, tag: 'mo' }
  const ourEntry = { options: { id: ours.opts.id, order: ours.opts.order, priority: ours.opts.priority }, tag: 'ours' }
  const ledger = [moEntry, ourEntry].sort((a, b) => (a.options.priority ?? 0) - (b.options.priority ?? 0) || (a.options.order ?? 0) - (b.options.order ?? 0))
  const seen = new Set(), winners = []
  for (const e of ledger) if (!seen.has(e.options.id)) { seen.add(e.options.id); winners.push(e.tag) }
  assert.deepEqual(winners, ['ours'], 'mo old seat masked; merged group is the only rendered entry')

  const injected = ours.opts.inject('s1')
  const props = { t: s0.ctx.locale.bind(ours.opts.locale), sessionId: 's1', ...injected }
  const m = s0.mini.mount(ours.Component, props)
  await m.flush(2)
  const styleText = findOne(m.tree(), n => n.type === 'style')?.children?.join('') || ''
  // Trigger exact native ModelSelect CSS values
  for (const token of [
    'height:28px', 'padding:0 4px 0 8px', 'gap:4px', 'font-size:13px;line-height:20px',
    'border-radius:var(--dsw-radius-sm)', 'color:var(--dsw-alias-label-secondary)',
    'background:var(--dsw-alias-interactive-bg-hover)', 'box-shadow:0 0 0 2px var(--dsw-focus-ring-color',
    'width:12px;height:12px', 'transition:transform 120ms ease', '.mmgen-chevronOpen{transform:rotate(180deg)}',
    '--dsw-elevation-stroke-color:var(--dsw-alias-border-l1)', 'box-shadow:var(--dsw-elevation-prominent)',
  ]) assert.ok(styleText.includes(token), 'native CSS token present: ' + token)

  const toggle = findOne(m.tree(), n => n.props?.['data-gen-group-toggle'] === '1')
  assert.ok(toggle, 'merged button shown by default')
  assert.equal(toggle.props['aria-expanded'], false)
  assert.ok(textOf(toggle).includes('生成模型'), 'trigger text 生成模型')
  assert.ok(textOf(toggle).includes('海螺 H3 生图'), 'trigger shows current model summary')
  assert.equal(findOne(toggle, n => n.props?.['data-kind-icon']), undefined, 'zero plugin icon badge inside trigger')
  assert.equal(findOne(m.tree(), n => n.props?.['data-gen-group-panel']), undefined, 'panel closed by default')
  assert.equal(findAll(m.tree(), n => n.props?.['data-gen-panel-selector']).length, 0)
  assert.equal(findAll(m.tree(), n => n.props?.['data-gen-seat-trigger']).length, 0, 'no side-by-side per-kind triggers in composer bar')

  // Click trigger -> one MenuSurface panel containing three vertical selectors
  click(toggle)
  await m.flush(2)
  const panel = findOne(m.tree(), n => n.props?.['data-gen-group-panel'] === '1')
  assert.ok(panel && panel.type === 'MenuSurface', 'click trigger opens MenuSurface panel')
  assert.equal(findAll(m.tree(), n => n.type === 'MenuSurface').length, 1, 'exactly one MenuSurface open')
  assert.equal(findAll(m.tree(), n => n.props?.['data-gen-seat-trigger']).length, 0, 'still no per-kind triggers in composer bar')
  const list = findOne(panel, n => n.props?.['data-panel-layout'] === 'vertical')
  assert.ok(list, 'vertical selector container present')
  assert.ok(styleText.includes('.mmgen-panelList{display:flex;flex-direction:column'), 'panel list CSS is column flex')
  assert.deepEqual(Array.from(list.children.map(c => c.props['data-gen-panel-selector'])), ['image', 'audio', 'video'], '面板竖排顺序图像→音频→视频')
  const kinds = findAll(panel, n => n.props?.['data-gen-panel-selector']).map(n => n.props['data-gen-panel-selector'])
  assert.deepEqual(Array.from(kinds), ['image', 'audio', 'video'], 'vertical order image→audio→video')
  for (const k of ['image', 'audio', 'video']) {
    const item = findOne(panel, n => n.props?.['data-gen-panel-selector'] === k)
    assert.ok(findOne(item, n => n.props?.['data-kind-icon'] === k), k + ' selector has kind icon')
    assert.ok(findOne(item, n => n.props?.className === 'mmgen-panelItemLabel'), k + ' selector has model label')
    assert.ok(findOne(item, n => n.props?.className?.includes('mmgen-chevron')), k + ' selector has chevron')
  }

  // Clicking a selector switches MenuSurface to that kind's model menu (not a 3rd trigger)
  click(findOne(panel, n => n.props?.['data-gen-panel-selector'] === 'audio'))
  await m.flush(2)
  assert.equal(findOne(m.tree(), n => n.props?.['data-gen-group-panel']), undefined, 'root panel replaced by kind menu')
  assert.ok(findOne(m.tree(), n => n.props?.['data-gen-kind-menu'] === 'audio'), 'audio model menu shown inside MenuSurface')
  assert.equal(findAll(m.tree(), n => n.type === 'MenuSurface').length, 1, 'still one MenuSurface across layer switch')

  // Click toggle closes panel back to collapsed state
  click(findOne(m.tree(), n => n.props?.['data-gen-group-toggle'] === '1'))
  await m.flush(2)
  assert.equal(findOne(m.tree(), n => n.type === 'MenuSurface'), undefined, 'click trigger again closes MenuSurface')

  const tail = slotsRegistered.find(s => s.slotName === 'conversation.chat.turnTail')
  assert.ok(tail)
  assert.equal(tail.opts.id, 'mo-anything-media-previews')
  assert.equal(tail.opts.order, -10)
  assert.equal(tail.opts.priority, -10)
})

function groupEntry(slotsRegistered) {
  const e = slotsRegistered.find(s => s.slotName === 'conversation.input.right')
  assert.ok(e, 'generation seat group registered')
  return e
}
function mountKindSeat(s, kind, extraProps = {}) {
  const entry = groupEntry(s.slotsRegistered)
  const injected = entry.opts.inject('session-1')
  const props = { t: s.ctx.locale.bind(entry.opts.locale), sessionId: 'session-1', ...injected, ...extraProps }
  const m = s.mini.mount(entry.Component, props)
  return { entry, m, props, ready: ensureGroupPanelOpen(m) }
}

test('A1: panel mini selectors show model name / Auto / kind-specific 未配置文案+StateDot warning and kind icon; subagent composer renders selector too', async () => {
  const zh = await setup({ locale: 'zh' })
  const img = mountKindSeat(zh, 'image')
  await img.ready
  const tree = img.m.tree()
  const imgBtn = findOne(tree, n => n.props?.['data-gen-panel-selector'] === 'image')
  assert.equal(textOf(imgBtn).includes('海螺 H3 生图'), true)
  assert.equal(imgBtn.props['data-configured'], 'true')
  assert.ok(findOne(imgBtn, n => n.props?.['data-kind-icon'] === 'image'))

  const audBtn = findOne(tree, n => n.props?.['data-gen-panel-selector'] === 'audio')
  assert.ok(textOf(audBtn).includes('Auto'), 'audio active.model auto shows Auto')

  const vidBtn = findOne(tree, n => n.props?.['data-gen-panel-selector'] === 'video')
  assert.ok(textOf(vidBtn).includes('生成视频'), 'unconfigured video label 生成视频: ' + textOf(vidBtn))
  assert.ok(findOne(vidBtn, n => n.type === 'StateDot' && n.props.state === 'warning'))

  const c = sampleConfig()
  c.image.active = { providerId: '', model: '' }
  c.audio.active = { providerId: '', model: '' }
  const u = await setup({ locale: 'zh', config: c })
  const um = mountKindSeat(u, 'image')
  await um.ready
  for (const [k, expected] of [['image', '生成图像'], ['audio', '生成音频'], ['video', '生成视频']]) {
    const b = findOne(um.m.tree(), n => n.props?.['data-gen-panel-selector'] === k)
    assert.ok(textOf(b).includes(expected), k + ' label ' + textOf(b))
    assert.ok(findOne(b, n => n.type === 'StateDot' && n.props.state === 'warning'))
  }
  // Subagent composer: even with isSubagent=true from inject AND subagent session hooks, full selector renders and works
  const subSvc = await setup({ locale: 'zh', services: { sessions: { subagentAddress: () => ({ parentSessionId: 'p' }) } } })
  const subEntry = groupEntry(subSvc.slotsRegistered)
  const face = subEntry.opts.inject('sub-sess')
  assert.equal(face.isSubagent, true)
  const sm = subSvc.mini.mount(subEntry.Component, {
    ...face, subagent: { parentSessionId: 'p' }, t: subSvc.ctx.locale.bind(subEntry.opts.locale),
    sessionId: 'sub-sess', useSession: sel => sel({ subagent: { address: {} } }),
  })
  await sm.flush(3)
  const subToggle = findOne(sm.tree(), n => n.props?.['data-gen-group-toggle'] === '1')
  assert.ok(subToggle, 'subagent composer renders generation model selector trigger')
  assert.ok(textOf(subToggle).includes('生成模型'))
  click(subToggle)
  await sm.flush(2)
  const subPanel = findOne(sm.tree(), n => n.props?.['data-gen-group-panel'] === '1')
  assert.ok(subPanel, 'subagent composer opens generation panel')
  assert.deepEqual(findAll(subPanel, n => n.props?.['data-gen-panel-selector']).map(n => n.props['data-gen-panel-selector']), ['image', 'audio', 'video'])
  click(findOne(subPanel, n => n.props?.['data-gen-panel-selector'] === 'image'))
  await sm.flush(2)
  click(findOne(sm.tree(), n => n.props?.['data-gen-model-row'] === 'minimax-cn/m3'))
  await sm.flush(3)
  assert.equal(face.store.getSnapshot().config.image.active.model, 'm3', 'subagent selector writes image active')
  assert.equal(face.store.getSnapshot().config.audio.active.model, 'auto', 'subagent image write leaves audio active')
  sm.unmount()
})

test('Subagent input attachments & accept widening: global priority -10 attachment slot takeover renders under subagent props and widens steering input accept', async () => {
  const s = await setup({ locale: 'zh', services: { sessions: { subagentAddress: () => ({ parentSessionId: 'p' }) } } })
  const att = s.slotsRegistered.find(x => x.slotName === 'conversation.input.attachments')
  assert.ok(att && att.opts.priority === -10, 'priority -10 takeover registered globally (not filtered by session)')
  const am = s.mini.mount(att.Component, {
    ...att.opts.inject('sub-2'),
    sessionId: 'sub-2', subagent: { parentSessionId: 'parent-1' }, isSubagent: true,
    useSession: sel => sel({ subagent: { parentSessionId: 'parent-1' } }),
    attachments: [{ kind: 'file', id: 'sub-doc-1', file: { name: 'notes.txt', type: 'text/plain', size: 12 } }],
  })
  await am.flush(2)
  assert.ok(findOne(am.tree(), n => n.props?.['data-attachments-slot'] === 'media'), 'subagent composer attachment slot takeover renders')
  am.unmount()

  // Accept widening walks up to the enclosing (steering) composer card and widens its own file input
  const attrs = new Map([['accept', 'image/png,image/jpeg']])
  const steeringInput = {
    getAttribute: k => attrs.has(k) ? attrs.get(k) : null,
    setAttribute: (k, v) => { attrs.set(k, v) },
    removeAttribute: k => { attrs.delete(k) },
  }
  const steeringCard = { parentElement: null, querySelectorAll: sel => sel === 'input[type="file"]' ? [steeringInput] : [] }
  const steeringRoot = { parentElement: steeringCard }
  const cleanup = s.mod.mediaInternals.installComposerAcceptWidening(steeringRoot)
  assert.equal(attrs.get('accept'), '*/*', 'steering input accept widened to */* covering .mp4/.mp3/.pdf and all other files')
  cleanup()
  assert.equal(attrs.get('accept'), 'image/png,image/jpeg', 'cleanup restores steering input original accept')
})

test('子代理选择器文件 change -> 路径提及写入草稿并渲染本地视觉附件卡（含「发送时随消息内联」标注），发送后草稿清空卡片自动消失', async () => {
  const s = await setup({ locale: 'zh', services: { sessions: { subagentAddress: () => ({ parentSessionId: 'p' }) } } })
  const att = s.slotsRegistered.find(x => x.slotName === 'conversation.input.attachments')
  let draftNow = '已有文字'
  const setCalls = []
  const ia = {
    setDraft: t => { draftNow = t; setCalls.push(t) },
    addAttachments: () => { throw new Error('subagent upload must not be called') },
  }
  // file mock carries desktop path so defaultLocalPathForFile resolves it directly
  const mp4 = { name: 'sub-video.mp4', type: 'video/mp4', path: '/ws/sub-video.mp4' }
  let capturedInput = null
  // Capture the real change listener installed on a file input via custom document.querySelectorAll + MO-less scan
  const fakeInput = {
    disabled: false, value: '', files: [],
    getAttribute: k => k === 'accept' ? 'image/png' : null,
    setAttribute() {}, removeAttribute() {},
    addEventListener: (t, fn) => { if (t === 'change') capturedInput = fn },
    removeEventListener() {}, focus() {},
  }
  const origQSA = s.doc.querySelectorAll
  s.doc.querySelectorAll = sel => sel === 'input[type="file"]' ? [fakeInput] : []
  try {
    const props = {
      ...att.opts.inject('sub-sess'), sessionId: 'sub-sess',
      subagent: { parentSessionId: 'p' }, isSubagent: true,
      conversation: { createDrafts: () => { throw new Error('no upload') } }, inputActions: ia,
      useSession: sel => sel({ subagent: { parentSessionId: 'p' } }),
      get draftText() { return draftNow },
    }
    const m = s.mini.mount(att.Component, props)
    await m.flush(3)
    assert.equal(typeof capturedInput, 'function', 'change listener bridged on subagent file input')
    fakeInput.files = [mp4]
    capturedInput({ currentTarget: fakeInput, target: fakeInput, preventDefault() {}, stopPropagation() {} })
    await m.flush(3)
    assert.equal(draftNow, '已有文字 @"/ws/sub-video.mp4"', 'path mention appended into existing draft')
    const card = findOne(m.tree(), n => n.props?.['data-inline-card'])
    assert.ok(card, 'visual fallback attachment card rendered')
    assert.ok(textOf(card).includes('sub-video.mp4'))
    assert.ok(textOf(card).includes('发送时随消息内联'), 'card shows 发送时随消息内联 badge')
    // Simulate host send clearing the draft -> card auto-pruned
    draftNow = ''
    m.update({ ...props })
    await m.flush(3)
    assert.equal(findOne(m.tree(), n => n.props?.['data-inline-card']), undefined, 'visual card removed once draft cleared on send')
    m.unmount()
  } finally { s.doc.querySelectorAll = origQSA }
})

test('生成模型选择器跟随输入框紧凑模式：消费原生文字/图标显示变量，收缩时只保留生成图标', async () => {
  const s = await setup({ locale: 'zh' })
  const entry = groupEntry(s.slotsRegistered)
  const m = s.mini.mount(entry.Component, { t: s.ctx.locale.bind(entry.opts.locale), sessionId: 'session-1', ...entry.opts.inject('session-1') })
  await m.flush(2)
  const tree = m.tree()
  const css = findAll(tree, n => n.type === 'style').map(textOf).join('\n')
  assert.ok(css.includes('.mmgen-triggerLabel{display:var(--dsh-composer-model-text-display,block)'), 'label follows composer text display variable')
  assert.ok(css.includes('.mmgen-triggerSummary{display:var(--dsh-composer-model-text-display,block)'), 'summary follows composer text display variable')
  assert.ok(css.includes('.mmgen-groupIcon{display:var(--dsh-composer-model-icon-display,none)'), 'group icon follows composer icon display variable')
  const trigger = findOne(tree, n => n.props?.['data-gen-group-toggle'] === '1')
  const icon = findOne(trigger, n => n.props?.className === 'mmgen-groupIcon')
  assert.ok(icon, 'group trigger carries compact icon slot')
  assert.equal(icon.props['aria-hidden'], true)
  assert.ok(findOne(icon, n => n.type === 'svg'), 'compact icon renders SVG glyph')
  assert.ok(findOne(trigger, n => n.props?.className === 'mmgen-triggerLabel'), 'expanded label remains in trigger')
  assert.ok(findOne(trigger, n => n.props?.className === 'mmgen-triggerSummary'), 'expanded summary remains in trigger')
  m.unmount()
})

test('A2/A3 (panel → kind menu): Auto row + MenuGroup models + >4 search + bottom 管理生成模型… jump + back row, Esc/Back/Shift+Tab layer switch & focus return', async () => {
  const s = await setup({ locale: 'zh' })
  let jumpedTo = null
  const img = mountKindSeat(s, 'image', { openSettings: id => { jumpedTo = id } })
  await img.ready
  await openKindMenu(img.m, 'image')
  let menu = findOne(img.m.tree(), n => n.type === 'MenuSurface')
  assert.ok(menu, 'MenuSurface rendered for kind menu')
  assert.equal(menu.props['data-gen-kind-menu'], 'image')
  assert.equal(findOne(menu, n => n.props?.['data-gen-level']), undefined, 'no legacy L1/L2 drill panes')
  assert.equal(findOne(menu, n => n.props?.['data-gen-kind-row']), undefined, 'no L1 type rows')
  assert.ok(findOne(menu, n => n.props?.['data-gen-auto'] && n.props.role === 'menuitemradio' && n.props['aria-checked'] === false))
  assert.ok(findAll(menu, n => n.type === 'MenuGroup').length >= 1)
  assert.ok(findOne(menu, n => n.props?.role === 'searchbox'), '>4 models shows search box')
  const checkedRow = findOne(menu, n => n.props?.['data-gen-model-row'] === 'minimax-cn/MiniMax-H3-Image')
  assert.equal(checkedRow.props['aria-checked'], true, 'active model row aria-checked true')
  const radioRows = findAll(menu, n => n.props?.role === 'menuitemradio')
  assert.ok(radioRows.length >= 6, 'Auto + provider model radios present')
  assert.ok(findOne(menu, n => n.props?.['data-gen-panel-back'] === '1'), 'back control available to return to panel')

  // Search filter narrows list; ArrowUp/Down + Enter picks and closes to trigger
  findOne(menu, n => n.props?.role === 'searchbox').props.onChange({ target: { value: 'Highspeed' } })
  await img.m.flush(2)
  assert.equal(findAll(img.m.tree(), n => n.props?.['data-gen-model-row']).length, 1)
  const rootBefore = findOne(img.m.tree(), n => n.props?.['data-gen-seat-group'] === '1')
  assert.ok(rootBefore && typeof rootBefore.props.onKeyDown === 'function', 'group root exposes key handling')
  rootBefore.props.onKeyDown({ key: 'Enter', target: { getAttribute: k => k === 'data-gen-search' ? '1' : null }, preventDefault() {} })
  await img.m.flush(3)
  assert.equal(findOne(img.m.tree(), n => n.type === 'MenuSurface'), undefined, 'Enter selection closes menu')
  assert.equal(img.props.store.getSnapshot().config.image.active.model, 'MiniMax-H3-Image-Highspeed')

  // Bottom manage jump row: label 管理生成模型… targets 生成 section and sets store.activeKind
  const s2 = await setup({ locale: 'zh' })
  let jumpedAudio = null
  const aud = mountKindSeat(s2, 'audio', { openSettings: id => { jumpedAudio = id } })
  await aud.ready
  await openKindMenu(aud.m, 'audio')
  const manageBtn = findOne(aud.m.tree(), n => n.props?.['data-gen-manage'] === 'audio')
  assert.equal(textOf(manageBtn), '管理生成模型…')
  click(manageBtn)
  assert.equal(jumpedAudio, 'dsh-multimodal-generation')
  assert.equal(aud.props.store.getSnapshot().activeKind, 'audio', 'manage jump sets activeKind for settings segmented')

  // Layered Esc: kind menu → panel (focus back) → closed with focus restored to group trigger
  const s3 = await setup({ locale: 'zh' })
  const im3 = mountKindSeat(s3, 'image')
  await im3.ready
  await openKindMenu(im3.m, 'image')
  const beforeF = s3.mini.focusLog.length
  const rootKey = () => findOne(im3.m.tree(), n => n.props?.['data-gen-seat-group'] === '1').props.onKeyDown
  rootKey()({ key: 'Escape', preventDefault() {} })
  await im3.m.flush(2)
  assert.ok(findOne(im3.m.tree(), n => n.props?.['data-gen-group-panel'] === '1'), 'first Esc returns from model menu to panel')
  assert.equal(findOne(im3.m.tree(), n => n.props?.['data-gen-kind-menu']), undefined)
  rootKey()({ key: 'Escape', preventDefault() {} })
  await im3.m.flush(2)
  assert.equal(findOne(im3.m.tree(), n => n.type === 'MenuSurface'), undefined, 'second Esc closes panel')
  assert.ok(s3.mini.focusLog.length > beforeF, 'focus returned to group trigger')

  // Back button and Shift+Tab from drilled pane also return to panel
  await openKindMenu(im3.m, 'video')
  click(findOne(im3.m.tree(), n => n.props?.['data-gen-panel-back'] === '1'))
  await im3.m.flush(2)
  assert.ok(findOne(im3.m.tree(), n => n.props?.['data-gen-group-panel'] === '1'), 'Back button returns to panel')
  await openKindMenu(im3.m, 'video')
  rootKey()({ key: 'Tab', shiftKey: true, preventDefault() {} })
  await im3.m.flush(2)
  assert.ok(findOne(im3.m.tree(), n => n.props?.['data-gen-group-panel'] === '1'), 'Shift+Tab returns from model menu to panel')
})

test('A3: three kind selectors write their own kind active independently (PUT contract, optimistic update & failure rollback Toast)', async () => {
  let putGate = null
  const s = await setup({
    locale: 'zh',
    putBehavior: async rec => {
      if (!putGate) return undefined
      const d = deferred()
      putGate.push({ rec, d })
      return d.promise
    },
  })
  const mounted = mountKindSeat(s, 'image')
  const m = mounted.m
  await mounted.ready
  putGate = []
  await openKindMenu(m, 'image')
  click(findOne(m.tree(), n => n.props?.['data-gen-model-row'] === 'minimax-cn/m3'))
  assert.equal(mounted.props.store.getSnapshot().config.image.active.model, 'm3', 'optimistic active model updated')
  assert.equal(putGate.length, 1)
  const rec = putGate[0].rec
  assert.equal(rec.method, 'PUT')
  assert.equal(rec.url, '/api/dsh-multimodal-support/config')
  assert.match(rec.headers['Content-Type'], /application\/json/)
  assert.equal(rec.body.section, 'image')
  assert.deepEqual({ ...rec.body.config.active }, { providerId: 'minimax-cn', model: 'm3' })
  assert.equal(mounted.props.store.getSnapshot().config.audio.active.model, 'auto')

  putGate[0].d.resolve({ ok: false, status: 400, json: async () => ({ ok: false, error: 'backend refused m3' }) })
  await m.flush(4)
  assert.equal(mounted.props.store.getSnapshot().config.image.active.model, 'MiniMax-H3-Image', 'rollback on PUT failure')
  const toast = findOne(m.tree(), n => n.type === 'Toast')
  assert.ok(toast, 'failure Toast shown')
  assert.ok((toast.props.text || textOf(toast)).includes('backend refused m3'))

  const sAudio = await setup({ locale: 'zh' })
  const am = mountKindSeat(sAudio, 'audio')
  await am.ready
  await openKindMenu(am.m, 'audio')
  click(findOne(am.m.tree(), n => n.props?.['data-gen-model-row'] === 'sp/speech-2.8-hd'))
  await am.m.flush(3)
  const ap = sAudio.calls.filter(c => c.method === 'PUT')
  assert.equal(ap.length, 1)
  assert.equal(ap[0].body.section, 'audio')
  assert.equal(ap[0].body.config.active.model, 'speech-2.8-hd')
  assert.equal(am.props.store.getSnapshot().config.image.active.model, 'MiniMax-H3-Image', 'image active untouched by audio write')
})


test('A/DetailPane & preset helpers: promptPreset 与 L3 开关写 defaults/modelOptions（供复用导出验证）', async () => {
  const s = await setup({ locale: 'zh' })
  const store = s.slotsRegistered.find(x => x.slotName === 'conversation.input.right').opts.inject('s1').store
  await store.refresh()
  const DetailPane = s.mod.generationPicker.DetailPane
  const m = s.mini.mount(DetailPane, { kind: 'image', store, t: s.ctx.locale.bind('dsh-multimodal-support-gen') })
  await m.flush(2)
  click(findOne(m.tree(), n => n.props?.['data-gen-preset'] === 'pre1'))
  await m.flush(3)
  const put1 = s.calls.filter(c => c.method === 'PUT')
  assert.equal(put1.length, 1)
  assert.ok(put1[0].body.image, 'putSections patch body has image section')
  assert.equal(put1[0].body.image.defaults.promptPresetId, 'pre1')
  // Audio preset writes shared image promptPresetId + audio modelOptions via buildPresetPatch
  const cfg = store.getSnapshot().config
  const patch = s.mod.genInternals.buildPresetPatch(cfg, 'audio', 'apre1')
  await store.putSections(patch)
  const lastPut = s.calls.filter(c => c.method === 'PUT').at(-1)
  assert.equal(lastPut.body.image.defaults.promptPresetId, 'apre1')
  const spP = lastPut.body.audio.providers.find(p => p.id === 'sp')
  assert.equal(spP.modelOptions['speech-2.8-hd'].promptPresetId, 'apre1')
})

test('C: 8 generation toolviews registered globally, exact zh/en titles, summaries, states and NO subagent gate', async () => {
  const en = await setup({ locale: 'en' })
  const genTv = en.slotsRegistered.filter(s => s.slotName === 'tool.call.toolview' && s.opts.key && en.mod.genInternals.GEN_TOOL_TITLE_KEYS[s.opts.key])
  assert.deepEqual(genTv.map(s => s.opts.key).sort(), ['audio_edit', 'audio_generate', 'image_edit', 'image_generate', 'image_settings', 'media_settings', 'video_edit', 'video_generate'])
  for (const s of genTv) {
    assert.equal(s.opts.children, undefined)
    assert.equal(['read', 'read_image', 'write', 'bash'].includes(s.opts.key), false)
  }
  const enTitles = {
    image_generate: 'Generate image', image_edit: 'Edit image', video_generate: 'Generate video', video_edit: 'Edit video',
    audio_generate: 'Generate audio', audio_edit: 'Edit audio', image_settings: 'Image settings', media_settings: 'Media settings',
  }
  const renderRow = (ctxObj, key, extra) => {
    const entry = ctxObj.slotsRegistered.find(x => x.slotName === 'tool.call.toolview' && x.opts.key === key)
    const injected = entry.opts.inject ? entry.opts.inject('sub-session') : {}
    return entry.Component({
      toolName: key, sessionId: 'sub-session', subagent: { parentSessionId: 'parent' },
      useDisclosure: () => ({ expanded: false, toggle() {} }), t: ctxObj.ctx.locale.bind(entry.opts.locale),
      ...injected, ...extra,
    })
  }
  const mkBlock = (tool, args, extra = {}) => ({
    kind: 'tool-result', callId: 'c1', name: tool, argsRaw: JSON.stringify(args),
    call: { name: tool, argsRaw: JSON.stringify(args) }, args,
    content: [{ type: 'text', text: 'ok' }], isError: false, ...extra,
  })
  for (const [key, title] of Object.entries(enTitles)) {
    const tree = renderRow(en, key, { block: mkBlock(key, { prompt: 'x' }) })
    const dr = findOne(tree, n => n.type === 'DisclosureRow')
    assert.equal(dr.props.title, title, key + ' en title')
  }
  const zh = await setup({ locale: 'zh' })
  const zhExpected = { image_generate: '生成图片', image_edit: '编辑图片', video_generate: '生成视频', video_edit: '编辑视频', audio_generate: '生成音频', audio_edit: '编辑音频', image_settings: '图像设置', media_settings: '媒体设置' }
  for (const [key, title] of Object.entries(zhExpected)) {
    const tree = renderRow(zh, key, { block: mkBlock(key, {}) })
    assert.equal(findOne(tree, n => n.type === 'DisclosureRow').props.title, title, key + ' zh title')
  }
  // Summary truncation + model and settings kind/model
  const longPrompt = '一只猫在月光下奔跑穿过森林与山谷寻找回家的方向并且带着一顶非常醒目的红色帽子继续向前跑'
  const tSum = renderRow(zh, 'image_generate', { block: { phase: 'start', name: 'image_generate', args: { prompt: longPrompt, model: 'm-x' }, argsRaw: JSON.stringify({ prompt: longPrompt, model: 'm-x' }) } })
  assert.equal(findOne(tSum, n => n.props?.className?.includes('mmgen-summary')) && textOf(findOne(tSum, n => n.props?.className?.includes('mmgen-summary'))).includes('…'), true)
  assert.equal(textOf(findOne(tSum, n => n.props?.className?.includes('mmgen-summary'))).includes('m-x'), true)
  assert.equal(findOne(tSum, n => n.type === 'DisclosureRow').props.running, true)
  assert.ok(findOne(tSum, n => n.type === 'TextShimmer'), 'running summary uses TextShimmer')
  const tSet = renderRow(zh, 'media_settings', { block: mkBlock('media_settings', { kind: 'video', model: 'mm-h3' }) })
  const setSumText = textOf(findOne(tSet, n => n.props?.className?.includes('mmgen-summary')))
  assert.ok(setSumText.includes('video') && setSumText.includes('mm-h3'), 'settings summary: ' + setSumText)

  // Error first line red
  const errTree = renderRow(zh, 'image_generate', { block: mkBlock('image_generate', { prompt: 'p' }, { isError: true, content: [{ type: 'text', text: '第一行错误原因\n第二行细节' }] }) })
  const errNode = findOne(errTree, n => typeof n.props?.className === 'string' && n.props.className.includes('mmtr-errorSummary'))
  assert.equal(textOf(errNode), '第一行错误原因')

  // Hard acceptance: expanded media result in subagent view renders preview.
  const subImgTree = renderRow(zh, 'image_generate', {
    useDisclosure: () => ({ expanded: true, toggle() {} }),
    block: mkBlock('image_generate', { prompt: '猫' }, { meta: { dshMultimodalImage: { path: '/ws/a.png', url: '/api/dsh-multimodal-support/files/imgtok' } } }),
  })
  const img = findOne(subImgTree, n => n.type === 'img')
  assert.ok(img, 'subagent session view renders generated image preview')
  assert.equal(img.props.src, '/api/dsh-multimodal-support/files/imgtok')
})

test('C2: expanded previews (img/video/audio non-autoplay), needsSettings 「去模型设置」 card anchored to gen section, OUT card', async () => {
  const zh = await setup({ locale: 'zh' })
  const entry = zh.slotsRegistered.find(x => x.slotName === 'tool.call.toolview' && x.opts.key === 'video_generate')
  const render = (key, block, extra) => {
    const e = zh.slotsRegistered.find(x => x.slotName === 'tool.call.toolview' && x.opts.key === key)
    return e.Component({
      toolName: key, block, t: zh.ctx.locale.bind(e.opts.locale),
      useDisclosure: () => ({ expanded: true, toggle() {} }), ...extra,
    })
  }
  const base = { kind: 'tool-result', callId: 'c1', isError: false, args: {}, content: [{ type: 'text', text: 'done' }] }
  const vTree = render('video_generate', { ...base, meta: { dshMultimodalMedia: { kind: 'video', token: 'tok1', url: '/api/dsh-multimodal-support/files/tok1' } } })
  const vid = findOne(vTree, n => n.type === 'video')
  assert.ok(vid)
  assert.equal(vid.props.src, '/api/dsh-multimodal-support/files/tok1')
  assert.equal(vid.props.controls, true)
  assert.equal(Boolean(vid.props.autoPlay), false)

  const aTree = render('audio_generate', { ...base, meta: { dshMultimodalMedia: { kind: 'audio', token: 'tok2', url: '/api/dsh-multimodal-support/files/tok2' } } })
  const aud = findOne(aTree, n => n.type === 'audio')
  assert.ok(aud)
  assert.equal(aud.props.src, '/api/dsh-multimodal-support/files/tok2')
  assert.equal(aud.props.controls, true)

  // needsSettings via JSON content text (presentationMeta is null on backend for needsSettings)
  let jumped = null
  const nsBlock = { ...base, content: [{ type: 'text', text: JSON.stringify({ path: '', needsSettings: true, note: 'pick a model' }) }] }
  const nsTree = render('audio_generate', nsBlock, { openSettings: id => { jumped = id } })
  const nsCard = findOne(nsTree, n => n.props?.['data-gen-needs-settings'] === '1')
  assert.ok(nsCard)
  const btn = findOne(nsCard, n => n.type === 'button')
  assert.equal(textOf(btn), '去模型设置')
  click(btn)
  assert.equal(jumped, 'dsh-multimodal-generation')
  jumped = null
  const nsVid = render('video_edit', nsBlock, { openSettings: id => { jumped = id } })
  click(findOne(nsVid, n => n.props?.['data-gen-go-model-settings']))
  assert.equal(jumped, 'dsh-multimodal-generation')

  // Plain text result -> OUT card
  const outTree = render('image_settings', { ...base, content: [{ type: 'text', text: '{"revision":3}' }] })
  const outCard = findOne(outTree, n => n.props?.['data-gen-out'] === '1')
  assert.ok(outCard)
  assert.ok(textOf(outCard).includes('revision'))
})

test('D: turnTail consumes presentationMeta previews and shows 「附加到上下文」 bar only when proactiveRead is off', async () => {
  const cfgOn = sampleConfig()
  cfgOn.image.defaults.proactiveRead = true
  const blocks = [
    { kind: 'tool-result', callId: 'c1', isError: false, meta: { dshMultimodalImage: { path: '/ws/p.png', url: '/api/dsh-multimodal-support/files/p1' } } },
    { kind: 'tool-result', callId: 'c2', isError: false, meta: { dshMultimodalMedia: { kind: 'video', token: 'v1', url: '/api/dsh-multimodal-support/files/v1' } } },
  ]
  const on = await setup({ locale: 'zh', config: cfgOn })
  const rOn = on.mountEntry(s => s.slotName === 'conversation.chat.turnTail', { toolBlocks: blocks, proactiveRead: true })
  await rOn.m.flush(3)
  // Pass store preloaded via GET config refresh already run on mount.
  rOn.m.update({ ...rOn.props, genConfig: cfgOn })
  await rOn.m.flush(2)
  assert.ok(findOne(rOn.m.tree(), n => n.type === 'img'))
  assert.ok(findOne(rOn.m.tree(), n => n.type === 'video'))
  assert.equal(findOne(rOn.m.tree(), n => n.props?.['data-gen-attach-hint']), undefined, 'no hint when proactiveRead on')

  // Off -> hint bar + attach to composer via conversation.createDrafts + inputActions.addAttachments
  const attached = [], draftsMade = []
  const off = await setup({
    locale: 'zh',
    services: {
      conversation: {
        createDrafts(sid, files) { draftsMade.push(files.length); return files.map((f, i) => ({ id: 'd' + i })) },
        releaseDraftAttachments() {},
      },
    },
    fetchImpl: async (url, init = {}) => {
      if (String(url).startsWith('/api/dsh-multimodal-support/files/')) return { ok: true, blob: async () => ({ size: 100, type: 'video/mp4' }) }
      if (String(init.method || 'GET').toUpperCase() === 'GET') return { ok: true, json: async () => ({ ok: true, config: structuredClone(sampleConfig()) }) }
      return { ok: true, json: async () => ({ ok: true }) }
    },
  })
  // Ensure blob fetch returns blob for media urls
  const origFetch = off.mod
  void origFetch
  const attachedBtnProp = { addAttachments(ids) { attached.push(ids); return true }, setDraft() {} }
  const rOff = off.mountEntry(s => s.slotName === 'conversation.chat.turnTail', { toolBlocks: blocks, inputActions: attachedBtnProp, getDraft: () => '' })
  await rOff.m.flush(2)
  rOff.m.update({ ...rOff.props, genConfig: sampleConfig(), conversation: { createDrafts: (sid, files) => { draftsMade.push(files.length); return files.map((f, i) => ({ id: 'd' + i })) } } })
  await rOff.m.flush(3)
  const bar = findOne(rOff.m.tree(), n => n.props?.['data-gen-attach-hint'])
  assert.ok(bar, 'attach hint bar rendered when proactiveRead false')
  assert.ok(textOf(bar).includes('附加到上下文'))
  click(findOne(bar, n => n.type === 'button'))
  await rOff.m.flush(8)
  assert.equal(draftsMade.length, 1, 'createDrafts called once with fetched blobs')
  assert.deepEqual(JSON.parse(JSON.stringify(attached)), [['d0', 'd1']], 'native draft attachments added to composer input')
})
