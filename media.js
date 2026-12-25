import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_TARGET_HOSTS,
  normalizeBridgeOptions,
  isMediaKindAllowed,
  maxBytesFor,
  maxTotalBytes,
  durationVerdict,
  normalizeHostName,
  mediaFailureNotice,
  mediaStandardsHint,
} from './options.js'

export const DEFAULT_MAX_AUDIO_BYTES = Number.POSITIVE_INFINITY
export const DEFAULT_MAX_VIDEO_BYTES = Number.POSITIVE_INFINITY
export const DEFAULT_MAX_PDF_BYTES = Number.POSITIVE_INFINITY
export const MEDIA_TOOL_TAG = '[dsh-multimodal-support:media-tool]'
export const GUIDANCE_TAG = '[dsh-multimodal-support:native-input]'

const GUIDANCE = [
  GUIDANCE_TAG,
  'This request includes audio, video, or PDF documents that the harness attached as native model input.',
  'Perceive audio and video directly and read PDF documents directly; answer from what you hear, see, or read in them, not from a guessed transcript.',
  'Do not claim that you cannot hear, see, or read audio, video, or PDFs, and do not run ffmpeg, ffprobe, whisper, ASR, OCR, PDF text extraction, or frame extraction merely to perceive them.',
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
  ['.pdf', { kind: 'pdf', format: 'pdf', mime: 'application/pdf' }],
])

// Extensions that are recognizably media but not accepted by the bridge; uploads of
// these formats get a model-facing standards hint instead of silent metadata only.
const UNSUPPORTED_MEDIA_EXT_KINDS = new Map([
  ['.webm', 'video'], ['.mkv', 'video'], ['.flv', 'video'], ['.wmv', 'video'], ['.m4v', 'video'],
  ['.mpg', 'video'], ['.mpeg', 'video'], ['.3gp', 'video'], ['.ts', 'video'], ['.mts', 'video'], ['.m2ts', 'video'],
  ['.ogg', 'audio'], ['.oga', 'audio'], ['.opus', 'audio'], ['.flac', 'audio'], ['.aiff', 'audio'], ['.aif', 'audio'], ['.wma', 'audio'], ['.amr', 'audio'],
])

function inferredMediaKind(filePath) {
  const info = mediaKindForPath(filePath)
  if (info) return { kind: info.kind, supported: true }
  if (typeof filePath !== 'string') return null
  const kind = UNSUPPORTED_MEDIA_EXT_KINDS.get(extname(filePath).toLowerCase())
  return kind ? { kind, supported: false } : null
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

function isPdfMagic(data) {
  return data.length >= 5 && data.subarray(0, 5).toString('latin1') === '%PDF-'
}

export function createLocalMediaReader(options = {}) {
  const defaultAudio = options.maxAudioBytes ?? DEFAULT_MAX_AUDIO_BYTES
  const defaultVideo = options.maxVideoBytes ?? DEFAULT_MAX_VIDEO_BYTES
  const defaultPdf = options.maxPdfBytes ?? DEFAULT_MAX_PDF_BYTES
  return async function readLocalMedia(candidate, cwd, limits) {
    const resolvedPath = resolveUserMediaPath(candidate, cwd)
    const realPath = await realpath(resolvedPath)
    const media = mediaKindForPath(realPath)
    if (!media) throw new Error('file extension is not a supported audio, video, or PDF format')
    const fallback = media.kind === 'audio' ? defaultAudio : media.kind === 'pdf' ? defaultPdf : defaultVideo
    const namedLimit = media.kind === 'audio' ? limits?.maxAudioBytes : media.kind === 'pdf' ? limits?.maxPdfBytes : limits?.maxVideoBytes
    const limit = typeof limits?.maxBytes === 'number' ? limits.maxBytes
      : typeof namedLimit === 'number' ? namedLimit : fallback
    const data = await readBoundedFile(realPath, limit)
    if (media.kind === 'pdf' && !isPdfMagic(data)) throw new Error('file content is not a PDF document')
    return { data, path: realPath, media }
  }
}

export function createVerifiedMediaReader(attachmentRoot, options = {}) {
  const root = resolve(attachmentRoot)
  const defaultAudio = options.maxAudioBytes ?? DEFAULT_MAX_AUDIO_BYTES
  const defaultVideo = options.maxVideoBytes ?? DEFAULT_MAX_VIDEO_BYTES
  const defaultPdf = options.maxPdfBytes ?? DEFAULT_MAX_PDF_BYTES
  let cachedRoot
  return async function readVerifiedMedia({ path: candidate, bytes, digest, media, maxBytes }) {
    if (!media || (media.kind !== 'audio' && media.kind !== 'video' && media.kind !== 'pdf')) throw new Error('unsupported media kind')
    cachedRoot ??= await realpath(root)
    const realPath = await realpath(candidate)
    if (!isWithin(resolve(cachedRoot, 'files'), realPath)) throw new Error('attachment path is outside the file object store')
    const limit = typeof maxBytes === 'number' ? maxBytes : (media.kind === 'audio' ? defaultAudio : media.kind === 'pdf' ? defaultPdf : defaultVideo)
    if (Number(bytes) > limit) throw new Error('attachment exceeds the size limit')
    const data = await readBoundedFile(realPath, limit, true)
    const sha = createHash('sha256').update(data).digest('hex')
    if (data.byteLength !== Number(bytes) || !sha.startsWith(String(digest))) {
      throw new Error('attachment failed size or SHA-256 verification')
    }
    if (media.kind === 'pdf' && !isPdfMagic(data)) throw new Error('attachment is not a PDF document')
    return data
  }
}

function nativePart(media, data, protocol, name) {
  const base64 = data.toString('base64')
  const fileName = name || 'document.pdf'
  if (media.kind === 'pdf') {
    if (protocol === 'anthropic') return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } }
    if (protocol === 'google') return { inlineData: { mimeType: 'application/pdf', data: base64 } }
    if (protocol === 'responses') return { type: 'input_file', filename: fileName, file_data: 'data:application/pdf;base64,' + base64 }
    return { type: 'file', file: { filename: fileName, file_data: 'data:application/pdf;base64,' + base64 } }
  }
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

