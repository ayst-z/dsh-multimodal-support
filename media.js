import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_TARGET_HOSTS,
  normalizeBridgeOptions,
  isVideoModelAllowed,
  isAudioModelAllowed,
  maxBytesFor,
  maxTotalBytes,
  durationVerdict,
  normalizeHostName,
} from './options.js'

export const DEFAULT_MAX_AUDIO_BYTES = 20 * 1024 * 1024
export const DEFAULT_MAX_VIDEO_BYTES = 40 * 1024 * 1024
export const MEDIA_TOOL_TAG = '[dsh-multimodal-support:media-tool]'
export const GUIDANCE_TAG = '[dsh-multimodal-support:native-input]'

const GUIDANCE = [
  GUIDANCE_TAG,
  'This request includes audio or video that the harness attached as native model input.',
  'Perceive it directly and answer from what you hear or see; it is not a transcript.',
  'Do not claim that you cannot hear or see audio or video, and do not run ffmpeg, ffprobe, whisper, ASR, OCR, or frame extraction merely to perceive it.',
  'Use media or file tools only when the user asks for timestamps, a verbatim transcript, translation, clipping, or editing, or when a file cannot be attached natively.',
].join(' ')

const FORMATS = new Map([
  ['.mp3', { kind: 'audio', format: 'mp3', mime: 'audio/mpeg' }],
  ['.wav', { kind: 'audio', format: 'wav', mime: 'audio/wav' }],
  ['.m4a', { kind: 'audio', format: 'm4a', mime: 'audio/mp4' }],
  ['.aac', { kind: 'audio', format: 'aac', mime: 'audio/aac' }],
  ['.mp4', { kind: 'video', format: 'mp4', mime: 'video/mp4' }],
  ['.mov', { kind: 'video', format: 'mov', mime: 'video/mov' }],
  ['.avi', { kind: 'video', format: 'avi', mime: 'video/avi' }],
])

export function isAudioMediaModel(model) {
  return isAudioModelAllowed(model)
}

export function isNativeMediaModel(model) {
  return isVideoModelAllowed(model)
}

export function isTargetChatUrl(value, targetHosts) {
  try {
    const url = new URL(value)
    const allowed = new Set((targetHosts ?? DEFAULT_TARGET_HOSTS).map(normalizeHostName).filter(Boolean))
    return url.protocol === 'https:'
      && allowed.has(url.hostname.toLowerCase())
      && /\/chat\/completions\/?$/.test(url.pathname)
  } catch {
    return false
  }
}

export function mediaKindForPath(filePath) {
  if (typeof filePath !== 'string') return undefined
  return FORMATS.get(extname(filePath).toLowerCase())
}

export function resolveUserMediaPath(candidate, cwd = process.cwd()) {
  let value = String(candidate).trim()
  if (value.startsWith('@')) value = value.slice(1).trim()
  if (value.startsWith('file://')) return resolve(fileURLToPath(value))
  if (value.startsWith('~')) value = resolve(homedir(), value.replace(/^~[\\/]?/, ''))
  else value = resolve(cwd || process.cwd(), value)
  return value
}

function cleanCandidate(raw) {
  let value = String(raw).trim().replace(/^[([{<'`@]+/u, '').replace(/[)\]}>;:，。；：！？…]+$/u, '')
  while (value.endsWith('.')) value = value.slice(0, -1)
  return value
}

export function extractMediaPathCandidates(text) {
  if (typeof text !== 'string' || !text) return []
  const mask = text.split('')
  const found = []
  const seen = new Set()
  const add = (raw, index) => {
    const candidate = cleanCandidate(raw)
    if (!mediaKindForPath(candidate)) return
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate) && !/^file:\/\//i.test(candidate)) return
    if (seen.has(candidate)) return
    seen.add(candidate)
    found.push({ candidate, index })
  }

  const bt = String.fromCharCode(96)
  const patterns = [
    /@"([^"]+)"/g,
    new RegExp('"([^"]+)"|' + bt + '([^' + bt + ']+)' + bt, 'g'),
    /\]\(([^)]+)\)/g,
  ]
  for (const pattern of patterns) {
    let match
    while ((match = pattern.exec(text)) !== null) {
      const value = match[1] ?? match[2]
      if (value) add(value, match.index)
      for (let i = match.index; i < pattern.lastIndex; i++) mask[i] = ' '
    }
  }
  const tokens = /[^\s\u3000，。；：、！？!?]+/gu
  let token
  const rest = mask.join('')
  while ((token = tokens.exec(rest)) !== null) add(token[0], token.index)
  return found.sort((a, b) => a.index - b.index).map(item => item.candidate)
}

