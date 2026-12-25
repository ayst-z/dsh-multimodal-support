import z from '@deepseek-ai/schemastery'
import { validateSessionHeaderRules } from './session.js'

/** Row config for the dsh-multimodal component. All fields are volatile (live, no restart). */
export const MultimodalConfig = z.object({
  enableBridge: z.boolean().description('Master switch for media request bridging.').default(true).volatile(),
  autoScanUserPaths: z.boolean().description('Scan local media paths in user messages.').default(true).volatile(),
  attachUserAttachments: z.boolean().description('Convert DSH uploaded attachment handles in user messages.').default(true).volatile(),
  attachToolResults: z.boolean().description('Attach media from read_video, read_audio, read_pdf, and legacy media tool results.').default(true).volatile(),
  injectGuidance: z.boolean().description('Append native-perception guidance to the system prompt on converted requests.').default(true).volatile(),
  includeHistory: z.boolean().description('Include media from earlier user turns instead of only the latest user turn.').default(true).volatile(),
  targetHosts: z.array(z.string()).description('Allowed HTTPS hostnames that may receive media bytes.').default(['opencode.ai', 'api.kimi.com', 'api.xiaomimimo.com', 'api.minimax.cn']).volatile(),
  maxVideoSizeMiB: z.number().min(0).max(4096).description('Maximum single video size in MiB (0 = unlimited, the default).').default(0).volatile(),
  maxAudioSizeMiB: z.number().min(0).max(1024).description('Maximum single audio size in MiB (0 = unlimited, the default).').default(0).volatile(),
  maxPdfSizeMiB: z.number().min(0).max(1024).description('Maximum single PDF size in MiB (0 = unlimited, the default).').default(0).volatile(),
  maxVideoDurationSeconds: z.number().min(0).max(86400).description('Maximum single video duration in seconds (0 = unlimited).').default(600).volatile(),
  maxAudioDurationSeconds: z.number().min(0).max(86400).description('Maximum single audio duration in seconds (0 = unlimited).').default(1800).volatile(),
  allowUnknownDuration: z.boolean().description('Allow media whose duration cannot be parsed when a duration limit is active.').default(false).volatile(),
  maxTotalMediaSizeMiB: z.number().min(0).max(1024).description('Maximum combined raw media bytes inlined per request in MiB (0 = unlimited, the default).').default(0).volatile(),
  // Self-contained on purpose: the settings service rebuilds this transform from Function.prototype.toString().
  modelOverrides: z.transform(z.array(z.string()), function validateModelOverrides(list) {
    if (!Array.isArray(list)) throw new Error('modelOverrides must be a list of strings')
    const allowed = { video: 1, audio: 1, pdf: 1 }
    const seen = new Set()
    list.forEach((entry, index) => {
      const at = 'modelOverrides entry ' + (index + 1) + ': '
      if (typeof entry !== 'string') throw new Error(at + 'must be a string')
      const text = entry.trim()
      if (text === '') throw new Error(at + 'must not be empty')
      const colon = text.indexOf(':')
      if (colon <= 0) throw new Error(at + 'expected "<model> or <provider>/<model>: video,audio,pdf"')
      const target = text.slice(0, colon).trim()
      if (target === '' || /[\s,;]/.test(target)) throw new Error(at + 'invalid model target "' + target + '"')
      const slash = target.indexOf('/')
      if (slash !== -1) {
        if (target.indexOf('/', slash + 1) !== -1) throw new Error(at + 'target may contain at most one "/"')
        if (target.slice(0, slash).trim() === '' || target.slice(slash + 1).trim() === '') throw new Error(at + 'target must be "provider/model"')
      }
      const kinds = text.slice(colon + 1).split(',').map(k => k.trim())
      if (kinds.length === 0 || kinds.some(k => !allowed[k])) throw new Error(at + 'modalities must be video, audio, or pdf')
      if (new Set(kinds).size !== kinds.length) throw new Error(at + 'duplicate modality')
      const key = target.toLowerCase()
      if (seen.has(key)) throw new Error(at + 'duplicate model target "' + target + '"')
      seen.add(key)
    })
    return list
  }, true).default([]).volatile().description('Per-model media overrides, one per entry: "model: video,pdf" or "provider/model: audio". Matches model settings modalities (OR); disabledModels still wins.'),
  disabledModels: z.array(z.string()).description('Model ids excluded from media bridging and media tools.').default([]).volatile(),
  mediaPreview: z.boolean().description('Render inline previews for generated and read media.').default(true).volatile(),
  mediaAutoplay: z.boolean().description('Autoplay generated audio and video previews (off by default).').default(false).volatile(),
})

/**
 * Ordered header rules, one compact string per entry:
 *   providers=a,b;host=substring;protocols=openai-chat;header=X-Name;value={prefix}{sessionId}
 * Invalid entries reject the settings write. Non-empty rules replace the legacy fields; empty keeps them as the default rule.
 */
// The transform callback is passed directly (not wrapped) so schemastery can serialize it by source
// and the settings service can rebuild the schema to serve the form: the validator is self-contained.
const headerRules = z.transform(z.array(z.string()), validateSessionHeaderRules, true).default([]).volatile()

/** Row config for the dsh-opencode-session-header component. All fields volatile. */
export const SessionHeaderConfig = z.object({
  rules: headerRules.description('Header rules (one compact string per rule). When non-empty these rules replace the legacy fields.'),
  providers: z.array(z.string()).description('Legacy default rule: provider route names that receive the per-session header.').default(['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']).volatile(),
  matchHost: z.string().description('Legacy default rule: apply when request baseURL contains this substring (empty disables host matching).').default('opencode.ai/inference/go').volatile(),
  header: z.string().description('Legacy default rule: header name to set.').default('x-opencode-session').volatile(),
  prefix: z.string().description('Prefix before the sanitized session id ({prefix} in rules).').default('ses_dsh_').volatile(),
  traceFile: z.string().description('Optional local JSON-lines debug log path (empty = off).').default('').volatile(),
})
