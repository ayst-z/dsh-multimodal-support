import { probeMediaDurationSeconds } from './duration.js'

export const DEFAULT_TARGET_HOSTS = ['opencode.ai', 'api.kimi.com', 'api.xiaomimimo.com', 'api.minimax.cn']
export const DEFAULT_SESSION_PROVIDERS = ['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']

export const BRIDGE_DEFAULTS = Object.freeze({
  enableBridge: true,
  autoScanUserPaths: true,
  attachUserAttachments: true,
  attachToolResults: true,
  injectGuidance: true,
  includeHistory: true,
  targetHosts: DEFAULT_TARGET_HOSTS,
  maxVideoSizeMiB: 0,
  maxAudioSizeMiB: 0,
  maxPdfSizeMiB: 0,
  maxVideoDurationSeconds: 600,
  maxAudioDurationSeconds: 1800,
  allowUnknownDuration: false,
  maxTotalMediaSizeMiB: 0,
  modelOverrides: [],
  disabledModels: [],
})

export const MEDIA_KINDS = Object.freeze(['video', 'audio', 'pdf'])

export const SESSION_DEFAULTS = Object.freeze({
  providers: DEFAULT_SESSION_PROVIDERS,
  matchHost: 'opencode.ai/inference/go',
  header: 'x-opencode-session',
  prefix: 'ses_dsh_',
  traceFile: '',
})

/** Read a value from a plain object or a schemastery .volatile() reference. */
export function unwrap(value) {
  return value !== null && typeof value === 'object' && typeof value.get === 'function' ? value.get() : value
}
function field(config, key) { return unwrap(config?.[key]) }
function boolOf(value, fallback) { return typeof value === 'boolean' ? value : fallback }
function numOf(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : fallback
}
function listOf(value, fallback) {
  if (!Array.isArray(value)) return [...fallback]
  return value.filter(v => typeof v === 'string' && v.trim().length > 0).map(v => v.trim())
}