function regularFileName(media, name) {
  if (name) return name
  return media.kind === 'pdf' ? 'document.pdf' : media.kind + '.' + (media.format || 'bin')
}

// Protocol-level ordinary-file representation, used only after the upstream rejects a
// request in which our transform had inlined media as native model input. pi-ai and
// dsh-llm-pi-ai have no file/document ContentBlock (only text/image/thinking/toolCall),
// so this has to be expressed on the wire. Returns undefined when the protocol has no
// distinct ordinary-file form (google: inlineData with the original MIME is already it).
function ordinaryFilePart(media, data, protocol, name) {
  const base64 = data.toString('base64')
  const fileName = regularFileName(media, name)
  if (protocol === 'chat') {
    // Open AI Chat Completions generic file part; same encoding as our PDF parts.
    return { type: 'file', file: { filename: fileName, file_data: 'data:' + media.mime + ';base64,' + base64 } }
  }
  if (protocol === 'responses') {
    return { type: 'input_file', filename: fileName, file_data: 'data:' + media.mime + ';base64,' + base64 }
  }
  if (protocol === 'anthropic') {
    // Anthropic has no generic binary block: document+base64 is the closest ordinary-file
    // form (official support is limited to PDF/plain text, so this is best effort).
    return { type: 'document', source: { type: 'base64', media_type: media.mime, data: base64 } }
  }
  return undefined
}

function samePart(a, b) {
  return JSON.stringify(a) === JSON.stringify(b)
}

function emitNativePart(ctx, media, data, protocol, name) {
  const part = nativePart(media, data, protocol, name)
  if (typeof ctx.onNativePart === 'function') {
    try {
      ctx.onNativePart({
        part,
        fallback: ordinaryFilePart(media, data, protocol, name),
        kind: media.kind,
        name,
        note: nativeNote(media, name),
        regularNote: regularFileNote(name || regularFileName(media)),
      })
    } catch {}
  }
  return part
}

function nativeKindLabel(media) {
  return media.kind === 'pdf' ? 'PDF document' : media.kind
}

function nativeNote(media, name) {
  return '[Native ' + nativeKindLabel(media) + ' ' + JSON.stringify(name) + ' is attached directly below as native model input. Perceive it directly without transcription or frame extraction.]'
}

