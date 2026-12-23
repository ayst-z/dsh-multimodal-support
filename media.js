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

export function bridgeProtocolForUrl(value, targetHosts) {
  try {
    const url = new URL(value)
    const allowed = new Set((targetHosts ?? DEFAULT_TARGET_HOSTS).map(normalizeHostName).filter(Boolean))
    if (url.protocol !== 'https:' || !allowed.has(url.hostname.toLowerCase())) return undefined
    let pathname = url.pathname
    while (pathname.endsWith('/')) pathname = pathname.slice(0, -1)
    if (pathname.endsWith('/chat/completions')) return 'chat'
    if (pathname.endsWith('/responses')) return 'responses'
    if (pathname.endsWith('/messages')) return 'anthropic'
    const marker = pathname.lastIndexOf('/models/')
    if (marker !== -1) {
      const tail = pathname.slice(marker + 8)
      const colon = tail.indexOf(':')
      if (colon > 0) {
        const action = tail.slice(colon + 1)
        if (action === 'generateContent' || action === 'streamGenerateContent') return 'google'
      }
    }
    return undefined
  } catch { return undefined }
}

export function isTargetChatUrl(value, targetHosts) {
  return bridgeProtocolForUrl(value, targetHosts) === 'chat'
}

export function googleModelFromUrl(value) {
  try {
    const pathname = new URL(value).pathname
    const marker = pathname.lastIndexOf('/models/')
    if (marker === -1) return undefined
    const tail = pathname.slice(marker + 8)
    const colon = tail.indexOf(':')
    if (colon <= 0) return undefined
    const action = tail.slice(colon + 1)
    if (action !== 'generateContent' && action !== 'streamGenerateContent') return undefined
    return decodeURIComponent(tail.slice(0, colon))
  } catch { return undefined }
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

function nativePart(media, data, protocol) {
  const base64 = data.toString('base64')
  if (protocol === 'anthropic') {
    return { type: 'video', source: { type: 'base64', media_type: media.mime, data: base64 } }
  }
  if (protocol === 'google') {
    return { inlineData: { mimeType: media.mime, data: base64 } }
  }
  if (protocol === 'responses') {
    return media.kind === 'audio'
      ? { type: 'input_audio', audio_url: 'data:' + media.mime + ';base64,' + base64 }
      : { type: 'input_video', video_url: 'data:' + media.mime + ';base64,' + base64 }
  }
  return media.kind === 'audio'
    ? { type: 'input_audio', input_audio: { data: base64, format: media.format } }
    : { type: 'video_url', video_url: { url: 'data:' + media.mime + ';base64,' + base64 } }
}

function nativeNote(media, name) {
  return '[Native ' + media.kind + ' ' + JSON.stringify(name) + ' is attached directly below as native model input. Perceive it directly without transcription or frame extraction.]'
}

function ensureGuidance(messages) {
  const first = messages[0]
  if (!first || (first.role !== 'system' && first.role !== 'developer')) return
  if (typeof first.content === 'string') {
    if (!first.content.includes(GUIDANCE_TAG)) first.content = first.content ? first.content + String.fromCharCode(10, 10) + GUIDANCE : GUIDANCE
    return
  }
  if (!Array.isArray(first.content)) first.content = []
  if (!first.content.some(p => p?.type === 'text' && p.text?.includes(GUIDANCE_TAG))) {
    first.content.push({ type: 'text', text: GUIDANCE })
  }
}

function ensureAnthropicGuidance(body) {
  const system = body.system
  if (system === undefined || system === null) { body.system = GUIDANCE; return }
  if (typeof system === 'string') {
    if (!system.includes(GUIDANCE_TAG)) body.system = system ? system + String.fromCharCode(10, 10) + GUIDANCE : GUIDANCE
    return
  }
  if (Array.isArray(system)) {
    if (!system.some(b => b?.type === 'text' && typeof b.text === 'string' && b.text.includes(GUIDANCE_TAG))) system.unshift({ type: 'text', text: GUIDANCE })
    return
  }
  if (typeof system === 'object') {
    if (!Array.isArray(system.content)) system.content = []
    if (!system.content.some(b => b?.type === 'text' && typeof b.text === 'string' && b.text.includes(GUIDANCE_TAG))) system.content.unshift({ type: 'text', text: GUIDANCE })
  }
}

function ensureGoogleGuidance(body) {
  const system = body.systemInstruction
  if (system === undefined || system === null) { body.systemInstruction = { parts: [{ text: GUIDANCE }] }; return }
  if (typeof system === 'string') {
    if (!system.includes(GUIDANCE_TAG)) body.systemInstruction = { parts: [{ text: system ? system + String.fromCharCode(10, 10) + GUIDANCE : GUIDANCE }] }
    return
  }
  if (Array.isArray(system)) {
    if (!system.some(p => typeof p?.text === 'string' && p.text.includes(GUIDANCE_TAG))) system.push({ text: GUIDANCE })
    return
  }
  if (typeof system === 'object') {
    if (!Array.isArray(system.parts)) system.parts = []
    if (!system.parts.some(p => typeof p?.text === 'string' && p.text.includes(GUIDANCE_TAG))) system.parts.push({ text: GUIDANCE })
  }
}

function ensureResponsesGuidance(body) {
  if (!Array.isArray(body.input)) return
  const first = body.input[0]
  if (first && (first.role === 'system' || first.role === 'developer')) {
    if (typeof first.content === 'string') {
      if (!first.content.includes(GUIDANCE_TAG)) first.content = first.content ? first.content + String.fromCharCode(10, 10) + GUIDANCE : GUIDANCE
      return
    }
    if (Array.isArray(first.content)) {
      if (!first.content.some(p => typeof p?.text === 'string' && p.text.includes(GUIDANCE_TAG))) first.content.push({ type: 'input_text', text: GUIDANCE })
      return
    }
  }
  body.input.unshift({ role: 'system', content: GUIDANCE })
}

const HANDLE_SOURCE = '\\[File "((?:\\\\.|[^"\\\\])*)" \\((\\d+) bytes, sha256:([0-9a-f]{8})\\): verbatim read-only copy saved at "((?:\\\\.|[^"\\\\])*)"\\.[^\\]]*\\]'
const TOOL_MARKER_RE = /\[dsh-multimodal-support:media-tool\]\s*(\{[^\n]*\})/

const PROTOCOL_MEDIA_KINDS = new Map([
  ['chat', new Set(['audio', 'video'])],
  ['responses', new Set(['audio', 'video'])],
  ['anthropic', new Set(['video'])],
  ['google', new Set(['audio', 'video'])],
])

function modelAllowsKind(model, kind, settings, protocol = 'chat') {
  const kinds = PROTOCOL_MEDIA_KINDS.get(protocol)
  if (kinds && !kinds.has(kind)) return false
  return kind === 'audio' ? isAudioModelAllowed(model, settings) : isVideoModelAllowed(model, settings)
}

function fileNameOf(value) {
  return String(value).split('/').pop().split(String.fromCharCode(92)).pop()
}

async function scanTextMedia(text, ctx) {
  const { model, protocol, settings, readMedia, readLocal, cwd, seenPaths, fits, spend } = ctx
  const additions = []
  const notes = []
  let nextText = ''
  let cursor = 0
  let replaced = false

  if (settings.attachUserAttachments && typeof readMedia === 'function') {
    const handleRe = new RegExp(HANDLE_SOURCE, 'g')
    let m
    while ((m = handleRe.exec(text)) !== null) {
      let name, filePath
      try { name = JSON.parse('"' + m[1] + '"'); filePath = JSON.parse('"' + m[4] + '"') } catch { continue }
      const media = mediaKindForPath(filePath)
      if (!media || !modelAllowsKind(model, media.kind, settings, protocol)) continue
      const maxBytes = maxBytesFor(media.kind, settings)
      if (Number(m[2]) > maxBytes) continue
      let data
      try { data = await readMedia({ path: filePath, bytes: Number(m[2]), digest: m[3], media, name, maxBytes }) } catch { continue }
      if (!durationVerdict(data, media, settings).allowed || !fits(data.byteLength)) continue
      nextText += text.slice(cursor, m.index) + nativeNote(media, name)
      cursor = handleRe.lastIndex
      replaced = true
      spend(data.byteLength)
      try { seenPaths.add(resolve(filePath)) } catch {}
      additions.push({ media, data, name })
    }
  }

  if (settings.autoScanUserPaths && typeof readLocal === 'function') {
    const limits = { maxAudioBytes: maxBytesFor('audio', settings), maxVideoBytes: maxBytesFor('video', settings) }
    for (const candidate of extractMediaPathCandidates(text)) {
      const absoluteCandidate = resolveUserMediaPath(candidate, cwd)
      let local
      try { local = await readLocal(candidate, cwd, limits) } catch { continue }
      if (!local?.media || !local?.data) continue
      if (seenPaths.has(absoluteCandidate) || seenPaths.has(local.path)) continue
      if (!modelAllowsKind(model, local.media.kind, settings, protocol)) continue
      if (!durationVerdict(local.data, local.media, settings).allowed || !fits(local.data.byteLength)) continue
      seenPaths.add(absoluteCandidate)
      seenPaths.add(local.path)
      spend(local.data.byteLength)
      const base = fileNameOf(local.path)
      additions.push({ media: local.media, data: local.data, name: base })
      notes.push(nativeNote(local.media, base))
    }
  }

  if (additions.length === 0) return { text, notes: [], additions: [] }
  if (replaced) { nextText += text.slice(cursor); text = nextText }
  return { text, notes, additions }
}

function markerFromTexts(texts) {
  for (const text of texts) {
    const match = text.match(TOOL_MARKER_RE)
    if (!match) continue
    try {
      const parsed = JSON.parse(match[1])
      if (parsed && typeof parsed.path === 'string') return parsed
    } catch {}
  }
  return undefined
}

function stripToolMarker(text) {
  if (typeof text !== 'string' || !text.includes(MEDIA_TOOL_TAG)) return text
  return text.replace(TOOL_MARKER_RE, '').replace(/[ \t]+\n/g, '\n').replace(/\n+$/, '').trimEnd()
}

function makeContext(body, model, protocol, readMedia, options) {
  const settings = options.settings?._videoSet ? options.settings : normalizeBridgeOptions(options.settings)
  const readLocal = options.readLocalMedia
  const cwd = typeof options.cwd === 'function' ? options.cwd() : options.cwd
  const budget = { spentBytes: 0 }
  const totalBudget = maxTotalBytes(settings)
  const ctx = {
    model, protocol, settings, readMedia, readLocal, cwd,
    seenPaths: new Set(),
    fits: bytes => budget.spentBytes + bytes <= totalBudget,
    spend: bytes => { budget.spentBytes += bytes },
    limits: { maxAudioBytes: maxBytesFor('audio', settings), maxVideoBytes: maxBytesFor('video', settings) },
  }
  return ctx
}

export async function transformChatBody(body, readMedia, options = {}) {
  let changed = false
  let mediaCount = 0
  if (!Array.isArray(body?.messages)) return { changed, mediaCount }
  const settings0 = options.settings?._videoSet ? options.settings : normalizeBridgeOptions(options.settings)
  if (!settings0.enableBridge) return { changed, mediaCount }
  const model = String(body.model ?? '')
  const ctx = makeContext(body, model, 'chat', readMedia, options)
  const { settings, readLocal, seenPaths, fits, spend } = ctx
  const limits = ctx.limits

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
      const plan = await scanTextMedia(part.text, ctx)
      if (plan.additions.length === 0) { nextContent.push(part); continue }
      nextContent.push(plan.text === part.text ? part : { ...part, text: plan.text })
      for (const note of plan.notes) nextContent.push({ type: 'text', text: note })
      for (const a of plan.additions) nextContent.push(nativePart(a.media, a.data, 'chat'))
      changed = true
      messageChanged = true
      mediaCount += plan.additions.length
    }
    if (messageChanged) message.content = nextContent
  }

  if (settings.attachToolResults && typeof readLocal === 'function') {
    for (let ti = 0; ti < body.messages.length; ti++) {
      const message = body.messages[ti]
      if (message?.role !== 'tool') continue
      if (!settings.includeHistory && ti <= lastUserIndex) continue
      const texts = typeof message.content === 'string'
        ? [message.content]
        : Array.isArray(message.content)
          ? message.content.filter(p => p?.type === 'text' && typeof p.text === 'string').map(p => p.text)
          : []
      const marker = markerFromTexts(texts)
      if (!marker) continue
      if (Array.isArray(message.content) && message.content.some(p => p?.type === 'video_url' || p?.type === 'input_audio')) continue
      let local
      try { local = await readLocal(marker.path, ctx.cwd, limits) } catch { continue }
      if (!local?.media || !local?.data) continue
      const expectedKind = marker.kind === 'audio' ? 'audio' : 'video'
      if (local.media.kind !== expectedKind || !modelAllowsKind(model, expectedKind, settings, 'chat')) continue
      if (!durationVerdict(local.data, local.media, settings).allowed || !fits(local.data.byteLength)) continue
      spend(local.data.byteLength)
      const part = nativePart(local.media, local.data, 'chat')
      if (typeof message.content === 'string') message.content = [{ type: 'text', text: stripToolMarker(message.content) }, part]
      else if (Array.isArray(message.content)) {
        const cleaned = message.content.map(p => p?.type === 'text' && typeof p.text === 'string' && p.text.includes(MEDIA_TOOL_TAG) ? { ...p, text: stripToolMarker(p.text) } : p)
        cleaned.push(part)
        message.content = cleaned
      } else continue
      changed = true
      mediaCount += 1
    }
  }

  if (changed && settings.injectGuidance) ensureGuidance(body.messages)
  return { changed, mediaCount }
}

