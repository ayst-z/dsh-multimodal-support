import { toHeaderList, mergeHeaderLists, headersToObject, resolveModelProfileProvider } from '../providers/request-profile.js'

export const KINDS = ['image', 'audio', 'video']
const PLAIN_SECRET_FIELDS = ['key', 'apiKey', 'secretId', 'SecretId', 'secretKey', 'SecretKey', 'token', 'secret']

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function clone(value) {
  return value === undefined ? undefined : structuredClone(value)
}

export function defaultPromptPresets() {
  return { image: [], audio: [], video: [] }
}

export function defaultImageDefaults(promptPresets = defaultPromptPresets()) {
  return {
    promptPresets, quality: 'high', auto: true, width: 1024, height: 1024,
    promptOptimization: true, outputLimit: true, proactiveRead: false,
  }
}

export function defaultActive() {
  return {
    image: { providerId: '', modelId: '' },
    audio: { providerId: '', modelId: '' },
    video: { providerId: '', modelId: '' },
  }
}

export function createEmptyConfig() {
  const promptPresets = defaultPromptPresets()
  return {
    version: 2, providers: [], active: defaultActive(),
    behavior: { outputLimit: true, proactiveRead: false, promptPresets, imageDefaults: defaultImageDefaults(promptPresets) },
  }
}

export function isV1Document(raw) {
  return record(raw) && raw.version !== 2 && (record(raw.image) || record(raw.audio) || record(raw.video))
}

export function normalizeV1Section(kind, raw) {
  const empty = kind === 'image'
    ? { version: 1, providers: [], active: { providerId: '', model: '' }, defaults: defaultImageDefaults() }
    : { providers: [], active: { providerId: '', model: '' }, outputLimit: true }
  if (!record(raw)) return empty
  const providers = Array.isArray(raw.providers) ? raw.providers.filter(record).map(clone) : []
  const active = { providerId: String(raw.active?.providerId || ''), model: String(raw.active?.model ?? '') }
  if (kind === 'image') {
    const defaults = { ...empty.defaults, ...(record(raw.defaults) ? clone(raw.defaults) : {}) }
    defaults.promptPresets = record(defaults.promptPresets) ? defaults.promptPresets : defaultPromptPresets()
    return { version: 1, providers, active, defaults }
  }
  return { providers, active, outputLimit: raw.outputLimit === undefined ? true : raw.outputLimit !== false }
}

export function normalizeCredentialsRefs(raw) {
  const input = record(raw) ? raw : {}
  const out = {}
  for (const key of ['keyRef', 'extraRef', 'secretIdRef', 'secretKeyRef', 'apiKeyEnv']) {
    if (typeof input[key] === 'string' && input[key].trim()) out[key] = input[key].trim()
  }
  return out
}

export function normalizeModelEntry(entry, kindFallback) {
  const src = record(entry) ? entry : {}
  const id = String(src.id ?? src.modelId ?? src.model ?? '').trim()
  const kind = KINDS.includes(src.kind) ? src.kind : kindFallback
  const clean = {}
  for (const [k, v] of Object.entries(src)) {
    if (!PLAIN_SECRET_FIELDS.includes(k)) clean[k] = clone(v)
  }
  return {
    ...clean,
    id,
    name: String(src.name ?? src.displayName ?? ''),
    kind,
    customFormat: src.customFormat === true,
    adapter: String(src.adapter || '').trim(),
    baseUrl: String(src.baseUrl || '').trim(),
    headers: toHeaderList(src.headers),
    options: record(src.options) ? clone(src.options) : {},
  }
}

