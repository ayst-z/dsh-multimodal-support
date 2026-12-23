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
      const set = next => {
        const slot = inst.h[k]
        const nv = typeof next === 'function' ? next(slot.v) : next
        if (!Object.is(nv, slot.v)) slot.v = nv
      }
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
      const batch = pending; pending = []
      const seen = new Set([rootKey])
      let inst = instances.get(rootKey)
      if (!inst) { inst = { h: [], d: [], c: [] }; instances.set(rootKey, inst) }
      const prevInst = current, prevCur = cursor
      current = inst; cursor = 0
      let out
      try { out = Component(rootProps) } finally { current = prevInst; cursor = prevCur }
      const tree = renderNode(out, rootKey + '/r', seen)
      for (const [key, instX] of instances) if (!seen.has(key)) { for (const cl of instX.c) if (typeof cl === 'function') { try { cl() } catch {} }; instances.delete(key) }
      const jobs = pending.splice(0)
      void batch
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
      unmount() { for (const instX of instances.values()) for (const cl of instX.c) if (typeof cl === 'function') { try { cl() } catch {} } ; instances.clear() },
    }
  }
  return { ReactStub, mount }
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
function click(node) { assert.ok(node, 'expected node'); node.props.onClick({ stopPropagation() {}, preventDefault() {} }) }

function v2Wire() {
  return {
    version: 2,
    providers: [{
      id: 'mm', name: 'MiniMax', keyConfigured: true, hasKey: true,
      defaultHeaders: [{ name: 'X-Team', value: 'alpha' }],
      credentials: { keyRef: 'REF_MM', keyConfigured: true, secretId: true },
      models: [
        { id: 'img1', name: 'img1', kind: 'image', adapter: 'openai-images', baseUrl: 'https://api.minimaxi.com/v1', headers: [{ name: 'X-M', value: '1' }], options: { quality: 'high' }, customFormat: true },
        { id: 'vid1', name: 'vid1', kind: 'video', adapter: 'minimax-video', baseUrl: 'https://api.minimaxi.com', headers: [], options: { duration: 6 }, customFormat: false },
      ],
    }],
    active: {
      image: { providerId: 'mm', modelId: 'img1' },
      audio: { providerId: '', modelId: '' },
      video: { providerId: 'mm', modelId: 'auto' },
    },
    behavior: {
      outputLimit: true, proactiveRead: false,
      promptPresets: { image: [{ id: 'ip1', name: '插画预设', content: '画：{prompt}' }], audio: [{ id: 'ap1', name: '语音预设', content: '读：{prompt}' }], video: [] },
      imageDefaults: { quality: 'high', auto: true, promptOptimization: true },
    },
  }
}

async function setup(opts = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const calls = []
  let serverWire = structuredClone(opts.wire || v2Wire())
  const fetchImpl = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase()
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, method, headers: init.headers || {}, body })
    if (method === 'GET') return { ok: true, status: 200, json: async () => ({ ok: true, config: structuredClone(serverWire) }) }
    // Apply v2 partial PUT { providers, active, behavior } to mock server wire
    if (body && Array.isArray(body.providers)) {
      serverWire = { ...serverWire, providers: structuredClone(body.providers), ...(body.active ? { active: structuredClone(body.active) } : {}), ...(body.behavior ? { behavior: structuredClone(body.behavior) } : {}), version: 2 }
    } else if (body && body.section) {
      serverWire[body.section] = body.config
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, config: structuredClone(serverWire) }) }
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } } },
    fetch: fetchImpl,
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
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
        if (params) v = v.replace(/\{([a-zA-Z]+)\}/g, (w, k) => params[k] !== undefined ? String(params[k]) : w)
        return v
      },
    },
    slots: {
      inject: (_n, fn) => fn(),
      register: (o, C) => { slotsRegistered.push({ slotName: o.name, opts: o, Component: C }); return () => {} },
      entries: name => slotsRegistered.filter(s => s.slotName === name).map(s => ({ options: s.opts })),
    },
    configForms: { get: () => ({ subscribe: () => () => {}, getSnapshot: () => ({ status: 'ready', value: {}, user: {}, writable: true, revision: 1 }) }), whileServed: (_n, f) => f() },
  }
  mod.apply(ctx)
  function mountSlot(slotName, extra = {}, idFilter) {
    const entry = slotsRegistered.find(s => s.slotName === slotName && (!idFilter || s.opts.id === idFilter || s.opts.key === idFilter))
    assert.ok(entry, 'slot registered: ' + slotName)
    const injected = entry.opts.inject ? entry.opts.inject('s1') : {}
    const props = { t: ctx.locale.bind(entry.opts.locale), ...injected, ...extra }
    return { entry, m: mini.mount(entry.Component, props), props }
  }
  return { mod, mini, ctx, slotsRegistered, calls, mountSlot, getWire: () => serverWire }
}