export async function transformAnthropicBody(body, readMedia, options = {}) {
  let changed = false
  let mediaCount = 0
  if (!Array.isArray(body?.messages)) return { changed, mediaCount }
  const settings0 = options.settings?._videoSet ? options.settings : normalizeBridgeOptions(options.settings)
  if (!settings0.enableBridge) return { changed, mediaCount }
  const model = String(body.model ?? '')
  const ctx = makeContext(body, model, 'anthropic', readMedia, options)
  const { settings, readLocal, fits, spend } = ctx
  const limits = ctx.limits

  const isRealUserMessage = m => m?.role === 'user' && (typeof m.content === 'string' || (Array.isArray(m.content) && m.content.some(b => b?.type !== 'tool_result')))
  let lastUserIndex = -1
  body.messages.forEach((m, i) => { if (isRealUserMessage(m)) lastUserIndex = i })

  const nextMessages = []
  for (let mi = 0; mi < body.messages.length; mi++) {
    const message = body.messages[mi]
    if (message?.role !== 'user') { nextMessages.push(message); continue }
    const content = message.content
    const followUps = []
    let newContent
    let blocksChanged = false

    if (typeof content === 'string') {
      if (settings.includeHistory || mi === lastUserIndex) {
        const plan = await scanTextMedia(content, ctx)
        if (plan.additions.length > 0) {
          newContent = [{ type: 'text', text: plan.text }]
          for (const note of plan.notes) newContent.push({ type: 'text', text: note })
          for (const a of plan.additions) newContent.push(nativePart(a.media, a.data, 'anthropic'))
          blocksChanged = true
          changed = true
          mediaCount += plan.additions.length
        }
      }
    } else if (Array.isArray(content)) {
      newContent = []
      for (const block of content) {
        if (block?.type === 'text' && typeof block.text === 'string' && (settings.includeHistory || mi === lastUserIndex)) {
          const plan = await scanTextMedia(block.text, ctx)
          if (plan.additions.length > 0) {
            newContent.push(plan.text === block.text ? block : { ...block, text: plan.text })
            for (const note of plan.notes) newContent.push({ type: 'text', text: note })
            for (const a of plan.additions) newContent.push(nativePart(a.media, a.data, 'anthropic'))
            blocksChanged = true
            changed = true
            mediaCount += plan.additions.length
            continue
          }
        }
        newContent.push(block)
      }
      if (settings.attachToolResults && typeof readLocal === 'function' && (settings.includeHistory || mi > lastUserIndex)) {
        for (const block of content) {
          if (block?.type !== 'tool_result') continue
          const texts = typeof block.content === 'string'
            ? [block.content]
            : Array.isArray(block.content) ? block.content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text) : []
          const marker = markerFromTexts(texts)
          if (!marker) continue
          const expectedKind = marker.kind === 'audio' ? 'audio' : 'video'
          if (!modelAllowsKind(model, expectedKind, settings, 'anthropic')) continue
          let local
          try { local = await readLocal(marker.path, ctx.cwd, limits) } catch { continue }
          if (!local?.media || !local?.data || local.media.kind !== expectedKind) continue
          if (!durationVerdict(local.data, local.media, settings).allowed || !fits(local.data.byteLength)) continue
          spend(local.data.byteLength)
          if (typeof block.content === 'string') block.content = stripToolMarker(block.content)
          else if (Array.isArray(block.content)) block.content = block.content.map(b => b?.type === 'text' && typeof b.text === 'string' && b.text.includes(MEDIA_TOOL_TAG) ? { ...b, text: stripToolMarker(b.text) } : b)
          followUps.push({ role: 'user', content: [
            { type: 'text', text: nativeNote(local.media, fileNameOf(marker.name ?? marker.path)) },
            nativePart(local.media, local.data, 'anthropic'),
          ] })
          changed = true
          mediaCount += 1
        }
      }
    }
    if (blocksChanged) message.content = newContent
    nextMessages.push(message)
    for (const followUp of followUps) nextMessages.push(followUp)
  }
  if (changed) {
    body.messages = nextMessages
    if (settings.injectGuidance) ensureAnthropicGuidance(body)
  }
  return { changed, mediaCount }
}

