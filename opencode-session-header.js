import { applySessionHeader, resolvePiAiProtocol } from './session.js'
import { SessionHeaderConfig } from './config.js'

export const Config = SessionHeaderConfig
export const inject = []

export function apply(ctx, rawConfig = {}) {
  applySessionHeader(ctx, () => rawConfig, {
    // The header callback has no protocol field; resolve each route's declared pi-ai api best-effort.
    resolveProtocol: request => resolvePiAiProtocol(ctx, request),
  })
}
