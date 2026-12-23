import { open } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { assertLocalRequest, rangeOf, readBody, registerPrivateRoute, sendJson } from './http-util.js'
import { registerPdfjsStaticRoute } from './pdfjs-static.js'

export const API_PREFIX = '/api/dsh-multimodal-support'

export const FILE_MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.pcm': 'audio/pcm', '.ogg': 'audio/ogg', '.opus': 'audio/ogg',
  '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.webm': 'audio/webm',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4',
}

export function registerGenerationRoutes(ctx, { store, signer, log = () => {} }) {
  if (!ctx.webServer || typeof ctx.webServer.register !== 'function') return () => {}
  const localStore = { webOriginHost: '' }
  try { localStore.webOriginHost = new URL(ctx.webServer.getOrigin()).hostname } catch {}

  const disposers = []
  disposers.push(registerPrivateRoute(ctx, {
    kind: 'exact', path: API_PREFIX + '/config',
    async handler(req, res) {
      const write = req.method === 'PUT'
      try {
        assertLocalRequest(localStore, req, write)
        if (req.method !== 'GET' && !write) return sendJson(res, 405, { ok: false, error: 'Method not allowed.' })
        if (!write) return sendJson(res, 200, { ok: true, config: await store.publicView() })
        const body = await readBody(req)
        const config = typeof body?.section === 'string' && body.section
          ? await store.save(body.section, body.config)
          : await store.saveV2(body)
        return sendJson(res, 200, { ok: true, config })
      } catch (error) {
        const status = Number(error?.status) || 400
        if (status >= 500) log('config route error')
        return sendJson(res, status, { ok: false, error: error?.message || 'Configuration request failed.' })
      }
    },
  }))

  disposers.push(registerPrivateRoute(ctx, {
    kind: 'prefix', path: API_PREFIX + '/files',
    async handler(req, res) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' })
      const pathname = String(req.url || '').split('?', 2)[0]
      const token = pathname.startsWith(API_PREFIX + '/files/') ? pathname.slice((API_PREFIX + '/files/').length) : ''
      let decodedToken = token
      try { decodedToken = decodeURIComponent(token) } catch {}
      const file = signer.verify(decodedToken)
      const contentType = file && FILE_MIME[path.extname(file).toLowerCase()]
      if (!file || !contentType) return sendJson(res, 404, { ok: false, error: 'File not found.' })
      let handle
      try {
        handle = await open(file, 'r')
        const info = await handle.stat()
        if (!info.isFile()) { await handle.close().catch(() => {}); return sendJson(res, 404, { ok: false, error: 'File not found.' }) }
        const span = rangeOf(req.headers?.range, info.size)
        const filename = path.basename(file).replace(/[^a-zA-Z0-9._-]/g, '_')
        const headers = {
          'Accept-Ranges': 'bytes', 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': 'inline; filename="' + filename + '"', 'Cache-Control': 'private, max-age=3600',
        }
        if (!span) {
          await handle.close().catch(() => {}); handle = undefined
          res.writeHead(416, { ...headers, 'Content-Range': 'bytes */' + info.size })
          return res.end()
        }
        headers['Content-Length'] = span.end - span.start + 1
        if (req.headers?.range !== undefined) headers['Content-Range'] = 'bytes ' + span.start + '-' + span.end + '/' + info.size
        res.writeHead(req.headers?.range !== undefined ? 206 : 200, headers)
        if (req.method === 'HEAD' || span.end < span.start) { await handle.close().catch(() => {}); handle = undefined; return res.end() }
        const stream = handle.createReadStream(span)
        handle = undefined
        await pipeline(stream, res)
      } catch (error) {
        if (res.headersSent || res.destroyed) { if (!res.destroyed) res.destroy(); return }
        if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error?.code)) return sendJson(res, 404, { ok: false, error: 'File not found.' })
        return sendJson(res, 500, { ok: false, error: 'Could not read file.' })
      } finally { await handle?.close().catch(() => {}) }
    },
  }))
  disposers.push(registerPdfjsStaticRoute(ctx))
  return () => { for (const dispose of disposers.reverse()) { try { dispose?.() } catch {} } }
}
