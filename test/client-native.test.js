import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import { extractMediaPathCandidates, mediaKindForPath } from '../media.js'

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
}

function makeHooks() {
  let refs = [], states = [], effects = [], index = 0
  const React = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity).filter(c => c !== null && c !== undefined) }),
    useRef: init => { const k = index++; if (!(k in refs)) refs[k] = { current: init }; return refs[k] },
    useState: init => { const k = index++; if (!(k in states)) states[k] = init; return [states[k], v => { states[k] = v }] },
    useEffect: fn => { effects[index++] = fn },
    useLayoutEffect: fn => { effects[index++] = fn },
    useSyncExternalStore: (_sub, get) => get(),
  }
  return { React, reset() { index = 0; effects = [] }, effects: () => effects, refs: () => refs }
}

async function setup(docStub, extraSandbox = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const sandbox = { window: { __ModuleLoader__: { load(def) { loadedModule = def } } }, ...(docStub ? { document: docStub } : {}), ...extraSandbox }
  vm.runInNewContext(code, sandbox)
  const hooks = makeHooks()
  const primitiveStub = {
    SettingsFormModel: StubFormModel,
    SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField',
    settingsTextField: field => ({ field }),
  }
  const mod = loadedModule.factory(id => id === 'react' ? hooks.React : primitiveStub)
  const slotsRegistered = []
  const ctx = {
    effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {} },
    get() { return {} },
    locale: { register: () => () => {}, bind: () => key => key },
    slots: { inject: (_slot, fn) => fn(), register: (opts, Component) => { slotsRegistered.push({ opts, Component }); return () => {} } },
    configForms: { get: () => ({ subscribe: () => () => {} }), whileServed: (_ns, mount) => mount() },
  }
  mod.apply(ctx)
  return { mod, slotsRegistered, hooks }
}

test('plugin media button, hidden picker input and custom createDrafts picker are fully removed', async () => {
  const { slotsRegistered } = await setup()
  assert.equal(slotsRegistered.some(s => s.opts.name === 'conversation.input.left'), false, 'no conversation.input.left entry')
  const att = slotsRegistered.find(s => s.opts.name === 'conversation.input.attachments')
  assert.ok(att, 'composer attachments slot registered')
  let createDraftCalls = 0
  const tree = att.Component({
    attachments: [{ kind: 'file', id: 'f1', file: { name: 'clip.mp4', type: 'video/mp4', size: 10 } }],
    uploads: {}, canAcceptDrop: true, onAddFiles() {}, onRemoveAttachment() {}, onRetryFile() {},
    conversation: { createDrafts() { createDraftCalls++ } },
  })
  let pickerBtn = null, fileInput = null
  walk(tree, n => {
    if (n.props && n.props['data-mm-native-picker']) pickerBtn = n
    if (n.type === 'input' && n.props && n.props.type === 'file') fileInput = n
  })
  assert.equal(pickerBtn, null)
  assert.equal(fileInput, null, 'no hidden file input rendered by plugin')
  assert.equal(createDraftCalls, 0)
})

function makeFileInput(initialAccept, initialDisabled = false) {
  const attrs = new Map()
  if (initialAccept !== undefined && initialAccept !== null) attrs.set('accept', initialAccept)
  let disabledFlag = Boolean(initialDisabled)
  if (disabledFlag) attrs.set('disabled', '')
  const changeListeners = new Set()
  return {
    value: '',
    files: [],
    get disabled() { return disabledFlag },
    set disabled(v) { disabledFlag = Boolean(v); if (disabledFlag) attrs.set('disabled', ''); else attrs.delete('disabled') },
    getAttribute: k => attrs.has(k) ? attrs.get(k) : null,
    setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'disabled') disabledFlag = true },
    removeAttribute(k) { attrs.delete(k); if (k === 'disabled') disabledFlag = false },
    addEventListener(t, fn) { if (t === 'change') changeListeners.add(fn) },
    removeEventListener(t, fn) { if (t === 'change') changeListeners.delete(fn) },
    fireChange(event) { for (const fn of Array.from(changeListeners)) fn(event) },
    listenerCount() { return changeListeners.size },
  }
}

