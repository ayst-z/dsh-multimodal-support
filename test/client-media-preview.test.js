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

// Minimal hook-capable React double + host-tree renderer with effect cleanup and flush().
function createMiniReact() {
  const instances = new Map()
  let current = null, cursor = 0, dirty = true, pending = []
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
      async flush(rounds = 10) {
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
  return { ReactStub, mount }
}

function walkAll(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return
  visit(node)
  for (const c of node.children || []) walkAll(c, visit)
  if (node.props && node.props.collapsedContent) {
    const cc = node.props.collapsedContent
    if (Array.isArray(cc)) cc.forEach(x => walkAll(x, visit))
    else walkAll(cc, visit)
  }
}
function findAll(tree, pred) { const out = []; walkAll(tree, n => { if (pred(n)) out.push(n) }); return out }
function findOne(tree, pred) { return findAll(tree, pred)[0] }
function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(textOf).join('')
  return (node.children || []).map(textOf).join('')
}

function makeFakeBrowser(opts = {}) {
  const videos = [], canvases = [], createdUrls = [], revokedUrls = []
  const docListeners = new Map()
  let dataSeq = 0
  function makeVideo() {
    const listeners = new Map()
    let currentTime = 0, src = ''
    const v = {
      tag: 'video', duration: opts.duration ?? 20, videoWidth: 640, videoHeight: 360,
      preload: '', muted: false, playsInline: false, readyState: 1, seeks: [],
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn) },
      removeEventListener(t, fn) { if (listeners.has(t)) listeners.get(t).delete(fn) },
      emit(t) { for (const fn of [...(listeners.get(t) || [])]) fn({ type: t }) },
      setAttribute() {}, removeAttribute() {}, pause() {}, load() {},
    }
    Object.defineProperty(v, 'currentTime', {
      get: () => currentTime,
      set(val) {
        currentTime = val; v.seeks.push(val)
        if (opts.mode !== 'stall') queueMicrotask(() => v.emit('seeked'))
      },
    })
    Object.defineProperty(v, 'src', {
      get: () => src,
      set(val) {
        src = val
        if (!val) return
        queueMicrotask(() => {
          if (opts.mode === 'video-error') { v.emit('error'); return }
          v.emit('loadedmetadata'); v.emit('loadeddata')
        })
      },
    })
    return v
  }
  const doc = {
    documentElement: { tag: 'html' }, body: { tag: 'body' }, modalOpen: false,
    createElement(tag) {
      if (tag === 'video') { const v = makeVideo(); videos.push(v); return v }
      if (tag === 'canvas') {
        const c = { width: 0, height: 0, drawCalls: [], getContext: () => ({ drawImage(...args) { c.drawCalls.push(args) } }), toDataURL: () => 'data:image/jpeg;mock-' + (++dataSeq) }
        canvases.push(c); return c
      }
      return { tag }
    },
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn) },
    removeEventListener(t, fn) { if (docListeners.has(t)) docListeners.get(t).delete(fn) },
    querySelector() { return doc.modalOpen ? { role: 'dialog' } : null },
  }
  const URLApi = {
    createObjectURL() { const u = 'blob:mock-' + (createdUrls.length + 1); createdUrls.push(u); return u },
    revokeObjectURL(u) { revokedUrls.push(u) },
  }
  const decodeCalls = []
  class FakeAudioContext {
    constructor() { this.closed = false; decodeCalls.push(this) }
    decodeAudioData() {
      const samples = new Float32Array(4800)
      for (let i = 0; i < samples.length; i++) samples[i] = (i % 100) / 100
      return Promise.resolve({ getChannelData: () => samples })
    }
    close() { this.closed = true; return Promise.resolve() }
  }
  return { doc, URLApi, videos, canvases, createdUrls, revokedUrls, docListeners, FakeAudioContext, decodeCalls, dataSeq: () => dataSeq }
}

