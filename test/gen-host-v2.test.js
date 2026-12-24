import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createMediaConfigStore } from '../host/config-store.js'
import { applyGeneration } from '../host/generation.js'
import { executeImageApi, imageModelCaps, resolveImageAdapterId } from '../providers/image.js'
import { generateMedia } from '../providers/media.js'

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PNG = Buffer.from(PNG_B64, 'base64')
const MP3_BYTES = Buffer.concat([Buffer.from('ID3'), Buffer.from('fake-mp3-payload')])
const WAV_BYTES = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WAVEfmt fake-wave-data')])

function makeVault() {
  const map = new Map()
  return {
    map,
    async set(ref, value) { map.set(ref, value) },
    async resolve(ref) { return map.has(ref) ? { value: map.get(ref) } : undefined },
    async describe(ref) { return { configured: map.has(ref) } },
  }
}

function headerCI(headers, name) {
  const lower = name.toLowerCase()
  const keys = Object.keys(headers || {}).filter(k => k.toLowerCase() === lower)
  return { count: keys.length, value: keys.length ? String(headers[keys[0]]) : undefined }
}

test('customFormat=false uses provider adapter/baseUrl/headers only; customFormat=true overrides per model and merges headers case-insensitively', async () => {
  const v2Input = {
    version: 2,
    providers: [{
      id: 'shared-acct', name: '共享账号', adapter: 'openai-images', protocol: 'openai-images', baseUrl: 'https://acct-img.example/v1',
      credentials: { keyRef: 'SHARED_REF' },
      defaultHeaders: [{ name: 'X-Org', value: 'acct-org' }, { name: 'X-Acct', value: 'yes' }],
      models: [
        {
          id: 'm-default', kind: 'image', customFormat: false,
          adapter: 'google-gemini', baseUrl: 'https://model-ignored.example/v1beta',
          headers: [{ name: 'X-Model-Only', value: 'should-not-send' }],
          options: { quality: 'high' }, promptPresetId: 'preset-x', promptOptimization: false,
        },
        {
          id: 'm-custom', kind: 'image', customFormat: true,
          adapter: 'google-gemini', baseUrl: 'https://gemini.custom.example/v1beta',
          headers: [{ name: 'x-org', value: 'model-org' }, { name: 'X-Model', value: 'm-cus' }],
          options: { quality: 'medium' },
        },
      ],
    }],
    active: { image: { providerId: 'shared-acct', modelId: 'm-default' } },
    behavior: { outputLimit: false },
  }
  const dir = await mkdtemp(path.join(tmpdir(), 'mm-v2-profile-'))
  const vault = makeVault()
  await vault.set('SHARED_REF', 'shared-account-api-key')
  const store = createMediaConfigStore({ directory: dir, moDirectory: path.join(dir, 'mo-none'), credentials: () => vault })
  await store.saveV2(v2Input)
  const cfg = await store.read()

  const savedModels = cfg.providers[0].models
  assert.equal(savedModels[0].options.quality, 'high')
  assert.equal(savedModels[0].promptPresetId, 'preset-x')
  assert.equal(savedModels[0].promptOptimization, false)

  const engineProvider = {
    adapter: 'openai-images', protocol: 'openai-images', baseUrl: 'https://acct-img.example/v1',
    defaultHeaders: [{ name: 'X-Org', value: 'acct-org' }, { name: 'X-Acct', value: 'yes' }],
    modelProfiles: Object.fromEntries(savedModels.map(m => [m.id, m])),
    modelOptions: Object.fromEntries(savedModels.map(m => [m.id, m])),
  }
  const calls = []
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {}, body: init.body })
    if (String(url).includes(':generateContent')) {
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG_B64 } }] } }] }), { status: 200 })
    }
    return new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }] }), { status: 200 })
  }

  const r1 = await executeImageApi({ kind: 'generate', provider: engineProvider, model: 'm-default', apiKey: 'shared-account-api-key', prompt: 'cat', fetch: fakeFetch })
  assert.equal(calls[0].url, 'https://acct-img.example/v1/images/generations')
  assert.equal(headerCI(calls[0].headers, 'x-org').value, 'acct-org')
  assert.equal(headerCI(calls[0].headers, 'x-model-only').count, 0)
  assert.equal(r1.contentType, 'image/png')
  assert.equal(resolveImageAdapterId(engineProvider, 'm-default'), 'openai-images')
  assert.equal(imageModelCaps(engineProvider, 'm-default').adapterId, 'openai-images')

  const r2 = await executeImageApi({ kind: 'generate', provider: engineProvider, model: 'm-custom', apiKey: 'shared-account-api-key', prompt: 'cat', fetch: fakeFetch })
  assert.equal(calls[1].url, 'https://gemini.custom.example/v1beta/models/m-custom:generateContent')
  assert.equal(headerCI(calls[1].headers, 'x-org').count, 1)
  assert.equal(headerCI(calls[1].headers, 'x-org').value, 'model-org')
  assert.equal(headerCI(calls[1].headers, 'x-model').value, 'm-cus')
  assert.equal(headerCI(calls[1].headers, 'x-acct').value, 'yes')
  assert.equal(calls[1].headers['x-goog-api-key'], 'shared-account-api-key')
  assert.equal(resolveImageAdapterId(engineProvider, 'm-custom'), 'google-gemini')
  assert.equal(imageModelCaps(engineProvider, 'm-custom').adapterId, 'google-gemini')
  assert.ok(r2.bytes.length > 0)
})

