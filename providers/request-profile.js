/**
 * 配置契约 v2 的模型请求档案解析与请求头合并（纯函数，host 与引擎层共用）。
 *
 * 规则（用户拍板）：
 * - 供应商（账号）持有默认 adapter/protocol、baseUrl 与 defaultHeaders。
 * - 模型条目 customFormat !== true（默认 false）：引擎完全使用供应商默认 adapter/baseUrl，请求头只用 defaultHeaders。
 * - customFormat === true：模型 adapter/baseUrl 非空时覆盖供应商默认；请求头为 defaultHeaders 与模型 headers 的合并（同名大小写不敏感，模型级覆盖值）。
 */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function toHeaderList(input) {
  if (Array.isArray(input)) {
    const out = []
    for (const item of input) {
      if (Array.isArray(item) && item.length >= 2) {
        const name = String(item[0] ?? '').trim()
        if (name) out.push({ name, value: String(item[1] ?? '') })
      } else if (isRecord(item)) {
        const name = String(item.name ?? item.key ?? '').trim()
        if (name) out.push({ name, value: String(item.value ?? '') })
      }
    }
    return out
  }
  if (isRecord(input)) {
    return Object.entries(input)
      .filter(([name]) => String(name).trim())
      .map(([name, value]) => ({ name: String(name).trim(), value: String(value ?? '') }))
  }
  return []
}

export function mergeHeaderLists(...lists) {
  const order = []
  const map = new Map()
  for (const list of lists) {
    for (const entry of toHeaderList(list)) {
      const key = entry.name.toLowerCase()
      if (!map.has(key)) order.push(key)
      map.set(key, { name: entry.name, value: entry.value })
    }
  }
  return order.map(key => map.get(key))
}

export function headersToObject(list) {
  const out = {}
  for (const entry of toHeaderList(list)) out[entry.name] = entry.value
  return out
}

export function mergeHeaderMaps(...sources) {
  return headersToObject(mergeHeaderLists(...sources))
}

/**
 * 解析模型请求档案的三元组（adapter/protocol、baseUrl、合并后的 headers 数组）。
 * modelEntry 可省略：此时优先从 provider.modelProfiles[modelId] 查找，否则使用供应商默认。
 */
export function resolveModelProfileParts(provider = {}, modelId = '', modelEntry) {
  const entry = modelEntry || (isRecord(provider.modelProfiles) ? provider.modelProfiles[String(modelId)] : undefined)
  const providerAdapter = String(provider.adapter || provider.protocol || '').trim()
  const providerProtocol = String(provider.protocol || provider.adapter || '').trim()
  const providerBase = String(provider.baseUrl || '').trim()
  const defaultHeaders = toHeaderList(provider.defaultHeaders ?? (Array.isArray(provider.defaultHeaders) ? provider.defaultHeaders : undefined))
  const fallbackHeaders = defaultHeaders.length || provider.defaultHeaders !== undefined
    ? defaultHeaders : toHeaderList(provider.headers)
  if (!isRecord(entry)) {
    return {
      adapter: providerAdapter, protocol: providerProtocol, baseUrl: providerBase,
      customFormat: false, headers: mergeHeaderLists(fallbackHeaders), headersObject: headersToObject(mergeHeaderLists(fallbackHeaders)),
    }
  }
  const custom = entry.customFormat === true
  const adapter = custom ? (String(entry.adapter || '').trim() || providerAdapter) : providerAdapter
  const protocol = custom ? (String(entry.adapter || entry.protocol || '').trim() || providerProtocol || adapter) : providerProtocol
  const baseUrl = custom ? (String(entry.baseUrl || '').trim() || providerBase) : providerBase
  const merged = custom ? mergeHeaderLists(fallbackHeaders, entry.headers) : mergeHeaderLists(fallbackHeaders)
  return { adapter, protocol, baseUrl, customFormat: custom, headers: merged, headersObject: headersToObject(merged) }
}

/** 返回一个扁平 provider 视图，把解析后的 adapter/protocol/baseUrl/headers 落到上面供现有引擎消费。 */
export function resolveModelProfileProvider(provider = {}, modelId = '', modelEntry) {
  const parts = resolveModelProfileParts(provider, modelId, modelEntry)
  return {
    ...provider,
    adapter: parts.adapter || String(provider.adapter || ''),
    protocol: parts.protocol || parts.adapter || String(provider.protocol || ''),
    baseUrl: parts.baseUrl,
    customFormat: parts.customFormat,
    defaultHeaders: toHeaderList(provider.defaultHeaders),
    customHeaders: parts.headers,
    headers: parts.headersObject,
    headersObject: parts.headersObject,
  }
}

/** 给 providers/image/http.js 等直接读取 provider 自定义请求头的辅助函数（数组或 map 均兼容）。 */
export function providerCustomHeaderList(provider = {}) {
  const defaults = provider.defaultHeaders !== undefined ? toHeaderList(provider.defaultHeaders) : []
  const custom = provider.customHeaders !== undefined
    ? toHeaderList(provider.customHeaders)
    : toHeaderList(provider.headers)
  return mergeHeaderLists(defaults, custom)
}