async function setup(opts = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const fb = opts.fb || makeFakeBrowser(opts.videoOpts || {})
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } }, innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
    document: fb.doc, URL: fb.URLApi, AudioContext: fb.FakeAudioContext,
    fetch: opts.fetchImpl || (async () => { throw new Error('unexpected fetch') }),
    setTimeout, clearTimeout, setInterval, clearInterval,
    File: opts.FileClass || class FakeFile { constructor(parts, name, init) { this.parts = parts; this.name = name; this.type = (init && init.type) || ''; this.size = parts.reduce((n, p) => n + (p && typeof p.size === 'number' ? p.size : 0), 0) } },
  }
  vm.runInNewContext(code, sandbox)
  const mini = createMiniReact()
  const primitiveStub = {
    SettingsFormModel: StubFormModel, SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField', settingsTextField: f => ({ field: f }),
    DisclosureRow: 'DisclosureRow', TextShimmer: 'TextShimmer', InspectButton: 'InspectButton', IconBrowseOutlineRegular: 'IconBrowseOutlineRegular',
    ImageLightbox: 'ImageLightbox', Tooltip: 'Tooltip', FileTypeIcon: 'FileTypeIcon',
    fileExtension: p => { const b = String(p || ''); const d = b.lastIndexOf('.'); return d > 0 ? b.slice(d + 1) : '' },
    fileSizeText: b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB',
    IconCloseFillRegular: 'IconCloseFillRegular', IconRefreshOutlineRegular: 'IconRefreshOutlineRegular', IconWarningOutlineRegular: 'IconWarningOutlineRegular',
    IconChevronLeftOutlineRegular: 'IconChevronLeftOutlineRegular', IconChevronRightOutlineRegular: 'IconChevronRightOutlineRegular',
  }
  const mod = loadedModule.factory(id => id === 'react' ? mini.ReactStub : primitiveStub)
  const slotsRegistered = []
  const dicts = new Map()
  const locale = opts.locale || 'en'
  const ctx = {
    effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {} },
    get(name) { return opts.services && opts.services[name] },
    locale: {
      register(ns, langs) { for (const [l, d] of Object.entries(langs)) dicts.set(ns + ':' + l, d); return () => {} },
      bind: ns => (key, params) => {
        const raw = dicts.get(ns + ':' + locale)?.[key] ?? dicts.get(ns + ':en')?.[key] ?? key
        return typeof raw === 'string' && params ? raw.replace(/\{name\}/g, String(params.name ?? '')) : raw
      },
    },
    slots: { inject: (_name, fn) => fn(), register: (o, C) => { slotsRegistered.push({ slotName: o.name, opts: o, Component: C }); return () => {} } },
    configForms: { get: () => ({ subscribe: () => () => {}, getSnapshot: () => ({ status: 'ready', value: {}, user: {}, writable: true, revision: 1 }) }), whileServed: (_ns, fn) => fn() },
  }
  mod.apply(ctx)
  const attEntry = slotsRegistered.find(s => s.slotName === 'conversation.input.attachments')
  function mountAttachments(ownerProps) {
    const injected = attEntry.opts.inject ? attEntry.opts.inject('session-1') : {}
    const props = { attachments: [], canAcceptDrop: true, uploads: {}, onAddFiles() {}, onRemoveAttachment() {}, onRetryFile() {}, uploadFailureText: r => 'Refused: ' + r, ...injected, ...ownerProps }
    const m = mini.mount(attEntry.Component, props)
    return m
  }
  return { mod, slotsRegistered, fb, mini, mountAttachments, attEntry }
}

function textArgs(fields) {
  return { complete: k => Object.prototype.hasOwnProperty.call(fields, k), text: k => fields[k] }
}
function envelopeText(kind, absPath, bytes, mime) {
  const nl = '\n'
  const env = ['<path>' + absPath + '</path>', '<type>' + kind + '</type>', '<content>', mime + ' ' + (kind === 'pdf' ? 'PDF document' : kind) + ', ' + bytes + ' bytes, 5.0 s', '</content>'].join(nl)
  return env + nl + '[dsh-multimodal-support:media-tool] ' + JSON.stringify({ kind, path: absPath, name: absPath.split('/').pop(), bytes })
}
function makeToolResult(toolName, argsObj, text, extra = {}) {
  return {
    kind: 'tool-result', callId: 'c1', name: toolName, args: textArgs(argsObj),
    call: { name: toolName, argsRaw: JSON.stringify(argsObj) },
    content: [{ type: 'text', text }], isError: false, subCalls: [], ...extra,
  }
}

test('attachments slot registered at priority -10 on conversation.input.attachments with fileDrag adapter', async () => {
  const customFile = { name: 'from-drag.png' }
  const s = await setup({ services: { fileDrag: { read: dt => dt && dt.wantsFile ? customFile : undefined } } })
  const e = s.attEntry
  assert.ok(e, 'registered conversation.input.attachments')
  assert.equal(e.opts.name, 'conversation.input.attachments')
  assert.equal(e.opts.priority, -10)
  assert.equal(e.opts.locale, 'conversation')
  assert.equal(typeof e.Component, 'function')
  const face = e.opts.inject()
  assert.equal(face.readFileDrag({ wantsFile: true }), customFile)
  assert.equal(face.readFileDrag({}), undefined)
  assert.equal(JSON.stringify([...s.mod.inject]), '["slots","locale","configForms"]')
})

test('composer video file gets 64px first-frame thumbnail card, progress, remove, cache hit and URL revoke', async () => {
  const s = await setup()
  const file = { name: 'demo.mp4', type: 'video/mp4', size: 4096, lastModified: 1000 }
  const att = { kind: 'file', id: 'd1', file }
  const removed = []
  const props = {
    attachments: [att], uploads: { d1: { status: 'uploading', loaded: 25, total: 100 } },
    onRemoveAttachment: id => removed.push(id), onRetryFile() {},
  }
  const m = s.mountAttachments(props)
  await m.flush(8)
  const tree = m.tree()
  const card = findOne(tree, n => n.props && n.props['data-mm-media'] === 'video')
  assert.ok(card, 'video media card rendered')
  assert.equal(card.props['data-thumb-ready'], '1')
  const img = findOne(card, n => n.type === 'img')
  assert.ok(img && img.props.src.startsWith('data:image/jpeg;mock-'), 'thumbnail data URL painted')
  const bar = findOne(card, n => typeof n.props?.className === 'string' && n.props.className.includes('mmatt-progressBar'))
  assert.equal(bar.props.style.width, '25%')
  assert.equal(s.fb.videos[0].preload, 'metadata')
  assert.equal(s.fb.videos[0].muted, true)
  assert.equal(s.fb.videos[0].seeks.length, 1)
  assert.ok(Math.abs(s.fb.videos[0].seeks[0] - 1) < 1e-6, 'seeks at min(1s, 10% duration) = 1s')
  assert.deepEqual(Array.from(s.fb.revokedUrls), ['blob:mock-1'])
  // Remove button invokes onRemoveAttachment(id).
  const rm = findOne(card, n => n.type === 'button' && typeof n.props?.className === 'string' && n.props.className.includes('mmatt-remove'))
  assert.ok(rm)
  rm.props.onClick({ stopPropagation() {} })
  assert.equal(JSON.stringify(removed), '["d1"]')
  m.unmount()
  // Cache hit: second mount with same name+size+lastModified renders thumbnail with zero new decodes.
  const videosBefore = s.fb.videos.length
  const m2 = s.mountAttachments(props)
  const tree2 = m2.tree()
  const card2 = findOne(tree2, n => n.props && n.props['data-mm-media'] === 'video')
  assert.equal(card2.props['data-thumb-ready'], '1', 'served synchronously from bounded cache')
  assert.equal(s.fb.videos.length, videosBefore, 'no extra <video> decode on cache hit')
  m2.unmount()
})

