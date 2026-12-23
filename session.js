import { appendFileSync } from 'node:fs'
import { normalizeSessionOptions, unwrap } from './options.js'

export const DEFAULT_SESSION_PROVIDERS = ['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']

/** Wire protocols a header rule can select, using the public rule vocabulary. */
export const SESSION_HEADER_PROTOCOLS = Object.freeze(['openai-chat', 'openai-responses', 'anthropic-messages', 'google-generative-ai'])

// pi-ai names the Chat Completions protocol 'openai-completions'; rules use the friendlier 'openai-chat'.
const PROTOCOL_NAMES = Object.freeze({
  'openai-chat': 'openai-chat',
  'openai-completions': 'openai-chat',
  'openai-responses': 'openai-responses',
  'anthropic-messages': 'anthropic-messages',
  'google-generative-ai': 'google-generative-ai',
})

const RULE_KEYS = Object.freeze({
  provider: 'providers', providers: 'providers',
  host: 'matchHost', matchhost: 'matchHost',
  protocol: 'protocols', protocols: 'protocols',
  header: 'header', value: 'value',
})

const TEMPLATE_TOKENS = new Set(['sessionId', 'prefix', 'provider', 'model'])
const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

export function formatSessionHeaderValue(prefix, sessionId) {
  const clean = String(sessionId).replace(/^session-/, '').replace(/[^A-Za-z0-9_-]/g, '_')
  return prefix + clean
}

export const sessionHeaderValue = formatSessionHeaderValue

/** Canonical protocol name for a rule token, api identifier or hint; '' when unknown. */
export function normalizeSessionProtocol(value) {
  if (typeof value !== 'string') return ''
  return PROTOCOL_NAMES[value.trim().toLowerCase()] ?? ''
}

function validateTemplate(template) {
  const tokens = template.match(/\{[^{}]*\}/g) ?? []
  for (const token of tokens) {
    const name = token.slice(1, -1)
    if (!TEMPLATE_TOKENS.has(name)) {
      throw new Error(`unknown placeholder "${token}" (supported: {sessionId}, {prefix}, {provider}, {model})`)
    }
  }
}

/**
 * Parse one compact rule line:
 *   providers=a,b;host=substring;protocols=openai-chat,...;header=X-Name;value={prefix}{sessionId}
 * Keys are case-insensitive; provider(s), host/matchHost and protocol(s) are optional conditions,
 * header and value are required. Throws an Error describing the first defect.
 */
export function parseSessionHeaderRule(text) {
  if (typeof text !== 'string') throw new Error('rule must be a string')
  const source = text.trim()
  if (source === '') throw new Error('rule is empty')
  const fields = {}
  for (const part of source.split(';')) {
    const piece = part.trim()
    if (piece === '') continue
    const eq = piece.indexOf('=')
    if (eq <= 0) throw new Error(`expected key=value, got "${piece}"`)
    const rawKey = piece.slice(0, eq).trim()
    const value = piece.slice(eq + 1).trim()
    const key = RULE_KEYS[rawKey.toLowerCase()]
    if (key === undefined) throw new Error(`unknown key "${rawKey}"`)
    if (Object.prototype.hasOwnProperty.call(fields, key)) throw new Error(`duplicate key "${rawKey}"`)
    if (value === '') throw new Error(`empty value for "${rawKey}"`)
    fields[key] = value
  }
  if (fields.header === undefined) throw new Error('missing header')
  if (!HEADER_NAME_PATTERN.test(fields.header)) throw new Error(`invalid header name "${fields.header}"`)
  if (fields.value === undefined) throw new Error('missing value')
  validateTemplate(fields.value)
  const providers = fields.providers === undefined ? [] : fields.providers.split(',').map(v => v.trim()).filter(Boolean)
  if (fields.providers !== undefined && providers.length === 0) throw new Error('providers must name at least one provider')
  const protocols = []
  if (fields.protocols !== undefined) {
    for (const token of fields.protocols.split(',')) {
      const raw = token.trim()
      if (raw === '') throw new Error('empty protocol name')
      const protocol = normalizeSessionProtocol(raw)
      if (protocol === '') throw new Error(`unknown protocol "${raw}" (expected ${SESSION_HEADER_PROTOCOLS.join(', ')})`)
      if (!protocols.includes(protocol)) protocols.push(protocol)
    }
  }
  return { providers, matchHost: fields.matchHost ?? '', protocols, header: fields.header, value: fields.value, legacy: false }
}

/**
 * Validate a rule string list (one rule per array entry); blank entries are ignored.
 * Throws with the 1-based rule number. Kept self-contained on purpose: schemastery serializes
 * transform callbacks with Function.prototype.toString(), and the settings service rebuilds the
 * schema from that source to serve forms, so this function must not reference module bindings.
 */
