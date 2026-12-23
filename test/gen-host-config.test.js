import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createMediaConfigStore } from '../host/config-store.js'

const FAKE_IMAGE_KEY = 'sk-fake-image-key-9f8e7d6c5b'
const FAKE_MEDIA_KEY = 'sk-fake-media-key-1a2b3c4d5e'

function moImageFixture() {
  return {
    version: 1,
    providers: [{
      id: 'minimax-cn', name: 'MiniMax 中国', baseUrl: 'https://api.minimax.cn/v1',
      apiKeyEnv: 'REF_MINIMAX_IMAGE', protocol: 'openai-images', adapter: 'openai-images', presetId: 'minimax-cn',
      models: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'], names: { 'MiniMax-H3-Image': 'H3 标准' },
    }],
    active: { providerId: 'minimax-cn', model: 'MiniMax-H3-Image' },
    defaults: {
      quality: 'high', auto: true, width: 1024, height: 1024, aspect: '1:1',
      promptOptimization: true, outputLimit: true, proactiveRead: false,
      promptPresets: { image: [{ id: 'p1', name: '三视图', content: '角色：{prompt}' }], audio: [], video: [] },
    },
  }
}

function moMediaFixture() {
  return {
    version: 1,
    audio: {
      providers: [
        { id: 'minimax-speech', name: 'MiniMax 语音', protocol: 'minimax-speech', baseUrl: 'https://api.minimax.cn/v1', models: ['speech-2.8-hd', 'speech-2.8-turbo'], options: {}, keyRef: 'REF_SPEECH_KEY' },
        { id: 'minimax-music', name: 'MiniMax 音乐', protocol: 'minimax-music', baseUrl: 'https://api.minimax.cn/v1', models: ['music-3.0', 'music-2.6'], options: {}, keyRef: 'REF_MUSIC_KEY' },
      ],
      active: { providerId: 'minimax-speech', model: 'auto' }, outputLimit: true,
    },
    video: {
      providers: [
        { id: 'minimax-video', name: 'MiniMax 海螺', protocol: 'minimax-video', baseUrl: 'https://api.minimax.cn', models: ['MiniMax-H3'], options: {}, modelOptions: { 'MiniMax-H3': { options: { duration: null, resolution: null, ratio: null } } }, keyRef: 'REF_VIDEO_KEY' },
        { id: 'minimax-video-fast', name: 'MiniMax 海螺极速', protocol: 'minimax-video-fast', baseUrl: 'https://api.minimax.cn', models: ['MiniMax-H3-Highspeed', 'MiniMax-H3-Lite', 'MiniMax-H3-Max'], options: {}, keyRef: 'REF_VFAST_KEY' },
      ],
      active: { providerId: 'minimax-video', model: 'auto' }, outputLimit: true,
    },
  }
}

async function makeFixtureRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'mm-v2-cfg-'))
  const moHome = path.join(root, 'dsh-home')
  await mkdir(path.join(moHome, 'mo-image'), { recursive: true })
  await mkdir(path.join(moHome, 'mo-anything'), { recursive: true })
  await writeFile(path.join(moHome, 'mo-image', 'config.json'), JSON.stringify(moImageFixture(), null, 2))
  await writeFile(path.join(moHome, 'mo-anything', 'config.json'), JSON.stringify(moMediaFixture(), null, 2))
  return { root, moHome, ownDir: path.join(root, 'own-state') }
}

function makeVault(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    calls: { set: [], resolve: [] },
    async set(ref, value) { this.calls.set.push([ref, value]); map.set(ref, value) },
    async resolve(ref) { this.calls.resolve.push(ref); return map.has(ref) ? { value: map.get(ref) } : undefined },
    async describe(ref) { return { configured: map.has(ref), source: 'vault' } },
  }
}