function isWithin(root, target) {
  const rel = relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
}

async function readBoundedFile(filePath, maxBytes, allowEmpty = false) {
  const info = await stat(filePath)
  if (!info.isFile() || (!allowEmpty && info.size === 0) || info.size > maxBytes) {
    throw new Error('media file is empty, not a regular file, or exceeds the size limit')
  }
  const data = await readFile(filePath)
  if (data.byteLength > maxBytes) throw new Error('media file exceeds the size limit')
  return data
}

export function createLocalMediaReader(options = {}) {
  const defaultAudio = options.maxAudioBytes ?? DEFAULT_MAX_AUDIO_BYTES
  const defaultVideo = options.maxVideoBytes ?? DEFAULT_MAX_VIDEO_BYTES
  return async function readLocalMedia(candidate, cwd, limits) {
    const resolvedPath = resolveUserMediaPath(candidate, cwd)
    const realPath = await realpath(resolvedPath)
    const media = mediaKindForPath(realPath)
    if (!media) throw new Error('file extension is not a supported audio or video format')
    const fallback = media.kind === 'audio' ? defaultAudio : defaultVideo
    const limit = typeof limits?.maxBytes === 'number' ? limits.maxBytes
      : typeof (media.kind === 'audio' ? limits?.maxAudioBytes : limits?.maxVideoBytes) === 'number'
        ? (media.kind === 'audio' ? limits.maxAudioBytes : limits.maxVideoBytes)
        : fallback
    const data = await readBoundedFile(realPath, limit)
    return { data, path: realPath, media }
  }
}

export function createVerifiedMediaReader(attachmentRoot, options = {}) {
  const root = resolve(attachmentRoot)
  const defaultAudio = options.maxAudioBytes ?? DEFAULT_MAX_AUDIO_BYTES
  const defaultVideo = options.maxVideoBytes ?? DEFAULT_MAX_VIDEO_BYTES
  let cachedRoot
  return async function readVerifiedMedia({ path: candidate, bytes, digest, media, maxBytes }) {
    if (!media || (media.kind !== 'audio' && media.kind !== 'video')) throw new Error('unsupported media kind')
    cachedRoot ??= await realpath(root)
    const realPath = await realpath(candidate)
    if (!isWithin(resolve(cachedRoot, 'files'), realPath)) throw new Error('attachment path is outside the file object store')
    const limit = typeof maxBytes === 'number' ? maxBytes : (media.kind === 'audio' ? defaultAudio : defaultVideo)
    if (Number(bytes) > limit) throw new Error('attachment exceeds the size limit')
    const data = await readBoundedFile(realPath, limit, true)
    const sha = createHash('sha256').update(data).digest('hex')
    if (data.byteLength !== Number(bytes) || !sha.startsWith(String(digest))) {
      throw new Error('attachment failed size or SHA-256 verification')
    }
    return data
  }
}

function nativePart(media, data) {
  const base64 = data.toString('base64')
  return media.kind === 'audio'
    ? { type: 'input_audio', input_audio: { data: base64, format: media.format } }
    : { type: 'video_url', video_url: { url: 'data:' + media.mime + ';base64,' + base64 } }
}

function nativeNote(media, name) {
  return `[Native ${media.kind} ${JSON.stringify(name)} is attached directly below as native model input. Perceive it directly without transcription or frame extraction.]`
}

function ensureGuidance(messages) {
  const first = messages[0]
  if (!first || (first.role !== 'system' && first.role !== 'developer')) return
  if (typeof first.content === 'string') {
    if (!first.content.includes(GUIDANCE_TAG)) first.content = first.content ? `${first.content}\n\n${GUIDANCE}` : GUIDANCE
    return
  }
  if (!Array.isArray(first.content)) first.content = []
  if (!first.content.some(p => p?.type === 'text' && p.text?.includes(GUIDANCE_TAG))) {
    first.content.push({ type: 'text', text: GUIDANCE })
  }
}

