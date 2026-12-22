import { appendFileSync } from 'node:fs'

export const DEFAULT_SESSION_PROVIDERS = ['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']

export function formatSessionHeaderValue(prefix, sessionId) {
  const clean = String(sessionId).replace(/^session-/, '').replace(/[^A-Za-z0-9_-]/g, '_')
  return prefix + clean
}

/** Inject a stable per-conversation x-opencode-session header into matching pi-ai requests. */
export function applySessionHeader(ctx, config = {}) {
  const providers = Array.isArray(config?.providers) && config.providers.length > 0 ? config.providers : DEFAULT_SESSION_PROVIDERS
  const matchHost = typeof config?.matchHost === 'string' ? config.matchHost : 'opencode.ai/inference/go'
  const header = typeof config?.header === 'string' && config.header ? config.header : 'x-opencode-session'
  const prefix = typeof config?.prefix === 'string' ? config.prefix : 'ses_dsh_'
  const traceFile = typeof config?.traceFile === 'string' ? config.traceFile : ''

  ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
    try {
      const sessionId = request?.sessionId
      if (sessionId) {
        const matchedProvider = providers.includes(request?.provider)
        const matchedHost = matchHost !== '' && typeof request?.baseURL === 'string' && request.baseURL.includes(matchHost)
        if (matchedProvider || matchedHost) {
          const value = formatSessionHeaderValue(prefix, sessionId)
          headers.set(header, value)
          if (traceFile) {
            try {
              appendFileSync(traceFile, JSON.stringify({ provider: request?.provider, baseURL: request?.baseURL, value }) + '\n', 'utf8')
            } catch {}
          }
        }
      }
    } catch {}
    return next()
  })
}