function regularFileNote(name) {
  return '[A file named ' + JSON.stringify(name) + ' is attached below as a regular file.]'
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
const NATIVE_NOTE_RE = /\[Native (?:audio|video|PDF document) (?:"(?:\\.|[^"\\])*") is attached directly below as native model input\.[^\]]*\]/g

const PROTOCOL_MEDIA_KINDS = new Map([
  ['chat', new Set(['audio', 'video', 'pdf'])],
  ['responses', new Set(['audio', 'video', 'pdf'])],
  ['anthropic', new Set(['video', 'pdf'])],
  ['google', new Set(['audio', 'video', 'pdf'])],
])

function modelAllowsKind(model, kind, settings, protocol = 'chat', modalities, provider) {
  const kinds = PROTOCOL_MEDIA_KINDS.get(protocol)
  if (!kinds || !kinds.has(kind)) return false
  return isMediaKindAllowed({ provider, model, kind, modalities, settings })
}

function markerKind(marker) {
  return marker?.kind === 'audio' ? 'audio' : marker?.kind === 'pdf' ? 'pdf' : 'video'
}

function fileNameOf(value) {
  return String(value).split('/').pop().split(String.fromCharCode(92)).pop()
}

async function scanTextMedia(text, ctx) {
  const { model, protocol, settings, modalities, provider, readMedia, readLocal, cwd, seenPaths, fits, spend } = ctx
  const additions = []
  const notes = []
  const notices = []
  let nextText = ''
  let cursor = 0
  let replaced = false
  // Text the local-path scanner may inspect: native notes are masked (they mention a
  // display filename that is not a user reference) and converted upload handles are
  // blanked below, so one attachment is never inlined twice.
  let residual = text.replace(NATIVE_NOTE_RE, match => ' '.repeat(match.length))

  if (settings.attachUserAttachments && typeof readMedia === 'function') {
    const handleRe = new RegExp(HANDLE_SOURCE, 'g')
    let m
    while ((m = handleRe.exec(text)) !== null) {
      let name, filePath
      try { name = JSON.parse('"' + m[1] + '"'); filePath = JSON.parse('"' + m[4] + '"') } catch { continue }
      const inferred = inferredMediaKind(filePath)
      if (!inferred) continue
      if (!inferred.supported) {
        notices.push(mediaFailureNotice({ name, kind: inferred.kind, reason: 'file format ' + JSON.stringify(extname(filePath).toLowerCase()) + ' is not supported', settings }))
        continue
      }
      const media = mediaKindForPath(filePath)
      const fail = reason => {
        try { seenPaths.add(resolve(filePath)) } catch {}
        notices.push(mediaFailureNotice({ name, kind: media.kind, reason, settings }))
      }
      if (!modelAllowsKind(model, media.kind, settings, protocol, modalities, provider)) {
        // Model/protocol capability is not a file-standard failure; keep legacy silent pass-through.
        try { seenPaths.add(resolve(filePath)) } catch {}
        continue
      }
      const maxBytes = maxBytesFor(media.kind, settings)
      if (Number(m[2]) > maxBytes) {
        fail('file size ' + Number(m[2]) + ' bytes (' + (Number(m[2]) / 1048576).toFixed(2) + ' MiB) exceeds the configured size limit' + (Number.isFinite(maxBytes) ? ' of ' + maxBytes + ' bytes (' + (maxBytes / 1048576).toFixed(2) + ' MiB)' : ''))
        continue
      }
      let data
      try { data = await readMedia({ path: filePath, bytes: Number(m[2]), digest: m[3], media, name, maxBytes }) } catch (error) {
        fail('the stored attachment could not be read or verified' + (error && error.message ? ': ' + error.message : ''))
        continue
      }
      const verdict = durationVerdict(data, media, settings)
      if (!verdict.allowed) { fail(verdict.reason || 'media duration exceeds the configured limit'); continue }
      if (!fits(data.byteLength)) {
        fail('adding this file (' + data.byteLength + ' bytes, ' + (data.byteLength / 1048576).toFixed(2) + ' MiB) would exceed the combined media size budget for one request')
        continue
      }
      nextText += text.slice(cursor, m.index) + nativeNote(media, name)
      cursor = handleRe.lastIndex
      replaced = true
      residual = residual.slice(0, m.index) + ' '.repeat(handleRe.lastIndex - m.index) + residual.slice(handleRe.lastIndex)
      spend(data.byteLength)
      try { seenPaths.add(resolve(filePath)) } catch {}
      additions.push({ media, data, name })
    }
  }

  if (settings.autoScanUserPaths && typeof readLocal === 'function') {
    const limits = { maxAudioBytes: maxBytesFor('audio', settings), maxVideoBytes: maxBytesFor('video', settings), maxPdfBytes: maxBytesFor('pdf', settings) }
    for (const candidate of extractMediaPathCandidates(residual)) {
      const absoluteCandidate = resolveUserMediaPath(candidate, cwd)
      const kindInfo = inferredMediaKind(absoluteCandidate)
      if (seenPaths.has(absoluteCandidate)) continue
      let local
      try { local = await readLocal(candidate, cwd, limits) } catch (error) {
        if (kindInfo) {
          try { seenPaths.add(absoluteCandidate) } catch {}
          let reason = (error && error.message) || 'file could not be read'
          if (/exceeds the size limit/i.test(reason)) {
            const maxBytes = maxBytesFor(kindInfo.kind, settings)
            let actual = ''
            try { const info = await stat(absoluteCandidate); actual = ' (' + info.size + ' bytes, ' + (info.size / 1048576).toFixed(2) + ' MiB)' } catch {}
            reason = 'file size' + actual + ' exceeds the configured size limit of ' + maxBytes + ' bytes (' + (maxBytes / 1048576).toFixed(2) + ' MiB)'
          }
          notices.push(mediaFailureNotice({ name: fileNameOf(absoluteCandidate), kind: kindInfo.kind, reason, settings }))
        }
        continue
      }
      if (!local?.media || !local?.data) continue
      if (seenPaths.has(absoluteCandidate) || seenPaths.has(local.path)) continue
      const base = fileNameOf(local.path)
      if (!modelAllowsKind(model, local.media.kind, settings, protocol, modalities, provider)) {
        seenPaths.add(absoluteCandidate); seenPaths.add(local.path)
        continue
      }
      const verdict = durationVerdict(local.data, local.media, settings)
      if (!verdict.allowed) {
        seenPaths.add(absoluteCandidate); seenPaths.add(local.path)
        notices.push(mediaFailureNotice({ name: base, kind: local.media.kind, reason: verdict.reason || 'media duration exceeds the configured limit', settings }))
        continue
      }
      if (!fits(local.data.byteLength)) {
        seenPaths.add(absoluteCandidate); seenPaths.add(local.path)
        notices.push(mediaFailureNotice({ name: base, kind: local.media.kind, reason: 'adding this file (' + local.data.byteLength + ' bytes, ' + (local.data.byteLength / 1048576).toFixed(2) + ' MiB) would exceed the combined media size budget for one request', settings }))
        continue
      }
      seenPaths.add(absoluteCandidate)
      seenPaths.add(local.path)
      spend(local.data.byteLength)
      additions.push({ media: local.media, data: local.data, name: base })
      notes.push(nativeNote(local.media, base))
    }
  }

  if (additions.length === 0 && notices.length === 0) return { text, notes: [], additions: [] }
  if (replaced) { nextText += text.slice(cursor); text = nextText }
  return { text, notes: notes.concat(notices), additions }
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
  const settings = options.settings?._bridgeNormalized ? options.settings : normalizeBridgeOptions(options.settings)
  const readLocal = options.readLocalMedia
  const cwd = typeof options.cwd === 'function' ? options.cwd() : options.cwd
  const budget = { spentBytes: 0 }
  const totalBudget = maxTotalBytes(settings)
  const ctx = {
    model, protocol, settings, modalities: options.modalities, provider: options.provider, readMedia, readLocal, cwd,
    seenPaths: new Set(),
    fits: bytes => budget.spentBytes + bytes <= totalBudget,
    spend: bytes => { budget.spentBytes += bytes },
    limits: { maxAudioBytes: maxBytesFor('audio', settings), maxVideoBytes: maxBytesFor('video', settings), maxPdfBytes: maxBytesFor('pdf', settings) },
    onNativePart: typeof options.onNativePart === 'function' ? options.onNativePart : undefined,
  }
  return ctx
}

export async function transformChatBody(body, readMedia, options = {}) {
  let changed = false
  let mediaCount = 0
  if (!Array.isArray(body?.messages)) return { changed, mediaCount }
  const settings0 = options.settings?._bridgeNormalized ? options.settings : normalizeBridgeOptions(options.settings)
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
      if (plan.additions.length === 0 && plan.notes.length === 0) { nextContent.push(part); continue }
      nextContent.push(plan.text === part.text ? part : { ...part, text: plan.text })
      for (const note of plan.notes) nextContent.push({ type: 'text', text: note })
      for (const a of plan.additions) nextContent.push(emitNativePart(ctx, a.media, a.data, 'chat', a.name))
      changed = true
      messageChanged = true
      mediaCount += plan.additions.length
    }
    if (messageChanged) message.content = nextContent
  }

  if (settings.attachToolResults && typeof readLocal === 'function') {
    // Chat Completions `tool` messages are text-only. Native media (audio, video, PDF)
    // travels in a `user` follow-up placed after the whole run of tool messages, so
    // parallel tool results keep their required adjacency to the assistant tool_calls.
    const nextMessages = []
    let followUps = []
    for (let ti = 0; ti < body.messages.length; ti++) {
      const message = body.messages[ti]
      if (message?.role !== 'tool') {
        if (followUps.length > 0) { nextMessages.push(...followUps); followUps = [] }
        nextMessages.push(message)
        continue
      }
      nextMessages.push(message)
      if (!settings.includeHistory && ti <= lastUserIndex) continue
      const texts = typeof message.content === 'string'
        ? [message.content]
        : Array.isArray(message.content)
          ? message.content.filter(p => p?.type === 'text' && typeof p.text === 'string').map(p => p.text)
          : []
      const marker = markerFromTexts(texts)
      if (!marker) continue
      if (Array.isArray(message.content) && message.content.some(p => p?.type === 'video_url' || p?.type === 'input_audio' || p?.type === 'file')) continue
      let local
      try { local = await readLocal(marker.path, ctx.cwd, limits) } catch { continue }
      if (!local?.media || !local?.data) continue
      const expectedKind = markerKind(marker)
      if (local.media.kind !== expectedKind || !modelAllowsKind(model, expectedKind, settings, 'chat', ctx.modalities, ctx.provider)) continue
      if (!durationVerdict(local.data, local.media, settings).allowed || !fits(local.data.byteLength)) continue
      spend(local.data.byteLength)
      const name = fileNameOf(marker.name ?? marker.path)
      const part = emitNativePart(ctx, local.media, local.data, 'chat', name)
      if (typeof message.content === 'string') message.content = [{ type: 'text', text: stripToolMarker(message.content) }]
      else if (Array.isArray(message.content)) message.content = message.content.map(p => p?.type === 'text' && typeof p.text === 'string' && p.text.includes(MEDIA_TOOL_TAG) ? { ...p, text: stripToolMarker(p.text) } : p)
      else continue
      followUps.push({ role: 'user', content: [
        { type: 'text', text: nativeNote(local.media, name) },
        part,
      ] })
      changed = true
      mediaCount += 1
    }
    if (followUps.length > 0) { nextMessages.push(...followUps); followUps = [] }
    if (changed) body.messages = nextMessages
  }

  if (changed && settings.injectGuidance) ensureGuidance(body.messages)
  return { changed, mediaCount }
}

