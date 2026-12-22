import { applySessionHeader } from './session.js'
import { SessionHeaderConfig } from './config.js'

export const Config = SessionHeaderConfig
export const inject = []

export function apply(ctx, rawConfig = {}) {
  applySessionHeader(ctx, () => rawConfig)
}