test('media engine honors modelEntry customFormat for adapter/baseUrl/headers', async () => {
  const calls = []
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: String(init.method || 'GET'), headers: init.headers || {}, body: init.body })
    if (String(url).endsWith('/t2a_v2')) {
      return new Response(JSON.stringify({ data: { audio: MP3_BYTES.toString('hex') }, base_resp: { status_code: 0 } }), { status: 200 })
    }
    if (String(url) === 'https://custom-tts.example/v1/audio/speech') {
      return new Response(MP3_BYTES, { status: 200, headers: { 'content-type': 'audio/mpeg' } })
    }
    throw new Error('unexpected url ' + url)
  }

  await generateMedia({
    providerId: 'minimax-speech', model: 'speech-2.8-hd', audioType: 'speech', prompt: '你好',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: 'shared-account-api-key',
    defaultHeaders: [{ name: 'X-Org', value: 'acct-org' }, { name: 'X-Acct', value: 'yes' }],
    modelEntry: { customFormat: false, adapter: 'openai-compatible-speech', baseUrl: 'https://wrong-model.example/v1', headers: [{ name: 'X-Model', value: 'no' }] },
    fetch: fakeFetch, pollIntervalMs: 1,
  })
  assert.equal(calls[0].url, 'https://api.minimax.cn/v1/t2a_v2')
  assert.equal(headerCI(calls[0].headers, 'x-org').value, 'acct-org')
  assert.equal(headerCI(calls[0].headers, 'x-model').count, 0)

  await generateMedia({
    providerId: 'minimax-speech', model: 'tts-1', audioType: 'speech', prompt: 'Override me',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: 'shared-account-api-key',
    defaultHeaders: [{ name: 'X-Org', value: 'acct-org' }, { name: 'X-Acct', value: 'yes' }],
    modelEntry: { customFormat: true, adapter: 'openai-compatible-speech', baseUrl: 'https://custom-tts.example/v1', headers: [{ name: 'x-org', value: 'model-org' }] },
    fetch: fakeFetch, pollIntervalMs: 1,
  })
  assert.equal(calls[1].url, 'https://custom-tts.example/v1/audio/speech')
  assert.equal(headerCI(calls[1].headers, 'x-org').count, 1)
  assert.equal(headerCI(calls[1].headers, 'x-org').value, 'model-org')
  assert.equal(headerCI(calls[1].headers, 'x-acct').value, 'yes')
  assert.equal(headerCI(calls[1].headers, 'authorization').value, 'Bearer shared-account-api-key')
})

test('one shared account across image/audio/video resolves one common key in all three generation tools', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mm-v2-shared-'))
  const vault = makeVault()
  await vault.set('DSH_MM_SHARED_API_KEY', 'one-shared-key-for-all-kinds')
  const v2 = {
    version: 2,
    providers: [{
      id: 'minimax-all', name: 'MiniMax 统一账号',
      credentials: { keyRef: 'DSH_MM_SHARED_API_KEY' },
      adapter: 'openai-images', protocol: 'openai-images', baseUrl: 'https://api.minimax.cn/v1',
      models: [
        { id: 'MiniMax-H3-Image', kind: 'image', adapter: 'openai-images', baseUrl: 'https://api.minimax.cn/v1' },
        { id: 'speech-2.8-hd', kind: 'audio', adapter: 'minimax-speech', baseUrl: 'https://api.minimax.cn/v1', customFormat: true },
        { id: 'MiniMax-H3', kind: 'video', adapter: 'minimax-video', baseUrl: 'https://api.minimax.cn', customFormat: true },
      ],
    }],
    active: {
      image: { providerId: 'minimax-all', modelId: 'MiniMax-H3-Image' },
      audio: { providerId: 'minimax-all', modelId: 'speech-2.8-hd' },
      video: { providerId: 'minimax-all', modelId: 'MiniMax-H3' },
    },
    behavior: { outputLimit: false, proactiveRead: false },
  }
  const tools = new Map()
  const imgReqs = []
  const mediaReqs = []
  const ctx = {
    logger: { info() {}, warn() {} },
    tools: { register(t) { tools.set(t.name, t); return () => {} } },
    effect(fn) { fn(); return () => {} }, on() {},
    get(name) { return name === 'credentials' ? vault : undefined },
    webServer: { register() { return () => {} } },
    systemPrompt: { section() { return () => {} }, variable() { return () => {} } },
  }
  const gen = applyGeneration(ctx, {
    directory: path.join(dir, 'own'), moDirectory: path.join(dir, 'no-mo'),
    executeImageApi: async req => { imgReqs.push(req); return { bytes: PNG, contentType: 'image/png', model: req.model } },
    generateMedia: async req => { mediaReqs.push(req); const isVid = req.providerId.startsWith('minimax-video'); return { bytes: isVid ? WAV_BYTES : MP3_BYTES, extension: isVid ? 'mp4' : 'mp3' } },
  })
  await gen.store.saveV2(v2)
  const cfg = await gen.store.read()
  assert.equal(cfg.providers.length, 1, 'single account container holds all three kinds')

  const iOut = await tools.get('image_generate').execute({ prompt: '猫', preferences: { skipped: true } }, {})
  const aOut = await tools.get('audio_generate').execute({ prompt: '你好', preferences: { skipped: true } }, {})
  const vOut = await tools.get('video_generate').execute({ prompt: '海浪', preferences: { skipped: true } }, {})
  assert.ok(iOut.path && aOut.path && vOut.path)
  assert.equal(imgReqs[0].apiKey, 'one-shared-key-for-all-kinds')
  assert.equal(mediaReqs[0].apiKey, 'one-shared-key-for-all-kinds')
  assert.equal(mediaReqs[1].apiKey, 'one-shared-key-for-all-kinds')
  assert.equal(mediaReqs[0].providerId, 'minimax-speech')
  assert.equal(mediaReqs[1].providerId, 'minimax-video')
  // 返回的 v2 公开视图凭据已脱敏但状态灯亮起。
  const pub = await gen.store.publicView()
  assert.equal(pub.providers[0].keyConfigured, true)
  assert.ok(!JSON.stringify(pub).includes('one-shared-key-for-all-kinds'))
})

