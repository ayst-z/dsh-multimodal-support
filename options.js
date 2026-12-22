import { probeMediaDurationSeconds } from './duration.js'

export const DEFAULT_TARGET_HOSTS = ['opencode.ai', 'api.kimi.com', 'api.xiaomimimo.com', 'api.minimax.cn']
export const DEFAULT_SESSION_PROVIDERS = ['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']
/** Routes whose requests the bridge can actually rewrite. */
export const DEFAULT_VIDEO_PROVIDERS = ['opencode-go', 'opencode-go-messages', 'opencode-go-google', 'kimi-coding', 'xiaomi', 'minimax']
export const DEFAULT_AUDIO_PROVIDERS = ['opencode-go', 'opencode-go-google', 'xiaomi']

export const VIDEO_MODEL_LIST = [
  'glm-5.3-flash', 'kimi-k3', 'kimi-k3.1-pro', 'kimi-k3.1-pro-fast', 'kimi-k3.2-flash',
  'mimo-v2.6-flash', 'mimo-v2.6-pro', 'mimo-v2.6-pro-ultraspeed',
  'minimax-m3', 'minimax-m3.1-flash', 'minimax-m4',
  'qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-plus', 'qwen4-max',
  'gemini-4-argon', 'step-5',
  'kimi-for-coding', 'kimi-for-coding-highspeed', 'k3', 'k3.1-pro', 'k3.1-pro-highspeed', 'k3.2-flash',
]
export const AUDIO_MODEL_LIST = ['mimo-v2.6-flash', 'mimo-v2.6-pro', 'mimo-v2.6-pro-ultraspeed', 'gemini-4-argon']

export const BRIDGE_DEFAULTS = Object.freeze({
  enableBridge: true,
  autoScanUserPaths: true,
  attachUserAttachments: true,
  attachToolResults: true,
  injectGuidance: true,
  includeHistory: true,
  targetHosts: DEFAULT_TARGET_HOSTS,
  maxVideoSizeMiB: 40,
  maxAudioSizeMiB: 20,
  maxVideoDurationSeconds: 600,
  maxAudioDurationSeconds: 1800,
  allowUnknownDuration: false,
  maxTotalMediaSizeMiB: 80,
  extraVideoModels: [],
  extraAudioModels: [],
  disabledModels: [],
})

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
    maxVideoDurationSeconds: numOf(field(config, 'maxVideoDurationSeconds'), BRIDGE_DEFAULTS.maxVideoDurationSeconds, 86400),
    maxAudioDurationSeconds: numOf(field(config, 'maxAudioDurationSeconds'), BRIDGE_DEFAULTS.maxAudioDurationSeconds, 86400),
    allowUnknownDuration: boolOf(field(config, 'allowUnknownDuration'), BRIDGE_DEFAULTS.allowUnknownDuration),
    maxTotalMediaSizeMiB: numOf(field(config, 'maxTotalMediaSizeMiB'), BRIDGE_DEFAULTS.maxTotalMediaSizeMiB, 1024),
    extraVideoModels: listOf(field(config, 'extraVideoModels'), BRIDGE_DEFAULTS.extraVideoModels),
    extraAudioModels: listOf(field(config, 'extraAudioModels'), BRIDGE_DEFAULTS.extraAudioModels),
    disabledModels: listOf(field(config, 'disabledModels'), BRIDGE_DEFAULTS.disabledModels),
  }
  const disabled = new Set(out.disabledModels.map(m => m.toLowerCase()))
  const videos = new Set(VIDEO_MODEL_LIST.map(m => m.toLowerCase()))
  const audios = new Set(AUDIO_MODEL_LIST.map(m => m.toLowerCase()))
  for (const m of out.extraVideoModels) videos.add(m.toLowerCase())
  for (const m of out.extraAudioModels) audios.add(m.toLowerCase())
  for (const m of disabled) { videos.delete(m); audios.delete(m) }
  Object.defineProperty(out, '_videoSet', { value: videos, enumerable: false })
  Object.defineProperty(out, '_audioSet', { value: audios, enumerable: false })
  return out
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

export function isVideoModelAllowed(model, settings) {
  const s = settings?._videoSet ? settings : normalizeBridgeOptions(settings)
  return typeof model === 'string' && s._videoSet.has(model.toLowerCase())
}
export function isAudioModelAllowed(model, settings) {
  const s = settings?._audioSet ? settings : normalizeBridgeOptions(settings)
  return typeof model === 'string' && s._audioSet.has(model.toLowerCase())
}

export function maxBytesFor(kind, settings) {
  const s = settings || BRIDGE_DEFAULTS
  const mib = kind === 'audio' ? s.maxAudioSizeMiB : s.maxVideoSizeMiB
  return mib > 0 ? Math.floor(mib * 1024 * 1024) : Number.POSITIVE_INFINITY
}
export function maxTotalBytes(settings) {
  const mib = settings?.maxTotalMediaSizeMiB ?? BRIDGE_DEFAULTS.maxTotalMediaSizeMiB
  return mib > 0 ? Math.floor(mib * 1024 * 1024) : Number.POSITIVE_INFINITY
}

export function durationVerdict(data, media, settings) {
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
