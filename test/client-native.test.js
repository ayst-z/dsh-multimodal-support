import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

class StubFormModel {
  constructor(scope) { this.scope = scope }
  bind(project) { return { getSnapshot: () => project(), subscribe: () => () => {} } }
  shell() { return { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false } }
  field() { return { text: '', overridden: false, invalid: false } }
  actions() { return { edit() {}, resetField() {}, save() {}, discard() {} } }
  dispose() {}
}

function makeHooks() {
  let refs = []
  let states = []
  let effects = []
  let index = 0
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useRef: init => { const k = index++; if (!(k in refs)) refs[k] = { current: init }; return refs[k] },
    useState: init => {
      const k = index++
      if (!(k in states)) states[k] = init
      const set = value => { states[k] = typeof value === 'function' ? value(states[k]) : value }
      return [states[k], set]
    },
    useEffect: fn => { effects[index++] = fn },
    useSyncExternalStore: (_sub, get) => get(),
  }
  return { React, reset() { index = 0; effects = [] }, states: () => states, effects: () => effects, refs: () => refs }
}

function walk(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return
  visit(node)
  for (const child of node.children ?? []) walk(child, visit)
}

async function setup(fetchImpl) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const sandbox = { window: { __ModuleLoader__: { load(def) { loadedModule = def } } }, fetch: (...args) => fetchImpl(...args) }
  vm.runInNewContext(code, sandbox)
  const hooks = makeHooks()
  const primitiveStub = {
    SettingsFormModel: StubFormModel,
    SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField',
    settingsTextField: field => ({ field, format: v => typeof v === 'string' ? v : '', parse: text => text.trim() === '' ? { kind: 'clear' } : { kind: 'set', value: text.trim() } }),
  }
  const mod = loadedModule.factory(id => id === 'react' ? hooks.React : primitiveStub)
  const slotsRegistered = []
  const ctx = {
    effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {} },
    get(name) { return name === 'conversation' ? {} : undefined },
    locale: { register: () => () => {}, bind: () => key => key },
    slots: { inject: (_slot, fn) => fn(), register: (opts, Component) => { slotsRegistered.push({ opts, Component }); return () => {} } },
    configForms: { get: () => ({ subscribe: () => () => {} }), whileServed: (_ns, mount) => mount() },
  }
  mod.apply(ctx)
  const slot = slotsRegistered.find(s => s.opts.name === 'conversation.input.left')
  assert.ok(slot)
  return { slot, hooks }
}

function makeProps({ drafts = [], added = [], releases = [] } = {}) {
  return {
    translate: key => key,
    conversation: {
      createDrafts(sessionId, files, upload) { drafts.push({ sessionId, files, upload }); return files.map((f, i) => ({ id: 'draft-' + i, kind: 'file', file: f })) },
      releaseDraftAttachments(list) { releases.push(list) },
    },
    sessionId: 'session-1',
    inputActions: {
      addAttachments(ids) { added.push(ids); return true },
    },
    useInput: selector => selector({ phase: 'plain', draft: '', attachmentIds: [] }),
    useSession: selector => selector({ subagent: null, removed: false }),
    useAccess: () => true,
  }
}

function findPickerInput(tree) {
  let pickerInput
  walk(tree, node => { if (node.type === 'input' && node.props['data-mm-native-picker'] === '1') pickerInput = node })
  return pickerInput
}

function statusOf(vnode) {
  let status = null
  walk(vnode, node => { if (node.props?.role === 'status') status = node.children.join('') })
  return status
}

test('composer media button and default picker upload through DSH native drafts (same upload path as images)', async () => {
  let fetchCalls = 0
  const { slot, hooks } = await setup(async () => { fetchCalls++; throw new Error('custom upload endpoint must not be used') })
  const drafts = []; const added = []; const releases = []
  const props = makeProps({ drafts, added, releases })
  const file = { name: '流浪地球3.mp4', type: 'video/mp4', size: 88 * 1024 * 1024 }
  hooks.reset()
  let tree = slot.Component(props)
  const pickerInput = findPickerInput(tree)
  assert.ok(pickerInput)
  assert.deepEqual(pickerInput.props.accept.split(',').slice(0, 7), ['.mp3', '.wav', '.m4a', '.aac', '.mp4', '.mov', '.avi'])
  assert.equal(pickerInput.props.multiple, true)
  pickerInput.props.onChange({ target: { files: [file], value: 'C:\\fakepath\\clip.mp4' } })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(fetchCalls, 0)
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].sessionId, 'session-1')
  assert.equal(drafts[0].upload, true)
  assert.equal(drafts[0].files.length, 1)
  assert.equal(drafts[0].files[0], file)
  assert.equal(JSON.stringify(added), '[[\"draft-0\"]]')
  assert.equal(releases.length, 0)
  hooks.reset()
  tree = slot.Component(props)
  assert.equal(statusOf(tree), 'ready')
})

test('composer picker rejects non-media extensions before touching native upload', async () => {
  const { slot, hooks } = await setup(async () => { throw new Error('no fetch') })
  const drafts = []; const added = []
  const props = makeProps({ drafts, added })
  hooks.reset()
  let tree = slot.Component(props)
  const pickerInput = findPickerInput(tree)
  pickerInput.props.onChange({ target: { files: [{ name: 'notes.pdf', type: 'application/pdf' }], value: 'x' } })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(drafts.length, 0)
  assert.equal(added.length, 0)
  hooks.reset()
  tree = slot.Component(props)
  assert.equal(statusOf(tree), 'invalid')
})

test('default composer hidden file input accept list is widened with media types and restored on unmount', async () => {
  const { slot, hooks } = await setup(async () => { throw new Error('no fetch') })
  const props = makeProps()
  hooks.reset()
  slot.Component(props)
  const effects = hooks.effects()
  assert.equal(typeof effects[3], 'function')
  const attrs = new Map([['accept', 'image/png,image/jpeg,image/webp,image/gif']])
  const builtin = {
    getAttribute: key => attrs.has(key) ? attrs.get(key) : null,
    setAttribute: (key, value) => { attrs.set(key, value) },
    removeAttribute: key => { attrs.delete(key) },
  }
  let selectorSeen = ''
  const host = {
    parentElement: null,
    querySelectorAll(selector) { selectorSeen = selector; return [builtin] },
  }
  hooks.refs()[1].current = { parentElement: host }
  const cleanup = effects[3]()
  assert.match(selectorSeen, /input\[type="file"\]/)
  assert.ok(cleanup && typeof cleanup === 'function')
  const widened = attrs.get('accept').split(',')
  for (const part of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', '.mp3', '.wav', '.m4a', '.aac', '.mp4', '.mov', '.avi', 'audio/mpeg', 'video/mp4', 'video/quicktime', 'video/x-msvideo']) {
    assert.ok(widened.includes(part), 'accept includes ' + part)
  }
  assert.equal(widened[0], 'image/png', 'original image types stay first')
  cleanup()
  assert.equal(attrs.get('accept'), 'image/png,image/jpeg,image/webp,image/gif')
})