test('bounded cache evicts oldest past 64 entries and serializes multiple video decodes', async () => {
  const s = await setup()
  const c = s.mod.mediaInternals.createBoundedCache(64)
  for (let i = 0; i < 70; i++) c.set('k' + i, 'v' + i)
  assert.equal(c.size, 64)
  assert.equal(c.get('k0'), undefined)
  assert.equal(c.get('k69'), 'v69')
  // Serialize: mount 2 distinct videos with stalled seeks -> only 1 decoder video created up front.
  const fb2 = makeFakeBrowser({ mode: 'stall', duration: 12 })
  const s2 = await setup({ fb: fb2 })
  const a1 = { kind: 'file', id: 'v1', file: { name: 'a.mp4', type: 'video/mp4', size: 10, lastModified: 1 } }
  const a2 = { kind: 'file', id: 'v2', file: { name: 'b.mp4', type: 'video/mp4', size: 11, lastModified: 2 } }
  const m = s2.mountAttachments({ attachments: [a1, a2] })
  await m.flush(6)
  assert.equal(fb2.videos.length, 1, 'only one offscreen video decode active at a time')
  // Unmounting both revokes the active object URL exactly once and cancels the queued job.
  m.unmount()
  assert.deepEqual(Array.from(fb2.revokedUrls), ['blob:mock-1'])
  assert.equal(fb2.createdUrls.length, 1, 'cancelled queued video never creates an object URL')
})

test('video decode failure falls back to official file icon card; PDF and generic files stay file cards', async () => {
  const s = await setup({ videoOpts: { mode: 'video-error' } })
  const vid = { kind: 'file', id: 'v1', file: { name: 'broken.mp4', type: 'video/mp4', size: 99, lastModified: 1 } }
  const pdf = { kind: 'file', id: 'p1', file: { name: 'doc.pdf', type: 'application/pdf', size: 2048, lastModified: 2 } }
  const m = s.mountAttachments({ attachments: [vid, pdf] })
  await m.flush(8)
  const fallbackWrap = findOne(m.tree(), n => n.props && n.props['data-mm-media'] === 'video-fallback')
  assert.ok(fallbackWrap, 'failed video falls back to FileCard')
  assert.ok(findOne(fallbackWrap, n => n.props && n.props['data-mm-file-card'] === '1'))
  const pdfCards = findAll(m.tree(), n => n.props && n.props['data-mm-file-card'] === '1')
  assert.equal(pdfCards.length, 2, 'video fallback + PDF both use 240px file icon card')
  assert.deepEqual(Array.from(s.fb.revokedUrls), ['blob:mock-1'])
})

test('audio waveform decodes only <=5 MiB files and falls back to deterministic bars without decoding 40MB audio', async () => {
  const s = await setup()
  const mi = s.mod.mediaInternals
  let reads = 0
  const bigFile = { name: 'big.mp3', type: 'audio/mpeg', size: 40 * 1024 * 1024, lastModified: 9, arrayBuffer: async () => { reads++; return new ArrayBuffer(8) } }
  const bigPeaks = await mi.computeComposerAudioPeaks(bigFile)
  assert.equal(bigPeaks, undefined)
  assert.equal(reads, 0, 'arrayBuffer never called for >5 MiB audio')
  assert.equal(s.fb.decodeCalls.length, 0, 'decodeAudioData never called for 40MB MP3')
  const smallFile = { name: 'ok.wav', type: 'audio/wav', size: 1024 * 1024, lastModified: 3, arrayBuffer: async () => { reads++; return new ArrayBuffer(1024) } }
  const smallPeaks = await mi.computeComposerAudioPeaks(smallFile)
  assert.equal(smallPeaks.length, 28)
  assert.ok(Math.max(...Array.from(smallPeaks)) > 0.99)
  assert.ok(s.fb.decodeCalls.every(ctx => ctx.closed), 'AudioContext closed after decode')
  const readsBeforeCard = reads
  const att = { kind: 'file', id: 'a1', file: bigFile }
  const m = s.mountAttachments({ attachments: [att] })
  await m.flush(4)
  const card = findOne(m.tree(), n => n.props && n.props['data-mm-media'] === 'audio')
  assert.ok(card)
  const svg = findOne(card, n => n.type === 'svg' && n.props['data-wave-bars'] !== undefined)
  assert.equal(svg.props['data-wave-bars'], 28)
  assert.equal(svg.props['data-wave-mode'], 'simplified')
  assert.equal(reads, readsBeforeCard, 'rendering 40MB audio card never reads or decodes full bytes')
})