test('Tencent SecretId/SecretKey chain: PUT -> vault -> public status lights -> TC3 signed Authorization header + extraRef fallback', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mm-v2-tc3-'))
  const vault = makeVault()
  const store = createMediaConfigStore({ directory: dir, moDirectory: path.join(dir, 'no-mo'), credentials: () => vault })
  const SID = 'AKID_VAULT_SECRET_ID_001'
  const SKEY = 'TENCENT_VAULT_SECRET_KEY_002'
  await store.saveV2({
    version: 2,
    providers: [{
      id: 'tc-tts', name: '腾讯语音', adapter: 'tencent-tts', protocol: 'tencent-tts', baseUrl: 'https://tts.tencentcloudapi.com',
      secretId: SID, secretKey: SKEY,
      models: [{ id: 'TextToVoice', kind: 'audio', adapter: 'tencent-tts', baseUrl: 'https://tts.tencentcloudapi.com' }],
    }],
    active: { audio: { providerId: 'tc-tts', modelId: 'TextToVoice' } },
    behavior: { outputLimit: false },
  })
  const disk = await readFile(path.join(dir, 'media.json'), 'utf8')
  assert.ok(!disk.includes(SID) && !disk.includes(SKEY), 'plaintext SecretId/SecretKey never written to config file')
  const pub = await store.publicView()
  assert.ok(!JSON.stringify(pub).includes(SID) && !JSON.stringify(pub).includes(SKEY))
  assert.equal(pub.providers[0].credentials.secretId, true)
  assert.equal(pub.providers[0].hasSecretId, true)
  assert.equal(pub.providers[0].credentials.secretKey, true)

  const internalProv = (await store.read()).providers[0]
  const cred = await store.resolveMediaCredential(internalProv)
  assert.equal(cred.credentials.secretId, SID)
  assert.equal(cred.apiKey, SKEY)

  let sentHeaders = null
  const fakeFetch = async (url, init = {}) => {
    sentHeaders = init.headers || {}
    return new Response(JSON.stringify({ Response: { Audio: WAV_BYTES.toString('base64'), RequestId: 'req-tc-1' } }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const res = await generateMedia({
    providerId: 'tencent-tts', model: 'TextToVoice', prompt: '签名验证',
    apiKey: cred.apiKey, credentials: cred.credentials, baseUrl: 'https://tts.tencentcloudapi.com',
    fetch: fakeFetch, pollIntervalMs: 1,
  })
  assert.ok(res.bytes && res.bytes.length > 0)
  const auth = headerCI(sentHeaders, 'authorization').value
  assert.ok(auth && auth.includes('Credential=' + SID + '/'), 'TC3 Authorization carries SecretId from vault chain, got ' + auth)

  await vault.set('REF_TC_EXTRA', JSON.stringify({ SecretId: 'AKID_FROM_EXTRA_9', SecretKey: 'SK_FROM_EXTRA_9' }))
  const viaExtra = await store.resolveMediaCredential({ credentials: { extraRef: 'REF_TC_EXTRA' } })
  assert.equal(viaExtra.credentials.secretId, 'AKID_FROM_EXTRA_9')
  assert.equal(viaExtra.apiKey, 'SK_FROM_EXTRA_9')
})