test('composer file input accept widened to */* (all files) and restored on cleanup, incl. nested installs', async () => {
  const input = makeFileInput('image/png,image/jpeg,image/webp,image/gif')
  const host = { parentElement: null, querySelectorAll: sel => sel === 'input[type="file"]' ? [input] : [] }
  const rootEl = { parentElement: host }
  const { mod } = await setup()
  const cleanup = mod.mediaInternals.installComposerAcceptWidening(rootEl)
  assert.equal(input.getAttribute('accept'), '*/*', 'accept set to */* for full file support')
  const cleanup2 = mod.mediaInternals.installComposerAcceptWidening(rootEl)
  cleanup2()
  assert.equal(input.getAttribute('accept'), '*/*', 'nested cleanup keeps outer */* widened value')
  cleanup()
  assert.equal(input.getAttribute('accept'), 'image/png,image/jpeg,image/webp,image/gif', 'cleanup restores original accept exactly')
})

test('accept widening falls back to document-level input lookup when no root element is attached yet', async () => {
  const input = makeFileInput('image/png')
  const docStub = { querySelector: sel => sel === 'input[type="file"]' ? input : null, addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [input] }
  const { mod } = await setup(docStub)
  const cleanup = mod.mediaInternals.installComposerAcceptWidening(null)
  assert.equal(input.getAttribute('accept'), '*/*')
  cleanup()
  assert.equal(input.getAttribute('accept'), 'image/png')
})

test('main and subagent inputs made consistent: accept-less disabled subagent input widened to */* and enabled; MutationObserver catches late inputs and React resets; cleanup disconnects/restores', async () => {
  const mainInput = makeFileInput('image/png,image/jpeg')
  const subInput = makeFileInput(undefined, true) // kernel non-continuable subagent: accept=undefined, disabled=true
  const allInputs = [mainInput, subInput]
  let moCb = null
  const moInstances = []
  class FakeMO {
    constructor(cb) { moCb = cb; this.disconnected = false; this.opts = null; moInstances.push(this) }
    observe(target, opts) { this.target = target; this.opts = opts }
    disconnect() { this.disconnected = true }
  }
  const docStub = { body: { id: 'body' }, querySelectorAll: sel => sel === 'input[type="file"]' ? allInputs.slice() : [], querySelector: () => null, addEventListener() {}, removeEventListener() {} }
  const { mod } = await setup(docStub, { MutationObserver: FakeMO, setInterval, clearInterval })
  {
    const cleanup = mod.mediaInternals.installComposerAcceptWidening(null)
    assert.equal(mainInput.getAttribute('accept'), '*/*', 'main input accept */*')
    assert.equal(subInput.getAttribute('accept'), '*/*', 'accept-less subagent input now has */*')
    assert.equal(subInput.disabled, false, 'subagent input disabled cleared')
    assert.equal(mainInput.getAttribute('accept'), subInput.getAttribute('accept'), 'main and subagent accept identical')

    // Late-mounted steering input outside rootEl ancestor chain, seen via document + MutationObserver
    const lateInput = makeFileInput('image/png', true)
    allInputs.push(lateInput)
    moCb([{ type: 'childList' }])
    assert.equal(lateInput.getAttribute('accept'), '*/*', 'late-mounted input widened via MutationObserver')
    assert.equal(lateInput.disabled, false)

    // Kernel React re-render resets accept/disabled -> observer restores
    subInput.setAttribute('accept', 'image/png')
    subInput.setAttribute('disabled', '')
    moCb([{ type: 'attributes', attributeName: 'accept' }])
    assert.equal(subInput.getAttribute('accept'), '*/*', 'React accept reset re-applied to */*')
    assert.equal(subInput.disabled, false, 'React disabled reset cleared again')
    assert.equal(moInstances.length, 1, 'single MutationObserver per installer')

    cleanup()
    assert.equal(moInstances[0].disconnected, true, 'MutationObserver disconnected on cleanup')
    assert.equal(mainInput.getAttribute('accept'), 'image/png,image/jpeg')
    assert.equal(subInput.getAttribute('accept'), null, 'originally absent accept restored to absent')
    assert.equal(subInput.disabled, true, 'originally disabled restored')
    assert.equal(lateInput.getAttribute('accept'), 'image/png')
    assert.equal(lateInput.disabled, true)
  }
})

