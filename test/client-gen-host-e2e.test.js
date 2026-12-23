import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createMediaConfigStore } from '../host/config-store.js'

async function loadClientFactory() {
  const { readFile: rf } = await import('node:fs/promises')
  const code = await rf(new URL('../client.js', import.meta.url), 'utf8')
  let loadedModule
  const sandbox = { window: { __ModuleLoader__: { load(d) { loadedModule = d } } }, setTimeout, clearTimeout, URL }
  const vm = await import('node:vm')
  vm.runInNewContext(code, sandbox)
  const ReactStub = { createElement: () => ({}), useState: v => [v, () => {}], useRef: () => ({ current: null }) }
  const prim = {
    SettingsFormModel: class { bind() { return {} } }, SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField',
    settingsTextField: f => ({ field: f }), DisclosureRow: 'DisclosureRow', TextShimmer: 'TextShimmer',
  }
  return loadedModule.factory(id => id === 'react' ? ReactStub : prim)
}

test('client createGenConfigStore round-trips k32h real v2 host store: selection, presets, credentials库 write without plaintext on disk', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mm-v2-client-e2e-'))
  const secrets = new Map()
  const credentialsService = {
    async set(ref, val) { secrets.set(ref, String(val)) },
    async resolve(ref) { return secrets.has(ref) ? { value: secrets.get(ref) } : undefined },
    async describe(ref) { return { configured: secrets.has(ref) && secrets.get(ref) !== '' } },
  }
  const hostStore = createMediaConfigStore({
    directory: path.join(dir, 'own'),
    moDirectory: path.join(dir, 'no-mo'),
    credentials: credentialsService,
  })
  await hostStore.saveV2({
    version: 2,
    providers: [{
      id: 'mm', name: 'MiniMax', adapter: 'openai-images', baseUrl: 'https://api.minimaxi.com/v1',
      models: [
        { id: 'img-a', kind: 'image', adapter: 'openai-images', baseUrl: 'https://api.minimaxi.com/v1', options: {} },
        { id: 'img-b', kind: 'image', adapter: 'openai-images', baseUrl: 'https://api.minimaxi.com/v1', options: {} },
        { id: 'tts-a', kind: 'audio', adapter: 'minimax-speech', baseUrl: 'https://api.minimaxi.com/v1', options: {} },
      ],
    }],
    active: { image: { providerId: 'mm', modelId: 'img-a' }, audio: { providerId: 'mm', modelId: 'tts-a' }, video: { providerId: '', modelId: '' } },
    behavior: { outputLimit: true, proactiveRead: false, promptPresets: { image: [], audio: [], video: [] }, imageDefaults: { quality: 'high', auto: true, promptOptimization: true } },
  })

  const mod = await loadClientFactory()
  const gi = mod.genInternals
  const putBodies = []
  const fetchImpl = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase()
    if (method === 'GET') return { ok: true, status: 200, json: async () => ({ ok: true, config: await hostStore.publicView() }) }
    const body = JSON.parse(String(init.body))
    putBodies.push(body)
    // Mirror host/routes.js PUT branch
    const config = body && typeof body.section === 'string' && body.section
      ? await hostStore.save(body.section, body.config)
      : await hostStore.saveV2(body)
    return { ok: true, status: 200, json: async () => ({ ok: true, config }) }
  }

  const clientStore = gi.createGenConfigStore({ fetchImpl })
  await clientStore.refresh()
  assert.equal(clientStore.getSnapshot().wireVersion, 2)
  let cfg = clientStore.getSnapshot().config
  assert.equal(gi.triggerInfoForKind(cfg, 'image').model, 'img-a')
  assert.equal(gi.triggerInfoForKind(cfg, 'audio').model, 'tts-a')

  // 1. L2 selection of img-b over shared provider preserves tts-a audio model on host
  const nextImg = gi.nextSectionWithActive(cfg, 'image', 'mm', 'img-b')
  const r1 = await clientStore.putSection('image', nextImg)
  assert.equal(r1.ok, true)
  assert.equal(putBodies[0].section, undefined, 'client uses v2 partial PUT body')
  assert.ok(Array.isArray(putBodies[0].providers))
  const hostInternal = hostStore.readSync()
  assert.equal(hostInternal.active.image.modelId, 'img-b')
  assert.equal(hostInternal.active.image.modelId !== undefined, true)
  const mmInternal = hostInternal.providers.find(p => p.id === 'mm')
  assert.equal(mmInternal.models.length, 3, 'cross-type shared provider keeps image+audio models')
  assert.ok(mmInternal.models.some(m => m.id === 'tts-a' && m.kind === 'audio'))

  // 2. Provider credential write via view section -> secrets stored in credential service, never in media.json or public view
  const secImg = cfg.image
  const providersWithKey = secImg.providers.map(p => p.id === 'mm' ? { ...p, apiKey: 'plain-secret-key-abc-987', secretId: 'AKID-secret-id-xyz' } : p)
  const r2 = await clientStore.putSection('image', { ...secImg, providers: providersWithKey })
  assert.equal(r2.ok, true)
  const pubAfter = await hostStore.publicView()
  const pubMm = pubAfter.providers.find(p => p.id === 'mm')
  assert.equal(pubMm.keyConfigured, true)
  assert.equal(pubMm.hasSecretId, true)
  assert.equal(pubMm.credentials.secretId, true)
  assert.ok(secrets.size >= 2, 'key and secretId stored into credentials service')
  assert.ok(!JSON.stringify(pubAfter).includes('plain-secret-key-abc-987'), 'public view strips plaintext api key')
  assert.ok(!JSON.stringify(pubAfter).includes('AKID-secret-id-xyz'), 'public view strips plaintext secretId')
  const diskText = await readFile(hostStore.configFile, 'utf8')
  assert.ok(!diskText.includes('plain-secret-key-abc-987') && !diskText.includes('AKID-secret-id-xyz'), 'media.json on disk has zero plaintext secrets')

  // 3. Preset library write -> behavior.promptPresets.image on host updated, audio presets preserved
  await clientStore.refresh()
  cfg = clientStore.getSnapshot().config
  const imgDefaults = { ...cfg.image.defaults }
  const nextPresets = { image: [{ id: 'np1', name: '电影光', content: '电影感光影，{prompt}' }], audio: [{ id: 'ka', name: '有声', content: '朗读：{prompt}' }], video: [] }
  imgDefaults.promptPresets = nextPresets
  const r3 = await clientStore.putSection('image', { ...cfg.image, defaults: imgDefaults })
  assert.equal(r3.ok, true)
  const behaviorAfter = hostStore.readSync().behavior
  assert.equal(behaviorAfter.promptPresets.image.length, 1)
  assert.equal(behaviorAfter.promptPresets.image[0].id, 'np1')
  assert.equal(behaviorAfter.promptPresets.audio[0].id, 'ka')
})
