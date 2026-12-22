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
  ctx.effect(() => ctx.tools.register({
    name: 'view_video',
    description: 'Load a local MP4, MOV, or AVI video as native video input so you can directly watch and understand its content. Use when you need to inspect a video file yourself. Works on every bridged route and model enabled for native video input.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: { path: { type: 'string', description: 'Local video path, absolute or relative to the session working directory (.mp4, .mov, .avi).' } },
      required: ['path'],
    },
    output: TEXT_RESULT,
    timeoutMs: 30000,
    async execute(args, exec) {
      const settings = settingsNow()
      if (!settings.enableBridge) throw new Error('Media bridging is disabled in the plugin settings.')
      const raw = typeof args?.path === 'string' ? args.path.trim() : ''
      if (!raw) throw new Error('path is required')
      const current = routeOf(exec)
      if (current) {
        const ok = DEFAULT_VIDEO_PROVIDERS.includes(current.provider) && settings._videoSet.has(String(current.model).toLowerCase())
        if (!ok) throw new Error('Model ' + current.provider + '/' + current.model + ' is not an enabled video model on a bridged route.')
      }
      const cwd = cwdFor(ctx, exec)
      const full = resolve(cwd, raw.replace(/^@/, ''))
      const kind = mediaKindForPath(full)
      if (!kind || kind.kind !== 'video') throw new Error('view_video supports only local .mp4, .mov, or .avi files.')
      let loaded
      try { loaded = await readLocalMedia(full, cwd, { maxBytes: maxBytesFor('video', settings) }) } catch (error) { throw new Error('Unable to read video: ' + (error?.message || String(error))) }
      const verdict = durationVerdict(loaded.data, loaded.media, settings)
      if (!verdict.allowed) throw new Error(verdict.reason || 'Video exceeds the configured duration limit.')
      return [
        MEDIA_TOOL_TAG + ' ' + JSON.stringify({ kind: 'video', path: loaded.path, name: basename(loaded.path), bytes: loaded.data.length }),
        'This video is attached natively below this tool result. Answer from direct perception of the video; do not claim you cannot see it or use frame extraction or transcription just to view it.',
      ].join('\n')
    },
  }), 'dsh-multimodal-support: view_video')

  ctx.effect(() => ctx.tools.register({
    name: 'listen_audio',
    description: 'Load a local MP3, WAV, M4A, or AAC audio file as native audio input so you can directly hear and understand it. Works on every bridged route and model enabled for native audio input.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: { path: { type: 'string', description: 'Local audio path, absolute or relative to the session working directory (.mp3, .wav, .m4a, .aac).' } },
      required: ['path'],
    },
    output: TEXT_RESULT,
    timeoutMs: 30000,
    async execute(args, exec) {
      const settings = settingsNow()
      if (!settings.enableBridge) throw new Error('Media bridging is disabled in the plugin settings.')
      const raw = typeof args?.path === 'string' ? args.path.trim() : ''
      if (!raw) throw new Error('path is required')
      const current = routeOf(exec)
      if (current) {
        const ok = DEFAULT_AUDIO_PROVIDERS.includes(current.provider) && settings._audioSet.has(String(current.model).toLowerCase())
        if (!ok) throw new Error('Model ' + current.provider + '/' + current.model + ' is not an enabled audio model on a bridged route.')
      }
      const cwd = cwdFor(ctx, exec)
      const full = resolve(cwd, raw.replace(/^@/, ''))
      const kind = mediaKindForPath(full)
      if (!kind || kind.kind !== 'audio') throw new Error('listen_audio supports only local .mp3, .wav, .m4a, or .aac files.')
      let loaded
      try { loaded = await readLocalMedia(full, cwd, { maxBytes: maxBytesFor('audio', settings) }) } catch (error) { throw new Error('Unable to read audio: ' + (error?.message || String(error))) }
      const verdict = durationVerdict(loaded.data, loaded.media, settings)
      if (!verdict.allowed) throw new Error(verdict.reason || 'Audio exceeds the configured duration limit.')
      return [
        MEDIA_TOOL_TAG + ' ' + JSON.stringify({ kind: 'audio', path: loaded.path, name: basename(loaded.path), bytes: loaded.data.length }),
        'This audio is attached natively below this tool result. Answer from direct hearing of the audio; do not claim you cannot hear it or transcribe it just to hear it.',
      ].join('\n')
    },
  }), 'dsh-multimodal-support: listen_audio')
}