test('picked non-image/all files bridge straight into native draft flow (createDrafts + addAttachments) bypassing kernel image-only intake, with release rollback', async () => {
  const input = makeFileInput('image/png,image/jpeg', true)
  const docStub = { body: {}, querySelectorAll: () => [input], querySelector: () => null, addEventListener() {}, removeEventListener() {} }
  const draftsMade = [], addedIds = [], released = []
  const conv = {
    createDrafts(sid, files, flag) { draftsMade.push({ sid, files, flag }); return files.map((f, i) => ({ id: 'd' + i + '-' + f.name })) },
    releaseDraftAttachments(d) { released.push(d.length) },
  }
  let acceptAdds = true
  const ia = { addAttachments(ids) { addedIds.push(ids); return acceptAdds } }
  const { mod } = await setup(docStub)
  const cleanup = mod.mediaInternals.installComposerAcceptWidening(null, { sessionId: 'sub-77', conversation: conv, inputActions: ia })
  {
    assert.equal(input.disabled, false)
    const f1 = { name: 'clip.mp4', type: 'video/mp4' }, f2 = { name: 'data.xyz', type: 'application/octet-stream' }
    let prevented = 0, stopped = 0
    input.value = 'C:\\fakepath\\clip.mp4'
    input.files = [f1, f2]
    input.fireChange({ target: input, preventDefault() { prevented++ }, stopPropagation() { stopped++ }, stopImmediatePropagation() {} })
    assert.equal(prevented, 1)
    assert.ok(stopped >= 1, 'propagation stopped so kernel React onChange intakeFiles does not reject file')
    assert.equal(input.value, '', 'input value reset so same file can be re-picked')
    assert.equal(draftsMade.length, 1)
    assert.equal(draftsMade[0].sid, 'sub-77')
    assert.deepEqual(Array.from(draftsMade[0].files, f => f.name), ['clip.mp4', 'data.xyz'])
    assert.deepEqual(Array.from(addedIds[0]), ['d0-clip.mp4', 'd1-data.xyz'])

    // Failed addAttachments releases drafts
    acceptAdds = false
    input.fireChange({ target: input, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} })
    assert.equal(released.length, 1)
    assert.equal(input.listenerCount(), 1)
    cleanup()
    assert.equal(input.listenerCount(), 0, 'change listener removed on cleanup')
  }
})

function makeDropDocument() {
  const cap = new Map(), bub = new Map()
  const push = (map, t, fn) => { if (!map.has(t)) map.set(t, []); map.get(t).push(fn) }
  return {
    querySelector: () => null,
    addEventListener(t, fn, capture) { push(capture ? cap : bub, t, fn) },
    removeEventListener(t, fn, capture) { const arr = (capture ? cap : bub).get(t) || []; const i = arr.indexOf(fn); if (i !== -1) arr.splice(i, 1) },
    counts(t) { return { cap: (cap.get(t) || []).length, bub: (bub.get(t) || []).length } },
    dispatchDrop(ev) {
      ev.defaultPrevented = false
      ev.preventDefault = () => { ev.defaultPrevented = true }
      let stop = false, immStop = false
      ev.stopPropagation = () => { stop = true }
      ev.stopImmediatePropagation = () => { stop = true; immStop = true }
      for (const fn of (cap.get('drop') || []).slice()) { if (immStop) break; fn(ev) }
      if (!stop) for (const fn of (bub.get('drop') || []).slice()) { if (immStop) break; fn(ev) }
      return ev
    },
  }
}

