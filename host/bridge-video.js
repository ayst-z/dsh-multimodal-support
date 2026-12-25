/**
 * Bridge-side video compression for native composer uploads.
 *
 * The DSH native composer uploads non-image files verbatim and projects them to
 * a model-facing file handle. The bridge can turn that handle back into native
 * video input only while the stored video fits the configured video/total media
 * limits. This private, owner-authenticated route re-encodes an oversized local
 * video with the machine's ffmpeg so the renderer can upload the smaller file
 * through the ordinary native upload pipeline.
 */
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, rm, stat, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { assertLocalRequest, readBody, registerPrivateRoute, sendJson } from './http-util.js'
import { maxBytesFor, maxTotalBytes, normalizeBridgeOptions } from '../options.js'

export const BRIDGE_MEDIA_LIMITS_PATH = '/api/dsh-multimodal-support/bridge/media-limits'
export const BRIDGE_COMPRESS_VIDEO_PATH = '/api/dsh-multimodal-support/bridge/compress-video'
export const BRIDGE_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.avi']

const DEFAULT_FFMPEG = 'ffmpeg'
const DEFAULT_FFPROBE = 'ffprobe'

function finiteBytes(value) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : null
}

/** Public, non-sensitive bridge media limits used by the composer before upload. */
export function bridgeMediaLimits(rawSettings) {
  const settings = normalizeBridgeOptions(rawSettings || {})
  const maxVideoBytes = finiteBytes(maxBytesFor('video', settings))
  const maxAudioBytes = finiteBytes(maxBytesFor('audio', settings))
  const maxPdfBytes = finiteBytes(maxBytesFor('pdf', settings))
  const maxTotalMediaBytes = finiteBytes(maxTotalBytes(settings))
  return {
    maxVideoBytes,
    maxAudioBytes,
    maxPdfBytes,
    maxTotalMediaBytes,
    maxVideoSizeMiB: settings.maxVideoSizeMiB,
    maxAudioSizeMiB: settings.maxAudioSizeMiB,
    maxPdfSizeMiB: settings.maxPdfSizeMiB,
    maxTotalMediaSizeMiB: settings.maxTotalMediaSizeMiB,
    maxVideoDurationSeconds: settings.maxVideoDurationSeconds,
    maxAudioDurationSeconds: settings.maxAudioDurationSeconds,
  }
}

/** Byte target for one compressed video: the tightest configured cap with muxing headroom. */
export function targetVideoBytes(rawSettings) {
  const limits = bridgeMediaLimits(rawSettings)
  const caps = [limits.maxVideoBytes, limits.maxTotalMediaBytes].filter(value => typeof value === 'number' && value > 0)
  if (caps.length === 0) return 0
  return Math.max(128 * 1024, Math.floor(Math.min(...caps) * 0.94))
}

/**
 * Compute H.264/AAC bitrate targets for a duration-bounded file size.
 * Returns { skip: true } when the source already fits the target.
 */
export function planVideoCompression({ durationSeconds, sourceBytes, maxBytes, hasAudio = true }) {
  if (!(Number.isFinite(maxBytes)) || maxBytes <= 0) return { skip: true, targetBytes: 0 }
  const targetBytes = Math.max(64 * 1024, Math.floor(maxBytes * 0.94))
  if (Number.isFinite(sourceBytes) && sourceBytes > 0 && sourceBytes <= targetBytes) return { skip: true, targetBytes }
  if (!(Number.isFinite(durationSeconds)) || durationSeconds <= 0) throw Object.assign(new Error('video duration is unavailable'), { status: 422 })
  const audioKbps = hasAudio ? 128 : 0
  // 0.92 reserves container/audio/video muxing and bitrate variance headroom.
  const totalKbps = (targetBytes * 8 / 1000 / durationSeconds) * 0.92
  const videoKbps = Math.max(120, Math.floor(totalKbps - audioKbps))
  return {
    skip: false,
    targetBytes,
    audioKbps,
    videoKbps,
    maxrateKbps: Math.max(150, Math.floor(videoKbps * 1.35)),
    bufsizeKbps: Math.max(300, Math.floor(videoKbps * 2)),
  }
}

/** ffmpeg arguments for a compatibility-oriented 1080p H.264/AAC MP4. */
export function buildVideoCompressArgs({ input, output, plan }) {
  const args = [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', input,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
    '-r', '30',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-b:v', plan.videoKbps + 'k',
    '-maxrate', plan.maxrateKbps + 'k',
    '-bufsize', plan.bufsizeKbps + 'k',
  ]
  if (plan.audioKbps > 0) args.push('-c:a', 'aac', '-b:a', plan.audioKbps + 'k', '-ac', '2')
  else args.push('-an')
  args.push('-movflags', '+faststart', '-f', 'mp4', output)
  return args
}

function runProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    let child
    try { child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }) } catch (error) { reject(error); return }
    let stdout = ''
    let stderr = ''
    let settled = false
    let timer = null
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      try { options.signal?.removeEventListener?.('abort', onAbort) } catch {}
      fn(value)
    }
    const onAbort = () => { try { child.kill('SIGKILL') } catch {}; finish(reject, Object.assign(new Error('video compression aborted'), { code: 'ABORT_ERR' })) }
    try { options.signal?.addEventListener?.('abort', onAbort, { once: true }) } catch {}
    child.stdout?.on('data', chunk => { stdout += chunk })
    child.stderr?.on('data', chunk => { if (stderr.length < 8000) stderr += chunk })
    child.on('error', error => finish(reject, error))
    child.on('close', code => {
      if (code === 0) finish(resolve, { stdout, stderr })
      else finish(reject, Object.assign(new Error(command + ' exited with code ' + code + (stderr ? ': ' + stderr.trim().slice(0, 500) : '')), { code, stderr }))
    })
    const timeoutMs = options.timeoutMs > 0 ? options.timeoutMs : 0
    if (timeoutMs > 0) timer = setTimeout(() => { try { child.kill('SIGKILL') } catch {}; finish(reject, Object.assign(new Error('video compression timed out'), { code: 'ETIMEDOUT' })) }, timeoutMs)
    if (options.signal?.aborted) onAbort()
  })
}

export async function probeVideoInfo(filePath, options = {}) {
  const ffprobe = options.ffprobePath || process.env.DSH_FFPROBE_PATH || DEFAULT_FFPROBE
  const { stdout } = await runProcess(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath], { timeoutMs: 30000, signal: options.signal })
  let parsed
  try { parsed = JSON.parse(stdout) } catch { throw Object.assign(new Error('ffprobe returned invalid metadata'), { status: 422 }) }
  const streams = Array.isArray(parsed?.streams) ? parsed.streams : []
  const durationSeconds = Number(parsed?.format?.duration)
  return {
    durationSeconds: Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0,
    hasVideo: streams.some(stream => stream && stream.codec_type === 'video'),
    hasAudio: streams.some(stream => stream && stream.codec_type === 'audio'),
  }
}

/**
 * Compress one video into a temporary MP4. Returns the source untouched when it
 * already fits. Caller must call cleanup() when done streaming the result.
 */
export async function compressVideoFile(sourcePath, options = {}) {
  const maxBytes = Number(options.maxBytes)
  const sourceStat = await stat(sourcePath)
  if (!sourceStat.isFile()) throw Object.assign(new Error('video source is not a regular file'), { status: 400 })
  if (!(Number.isFinite(maxBytes)) || maxBytes <= 0) {
    return { filePath: sourcePath, compressed: false, bytes: sourceStat.size, cleanup: async () => {} }
  }
  const targetBytes = targetVideoBytes(options.settings || {})
  const effectiveMax = targetBytes > 0 ? Math.min(maxBytes, targetBytes) : maxBytes
  const probe = options.probe || (() => probeVideoInfo(sourcePath, options))
  const info = await probe(sourcePath, options)
  if (!info.hasVideo) throw Object.assign(new Error('source file has no video stream'), { status: 422 })
  const durationLimit = Number(options.settings?.maxVideoDurationSeconds)
  if (durationLimit > 0 && info.durationSeconds > durationLimit + 1e-6) {
    throw Object.assign(new Error('video duration ' + info.durationSeconds.toFixed(1) + 's exceeds the configured limit of ' + durationLimit + 's'), { status: 422 })
  }
  if (sourceStat.size <= effectiveMax) return { filePath: sourcePath, compressed: false, bytes: sourceStat.size, durationSeconds: info.durationSeconds, cleanup: async () => {} }
  const plan = planVideoCompression({ durationSeconds: info.durationSeconds, sourceBytes: sourceStat.size, maxBytes: effectiveMax, hasAudio: info.hasAudio })
  if (plan.skip) return { filePath: sourcePath, compressed: false, bytes: sourceStat.size, durationSeconds: info.durationSeconds, cleanup: async () => {} }
  const tempParent = options.tempDir || path.join(process.env.DSH_HOME || path.join(homedir(), '.dsh'), 'dsh-multimodal-support', 'tmp')
  await mkdir(tempParent, { recursive: true })
  const dir = await mkdtemp(path.join(tempParent, 'video-'))
  const cleanup = async () => { try { await rm(dir, { recursive: true, force: true }) } catch {} }
  const ffmpeg = options.ffmpegPath || process.env.DSH_FFMPEG_PATH || DEFAULT_FFMPEG
  let lastError = null
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const attemptPlan = { ...plan, videoKbps: Math.max(100, Math.floor(plan.videoKbps * Math.pow(0.82, attempt))) }
      attemptPlan.maxrateKbps = Math.max(140, Math.floor(attemptPlan.videoKbps * 1.35))
      attemptPlan.bufsizeKbps = Math.max(280, Math.floor(attemptPlan.videoKbps * 2))
      const output = path.join(dir, 'compressed-' + attempt + '.mp4')
      await runProcess(ffmpeg, buildVideoCompressArgs({ input: sourcePath, output, plan: attemptPlan }), { timeoutMs: options.timeoutMs || 240000, signal: options.signal })
      const outStat = await stat(output)
      if (outStat.size > 0 && outStat.size <= maxBytes) {
        return { filePath: output, compressed: true, bytes: outStat.size, originalBytes: sourceStat.size, durationSeconds: info.durationSeconds, targetBytes: effectiveMax, cleanup }
      }
      lastError = new Error('compressed video still exceeds the configured limit (' + outStat.size + ' > ' + maxBytes + ')')
      try { await unlink(output) } catch {}
    }
    throw lastError || new Error('video compression failed')
  } catch (error) {
    await cleanup()
    throw error
  }
}

