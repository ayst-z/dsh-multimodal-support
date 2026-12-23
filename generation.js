import { applyGeneration } from './host/generation.js'

// Third component row: generation tools, routes and prompt section live on the host services.
export const inject = ['tools']

/**
 * Resolve generation options from this row's own config object.
 * A nested `generation` object is still accepted for compatibility with the old bundle-row layout.
 */
export function resolveGenerationOptions(rawConfig) {
  if (!rawConfig || typeof rawConfig !== 'object') return {}
  if (rawConfig.generation && typeof rawConfig.generation === 'object') return rawConfig.generation
  return rawConfig
}

export function apply(ctx, rawConfig = {}) {
  try {
    return applyGeneration(ctx, resolveGenerationOptions(rawConfig))
  } catch (error) {
    try { ctx.logger?.warn?.('dsh-multimodal-support: generation host disabled: ' + (error?.message || String(error))) } catch {}
    return undefined
  }
}
