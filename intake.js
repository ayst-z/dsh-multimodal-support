import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import {
  DEFAULT_VIDEO_PROVIDERS,
  DEFAULT_AUDIO_PROVIDERS,
  maxBytesFor,
  durationVerdict,
} from './options.js'
import { mediaKindForPath } from './media.js'

export const NATIVE_INTAKE_PATH = '/api/dsh-multimodal/media'
const HARD_UPLOAD_BYTES = 512 * 1024 * 1024
const EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'aac', 'mp4', 'mov', 'avi'])

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

function headerOf(req, name) {
  const value = req.headers ? req.headers[name] : undefined
  return Array.isArray(value) ? String(value[0] ?? '') : value === undefined ? '' : String(value)
}

function providerAllowsKind(provider, kind) {
  const list = kind === 'video' ? DEFAULT_VIDEO_PROVIDERS : DEFAULT_AUDIO_PROVIDERS
  return list.includes(String(provider))
}

function modelAllowsKind(provider, model, kind, settings) {
  const set = kind === 'video' ? settings._videoSet : settings._audioSet
  return !!set && set.has(String(model).toLowerCase()) && providerAllowsKind(provider, kind)
}

/**
 * Build the authenticated same-origin intake route used by the composer.
 * GET returns which native media kinds the session's current model/route can bridge.
 * POST stages one chosen audio/video file under the plugin's own upload directory
 * and returns its absolute path so the composer can insert a path mention. The
 * existing request bridge then converts that mention into protocol-native parts.
 */
export function createNativeIntakeHandler({ settingsNow, resolveSession, uploadRoot, logger }) {
  return async function nativeIntakeHandler(req, res, peer) {
    try {
      if (peer !== undefined && peer?.principal?.kind !== 'owner') return sendJson(res, 403, { ok: false, error: 'forbidden' })
      const method = String(req.method || 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
      const settings = settingsNow()
      const sessionId = method === 'GET'
        ? String(new URL(req.url, 'http://127.0.0.1').searchParams.get('sessionId') || '')
        : headerOf(req, 'x-dsh-session-id')
      let current
      try { current = sessionId && typeof resolveSession === 'function' ? resolveSession(sessionId) : undefined } catch { current = undefined }
      const enabled = !!settings?.enableBridge
      const caps = {
        video: !!enabled && !!current && modelAllowsKind(current.provider, current.model, 'video', settings),
        audio: !!enabled && !!current && modelAllowsKind(current.provider, current.model, 'audio', settings),
      }
      if (method === 'GET') {
        return sendJson(res, 200, { ok: true, provider: current?.provider ?? '', model: current?.model ?? '', ...caps })
      }
      if (!caps.video && !caps.audio) return sendJson(res, 422, { ok: false, code: 'unsupported', error: 'The current model and route cannot receive this media type as native input.' })

      let name = ''
      try { name = decodeURIComponent(headerOf(req, 'x-dsh-media-name')) } catch { name = headerOf(req, 'x-dsh-media-name') }
      name = String(name || 'upload').split('/').pop().split(String.fromCharCode(92)).pop()
      const media = mediaKindForPath(name)
      if (!media || !EXTENSIONS.has(extname(name).slice(1).toLowerCase())) {
        return sendJson(res, 400, { ok: false, code: 'bad-type', error: 'Only MP3, WAV, M4A, AAC, MP4, MOV, or AVI files can be staged as native media.' })
      }
      if (!modelAllowsKind(current.provider, current.model, media.kind, settings) || !caps[media.kind]) {
        return sendJson(res, 422, { ok: false, code: 'unsupported', error: 'The current model and route cannot receive this media type as native input.' })
      }
      const configuredMax = maxBytesFor(media.kind, settings)
      const limit = configuredMax > 0 ? configuredMax : HARD_UPLOAD_BYTES
      const declared = Number(headerOf(req, 'content-length'))
      if (Number.isFinite(declared) && declared > limit) {
        sendJson(res, 413, { ok: false, code: 'too-large', error: 'The uploaded media exceeds the configured size limit.' })
        req.resume?.()
        return
      }
      const chunks = []
      let total = 0
      let tooLarge = false
      for await (const chunk of req) {
        const bytes = chunk instanceof Uint8Array ? chunk : Buffer.from(chunk)
        total += bytes.length
        if (total > limit) { tooLarge = true; break }
        chunks.push(bytes)
      }
      if (tooLarge) {
        sendJson(res, 413, { ok: false, code: 'too-large', error: 'The uploaded media exceeds the configured size limit.' })
        req.resume?.()
        return
      }
      const data = Buffer.concat(chunks.map(c => Buffer.from(c)))
      if (data.length === 0) return sendJson(res, 400, { ok: false, code: 'empty', error: 'The uploaded file is empty.' })
      const verdict = durationVerdict(data, media, settings)
      if (!verdict.allowed) return sendJson(res, 422, { ok: false, code: 'duration', error: verdict.reason || 'The media exceeds the configured duration limit.' })
      const digest = createHash('sha256').update(data).digest('hex')
      const rawStem = basename(name, extname(name))
      const stem = rawStem.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'media'
      const ext = extname(name).toLowerCase()
      const folder = join(uploadRoot, digest.slice(0, 16))
      await mkdir(folder, { recursive: true })
      const storedPath = join(folder, stem + ext)
      await writeFile(storedPath, data)
      logger?.info?.('dsh-multimodal-support: staged native ' + media.kind + ' upload (' + data.length + ' bytes)')
      return sendJson(res, 200, { ok: true, path: storedPath, name: name, kind: media.kind, bytes: data.length })
    } catch (error) {
      try { logger?.warn?.('dsh-multimodal-support: native upload failed' + (error?.code ? ' (' + error.code + ')' : '')) } catch {}
      try { sendJson(res, 500, { ok: false, code: 'internal', error: 'Could not stage native media.' }) } catch {}
    }
  }
}
