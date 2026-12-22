import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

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

const VIDEO_MODELS = new Set([
  'glm-5.3-flash', 'kimi-k3', 'kimi-k3.1-pro', 'kimi-k3.1-pro-fast',
  'mimo-v2.6-flash', 'mimo-v2.6-pro', 'minimax-m3.1-flash', 'minimax-m4', 'step-5',
  'kimi-for-coding', 'kimi-for-coding-highspeed', 'k3', 'k3.1-pro', 'k3.1-pro-highspeed', 'k3.2-flash',
])
const AUDIO_MODELS = new Set(['mimo-v2.6-flash', 'mimo-v2.6-pro'])
const TARGET_HOSTS = new Set(['opencode.ai', 'api.kimi.com'])

export function isNativeMediaModel(model) {
  return typeof model === 'string' && VIDEO_MODELS.has(model.toLowerCase())
}

export function isAudioMediaModel(model) {
  return typeof model === 'string' && AUDIO_MODELS.has(model.toLowerCase())
}

export function isTargetChatUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:'
      && TARGET_HOSTS.has(url.hostname.toLowerCase())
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
  const maxAudioBytes = options.maxAudioBytes ?? DEFAULT_MAX_AUDIO_BYTES
  const maxVideoBytes = options.maxVideoBytes ?? DEFAULT_MAX_VIDEO_BYTES
  return async function readLocalMedia(candidate, cwd) {
    const resolvedPath = resolveUserMediaPath(candidate, cwd)
    const realPath = await realpath(resolvedPath)
    const media = mediaKindForPath(realPath)
    if (!media) throw new Error('file extension is not a supported audio or video format')
    const limit = media.kind === 'audio' ? maxAudioBytes : maxVideoBytes
    const data = await readBoundedFile(realPath, limit)
    return { data, path: realPath, media }
  }
}

export function createVerifiedMediaReader(attachmentRoot, options = {}) {
  const root = resolve(attachmentRoot)
  const maxAudioBytes = options.maxAudioBytes ?? DEFAULT_MAX_AUDIO_BYTES
  const maxVideoBytes = options.maxVideoBytes ?? DEFAULT_MAX_VIDEO_BYTES
  let cachedRoot
  return async function readVerifiedMedia({ path: candidate, bytes, digest, media }) {
    if (!media || (media.kind !== 'audio' && media.kind !== 'video')) throw new Error('unsupported media kind')
    cachedRoot ??= await realpath(root)
    const realPath = await realpath(candidate)
    if (!isWithin(resolve(cachedRoot, 'files'), realPath)) throw new Error('attachment path is outside the file object store')
    const limit = media.kind === 'audio' ? maxAudioBytes : maxVideoBytes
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

export async function transformChatBody(body, readMedia, options = {}) {
  let changed = false
  let mediaCount = 0
  if (!Array.isArray(body?.messages)) return { changed, mediaCount }
  const seenPaths = new Set()
  const model = String(body.model ?? '')
  const readLocal = options.readLocalMedia
  const cwd = typeof options.cwd === 'function' ? options.cwd() : options.cwd

  for (const message of body.messages) {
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
      const handleRe = new RegExp(HANDLE_SOURCE, 'g')
      let m
      while ((m = handleRe.exec(part.text)) !== null) {
        let name, filePath
        try { name = JSON.parse('"' + m[1] + '"'); filePath = JSON.parse('"' + m[4] + '"') } catch { continue }
        const media = mediaKindForPath(filePath)
        if (!media) continue
        if (media.kind === 'audio' && !isAudioMediaModel(model)) continue
        let data
        try { data = await readMedia({ path: filePath, bytes: Number(m[2]), digest: m[3], media, name }) } catch { continue }
        nextText += part.text.slice(cursor, m.index) + nativeNote(media, name)
        cursor = handleRe.lastIndex
        replaced = true
        try { seenPaths.add(resolve(filePath)) } catch {}
        additions.push(nativePart(media, data))
      }

      if (typeof readLocal === 'function') {
        for (const candidate of extractMediaPathCandidates(part.text)) {
          const absoluteCandidate = resolveUserMediaPath(candidate, cwd)
          let local
          try { local = await readLocal(candidate, cwd) } catch { continue }
          if (!local?.media || !local?.data) continue
          if (seenPaths.has(absoluteCandidate) || seenPaths.has(local.path)) continue
          if (local.media.kind === 'audio' && !isAudioMediaModel(model)) continue
          seenPaths.add(absoluteCandidate)
          seenPaths.add(local.path)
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

  if (typeof readLocal === 'function') {
    for (const message of body.messages) {
      if (message?.role !== 'tool') continue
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
      try { local = await readLocal(marker.path, cwd) } catch { continue }
      if (!local?.media) continue
      const expectedKind = marker.kind === 'audio' ? 'audio' : 'video'
      if (local.media.kind !== expectedKind) continue
      if (expectedKind === 'audio' && !isAudioMediaModel(model)) continue
      if (expectedKind === 'video' && !isNativeMediaModel(model)) continue
      const part = nativePart(local.media, local.data)
      if (typeof message.content === 'string') message.content = [{ type: 'text', text: message.content }, part]
      else if (Array.isArray(message.content)) message.content.push(part)
      else continue
      changed = true
      mediaCount += 1
    }
  }

  if (changed) ensureGuidance(body.messages)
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
    const url = input instanceof Request ? input.url : String(input)
    const method = String(init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    if (method !== 'POST' || !isTargetChatUrl(url)) return baseFetch(input, init)
    const purpose = typeof options.resolvePurpose === 'function' ? options.resolvePurpose() : options.purpose
    if (purpose !== undefined && purpose !== null) return baseFetch(input, init)

    const rawBody = await readBodyString(input, init)
    if (rawBody === undefined) return baseFetch(input, init)
    let body
    try { body = JSON.parse(rawBody) } catch { return baseFetch(input, init) }
    if (!isNativeMediaModel(body?.model)) return baseFetch(input, init)

    let result
    try {
      result = await transformChatBody(body, readMedia, {
        cwd: typeof options.resolveCwd === 'function' ? options.resolveCwd() : options.cwd,
        readLocalMedia: options.readLocalMedia,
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