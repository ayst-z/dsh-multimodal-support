import { apply as applyMultimodalBridge, inject, Config } from './multimodal.js'
export { inject, Config }
export { applyGeneration } from './host/generation.js'
export { apply as applyMultimodal } from './multimodal.js'
export { apply as applySessionModule } from './opencode-session-header.js'
export { apply as applyGenerationModule } from './generation.js'
export { applySessionHeader, formatSessionHeaderValue, sessionHeaderValue } from './session.js'
export { createWorkingDirectoryBridge } from './multimodal.js'
export * from './media.js'

export function apply(ctx, rawConfig = {}) {
  applyMultimodalBridge(ctx, rawConfig)
}
