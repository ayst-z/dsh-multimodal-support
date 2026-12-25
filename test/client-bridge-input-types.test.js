import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

class FakeElement {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.children = []
    this.parentNode = null
    this.attributes = {}
    this.className = ''
    this.type = ''
    this.checked = false
    this.disabled = false
    this.title = ''
    this.listeners = {}
    this._text = ''
  }
  set textContent(value) { this._text = String(value); this.children = [] }
  get textContent() { return this._text || this.children.map(child => child.textContent).join('') }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child)
    child.parentNode = this
    this.children.push(child)
    return child
  }
  removeChild(child) {
    this.children = this.children.filter(item => item !== child)
    child.parentNode = null
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this) }
  setAttribute(name, value) {
    this.attributes[name] = String(value)
    if (name === 'class') this.className = String(value)
  }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null }
  hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) }
  removeAttribute(name) { delete this.attributes[name] }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener) }
  emit(type) { for (const listener of this.listeners[type] || []) listener({ target: this }) }
  cloneNode(deep) {
    const copy = new FakeElement(this.tagName)
    copy.className = this.className
    copy.type = this.type
    copy.checked = this.checked
    copy.disabled = this.disabled
    copy.attributes = { ...this.attributes }
    copy._text = this._text
    if (deep) for (const child of this.children) copy.appendChild(child.cloneNode(true))
    return copy
  }
  querySelector(selector) {
    if (selector === 'input[type="checkbox"]') return this._find(el => el.tagName === 'INPUT' && el.type === 'checkbox')
    if (selector === 'input') return this._find(el => el.tagName === 'INPUT')
    if (selector === 'legend') return this._find(el => el.tagName === 'LEGEND')
    return null
  }
  _find(predicate) {
    for (const child of this.children) {
      if (predicate(child)) return child
      const found = child._find?.(predicate)
      if (found) return found
    }
    return null
  }
}

function nativeCheckbox(labelText, checked, disabled) {
  const label = new FakeElement('label')
  label.className = 'xfoxfW_checkbox'
  const control = new FakeElement('span')
  control.className = 'xfoxfW_control'
  const input = new FakeElement('input')
  input.type = 'checkbox'
  input.checked = checked
  input.disabled = disabled
  control.appendChild(input)
  const mark = new FakeElement('span')
  mark.className = 'xfoxfW_mark'
  control.appendChild(mark)
  label.appendChild(control)
  const text = new FakeElement('span')
  text.textContent = labelText
  label.appendChild(text)
  return { label, input, text }
}

function makeFieldsets({ model = { id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', input: ['text', 'image'] }, provider = 'xiaomi', field = 'input', fallback = ['text', 'image'] } = {}) {
  const fieldset = new FakeElement('fieldset')
  fieldset.className = 'jrmgQW_modelInputTypes'
  fieldset.setAttribute('class', 'jrmgQW_modelInputTypes')
  const legend = new FakeElement('legend')
  legend.textContent = '输入类型'
  fieldset.appendChild(legend)
  const choices = new FakeElement('div')
  choices.className = 'jrmgQW_modelInputChoices'
  const text = nativeCheckbox('文本', true, true)
  const image = nativeCheckbox('图片', true, false)
  choices.appendChild(text.label)
  choices.appendChild(image.label)
  fieldset.appendChild(choices)
  const modelInputTypesFiber = {
    memoizedProps: { model, field, fallback, position: 1, onChange() {}, t: key => key },
    return: { memoizedProps: { rowKey: 1, model, position: 1 }, return: provider ? { memoizedProps: { provider }, return: null } : null },
  }
  fieldset['__reactFiber$test'] = { memoizedProps: { className: fieldset.className }, return: modelInputTypesFiber }
  return { fieldset, choices, text, image }
}

async function setup(opts = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const calls = []
  const catalog = opts.catalog || [
    { provider: 'opencode-go', id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', declared: ['text', 'image'] },
    { provider: 'xiaomi', id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', declared: ['text', 'image'] },
  ]
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: String(init.method || 'GET').toUpperCase() })
    if (String(url).includes('/bridge/models')) return { ok: true, status: 200, json: async () => ({ ok: true, models: catalog, unavailable: false }) }
    throw new Error('unexpected fetch ' + url)
  }
  const fieldsetInfo = makeFieldsets({ model: opts.model, provider: opts.provider, field: opts.field, fallback: opts.fallback })
  const documentStub = {
    documentElement: new FakeElement('html'),
    querySelectorAll(selector) {
      if (selector === 'fieldset[class*="modelInputTypes"]') return opts.noFieldsets ? [] : [fieldsetInfo.fieldset]
      if (selector === 'fieldset') return opts.noFieldsets ? [] : [fieldsetInfo.fieldset]
      return []
    },
    createElement(tag) { return new FakeElement(tag) },
  }
  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.disconnected = false }
    observe() {}
    disconnect() { this.disconnected = true }
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } } },
    fetch: fetchImpl,
    document: documentStub,
    MutationObserver: FakeMutationObserver,
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout, clearTimeout, queueMicrotask,
    console: { warn() {}, error() {}, log() {} },
  }
  vm.runInNewContext(code, sandbox)
  const primitiveStub = {
    SettingsFormModel: class { bind() { return { getSnapshot: () => ({}), subscribe: () => () => {} } } shell() { return {} } field() { return {} } actions() { return {} } dispose() {} },
    SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField', settingsTextField: field => ({ field }), Checkbox: 'Checkbox',
    DisclosureRow: 'DisclosureRow', TextShimmer: 'TextShimmer', InspectButton: 'InspectButton',
    MenuSurface: 'MenuSurface', MenuGroup: 'MenuGroup', StateDot: 'StateDot', Toast: 'Toast',
    IconChevronDownOutlineRegular: 'IconChevronDownOutlineRegular', IconCheckOutlineRegular: 'IconCheckOutlineRegular',
  }
  const mod = loadedModule.factory(id => id === 'react' ? { createElement() {}, Fragment: 'Fragment', useState: v => [v, () => {}], useEffect() {}, useSyncExternalStore: (_s, g) => g() } : primitiveStub)
  return { mod, calls, fieldsetInfo, sandbox }
}

