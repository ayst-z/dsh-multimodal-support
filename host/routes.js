import { open } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { assertLocalRequest, rangeOf, readBody, registerPrivateRoute, sendJson } from './http-util.js'
import { registerPdfjsStaticRoute } from './pdfjs-static.js'
import { createBalancePoller } from './balance.js'

export const API_PREFIX = '/api/dsh-multimodal-support'

export const FILE_MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.pcm': 'audio/pcm', '.ogg': 'audio/ogg', '.opus': 'audio/ogg',
  '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.webm': 'audio/webm',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4',
}

const DEFAULT_PRICE_UNITS = {
  image: { zh: '张', en: 'image' }, second: { zh: '秒', en: 'second' },
  '1k_chars': { zh: '千字符', en: '1k chars' }, track: { zh: '首', en: 'track' }, call: { zh: '次', en: 'call' },
}
let cachedPriceUnits = null
async function resolvePriceUnits() {
  if (cachedPriceUnits && typeof cachedPriceUnits === 'object') return cachedPriceUnits
  try {
    const mod = await import('./pricing.js')
    if (mod && mod.PRICE_UNITS && typeof mod.PRICE_UNITS === 'object') {
      cachedPriceUnits = mod.PRICE_UNITS
      return mod.PRICE_UNITS
    }
  } catch {}
  return DEFAULT_PRICE_UNITS
}
const EMPTY_USAGE_SUMMARY = Object.freeze({
  currency: 'CNY',
  today: Object.freeze({ cost: 0, count: 0 }),
  month: Object.freeze({ cost: 0, count: 0 }),
  total: Object.freeze({ cost: 0, count: 0 }),
  byModel: Object.freeze([]),
})

export function registerGenerationRoutes(ctx, { store, signer, log = () => {}, fetchImpl, balanceOptions = {}, pricing, confirmations }) {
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
  disposers.push(registerPrivateRoute(ctx, {
    kind: 'prefix', path: API_PREFIX + '/confirmations',
    async handler(req, res) {
      try {
        assertLocalRequest(localStore, req, false)
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' })
        const pathname = String(req.url || '').split('?', 2)[0]
        let id = pathname.startsWith(API_PREFIX + '/confirmations/') ? pathname.slice((API_PREFIX + '/confirmations/').length) : ''
        try { id = decodeURIComponent(id) } catch {}
        const confirmation = id && confirmations && typeof confirmations.get === 'function' ? confirmations.get(id) : undefined
        if (!confirmation) return sendJson(res, 404, { ok: false, error: 'Confirmation not found.' })
        return sendJson(res, 200, { ok: true, confirmation })
      } catch (error) {
        const status = Number(error?.status) || 500
        if (status >= 400 && status < 500) return sendJson(res, status, { ok: false, error: status === 403 ? 'Forbidden.' : 'Request rejected.' })
        log('confirmation route error')
        return sendJson(res, 500, { ok: false, error: 'Confirmation request failed.' })
      }
    },
  }))
  const poller = createBalancePoller({
    ctx, store, log,
    ...(typeof fetchImpl === 'function' ? { fetchImpl } : {}),
    ...balanceOptions,
  })
  disposers.push(() => poller.dispose())
  disposers.push(registerPrivateRoute(ctx, {
    kind: 'exact', path: API_PREFIX + '/balance',
    async handler(req, res) {
      try {
        assertLocalRequest(localStore, req, false)
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' })
        const query = String(req.url || '').split('?')[1] || ''
        const force = new URLSearchParams(query).get('refresh') === '1'
        const snap = await poller.refreshAll({ force })
        return sendJson(res, 200, snap)
      } catch (error) {
        const status = Number(error?.status) || 500
        if (status >= 400 && status < 500) return sendJson(res, status, { ok: false, error: status === 403 ? 'Forbidden.' : 'Request rejected.' })
        log('balance route error')
        return sendJson(res, 500, { ok: false, error: 'Balance query failed.' })
      }
    },
  }))
  disposers.push(registerPrivateRoute(ctx, {
    kind: 'exact', path: API_PREFIX + '/pricing',
    async handler(req, res) {
      const write = req.method === 'PUT'
      try {
        assertLocalRequest(localStore, req, write)
        if (req.method !== 'GET' && !write) return sendJson(res, 405, { ok: false, error: 'Method not allowed.' })
        if (!write) {
          const prices = pricing && typeof pricing.readPrices === 'function' ? await pricing.readPrices() : []
          return sendJson(res, 200, { ok: true, prices: Array.isArray(prices) ? prices : [], units: await resolvePriceUnits() })
        }
        if (!pricing || typeof pricing.writePrices !== 'function') {
          return sendJson(res, 503, { ok: false, error: 'Pricing store unavailable.' })
        }
        const body = await readBody(req)
        if (!body || !Array.isArray(body.prices)) return sendJson(res, 400, { ok: false, error: 'Invalid prices payload.' })
        let nextPrices
        try {
          nextPrices = await pricing.writePrices(body.prices)
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: String(err?.message || 'Invalid prices.') })
        }
        return sendJson(res, 200, { ok: true, prices: Array.isArray(nextPrices) ? nextPrices : body.prices })
      } catch (error) {
        const status = Number(error?.status) || 500
        if (status >= 400 && status < 500) return sendJson(res, status, { ok: false, error: status === 403 ? 'Forbidden.' : 'Request rejected.' })
        log('pricing route error')
        return sendJson(res, 500, { ok: false, error: 'Pricing request failed.' })
      }
    },
  }))
  disposers.push(registerPrivateRoute(ctx, {
    kind: 'exact', path: API_PREFIX + '/usage',
    async handler(req, res) {
      try {
        assertLocalRequest(localStore, req, false)
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' })
        const summary = pricing && typeof pricing.usageSummary === 'function' ? await pricing.usageSummary() : EMPTY_USAGE_SUMMARY
        return sendJson(res, 200, { ok: true, summary: summary || EMPTY_USAGE_SUMMARY })
      } catch (error) {
        const status = Number(error?.status) || 500
        if (status >= 400 && status < 500) return sendJson(res, status, { ok: false, error: status === 403 ? 'Forbidden.' : 'Request rejected.' })
        log('usage route error')
        return sendJson(res, 500, { ok: false, error: 'Usage request failed.' })
      }
    },
  }))
  disposers.push(registerPdfjsStaticRoute(ctx))
  return () => { for (const dispose of disposers.reverse()) { try { dispose?.() } catch {} } poller.dispose() }
}