export function normalizeProviderV2(item, index = 0) {
  const src = record(item) ? item : {}
  const clean = {}
  for (const [k, v] of Object.entries(src)) {
    if (!['models', 'credentials', 'defaultHeaders', ...PLAIN_SECRET_FIELDS].includes(k)) clean[k] = clone(v)
  }
  const credsInput = record(src.credentials) ? { ...src.credentials } : {}
  for (const key of ['keyRef', 'extraRef', 'secretIdRef', 'secretKeyRef', 'apiKeyEnv']) {
    if (credsInput[key] === undefined && src[key] !== undefined) credsInput[key] = src[key]
  }
  const models = (Array.isArray(src.models) ? src.models : [])
    .map(entry => normalizeModelEntry(typeof entry === 'string' ? { id: entry, name: entry } : entry, 'image'))
    .filter(entry => entry.id)
  // 去重（同 kind + id 保留首个，避免目录重复）。
  const seen = new Set()
  const uniqueModels = []
  for (const entry of models) {
    const key = entry.kind + ' ' + entry.id
    if (seen.has(key)) continue
    seen.add(key)
    uniqueModels.push(entry)
  }
  return {
    ...clean,
    id: String(src.id || '').trim() || 'provider-' + (index + 1),
    name: String(src.name ?? src.displayName ?? ''),
    credentials: normalizeCredentialsRefs(credsInput),
    defaultHeaders: toHeaderList(src.defaultHeaders !== undefined ? src.defaultHeaders : src.headers),
    adapter: String(src.adapter || src.protocol || '').trim(),
    protocol: String(src.protocol || src.adapter || '').trim(),
    baseUrl: String(src.baseUrl || '').trim(),
    models: uniqueModels,
  }
}

export function normalizeV2Config(raw) {
  const base = createEmptyConfig()
  if (!record(raw)) return base
  const b = record(raw.behavior) ? raw.behavior : {}
  const promptPresets = record(b.promptPresets) ? clone(b.promptPresets)
    : record(b.imageDefaults?.promptPresets) ? clone(b.imageDefaults.promptPresets) : defaultPromptPresets()
  const imageDefaults = { ...base.behavior.imageDefaults, ...(record(b.imageDefaults) ? clone(b.imageDefaults) : {}) }
  imageDefaults.promptPresets = promptPresets
  const behaviorClean = {}
  for (const [k, v] of Object.entries(b)) behaviorClean[k] = clone(v)
  const outputLimit = b.outputLimit !== false
  const outputLimits = { image: outputLimit, audio: outputLimit, video: outputLimit }
  if (record(b.outputLimits)) {
    for (const kind of KINDS) if (typeof b.outputLimits[kind] === 'boolean') outputLimits[kind] = b.outputLimits[kind]
  }
  const active = defaultActive()
  for (const kind of KINDS) {
    const a = record(raw.active?.[kind]) ? raw.active[kind] : {}
    active[kind] = {
      providerId: String(a.providerId || ''),
      modelId: String(a.modelId ?? a.model ?? ''),
    }
  }
  return {
    version: 2,
    providers: (Array.isArray(raw.providers) ? raw.providers : []).filter(record).map((item, i) => normalizeProviderV2(item, i)),
    active,
    behavior: {
      ...behaviorClean,
      outputLimit, outputLimits,
      proactiveRead: b.proactiveRead === true,
      promptPresets, imageDefaults,
    },
  }
}