function bridgeLabels(fieldsetInfo) {
  return fieldsetInfo.choices.children.filter(el => el.tagName === 'LABEL' && el.hasAttribute('data-mm-bridge-input'))
}

async function settle(ms = 30) { await new Promise(resolve => setTimeout(resolve, ms)) }

test('modelOverridesWithToggle handles bare-entry expansion, provider-specific rows, invalid drafts and disabled models', async () => {
  const s = await setup()
  const { modelOverridesWithToggle, parseBridgeOverridesDraft, bridgeOverrideKindsFor, bridgeModelDisabled } = s.mod.bridgeInternals
  const models = s.calls.length ? [] : [
    { provider: 'opencode-go', id: 'mimo-v2.6-flash' },
    { provider: 'xiaomi', id: 'mimo-v2.6-flash' },
    { provider: 'minimax', id: 'MiniMax-M4' },
  ]
  const next = modelOverridesWithToggle('mimo-v2.6-flash: video,audio', models, 'opencode-go', 'mimo-v2.6-flash', 'audio', false)
  assert.equal(next, 'opencode-go/mimo-v2.6-flash: video\nxiaomi/mimo-v2.6-flash: video,audio')
  const added = modelOverridesWithToggle(next, models, 'xiaomi', 'mimo-v2.6-flash', 'pdf', true)
  assert.equal(added, 'opencode-go/mimo-v2.6-flash: video\nxiaomi/mimo-v2.6-flash: video,audio,pdf')
  const removedLast = modelOverridesWithToggle(added, models, 'xiaomi', 'mimo-v2.6-flash', 'audio', false)
  assert.equal(removedLast, 'opencode-go/mimo-v2.6-flash: video\nxiaomi/mimo-v2.6-flash: video,pdf')
  assert.equal(modelOverridesWithToggle('glm-5.4: pdf\nminimax/MiniMax-M4: audio', models, 'minimax', 'MiniMax-M4', 'audio', false), 'glm-5.4: pdf')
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
})

test('readBridgeInputRowContext resolves model id, provider and declared types from React fibers', async () => {
  const s = await setup({ model: { id: 'glm-5.4', input: ['text', 'image', 'video'] }, provider: 'opencode-go' })
  const ctx = s.mod.bridgeInternals.readBridgeInputRowContext(s.fieldsetInfo.fieldset)
  assert.equal(ctx.modelId, 'glm-5.4')
  assert.equal(ctx.provider, 'opencode-go')
  assert.equal(ctx.field, 'input')
  assert.deepEqual([...ctx.declared].sort(), ['image', 'text', 'video'])
})

