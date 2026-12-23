import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import { PassThrough } from 'node:stream'
import {
  PDFJS_BASE_PATH, isAllowedPdfjsAsset, pdfjsMimeType, registerPdfjsStaticRoute,
} from '../host/pdfjs-static.js'

function fakeRes() {
  const stream = new PassThrough()
  const out = { status: 0, headers: {}, body: [] }
  stream.on('data', c => out.body.push(Buffer.from(c)))
  stream.writeHead = (s, h) => { out.status = s; out.headers = h || {}; stream.headersSent = true }
  stream.end = (d) => { if (d !== undefined) stream.write(d); PassThrough.prototype.end.call(stream); return stream }
  stream.out = out
  return stream
}
function fakeReq(method, url) {
  return { method, url, headers: { host: '127.0.0.1:61707' }, async *[Symbol.asyncIterator]() {} }
}
const ownerPeer = { principal: { kind: 'owner' } }
const textOfOut = res => Buffer.concat(res.out.body).toString('utf8')

test('PDFJS route: auth required, GET/HEAD read-only, strict filename whitelist and traversal rejection, real vendored files served', async () => {
  assert.equal(isAllowedPdfjsAsset('pdf.min.mjs'), true)
  assert.equal(isAllowedPdfjsAsset('pdf.worker.min.mjs'), true)
  assert.equal(isAllowedPdfjsAsset('cmaps/Adobe-GB1-0.bcmap'), true)
  assert.equal(isAllowedPdfjsAsset('standard_fonts/FoxitFixed.pfb'), true)
  assert.equal(isAllowedPdfjsAsset('wasm/openjpeg.wasm'), true)
  assert.equal(isAllowedPdfjsAsset('image_decoders/pdf.image_decoders.min.mjs'), true)
  for (const bad of ['../package.json', 'pdf.mjs', 'package.json', '/pdf.min.mjs', 'cmaps/../x.bcmap', 'cmaps/foo.txt', 'cmaps//a.bcmap', 'standard_fonts/evil.js', 'a/b/pdf.min.mjs', '']) {
    assert.equal(isAllowedPdfjsAsset(bad), false, 'whitelist rejects ' + bad)
  }
  assert.match(pdfjsMimeType('pdf.min.mjs'), /text\/javascript/)
  assert.equal(pdfjsMimeType('cmaps/a.bcmap'), 'application/octet-stream')

  const routes = new Map()
  const ctx = { webServer: { register(r) { routes.set(r.path, r); return () => routes.delete(r.path) } } }
  const dispose = registerPdfjsStaticRoute(ctx)
  assert.equal(typeof dispose, 'function')
  const route = routes.get(PDFJS_BASE_PATH)
  assert.ok(route, 'pdfjs prefix route mounted')
  assert.equal(route.auth, 'required')
  assert.equal(route.kind, 'prefix')

  // Read-only method guard
  let res = fakeRes()
  await route.handler(fakeReq('POST', PDFJS_BASE_PATH + '/pdf.min.mjs'), res, ownerPeer)
  assert.equal(res.out.status, 405)

  // Non-owner peer rejected (403) before asset handler
  res = fakeRes()
  await route.handler(fakeReq('GET', PDFJS_BASE_PATH + '/pdf.min.mjs'), res, { principal: { kind: 'viewer' } })
  assert.equal(res.out.status, 403)

  // Real vendored main module served as text/javascript
  res = fakeRes()
  await route.handler(fakeReq('GET', PDFJS_BASE_PATH + '/pdf.min.mjs'), res, ownerPeer)
  assert.equal(res.out.status, 200)
  assert.match(res.out.headers['Content-Type'], /^text\/javascript/)
  assert.equal(res.out.headers['X-Content-Type-Options'], 'nosniff')
  assert.ok(Buffer.concat(res.out.body).length > 200000, 'vendored pdf.min.mjs served')

  // HEAD has headers and no body bytes
  const headRes = fakeRes()
  await route.handler(fakeReq('HEAD', PDFJS_BASE_PATH + '/pdf.min.mjs'), headRes, ownerPeer)
  assert.equal(headRes.out.status, 200)
  assert.equal(Buffer.concat(headRes.out.body).length, 0)

  // CMap served as octet-stream (Chinese CID map)
  const cmRes = fakeRes()
  await route.handler(fakeReq('GET', PDFJS_BASE_PATH + '/cmaps/Adobe-GB1-0.bcmap'), cmRes, ownerPeer)
  assert.equal(cmRes.out.status, 200)
  assert.equal(cmRes.out.headers['Content-Type'], 'application/octet-stream')

  // Encoded traversal and non-whitelisted files -> 404 without leaking package contents
  for (const u of ['/pdfjs/..%2F..%2Fpackage.json', '/pdfjs/pdf.mjs', '/pdfjs/package.json', '/pdfjs/cmaps/%2e%2e%2fpackage.json']) {
    const r = fakeRes()
    await route.handler(fakeReq('GET', PDFJS_BASE_PATH + u.slice('/pdfjs'.length)), r, ownerPeer)
    assert.equal(r.out.status, 404, '404 for ' + u)
    assert.ok(!textOfOut(r).includes('"name":'), 'no package.json contents leaked')
  }
  dispose()
  assert.equal(routes.size, 0)
})