test('mo image/audio/video configs migrate directly to v2 (account containers + per-kind models), idempotently and read-only', async () => {
  const { moHome, ownDir } = await makeFixtureRoot()
  const vault = makeVault({ REF_MINIMAX_IMAGE: 'vault-img-key', REF_SPEECH_KEY: FAKE_MEDIA_KEY })
  const store = createMediaConfigStore({ directory: ownDir, moDirectory: moHome, credentials: () => vault })
  const cfg = await store.read()
  assert.equal(cfg.version, 2)
  assert.equal(Array.isArray(cfg.providers), true)
  assert.deepEqual(cfg.active.image, { providerId: 'minimax-cn', modelId: 'MiniMax-H3-Image' })
  assert.deepEqual(cfg.active.audio, { providerId: 'minimax-speech', modelId: 'auto' })
  assert.deepEqual(cfg.active.video, { providerId: 'minimax-video', modelId: 'auto' })
  assert.equal(cfg.behavior.outputLimit, true)
  assert.equal(cfg.behavior.promptPresets.image[0].id, 'p1')
  assert.equal(cfg.behavior.imageDefaults.quality, 'high')

  const imgProv = cfg.providers.find(p => p.id === 'minimax-cn')
  assert.equal(imgProv.adapter, 'openai-images')
  assert.equal(imgProv.baseUrl, 'https://api.minimax.cn/v1')
  assert.equal(imgProv.credentials.keyRef, 'REF_MINIMAX_IMAGE')
  assert.deepEqual(imgProv.models.map(m => m.id), ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'])
  assert.ok(imgProv.models.every(m => m.kind === 'image' && m.customFormat === false))
  assert.equal(imgProv.models[0].name, 'H3 标准')
  assert.equal(imgProv.models[0].adapter, 'openai-images')

  const vfast = cfg.providers.find(p => p.id === 'minimax-video-fast')
  assert.equal(vfast.models.length, 3)
  assert.ok(vfast.models.every(m => m.kind === 'video'))
  const vh3 = cfg.providers.find(p => p.id === 'minimax-video').models[0]
  assert.deepEqual(vh3.options, { duration: null, resolution: null, ratio: null })

  // 源 mo 文件未被改动；磁盘自有文件已是 v2 且无 token 明文。
  assert.equal(JSON.parse(await readFile(path.join(ownDir, 'media.json'), 'utf8')).version, 2)
  const pub = await store.publicView()
  assert.equal(pub.version, 2)
  const pubText = JSON.stringify(pub)
  assert.ok(!pubText.includes(FAKE_IMAGE_KEY) && !pubText.includes(FAKE_MEDIA_KEY))
  assert.equal(pub.providers.find(p => p.id === 'minimax-cn').keyConfigured, true)
  assert.ok(Array.isArray(pub.providers.find(p => p.id === 'minimax-cn').models))

  // 幂等：改动 mo 源文件，新建 store 读取也不覆盖已有 v2。
  const changed = moImageFixture()
  changed.active.model = 'MiniMax-H3-Image-Highspeed'
  await writeFile(path.join(moHome, 'mo-image', 'config.json'), JSON.stringify(changed))
  const store2 = createMediaConfigStore({ directory: ownDir, moDirectory: moHome })
  assert.equal((await store2.read()).active.image.modelId, 'MiniMax-H3-Image')
})

test('existing v1 own media.json is upgraded once to v2 on disk (customFormat false, active & defaults mapped) and mtime hot-read works', async () => {
  const { moHome, ownDir } = await makeFixtureRoot()
  await mkdir(ownDir, { recursive: true })
  const v1Own = {
    version: 1,
    image: {
      providers: [{ id: 'own-prov', name: 'Own', baseUrl: 'https://own.example/v1', adapter: 'openai-images', protocol: 'openai-images', models: ['own-model'], apiKeyEnv: 'OWN_REF', modelOptions: { 'own-model': { options: { foo: 'bar' } } } }],
      active: { providerId: 'own-prov', model: 'own-model' },
      defaults: { auto: false, width: 1280, height: 720, quality: 'medium', outputLimit: false, promptOptimization: false },
    },
    audio: { providers: [], active: { providerId: '', model: '' }, outputLimit: true },
    video: { providers: [], active: { providerId: '', model: '' }, outputLimit: false },
  }
  const ownFile = path.join(ownDir, 'media.json')
  await writeFile(ownFile, JSON.stringify(v1Own, null, 2))
  const store = createMediaConfigStore({ directory: ownDir, moDirectory: moHome })
  const cfg = await store.read()
  assert.equal(cfg.version, 2)
  assert.equal(cfg.providers.length, 1, 'mo providers not imported over existing v1 own config')
  const p = cfg.providers[0]
  assert.equal(p.adapter, 'openai-images')
  assert.equal(p.models[0].id, 'own-model')
  assert.equal(p.models[0].kind, 'image')
  assert.equal(p.models[0].customFormat, false)
  assert.equal(p.models[0].adapter, 'openai-images', 'provider adapter copied into model entry on v1->v2')
  assert.equal(p.models[0].baseUrl, 'https://own.example/v1')
  assert.deepEqual(p.models[0].options, { foo: 'bar' })
  assert.deepEqual(cfg.active.image, { providerId: 'own-prov', modelId: 'own-model' })
  assert.equal(cfg.behavior.outputLimit, false)
  assert.deepEqual(cfg.behavior.outputLimits, { image: false, audio: true, video: false })
  assert.equal(cfg.behavior.imageDefaults.width, 1280)
  assert.equal(cfg.behavior.imageDefaults.promptOptimization, false)
  assert.equal(JSON.parse(await readFile(ownFile, 'utf8')).version, 2, 'upgraded v2 persisted atomically')

  // 空白 {} 自有文件视为空，触发一次 mo 导入 v2；随后热读外部修改生效。
  await writeFile(ownFile, '{}')
  const storeBlank = createMediaConfigStore({ directory: ownDir, moDirectory: moHome })
  assert.equal((await storeBlank.read()).version, 2)
  assert.equal(storeBlank.readSync().providers.length, 5)
  const next = structuredClone(storeBlank.readSync())
  next.behavior.proactiveRead = true
  await writeFile(ownFile, JSON.stringify(next, null, 4))
  assert.equal(storeBlank.readSync().behavior.proactiveRead, true)
  assert.equal((await storeBlank.read()).behavior.proactiveRead, true)
})

test('v2 saveSections stores apiKey and SecretId into credential vault (never plaintext on disk), round-trip keeps refs and strips public plaintext', async () => {
  const { moHome, ownDir } = await makeFixtureRoot()
  const vault = makeVault()
  const store = createMediaConfigStore({ directory: ownDir, moDirectory: moHome, credentials: () => vault })
  await store.read()
  const tencentProv = {
    id: 'tc', name: '腾讯云 TTS',
    secretId: 'AKID_FAKE_SECRET_ID_PLAIN_1', secretKey: 'FAKE_SECRET_KEY_PLAIN_2',
    defaultHeaders: [{ name: 'X-Default', value: 'd' }],
    models: [{ id: 'TextToVoice', kind: 'audio', adapter: 'tencent-tts', baseUrl: 'https://tts.tencentcloudapi.com', options: { voice: 101 } }],
  }
  const pub = await store.saveSections({ providers: [tencentProv] })
  const rawText = await readFile(path.join(ownDir, 'media.json'), 'utf8')
  assert.ok(!rawText.includes('AKID_FAKE_SECRET_ID_PLAIN_1'), 'SecretId plaintext not persisted')
  assert.ok(!rawText.includes('FAKE_SECRET_KEY_PLAIN_2'), 'SecretKey plaintext not persisted')
  assert.ok(!JSON.stringify(pub).includes('AKID_FAKE_SECRET_ID_PLAIN_1'))
  const pubP = pub.providers[0]
  assert.equal(pubP.credentials.secretId, true)
  assert.equal(pubP.hasSecretId, true)
  assert.equal(pubP.credentials.secretKey, true)
  assert.ok(pubP.credentials.keyRef || pubP.credentials.secretKeyRef)
  assert.ok(pubP.credentials.secretIdRef)
  assert.equal(pubP.secretId, undefined)

  // 模拟表单拿公开视图回填提交（带布尔 credentials.secretId 与引用）：引用不丢、凭据不被覆盖或误解。
  const round = await store.saveSections({ providers: [{ ...pubP, name: '腾讯云改名' }] })
  assert.equal(round.providers[0].name, '腾讯云改名')
  const internal = (await store.read()).providers[0]
  assert.equal(internal.credentials.secretIdRef, pubP.credentials.secretIdRef)
  assert.ok([...vault.map.values()].includes('AKID_FAKE_SECRET_ID_PLAIN_1'))
  const resolved = await store.resolveMediaCredential(internal)
  assert.equal(resolved.credentials.secretId, 'AKID_FAKE_SECRET_ID_PLAIN_1')
  assert.equal(resolved.apiKey, 'FAKE_SECRET_KEY_PLAIN_2', 'SecretKey used as TC3 secretKey/apiKey')
})
