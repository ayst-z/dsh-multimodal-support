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

function walk(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return
  visit(node)
  for (const child of node.children ?? []) walk(child, visit)
  const cc = node.props?.collapsedContent
  if (cc && typeof cc === 'object') walk(cc, visit)
  if (Array.isArray(cc)) for (const item of cc) walk(item, visit)
}

async function setup(activeLocale = 'en') {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const sandbox = { window: { __ModuleLoader__: { load(def) { loadedModule = def } } } }
  vm.runInNewContext(code, sandbox)
  const ReactStub = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity).filter(c => c !== null && c !== undefined) }),
    useRef: () => ({ current: null }),
    useState: v => [v, () => {}],
    useSyncExternalStore: (_sub, get) => get(),
  }
  const primitiveStub = {
    SettingsFormModel: StubFormModel,
    SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField',
    settingsTextField: field => ({ field }),
    DisclosureRow: 'DisclosureRow', TextShimmer: 'TextShimmer',
    InspectButton: 'InspectButton', IconBrowseOutlineRegular: 'IconBrowseOutlineRegular',
  }
  const mod = loadedModule.factory(id => id === 'react' ? ReactStub : primitiveStub)
  assert.deepEqual([...mod.inject], ['slots', 'locale', 'configForms'])
  const dicts = new Map()
  const slotsRegistered = []
  const ctx = {
    effect(fn) { fn(); return () => {} },
    get() { return {} },
    locale: {
      register: (ns, langs) => { for (const [lang, d] of Object.entries(langs)) dicts.set(ns + ':' + lang, d); return () => {} },
      bind: ns => key => dicts.get(ns + ':' + activeLocale)?.[key] ?? dicts.get(ns + ':en')?.[key] ?? key,
    },
    slots: {
      inject: (_slotName, fn) => fn(),
      register: (opts, Component) => { slotsRegistered.push({ slotName: opts.name, opts, Component }); return () => {} },
    },
    configForms: { get: () => ({ subscribe: () => () => {}, getSnapshot: () => ({ status: 'ready', value: {}, user: {}, writable: true, revision: 1 }) }), whileServed: (_ns, mount) => mount() },
  }
  mod.apply(ctx)
  const mediaKeys = new Set(['read_video', 'read_audio', 'read_pdf', 'load_media', 'view_video', 'listen_audio'])
  const toolviews = slotsRegistered.filter(s => s.slotName === 'tool.call.toolview' && mediaKeys.has(s.opts.key))
  function renderRow(toolKey, extraProps) {
    const entry = toolviews.find(s => s.opts.key === toolKey)
    assert.ok(entry, 'registered toolview for ' + toolKey)
    const injected = entry.opts.inject ? entry.opts.inject('session-1') : {}
    return entry.Component({
      toolName: toolKey,
      useDisclosure: () => ({ expanded: false, toggle() {} }),
      openFile: () => {},
      cwd: '/ws/project', home: '/home/alice', sessionId: 'session-1',
      t: ctx.locale.bind(entry.opts.locale),
      ...injected, ...extraProps,
    })
  }
  return { toolviews, slotsRegistered, renderRow, ctx }
}

function textArgsView(fields) {
  return { complete: k => Object.prototype.hasOwnProperty.call(fields, k), text: k => fields[k] }
}

function makeResult(toolName, argsObj, extra = {}) {
  const argsRaw = JSON.stringify(argsObj)
  return {
    kind: 'tool-result', callId: 'c1', name: toolName, args: textArgsView(argsObj),
    call: { name: toolName, argsRaw }, content: [{ type: 'text', text: '<path>' + (argsObj.file_path ?? argsObj.path) + '</path>\nmedia ok' }],
    isError: false, subCalls: [], ...extra,
  }
}

test('registers exactly the 6 plugin media keys and never kernel keys or tool.call.images child slot', async () => {
  const { toolviews } = await setup('en')
  assert.deepEqual(toolviews.map(s => s.opts.key).sort(), ['listen_audio', 'load_media', 'read_audio', 'read_pdf', 'read_video', 'view_video'])
  for (const s of toolviews) {
    assert.equal(s.opts.name, 'tool.call.toolview')
    assert.equal(s.opts.children?.['tool.call.images'], undefined)
    assert.equal(s.opts.children, undefined)
    assert.equal(typeof s.Component, 'function')
  }
  for (const kernelKey of ['read', 'read_image', 'write', 'edit', 'bash', 'grep', 'glob']) {
    assert.equal(toolviews.some(s => s.opts.key === kernelKey), false, 'must not claim ' + kernelKey)
  }
})