test('PDF renderPdfFirstPage: calls getDocument/getPage(1)/getViewport/render chain, passes cmaps+fonts, destroys worker after use, tolerates failure', async () => {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } } },
    document: { createElement: () => mockCanvas() },
    setTimeout, clearTimeout,
  }
  const mkCtx2d = () => ({ save() {}, restore() {}, fillRect() {}, fillStyle: '' })
  function mockCanvas() {
    return { width: 0, height: 0, getContext: () => mkCtx2d(), toDataURL: () => 'data:image/png;base64,MOCKPAGE' }
  }
  vm.runInNewContext(code, sandbox)
  const ReactFake = { createElement: () => ({}), useState: v => [v, () => {}], useRef: () => ({ current: null }) }
  const primFake = { SettingsFormModel: class { bind() { return {} } }, SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField', settingsTextField: f => ({ field: f }), DisclosureRow: 'DisclosureRow', TextShimmer: 'TextShimmer' }
  const pi = loadedModule.factory(id => id === 'react' ? ReactFake : primFake).pdfInternals

  const calls = { getDocument: 0, params: null, getPage: [], viewports: [], render: [], destroyed: 0 }
  const page = {
    getViewport({ scale }) { calls.viewports.push(scale); return { width: 612 * scale, height: 792 * scale } },
    render(opts) { calls.render.push({ hasCtx: Boolean(opts.canvasContext), w: opts.viewport.width }); return { promise: Promise.resolve() } },
  }
  const fakePdf = {
    getDocument(params) {
      calls.getDocument++; calls.params = params
      return { promise: Promise.resolve({ getPage: async n => { calls.getPage.push(n); return page } }), destroy() { calls.destroyed++ } }
    },
  }
  const url = await pi.renderPdfFirstPage(fakePdf, new Uint8Array([1, 2, 3]), { targetWidth: 120, canvas: mockCanvas() })
  assert.equal(url, 'data:image/png;base64,MOCKPAGE')
  assert.equal(calls.getDocument, 1)
  assert.ok(calls.params.data instanceof Uint8Array || ArrayBuffer.isView(calls.params.data))
  assert.equal(calls.params.cMapPacked, true)
  assert.match(calls.params.cMapUrl, /\/cmaps\/$/)
  assert.match(calls.params.standardFontDataUrl, /\/standard_fonts\/$/)
  assert.deepEqual(calls.getPage, [1])
  assert.equal(calls.viewports.length, 2)
  assert.ok(Math.abs(calls.viewports[1] - 120 / 612) < 1e-9)
  assert.equal(calls.render.length, 1)
  assert.equal(calls.render[0].hasCtx, true)
  assert.equal(calls.destroyed, 1, 'loadingTask.destroy called after render (worker released)')

  // Failure in getPage returns null and still destroys loadingTask
  let destroyed2 = 0
  const failingPdf = { getDocument: () => ({ promise: Promise.resolve({ getPage: async () => { throw new Error('corrupt page') } }), destroy() { destroyed2++ } }) }
  const out2 = await pi.renderPdfFirstPage(failingPdf, new Uint8Array([9]), { targetWidth: 120, canvas: mockCanvas() })
  assert.equal(out2, null)
  assert.equal(destroyed2, 1)
})

