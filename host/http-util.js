import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { open } from 'node:fs/promises'
import path from 'node:path'

export function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(value))
}

export function requestHostName(req) {
  const raw = String(req?.headers?.host || '').trim()
  if (!raw) return ''
  try { return new URL('http://' + raw).hostname.toLowerCase().replace(/^\[|\]$/g, '') } catch { return '' }
}

export function assertLocalRequest(storeLike, req, write) {
  const hostName = requestHostName(req)
  if (!hostName) throw Object.assign(new Error('missing Host header'), { status: 403 })
  const allowed = new Set(['127.0.0.1', 'localhost', '::1'])
  for (const value of [process.env.DSH_WEB_URL, storeLike?.webOriginHost]) {
    try { const parsed = new URL(String(value || '')); if (parsed.hostname) allowed.add(parsed.hostname.toLowerCase()) } catch {}
  }
  if (!allowed.has(hostName) && isIP(hostName) === 0) throw Object.assign(new Error('unexpected Host header'), { status: 403 })
  const origin = req?.headers?.origin
  if (origin !== undefined) {
    let originUrl
    try { originUrl = new URL(String(origin)) } catch { throw Object.assign(new Error('invalid Origin'), { status: 403 }) }
    if (originUrl.host.toLowerCase() !== String(req.headers.host || '').toLowerCase()) {
      throw Object.assign(new Error('cross-origin request rejected'), { status: 403 })
    }
  }
  const site = req?.headers?.['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none') throw Object.assign(new Error('cross-site request rejected'), { status: 403 })
  if (write) {
    const type = String(req?.headers?.['content-type'] || '').toLowerCase()
    if (!type.startsWith('application/json')) throw Object.assign(new Error('content-type must be application/json'), { status: 415 })
  }
}

function peerRejection(peer) {
  if (!peer || peer.signal?.aborted) return 401
  return peer.principal?.kind === 'owner' ? undefined : 403
}

function routeAccessRejection(ctx, req, peer) {
  if (peer !== undefined) return peerRejection(peer)
  try {
    const connection = ctx.get?.('connection')
    if (typeof connection?.admit === 'function') {
      const admission = connection.admit(req)
      if (admission?.rejection === 401 || admission?.rejection === 403) return admission.rejection
      if (admission?.peer) return peerRejection(admission.peer)
    } else if (typeof connection?.requestRejection === 'function') {
      const rejection = connection.requestRejection(req)
      if (rejection === undefined || rejection === 401 || rejection === 403) return rejection
    }
  } catch { /* fail closed */ }
  return 503
}

export function registerPrivateRoute(ctx, route) {
  return ctx.webServer.register({
    ...route,
    auth: 'required',
    async handler(req, res, peer) {
      const rejection = routeAccessRejection(ctx, req, peer)
      if (rejection === undefined) return route.handler(req, res, peer)
      return sendJson(res, rejection, { ok: false, error: rejection === 401 ? 'unauthorized' : rejection === 403 ? 'forbidden' : 'DSH authentication unavailable' })
    },
  })
}

export async function readBody(req, maxBytes = 8 * 1024 * 1024) {
  const chunks = []
  let total = 0
  const push = (chunk) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > maxBytes) throw Object.assign(new Error('request body too large'), { status: 413 })
    chunks.push(buf)
  }
  if (typeof req?.[Symbol.asyncIterator] === 'function') {
    for await (const chunk of req) push(chunk)
  } else if (typeof req?.on === 'function') {
    await new Promise((resolve, reject) => {
      req.on('data', chunk => { try { push(chunk) } catch (e) { reject(e) } })
      req.on('end', resolve)
      req.on('error', reject)
    })
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw.trim()) return {}
  try { return JSON.parse(raw) } catch { throw Object.assign(new Error('invalid JSON body'), { status: 400 }) }
}

export function createPreviewSigner(directory) {
  mkdirSync(directory, { recursive: true })
  const keyFile = path.join(directory, '.preview-key')
  let key
  try {
    if (existsSync(keyFile)) key = readFileSync(keyFile)
    else {
      key = randomBytes(32)
      writeFileSync(keyFile, key, { mode: 0o600 })
    }
  } catch { key = randomBytes(32) }
  const sign = (file) => {
    const payload = Buffer.from(JSON.stringify({ p: path.resolve(file) }), 'utf8').toString('base64url')
    return payload + '.' + createHmac('sha256', key).update(payload).digest('base64url')
  }
  const verify = (token) => {
    const parts = String(token || '').split('.')
    if (parts.length !== 2 || !parts[0] || !parts[1]) return ''
    const expected = createHmac('sha256', key).update(parts[0]).digest()
    let actual
    try { actual = Buffer.from(parts[1], 'base64url') } catch { return '' }
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return ''
    try {
      const parsed = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
      return typeof parsed.p === 'string' && path.isAbsolute(parsed.p) ? parsed.p : ''
    } catch { return '' }
  }
  return { sign, verify }
}

export function rangeOf(header, size) {
  if (!size || size < 1) return { start: 0, end: -1 }
  if (header === undefined || header === null || header === '') return { start: 0, end: size - 1 }
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim())
  if (!match) return null
  const [, a, b] = match
  let start, end
  if (a === '') {
    const suffix = Number(b)
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null
    start = Math.max(0, size - suffix); end = size - 1
  } else {
    start = Number(a)
    if (!Number.isSafeInteger(start) || start < 0 || start >= size) return null
    end = b === '' ? size - 1 : Math.min(size - 1, Number(b))
    if (!Number.isSafeInteger(end) || end < start) return null
  }
  return { start, end }
}