export function validateSessionHeaderRules(rules) {
  if (!Array.isArray(rules)) throw new Error('rules must be a list of rule strings')
  const ruleKeys = { provider: 'providers', providers: 'providers', host: 'matchHost', matchhost: 'matchHost', protocol: 'protocols', protocols: 'protocols', header: 'header', value: 'value' }
  const ruleProtocols = { 'openai-chat': 1, 'openai-completions': 1, 'openai-responses': 1, 'anthropic-messages': 1, 'google-generative-ai': 1 }
  const ruleTokens = { sessionId: 1, prefix: 1, provider: 1, model: 1 }
  rules.forEach((line, index) => {
    if (typeof line !== 'string') throw new Error('rule ' + (index + 1) + ': must be a string')
    const text = line.trim()
    if (text === '') return
    try {
      const fields = {}
      for (const part of text.split(';')) {
        const piece = part.trim()
        if (piece === '') continue
        const eq = piece.indexOf('=')
        if (eq <= 0) throw new Error('expected key=value, got "' + piece + '"')
        const rawKey = piece.slice(0, eq).trim()
        const value = piece.slice(eq + 1).trim()
        const key = ruleKeys[rawKey.toLowerCase()]
        if (key === undefined) throw new Error('unknown key "' + rawKey + '"')
        if (Object.prototype.hasOwnProperty.call(fields, key)) throw new Error('duplicate key "' + rawKey + '"')
        if (value === '') throw new Error('empty value for "' + rawKey + '"')
        fields[key] = value
      }
      if (fields.header === undefined) throw new Error('missing header')
      if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(fields.header)) throw new Error('invalid header name "' + fields.header + '"')
      if (fields.value === undefined) throw new Error('missing value')
      const tokens = fields.value.match(/\{[^{}]*\}/g) || []
      for (const token of tokens) {
        if (!ruleTokens[token.slice(1, -1)]) throw new Error('unknown placeholder "' + token + '" (supported: {sessionId}, {prefix}, {provider}, {model})')
      }
      if (fields.providers !== undefined && fields.providers.split(',').map(v => v.trim()).filter(Boolean).length === 0) throw new Error('providers must name at least one provider')
      if (fields.protocols !== undefined) {
        for (const token of fields.protocols.split(',')) {
          const raw = token.trim()
          if (raw === '') throw new Error('empty protocol name')
          if (ruleProtocols[raw.toLowerCase()] === undefined) throw new Error('unknown protocol "' + raw + '" (expected openai-chat, openai-responses, anthropic-messages, google-generative-ai)')
        }
      }
    } catch (error) { throw new Error('rule ' + (index + 1) + ': ' + (error && error.message ? error.message : String(error))) }
  })
  return rules
}

function splitRuleLines(raw) {
  const lines = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/\r?\n/) : []
  return lines.filter(line => typeof line === 'string').map(line => line.trim()).filter(Boolean)
}

/** Parse stored rule lines, silently dropping defects (the schema already rejects them at save time). */
export function parseSessionHeaderRules(raw) {
  const rules = []
  for (const line of splitRuleLines(raw)) {
    try { rules.push(parseSessionHeaderRule(line)) } catch {}
  }
  return rules
}

/** Expand a rule value template. {sessionId} reuses the legacy sanitize rule; {provider}/{model} are made header-safe. */
export function expandSessionHeaderTemplate(template, context = {}) {
  const safe = value => value === undefined || value === null ? '' : String(value).replace(/[\u0000-\u001f\u007f]/g, '_')
  const values = {
    sessionId: context.sessionId === undefined || context.sessionId === null ? '' : formatSessionHeaderValue('', context.sessionId),
    prefix: safe(context.prefix),
    provider: safe(context.provider),
    model: safe(context.model),
  }
  return String(template).replace(/\{(sessionId|prefix|provider|model)\}/g, (_match, name) => values[name])
}

/** Legacy default rule built from the five original fields; it keeps their historical OR matching. */
function legacyRule(legacy) {
  return { providers: legacy.providers, matchHost: legacy.matchHost, protocols: [], header: legacy.header, value: '{prefix}{sessionId}', legacy: true }
}

/** Normalized session header settings: legacy fields plus the effective rule list. */
export function normalizeSessionHeaderOptions(config) {
  const legacy = normalizeSessionOptions(config)
  const rawRules = splitRuleLines(unwrap(config?.rules))
  const explicit = rawRules.length > 0
  return { ...legacy, rules: explicit ? parseSessionHeaderRules(rawRules) : [legacyRule(legacy)], explicitRules: explicit }
}

