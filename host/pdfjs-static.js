import { readFile, realpath, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { registerPrivateRoute, sendJson } from './http-util.js'

export const PDFJS_BASE_PATH = '/api/dsh-multimodal-support/pdfjs'

const ALLOWED_EXACT = new Set([
  'pdf.min.mjs',
  'pdf.worker.min.mjs',
  'image_decoders/pdf.image_decoders.min.mjs',
])
const ALLOWED_PATTERNS = [
  /^cmaps\/[A-Za-z0-9._-]+\.bcmap$/,
  /^standard_fonts\/[A-Za-z0-9._-]+\.(?:pfb|ttf)$/,
  /^wasm\/[A-Za-z0-9._-]+\.(?:wasm|js)$/,
]

const MIME_BY_EXT = {
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.ttf': 'application/octet-stream',
  '.wasm': 'application/wasm',
}

export function isAllowedPdfjsAsset(relPath) {
  if (typeof relPath !== 'string' || relPath === '' || relPath.length > 200) return false
  if (relPath.startsWith('/') || relPath.includes('\\') || relPath.includes('\0')) return false
  const segments = relPath.split('/')
  if (segments.some(seg => seg === '' || seg === '.' || seg === '..')) return false
  if (ALLOWED_EXACT.has(relPath)) return true
  return ALLOWED_PATTERNS.some(re => re.test(relPath))
}

export function pdfjsMimeType(relPath) {
  return MIME_BY_EXT[path.extname(relPath).toLowerCase()] || 'application/octet-stream'
}

export function defaultPdfjsVendorRoot() {
  return fileURLToPath(new URL('../vendor/pdfjs/', import.meta.url))
}

export function registerPdfjsStaticRoute(ctx, options = {}) {
  const vendorRoot = path.resolve(options.vendorRoot || defaultPdfjsVendorRoot())
  if (!ctx?.webServer || typeof ctx.webServer.register !== 'function') return () => {}
  return registerPrivateRoute(ctx, {
    kind: 'prefix',
    path: PDFJS_BASE_PATH,
    async handler(req, res) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' })
        res.end()
        return
      }
      const pathname = String(req.url || '').split('?', 2)[0]
      if (!pathname.startsWith(PDFJS_BASE_PATH + '/')) return sendJson(res, 404, { ok: false, error: 'Not found.' })
      const rawRel = pathname.slice((PDFJS_BASE_PATH + '/').length)
      let rel = rawRel
      try { rel = decodeURIComponent(rawRel) } catch { return sendJson(res, 400, { ok: false, error: 'Invalid path.' }) }
      if (!isAllowedPdfjsAsset(rel)) return sendJson(res, 404, { ok: false, error: 'Not found.' })
      const abs = path.resolve(vendorRoot, rel)
      if (!abs.startsWith(vendorRoot + path.sep)) return sendJson(res, 404, { ok: false, error: 'Not found.' })
      try {
        const [info, real] = await Promise.all([stat(abs), realpath(abs)])
        const realRoot = await realpath(vendorRoot)
        if (!info.isFile() || !real.startsWith(realRoot + path.sep)) return sendJson(res, 404, { ok: false, error: 'Not found.' })
        const bytes = await readFile(real)
        const headers = {
          'Content-Type': pdfjsMimeType(rel),
          'Content-Length': bytes.length,
          'Cache-Control': 'private, max-age=86400, immutable',
          'X-Content-Type-Options': 'nosniff',
        }
        res.writeHead(200, headers)
        res.end(req.method === 'HEAD' ? undefined : bytes)
      } catch (error) {
        if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error?.code)) return sendJson(res, 404, { ok: false, error: 'Not found.' })
        return sendJson(res, 500, { ok: false, error: 'Could not read asset.' })
      }
    },
  })
}
