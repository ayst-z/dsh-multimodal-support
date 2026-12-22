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
    useEffect: () => { index++ },
    useSyncExternalStore: (_sub, get) => get(),
  }
  return { React, reset() { index = 0 }, states: () => states }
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

function makeProps({ slot, inputs = {}, inserts = [], drafts = [], added = [], released = 0 }) {
  const fileInputs = []
  const props = {
    translate: key => key,
    conversation: {
      createDrafts(sessionId, files, upload) { drafts.push({ sessionId, files, upload }); return files.map((f, i) => ({ id: 'draft-' + i, kind: 'file', file: f })) },
      releaseDraftAttachments() {},
    },
    sessionId: 'session-1',
    inputActions: {
      captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
      insertText(text, span) { inserts.push({ text, span }); return inputs.insertReturns !== false },
      addAttachments(ids) { added.push(ids); return true },
    },
    useInput: selector => selector({ phase: 'plain', draft: '', attachmentIds: [] }),
    useSession: selector => selector({ subagent: null, removed: false }),
    useAccess: () => true,
  }
  return props
}

function statusOf(vnode) {
  let status = null
  walk(vnode, node => { if (node.props?.role === 'status') status = node.children.join('') })
  return status
}

async function flush() { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)) }

test('composer picker stages supported media through the host intake and inserts a native path mention', async () => {
  const calls = []
  const path = 'C:\\Temp\\mm-uploads\\abc\\clip.mp4'
  const { slot, hooks } = await setup(async (url, init) => {
    calls.push({ url, init })
    return { ok: true, status: 200, json: async () => ({ ok: true, path, kind: 'video' }) }
  })
  const inserts = []; const drafts = []; const added = []
  const props = makeProps({ slot, inserts, drafts, added })
  const file = { name: 'clip.mp4', type: 'video/mp4', size: 10 }
  hooks.reset()
  let tree = slot.Component(props)
  let pickerInput
  walk(tree, node => { if (node.type === 'input' && node.props['data-mm-native-picker'] === '1') pickerInput = node })
  assert.ok(pickerInput)
  pickerInput.props.onChange({ target: { files: [file], value: 'C:\\fakepath\\clip.mp4' } })
  await flush()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '/api/dsh-multimodal/media')
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.credentials, 'same-origin')
  assert.equal(calls[0].init.headers['x-dsh-session-id'], 'session-1')
  assert.equal(calls[0].init.headers['x-dsh-media-name'], 'clip.mp4')
  assert.equal(calls[0].init.body, file)
  assert.equal(drafts.length, 0)
  assert.equal(inserts.length, 1)
  assert.equal(inserts[0].text, '@"' + path + '" ')
  assert.deepEqual(inserts[0].span, { start: 0, end: 0, draftRev: 1 })
  hooks.reset()
  tree = slot.Component(props)
  assert.equal(statusOf(tree), 'nativeReady')
})

test('composer picker keeps DSH file drafts for models the host reports as unsupported', async () => {
  const calls = []
  const { slot, hooks } = await setup(async (url, init) => {
    calls.push({ url, init })
    return { ok: false, status: 422, json: async () => ({ ok: false, code: 'unsupported' }) }
  })
  const inserts = []; const drafts = []; const added = []
  const props = makeProps({ slot, inserts, drafts, added })
  const file = { name: 'clip.mp4', type: 'video/mp4', size: 10 }
  hooks.reset()
  let tree = slot.Component(props)
  let pickerInput
  walk(tree, node => { if (node.type === 'input' && node.props['data-mm-native-picker'] === '1') pickerInput = node })
  pickerInput.props.onChange({ target: { files: [file], value: 'x' } })
  await flush()
  assert.equal(calls.length, 1)
  assert.equal(inserts.length, 0)
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].sessionId, 'session-1')
  assert.equal(drafts[0].files.length, 1)
  assert.equal(drafts[0].files[0], file)
  assert.equal(drafts[0].upload, true)
  assert.equal(JSON.stringify(added), '[[\"draft-0\"]]')
  hooks.reset()
  tree = slot.Component(props)
  assert.equal(statusOf(tree), 'ready')
})

test('composer picker reports size/duration refusals without creating drafts or mentions', async () => {
  for (const code of ['too-large', 'duration', 'bad-type']) {
    const { slot, hooks } = await setup(async () => ({ ok: false, status: code === 'too-large' ? 413 : 422, json: async () => ({ ok: false, code }) }))
    const inserts = []; const drafts = []; const added = []
    const props = makeProps({ slot, inserts, drafts, added })
    hooks.reset()
    let tree = slot.Component(props)
    let pickerInput
    walk(tree, node => { if (node.type === 'input' && node.props['data-mm-native-picker'] === '1') pickerInput = node })
    pickerInput.props.onChange({ target: { files: [{ name: 'clip.mp4', type: 'video/mp4' }], value: 'x' } })
    await flush()
    assert.equal(inserts.length, 0, code)
    assert.equal(drafts.length, 0, code)
    assert.equal(added.length, 0, code)
    hooks.reset()
    tree = slot.Component(props)
    assert.equal(statusOf(tree), code === 'too-large' ? 'tooLarge' : code === 'bad-type' ? 'badType' : code)
  }
})

test('composer picker falls back to a file draft when the mention cannot be inserted', async () => {
  const { slot, hooks } = await setup(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, path: 'C:\\temp\\clip.mp4' }) }))
  const inserts = []; const drafts = []; const added = []
  const props = makeProps({ slot, inputs: { insertReturns: false }, inserts, drafts, added })
  const file = { name: 'clip.mp4', type: 'video/mp4' }
  hooks.reset()
  let tree = slot.Component(props)
  let pickerInput
  walk(tree, node => { if (node.type === 'input' && node.props['data-mm-native-picker'] === '1') pickerInput = node })
  pickerInput.props.onChange({ target: { files: [file], value: 'x' } })
  await flush()
  assert.equal(inserts.length, 3)
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].files.length, 1)
  assert.equal(drafts[0].files[0], file)
  assert.equal(JSON.stringify(added), '[[\"draft-0\"]]')
  hooks.reset()
  tree = slot.Component(props)
  assert.equal(statusOf(tree), 'ready')
})
