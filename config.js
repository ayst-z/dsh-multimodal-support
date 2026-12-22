import z from '@deepseek-ai/schemastery'

/** Row config for the dsh-multimodal component. All fields are volatile (live, no restart). */
export const MultimodalConfig = z.object({
  enableBridge: z.boolean().description('Master switch for media request bridging.').default(true).volatile(),
  autoScanUserPaths: z.boolean().description('Scan local media paths in user messages.').default(true).volatile(),
  attachUserAttachments: z.boolean().description('Convert DSH uploaded attachment handles in user messages.').default(true).volatile(),
  attachToolResults: z.boolean().description('Attach media from view_video and listen_audio tool results.').default(true).volatile(),
  injectGuidance: z.boolean().description('Append native-perception guidance to the system prompt on converted requests.').default(true).volatile(),
  includeHistory: z.boolean().description('Include media from earlier user turns instead of only the latest user turn.').default(true).volatile(),
  targetHosts: z.array(z.string()).description('Allowed HTTPS hostnames that may receive media bytes.').default(['opencode.ai', 'api.kimi.com', 'api.xiaomimimo.com', 'api.minimax.cn']).volatile(),
  maxVideoSizeMiB: z.number().min(0).max(4096).description('Maximum single video size in MiB (0 = unlimited).').default(40).volatile(),
  maxAudioSizeMiB: z.number().min(0).max(1024).description('Maximum single audio size in MiB (0 = unlimited).').default(20).volatile(),
  maxVideoDurationSeconds: z.number().min(0).max(86400).description('Maximum single video duration in seconds (0 = unlimited).').default(600).volatile(),
  maxAudioDurationSeconds: z.number().min(0).max(86400).description('Maximum single audio duration in seconds (0 = unlimited).').default(1800).volatile(),
  allowUnknownDuration: z.boolean().description('Allow media whose duration cannot be parsed when a duration limit is active.').default(false).volatile(),
  maxTotalMediaSizeMiB: z.number().min(0).max(1024).description('Maximum combined raw media bytes inlined per request in MiB (0 = unlimited).').default(80).volatile(),
  extraVideoModels: z.array(z.string()).description('Extra model ids treated as video-capable.').default([]).volatile(),
  extraAudioModels: z.array(z.string()).description('Extra model ids treated as audio-capable.').default([]).volatile(),
  disabledModels: z.array(z.string()).description('Model ids excluded from media bridging and media tools.').default([]).volatile(),
})

/** Row config for the dsh-opencode-session-header component. All fields volatile. */
export const SessionHeaderConfig = z.object({
  providers: z.array(z.string()).description('OpenCode Go route names that receive per-session headers.').default(['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']).volatile(),
  matchHost: z.string().description('Apply when request baseURL contains this substring (empty disables host matching).').default('opencode.ai/inference/go').volatile(),
  header: z.string().description('Header name to set.').default('x-opencode-session').volatile(),
  prefix: z.string().description('Prefix before the sanitized session id.').default('ses_dsh_').volatile(),
  traceFile: z.string().description('Optional local JSON-lines debug log path (empty = off).').default('').volatile(),
})