export async function transformGoogleBody(body, readMedia, options = {}) {
  let changed = false
  let mediaCount = 0
  if (!Array.isArray(body?.contents)) return { changed, mediaCount }
  const settings0 = options.settings?._videoSet ? options.settings : normalizeBridgeOptions(options.settings)
  if (!settings0.enableBridge) return { changed, mediaCount }
  const model = String(options.model ?? body.model ?? '')
  if (!model) return { changed, mediaCount }
  const ctx = makeContext(body, model, 'google', readMedia, options)
  const { settings, readLocal, fits, spend } = ctx
  const limits = ctx.limits

  const isUserContent = c => c?.role === 'user' && Array.isArray(c.parts)
  let lastUserIndex = -1
  body.contents.forEach((c, i) => { if (isUserContent(c) && c.parts.some(p => p && !p.functionResponse)) lastUserIndex = i })

  for (let ci = 0; ci < body.contents.length; ci++) {
    const content = body.contents[ci]
    if (!isUserContent(content)) continue
    const newParts = []
    let partsChanged = false
    for (const part of content.parts) {
      if (typeof part?.text === 'string' && (settings.includeHistory || ci === lastUserIndex)) {
        const plan = await scanTextMedia(part.text, ctx)
        if (plan.additions.length > 0) {
          newParts.push(plan.text === part.text ? part : { ...part, text: plan.text })
          for (const note of plan.notes) newParts.push({ text: note })
          for (const a of plan.additions) newParts.push(nativePart(a.media, a.data, 'google'))
          partsChanged = true
          changed = true
          mediaCount += plan.additions.length
          continue
        }
      }
      if (part?.functionResponse && settings.attachToolResults && typeof readLocal === 'function' && (settings.includeHistory || ci > lastUserIndex)) {
        const fr = part.functionResponse
        const response = fr.response
        const texts = []
        if (typeof response === 'string') texts.push(response)
        else if (response && typeof response === 'object') {
          for (const v of Object.values(response)) if (typeof v === 'string') texts.push(v)
        }
        const marker = markerFromTexts(texts)
        if (marker) {
          const expectedKind = marker.kind === 'audio' ? 'audio' : 'video'
          if (modelAllowsKind(model, expectedKind, settings, 'google')) {
            let local
            try { local = await readLocal(marker.path, ctx.cwd, limits) } catch {}
            if (local?.media && local?.data && local.media.kind === expectedKind && durationVerdict(local.data, local.media, settings).allowed && fits(local.data.byteLength)) {
              spend(local.data.byteLength)
              if (typeof fr.response === 'string') fr.response = stripToolMarker(fr.response)
              else if (fr.response && typeof fr.response === 'object') fr.response = Object.fromEntries(Object.entries(fr.response).map(([k, v]) => [k, typeof v === 'string' ? stripToolMarker(v) : v]))
              fr.parts = Array.isArray(fr.parts) ? fr.parts : []
              fr.parts.push(nativePart(local.media, local.data, 'google'))
              partsChanged = true
              changed = true
              mediaCount += 1
            }
          }
        }
      }
      newParts.push(part)
    }
    if (partsChanged) content.parts = newParts
  }
  if (changed && settings.injectGuidance) ensureGoogleGuidance(body)
  return { changed, mediaCount }
}