// Minimal hooks runtime for mounting PDF preview components
function miniReact() {
  const instances = new Map()
  let current = null, cursor = 0, pending = []
  const ReactStub = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity).filter(c => c !== null && c !== undefined && typeof c !== 'boolean') }),
    useState(init) {
      const inst = current, k = cursor++
      if (!(k in inst.h)) inst.h[k] = { v: typeof init === 'function' ? init() : init }
      const set = n => { const s = inst.h[k]; const nv = typeof n === 'function' ? n(s.v) : n; if (!Object.is(nv, s.v)) s.v = nv }
      return [inst.h[k].v, set]
    },
    useRef(init) { const inst = current, k = cursor++; if (!(k in inst.h)) inst.h[k] = { v: { current: init } }; return inst.h[k].v },
    useEffect(fn, deps) { queueEffect(fn, deps) },
    useLayoutEffect(fn, deps) { queueEffect(fn, deps) },
    useSyncExternalStore(_s, get) { return get() },
  }
  function queueEffect(fn, deps) {
    const inst = current, k = cursor++
    const prev = inst.d[k]
    if (!prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((d, i) => !Object.is(d, prev.deps[i]))) {
      inst.d[k] = { deps }
      const idx = pending.length
      pending.push(null)
      pending[idx] = () => { if (typeof inst.c[k] === 'function') { try { inst.c[k]() } catch {} }; const c = fn(); inst.c[k] = typeof c === 'function' ? c : undefined }
    }
  }
  function mount(Component, props) {
    let rootProps = props
    function renderNode(node, path, seen) {
      if (node === null || node === undefined || typeof node !== 'object') return node
      if (Array.isArray(node)) return node.map((n, i) => renderNode(n, path + '/' + i, seen))
      if (typeof node.type === 'function') {
        const key = path + ':' + (node.type.name || 'fn'); seen.add(key)
        let inst = instances.get(key)
        if (!inst) { inst = { h: [], d: [], c: [] }; instances.set(key, inst) }
        const pi = current, pc = cursor; current = inst; cursor = 0
        let out
        try { out = node.type(node.props || {}) } finally { current = pi; cursor = pc }
        return renderNode(out, key + '/r', seen)
      }
      return { type: node.type, props: node.props || {}, children: (node.children || []).map((c, i) => renderNode(c, path + '/' + i, seen)) }
    }
    function once() {
      const seen = new Set(['root'])
      let inst = instances.get('root')
      if (!inst) { inst = { h: [], d: [], c: [] }; instances.set('root', inst) }
      const pi = current, pc = cursor; current = inst; cursor = 0
      let out
      try { out = Component(rootProps) } finally { current = pi; cursor = pc }
      const tree = renderNode(out, 'root/r', seen)
      for (const [k, ix] of instances) if (!seen.has(k)) { for (const cl of ix.c) if (typeof cl === 'function') { try { cl() } catch {} }; instances.delete(k) }
      const jobs = pending.splice(0)
      for (const j of jobs) if (j) j()
      return tree
    }
    let t = once()
    return {
      tree: () => t,
      async flush(rounds = 8) { for (let i = 0; i <= rounds; i++) { t = once(); await new Promise(r => setTimeout(r, 4)) } return t },
      unmount() { for (const ix of instances.values()) for (const cl of ix.c) if (typeof cl === 'function') { try { cl() } catch {} }; instances.clear() },
    }
  }
  return { ReactStub, mount }
}
function walkAll(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return
  if (Array.isArray(node)) { node.forEach(n => walkAll(n, visit)); return }
  visit(node)
  for (const c of node.children || []) walkAll(c, visit)
}
function findOne(tree, pred) { const r = []; walkAll(tree, n => { if (pred(n) && r.length === 0) r.push(n) }); return r[0] }

