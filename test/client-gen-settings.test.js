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

test('B: 独立「生成」侧边栏组挂载 + settings.models.footer 链接 + ← 模型设置双向跳转 + 模型/设置双选项卡 + kind segmented', async () => {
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
  assert.equal(findOne(page.m.tree(), n => n.props?.['data-gen-tab'] === 'models').props['aria-selected'], true, 'default lands on models tab')
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-tab'] === 'settings'), 'settings tab exists')
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-tab-panel'] === 'models'), 'models panel shown')
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-settings-body'] === 'image'), 'starts on image kind')
  click(findOne(page.m.tree(), n => n.props?.['data-kind-segment'] === 'video'))
  await page.m.flush(2)
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-settings-body'] === 'video'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-model-card'] === 'vid1'), 'video model row shown in video tab')
  assert.equal(findOne(page.m.tree(), n => n.props?.['data-model-card'] === 'img1'), undefined, 'image model row filtered out in video kind')
  const provRow = findOne(page.m.tree(), n => n.props?.['data-provider-summary'])
  assert.ok(provRow)
  assert.ok(textOf(provRow).includes('MiniMax'))
  assert.ok(textOf(provRow).includes('2 个模型'))
  assert.ok(textOf(provRow).includes('图像1/视频1'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-key-dot'] === 'configured'))
  click(findOne(page.m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await page.m.flush(2)
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-tab-panel'] === 'settings'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-outputLimit'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-proactiveRead'))
})

test('B v2 契约: 原生编辑器内模型单独设置格式、全量参数、headers 与 v2 PUT providers/active/behavior 保留跨类型模型', async () => {
  const s = await setup({ locale: 'zh' })
  const page = s.mountSlot('settings.section', {}, 'dsh-multimodal-generation')
  await page.m.flush(4)
  // Click explicit 编辑 button (not whole row) -> provider editor opens; Cancel closes back to rowCard
  click(findOne(page.m.tree(), n => n.props?.['data-provider-edit'] === 'mm'))
  await page.m.flush(2)
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-provider-form'] === 'mm'))
  const cardOpen = findOne(page.m.tree(), n => n.props?.['data-provider-card'] === 'mm')
  assert.ok(cardOpen.props.className.includes('mmgen-nat-rowCardOpen'), 'open card uses rowCardOpen class')
  assert.equal(findOne(cardOpen, n => n.props?.['data-field'] === 'modelAdapter'), undefined, 'adapter moved out of provider form')
  const keyInput = findOne(cardOpen, n => n.props?.['data-field'] === 'apiKey')
  assert.equal(keyInput.props.type, 'password')
  assert.equal(keyInput.props.value, '', 'password input never echoes key')
  assert.ok(findOne(cardOpen, n => n.props?.['data-kv-editor'] === 'default-headers'))
  assert.ok(findOne(cardOpen, n => n.props?.['data-cancel-provider']) && findOne(cardOpen, n => n.props?.['data-apply-provider']), 'editor has Cancel & Apply buttons')
  click(findOne(cardOpen, n => n.props?.['data-cancel-provider']))
  await page.m.flush(2)
  assert.equal(findOne(page.m.tree(), n => n.props?.['data-provider-form']), undefined, 'Cancel closes editor back to row card')

  // Expand model img1 via model 编辑 button -> single model settings panel
  click(findOne(page.m.tree(), n => n.props?.['data-model-edit'] === 'mm/img1'))
  await page.m.flush(2)
  let modelForm = findOne(page.m.tree(), n => n.props?.['data-model-form'] === 'mm/img1')
  assert.equal(modelForm.props['data-custom-format'], '1')
  assert.ok(findOne(modelForm, n => n.props?.['data-field'] === 'modelDisplayName'), 'display name field present')
  assert.ok(findOne(modelForm, n => n.props?.['data-field'] === 'modelAdapter'))
  assert.ok(findOne(modelForm, n => n.props?.['data-field'] === 'modelBaseUrl'))
  for (const optKey of ['sizeMode', 'size', 'quality', 'outputCount', 'refImageLimit', 'editStrength']) {
    assert.ok(findOne(modelForm, n => n.props?.['data-opt-field'] === optKey), 'image full option exposed: ' + optKey)
  }
  assert.ok(findOne(modelForm, n => n.props?.['data-model-preset-select']))
  assert.ok(findOne(modelForm, n => n.props?.['data-switch'] === 'model-promptOptimization'))

  // Switch to video kind and inspect vid1 (customFormat false -> read-only inherit summary)
  click(findOne(page.m.tree(), n => n.props?.['data-kind-segment'] === 'video'))
  await page.m.flush(2)
  click(findOne(page.m.tree(), n => n.props?.['data-model-edit'] === 'mm/vid1'))
  await page.m.flush(2)
  modelForm = findOne(page.m.tree(), n => n.props?.['data-model-form'] === 'mm/vid1')
  assert.equal(modelForm.props['data-custom-format'], '0')
  const inheritBox = findOne(modelForm, n => n.props?.['data-format-inherit-summary'] === '1')
  assert.ok(inheritBox)
  assert.ok(textOf(inheritBox).includes('使用供应商默认：'))
  assert.equal(findOne(modelForm, n => n.props?.['data-field'] === 'modelAdapter'), undefined, 'adapter select hidden until customFormat enabled')
  for (const optKey of ['duration', 'resolution', 'ratio', 'imageMode']) {
    assert.ok(findOne(modelForm, n => n.props?.['data-opt-field'] === optKey), 'video param ' + optKey)
  }
  click(findOne(modelForm, n => n.props?.['data-switch'] === 'model-customFormat'))
  await page.m.flush(1)
  modelForm = findOne(page.m.tree(), n => n.props?.['data-model-form'] === 'mm/vid1')
  assert.equal(modelForm.props['data-custom-format'], '1')
  assert.ok(findOne(modelForm, n => n.props?.['data-field'] === 'modelAdapter'))

  // Edit duration to 12 and Apply -> v2 partial PUT preserves cross-type models
  findOne(modelForm, n => n.props?.['data-opt-field'] === 'duration').props.onChange({ target: { value: '12' } })
  await page.m.flush(1)
  modelForm = findOne(page.m.tree(), n => n.props?.['data-model-form'] === 'mm/vid1')
  click(findOne(modelForm, n => n.props?.['data-apply-model']))
  await page.m.flush(5)
  const puts = s.calls.filter(c => c.method === 'PUT')
  assert.equal(puts.length, 1)
  const body = puts[0].body
  assert.ok(Array.isArray(body.providers) && body.active && body.behavior, 'v2 PUT partial { providers, active, behavior }')
  const mm = body.providers.find(p => p.id === 'mm')
  assert.deepEqual(Array.from(mm.models.map(m => m.id).sort()), ['img1', 'vid1'], 'image and video models both preserved on shared provider')
  const vidM = mm.models.find(m => m.id === 'vid1')
  assert.equal(vidM.kind, 'video')
  assert.equal(vidM.customFormat, true)
  assert.equal(vidM.options.duration, 12)
  assert.ok(Array.isArray(vidM.headers), 'model headers serialized as [{name,value}]')
  assert.equal(body.behavior.outputLimit, true)
  const toastNode = findOne(page.m.tree(), n => n.type === 'Toast')
  assert.ok(toastNode, 'light Toast rendered after save')

  // Settings tab behavior switch -> behavior.proactiveRead true in v2 PUT
  click(findOne(page.m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await page.m.flush(2)
  click(findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-proactiveRead'))
  await page.m.flush(5)
  const lastPut = s.calls.filter(c => c.method === 'PUT').at(-1)
  assert.equal(lastPut.body.behavior.proactiveRead, true)
})

test('B: 腾讯系 SecretId 与公用密钥经 provider.secretId / provider.apiKey 提交（不落明文状态）', async () => {
  const wire = v2Wire()
  wire.providers.push({ id: 'tc', name: '腾讯云', keyConfigured: false, protocol: 'tencent-tts', adapter: 'tencent-tts', models: [{ id: 'tc-voice', kind: 'audio', adapter: 'tencent-tts', baseUrl: 'https://tts.tencentcloudapi.com', options: {} }] })
  const s = await setup({ locale: 'zh', wire })
  const page = s.mountSlot('settings.section', {}, 'dsh-multimodal-generation')
  await page.m.flush(4)
  click(findOne(page.m.tree(), n => n.props?.['data-kind-segment'] === 'audio'))
  await page.m.flush(2)
  click(findOne(page.m.tree(), n => n.props?.['data-provider-edit'] === 'tc'))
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
  assert.equal(tc.models.length, 1)
  assert.equal(tc.models[0].id, 'tc-voice')
})

test('B 原生 rowCard 结构: 编辑/删除按钮、点编辑开编辑器、应用载荷、添加供应商卡开关', async () => {
  const s = await setup({ locale: 'zh' })
  const page = s.mountSlot('settings.section', {}, 'dsh-multimodal-generation')
  await page.m.flush(4)
  assert.ok(findOne(page.m.tree(), n => n.props?.className?.includes('mmgen-nat-page')))
  assert.equal(findOne(page.m.tree(), n => n.props?.['data-provider-form']), undefined, 'no provider editor before clicking 编辑')
  const cardBefore = findOne(page.m.tree(), n => n.props?.['data-provider-card'] === 'mm')
  assert.ok(cardBefore.props.className.includes('mmgen-nat-rowCard'))
  assert.ok(!cardBefore.props.className.includes('mmgen-nat-rowCardOpen'))
  const rowHead = findOne(cardBefore, n => n.props?.['data-provider-row'] === 'mm')
  assert.equal(rowHead.type, 'div', 'row head is a div, not whole-card accordion button')
  assert.equal(typeof rowHead.props.onClick, 'undefined', 'clicking whole row does not toggle editor')
  assert.ok(findOne(rowHead, n => n.props?.['data-provider-edit'] === 'mm'))
  assert.ok(findOne(rowHead, n => n.props?.['data-provider-delete'] === 'mm'))

  click(findOne(cardBefore, n => n.props?.['data-provider-edit'] === 'mm'))
  await page.m.flush(2)
  const cardOpen = findOne(page.m.tree(), n => n.props?.['data-provider-card'] === 'mm')
  assert.ok(cardOpen.props.className.includes('mmgen-nat-rowCardOpen'), 'card switches to rowCardOpen')
  const headOpen = findOne(cardOpen, n => n.props?.['data-provider-row'] === 'mm')
  assert.equal(findOne(headOpen, n => n.props?.['data-provider-edit']), undefined, 'edit/delete actions hidden while editing')
  assert.ok(findOne(cardOpen, n => n.props?.['data-cancel-provider']))
  assert.ok(findOne(cardOpen, n => n.props?.['data-apply-provider']))
  assert.ok(findOne(cardOpen, n => n.props?.['data-editor-footer'] === 'provider'), 'footer present')

  findOne(cardOpen, n => n.props?.['data-field'] === 'name').props.onChange({ target: { value: 'MiniMax 新名称' } })
  await page.m.flush(1)
  click(findOne(findOne(page.m.tree(), n => n.props?.['data-provider-form'] === 'mm'), n => n.props?.['data-apply-provider']))
  await page.m.flush(5)
  const putBody = s.calls.filter(c => c.method === 'PUT').at(-1).body
  const mmP = putBody.providers.find(p => p.id === 'mm')
  assert.equal(mmP.name, 'MiniMax 新名称', 'Apply persisted edited provider name via store PUT')
  assert.deepEqual(Array.from(mmP.models.map(m => m.id).sort()), ['img1', 'vid1'], 'models preserved in provider payload')
  assert.ok(putBody.active && putBody.behavior, 'v2 payload active & behavior preserved')
  assert.equal(findOne(page.m.tree(), n => n.props?.['data-provider-form']), undefined, 'Apply closes editor on success')

  // Add provider button opens add card, Cancel closes, Apply adds provider
  click(findOne(page.m.tree(), n => n.props?.['data-add-provider'] === '1'))
  await page.m.flush(2)
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-add-provider-card'] === '1'), 'add card opened')
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-provider-form'] === 'new'))
  click(findOne(findOne(page.m.tree(), n => n.props?.['data-provider-form'] === 'new'), n => n.props?.['data-cancel-provider']))
  await page.m.flush(2)
  assert.equal(findOne(page.m.tree(), n => n.props?.['data-add-provider-card']), undefined, 'add card Cancel closes it')
  click(findOne(page.m.tree(), n => n.props?.['data-add-provider'] === '1'))
  await page.m.flush(2)
  let addForm = findOne(page.m.tree(), n => n.props?.['data-provider-form'] === 'new')
  findOne(addForm, n => n.props?.['data-field'] === 'id').props.onChange({ target: { value: 'newp' } })
  findOne(addForm, n => n.props?.['data-field'] === 'name').props.onChange({ target: { value: '新供应商' } })
  findOne(addForm, n => n.props?.['data-field'] === 'apiKey').props.onChange({ target: { value: 'sk-added-key' } })
  await page.m.flush(1)
  addForm = findOne(page.m.tree(), n => n.props?.['data-provider-form'] === 'new')
  click(findOne(addForm, n => n.props?.['data-apply-provider']))
  await page.m.flush(5)
  const addPut = s.calls.filter(c => c.method === 'PUT').at(-1).body
  const addedP = addPut.providers.find(p => p.id === 'newp')
  assert.ok(addedP, 'new provider added in PUT payload')
  assert.equal(addedP.apiKey, 'sk-added-key', 'new provider key submitted')
  assert.equal(addedP.name, '新供应商')
})

test('B 设置 tab 提示词与行为开关写入 + kind 分段切三类且普通 MiMo TTS 音频供应商可见可编辑', async () => {
  const wire = v2Wire()
  wire.providers.push({ id: 'mimo-tts', name: 'MiMo 语音', keyConfigured: true, hasKey: true, protocol: 'mimo-tts', adapter: 'mimo-tts', models: [{ id: 'mimo-tts-1', name: 'MiMo TTS', kind: 'audio', adapter: 'mimo-tts', baseUrl: 'https://api.xiaomimimo.com/v1', options: {} }] })
  const s = await setup({ locale: 'zh', wire })
  const page = s.mountSlot('settings.section', {}, 'dsh-multimodal-generation')
  await page.m.flush(4)
  click(findOne(page.m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await page.m.flush(2)
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-settings-group'] === 'prompt'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-settings-group'] === 'behavior'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-promptOptimization'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-outputLimit'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-proactiveRead'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-block'] === 'prompt'))
  click(findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-promptOptimization'))
  await page.m.flush(5)
  assert.equal(page.props.store.getSnapshot().config.image.defaults.promptOptimization, false, 'promptOptimization switch wrote store config')
  assert.ok(s.calls.some(c => c.method === 'PUT'), 'switch persisted via PUT')
  const preCount = findAll(page.m.tree(), n => n.props?.['data-preset-item']).length
  click(findOne(page.m.tree(), n => n.props?.['data-add-preset'] === '1'))
  await page.m.flush(1)
  assert.equal(findAll(page.m.tree(), n => n.props?.['data-preset-item']).length, preCount + 1, 'preset add button adds a draft preset inside NatFold')
  click(findOne(page.m.tree(), n => n.props?.['data-save-presets'] === '1'))
  await page.m.flush(5)
  assert.ok(findOne(page.m.tree(), n => n.type === 'Toast'), 'preset library save succeeded and surfaced Toast')

  // Switch back to models tab and cycle kind segments image/audio/video
  click(findOne(page.m.tree(), n => n.props?.['data-gen-tab'] === 'models'))
  await page.m.flush(2)
  click(findOne(page.m.tree(), n => n.props?.['data-kind-segment'] === 'audio'))
  await page.m.flush(3)
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-settings-body'] === 'audio'))
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-provider-card'] === 'mimo-tts'), 'MiMo TTS provider card visible on audio tab without special-casing')
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-model-card'] === 'mimo-tts-1'), 'MiMo TTS audio model row visible')
  click(findOne(page.m.tree(), n => n.props?.['data-model-edit'] === 'mimo-tts/mimo-tts-1'))
  await page.m.flush(2)
  assert.ok(findOne(page.m.tree(), n => n.props?.['data-model-form'] === 'mimo-tts/mimo-tts-1'), 'MiMo TTS model single settings panel opens')
  for (const k of ['image', 'video', 'audio']) {
    click(findOne(page.m.tree(), n => n.props?.['data-kind-segment'] === k))
    await page.m.flush(2)
    assert.ok(findOne(page.m.tree(), n => n.props?.['data-gen-settings-body'] === k), 'kind segment switches body to ' + k)
  }
})


test('B 视觉贴近原生 ModelsSection: 页面 720/gap24、标题 16/24、intro 14/22、rowCard rowHead 紧凑按钮、32px 原生输入与原生 Switch/Segmented 轨道', async () => {
  const s = await setup({ locale: 'zh' })
  const page = s.mountSlot('settings.section', {}, 'dsh-multimodal-generation')
  await page.m.flush(3)
  const styleNode = findAll(page.m.tree(), n => n.type === 'style')[0]
  const css = styleNode?.children?.join('') || ''
  assert.ok(css.includes('mmgen-nat-page'), 'GEN_NAT_CSS injected on settings page')
  for (const token of [
    '.mmgen-nat-page{display:flex;flex-direction:column;gap:24px;max-width:720px',
    'font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary)',
    'font-size:14px;line-height:22px;color:var(--dsw-alias-label-tertiary)',
    '.mmgen-nat-rowCard{border:0.5px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:var(--dsw-radius-xl);padding:12px 14px',
    '.mmgen-nat-rowCardOpen{border-color:transparent;background:var(--dsw-alias-bg-module-platform);padding:14px 16px',
    '.mmgen-nat-compactBtn{height:28px;padding:0 10px;border-radius:var(--dsw-radius-sm);font-size:12px;line-height:18px}',
    'background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)',
    '.mmgen-nat-label{display:inline-flex;align-items:center;gap:10px;font-size:12px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary)}',
    'height:32px;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);font-family:inherit;font-size:14px;line-height:22px;background:var(--dsw-alias-bg-layer-1)',
    '.mmgen-nat-footer{position:sticky;bottom:0',
    '.mmgen-track{box-sizing:border-box;position:relative;display:block;flex:0 0 auto;width:36px;height:20px;padding:2px',
    'transform:translateX(16px)',
    'background:var(--dsw-alias-switch-thumb)',
    '.mmgen-nat-seg{position:relative;display:inline-grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:2px;padding:4px',
  ]) assert.ok(css.includes(token), 'native ModelsSection CSS token present: ' + token)
  // No hardcoded colors/fonts in GEN_NAT_CSS
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css.slice(css.indexOf('.mmgen-nat-page'))), false, 'no hardcoded hex colors in settings CSS')
  // SwitchControl DOM on settings tab uses native switch track + thumb
  click(findOne(page.m.tree(), n => n.props?.['data-gen-tab'] === 'settings'))
  await page.m.flush(2)
  const sw = findOne(page.m.tree(), n => n.props?.['data-switch'] === 'settings-proactiveRead')
  assert.ok(sw && sw.props.role === 'switch')
  assert.ok(findOne(sw, n => n.props?.className === 'mmgen-track'))
  // Row action buttons carry compact secondary/danger classes
  click(findOne(page.m.tree(), n => n.props?.['data-gen-tab'] === 'models'))
  await page.m.flush(2)
  const editBtn = findOne(page.m.tree(), n => n.props?.['data-provider-edit'] === 'mm')
  assert.ok(editBtn.props.className.includes('mmgen-nat-btnSecondary'))
  const delBtn = findOne(page.m.tree(), n => n.props?.['data-provider-delete'] === 'mm')
  assert.ok(delBtn.props.className.includes('mmgen-nat-btnDanger'))
})