test('upload failure retry button retries and Host refusal shows Tooltip without retry', async () => {
  const s = await setup()
  const file = { name: 'fail.mov', type: 'video/quicktime', size: 500, lastModified: 5 }
  const att = { kind: 'file', id: 'r1', file }
  const retried = []
  const base = { attachments: [att], onRetryFile: id => retried.push(id), onRemoveAttachment() {} }
  // Note: cache may already have thumb for different name; use fresh name so extraction runs cleanly.
  const m = s.mountAttachments({ ...base, uploads: { r1: { status: 'error', message: 'net' } } })
  await m.flush(8)
  const retryBtn = findOne(m.tree(), n => n.type === 'button' && n.props['aria-label'] && n.props['aria-label'].includes('Retry'))
  assert.ok(retryBtn, 'retry button rendered on failed upload')
  retryBtn.props.onClick()
  assert.equal(JSON.stringify(retried), '["r1"]')
  m.unmount()
  const m2 = s.mountAttachments({ ...base, attachments: [{ ...att, file: { ...file, name: 'refused.mov' } }], uploads: { r1: { status: 'error', reason: 'tooLarge' } } })
  await m2.flush(8)
  const tip = findOne(m2.tree(), n => n.type === 'Tooltip')
  assert.ok(tip)
  assert.equal(tip.props.label, 'Refused: tooLarge')
  assert.equal(tip.props.openOnClick, true)
  const layer = findOne(tip, n => n.type === 'button' && n.props.className === 'mmatt-failedLayer')
  layer.props.onClick({ stopPropagation() {} })
  assert.equal(retried.length, 1, 'Host refusal does not trigger retry')
})

test('document drop events show DropOverlay, accept drops via onAddFiles and clean up listeners on unmount', async () => {
  const s = await setup()
  const added = []
  const m = s.mountAttachments({ onAddFiles: files => added.push(Array.from(files)) })
  await m.flush(2)
  assert.ok((s.fb.docListeners.get('dragenter') || new Set()).size >= 1)
  const dt = { types: ['Files'], files: [{ name: 'drop.mp4', type: 'video/mp4' }], items: [] }
  const fire = (type, extra = {}) => {
    const ev = Object.assign({ type, dataTransfer: dt, target: {}, preventDefault() { ev.defaultPrevented = true }, defaultPrevented: false, clientX: 400, clientY: 300 }, extra)
    for (const fn of [...(s.fb.docListeners.get(type) || [])]) fn(ev)
  }
  fire('dragenter')
  await m.flush(3)
  assert.ok(findOne(m.tree(), n => n.props && n.props['data-drop-overlay'] === 'active'), 'DropOverlay shown during drag')
  fire('drop')
  await m.flush(3)
  assert.equal(added.length, 1)
  assert.equal(added[0][0].name, 'drop.mp4')
  assert.equal(findOne(m.tree(), n => n.props && n.props['data-drop-overlay']), undefined, 'overlay cleared after drop')
  m.unmount()
  assert.equal((s.fb.docListeners.get('dragenter') || new Set()).size, 0)
  assert.equal((s.fb.docListeners.get('drop') || new Set()).size, 0)
})

test('image attachments keep official thumbnail behavior and open ImageLightbox', async () => {
  const s = await setup()
  const att = { kind: 'image', id: 'img1', file: { name: 'pic.png' }, previewUrl: 'blob:preview-img1' }
  const m = s.mountAttachments({ attachments: [att] })
  await m.flush(2)
  const thumbBtn = findOne(m.tree(), n => n.props && n.props['data-image-state'] === 'ready')
  assert.ok(thumbBtn)
  thumbBtn.props.onClick()
  await m.flush(3)
  const lb = findOne(m.tree(), n => n.type === 'ImageLightbox')
  assert.ok(lb)
  assert.equal(lb.props.src, 'blob:preview-img1')
  assert.equal(typeof lb.props.onClose, 'function')
  lb.props.onClose()
  await m.flush(3)
  assert.equal(findOne(m.tree(), n => n.type === 'ImageLightbox'), undefined)
})

test('mediaRowModel resolves absolute path from marker then <path> when block.meta is missing', async () => {
  const s = await setup()
  const tv = s.slotsRegistered.find(x => x.slotName === 'tool.call.toolview' && x.opts.key === 'read_video')
  const abs = '/ws/project/clips/real.mp4'
  const block = makeToolResult('read_video', { file_path: 'clips/alias.mp4' }, envelopeText('video', abs, 2048, 'video/mp4'))
  let opened = null
  const rowProps = {
    toolName: 'read_video', block, useDisclosure: () => ({ expanded: true, toggle() {} }),
    openFile: p => { opened = p }, cwd: '/ws/project', home: '/home/dev',
  }
  const tree = tv.Component(rowProps)
  const link = findOne(tree, n => n.props && n.props.className === 'mmtr-fileLink')
  assert.ok(link)
  link.props.onClick({ stopPropagation() {} })
  assert.equal(opened, abs, 'marker path wins over relative arg path')
  const pv = findOne(tree, n => n.props && n.props.media && n.props.media.kind === 'video')
  assert.ok(pv, 'expanded MediaToolRow renders MediaToolPreview vnode')
  assert.equal(pv.props.media.path, abs)
  assert.equal(pv.props.media.bytes, 2048)
  // Tag-only fallback (<path> with no marker) also resolves absolute path.
  const tagOnly = makeToolResult('read_video', { file_path: 'other.mp4' }, '<path>/ws/project/other.mp4</path>\nraw text')
  const tree2 = tv.Component({ ...rowProps, block: tagOnly })
  const pv2 = findOne(tree2, n => n.props && n.props.media && n.props.media.kind === 'video')
  assert.equal(pv2.props.media.path, '/ws/project/other.mp4')
})