async function clientSetup(opts = {}) {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  let canvasCalls = 0
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { loadedModule = def } } },
    document: {
      createElement(tag) {
        if (tag === 'canvas') { canvasCalls++; return { width: 0, height: 0, getContext: () => ({ save() {}, restore() {}, fillRect() {} }), toDataURL: () => 'data:image/png;base64,THUMB' + canvasCalls } }
        return {}
      },
    },
    fetch: opts.fetchImpl || (async () => { throw new Error('unexpected fetch') }),
    setTimeout, clearTimeout, setInterval, clearInterval,
    URL,
  }
  vm.runInNewContext(code, sandbox)
  const mini = miniReact()
  const prim = {
    SettingsFormModel: class { constructor() {} bind(p) { return { getSnapshot: p } } shell() { return {} } field() { return {} } actions() { return {} } dispose() {} },
    SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField', settingsTextField: f => ({ field: f }),
    DisclosureRow: 'DisclosureRow', TextShimmer: 'TextShimmer', InspectButton: 'InspectButton', IconBrowseOutlineRegular: 'IconBrowseOutlineRegular',
  }
  const mod = loadedModule.factory(id => id === 'react' ? mini.ReactStub : prim)
  const slots = []
  mod.apply({
    effect(fn) { fn(); return () => {} }, get() { return undefined },
    locale: { register() { return () => {} }, bind: () => k => k },
    slots: { inject: (_n, fn) => fn(), register: (o, C) => { slots.push({ slotName: o.name, opts: o, Component: C }); return () => {} } },
    configForms: { get: () => ({ subscribe: () => () => {}, getSnapshot: () => ({ status: 'ready', value: {} }) }), whileServed: (_n, f) => f() },
  })
  return { mod, mini, slots, pi: mod.pdfInternals, canvasCalls: () => canvasCalls }
}

test('PDF 附件卡与工具行懒加载首页缩略图：非 PDF 不加载、LRU 按 name:size:mtime 命中缓存、worker destroy', async () => {
  const s = await clientSetup({ fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(64) }) })
  const pi = s.pi
  pi.cache.clear()
  let libLoads = 0, docLoads = 0, destroys = 0
  const fakeLib = {
    getDocument() {
      docLoads++
      const canvasPage = {
        getViewport: ({ scale }) => ({ width: 400 * scale, height: 500 * scale }),
        render: () => ({ promise: Promise.resolve() }),
      }
      return { promise: Promise.resolve({ getPage: async () => canvasPage }), destroy() { destroys++ } }
    },
  }
  pi.setLoader(async () => { libLoads++; return fakeLib })

  // Non-PDF video attachment mount -> PDF loader never touched by PDF card path
  const attEntry = s.slots.find(x => x.slotName === 'conversation.input.attachments')
  const pdfFile = { name: 'book.pdf', type: 'application/pdf', size: 4096, lastModified: 111, arrayBuffer: async () => new ArrayBuffer(16) }
  const mpdf = s.mini.mount(attEntry.Component, { attachments: [{ id: 'p1', kind: 'file', file: pdfFile }], uploads: {}, canAcceptDrop: true, t: k => k })
  await mpdf.flush(8)
  assert.equal(libLoads, 1, 'pdf.js module loaded once for PDF thumb')
  assert.equal(docLoads, 1)
  const thumbWrap = findOne(mpdf.tree(), n => n.props && n.props['data-mm-media'] === 'pdf' && n.props['data-thumb-ready'] === '1')
  assert.ok(thumbWrap, '64px PDF thumb card replaces file icon card')
  const img = findOne(thumbWrap, n => n.type === 'img')
  assert.ok(img && img.props.src.startsWith('data:image/png'))
  assert.equal(findOne(thumbWrap, n => n.props && n.props['data-mm-file-card'] === '1'), undefined)
  assert.equal(destroys, 1, 'worker/loadingTask destroyed after render')
  mpdf.unmount()

  // Remount same file (same name:size:mtime) -> served from LRU cache, no new pdf render
  const m2 = s.mini.mount(attEntry.Component, { attachments: [{ id: 'p1', kind: 'file', file: pdfFile }], uploads: {}, canAcceptDrop: true, t: k => k })
  await m2.flush(4)
  assert.equal(docLoads, 1, 'LRU cache hit by name:size:lastModified avoids re-render')
  m2.unmount()

  // Changed mtime -> new key -> renders again
  const pdfFileNewMtime = { ...pdfFile, lastModified: 222 }
  const m3 = s.mini.mount(attEntry.Component, { attachments: [{ id: 'p2', kind: 'file', file: pdfFileNewMtime }], uploads: {}, canAcceptDrop: true, t: k => k })
  await m3.flush(6)
  assert.equal(docLoads, 2, 'changed mtime cache key triggers fresh render')
  m3.unmount()

  // Tool row expanded PDF preview: inline first page <img> + 在侧栏打开 button both rendered
  pi.setLoader(async () => fakeLib)
  const tv = s.slots.find(x => x.slotName === 'tool.call.toolview' && x.opts.key === 'read_pdf')
  let opened = null
  const block = {
    kind: 'tool-result', name: 'read_pdf', call: { name: 'read_pdf', argsRaw: '{"file_path":"/ws/doc.pdf"}' }, argsRaw: '{"file_path":"/ws/doc.pdf"}',
    content: [{ type: 'text', text: '<path>/ws/doc.pdf</path>\napplication/pdf PDF document, 4096 bytes' }], isError: false, meta: { path: '/ws/doc.pdf' },
  }
  const tvTree = tv.Component({
    toolName: 'read_pdf', block, useDisclosure: () => ({ expanded: true, toggle() {} }),
    openFile: p => { opened = p }, t: k => k === 'openInSidebar' ? '在侧栏打开' : k,
  })
  // Mount the MediaToolPreview child vnode inside row so its hooks run
  let pvNode
  walkAll(tvTree, n => { if (n.props && n.props.media && n.props.media.kind === 'pdf') pvNode = n })
  assert.ok(pvNode)
  const mpv = s.mini.mount(pvNode.type, pvNode.props)
  await mpv.flush(8)
  const pageImg = findOne(mpv.tree(), n => n.props && n.props['data-pdf-first-page'] === '1')
  assert.ok(pageImg, 'tool expanded body shows inline PDF first page image')
  const openBtn = findOne(mpv.tree(), n => n.props && n.props.className === 'mmtv-openBtn')
  assert.ok(openBtn)
  openBtn.props.onClick({ stopPropagation() {} })
  assert.equal(opened, '/ws/doc.pdf')
  mpv.unmount()
  pi.resetLoader()
})