function contentTypeFor(sourcePath) {
  const ext = path.extname(sourcePath).toLowerCase()
  return ext === '.mov' ? 'video/quicktime' : ext === '.avi' ? 'video/x-msvideo' : 'video/mp4'
}

async function streamFileResponse(res, filePath, headers) {
  const info = await stat(filePath)
  res.writeHead(200, { ...headers, 'Content-Length': String(info.size), 'Cache-Control': 'no-store' })
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath)
    stream.on('error', reject)
    res.on('finish', resolve)
    res.on('close', resolve)
    res.on('error', reject)
    stream.pipe(res)
  })
}

export function registerBridgeVideoRoutes(ctx, options = {}) {
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') return () => {}
  const localStore = { webOriginHost: '' }
  try { localStore.webOriginHost = new URL(ctx.webServer.getOrigin()).hostname } catch {}
  const readSettings = () => {
    try { return normalizeBridgeOptions(typeof options.getSettings === 'function' ? options.getSettings() : {}) } catch { return normalizeBridgeOptions({}) }
  }
  const disposeLimits = registerPrivateRoute(ctx, {
    kind: 'exact', path: BRIDGE_MEDIA_LIMITS_PATH,
    async handler(req, res) {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' })
      try { assertLocalRequest(localStore, req, false); return sendJson(res, 200, { ok: true, ...bridgeMediaLimits(readSettings()) }) }
      catch (error) { return sendJson(res, Number(error && error.status) || 500, { ok: false, error: String(error && error.message || 'Media limits request failed.') }) }
    },
  })
  const disposeCompress = registerPrivateRoute(ctx, {
    kind: 'exact', path: BRIDGE_COMPRESS_VIDEO_PATH,
    async handler(req, res) {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method not allowed.' })
      let prepared = null
      try {
        assertLocalRequest(localStore, req, true)
        const body = await readBody(req, 64 * 1024)
        const source = typeof body?.path === 'string' ? body.path.trim() : ''
        if (!source) return sendJson(res, 400, { ok: false, error: 'path is required' })
        const absolute = path.resolve(source)
        if (!BRIDGE_VIDEO_EXTENSIONS.includes(path.extname(absolute).toLowerCase())) return sendJson(res, 415, { ok: false, error: 'unsupported video extension' })
        let info
        try { info = await stat(absolute) } catch { return sendJson(res, 404, { ok: false, error: 'video source not found' }) }
        if (!info.isFile()) return sendJson(res, 400, { ok: false, error: 'video source is not a regular file' })
        const settings = readSettings()
        const limits = bridgeMediaLimits(settings)
        const caps = [limits.maxVideoBytes, limits.maxTotalMediaBytes].filter(value => typeof value === 'number' && value > 0)
        const configuredMax = caps.length > 0 ? Math.min(...caps) : 0
        const requested = Number(body?.maxBytes)
        const maxBytes = Number.isFinite(requested) && requested > 0
          ? (configuredMax > 0 ? Math.min(configuredMax, Math.floor(requested)) : Math.floor(requested))
          : configuredMax
        const runner = typeof options.compressVideoFile === 'function' ? options.compressVideoFile : compressVideoFile
        prepared = await runner(absolute, { maxBytes, settings, signal: options.signal, ffmpegPath: options.ffmpegPath, ffprobePath: options.ffprobePath, probe: options.probe })
        const headers = prepared.compressed
          ? { 'Content-Type': 'video/mp4', 'X-DSH-Video-Compressed': '1', 'X-DSH-Original-Bytes': String(prepared.originalBytes ?? info.size), 'X-DSH-Target-Bytes': String(prepared.targetBytes ?? maxBytes) }
          : { 'Content-Type': contentTypeFor(absolute), 'X-DSH-Video-Compressed': '0' }
        await streamFileResponse(res, prepared.filePath, headers)
        return undefined
      } catch (error) {
        const status = Number(error && error.status) || (error && error.code === 'ABORT_ERR' ? 499 : 500)
        if (!res.headersSent) return sendJson(res, status, { ok: false, error: String(error && error.message || 'Video compression failed.') })
        try { res.destroy() } catch {}
        return undefined
      } finally {
        try { await prepared?.cleanup?.() } catch {}
      }
    },
  })
  return () => { try { disposeLimits?.() } catch {}; try { disposeCompress?.() } catch {} }
}