export async function transformResponsesBody(body, readMedia, options = {}) {
  let changed = false
  let mediaCount = 0
  if (!Array.isArray(body?.input)) return { changed, mediaCount }
  const settings0 = options.settings?._videoSet ? options.settings : normalizeBridgeOptions(options.settings)
  if (!settings0.enableBridge) return { changed, mediaCount }
  const model = String(body.model ?? '')
  const ctx = makeContext(body, model, 'responses', readMedia, options)
  const { settings, readLocal, fits, spend } = ctx
  const limits = ctx.limits

  let lastUserIndex = -1
  body.input.forEach((it, i) => { if (it?.role === 'user') lastUserIndex = i })

  for (let ii = 0; ii < body.input.length; ii++) {
    const item = body.input[ii]
    if (item?.role === 'user') {
      if (!(settings.includeHistory || ii === lastUserIndex)) continue
      const content = item.content
      if (typeof content === 'string') {
        const plan = await scanTextMedia(content, ctx)
        if (plan.additions.length > 0) {
          const newContent = [{ type: 'input_text', text: plan.text }]
          for (const note of plan.notes) newContent.push({ type: 'input_text', text: note })
          for (const a of plan.additions) newContent.push(nativePart(a.media, a.data, 'responses'))
          item.content = newContent
          changed = true
          mediaCount += plan.additions.length
        }
      } else if (Array.isArray(content)) {
        const newContent = []
        let blocksChanged = false
        for (const part of content) {
          if (part?.type === 'input_text' && typeof part.text === 'string') {
            const plan = await scanTextMedia(part.text, ctx)
            if (plan.additions.length > 0) {
              newContent.push(plan.text === part.text ? part : { ...part, text: plan.text })
              for (const note of plan.notes) newContent.push({ type: 'input_text', text: note })
              for (const a of plan.additions) newContent.push(nativePart(a.media, a.data, 'responses'))
              blocksChanged = true
              changed = true
              mediaCount += plan.additions.length
              continue
            }
          }
          newContent.push(part)
        }
        if (blocksChanged) item.content = newContent
      }
    } else if (item?.type === 'function_call_output' && settings.attachToolResults && typeof readLocal === 'function' && (settings.includeHistory || ii > lastUserIndex)) {
      const output = item.output
      const partsList = Array.isArray(output) ? output : null
      const texts = typeof output === 'string' ? [output] : partsList ? partsList.filter(p => p?.type === 'input_text' && typeof p.text === 'string').map(p => p.text) : []
      const marker = markerFromTexts(texts)
      if (!marker) continue
      if (partsList && partsList.some(p => p?.type === 'input_video' || p?.type === 'input_audio')) continue
      const expectedKind = marker.kind === 'audio' ? 'audio' : 'video'
      if (!modelAllowsKind(model, expectedKind, settings, 'responses')) continue
      let local
      try { local = await readLocal(marker.path, ctx.cwd, limits) } catch { continue }
      if (!local?.media || !local?.data || local.media.kind !== expectedKind) continue
      if (!durationVerdict(local.data, local.media, settings).allowed || !fits(local.data.byteLength)) continue
      spend(local.data.byteLength)
      const part = nativePart(local.media, local.data, 'responses')
      if (typeof output === 'string') item.output = [{ type: 'input_text', text: stripToolMarker(output) }, part]
      else if (partsList) {
        const cleaned = partsList.map(p => p?.type === 'input_text' && typeof p.text === 'string' && p.text.includes(MEDIA_TOOL_TAG) ? { ...p, text: stripToolMarker(p.text) } : p)
        cleaned.push(part)
        item.output = cleaned
      } else continue
      changed = true
      mediaCount += 1
    }
  }
  if (changed && settings.injectGuidance) ensureResponsesGuidance(body)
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
    if (method !== 'POST') return baseFetch(input, init)
    const protocol = bridgeProtocolForUrl(url, settings.targetHosts)
    if (!protocol) return baseFetch(input, init)
    const purpose = typeof options.resolvePurpose === 'function' ? options.resolvePurpose() : options.purpose
    if (purpose !== undefined && purpose !== null) return baseFetch(input, init)

    const rawBody = await readBodyString(input, init)
    if (rawBody === undefined) return baseFetch(input, init)
    let body
    try { body = JSON.parse(rawBody) } catch { return baseFetch(input, init) }
    const model = protocol === 'google' ? googleModelFromUrl(url) : String(body?.model ?? '')
    if (!model) return baseFetch(input, init)
    const allowed = protocol === 'anthropic'
      ? isVideoModelAllowed(model, settings)
      : (isVideoModelAllowed(model, settings) || isAudioModelAllowed(model, settings))
    if (!allowed) return baseFetch(input, init)

    const transformOptions = {
      cwd: typeof options.resolveCwd === 'function' ? options.resolveCwd() : options.cwd,
      readLocalMedia: options.readLocalMedia,
      settings,
      model,
    }
    let result
    try {
      if (protocol === 'chat') result = await transformChatBody(body, readMedia, transformOptions)
      else if (protocol === 'anthropic') result = await transformAnthropicBody(body, readMedia, transformOptions)
      else if (protocol === 'google') result = await transformGoogleBody(body, readMedia, transformOptions)
      else result = await transformResponsesBody(body, readMedia, transformOptions)
    } catch (error) {
      options.logger?.warn?.('dsh-multimodal-support: request conversion failed; forwarding unchanged' + (error?.code ? ' (' + error.code + ')' : ''))
      return baseFetch(input, init)
    }
    if (!result.changed) return baseFetch(input, init)

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.delete('content-length')
    const serialized = JSON.stringify(body)
    options.logger?.info?.('dsh-multimodal-support: attached ' + result.mediaCount + ' native media part(s) for ' + model)

    if (input instanceof Request) return baseFetch(new Request(input, { ...init, body: serialized, headers }))
    return baseFetch(input, { ...init, body: serialized, headers })
  }
}