test('installBridgeInputTypeInjector appends 音频/视频/PDF inside the native input-type choices and reflects modelOverrides', async () => {
  const s = await setup()
  const storeState = { available: true, writable: true, dirty: false, saving: false, failed: false, fields: { modelOverrides: { text: '' }, disabledModels: { text: '' } } }
  const scopeState = { value: { modelOverrides: ['mimo-v2.6-flash: audio,video'], disabledModels: [] } }
  const store = { getSnapshot: () => storeState, subscribe: () => () => {} }
  const scope = { getSnapshot: () => scopeState, subscribe: () => () => {} }
  const edits = []; let saves = 0
  const dispose = s.mod.bridgeInternals.installBridgeInputTypeInjector({
    store, scope, actions: { edit: (f, v) => edits.push([f, v]), save: () => { saves += 1 } },
    t: key => ({ bridgeInputKindAudio: '音频', bridgeInputKindVideo: '视频', bridgeInputKindPdf: 'PDF' }[key] || key),
  })
  await settle()
  const labels = bridgeLabels(s.fieldsetInfo)
  assert.deepEqual(labels.map(label => label.getAttribute('data-mm-bridge-input')), ['audio', 'video', 'pdf'])
  assert.deepEqual(labels.map(label => label.children[label.children.length - 1].textContent), ['音频', '视频', 'PDF'])
  const inputs = labels.map(label => label.querySelector('input[type="checkbox"]'))
  assert.deepEqual(inputs.map(input => input.checked), [true, true, false])
  assert.deepEqual(inputs.map(input => input.disabled), [false, false, false])
  // native 文本/图片 remain untouched
  assert.equal(s.fieldsetInfo.choices.children.filter(el => el.tagName === 'LABEL').length, 5)
  // toggling audio off on xiaomi edits modelOverrides and auto-saves the bridge config
  inputs[0].checked = false
  inputs[0].emit('change')
  await settle(40)
  assert.equal(edits.length, 1)
  assert.equal(edits[0][0], 'modelOverrides')
  assert.equal(edits[0][1], 'opencode-go/mimo-v2.6-flash: video,audio\nxiaomi/mimo-v2.6-flash: video')
  assert.equal(saves, 1)
  dispose()
  assert.equal(bridgeLabels(s.fieldsetInfo).length, 0, 'dispose removes injected labels')
})

test('installBridgeInputTypeInjector marks natively declared media checked+disabled and respects invalid drafts', async () => {
  const s = await setup({ model: { id: 'glm-5.4', input: ['text', 'image', 'video'] }, provider: 'opencode-go' })
  const storeState = { available: true, writable: true, dirty: true, fields: { modelOverrides: { text: 'glm-5.4: badkind' }, disabledModels: { text: '' } } }
  const store = { getSnapshot: () => storeState, subscribe: () => () => {} }
  const dispose = s.mod.bridgeInternals.installBridgeInputTypeInjector({ store, actions: {}, t: key => key })
  await settle()
  const labels = bridgeLabels(s.fieldsetInfo)
  const inputs = labels.map(label => label.querySelector('input[type="checkbox"]'))
  // invalid draft disables every injected checkbox; video stays checked because DSH declared it natively
  assert.deepEqual(inputs.map(input => input.checked), [false, true, false])
  assert.deepEqual(inputs.map(input => input.disabled), [true, true, true])
  dispose()
})

test('installBridgeInputTypeInjector reads the raw namespace view and writes via scope.mutate when the form snapshot stays loading', async () => {
  const s = await setup()
  const initial = ['mimo-v2.6-flash: audio,video']
  let raw = { ns: 'dsh-multimodal', revision: 7, value: { modelOverrides: initial, disabledModels: [] }, user: { modelOverrides: initial } }
  // Mirrors the real DSH state: SettingsFormModel decode failed, so available=false and value is undefined,
  // while the raw Host view and its revision are still served and writable.
  const storeState = { available: false, writable: true, dirty: false, saving: false, failed: false, fields: { modelOverrides: { text: '' }, disabledModels: { text: '' } } }
  const scopeState = { status: 'loading', writable: true, revision: 7, value: undefined, user: { modelOverrides: initial } }
  const mutations = []
  const store = { getSnapshot: () => storeState, subscribe: () => () => {} }
  const scope = {
    getSnapshot: () => scopeState,
    subscribe: () => () => {},
    mutate: async (ops, revision) => {
      mutations.push([ops, revision])
      const list = ops[0].op === 'set' ? ops[0].value : []
      raw = { ...raw, revision: revision + 1, value: { ...raw.value, modelOverrides: list }, user: { modelOverrides: list } }
      return true
    },
  }
  const dispose = s.mod.bridgeInternals.installBridgeInputTypeInjector({
    store, scope, actions: {}, namespaceView: () => raw,
    t: key => ({ bridgeInputKindAudio: '音频', bridgeInputKindVideo: '视频', bridgeInputKindPdf: 'PDF' }[key] || key),
  })
  await settle()
  const labels = bridgeLabels(s.fieldsetInfo)
  const inputs = labels.map(label => label.querySelector('input[type="checkbox"]'))
  assert.deepEqual(inputs.map(input => input.checked), [true, true, false])
  assert.deepEqual(inputs.map(input => input.disabled), [false, false, false])
  inputs[0].checked = false
  inputs[0].emit('change')
  await settle(60)
  assert.equal(mutations.length, 1)
  assert.equal(mutations[0][1], 7)
  assert.equal(JSON.stringify(mutations[0][0]), JSON.stringify([{ op: 'set', path: ['modelOverrides'], value: ['opencode-go/mimo-v2.6-flash: video,audio', 'xiaomi/mimo-v2.6-flash: video'] }]))
  dispose()
})