test('拖放视频完全绕开内核 drop：捕获监听先 stopPropagation，内核 bubble drop 收不到事件、拒收 toast 不弹，拖入文件直接出 draft', async () => {
  const fakeDoc = makeDropDocument()
  const kernelToasts = [], kernelGot = []
  fakeDoc.addEventListener('drop', ev => { kernelGot.push(ev); kernelToasts.push('仅支持 PNG、JPG、WebP、GIF 格式的图片') }, false)
  const { mod } = await setup(fakeDoc)
  let addedCount = 0
  const bridgeLocal = mod.mediaInternals.createComposerFileBridge({
    sessionId: 'main-1', preferPathMention: false,
    conversation: { createDrafts: (sid, files) => { globalThis.__dropDrafts = Array.from(files, f => f.name); return files.map((f, i) => ({ id: 'm' + i })) }, releaseDraftAttachments() {} },
    inputActions: { addAttachments: ids => { addedCount++; return true } },
  })
  const clean = mod.mediaInternals.installMediaDropEvents(true, files => bridgeLocal(files), { current: 0 }, () => {}, undefined)
  try {
    assert.equal(fakeDoc.counts('drop').cap, 1, 'our drop listener installed on document capture phase')
    assert.equal(fakeDoc.counts('drop').bub, 1, 'kernel listener sits in bubble phase')
    const dt = { types: ['Files'], files: [{ name: 'drop.mp4', type: 'video/mp4' }], items: [] }
    const ev = fakeDoc.dispatchDrop({ dataTransfer: dt, target: {} })
    assert.equal(ev.defaultPrevented, true)
    assert.equal(kernelGot.length, 0, 'kernel bubble drop listener never received event')
    assert.equal(kernelToasts.length, 0, 'no image-only rejection toast appeared')
    assert.deepEqual(Array.from(globalThis.__dropDrafts || []), ['drop.mp4'])
    assert.equal(addedCount, 1)
    delete globalThis.__dropDrafts
  } finally { clean() }
  assert.equal(fakeDoc.counts('drop').cap, 0, 'capture listener removed on cleanup')
})

test('子代理主路径=路径提及回退：选/拖文件不调用上传 createDrafts，插入 @"绝对路径" 文本可被 host autoScan 真实提取器识别，视觉卡回调携带本地 File', async () => {
  const { mod } = await setup()
  let draft = ''
  const created = []
  const visual = []
  const bridge = mod.mediaInternals.createComposerFileBridge({
    sessionId: 'sub-9', preferPathMention: true,
    conversation: { createDrafts: (...a) => { created.push(a); return [{ id: 'x' }] } },
    inputActions: { addAttachments: () => { throw new Error('no upload in subagent') }, setDraft: t => { draft = t } },
    getDraft: () => draft,
    onPathMentionAdded: (items) => { for (const it of items) visual.push(it) },
  })
  const files = [
    { name: 'demo.mp4', type: 'video/mp4', path: 'C:/work/my clips/demo.mp4' },
    { name: 'doc.pdf', type: 'application/pdf', path: '/home/u/docs/spec.pdf' },
  ]
  assert.equal(bridge(files), true)
  assert.equal(created.length, 0, 'subagent path mention never calls upload createDrafts')
  assert.equal(draft, '@"C:/work/my clips/demo.mp4" @"/home/u/docs/spec.pdf"')
  // Real host autoScan path extractor recognizes every inserted mention and maps media kinds
  const extracted = extractMediaPathCandidates(draft)
  assert.deepEqual(Array.from(extracted), ['C:/work/my clips/demo.mp4', '/home/u/docs/spec.pdf'], 'host extractMediaPathCandidates extracts both paths verbatim (spaces included)')
  assert.equal(mediaKindForPath(extracted[0])?.kind, 'video')
  assert.equal(mediaKindForPath(extracted[1])?.kind, 'pdf')
  assert.equal(visual.length, 2, 'visual card callback got both local File items')
  assert.equal(visual[0].file.name, 'demo.mp4')
})

