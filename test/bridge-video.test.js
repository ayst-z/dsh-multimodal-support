import assert from 'node:assert/strict'
import test from 'node:test'
import { BRIDGE_COMPRESS_VIDEO_PATH, BRIDGE_MEDIA_LIMITS_PATH, bridgeMediaLimits, buildVideoCompressArgs, planVideoCompression, registerBridgeVideoRoutes, targetVideoBytes } from '../host/bridge-video.js'
import { normalizeBridgeOptions } from '../options.js'

test('bridgeMediaLimits defaults to unlimited size with duration caps only; explicit byte caps are still exposed', () => {
  const limits = bridgeMediaLimits(normalizeBridgeOptions({}))
  assert.equal(limits.maxVideoBytes, null)
  assert.equal(limits.maxTotalMediaBytes, null)
  assert.equal(limits.maxAudioBytes, null)
  assert.equal(limits.maxPdfBytes, null)
  assert.equal(limits.maxVideoDurationSeconds, 600)
  assert.equal(limits.maxAudioDurationSeconds, 1800)
  assert.equal(JSON.stringify(limits).includes('apiKey'), false)
  const capped = bridgeMediaLimits(normalizeBridgeOptions({ maxVideoSizeMiB: 40, maxTotalMediaSizeMiB: 80 }))
  assert.equal(capped.maxVideoBytes, 40 * 1024 * 1024)
  assert.equal(capped.maxTotalMediaBytes, 80 * 1024 * 1024)
})

test('planVideoCompression fits an oversized video by duration while skipping a video already under target', () => {
  const maxBytes = 40 * 1024 * 1024
  const skip = planVideoCompression({ durationSeconds: 26.36, sourceBytes: 1024 * 1024, maxBytes, hasAudio: true })
  assert.equal(skip.skip, true)
  const plan = planVideoCompression({ durationSeconds: 26.36, sourceBytes: 207089891, maxBytes, hasAudio: true })
  assert.equal(plan.skip, false)
  assert.ok(plan.targetBytes <= maxBytes)
  assert.ok(plan.videoKbps > 1000 && plan.videoKbps < 20000, 'bitrate scales with duration: ' + plan.videoKbps)
  assert.ok(plan.maxrateKbps > plan.videoKbps)
  const short = planVideoCompression({ durationSeconds: 8.75, sourceBytes: 69184261, maxBytes, hasAudio: true })
  assert.ok(short.videoKbps > plan.videoKbps, 'shorter video gets a higher bitrate budget')
  assert.throws(() => planVideoCompression({ durationSeconds: 0, sourceBytes: 200 * 1024 * 1024, maxBytes, hasAudio: false }), /duration/)
})

test('buildVideoCompressArgs emits 1080p H.264/AAC MP4 settings and handles silent video', () => {
  const plan = planVideoCompression({ durationSeconds: 26.36, sourceBytes: 207089891, maxBytes: 40 * 1024 * 1024, hasAudio: true })
  const args = buildVideoCompressArgs({ input: 'in.mp4', output: 'out.mp4', plan })
  assert.ok(args.includes('libx264'))
  assert.ok(args.includes('yuv420p'))
  assert.ok(args.includes('veryfast'))
  assert.ok(args.includes('+faststart'))
  assert.ok(args.some(a => a.includes('min(1920,iw)') && a.includes('force_original_aspect_ratio=decrease')))
  assert.ok(args.includes('aac'))
  assert.ok(args.includes('30'))
  assert.equal(args[args.length - 1], 'out.mp4')
  const silent = buildVideoCompressArgs({ input: 'in.mp4', output: 'out.mp4', plan: { ...plan, audioKbps: 0 } })
  assert.ok(silent.includes('-an'))
  assert.equal(silent.includes('aac'), false)
})

test('targetVideoBytes respects the tighter of video and total budgets with muxing headroom', () => {
  const a = targetVideoBytes(normalizeBridgeOptions({ maxVideoSizeMiB: 40, maxTotalMediaSizeMiB: 80 }))
  assert.ok(a < 40 * 1024 * 1024 && a > 37 * 1024 * 1024)
  const b = targetVideoBytes(normalizeBridgeOptions({ maxVideoSizeMiB: 40, maxTotalMediaSizeMiB: 10 }))
  assert.ok(b < 10 * 1024 * 1024)
  assert.equal(targetVideoBytes(normalizeBridgeOptions({})), 0, 'defaults are unlimited: no compression target')
  assert.equal(targetVideoBytes(normalizeBridgeOptions({ maxVideoSizeMiB: 0, maxTotalMediaSizeMiB: 0 })), 0)
})

test('registerBridgeVideoRoutes serves GET limits and validates POST compression requests', async () => {
  const routes = []
  const ctx = {
    webServer: { register(route) { routes.push(route); return () => {} }, getOrigin: () => 'http://127.0.0.1:5173' },
    get(name) { if (name === 'connection') return { admit: () => ({}) }; return undefined },
  }
  const dispose = registerBridgeVideoRoutes(ctx, { getSettings: () => normalizeBridgeOptions({ maxVideoSizeMiB: 40, maxTotalMediaSizeMiB: 80 }) })
  assert.equal(typeof dispose, 'function')
  assert.equal(routes.length, 2)
  const limitsRoute = routes.find(r => r.path === BRIDGE_MEDIA_LIMITS_PATH)
  const compressRoute = routes.find(r => r.path === BRIDGE_COMPRESS_VIDEO_PATH)
  assert.ok(limitsRoute && compressRoute)
  assert.equal(BRIDGE_MEDIA_LIMITS_PATH, '/api/dsh-multimodal-support/bridge/media-limits')
  assert.equal(BRIDGE_COMPRESS_VIDEO_PATH, '/api/dsh-multimodal-support/bridge/compress-video')
  const invoke = async (route, method, headers, body) => {
    let status = 0; let raw = ''
    const req = { method, headers, async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)) } }
    const res = { writeHead(code) { status = code }, end(chunk) { if (chunk !== undefined) raw += String(chunk) } }
    await route.handler(req, res, { principal: { kind: 'owner' } })
    return { status, body: raw ? JSON.parse(raw) : null }
  }
  const ok = await invoke(limitsRoute, 'GET', { host: '127.0.0.1:5173' })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.equal(ok.body.maxVideoBytes, 40 * 1024 * 1024)
  const wrongMethod = await invoke(limitsRoute, 'POST', { host: '127.0.0.1:5173', 'content-type': 'application/json' }, {})
  assert.equal(wrongMethod.status, 405)
  const badExt = await invoke(compressRoute, 'POST', { host: '127.0.0.1:5173', 'content-type': 'application/json' }, { path: 'C:/tmp/note.txt' })
  assert.equal(badExt.status, 415)
  const noPath = await invoke(compressRoute, 'POST', { host: '127.0.0.1:5173', 'content-type': 'application/json' }, {})
  assert.equal(noPath.status, 400)
  const cross = await invoke(compressRoute, 'POST', { host: '127.0.0.1:5173', origin: 'http://evil.example', 'content-type': 'application/json' }, { path: 'C:/tmp/a.mp4' })
  assert.equal(cross.status, 403)
})