/** Infer a wire protocol from baseURL shape. Only unambiguous endpoint features are used; generic /v1 bases stay unknown. */
export function inferSessionProtocolFromBaseURL(baseURL) {
  if (typeof baseURL !== 'string') return ''
  const url = baseURL.trim().toLowerCase()
  if (url === '') return ''
  if (url.includes('chat/completions')) return 'openai-chat'
  if (/\/responses(?:[/?#]|$)/.test(url)) return 'openai-responses'
  if (url.includes('anthropic')) return 'anthropic-messages'
  if (url.includes('generativelanguage') || url.includes('/v1beta') || url.includes('/google') || url.includes('gemini')
    || url.includes(':generatecontent') || url.includes(':streamgeneratecontent')) return 'google-generative-ai'
  return ''
}

/** Protocol of one request: explicit field, then an injected route resolver, then baseURL features. */
export function resolveSessionRequestProtocol(request, resolver) {
  if (request === null || typeof request !== 'object') return ''
  const direct = normalizeSessionProtocol(request.protocol) || normalizeSessionProtocol(request.api) || normalizeSessionProtocol(request.wireProtocol)
  if (direct !== '') return direct
  if (typeof resolver === 'function') {
    try {
      const resolved = normalizeSessionProtocol(resolver(request))
      if (resolved !== '') return resolved
    } catch {}
  }
  return inferSessionProtocolFromBaseURL(request.baseURL)
}

/**
 * Read wire protocols declared by live llm-pi-ai route profiles through the Cordis loader.
 * The request-headers context carries no protocol, so this best-effort lookup supplies the route's
 * configured `api`; absent loader access or undeclared catalog defaults leave the map empty.
 */
export function readPiAiRouteProtocols(ctx) {
  const protocols = new Map()
  let loader
  try {
    loader = typeof ctx?.get === 'function' ? ctx.get('loader') : undefined
    loader ??= ctx?.loader
  } catch { return protocols }
  if (!loader || typeof loader.entries !== 'function') return protocols
  let entries = []
  try { entries = [...loader.entries()] } catch { return protocols }
  for (const entry of entries) {
    try {
      const options = entry?.options
      const name = options?.name
      const id = options?.id
      if (!(typeof name === 'string' && name.includes('dsh-llm-pi-ai')) && id !== 'llm-pi-ai') continue
      const config = entry?.fiber?.effectiveConfig
      if (config === null || typeof config !== 'object') continue
      const providers = unwrap(config.providers)
      if (providers !== null && typeof providers === 'object' && !Array.isArray(providers)) {
        for (const [provider, rawProfile] of Object.entries(providers)) {
          const profile = unwrap(rawProfile)
          const protocol = normalizeSessionProtocol(unwrap(profile?.api))
          if (protocol !== '') protocols.set(provider, protocol)
        }
      }
      const rowProvider = unwrap(config.provider)
      if (typeof rowProvider === 'string') {
        const protocol = normalizeSessionProtocol(unwrap(config.api))
        if (protocol !== '') protocols.set(rowProvider, protocol)
      }
    } catch {}
  }
  return protocols
}

/** Protocol hint for one request from the live llm-pi-ai route declarations ('' when unknown). */
export function resolvePiAiProtocol(ctx, request) {
  if (request === null || typeof request !== 'object' || typeof request.provider !== 'string') return ''
  try { return readPiAiRouteProtocols(ctx).get(request.provider) ?? '' } catch { return '' }
}

function ruleMatches(rule, request, protocol) {
  const baseURL = typeof request?.baseURL === 'string' ? request.baseURL : ''
  if (rule.legacy === true) {
    const matchedProvider = rule.providers.includes(request?.provider)
    const matchedHost = rule.matchHost !== '' && baseURL.includes(rule.matchHost)
    return matchedProvider || matchedHost
  }
  if (rule.providers.length > 0 && !rule.providers.includes(request?.provider)) return false
  if (rule.matchHost !== '' && !baseURL.includes(rule.matchHost)) return false
  if (rule.protocols.length > 0 && !(protocol !== '' && rule.protocols.includes(protocol))) return false
  return true
}

/** Inject per-conversation headers from rule lines; reads volatile settings live on each request. */
export function applySessionHeader(ctx, configOrGetter = {}, options = {}) {
  const current = () => normalizeSessionHeaderOptions(typeof configOrGetter === 'function' ? configOrGetter() : configOrGetter)
  const resolver = typeof options?.resolveProtocol === 'function' ? options.resolveProtocol : undefined
  ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
    try {
      const cfg = current()
      const sessionId = request?.sessionId
      if (sessionId && cfg.rules.length > 0 && headers && typeof headers.set === 'function') {
        const protocol = resolveSessionRequestProtocol(request, resolver)
        const writes = new Map()
        for (const rule of cfg.rules) {
          if (!ruleMatches(rule, request, protocol)) continue
          const value = expandSessionHeaderTemplate(rule.value, { prefix: cfg.prefix, sessionId, provider: request?.provider, model: request?.model })
          writes.set(rule.header.toLowerCase(), { header: rule.header, value })
        }
        for (const { header, value } of writes.values()) {
          try { headers.set(header, value) } catch { continue }
          if (cfg.traceFile) {
            try {
              appendFileSync(cfg.traceFile, JSON.stringify({ provider: request?.provider, model: request?.model, baseURL: request?.baseURL, header, value }) + '\n', 'utf8')
            } catch {}
          }
        }
      }
    } catch {}
    return next()
  })
}