export async function transformAnthropicBody(body, readMedia, options = {}) {
  let changed = false
  let mediaCount = 0
  if (!Array.isArray(body?.messages)) return { changed, mediaCount }
  const settings0 = options.settings?._bridgeNormalized ? options.settings : normalizeBridgeOptions(options.settings)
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
        if (plan.additions.length > 0 || plan.notes.length > 0) {
          newContent = [{ type: 'text', text: plan.text }]
          for (const note of plan.notes) newContent.push({ type: 'text', text: note })
          for (const a of plan.additions) newContent.push(emitNativePart(ctx, a.media, a.data, 'anthropic', a.name))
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
          if (plan.additions.length > 0 || plan.notes.length > 0) {
            newContent.push(plan.text === block.text ? block : { ...block, text: plan.text })
            for (const note of plan.notes) newContent.push({ type: 'text', text: note })
            for (const a of plan.additions) newContent.push(emitNativePart(ctx, a.media, a.data, 'anthropic', a.name))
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
          const expectedKind = markerKind(marker)
          if (!modelAllowsKind(model, expectedKind, settings, 'anthropic', ctx.modalities, ctx.provider)) continue
          let local
          try { local = await readLocal(marker.path, ctx.cwd, limits) } catch { continue }
          if (!local?.media || !local?.data || local.media.kind !== expectedKind) continue
          if (!durationVerdict(local.data, local.media, settings).allowed || !fits(local.data.byteLength)) continue
          spend(local.data.byteLength)
          if (typeof block.content === 'string') block.content = stripToolMarker(block.content)
          else if (Array.isArray(block.content)) block.content = block.content.map(b => b?.type === 'text' && typeof b.text === 'string' && b.text.includes(MEDIA_TOOL_TAG) ? { ...b, text: stripToolMarker(b.text) } : b)
          followUps.push({ role: 'user', content: [
            { type: 'text', text: nativeNote(local.media, fileNameOf(marker.name ?? marker.path)) },
            emitNativePart(ctx, local.media, local.data, 'anthropic', fileNameOf(marker.name ?? marker.path)),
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
  const settings0 = options.settings?._bridgeNormalized ? options.settings : normalizeBridgeOptions(options.settings)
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
        if (plan.additions.length > 0 || plan.notes.length > 0) {
          newParts.push(plan.text === part.text ? part : { ...part, text: plan.text })
          for (const note of plan.notes) newParts.push({ text: note })
          for (const a of plan.additions) newParts.push(emitNativePart(ctx, a.media, a.data, 'google', a.name))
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
          const expectedKind = markerKind(marker)
          if (modelAllowsKind(model, expectedKind, settings, 'google', ctx.modalities, ctx.provider)) {
            let local
            try { local = await readLocal(marker.path, ctx.cwd, limits) } catch {}
            if (local?.media && local?.data && local.media.kind === expectedKind && durationVerdict(local.data, local.media, settings).allowed && fits(local.data.byteLength)) {
              spend(local.data.byteLength)
              if (typeof fr.response === 'string') fr.response = stripToolMarker(fr.response)
              else if (fr.response && typeof fr.response === 'object') fr.response = Object.fromEntries(Object.entries(fr.response).map(([k, v]) => [k, typeof v === 'string' ? stripToolMarker(v) : v]))
              fr.parts = Array.isArray(fr.parts) ? fr.parts : []
              fr.parts.push(emitNativePart(ctx, local.media, local.data, 'google', fileNameOf(marker.name ?? marker.path)))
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
  const settings0 = options.settings?._bridgeNormalized ? options.settings : normalizeBridgeOptions(options.settings)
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
        if (plan.additions.length > 0 || plan.notes.length > 0) {
          const newContent = [{ type: 'input_text', text: plan.text }]
          for (const note of plan.notes) newContent.push({ type: 'input_text', text: note })
          for (const a of plan.additions) newContent.push(emitNativePart(ctx, a.media, a.data, 'responses', a.name))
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
            if (plan.additions.length > 0 || plan.notes.length > 0) {
              newContent.push(plan.text === part.text ? part : { ...part, text: plan.text })
              for (const note of plan.notes) newContent.push({ type: 'input_text', text: note })
              for (const a of plan.additions) newContent.push(emitNativePart(ctx, a.media, a.data, 'responses', a.name))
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
      if (partsList && partsList.some(p => p?.type === 'input_video' || p?.type === 'input_audio' || p?.type === 'input_file')) continue
      const expectedKind = markerKind(marker)
      if (!modelAllowsKind(model, expectedKind, settings, 'responses', ctx.modalities, ctx.provider)) continue
      let local
      try { local = await readLocal(marker.path, ctx.cwd, limits) } catch { continue }
      if (!local?.media || !local?.data || local.media.kind !== expectedKind) continue
      if (!durationVerdict(local.data, local.media, settings).allowed || !fits(local.data.byteLength)) continue
      spend(local.data.byteLength)
      const part = emitNativePart(ctx, local.media, local.data, 'responses', fileNameOf(marker.name ?? marker.path))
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

// Only media-rejection statuses retry. Other 4xx responses (401/403/404/429, etc.) are
// unrelated to media and must not trigger a second request. For 5xx error responses the
// body decides, using signals such as invalid_request_error or "file too large". Error
// bodies are tiny; successful responses are never read or cloned here.
const MEDIA_REJECTION_STATUSES = new Set([400, 413, 415, 422])
const MEDIA_ERROR_SIGNAL_RE = /invalid_request_error|invalid request|file[ _-]?too[ _-]?large|too large|payload too large|entity too large|request too large|unsupported (?:media|content|file)(?:[ _-]?type)?|unsupported (?:audio|video|file|media)(?:[ _-]?(?:format|type))?|media[ _-]?type[^"]{0,40}(?:not supported|unsupported|invalid)|(?:invalid|unsupported) (?:audio|video|media|file)(?:[ _-]?(?:format|type|data))?|file (?:type|format) (?:is )?(?:not supported|unsupported|invalid)|(?:file|media|audio|video)[a-z ]{0,30}(?:too large|exceeds?|size limit)|(?:exceeds?|exceeded) (?:the )?(?:maximum|max|size|limit)/i

function responseSucceeded(response) {
  if (!response) return false
  if (typeof response.ok === 'boolean') return response.ok
  return typeof response.status === 'number' && response.status >= 200 && response.status < 300
}

async function mediaRejectionReason(response) {
  if (!response || typeof response.status !== 'number' || responseSucceeded(response)) return undefined
  const status = response.status
  if (status >= 400 && status < 500) return MEDIA_REJECTION_STATUSES.has(status) ? 'HTTP ' + status : undefined
  if (status < 500) return undefined
  // Only the clone is read: the original response (and its body) stays intact so it
  // can be returned verbatim if the fallback also fails.
  let text = ''
  try { if (typeof response.clone === 'function') text = await response.clone().text() } catch {}
  const match = text.match(MEDIA_ERROR_SIGNAL_RE)
  return match ? 'HTTP ' + status + ' error signal ' + JSON.stringify(match[0].slice(0, 80)) : undefined
}

// Swap only the part objects our transform inserted for their ordinary-file counterparts
// and rewrite those media's native notes to regular-file notes. Nothing else in the body
// is touched: other media's notes, guidance and system text stay verbatim.
function applyRegularFileParts(root, tracked) {
  const replacements = new Map()
  const noteReplacements = new Map()
  const nativeParts = new Set()
  for (const entry of tracked) {
    if (entry?.part) nativeParts.add(entry.part)
    if (!entry?.part || !entry.fallback || samePart(entry.part, entry.fallback)) continue
    replacements.set(entry.part, entry.fallback)
    if (typeof entry.note === 'string' && typeof entry.regularNote === 'string' && entry.note !== entry.regularNote) {
      noteReplacements.set(entry.note, entry.regularNote)
    }
  }
  if (replacements.size === 0) return 0
  const rewriteNote = text => {
    let next = text
    for (const [from, to] of noteReplacements) {
      if (next.includes(from)) next = next.split(from).join(to)
    }
    return next
  }
  let replaced = 0
  const visit = value => {
    if (typeof value === 'string') return rewriteNote(value)
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const item = value[i]
        if (replacements.has(item)) { value[i] = replacements.get(item); replaced += 1 }
        else if (typeof item === 'string') value[i] = rewriteNote(item)
        else if (item && typeof item === 'object' && !nativeParts.has(item)) visit(item)
      }
      return value
    }
    if (!value || typeof value !== 'object') return value
    for (const key of Object.keys(value)) {
      const child = value[key]
      if (replacements.has(child)) { value[key] = replacements.get(child); replaced += 1 }
      else if (typeof child === 'string') { const next = rewriteNote(child); if (next !== child) value[key] = next }
      else if (child && typeof child === 'object' && !nativeParts.has(child)) visit(child)
    }
    return value
  }
  visit(root)
  return replaced
}

function logRegularFileFallback(options, message) {
  const line = 'dsh-multimodal-support: ' + message
  try {
    if (typeof options.logger?.warn === 'function') options.logger.warn(line)
    else console.error(line)
  } catch {}
}

export function createNativeMediaFetch(baseFetch, readMedia, options = {}) {
  return async function multimodalSupportFetch(input, init) {
    const rawSettings = typeof options.resolveSettings === 'function' ? options.resolveSettings() : options.settings
    const settings = rawSettings?._bridgeNormalized ? rawSettings : normalizeBridgeOptions(rawSettings)
    if (!settings.enableBridge) return baseFetch(input, init)
    const url = input instanceof Request ? input.url : String(input)
    const method = String(init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    if (method !== 'POST') return baseFetch(input, init)
    const protocol = bridgeProtocolForUrl(url, settings.targetHosts)
    if (!protocol) return baseFetch(input, init)
    const purpose = typeof options.resolvePurpose === 'function' ? options.resolvePurpose() : options.purpose
    if (purpose !== undefined && purpose !== null) return baseFetch(input, init)

    const requestSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const throwIfAborted = () => {
      if (!requestSignal?.aborted) return
      const error = new Error('The operation was aborted.')
      error.name = 'AbortError'
      throw error
    }
    throwIfAborted()
    const rawBody = await readBodyString(input, init)
    throwIfAborted()
    if (rawBody === undefined) return baseFetch(input, init)
    let body
    try { body = JSON.parse(rawBody) } catch { return baseFetch(input, init) }
    const model = protocol === 'google' ? googleModelFromUrl(url) : String(body?.model ?? '')
    if (!model) return baseFetch(input, init)
    let modalities
    let provider
    try {
      modalities = typeof options.resolveModalities === 'function' ? options.resolveModalities() : options.modalities
      provider = typeof options.resolveProvider === 'function' ? options.resolveProvider() : options.provider
    } catch {}
    const bridgeKinds = protocol === 'anthropic' ? ['video', 'pdf'] : ['audio', 'video', 'pdf']
    if (!bridgeKinds.some(kind => modelAllowsKind(model, kind, settings, protocol, modalities, provider))) return baseFetch(input, init)

    const tracked = []
    const transformOptions = {
      cwd: typeof options.resolveCwd === 'function' ? options.resolveCwd() : options.cwd,
      readLocalMedia: options.readLocalMedia,
      settings,
      model,
      provider,
      modalities,
      onNativePart: entry => { tracked.push(entry) },
    }
    let result
    try {
      if (protocol === 'chat') result = await transformChatBody(body, readMedia, transformOptions)
      else if (protocol === 'anthropic') result = await transformAnthropicBody(body, readMedia, transformOptions)
      else if (protocol === 'google') result = await transformGoogleBody(body, readMedia, transformOptions)
      else result = await transformResponsesBody(body, readMedia, transformOptions)
    } catch (error) {
      if (error?.name === 'AbortError' || requestSignal?.aborted) throw error
      options.logger?.warn?.('dsh-multimodal-support: request conversion failed; forwarding unchanged' + (error?.code ? ' (' + error.code + ')' : ''))
      return baseFetch(input, init)
    }
    throwIfAborted()
    if (!result.changed) return baseFetch(input, init)

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.delete('content-length')
    // Only what our transform actually inlined can trigger a fallback, and only when the
    // protocol's ordinary-file form differs from the native part (PDF parts already are
    // ordinary files; google has no second inline representation).
    const fallbackable = tracked.filter(entry => entry?.part && entry?.fallback && !samePart(entry.part, entry.fallback))
    const serialized = JSON.stringify(body)
    options.logger?.info?.('dsh-multimodal-support: attached ' + result.mediaCount + ' native media part(s) for ' + model)
    const send = payload => input instanceof Request
      ? baseFetch(new Request(input, { ...init, body: payload, headers }))
      : baseFetch(input, { ...init, body: payload, headers })

    throwIfAborted()
    const firstResponse = await send(serialized)
    if (fallbackable.length === 0) return firstResponse

    throwIfAborted()
    const reason = await mediaRejectionReason(firstResponse)
    throwIfAborted()
    if (!reason) return firstResponse

    logRegularFileFallback(options, 'upstream rejected native media input (' + reason + '); retrying once with ' + fallbackable.length + ' regular file part(s) for ' + model)
    const replaced = applyRegularFileParts(body, tracked)
    if (replaced === 0) return firstResponse

    let fallbackResponse
    try {
      throwIfAborted()
      fallbackResponse = await send(JSON.stringify(body))
    } catch (error) {
      if (error?.name === 'AbortError' || requestSignal?.aborted) throw error
      logRegularFileFallback(options, 'regular-file retry could not be sent (' + (error?.message || String(error)) + '); returning the original error')
      return firstResponse
    }
    if (!responseSucceeded(fallbackResponse)) {
      logRegularFileFallback(options, 'regular-file retry failed (HTTP ' + fallbackResponse?.status + '); returning the original error')
      try { await fallbackResponse?.body?.cancel?.() } catch {}
      return firstResponse
    }
    logRegularFileFallback(options, 'regular-file retry succeeded after ' + reason)
    return fallbackResponse
  }
}