test('B: 独立「生成」侧边栏组挂载 + settings.models.footer 链接 + ← 模型设置双向跳转 + 甲 segmented 过滤', async () => {
  const s = await setup({ locale: 'zh' })
  const sec = s.slotsRegistered.find(x => x.slotName === 'settings.section' && x.opts.id === 'dsh-multimodal-generation')
  assert.ok(sec, 'generation settings.section registered')
  assert.equal(sec.opts.label(), '生成', '独立组标签为「生成」')
  assert.equal(sec.opts.order, 30, '独立 order 与模型(10)隔开')
  const icon = s.slotsRegistered.find(x => x.slotName === 'settings.section.icon' && x.opts.id === 'dsh-multimodal-generation')
  assert.ok(icon, 'own section icon registered')

  const footer = s.mountSlot('settings.models.footer')
  assert.ok(textOf(footer.m.tree()).includes('媒体生成模型 →'))
  let jumpedFooter = null
  const footer2 = s.mountSlot('settings.models.footer', { openSettings: id => { jumpedFooter = id } })
  click(findOne(footer2.m.tree(), n => n.props?.['data-gen-footer-link']))
  assert.equal(jumpedFooter, 'dsh-multimodal-generation')

  const page = s.mountSlot('settings.section', {}, 'dsh-multimodal-generation')
  await page.m.flush(3)
  let backTarget = null
  page.m.update({ ...page.props, openSettings: id => { backTarget = id } })
  await page.m.flush(1)
  click(findOne(page.m.tree(), n => n.props?.['data-gen-back-models']))
  assert.equal(backTarget, 'models', 'back link returns to Models section')
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-settings-body'] === 'image'), 'starts on image tab from activeKind? default activeKind image')
  // Top segmented 图像 | 音频 | 视频 switches model list kind filter
  click(findOne(page.m.tree(), n => n.props?.['data-kind-segment'] === 'video'))
  await page.m.flush(2)
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-settings-body'] === 'video'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-model-card'] === 'vid1'), 'video model card shown in video tab')
  assert.equal(findOne(page.m.tree(), n => n.props?.['data-model-card'] === 'img1'), undefined, 'image model card filtered out in video tab')
  // 供应商摘要: 名称 · N 个模型（图像1/视频1）· 密钥灯
  const provRow = findOne(page.m.tree(), n => n.props?.['data-provider-summary'])
  assert.ok(provRow)
  assert.ok(textOf(provRow).includes('MiniMax'))
  assert.ok(textOf(provRow).includes('2 个模型'))
  assert.ok(textOf(provRow).includes('图像1/视频1'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-key-dot'] === 'configured'))
  // 生成行为区底部 outputLimit + proactiveRead switches
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-outputLimit'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-proactiveRead'))
})

