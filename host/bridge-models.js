/**
 * Bridge-side model input-type catalog.
 *
 * Reads the live DSH model list through the public `llm` service and returns only
 * non-sensitive metadata (provider/model ids, display names, declared modalities).
 * The plugin's own Models-settings footer uses it to render input-type checkboxes
 * without patching DSH core or changing the DSH model schema.
 */
import { assertLocalRequest, registerPrivateRoute, sendJson } from './http-util.js'

export const BRIDGE_MODELS_PATH = '/api/dsh-multimodal-support/bridge/models'
export const BRIDGE_MODEL_KINDS = ['text', 'image', 'audio', 'video', 'pdf']

/** Keep only known, unique, string modality names in source order. */
export function normalizeDeclaredModalities(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  for (const value of raw) {
    if (typeof value !== 'string') continue
    const kind = value.trim().toLowerCase()
    if (!BRIDGE_MODEL_KINDS.includes(kind) || out.includes(kind)) continue
    out.push(kind)
  }
  return out
}

async function declaredFor(llm, provider, model) {
  let declared = normalizeDeclaredModalities(model && model.inputModalities)
  if (Array.isArray(model && model.inputModalities)) return declared
  if (llm && typeof llm.resolveModelInfo === 'function') {
    try {
      const info = await llm.resolveModelInfo(provider, model.id)
      declared = normalizeDeclaredModalities(info && info.inputModalities)
    } catch { /* keep [] when the adapter does not disclose capabilities */ }
  }
  return declared
}

/**
 * Collect every model exposed by the registered language-model routes.
 * Never throws for one failing provider; returns warnings instead.
 */
export async function collectBridgeModels(llm) {
  if (!llm || typeof llm.listProviders !== 'function') {
    return { models: [], unavailable: true, warnings: [] }
  }
  let providers = []
  try { providers = await llm.listProviders() } catch { return { models: [], unavailable: true, warnings: [] } }
  if (!Array.isArray(providers)) providers = []
  const warnings = []
  const groups = await Promise.all(providers.map(async provider => {
    const providerId = typeof provider === 'string' ? provider : String(provider && provider.id || '')
    if (!providerId) return []
    const providerName = String(provider && provider.name || providerId)
    if (typeof llm.listModels !== 'function') return []
    let listed
    try { listed = await llm.listModels(providerId) } catch { warnings.push(providerId); return [] }
    if (!Array.isArray(listed)) return []
    const rows = []
    for (const model of listed) {
      const id = model && typeof model.id === 'string' ? model.id : ''
      if (!id) continue
      rows.push({
        provider: providerId,
        providerName,
        id,
        name: typeof model.name === 'string' && model.name.length > 0 ? model.name : id,
        declared: await declaredFor(llm, providerId, model),
      })
    }
    return rows
  }))
  const seen = new Set()
  const models = []
  for (const rows of groups) {
    for (const row of rows) {
      const key = row.provider + '\u0000' + row.id
      if (seen.has(key)) continue
      seen.add(key)
      models.push(row)
    }
  }
  return { models, unavailable: false, warnings }
}

export function registerBridgeModelRoutes(ctx, options = {}) {
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') return () => {}
  const localStore = { webOriginHost: '' }
  try { localStore.webOriginHost = new URL(ctx.webServer.getOrigin()).hostname } catch {}
  const readLlm = () => {
    try {
      if (typeof options.getLlm === 'function') return options.getLlm()
      return typeof ctx.get === 'function' ? ctx.get('llm') : undefined
    } catch { return undefined }
  }
  return registerPrivateRoute(ctx, {
    kind: 'exact', path: BRIDGE_MODELS_PATH,
    async handler(req, res) {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' })
      try {
        assertLocalRequest(localStore, req, false)
        const result = await collectBridgeModels(readLlm())
        return sendJson(res, 200, { ok: true, models: result.models, unavailable: result.unavailable })
      } catch (error) {
        return sendJson(res, Number(error && error.status) || 500, { ok: false, error: String(error && error.message || 'Model list request failed.') })
      }
    },
  })
}