test('titles localize to zh/en and other locales fall back to English', async () => {
  const zh = await setup('zh')
  const zhExpected = { read_video: '读取视频', read_audio: '读取音频', read_pdf: '读取 PDF', load_media: '读取媒体', view_video: '读取媒体', listen_audio: '读取媒体' }
  for (const [key, expected] of Object.entries(zhExpected)) {
    const tree = zh.renderRow(key, { block: { phase: 'start', name: key, args: textArgsView({ file_path: '/ws/project/a.mp4' }), argsRaw: '{}' } })
    let dr; walk(tree, n => { if (n.type === 'DisclosureRow') dr = n })
    assert.equal(dr.props.title, expected, key + ' zh title')
  }
  const en = await setup('en')
  const enExpected = { read_video: 'Read video', read_audio: 'Read audio', read_pdf: 'Read PDF', load_media: 'Read media', view_video: 'Read media', listen_audio: 'Read media' }
  for (const [key, expected] of Object.entries(enExpected)) {
    const tree = en.renderRow(key, { block: makeResult(key, { file_path: '/ws/project/a.mp4' }) })
    let dr; walk(tree, n => { if (n.type === 'DisclosureRow') dr = n })
    assert.equal(dr.props.title, expected, key + ' en title')
  }
  const ja = await setup('ja')
  let dr; walk(ja.renderRow('read_pdf', { block: makeResult('read_pdf', { file_path: '/ws/project/a.pdf' }) }), n => { if (n.type === 'DisclosureRow') dr = n })
  assert.equal(dr.props.title, 'Read PDF')
})

test('summary abbreviates file_path/path against cwd and home; load_media/view_video/listen_audio accept both', async () => {
  const { renderRow } = await setup('en')
  function summaryButtonText(key, block) {
    const tree = renderRow(key, { block })
    let btn, root; walk(tree, n => { if (n.props?.className === 'mmtr-fileLink') btn = n; if (n.props?.className === 'mmtr-root') root = n })
    return { btn, root, text: collectText(btn) }
  }
  assert.equal(summaryButtonText('read_video', { phase: 'start', name: 'read_video', args: textArgsView({ file_path: '/ws/project/clips/a.mp4' }), argsRaw: '{}' }).text, 'clips/a.mp4')
  assert.equal(summaryButtonText('read_audio', makeResult('read_audio', { file_path: '/home/alice/sound.wav' })).text, '~/sound.wav')
  assert.equal(summaryButtonText('view_video', makeResult('view_video', { path: '/ws/project/v.mp4' })).text, 'v.mp4')
  assert.equal(summaryButtonText('listen_audio', makeResult('listen_audio', { path: 'rel/b.mp3' })).text, 'rel/b.mp3')
  assert.equal(summaryButtonText('load_media', makeResult('load_media', { path: '/home/alice/d.pdf' })).text, '~/d.pdf')
  // file_path wins when both present
  assert.equal(summaryButtonText('load_media', makeResult('load_media', { file_path: '/ws/project/primary.mp4', path: '/ws/project/alias.mp4' })).text, 'primary.mp4')
})

function collectText(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(collectText).join('')
  return (node.children ?? []).map(collectText).join('')
}

test('running/success/error states, expand/collapse toggle, and openFile on summary click', async () => {
  const { renderRow } = await setup('en')
  // running
  let dr, root
  walk(renderRow('read_video', { block: { phase: 'start', name: 'read_video', args: textArgsView({ file_path: '/ws/project/a.mp4' }), argsRaw: '{}' } }), n => { if (n.type === 'DisclosureRow') dr = n; if (n.props?.className === 'mmtr-root') root = n })
  assert.equal(root.props['data-state'], 'running')
  assert.equal(dr.props.running, true)
  assert.equal(dr.props.expandable, false)
  assert.equal(dr.props.open, false)

  // success with controlled disclosure
  let expanded = false
  let opened = null
  const block = makeResult('read_video', { file_path: '/ws/project/clips/a.mp4' })
  const props = { block, useDisclosure: () => ({ expanded, toggle: () => { expanded = !expanded } }), openFile: p => { opened = p } }
  const render = () => { let out; walk(renderRow('read_video', props), n => { if (n.type === 'DisclosureRow') out = n }); return out }
  dr = render()
  assert.equal(dr.props.expandable, true)
  assert.equal(dr.props.open, false)
  // click path link opens file without toggling
  let link; walk(dr, n => { if (n.props?.className === 'mmtr-fileLink') link = n })
  assert.ok(link)
  let stoppedPropagation = false
  link.props.onClick({ stopPropagation() { stoppedPropagation = true } })
  assert.equal(opened, '/ws/project/clips/a.mp4')
  assert.equal(stoppedPropagation, true)
  assert.equal(expanded, false)
  // toggle open shows OUT body
  dr.props.onToggle()
  dr = render()
  assert.equal(dr.props.open, true)
  assert.match(collectText(dr.children), /<path>/)
})

test('error result shows first error line in error color and disables path-link openFile', async () => {
  const { renderRow } = await setup('en')
  const block = makeResult('read_pdf', { file_path: '/ws/project/missing.pdf' }, { isError: true, content: [{ type: 'text', text: 'File not found: missing.pdf\nsecond line' }] })
  const tree = renderRow('read_pdf', { block, useDisclosure: () => ({ expanded: false, toggle() {} }), openFile: () => { throw new Error('must not open on error') } })
  let root, dr, errSpan, openBtn
  walk(tree, n => {
    if (n.props?.className === 'mmtr-root') root = n
    if (n.type === 'DisclosureRow') dr = n
    if (typeof n.props?.className === 'string' && n.props.className.includes('mmtr-errorSummary')) errSpan = n
    if (n.props?.className === 'mmtr-fileLink') openBtn = n
  })
  assert.equal(root.props['data-state'], 'error')
  assert.equal(openBtn, undefined)
  assert.ok(errSpan)
  assert.equal(collectText(errSpan), 'File not found: missing.pdf')
})