test('tool video preview renders 9-frame grid plus non-autoplay <video> and supports live URL builder swap', async () => {
  const fb = makeFakeBrowser({ duration: 90 })
  const fetchUrls = []
  const s = await setup({ fb, fetchImpl: async url => { fetchUrls.push(url); return { ok: true, arrayBuffer: async () => new ArrayBuffer(512) } } })
  const mi = s.mod.mediaInternals
  const abs = '/ws/project/movie clip.mp4'
  assert.equal(s.mod.mediaFileUrl(abs), '/api/file?path=' + encodeURIComponent(abs))
  const previewVNode = { kind: 'video', path: abs, name: 'movie clip.mp4', bytes: 123456, mime: 'video/mp4' }
  const opened = []
  const props = { media: previewVNode, openFile: p => opened.push(p), t: k => ({ frameStrip: 'Sampled video frames' }[k] || k) }
  // Mount the registered toolview's child preview component type directly.
  const tv = s.slotsRegistered.find(x => x.slotName === 'tool.call.toolview' && x.opts.key === 'read_video')
  const block = makeToolResult('read_video', { file_path: abs }, envelopeText('video', abs, 123456, 'video/mp4'))
  const rowTree = tv.Component({ toolName: 'read_video', block, useDisclosure: () => ({ expanded: true, toggle() {} }), openFile: p => opened.push(p) })
  const previewEl = findOne(rowTree, n => n.props && n.props.media && n.props.media.kind === 'video')
  assert.ok(previewEl, 'MediaToolPreview element present inside expanded MediaToolRow')
  const m = s.mini.mount(previewEl.type, previewEl.props)
  await m.flush(12)
  const tree = m.tree()
  const vid = findOne(tree, n => n.type === 'video' && n.props && n.props.className === 'mmtv-video')
  assert.ok(vid)
  assert.equal(vid.props.controls, true)
  assert.equal(vid.props.muted, true)
  assert.equal(vid.props.preload, 'metadata')
  assert.equal(vid.props.autoPlay, undefined, 'autoplay must never be enabled')
  assert.equal(vid.props.src, '/api/file?path=' + encodeURIComponent(abs))
  const grid = findOne(tree, n => n.props && n.props['data-frame-count'])
  assert.ok(grid, '3x3 frame grid rendered')
  assert.equal(grid.props['data-frame-count'], 9)
  const cells = findAll(grid, n => n.type === 'img' && n.props.className === 'mmtv-cell')
  assert.equal(cells.length, 9)
  assert.equal(cells[0].props.src !== cells[8].props.src, true)
  // Offscreen grid sampler is fb.videos[0]; verify 9 distinct ascending seek times.
  const gridSampler = fb.videos[0]
  assert.equal(gridSampler.seeks.length, 9)
  assert.ok(gridSampler.seeks.every((v, i) => v > 0 && v < 90 && (i === 0 || v > gridSampler.seeks[i - 1])))
  // Swap URL builder (future tokenized Range route seam) and confirm live <video src> follows.
  s.mod.mediaFileUrl.builder = p => '/api/token-range?src=' + encodeURIComponent(p)
  m.update(previewEl.props)
  await m.flush(4)
  const vid2 = findOne(m.tree(), n => n.type === 'video' && n.props && n.props.className === 'mmtv-video')
  assert.equal(vid2.props.src, '/api/token-range?src=' + encodeURIComponent(abs))
  s.mod.mediaFileUrl.reset()
  // Simulate inline <video> decode failure -> fallback UI with path link (never white screen).
  vid2.props.onError()
  await m.flush(4)
  const fbNode = findOne(m.tree(), n => n.props && n.props['data-media-preview'] === 'fallback')
  assert.ok(fbNode)
  const link = findOne(fbNode, n => n.type === 'button')
  link.props.onClick({ stopPropagation() {} })
  assert.equal(opened[opened.length - 1], abs)
  m.unmount()
  void props
})

