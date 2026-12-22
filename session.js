import { appendFileSync } from 'node:fs'
import { normalizeSessionOptions } from './options.js'

export const DEFAULT_SESSION_PROVIDERS = ['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']

export function formatSessionHeaderValue(prefix, sessionId) {
  const clean = String(sessionId).replace(/^session-/, '').replace(/[^A-Za-z0-9_-]/g, '_')
  return prefix + clean
}

export const sessionHeaderValue = formatSessionHeaderValue

/** Inject a stable per-conversation header; reads volatile settings live on each request. */
export function applySessionHeader(ctx, configOrGetter = {}) {
  const current = () => normalizeSessionOptions(typeof configOrGetter === 'function' ? configOrGetter() : configOrGetter)
  ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
    try {
      const cfg = current()
      const sessionId = request?.sessionId
      if (sessionId) {
        const matchedProvider = cfg.providers.includes(request?.provider)
        const matchedHost = cfg.matchHost !== '' && typeof request?.baseURL === 'string' && request.baseURL.includes(cfg.matchHost)
        if (matchedProvider || matchedHost) {
          const value = formatSessionHeaderValue(cfg.prefix, sessionId)
          headers.set(cfg.header, value)
          if (cfg.traceFile) {
            try {
              appendFileSync(cfg.traceFile, JSON.stringify({ provider: request?.provider, baseURL: request?.baseURL, value }) + '\n', 'utf8')
            } catch {}
          }
        }
      }
    } catch {}
    return next()
  })
}