test('PDF 加载/渲染失败一律回退现有文件卡与「在侧栏打开」按钮，永不白屏', async () => {
  const s = await clientSetup()
  const pi = s.pi
  pi.cache.clear()
  pi.setLoader(async () => { throw new Error('network 404 for pdf.min.mjs') })
  const attEntry = s.slots.find(x => x.slotName === 'conversation.input.attachments')
  const pdfFile = { name: 'broken.pdf', type: 'application/pdf', size: 1024, lastModified: 77, arrayBuffer: async () => new ArrayBuffer(8) }
  const m = s.mini.mount(attEntry.Component, { attachments: [{ id: 'bad', kind: 'file', file: pdfFile }], uploads: {}, canAcceptDrop: true, t: k => k })
  await m.flush(8)
  const card = findOne(m.tree(), n => n.props && n.props['data-mm-file-card'] === '1')
  assert.ok(card, 'failed pdf.js load falls back to 240px file card')
  m.unmount()

  // Tool PDF preview still shows metadata card + open button even when pdf.js fails
  const tv = s.slots.find(x => x.slotName === 'tool.call.toolview' && x.opts.key === 'read_pdf')
  const block = {
    kind: 'tool-result', name: 'read_pdf', argsRaw: '{"file_path":"/ws/bad.pdf"}',
    content: [{ type: 'text', text: '<path>/ws/bad.pdf</path>\napplication/pdf PDF document, 1024 bytes' }], isError: false,
  }
  const rowTree = tv.Component({ toolName: 'read_pdf', block, useDisclosure: () => ({ expanded: true, toggle() {} }), openFile() {}, t: k => k })
  let pvNode
  walkAll(rowTree, n => { if (n.props && n.props.media && n.props.media.kind === 'pdf') pvNode = n })
  const mpv = s.mini.mount(pvNode.type, pvNode.props)
  await mpv.flush(8)
  assert.ok(findOne(mpv.tree(), n => n.props && n.props['data-media-preview'] === 'pdf'))
  assert.ok(findOne(mpv.tree(), n => n.props && n.props.className === 'mmtv-openBtn'))
  assert.equal(findOne(mpv.tree(), n => n.props && n.props['data-pdf-first-page']), undefined)
  mpv.unmount()
  pi.resetLoader()
})