test('上传失败回退路径提及（addAttachments 失败或 createDrafts 抛错），主会话上传成功仍走原生 draft 且不插路径文本', async () => {
  const { mod } = await setup()
  // A) upload failure: createDrafts returns drafts, addAttachments returns false -> release + path mention
  let draft = '前缀'
  const released = []
  const bridgeFail = mod.mediaInternals.createComposerFileBridge({
    sessionId: 'sess-main', preferPathMention: false,
    conversation: { createDrafts: () => [{ id: 'bad1' }], releaseDraftAttachments: d => released.push(d.length) },
    inputActions: { addAttachments: () => false, setDraft: t => { draft = t } },
    getDraft: () => draft,
  })
  assert.equal(bridgeFail([{ name: 'a.mp3', type: 'audio/mpeg', path: '/ws/a.mp3' }]), true)
  assert.deepEqual(released, [1], 'failed draft released before fallback')
  assert.equal(draft, '前缀 @"/ws/a.mp3"')
  assert.deepEqual(Array.from(extractMediaPathCandidates(draft)), ['/ws/a.mp3'])

  // B) createDrafts throws -> also falls back cleanly
  let draft2 = ''
  const bridgeThrow = mod.mediaInternals.createComposerFileBridge({
    sessionId: 'sub-x', preferPathMention: true,
    conversation: { createDrafts: () => { throw new Error('subagent/attachment-invalid') } },
    inputActions: { addAttachments: () => true, setDraft: t => { draft2 = t } },
    getDraft: () => draft2,
  })
  assert.equal(bridgeThrow([{ name: 'b.wav', path: 'D:/media/b.wav' }]), true)
  assert.deepEqual(Array.from(extractMediaPathCandidates(draft2)), ['D:/media/b.wav'])

  // C) main session upload works -> createDrafts + addAttachments succeeds, no path mention text
  let mainDraft = ''
  const puts = []
  const bridgeMain = mod.mediaInternals.createComposerFileBridge({
    sessionId: 'main-ok', preferPathMention: false,
    conversation: { createDrafts: (sid, files, ui) => { puts.push({ sid, n: files.length, ui }); return [{ id: 'd0' }, { id: 'd1' }] } },
    inputActions: { addAttachments: ids => { puts.push(Array.from(ids)); return true }, setDraft: t => { mainDraft = t } },
    getDraft: () => mainDraft,
  })
  assert.equal(bridgeMain([{ name: 'm.mp4', type: 'video/mp4', path: '/ws/m.mp4' }]), true)
  assert.equal(mainDraft, '', 'successful main upload inserts no path fallback text')
  assert.equal(puts.length, 2)
  assert.deepEqual(Array.from(puts[1]), ['d0', 'd1'])
})


test('超大视频先经宿主压缩再原生上传：69MB 4K 视频变为 40MiB 内 mp4 后进入 createDrafts + addAttachments', async () => {
  class FakeFile {
    constructor(parts, name, init) {
      this.parts = parts; this.name = name; this.type = (init && init.type) || ''; this.lastModified = (init && init.lastModified) || 0
      this.size = parts.reduce((sum, part) => sum + (part && part.size || 0), 0)
    }
  }
  const calls = []
  const fetchStub = async (url, init) => {
    calls.push({ url, init })
    if (url === '/api/dsh-multimodal-support/bridge/media-limits') return { ok: true, json: async () => ({ ok: true, maxVideoBytes: 40 * 1024 * 1024, maxTotalMediaBytes: 80 * 1024 * 1024 }) }
    if (url === '/api/dsh-multimodal-support/bridge/compress-video') return { ok: true, status: 200, headers: { get: () => 'video/mp4' }, blob: async () => ({ size: 1024, type: 'video/mp4' }) }
    throw new Error('unexpected fetch ' + url)
  }
  const { mod } = await setup(undefined, { fetch: fetchStub, File: FakeFile })
  let draft = ''
  const created = [], added = [], started = [], ended = []
  const bridge = mod.mediaInternals.createComposerFileBridge({
    sessionId: 'main-big', preferPathMention: false,
    conversation: { createDrafts: (sid, files) => { created.push(...Array.from(files)); return Array.from(files).map((f, i) => ({ id: 'd' + i })) } },
    inputActions: { addAttachments: ids => { added.push(...Array.from(ids)); return true }, setDraft: t => { draft = t } },
    getDraft: () => draft,
    onCompressStart: f => started.push(f.name), onCompressEnd: f => ended.push(f.name),
  })
  const big = { name: 'VID_big.mp4', type: 'video/mp4', size: 69 * 1024 * 1024, path: 'C:/videos/VID_big.mp4', lastModified: 123 }
  assert.equal(bridge([big]), true, 'intake callback handled synchronously')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(calls.length, 2)
  assert.equal(calls[0].url, '/api/dsh-multimodal-support/bridge/media-limits')
  assert.equal(calls[1].url, '/api/dsh-multimodal-support/bridge/compress-video')
  const reqBody = JSON.parse(calls[1].init.body)
  assert.equal(reqBody.path, 'C:/videos/VID_big.mp4')
  assert.ok(reqBody.maxBytes < 40 * 1024 * 1024 && reqBody.maxBytes > 30 * 1024 * 1024, 'per-file cap below 40MiB: ' + reqBody.maxBytes)
  assert.equal(created.length, 1)
  assert.equal(created[0].name, 'VID_big.mp4')
  assert.equal(created[0].type, 'video/mp4')
  assert.equal(created[0].size, 1024, 'native upload receives compressed bytes, not original 69MB file')
  assert.ok(created[0] instanceof FakeFile)
  assert.deepEqual(added, ['d0'])
  assert.equal(draft, '', 'no path mention fallback when compressed native upload succeeds')
  assert.deepEqual(started, ['VID_big.mp4'])
  assert.deepEqual(ended, ['VID_big.mp4'])
})