const HANDLE_SOURCE = '\\[File "((?:\\\\.|[^"\\\\])*)" \\((\\d+) bytes, sha256:([0-9a-f]{8})\\): verbatim read-only copy saved at "((?:\\\\.|[^"\\\\])*)"\\.[^\\]]*\\]'
const TOOL_MARKER_RE = /\[dsh-multimodal-support:media-tool\]\s*(\{[^\n]*\})/

function modelAllowsKind(model, kind, settings) {
  return kind === 'audio' ? isAudioModelAllowed(model, settings) : isVideoModelAllowed(model, settings)
}

export async function transformChatBody(body, readMedia, options = {}) {
  let changed = false
  let mediaCount = 0
  if (!Array.isArray(body?.messages)) return { changed, mediaCount }
  const settings = options.settings?._videoSet ? options.settings : normalizeBridgeOptions(options.settings)
  if (!settings.enableBridge) return { changed, mediaCount }

  const seenPaths = new Set()
  const model = String(body.model ?? '')
  const readLocal = options.readLocalMedia
  const cwd = typeof options.cwd === 'function' ? options.cwd() : options.cwd
  const totalBudget = maxTotalBytes(settings)
  let spentBytes = 0
  const fits = bytes => spentBytes + bytes <= totalBudget

  let lastUserIndex = -1
  body.messages.forEach((m, i) => { if (m?.role === 'user') lastUserIndex = i })

  for (let mi = 0; mi < body.messages.length; mi++) {
    const message = body.messages[mi]
    if (!settings.includeHistory && mi !== lastUserIndex) continue
    if (message?.role !== 'user' || !Array.isArray(message.content)) continue
    const nextContent = []
    let messageChanged = false
    for (const part of message.content) {
      if (part?.type !== 'text' || typeof part.text !== 'string') { nextContent.push(part); continue }
      const additions = []
      const notes = []
      let cursor = 0
      let nextText = ''
      let replaced = false

      if (settings.attachUserAttachments) {
        const handleRe = new RegExp(HANDLE_SOURCE, 'g')
        let m
        while ((m = handleRe.exec(part.text)) !== null) {
          let name, filePath
          try { name = JSON.parse('"' + m[1] + '"'); filePath = JSON.parse('"' + m[4] + '"') } catch { continue }
          const media = mediaKindForPath(filePath)
          if (!media || !modelAllowsKind(model, media.kind, settings)) continue
          const maxBytes = maxBytesFor(media.kind, settings)
          if (Number(m[2]) > maxBytes) continue
          let data
          try { data = await readMedia({ path: filePath, bytes: Number(m[2]), digest: m[3], media, name, maxBytes }) } catch { continue }
          if (!durationVerdict(data, media, settings).allowed || !fits(data.byteLength)) continue
          nextText += part.text.slice(cursor, m.index) + nativeNote(media, name)
          cursor = handleRe.lastIndex
          replaced = true
          spentBytes += data.byteLength
          try { seenPaths.add(resolve(filePath)) } catch {}
          additions.push(nativePart(media, data))
        }
      }

      if (settings.autoScanUserPaths && typeof readLocal === 'function') {
        const limits = { maxAudioBytes: maxBytesFor('audio', settings), maxVideoBytes: maxBytesFor('video', settings) }
        for (const candidate of extractMediaPathCandidates(part.text)) {
          const absoluteCandidate = resolveUserMediaPath(candidate, cwd)
          let local
          try { local = await readLocal(candidate, cwd, limits) } catch { continue }
          if (!local?.media || !local?.data) continue
          if (seenPaths.has(absoluteCandidate) || seenPaths.has(local.path)) continue
          if (!modelAllowsKind(model, local.media.kind, settings)) continue
          if (!durationVerdict(local.data, local.media, settings).allowed || !fits(local.data.byteLength)) continue
          seenPaths.add(absoluteCandidate)
          seenPaths.add(local.path)
          spentBytes += local.data.byteLength
          additions.push(nativePart(local.media, local.data))
          notes.push(nativeNote(local.media, local.path.split(/[\\/]/).pop()))
        }
      }

      if (additions.length === 0) { nextContent.push(part); continue }
      if (replaced) {
        nextText += part.text.slice(cursor)
        nextContent.push({ ...part, text: nextText })
      } else {
        nextContent.push(part)
      }
      if (notes.length > 0) nextContent.push({ type: 'text', text: notes.join('\n') })
      nextContent.push(...additions)
      changed = true
      messageChanged = true
      mediaCount += additions.length
    }
    if (messageChanged) message.content = nextContent
  }

  if (settings.attachToolResults && typeof readLocal === 'function') {
    const limits = { maxAudioBytes: maxBytesFor('audio', settings), maxVideoBytes: maxBytesFor('video', settings) }
    for (let ti = 0; ti < body.messages.length; ti++) {
      const message = body.messages[ti]
      if (message?.role !== 'tool') continue
      if (!settings.includeHistory && ti <= lastUserIndex) continue
      const texts = typeof message.content === 'string'
        ? [message.content]
        : Array.isArray(message.content)
          ? message.content.filter(p => p?.type === 'text' && typeof p.text === 'string').map(p => p.text)
          : []
      let marker
      for (const text of texts) {
        const match = text.match(TOOL_MARKER_RE)
        if (!match) continue
        try { const parsed = JSON.parse(match[1]); if (parsed && typeof parsed.path === 'string') { marker = parsed; break } } catch {}
      }
      if (!marker) continue
      if (Array.isArray(message.content) && message.content.some(p => p?.type === 'video_url' || p?.type === 'input_audio')) continue
      let local
      try { local = await readLocal(marker.path, cwd, limits) } catch { continue }
      if (!local?.media || !local?.data) continue
      const expectedKind = marker.kind === 'audio' ? 'audio' : 'video'
      if (local.media.kind !== expectedKind || !modelAllowsKind(model, expectedKind, settings)) continue
      if (!durationVerdict(local.data, local.media, settings).allowed || !fits(local.data.byteLength)) continue
      spentBytes += local.data.byteLength
      const part = nativePart(local.media, local.data)
      if (typeof message.content === 'string') message.content = [{ type: 'text', text: message.content }, part]
      else if (Array.isArray(message.content)) message.content.push(part)
      else continue
      changed = true
      mediaCount += 1
    }
  }

  if (changed && settings.injectGuidance) ensureGuidance(body.messages)
  return { changed, mediaCount }
}