export function migrateV1ToV2(v1raw) {
  const sections = {
    image: normalizeV1Section('image', v1raw?.image),
    audio: normalizeV1Section('audio', v1raw?.audio),
    video: normalizeV1Section('video', v1raw?.video),
  }
  const providers = []
  const byId = new Map()
  const active = defaultActive()
  for (const kind of KINDS) {
    const sec = sections[kind]
    active[kind] = { providerId: sec.active.providerId, modelId: sec.active.model }
    for (const sp of sec.providers) {
      let target = byId.get(String(sp.id))
      if (!target) {
        target = normalizeProviderV2({
          id: sp.id, name: sp.name,
          credentials: {
            keyRef: sp.keyRef || sp.apiKeyEnv, apiKeyEnv: sp.apiKeyEnv,
            extraRef: sp.extraRef, secretIdRef: sp.secretIdRef, secretKeyRef: sp.secretKeyRef,
          },
          defaultHeaders: sp.defaultHeaders !== undefined ? sp.defaultHeaders : sp.headers,
          adapter: sp.adapter || sp.protocol, protocol: sp.protocol || sp.adapter,
          baseUrl: sp.baseUrl, presetId: sp.presetId, protocolOptions: sp.protocolOptions,
          auth: sp.auth, optionalKey: sp.optionalKey, operations: sp.operations,
          customEndpoints: sp.customEndpoints, fields: sp.fields, options: sp.options,
        }, providers.length)
        providers.push(target)
        byId.set(target.id, target)
      }
      const modelIds = Array.isArray(sp.models)
        ? sp.models.map(item => (typeof item === 'string' ? item : String(item?.id || item?.model || ''))).filter(Boolean)
        : []
      for (const mid of modelIds) {
        if (target.models.some(entry => entry.kind === kind && entry.id === mid)) continue
        const entry = record(sp.modelOptions?.[mid]) ? clone(sp.modelOptions[mid]) : {}
        const promptOpt = entry.promptOptimization !== undefined ? entry.promptOptimization : sp.modelOptions?.[mid]?.promptOptimization
        const model = normalizeModelEntry({
          ...entry,
          id: mid,
          name: sp.names?.[mid] || entry.name || '',
          kind,
          customFormat: false,
          adapter: entry.adapter || sp.adapter || sp.protocol || '',
          baseUrl: entry.baseUrl || sp.baseUrl || '',
          headers: entry.headers || [],
          options: record(entry.options) ? entry.options : {},
          ...(entry.promptPresetId !== undefined || sp.promptPresetId !== undefined
            ? { promptPresetId: entry.promptPresetId ?? sp.promptPresetId } : {}),
          ...(promptOpt !== undefined ? { promptOptimization: promptOpt !== false } : {}),
        }, kind)
        target.models.push(model)
      }
    }
  }
  const rawDefaults = sections.image.defaults || {}
  const lI = rawDefaults.outputLimit !== false
  const lA = sections.audio.outputLimit !== false
  const lV = sections.video.outputLimit !== false
  const promptPresets = record(rawDefaults.promptPresets) ? clone(rawDefaults.promptPresets) : defaultPromptPresets()
  const imageDefaults = { ...clone(rawDefaults), promptPresets }
  return normalizeV2Config({
    version: 2, providers, active,
    behavior: {
      outputLimit: lI && lA && lV,
      outputLimits: { image: lI, audio: lA, video: lV },
      proactiveRead: rawDefaults.proactiveRead === true,
      promptPresets, imageDefaults,
    },
  })
}

export function moConfigsToV2(moImage, moMedia) {
  const v1 = {
    version: 1,
    image: normalizeV1Section('image', moImage),
    audio: normalizeV1Section('audio', moMedia?.audio),
    video: normalizeV1Section('video', moMedia?.video),
  }
  if (record(moMedia?.defaults)) v1.image.defaults = { ...v1.image.defaults, ...clone(moMedia.defaults) }
  return migrateV1ToV2(v1)
}

export function outputLimitForKind(configOrBehavior, kind) {
  const b = record(configOrBehavior?.behavior) ? configOrBehavior.behavior : (configOrBehavior || {})
  if (record(b.outputLimits) && typeof b.outputLimits[kind] === 'boolean') return b.outputLimits[kind]
  return b.outputLimit !== false
}

export function imageDefaultsOf(config) {
  const b = config?.behavior || {}
  const promptPresets = record(b.promptPresets) ? b.promptPresets : (b.imageDefaults?.promptPresets || defaultPromptPresets())
  return {
    ...defaultImageDefaults(promptPresets),
    ...(record(b.imageDefaults) ? clone(b.imageDefaults) : {}),
    promptPresets,
    outputLimit: b.outputLimit !== false,
    proactiveRead: b.proactiveRead === true,
  }
}