test('未超限视频直接原生上传；压缩失败时仍原生上传原文件而非退化为路径提及', async () => {
  class FakeFile { constructor(parts, name, init) { this.parts = parts; this.name = name; this.type = (init && init.type) || ''; this.size = parts.reduce((sum, p) => sum + (p && p.size || 0), 0) } }
  let compressCalls = 0
  const fetchStub = async url => {
    if (url === '/api/dsh-multimodal-support/bridge/media-limits') return { ok: true, json: async () => ({ ok: true, maxVideoBytes: 40 * 1024 * 1024, maxTotalMediaBytes: 80 * 1024 * 1024 }) }
    if (url === '/api/dsh-multimodal-support/bridge/compress-video') { compressCalls++; return { ok: false, status: 500 } }
    throw new Error('unexpected fetch ' + url)
  }
  const { mod } = await setup(undefined, { fetch: fetchStub, File: FakeFile })
  const make = () => {
    const created = []; let draft = ''
    const bridge = mod.mediaInternals.createComposerFileBridge({
      sessionId: 'main', preferPathMention: false,
      conversation: { createDrafts: (sid, files) => { created.push(...Array.from(files)); return Array.from(files).map((f, i) => ({ id: 'd' + i })) } },
      inputActions: { addAttachments: () => true, setDraft: t => { draft = t } }, getDraft: () => draft,
    })
    return { bridge, created, getDraft: () => draft }
  }
  const small = { name: 'small.mp4', type: 'video/mp4', size: 5 * 1024 * 1024, path: 'C:/videos/small.mp4' }
  const a = make(); a.bridge([small]); await new Promise(resolve => setTimeout(resolve, 25))
  assert.equal(a.created.length, 1); assert.equal(a.created[0], small, 'small video uploaded untouched'); assert.equal(compressCalls, 0)
  const big = { name: 'huge.mp4', type: 'video/mp4', size: 207 * 1024 * 1024, path: 'C:/videos/huge.mp4' }
  const b = make(); b.bridge([big]); await new Promise(resolve => setTimeout(resolve, 25))
  assert.equal(compressCalls, 1)
  assert.equal(b.created.length, 1); assert.equal(b.created[0], big, 'compression failure still uploads the original natively')
  assert.equal(b.getDraft(), '', 'no path mention fallback for main-session native upload')
})

test('默认大小无限制时超大视频直接原生上传，不调用压缩路由也不走路径提及', async () => {
  let compressCalls = 0
  const fetchStub = async url => {
    if (url === '/api/dsh-multimodal-support/bridge/media-limits') return { ok: true, json: async () => ({ ok: true, maxVideoBytes: null, maxTotalMediaBytes: null, maxVideoDurationSeconds: 600 }) }
    if (url === '/api/dsh-multimodal-support/bridge/compress-video') { compressCalls++; return { ok: false, status: 500 } }
    throw new Error('unexpected fetch ' + url)
  }
  const { mod } = await setup(undefined, { fetch: fetchStub })
  const created = []; let draft = ''
  const bridge = mod.mediaInternals.createComposerFileBridge({
    sessionId: 'main-unlimited', preferPathMention: false,
    conversation: { createDrafts: (sid, files) => { created.push(...Array.from(files)); return Array.from(files).map((f, i) => ({ id: 'd' + i })) } },
    inputActions: { addAttachments: () => true, setDraft: t => { draft = t } }, getDraft: () => draft,
  })
  const big = { name: 'VID_big.mp4', type: 'video/mp4', size: 207 * 1024 * 1024, path: 'C:/videos/VID_big.mp4' }
  assert.equal(bridge([big]), true)
  await new Promise(resolve => setTimeout(resolve, 25))
  assert.equal(compressCalls, 0, 'unlimited default skips compression')
  assert.equal(created.length, 1); assert.equal(created[0], big, 'original file uploaded natively')
  assert.equal(draft, '', 'no path mention fallback')
})