async function readBodyString(input, init) {
  if (typeof init?.body === 'string') return init.body
  if (init?.body instanceof Uint8Array) return Buffer.from(init.body).toString('utf8')
  if (init?.body === undefined && input instanceof Request) return input.clone().text()
  return undefined
}

export function createNativeMediaFetch(baseFetch, readMedia, options = {}) {
  return async function multimodalSupportFetch(input, init) {
    const rawSettings = typeof options.resolveSettings === 'function' ? options.resolveSettings() : options.settings
    const settings = rawSettings?._videoSet ? rawSettings : normalizeBridgeOptions(rawSettings)
    if (!settings.enableBridge) return baseFetch(input, init)
    const url = input instanceof Request ? input.url : String(input)
    const method = String(init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    if (method !== 'POST' || !isTargetChatUrl(url, settings.targetHosts)) return baseFetch(input, init)
    const purpose = typeof options.resolvePurpose === 'function' ? options.resolvePurpose() : options.purpose
    if (purpose !== undefined && purpose !== null) return baseFetch(input, init)

    const rawBody = await readBodyString(input, init)
    if (rawBody === undefined) return baseFetch(input, init)
    let body
    try { body = JSON.parse(rawBody) } catch { return baseFetch(input, init) }
    if (!isVideoModelAllowed(body?.model, settings) && !isAudioModelAllowed(body?.model, settings)) return baseFetch(input, init)

    let result
    try {
      result = await transformChatBody(body, readMedia, {
        cwd: typeof options.resolveCwd === 'function' ? options.resolveCwd() : options.cwd,
        readLocalMedia: options.readLocalMedia,
        settings,
      })
    } catch (error) {
      options.logger?.warn?.('dsh-multimodal-support: request conversion failed; forwarding unchanged' + (error?.code ? ' (' + error.code + ')' : ''))
      return baseFetch(input, init)
    }
    if (!result.changed) return baseFetch(input, init)

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.delete('content-length')
    const serialized = JSON.stringify(body)
    options.logger?.info?.(`dsh-multimodal-support: attached ${result.mediaCount} native media part(s) for ${body.model}`)

    if (input instanceof Request) return baseFetch(new Request(input, { ...init, body: serialized, headers }))
    return baseFetch(input, { ...init, body: serialized, headers })
  }
}