/** 把模型条目的每模型 promptPresetId / promptOptimization / 尺寸质量覆盖合并进默认参数。 */
export function defaultsForModel(imageDefaults, provider, modelId) {
  const out = { ...imageDefaults }
  const entry = provider?.modelOptions?.[String(modelId)]
  if (!record(entry)) return out
  if (entry.promptPresetId !== undefined) out.promptPresetId = entry.promptPresetId
  if (entry.promptOptimization !== undefined) out.promptOptimization = entry.promptOptimization !== false
  if (record(entry.options)) {
    const opts = entry.options
    if (typeof opts.quality === 'string' && opts.quality) out.quality = opts.quality
    if (typeof opts.size === 'string' && opts.size) out.preset = opts.size
  }
  return out
}

export function buildEngineProvider(p, kind, activeModelId = '') {
  const kindModels = (p.models || []).filter(m => m.kind === kind)
  const first = kindModels.find(m => m.id === activeModelId) || kindModels[0]
  const adapter = String(p.adapter || p.protocol || first?.adapter || '').trim()
  const protocol = String(p.protocol || p.adapter || first?.adapter || '').trim()
  const baseUrl = String(p.baseUrl || first?.baseUrl || '').trim()
  const modelOptions = {}
  const modelProfiles = {}
  const names = {}
  for (const m of kindModels) {
    modelOptions[m.id] = { ...m, options: m.options || {} }
    modelProfiles[m.id] = m
    names[m.id] = m.name || m.id
  }
  return {
    id: p.id, name: p.name,
    adapter, protocol, baseUrl,
    defaultHeaders: toHeaderList(p.defaultHeaders),
    headers: headersToObject(toHeaderList(p.defaultHeaders)),
    models: kindModels.map(m => m.id),
    modelOptions, modelProfiles, names,
    credentials: p.credentials || {},
    keyRef: p.credentials?.keyRef || p.keyRef || '',
    extraRef: p.credentials?.extraRef || p.extraRef || '',
    apiKeyEnv: p.credentials?.apiKeyEnv || p.credentials?.keyRef || p.apiKeyEnv || '',
    ...(p.auth ? { auth: p.auth } : {}),
    ...(p.optionalKey !== undefined ? { optionalKey: p.optionalKey } : {}),
    ...(p.presetId !== undefined ? { presetId: p.presetId } : {}),
    ...(p.protocolOptions ? { protocolOptions: clone(p.protocolOptions) } : {}),
    ...(p.operations ? { operations: clone(p.operations) } : {}),
    ...(p.customEndpoints ? { customEndpoints: clone(p.customEndpoints) } : {}),
    ...(p.fields ? { fields: clone(p.fields) } : {}),
    ...(p.options ? { options: clone(p.options) } : {}),
  }
}

const compatCache = new WeakMap()
/** 给现有 host 工具/提示词视图提供 v1 形状的 section 兼容层（由 v2 配置派生，不持久化）。 */
export function compatSections(config) {
  if (config && typeof config === 'object' && compatCache.has(config)) return compatCache.get(config)
  const active = config?.active || defaultActive()
  const behavior = config?.behavior || {}
  const out = { image: null, audio: null, video: null }
  for (const kind of KINDS) {
    const a = active[kind] || { providerId: '', modelId: '' }
    const list = []
    for (const p of config?.providers || []) {
      const eng = buildEngineProvider(p, kind, a.modelId)
      if (!eng.models.length && a.providerId !== p.id) continue
      list.push(eng)
    }
    if (kind === 'image') out.image = { providers: list, active: { providerId: a.providerId, model: a.modelId }, defaults: imageDefaultsOf(config) }
    else out[kind] = { providers: list, active: { providerId: a.providerId, model: a.modelId }, outputLimit: outputLimitForKind(behavior, kind) }
  }
  if (config && typeof config === 'object') compatCache.set(config, out)
  return out
}

export { resolveModelProfileProvider, mergeHeaderLists, headersToObject, toHeaderList }