test('tool audio preview renders <audio controls> + small-file waveform and simplified bars without fetching 40MB', async () => {
  let fetchCount = 0
  const s = await setup({ fetchImpl: async () => { fetchCount++; return { ok: true, arrayBuffer: async () => new ArrayBuffer(256) } } })
  const abs = '/ws/project/sound.wav'
  // Grab MediaToolPreview component reference from a rendered row.
  const tv = s.slotsRegistered.find(x => x.slotName === 'tool.call.toolview' && x.opts.key === 'read_audio')
  const mkProps = bytes => {
    const block = makeToolResult('read_audio', { file_path: abs }, envelopeText('audio', abs, bytes, 'audio/wav'))
    const tree = tv.Component({ toolName: 'read_audio', block, useDisclosure: () => ({ expanded: true, toggle() {} }), openFile() {} })
    const pv = findOne(tree, n => n.props && n.props.media && n.props.media.kind === 'audio')
    return pv
  }
  const smallPv = mkProps(4096)
  const mSmall = s.mini.mount(smallPv.type, smallPv.props)
  await mSmall.flush(10)
  const audio = findOne(mSmall.tree(), n => n.type === 'audio')
  assert.ok(audio)
  assert.equal(audio.props.controls, true)
  assert.equal(audio.props.preload, 'metadata')
  assert.equal(audio.props.autoPlay, undefined)
  const wave = findOne(mSmall.tree(), n => n.type === 'svg' && n.props['data-wave-bars'])
  assert.equal(wave.props['data-wave-mode'], 'decoded')
  assert.equal(wave.props['data-wave-bars'], 48)
  assert.equal(fetchCount, 1)
  audio.props.onError()
  await mSmall.flush(4)
  assert.ok(findOne(mSmall.tree(), n => n.props && n.props['data-media-preview'] === 'fallback'), 'audio error -> fallback card')
  mSmall.unmount()
  // 40 MB audio: never fetched in full; simplified static waveform shown.
  const bigPv = mkProps(40 * 1024 * 1024)
  const mBig = s.mini.mount(bigPv.type, bigPv.props)
  await mBig.flush(6)
  assert.equal(fetchCount, 1, 'no network fetch for >5 MiB audio waveform')
  const bigWave = findOne(mBig.tree(), n => n.type === 'svg' && n.props['data-wave-bars'])
  assert.equal(bigWave.props['data-wave-mode'], 'simplified')
  mBig.unmount()
})

test('tool PDF preview shows byte summary and 在侧栏打开 button that calls openFile(path)', async () => {
  const s = await setup({ locale: 'zh' })
  const abs = '/ws/project/spec.pdf'
  const tv = s.slotsRegistered.find(x => x.slotName === 'tool.call.toolview' && x.opts.key === 'read_pdf')
  const block = makeToolResult('read_pdf', { file_path: abs }, envelopeText('pdf', abs, 4096, 'application/pdf'))
  let opened = null, stopped = false
  const props = {
    toolName: 'read_pdf', block, useDisclosure: () => ({ expanded: true, toggle() {} }),
    openFile: p => { opened = p }, t: s.mod ? undefined : undefined,
  }
  // Bind locale through ctx captured in setup: use locale bind on TOOLVIEW ns via rendered row props t fallback -> pass explicit zh labels via slot's own inject/locale: use setup ctx locale.
  void props
  const ctxT = (ns => key => { const d = ns; return ({ TOOLVIEW_EN: '' } && key) })(0)
  void ctxT
  // Use the toolview registration's locale translator via locale dict: setup stored dicts in closure; easier pass explicit translator:
  const t = k => ({ openInSidebar: '在侧栏打开', previewFailed: '媒体预览不可用', titleReadPdf: '读取 PDF' })[k] || k
  const tree = tv.Component({ toolName: 'read_pdf', block, useDisclosure: () => ({ expanded: true, toggle() {} }), openFile: p => { opened = p }, t })
  const pv = findOne(tree, n => n.props && n.props.media && n.props.media.kind === 'pdf')
  assert.ok(pv)
  const m = s.mini.mount(pv.type, pv.props)
  await m.flush(3)
  const card = findOne(m.tree(), n => n.props && n.props['data-media-preview'] === 'pdf')
  assert.ok(card)
  assert.ok(textOf(card).includes('4 KB') || textOf(card).includes('4.0 KB'), 'byte summary shown: ' + textOf(card))
  const btn = findOne(card, n => n.type === 'button' && n.props.className === 'mmtv-openBtn')
  assert.equal(textOf(btn), '在侧栏打开')
  btn.props.onClick({ stopPropagation() { stopped = true } })
  assert.equal(opened, abs)
  assert.equal(stopped, true)
})

test('tool previews and composer thumbnails render identically in subagent session views (no subagent gate)', async () => {
  const s = await setup()
  const abs = '/ws/project/subagent-video.mp4'
  for (const key of ['read_video', 'load_media', 'view_video']) {
    const tv = s.slotsRegistered.find(x => x.slotName === 'tool.call.toolview' && x.opts.key === key)
    assert.ok(tv)
    const block = makeToolResult(key, { file_path: abs }, envelopeText('video', abs, 777, 'video/mp4'))
    const tree = tv.Component({
      toolName: key, block, sessionId: 'subagent-session-42', subagent: { parentSessionId: 'parent-1' },
      session: { subagent: { parentSessionId: 'parent-1' } },
      useDisclosure: () => ({ expanded: true, toggle() {} }), openFile() {}
    })
    const pv = findOne(tree, n => n.props && n.props.media && n.props.media.kind === 'video')
    assert.ok(pv, 'toolview ' + key + ' renders media preview in subagent session view')
  }
  // Composer attachment slot also renders video thumbnails regardless of subagent session metadata.
  const m = s.mountAttachments({
    sessionId: 'subagent-session-42', subagent: { parentSessionId: 'parent-1' },
    attachments: [{ kind: 'file', id: 'sub-v', file: { name: 'sub.mp4', type: 'video/mp4', size: 222, lastModified: 88 } }],
  })
  await m.flush(8)
  assert.ok(findOne(m.tree(), n => n.props && n.props['data-mm-media'] === 'video'))
  m.unmount()
})

