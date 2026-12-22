import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

// Lightweight test double matching the official SettingsFormModel contract.
class FakeSettingsFormModel {
  constructor(scope, specs) {
    this.scope = scope; this.specs = new Map(specs.map(s => [s.field, s])); this.staged = new Map(); this.disposed = false
    this.unsubscribe = scope.subscribe(() => {})
  }
  bind(project) { const listeners = new Set(); return { getSnapshot: () => project(), set: () => {} } }
  currentValue(f) { return this.scope.getSnapshot().value?.[f] }
  field(f) {
    const s = this.staged.get(f)
    const base = this.specs.get(f).format(this.currentValue(f))
    if (!s) return { text: base, overridden: this.scope.getSnapshot().user?.[f] !== undefined, invalid: false }
    const w = s.clear ? { kind: 'clear' } : this.specs.get(f).parse(s.text)
    return { text: s.text, overridden: w?.kind === 'set', invalid: w === undefined }
  }
  shell() {
    const snap = this.scope.getSnapshot()
    return { available: snap.status === 'ready', writable: snap.writable, dirty: this.staged.size > 0, invalid: [...this.specs.keys()].some(f => this.field(f).invalid), saving: false, failed: false }
  }
  actions() {
    return {
      edit: (f, text) => { this.staged.set(f, { text, clear: false }) },
      resetField: f => { this.staged.set(f, { text: '', clear: true }) },
      save: () => {
        const ops = []
        for (const [f, st] of this.staged) {
          const w = st.clear ? { kind: 'clear' } : this.specs.get(f).parse(st.text)
          if (!w) continue
          ops.push(w.kind === 'clear' ? { op: 'unset', path: [f] } : { op: 'set', path: [f], value: w.value })
        }
        return this.scope.mutate(ops, this.scope.getSnapshot().revision)
      },
      discard: () => { this.staged.clear() },
    }
  }
  dispose() { this.disposed = true }
}

test('client registers composer button and two settings cards whose forms stage valid settings edits', async () => {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } } },
  }
  vm.runInNewContext(code, sandbox)
  assert.equal(loadedModule.id, 'dsh-multimodal-support')
  const ReactStub = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useRef: () => ({ current: null }),
    useState: v => [v, () => {}],
    useSyncExternalStore: (_sub, get) => get(),
  }
  const primitiveStub = {
    SettingsFormModel: FakeSettingsFormModel,
    SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField',
    settingsTextField: field => ({ field, format: v => typeof v === 'string' ? v : '', parse: t => t.trim() === '' ? { kind: 'clear' } : { kind: 'set', value: t.trim() } }),
  }
  const mod = loadedModule.factory(id => id === 'react' ? ReactStub : primitiveStub)
  assert.deepEqual([...mod.inject], ['slots', 'locale', 'configForms'])

  const scopeWrites = []
  const makeScope = value => ({
    getSnapshot: () => ({ status: 'ready', value, base: value, user: {}, writable: true, revision: 1 }),
    subscribe: () => () => {},
    mutate: async (ops, rev) => { scopeWrites.push({ ops, rev }); return true },
  })
  const slotsRegistered = []
  const effectDisposers = []
  const dicts = new Map()
  const ctx = {
    effect(fn) { const d = fn(); effectDisposers.push(d); return d },
    get() { return {} },
    locale: {
      register: (ns, langs) => { for (const [l, d] of Object.entries(langs)) dicts.set(ns + ':' + l, d); return () => {} },
      bind: ns => key => dicts.get(ns + ':en')?.[key] ?? key,
    },
    slots: {
      inject: (slotName, fn) => fn(),
      register: (opts, Component) => { slotsRegistered.push({ slotName: opts.name, opts, Component }); return () => {} },
    },
    configForms: {
      get: ns => ns === 'dsh-multimodal' ? makeScope({ maxVideoDurationSeconds: 600, enableBridge: true }) : makeScope({ prefix: 'ses_dsh_' }),
      whileServed: (_ns, mount) => mount(),
    },
  }
  mod.apply(ctx)
  assert.equal(slotsRegistered.filter(s => s.slotName === 'plugins.item').length, 0)
  assert.equal(slotsRegistered.filter(s => s.slotName === 'settings.section' && s.opts.id === 'dsh-multimodal-support').length, 1)
  assert.equal(slotsRegistered.filter(s => s.slotName === 'settings.section.icon' && s.opts.id === 'dsh-multimodal-support').length, 1)
  const bundleSlots = slotsRegistered.filter(s => s.slotName === 'plugins.bundle.config')
  assert.equal(bundleSlots.length, 1)
  assert.equal(bundleSlots[0].opts.key, 'dsh-multimodal-support')
  const rowSlots = slotsRegistered.filter(s => s.slotName === 'plugins.row.config')
  assert.deepEqual(rowSlots.map(s => s.opts.key).sort(), ['dsh-multimodal-support#dsh-multimodal', 'dsh-multimodal-support#dsh-opencode-session-header'])
  assert.equal(slotsRegistered.filter(s => s.slotName === 'conversation.input.left').length, 1)

  // Render bundle settings page with default tab and verify SettingsForm tree appears
  const tree = bundleSlots[0].Component({})
  assert.ok(tree && typeof tree === 'object')
  const rowFace = rowSlots[0].opts.inject()
  const rowCard = rowSlots[0].Component({ edit: rowFace.edit, resetField: rowFace.resetField, save: rowFace.save, discard: rowFace.discard, useFormStore: sel => sel(rowFace.hooks.formStore.getSnapshot()), view: 'page', t: ctx.locale.bind(rowSlots[0].opts.locale) })
  assert.ok(rowCard && rowCard.type === 'SettingsForm')

  const bridgeFace = rowSlots[0].opts.inject()
  bridgeFace.edit('maxVideoDurationSeconds', '45')
  bridgeFace.edit('includeHistory', 'false')
  await bridgeFace.save()
  assert.deepEqual(scopeWrites[0].ops.map(o => ({ op: o.op, path: [...o.path], ...(o.value !== undefined ? { value: o.value } : {}) })), [
    { op: 'set', path: ['maxVideoDurationSeconds'], value: 45 },
    { op: 'set', path: ['includeHistory'], value: false },
  ])
  for (const d of effectDisposers.reverse()) if (typeof d === 'function') d()
})