test('B v2 契约: 模型卡单独设置格式渐进披露、全量参数、headers 与 v2 PUT providers/active/behavior 保留跨类型模型', async () => {
  const s = await setup({ locale: 'zh' })
  const page = s.mountSlot('settings.section', {}, 'dsh-multimodal-generation')
  await page.m.flush(4)
  // Expand provider card -> provider form has no modelAdapter/baseUrl field
  click(findOne(page.m.tree(), n => n.props?.['data-provider-row'] === 'mm'))
  await page.m.flush(2)
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-provider-form'] === 'mm'))
  assert.equal(findOne(page.m.tree(), n => n.props?.['data-field'] === 'modelAdapter'), undefined, 'adapter moved out of provider form')
  const keyInput = findOne(page.m.tree(), n => n.props?.['data-field'] === 'apiKey')
  assert.equal(keyInput.props.type, 'password')
  assert.equal(keyInput.props.value, '', 'password input never echoes key')
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-kv-editor'] === 'default-headers'))

  // Expand model img1: customFormat true -> adapter/url editors shown; full params shown
  click(findOne(page.m.tree(), n => n.props?.['data-model-row'] === 'mm/img1'))
  await page.m.flush(2)
  let modelForm = findOne(page.m.tree(), n => n.props?.['data-model-form'] === 'mm/img1')
  assert.equal(modelForm.props['data-custom-format'], '1')
  assert.ok(findOne(modelForm, n => n.props?.['data-field'] === 'modelAdapter'))
  assert.ok(findOne(modelForm, n => n.props?.['data-field'] === 'modelBaseUrl'))
  for (const optKey of ['sizeMode', 'size', 'quality', 'outputCount', 'refImageLimit', 'editStrength']) {
    assert.ok(findOne(modelForm, n => n.props?.['data-opt-field'] === optKey), 'image full option exposed: ' + optKey)
  }
  assert.ok(findOne(modelForm, n => n.props?.['data-model-preset-select']))
  assert.ok(findOne(modelForm, n => n.props?.['data-switch'] === 'model-promptOptimization'))

  // Switch to video kind tab and inspect vid1 (customFormat false -> read-only inherit summary)
  click(findOne(page.m.tree(), n => n.props?.['data-kind-segment'] === 'video'))
  await page.m.flush(2)
  click(findOne(page.m.tree(), n => n.props?.['data-model-row'] === 'mm/vid1'))
  await page.m.flush(2)
  modelForm = findOne(page.m.tree(), n => n.props?.['data-model-form'] === 'mm/vid1')
  assert.equal(modelForm.props['data-custom-format'], '0')
  const inheritBox = findOne(modelForm, n => n.props?.['data-format-inherit-summary'] === '1')
  assert.ok(inheritBox)
  assert.ok(textOf(inheritBox).includes('使用供应商默认：'))
  assert.equal(findOne(modelForm, n => n.props?.['data-field'] === 'modelAdapter'), undefined, 'adapter select hidden until customFormat enabled')
  // Video full params present even when customFormat off
  for (const optKey of ['duration', 'resolution', 'ratio', 'imageMode']) {
    assert.ok(findOne(modelForm, n => n.props?.['data-opt-field'] === optKey), 'video param ' + optKey)
  }
  // Toggle 单独设置格式 ON -> adapter/url/headers appear
  click(findOne(modelForm, n => n.props?.['data-switch'] === 'model-customFormat'))
  await page.m.flush(1)
  modelForm = findOne(page.m.tree(), n => n.props?.['data-model-form'] === 'mm/vid1')
  assert.equal(modelForm.props['data-custom-format'], '1')
  assert.ok(findOne(modelForm, n => n.props?.['data-field'] === 'modelAdapter'))

  // Edit duration param to 12 and save model -> v2 partial PUT body preserves image model too
  findOne(modelForm, n => n.props?.['data-opt-field'] === 'duration').props.onChange({ target: { value: '12' } })
  await page.m.flush(1)
  modelForm = findOne(page.m.tree(), n => n.props?.['data-model-form'] === 'mm/vid1')
  click(findOne(modelForm, n => n.props?.['data-save-model']))
  await page.m.flush(5)
  const puts = s.calls.filter(c => c.method === 'PUT')
  assert.equal(puts.length, 1)
  const body = puts[0].body
  assert.ok(Array.isArray(body.providers) && body.active && body.behavior, 'v2 PUT partial { providers, active, behavior }')
  const mm = body.providers.find(p => p.id === 'mm')
  const ids = mm.models.map(m => m.id).sort()
  assert.deepEqual(Array.from(ids), ['img1', 'vid1'], 'image and video models both preserved on shared provider')
  const vidM = mm.models.find(m => m.id === 'vid1')
  assert.equal(vidM.kind, 'video')
  assert.equal(vidM.customFormat, true)
  assert.equal(vidM.options.duration, 12)
  assert.ok(Array.isArray(vidM.headers), 'model headers serialized as [{name,value}]')
  const vidOptInputs = vidM.options
  assert.equal(vidOptInputs.duration, 12)
  assert.equal(body.behavior.outputLimit, true)

  // Behavior proactiveRead switch -> behavior.proactiveRead true in v2 PUT
  click(findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-proactiveRead'))
  await page.m.flush(5)
  const lastPut = s.calls.filter(c => c.method === 'PUT').at(-1)
  assert.equal(lastPut.body.behavior.proactiveRead, true)

  // Toast feedback surfaced after successful save
  const toastNode = findOne(page.m.tree(), n => n.type === 'Toast')
  assert.ok(toastNode, 'light Toast rendered after save')
})

test('B: 腾讯系 SecretId 与公用密钥经 provider.secretId / provider.apiKey 提交（不落明文状态）', async () => {
  const wire = v2Wire()
  wire.providers.push({ id: 'tc', name: '腾讯云', keyConfigured: false, protocol: 'tencent-tts', adapter: 'tencent-tts', models: [{ id: 'tc-voice', kind: 'audio', adapter: 'tencent-tts', baseUrl: 'https://tts.tencentcloudapi.com', options: {} }] })
  const s = await setup({ locale: 'zh', wire })
  const page = s.mountSlot('settings.section', {}, 'dsh-multimodal-generation')
  await page.m.flush(4)
  // Switch to audio tab so audio models visible, expand tc provider card
  click(findOne(page.m.tree(), n => n.props?.['data-kind-segment'] === 'audio'))
  await page.m.flush(2)
  click(findOne(page.m.tree(), n => n.props?.['data-provider-row'] === 'tc'))
  await page.m.flush(2)
  let form = findOne(page.m.tree(), n => n.props?.['data-provider-form'] === 'tc')
  assert.ok(form)
  findOne(form, n => n.props?.['data-field'] === 'secretId').props.onChange({ target: { value: 'AKID-test-secret-id' } })
  findOne(form, n => n.props?.['data-field'] === 'apiKey').props.onChange({ target: { value: 'sk-secret-key-value' } })
  await page.m.flush(1)
  form = findOne(page.m.tree(), n => n.props?.['data-provider-form'] === 'tc')
  click(findOne(form, n => n.props?.['data-save-provider']))
  await page.m.flush(5)
  const put = s.calls.filter(c => c.method === 'PUT').at(-1)
  const tc = put.body.providers.find(p => p.id === 'tc')
  assert.equal(tc.secretId, 'AKID-test-secret-id')
  assert.equal(tc.apiKey, 'sk-secret-key-value')
  // cross-type audio provider models preserved on save
  assert.equal(tc.models.length, 1)
  assert.equal(tc.models[0].id, 'tc-voice')
})

test('mod.generationPicker: exposes KindTabs/ModelList/DetailPane/useGenerationConfig/writeActive for native menu integration', async () => {
  const s = await setup({ locale: 'zh' })
  const gp = s.mod.generationPicker
  for (const k of ['KindTabs', 'ModelList', 'DetailPane', 'useGenerationConfig', 'writeActive', 'getGenerationStore', 'createStore']) assert.equal(typeof gp[k], 'function', k + ' exported')
  assert.equal(gp.sectionId, 'dsh-multimodal-generation')
  // KindTabs renders and switches
  let selectedKind = null
  const kt = gp.KindTabs({ kind: 'image', onSelect: k => { selectedKind = k }, t: s.ctx.locale.bind(gp.createStore ? 'dsh-multimodal-support-gen' : '') })
  const vtab = findOne(kt, n => n.props?.['data-kind-tab'] === 'video')
  click(vtab)
  assert.equal(selectedKind, 'video')
  // ModelList filters by kind on shared v2 provider (store refreshed from GET v2)
  const store = gp.createStore({ initialConfig: v2Wire() })
  assert.equal(store.getSnapshot().wireVersion, 2, 'v2 store detected from initialConfig')
  const ml = gp.ModelList({ kind: 'video', store, t: s.ctx.locale.bind('dsh-multimodal-support-gen'), onChoose() {} })
  assert.ok(findOne(ml, n => n.props?.['data-gen-model-row'] === 'mm/vid1'))
  assert.equal(findOne(ml, n => n.props?.['data-gen-model-row'] === 'mm/img1'), undefined, 'ModelList filters out other kind')
  // writeActive writes v2 active.<kind>.modelId + model alias via PUT
  await gp.writeActive('image', 'mm', 'img1', store)
  const lastPut = s.calls.filter(c => c.method === 'PUT').at(-1)
  assert.equal(lastPut.body.active.image.modelId, 'img1')
  assert.equal(lastPut.body.active.image.providerId, 'mm')
  // ModelList for image: auto row aria-checked false, row mm/img1 aria-checked true
  const mlImg = gp.ModelList({ kind: 'image', store, onChoose() {} })
  const row = findOne(mlImg, n => n.props?.['data-gen-model-row'] === 'mm/img1')
  assert.equal(row.props['aria-checked'], true)
  // DetailPane renders promptGuide + switches without crashing
  const dp = gp.DetailPane({ kind: 'image', store, t: s.ctx.locale.bind('dsh-multimodal-support-gen') })
  assert.ok(findOne(dp, n => n.props?.['data-gen-prompt-guide']))
})

test('B 视觉贴近原生: label 12px secondary、控件 28px、卡片 --dsw-radius-lg、分隔线 border-l1、原生 Switch 36×20 与 SegmentedControl 轨道', async () => {
  const s = await setup({ locale: 'zh' })
  const page = s.mountSlot('settings.section', {}, 'dsh-multimodal-generation')
  await page.m.flush(3)
  const css = findOne(page.m.tree(), n => n.type === 'style')?.children?.join('') || ''
  assert.ok(css, 'GEN_UI_CSS injected on settings page')
  for (const token of [
    '.mmgen-label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
    'height:28px;padding:0 8px;border:0.5px solid var(--dsw-alias-border-l3)',
    'border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg)',
    'gap:28px',
    '.mmgen-seg{position:relative;display:inline-grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:2px;padding:4px',
    'background:var(--dsw-alias-interactive-bg-hover)',
    '.mmgen-segBtn{box-sizing:border-box;position:relative;z-index:1;height:28px;padding:0 16px',
    '.mmgen-track{box-sizing:border-box;position:relative;display:block;flex:0 0 auto;width:36px;height:20px;padding:2px',
    'width:16px;height:16px;border-radius:50%',
    'transform:translateX(16px)',
    'background:var(--dsw-alias-switch-thumb)',
    'background:var(--dsw-alias-brand-primary)',
  ]) assert.ok(css.includes(token), 'native settings token present: ' + token)
  // SwitchControl button DOM: role=switch + mmgen-track/thumbKnob driven by aria-checked
  const sw = findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-proactiveRead')
  assert.ok(sw && sw.props.role === 'switch')
  assert.ok(findOne(sw, n => n.props?.className === 'mmgen-track' && n.props['data-on'] === 'false'))
})