function makeAutoHarness(text, fetchImpl) {
  let draft = text
  const calls = { fetch: [], drafts: [], added: [], setDraft: [], released: [] }
  const conv = {
    createDrafts(sid, files, up) {
      calls.drafts.push({ sid, files: Array.from(files), up })
      return Array.from(files).map((f, i) => ({ id: 'draft-' + calls.drafts.length + '-' + i, kind: 'file', file: f }))
    },
    releaseDraftAttachments(d) { calls.released.push(d) },
  }
  const ia = {
    _addOk: true,
    addAttachments(ids) { calls.added.push(Array.from(ids)); return ia._addOk },
    setDraft(next) { draft = next; calls.setDraft.push(next) },
  }
  const baseFetch = fetchImpl || (async () => ({ ok: true, headers: { get: () => '1024' }, blob: async () => ({ size: 1024, type: 'video/mp4' }) }))
  const fetchWrap = async (url, init) => { calls.fetch.push(url); return baseFetch(url, init) }
  return { conv, ia, calls, getDraft: () => draft, fetchImpl: fetchWrap, makeFile: (parts, name, init) => ({ parts: Array.from(parts), name, type: (init && init.type) || '', size: parts[0].size }) }
}

test('scanMediaPathCandidates recognizes absolute, relative, quoted-space, mention and multi-path tokens and ignores non-media/URLs', async () => {
  const s = await setup()
  const scan = s.mod.mediaInternals.scanMediaPathCandidates
  const text = '看 /data/a.mp4 和 clips/b.wav 以及 "/data/my clips/c.mov" 或 @"/data/mention d.mp4" 还有 C:\\media\\e.avi 一行多个 /data/f.mp3, /data/g.avi；忽略 notes.txt 和 https://host/x.mp4'
  const list = scan(text, '/ws/proj')
  const abs = JSON.parse(JSON.stringify(Array.from(list, c => c.absPath)))
  assert.deepEqual(abs, [
    '/data/a.mp4', '/ws/proj/clips/b.wav', '/data/my clips/c.mov', '/data/mention d.mp4', 'C:/media/e.avi', '/data/f.mp3', '/data/g.avi',
  ])
  const rel = scan('见 ../up/h.wav。', '/ws/proj/sub')
  assert.equal(Array.from(rel, c => c.absPath).join(','), '/ws/proj/up/h.wav')
})

test('runAutoPathConversion converts quoted path via /api/file -> File -> createDrafts -> addAttachments and removes text after success', async () => {
  const s = await setup()
  const h = makeAutoHarness('看这个 "/data/my clip.mp4" 谢谢')
  const r = await s.mod.mediaInternals.runAutoPathConversion({
    text: h.getDraft(), cwd: '/ws', sessionId: 'sess-1', conversation: h.conv, inputActions: h.ia,
    fetchImpl: h.fetchImpl, makeFile: h.makeFile, inFlight: new Set(), failed: new Set(), immediate: true,
  })
  assert.equal(r.converted, 1)
  assert.equal(h.calls.fetch.length, 1)
  assert.equal(h.calls.fetch[0], '/api/file?path=' + encodeURIComponent('/data/my clip.mp4'))
  assert.equal(h.calls.drafts.length, 1)
  assert.equal(h.calls.drafts[0].sid, 'sess-1')
  assert.equal(h.calls.drafts[0].up, true)
  assert.equal(h.calls.drafts[0].files[0].name, 'my clip.mp4')
  assert.equal(h.calls.drafts[0].files[0].type, 'video/mp4')
  assert.equal(h.calls.added.length, 1)
  assert.equal(h.getDraft(), '看这个 谢谢')
})

test('auto-path failure matrix keeps text untouched and never calls createDrafts/setDraft; addAttachments=false releases drafts', async () => {
  const s = await setup()
  const runOne = async (label, fetchImpl, extra = {}) => {
    const text = label + ' 后文'
    const h = makeAutoHarness(text, fetchImpl)
    if (extra.addOk === false) h.ia._addOk = false
    const r = await s.mod.mediaInternals.runAutoPathConversion({
      text, cwd: '/ws', sessionId: 's1', conversation: h.conv, inputActions: h.ia,
      fetchImpl: h.fetchImpl, makeFile: h.makeFile, inFlight: new Set(), failed: new Set(), immediate: true,
    })
    return { r, h }
  }
  const notFound = await runOne('/data/missing.mp4', async () => ({ ok: false, status: 404 }))
  assert.equal(notFound.r.converted, 0)
  assert.equal(notFound.h.calls.drafts.length, 0)
  assert.equal(notFound.h.getDraft(), '/data/missing.mp4 后文')
  const netErr = await runOne('/data/err.mp3', async () => { throw new Error('offline') })
  assert.equal(netErr.r.converted, 0)
  assert.equal(netErr.h.calls.setDraft.length, 0)
  const bigBody = await runOne('/data/huge.mp4', async () => ({ ok: true, headers: { get: () => '' }, blob: async () => ({ size: 50 * 1024 * 1024 + 1, type: 'video/mp4' }) }))
  assert.equal(bigBody.r.converted, 0)
  assert.equal(bigBody.h.calls.drafts.length, 0)
  let blobTouched = false
  const bigHdr = await runOne('/data/huge2.mp4', async () => ({ ok: true, headers: { get: () => String(60 * 1024 * 1024) }, blob: async () => { blobTouched = true; return { size: 1 } } }))
  assert.equal(bigHdr.r.converted, 0)
  assert.equal(blobTouched, false, 'oversized content-length skips blob download')
  const nonMedia = await runOne('readme.txt', async () => { throw new Error('must not fetch txt') })
  assert.equal(nonMedia.h.calls.fetch.length, 0)
  const refused = await runOne('/data/refused.mp4', undefined, { addOk: false })
  assert.equal(refused.h.calls.added.length, 1)
  assert.equal(refused.h.calls.released.length, 1)
  assert.equal(refused.h.getDraft(), '/data/refused.mp4 后文')
})