export function normalizeHostName(raw) {
  let v = String(raw || '').trim().toLowerCase()
  if (!v) return ''
  v = v.replace(/^https?:\/\//, '').split('/')[0]
  return /^[a-z0-9.-]+(?::\d+)?$/.test(v) ? v.split(':')[0] : ''
}

export function normalizeBridgeOptions(config) {
  const targetHosts = [...new Set(listOf(field(config, 'targetHosts'), BRIDGE_DEFAULTS.targetHosts).map(normalizeHostName).filter(Boolean))]
  const out = {
    enableBridge: boolOf(field(config, 'enableBridge'), BRIDGE_DEFAULTS.enableBridge),
    autoScanUserPaths: boolOf(field(config, 'autoScanUserPaths'), BRIDGE_DEFAULTS.autoScanUserPaths),
    attachUserAttachments: boolOf(field(config, 'attachUserAttachments'), BRIDGE_DEFAULTS.attachUserAttachments),
    attachToolResults: boolOf(field(config, 'attachToolResults'), BRIDGE_DEFAULTS.attachToolResults),
    injectGuidance: boolOf(field(config, 'injectGuidance'), BRIDGE_DEFAULTS.injectGuidance),
    includeHistory: boolOf(field(config, 'includeHistory'), BRIDGE_DEFAULTS.includeHistory),
    targetHosts: targetHosts.length > 0 || Array.isArray(field(config, 'targetHosts')) ? targetHosts : [...BRIDGE_DEFAULTS.targetHosts],
    maxVideoSizeMiB: numOf(field(config, 'maxVideoSizeMiB'), BRIDGE_DEFAULTS.maxVideoSizeMiB, 4096),
    maxAudioSizeMiB: numOf(field(config, 'maxAudioSizeMiB'), BRIDGE_DEFAULTS.maxAudioSizeMiB, 1024),
    maxPdfSizeMiB: numOf(field(config, 'maxPdfSizeMiB'), BRIDGE_DEFAULTS.maxPdfSizeMiB, 1024),
    maxVideoDurationSeconds: numOf(field(config, 'maxVideoDurationSeconds'), BRIDGE_DEFAULTS.maxVideoDurationSeconds, 86400),
    maxAudioDurationSeconds: numOf(field(config, 'maxAudioDurationSeconds'), BRIDGE_DEFAULTS.maxAudioDurationSeconds, 86400),
    allowUnknownDuration: boolOf(field(config, 'allowUnknownDuration'), BRIDGE_DEFAULTS.allowUnknownDuration),
    maxTotalMediaSizeMiB: numOf(field(config, 'maxTotalMediaSizeMiB'), BRIDGE_DEFAULTS.maxTotalMediaSizeMiB, 1024),
    modelOverrides: listOf(field(config, 'modelOverrides'), BRIDGE_DEFAULTS.modelOverrides),
    disabledModels: listOf(field(config, 'disabledModels'), BRIDGE_DEFAULTS.disabledModels),
  }
  Object.defineProperty(out, '_bridgeNormalized', { value: true, enumerable: false })
  return out
}

function bridgeSettings(settings) {
  return settings?._bridgeNormalized ? settings : normalizeBridgeOptions(settings)
}

/**
 * Parse one modelOverrides entry "model: video,audio" or "provider/model: pdf".
 * Throws on empty input, missing/invalid target, empty or unknown modalities, or duplicate modalities.
 */
export function parseModelOverride(entry) {
  if (typeof entry !== 'string') throw new Error('modelOverrides entry must be a string')
  const text = entry.trim()
  if (text === '') throw new Error('modelOverrides entry must not be empty')
  const colon = text.indexOf(':')
  if (colon <= 0) throw new Error('modelOverrides entry must be "<model> or <provider>/<model>: modalities": ' + text)
  const target = text.slice(0, colon).trim()
  if (target === '' || /[\s,;]/.test(target)) throw new Error('invalid modelOverrides target "' + target + '"')
  let provider = null
  let model = target
  const slash = target.indexOf('/')
  if (slash !== -1) {
    if (target.indexOf('/', slash + 1) !== -1) throw new Error('modelOverrides target may contain at most one "/": ' + target)
    provider = target.slice(0, slash).trim()
    model = target.slice(slash + 1).trim()
    if (provider === '' || model === '') throw new Error('modelOverrides target must be "provider/model": ' + target)
  }
  const rawKinds = text.slice(colon + 1).split(',').map(k => k.trim())
  if (rawKinds.length === 0 || rawKinds.some(k => !MEDIA_KINDS.includes(k))) {
    throw new Error('modelOverrides modalities must be video, audio, or pdf: ' + text)
  }
  if (new Set(rawKinds).size !== rawKinds.length) throw new Error('duplicate modality in modelOverrides entry: ' + text)
  return { target: target.toLowerCase(), provider: provider === null ? null : provider.toLowerCase(), model: model.toLowerCase(), kinds: rawKinds }
}

/** Kinds granted by modelOverrides entries matching (provider, model). Invalid raw entries are ignored. */
export function modelOverrideKinds(list, provider, model) {
  const kinds = new Set()
  if (!Array.isArray(list) || typeof model !== 'string' || model === '') return kinds
  const p = typeof provider === 'string' ? provider.toLowerCase() : ''
  const m = model.toLowerCase()
  for (const entry of list) {
    let parsed
    try { parsed = parseModelOverride(entry) } catch { continue }
    if (parsed.provider !== null) {
      if (p !== '' && parsed.provider === p && parsed.model === m) for (const k of parsed.kinds) kinds.add(k)
    } else if (parsed.model === m) {
      for (const k of parsed.kinds) kinds.add(k)
    }
  }
  return kinds
}

export function isModelDisabled(provider, model, settings) {
  if (typeof model !== 'string' || model === '') return false
  const disabled = bridgeSettings(settings).disabledModels.map(d => d.toLowerCase())
  const m = model.toLowerCase()
  const full = typeof provider === 'string' && provider !== '' ? (provider.toLowerCase() + '/' + m) : null
  return disabled.includes(m) || (full !== null && disabled.includes(full))
}

/**
 * Modality gate shared by tools and bridge transforms (before the per-protocol wire matrix):
 * not disabledModels AND (declared input modality OR matching modelOverrides entry).
 */
export function isMediaKindAllowed({ provider, model, kind, modalities, settings }) {
  if (!MEDIA_KINDS.includes(kind) || isModelDisabled(provider, model, settings)) return false
  if (Array.isArray(modalities) && modalities.includes(kind)) return true
  if (modalities instanceof Set && modalities.has(kind)) return true
  return modelOverrideKinds(bridgeSettings(settings).modelOverrides, provider, model).has(kind)
}

export function normalizeSessionOptions(config) {
  return {
    providers: listOf(field(config, 'providers'), SESSION_DEFAULTS.providers),
    matchHost: typeof field(config, 'matchHost') === 'string' ? field(config, 'matchHost') : SESSION_DEFAULTS.matchHost,
    header: (typeof field(config, 'header') === 'string' && field(config, 'header').trim()) || SESSION_DEFAULTS.header,
    prefix: typeof field(config, 'prefix') === 'string' ? field(config, 'prefix') : SESSION_DEFAULTS.prefix,
    traceFile: typeof field(config, 'traceFile') === 'string' ? field(config, 'traceFile') : SESSION_DEFAULTS.traceFile,
  }
}

export function maxBytesFor(kind, settings) {
  const s = settings || BRIDGE_DEFAULTS
  const mib = kind === 'audio' ? s.maxAudioSizeMiB : kind === 'pdf' ? s.maxPdfSizeMiB : s.maxVideoSizeMiB
  return mib > 0 ? Math.floor(mib * 1024 * 1024) : Number.POSITIVE_INFINITY
}
export function maxTotalBytes(settings) {
  const mib = settings?.maxTotalMediaSizeMiB ?? BRIDGE_DEFAULTS.maxTotalMediaSizeMiB
  return mib > 0 ? Math.floor(mib * 1024 * 1024) : Number.POSITIVE_INFINITY
}

/** Human-readable MiB limit label used in model-facing media standards. */
export function mediaSizeLabel(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'unlimited'
  const mib = bytes / (1024 * 1024)
  return (Number.isInteger(mib) ? String(mib) : mib.toFixed(1)) + ' MiB'
}

/** Model-facing accepted media standards: file formats, duration and size limits. */
export function mediaStandardsHint(kind, rawSettings) {
  const settings = bridgeSettings(rawSettings || {})
  const one = k => {
    const formats = k === 'video' ? '.mp4, .mov, .avi' : k === 'audio' ? '.mp3, .wav, .m4a, .aac' : '.pdf'
    const maxSeconds = k === 'video' ? settings.maxVideoDurationSeconds : k === 'audio' ? settings.maxAudioDurationSeconds : 0
    const duration = maxSeconds > 0 ? maxSeconds + ' s' : 'unlimited'
    return 'Media call standard for ' + (k === 'pdf' ? 'PDF' : k) + ' input — file formats: ' + formats + '; maximum duration: ' + duration + '; maximum size: ' + mediaSizeLabel(maxBytesFor(k, settings)) + ' per file; combined media budget per request: ' + mediaSizeLabel(maxTotalBytes(settings)) + '.'
  }
  if (kind === 'video' || kind === 'audio' || kind === 'pdf') return one(kind)
  return ['video', 'audio', 'pdf'].map(one).join(' ')
}

/** Explain why one uploaded/local media file was not attached natively, then state the call standards. */
export function mediaFailureNotice({ name, kind, reason, settings }) {
  const label = kind === 'pdf' ? 'PDF document' : kind
  return '[Media attachment ' + JSON.stringify(String(name || 'file')) + ' was not attached as native ' + label + ' input: ' + String(reason || 'media conversion failed') + '. ' + mediaStandardsHint(kind, settings) + ' Tell the user this file could not be passed natively and which standard failed; ask them to convert or shorten the file, or adjust the bridge limits in Settings.]'
}

export function durationVerdict(data, media, settings) {
  if (media?.kind === 'pdf') return { allowed: true }
  const limit = media?.kind === 'audio' ? settings.maxAudioDurationSeconds : settings.maxVideoDurationSeconds
  if (!(limit > 0)) return { allowed: true }
  const seconds = probeMediaDurationSeconds(data, media)
  if (typeof seconds === 'number' && Number.isFinite(seconds)) {
    if (seconds > limit + 1e-6) return { allowed: false, seconds, reason: 'media duration ' + seconds.toFixed(1) + 's exceeds the configured limit of ' + limit + 's' }
    return { allowed: true, seconds }
  }
  return settings.allowUnknownDuration
    ? { allowed: true }
    : { allowed: false, reason: 'media duration could not be read and allowUnknownDuration is disabled' }
}
