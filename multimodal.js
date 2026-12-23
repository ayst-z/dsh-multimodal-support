import { AsyncLocalStorage } from 'node:async_hooks'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import {
  MEDIA_TOOL_TAG,
  createLocalMediaReader,
  createVerifiedMediaReader,
  createNativeMediaFetch,
  mediaKindForPath,
} from './media.js'
import { normalizeBridgeOptions, maxBytesFor, durationVerdict, DEFAULT_VIDEO_PROVIDERS, DEFAULT_AUDIO_PROVIDERS } from './options.js'
import { MultimodalConfig } from './config.js'

export const Config = MultimodalConfig
export const inject = ['attachments', 'tools']

const FETCH_SLOT = Symbol.for('dsh-multimodal-support.fetch.v1')
const TEXT_RESULT = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: value }],
}

function mountFetchBridge(makeBridge) {
  const root = globalThis
  let slot = root[FETCH_SLOT]
  if (!slot) {
    const nativeFetch = root.fetch
    slot = { nativeFetch, bridges: new Set(), dispatcher: null }
    slot.dispatcher = (...args) => {
      const active = [...slot.bridges].at(-1)
      return active ? active(...args) : Reflect.apply(slot.nativeFetch, root, args)
    }
    Object.defineProperty(root, FETCH_SLOT, { value: slot, configurable: true, enumerable: false })
    root.fetch = slot.dispatcher
  }
  const bridge = makeBridge(slot.nativeFetch)
  slot.bridges.add(bridge)
  return () => {
    slot.bridges.delete(bridge)
    if (slot.bridges.size !== 0) return
    if (root.fetch === slot.dispatcher) root.fetch = slot.nativeFetch
    if (root[FETCH_SLOT] === slot) delete root[FETCH_SLOT]
  }
}

function routeOf(exec) {
  try { return exec?.agent?.model?.current?.() } catch { return undefined }
}

function mediaPathArg(raw) {
  let text = raw.trim()
  if (text.startsWith('@"') && text.endsWith('"')) text = text.slice(2, -1)
  else if (text.startsWith('"') && text.endsWith('"')) text = text.slice(1, -1)
  else if (text.startsWith('@')) text = text.slice(1)
  return text
}

function cwdFor(ctx, exec) {
  try {
    const dir = ctx.get('workingDirectory')?.get(exec?.agent?.session)
    if (typeof dir === 'string' && dir.length > 0) return dir
  } catch {}
  return process.cwd()
}

export function createWorkingDirectoryBridge(ctx) {
  const scope = new AsyncLocalStorage()
  return {
    current: () => scope.getStore()?.cwd,
    currentPurpose: () => scope.getStore()?.purpose,
    wrap(options, next) {
      let cwd
      try {
        if (options?.sessionId !== undefined) {
          const agent = ctx.get('agents')?.get(options.sessionId)
          if (agent !== undefined) cwd = ctx.get('workingDirectory')?.get(agent.session)
        }
      } catch {}
      const purpose = options?.purpose
      if (typeof cwd !== 'string' && purpose === undefined) return next()
      const stream = next()[Symbol.asyncIterator]()
      return (async function* bridged() {
        let finished = false
        try {
          for (;;) {
            const item = await scope.run({ cwd, purpose }, () => stream.next())
            if (item.done) { finished = true; return }
            yield item.value
          }
        } finally {
          if (!finished) await stream.return?.()
        }
      })()
    },
  }
}