test('auto-path duplicate protection blocks concurrent same-file conversion and multi-path keeps failed token text', async () => {
  const s = await setup()
  let releaseBlob
  const slowFetch = async () => ({ ok: true, headers: { get: () => '10' }, blob: () => new Promise(res => { releaseBlob = () => res({ size: 10, type: 'video/mp4' }) }) })
  const h = makeAutoHarness('/data/slow.mp4 ', slowFetch)
  const opts = {
    text: '/data/slow.mp4 ', cwd: '/ws', sessionId: 's1', conversation: h.conv, inputActions: h.ia,
    fetchImpl: h.fetchImpl, makeFile: h.makeFile, inFlight: new Set(), failed: new Set(), immediate: true,
    getLatestText: () => h.getDraft(),
  }
  const p1 = s.mod.mediaInternals.runAutoPathConversion(opts)
  const p2 = s.mod.mediaInternals.runAutoPathConversion(opts)
  await new Promise(r => setTimeout(r, 10))
  assert.equal(h.calls.fetch.length, 1, 'in-flight Set dedupes concurrent passes')
  releaseBlob()
  await Promise.all([p1, p2])
  assert.equal(h.calls.drafts.length, 1)
  assert.equal(h.getDraft(), '')
  const line = '/data/ok1.mp4 和 /data/missing.mp4 加 /data/ok2.wav'
  const hm = makeAutoHarness(line, async url => url.includes('missing') ? { ok: false } : { ok: true, headers: { get: () => '5' }, blob: async () => ({ size: 5, type: 'audio/wav' }) })
  const rm = await s.mod.mediaInternals.runAutoPathConversion({ ...opts, text: line, conversation: hm.conv, inputActions: hm.ia, fetchImpl: hm.fetchImpl, makeFile: hm.makeFile, inFlight: new Set(), failed: new Set(), getLatestText: () => hm.getDraft() })
  assert.equal(rm.converted, 2)
  assert.equal(hm.calls.drafts[0].files.length, 2)
  assert.equal(hm.getDraft(), '和 /data/missing.mp4 加', 'only failed path remains in input: ' + hm.getDraft())
})

test('composer hook auto-converts bounded typed path on debounce and pasted unbounded path immediately on paste', async () => {
  const s = await setup()
  const h = makeAutoHarness('/data/typed.mp4 ')
  const baseProps = {
    sessionId: 'sess-1', cwd: '/ws', conversation: h.conv, inputActions: h.ia,
    fetchImpl: h.fetchImpl, makeFile: h.makeFile, pathDebounceMs: 10,
  }
  const m = s.mountAttachments({ ...baseProps, draftText: h.getDraft() })
  await m.flush(15)
  assert.ok(h.calls.setDraft.length >= 1, 'debounced hook converted typed bounded path automatically')
  assert.equal(h.getDraft(), '')
  m.unmount()
  const h2 = makeAutoHarness('/data/pasted.mp4')
  const m2 = s.mountAttachments({ ...baseProps, conversation: h2.conv, inputActions: h2.ia, fetchImpl: h2.fetchImpl, makeFile: h2.makeFile, draftText: h2.getDraft(), pathDebounceMs: 100000 })
  await m2.flush(3)
  assert.equal(h2.calls.setDraft.length, 0, 'end-of-text token without boundary not converted before paste')
  for (const fn of [...(s.fb.docListeners.get('paste') || [])]) fn({ type: 'paste' })
  await m2.flush(12)
  assert.equal(h2.calls.setDraft.length, 1, 'paste listener triggered immediate conversion')
  assert.equal(h2.getDraft(), '')
  m2.unmount()
  assert.equal((s.fb.docListeners.get('paste') || new Set()).size, 0)
})

test('native draft attachments from +/drop/paste render unified video card with thumbnail, play badge and remove button', async () => {
  const s = await setup()
  const nativeDraft = { kind: 'file', id: 'native-1', file: { name: 'native.mp4', type: 'video/mp4', size: 4096, lastModified: 55 } }
  const m = s.mountAttachments({ attachments: [nativeDraft] })
  await m.flush(8)
  const card = findOne(m.tree(), n => n.props && n.props['data-mm-media'] === 'video')
  assert.ok(card)
  assert.ok(findOne(card, n => n.props && n.props.className === 'mmatt-playBadge'), 'play badge overlay present like screenshot')
  assert.ok(findOne(card, n => n.props && typeof n.props.className === 'string' && n.props.className.includes('mmatt-remove')), 'remove button present')
  assert.ok(findOne(card, n => n.type === 'img' && n.props.src.startsWith('data:image/jpeg')), 'first-frame thumbnail img present')
})