export function apply(ctx, rawConfig = {}) {
  const settingsNow = () => normalizeBridgeOptions(rawConfig)
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
  const readAttachment = createVerifiedMediaReader(join(dshHome, 'attachments', 'v1'))
  const readLocalMedia = createLocalMediaReader()
  const directories = createWorkingDirectoryBridge(ctx)
  ctx.on('llm/stream', (options, next) => directories.wrap(options, next))
  ctx.effect(() => mountFetchBridge(baseFetch => createNativeMediaFetch(baseFetch, readAttachment, {
    logger: ctx.logger,
    readLocalMedia,
    resolveSettings: settingsNow,
    resolveCwd: directories.current,
    resolvePurpose: directories.currentPurpose,
  })), 'dsh-multimodal-support: media request bridge')

  if (!ctx.tools || typeof ctx.tools.register !== 'function') return

  async function runMediaTool(kind, args, exec) {
    const settings = settingsNow()
    if (!settings.enableBridge) throw new Error('Media bridging is disabled in the plugin settings.')
    const raw = typeof args?.file_path === 'string' ? args.file_path.trim() : typeof args?.path === 'string' ? args.path.trim() : ''
    if (!raw) throw new Error('file_path is required')
    const current = routeOf(exec)
    const allowedProviders = kind === 'video' ? DEFAULT_VIDEO_PROVIDERS : DEFAULT_AUDIO_PROVIDERS
    const allowedSet = kind === 'video' ? settings._videoSet : settings._audioSet
    if (current) {
      const ok = allowedProviders.includes(current.provider) && allowedSet.has(String(current.model).toLowerCase())
      if (!ok) throw new Error('Model ' + current.provider + '/' + current.model + ' is not an enabled ' + kind + ' model on a bridged route.')
      const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined
      if (llm && typeof llm.resolveModelInfo === 'function') {
        let info
        try { info = await llm.resolveModelInfo(current.provider, current.model, exec?.signal) } catch {}
        const modalities = info?.inputModalities
        if (Array.isArray(modalities) && !modalities.includes(kind)) {
          throw new Error('Model ' + current.provider + '/' + current.model + ' does not declare ' + kind + ' input; switch to a ' + kind + '-capable model or enable ' + kind + ' in its input settings.')
        }
      }
    }
    const cwd = cwdFor(ctx, exec)
    const full = resolve(cwd, mediaPathArg(raw))
    const info = mediaKindForPath(full)
    if (!info || info.kind !== kind) throw new Error('Unsupported ' + kind + ' file type. Expected ' + (kind === 'video' ? '.mp4, .mov, or .avi' : '.mp3, .wav, .m4a, or .aac') + '.')
    let loaded
    try { loaded = await readLocalMedia(full, cwd, { maxBytes: maxBytesFor(kind, settings) }) } catch (error) { throw new Error('Unable to read ' + kind + ': ' + (error?.message || String(error))) }
    const verdict = durationVerdict(loaded.data, loaded.media, settings)
    if (!verdict.allowed) throw new Error(verdict.reason || (kind === 'video' ? 'Video' : 'Audio') + ' exceeds the configured duration limit.')
    const bytes = loaded.data.length
    const mime = loaded.media.mime || (kind === 'video' ? 'video/mp4' : 'audio/mpeg')
    const duration = typeof verdict.seconds === 'number' && Number.isFinite(verdict.seconds) ? ', ' + verdict.seconds.toFixed(1) + ' s' : ''
    const nl = String.fromCharCode(10)
    const envelope = [
      '<path>' + loaded.path + '</path>',
      '<type>' + kind + '</type>',
      '<content>',
      mime + ' ' + kind + ', ' + bytes + ' bytes' + duration,
      '</content>',
    ].join(nl)
    const marker = MEDIA_TOOL_TAG + ' ' + JSON.stringify({ kind, path: loaded.path, name: basename(loaded.path), bytes })
    return envelope + nl + marker
  }

  const mediaToolParameters = (field, label) => ({
    type: 'object', additionalProperties: false,
    properties: { [field]: { type: 'string', description: 'Path to the ' + label + ' file, absolute or relative to the session working directory.' } },
    required: [field],
  })

  ctx.effect(() => ctx.tools.register({
    name: 'read_video',
    description: 'Read an MP4, MOV, or AVI video file and return the video itself as native video input so you can directly watch and understand its content. Works when the current bridged route and model declare video input.',
    parameters: mediaToolParameters('file_path', 'video'),
    output: TEXT_RESULT,
    timeoutMs: 30000,
    async execute(args, exec) { return runMediaTool('video', args, exec) },
  }), 'dsh-multimodal-support: read_video')

  ctx.effect(() => ctx.tools.register({
    name: 'read_audio',
    description: 'Read an MP3, WAV, M4A, or AAC audio file and return the audio itself as native audio input so you can directly hear and understand its content. Works when the current bridged route and model declare audio input.',
    parameters: mediaToolParameters('file_path', 'audio'),
    output: TEXT_RESULT,
    timeoutMs: 30000,
    async execute(args, exec) { return runMediaTool('audio', args, exec) },
  }), 'dsh-multimodal-support: read_audio')

  ctx.effect(() => ctx.tools.register({
    name: 'view_video',
    description: 'Load a local MP4, MOV, or AVI video as native video input so you can directly watch and understand its content. Alias of read_video kept for compatibility; accepts path.',
    parameters: mediaToolParameters('path', 'video'),
    output: TEXT_RESULT,
    timeoutMs: 30000,
    async execute(args, exec) { return runMediaTool('video', args, exec) },
  }), 'dsh-multimodal-support: view_video')

  ctx.effect(() => ctx.tools.register({
    name: 'listen_audio',
    description: 'Load a local MP3, WAV, M4A, or AAC audio file as native audio input so you can directly hear and understand it. Alias of read_audio kept for compatibility; accepts path.',
    parameters: mediaToolParameters('path', 'audio'),
    output: TEXT_RESULT,
    timeoutMs: 30000,
    async execute(args, exec) { return runMediaTool('audio', args, exec) },
  }), 'dsh-multimodal-support: listen_audio')

  ctx.effect(() => ctx.tools.register({
    name: 'load_media',
    description: 'Read a supported local audio or video file as native model input, choosing the media kind from the file extension. Accepts file_path (or path for compatibility): MP4, MOV, AVI video or MP3, WAV, M4A, AAC audio paths, including files attached from the composer.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        file_path: { type: 'string', description: 'Local audio or video path, absolute or relative to the session working directory.' },
        path: { type: 'string', description: 'Legacy alias of file_path.' },
      },
      required: [],
    },
    output: TEXT_RESULT,
    timeoutMs: 30000,
    async execute(args, exec) {
      const raw = typeof args?.file_path === 'string' ? args.file_path.trim() : typeof args?.path === 'string' ? args.path.trim() : ''
      if (!raw) throw new Error('file_path is required')
      const cwd = cwdFor(ctx, exec)
      const full = resolve(cwd, mediaPathArg(raw))
      const info = mediaKindForPath(full)
      if (!info) throw new Error('Unsupported media file type. Expected .mp4, .mov, .avi, .mp3, .wav, .m4a, or .aac.')
      return runMediaTool(info.kind, args, exec)
    },
  }), 'dsh-multimodal-support: load_media')
}
