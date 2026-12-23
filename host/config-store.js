import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { statSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  KINDS, createEmptyConfig, defaultImageDefaults, defaultPromptPresets, isV1Document,
  normalizeV1Section, normalizeV2Config, migrateV1ToV2, moConfigsToV2,
  normalizeCredentialsRefs, normalizeProviderV2,
} from './v2-schema.js'

export { createEmptyConfig }
export const MEDIA_SECTIONS = KINDS

export function defaultOwnDirectory() {
  return process.env.DSH_MULTIMODAL_SUPPORT_HOME || path.join(homedir(), '.dsh', 'dsh-multimodal-support')
}

export function defaultMoHome() {
  return process.env.DSH_HOME || path.join(homedir(), '.dsh')
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function createEmptySection(kind) {
  return normalizeV1Section(kind, undefined)
}

export function normalizeSection(kind, raw) {
  return normalizeV1Section(kind, raw)
}

export function normalizeConfig(raw) {
  if (!record(raw)) return createEmptyConfig()
  if (isV1Document(raw)) return migrateV1ToV2(raw)
  if (raw.version !== 2 && Array.isArray(raw.providers) && record(raw.active) && ('providerId' in raw.active)) {
    return migrateV1ToV2({ version: 1, image: raw })
  }
  return normalizeV2Config(raw)
}

function isBlankDocument(text) {
  const trimmed = String(text || '').trim()
  if (!trimmed) return true
  try {
    const value = JSON.parse(trimmed)
    return record(value) && Object.keys(value).length === 0
  } catch { return false }
}

async function readJsonIfPresent(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT' || error instanceof SyntaxError) return undefined
    throw error
  }
}

function refSlug(id) {
  return String(id || 'provider').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'PROVIDER'
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() ? value : undefined
}

export function createMediaConfigStore(options = {}) {
  const directory = options.directory || defaultOwnDirectory()
  const file = options.configFile || path.join(directory, 'media.json')
  const moDirectory = options.moDirectory || defaultMoHome()
  const log = options.log || (() => {})
  const credentialsAccessor = typeof options.credentials === 'function'
    ? options.credentials : () => options.credentials
  // 内存兜底凭据（仅在宿主凭据服务不可用时生效，绝不写入 media.json）。
  const memorySecrets = new Map()
  let cache = null
  let queue = Promise.resolve()
  let revision = 0

  const serialize = (action) => {
    const result = queue.then(action, action)
    queue = result.catch(() => {})
    return result
  }

  async function stampOf(target) {
    const s = await stat(target, { bigint: true })
    return s.dev + ':' + s.ino + ':' + s.size + ':' + s.mtimeNs + ':' + s.ctimeNs
  }

  async function writeAtomic(config) {
    await mkdir(directory, { recursive: true })
    const tmp = file + '.' + randomUUID() + '.tmp'
    await writeFile(tmp, JSON.stringify(config, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
    await rename(tmp, file)
  }

  function remember(config) {
    return stampOf(file).then(stamp => {
      cache = { stamp, config }
      return config
    })
  }

  async function storeSecret(ref, value) {
    if (!ref || typeof value !== 'string' || !value) return
    const service = credentialsAccessor?.()
    if (typeof service?.set === 'function') {
      await service.set(ref, value)
      memorySecrets.set(ref, value)
      return
    }
    memorySecrets.set(ref, value)
  }

  async function resolveSecret(ref) {
    if (!ref || typeof ref !== 'string') return ''
    const service = credentialsAccessor?.()
    if (typeof service?.resolve === 'function') {
      try {
        const hit = await service.resolve(ref)
        if (hit && typeof hit.value === 'string' && hit.value) return hit.value
      } catch { /* fall through to memory/env fallback */ }
    }
    if (memorySecrets.has(ref)) return memorySecrets.get(ref)
    if (process.env[ref]) return process.env[ref]
    return ''
  }

  async function refConfigured(ref) {
    if (!ref) return false
    const service = credentialsAccessor?.()
    if (typeof service?.describe === 'function') {
      try {
        const info = await service.describe(ref)
        if (info?.configured) return true
      } catch { /* fall back */ }
    }
    if (memorySecrets.has(ref) || process.env[ref]) return true
    return Boolean(await resolveSecret(ref))
  }

  async function tryMigrate() {
    // 仅从 mo 导入的场景：自有文件缺失或为空。v1 自有文件的升级到 v2 在 readInternal 单独处理。
    try {
      const s = await stat(file, { bigint: true })
      if (s.size > 0n) {
        const text = await readFile(file, 'utf8')
        if (!isBlankDocument(text)) return false
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    const [moImage, moMedia] = await Promise.all([
      readJsonIfPresent(path.join(moDirectory, 'mo-image', 'config.json')),
      readJsonIfPresent(path.join(moDirectory, 'mo-anything', 'config.json')),
    ])
    if (!moImage && !moMedia) return false
    const next = moConfigsToV2(moImage, moMedia)
    await writeAtomic(next)
    await remember(next)
    revision++
    log('migrated mo image/audio/video configs directly into v2 media.json (read-only source)')
    return true
  }

  async function readInternal() {
    await tryMigrate()
    let stamp
    try { stamp = await stampOf(file) } catch (error) {
      cache = null
      if (error?.code === 'ENOENT') return createEmptyConfig()
      throw error
    }
    if (cache?.stamp === stamp) return cache.config
    const raw = JSON.parse(await readFile(file, 'utf8'))
    if (record(raw) && raw.version !== 2) {
      // 磁盘上已有 v1 自有配置：一次性升级写回 v2（此后 version===2 不再触发）。
      const upgraded = normalizeConfig(raw)
      await writeAtomic(upgraded)
      await remember(upgraded)
      revision++
      log('upgraded existing v1 media.json to config contract v2')
      return upgraded
    }
    const config = normalizeV2Config(raw)
    cache = { stamp, config }
    return config
  }

  function readSync() {
    try {
      const s = statSync(file, { bigint: true })
      const stamp = s.dev + ':' + s.ino + ':' + s.size + ':' + s.mtimeNs + ':' + s.ctimeNs
      if (cache?.stamp === stamp) return cache.config
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (isBlankDocument(JSON.stringify(raw))) return createEmptyConfig()
      const config = normalizeConfig(raw)
      cache = { stamp, config }
      return config
    } catch { return createEmptyConfig() }
  }

  const read = () => serialize(readInternal)

  async function sanitizeDraftProvider(draftRaw, prev, index) {
    const draft = structuredClone(draftRaw || {})
    const prevCreds = prev?.credentials || {}
    const credsIn = record(draft.credentials) ? draft.credentials : {}
    const pickRef = (name, topKey) => nonEmptyString(credsIn[name]) || nonEmptyString(draft[topKey]) || nonEmptyString(prevCreds[name]) || nonEmptyString(prev?.[topKey]) || undefined
    let keyRef = pickRef('keyRef', 'apiKeyEnv')
    let extraRef = pickRef('extraRef', 'extraRef')
    let secretIdRef = pickRef('secretIdRef', 'secretIdRef')
    let secretKeyRef = pickRef('secretKeyRef', 'secretKeyRef')
    const apiKeyEnv = nonEmptyString(draft.apiKeyEnv) || nonEmptyString(prevCreds.apiKeyEnv)

    const incomingKey = nonEmptyString(draft.apiKey) || nonEmptyString(credsIn.apiKey) || nonEmptyString(draft.key)
    const incomingSecretId = nonEmptyString(draft.secretId) || nonEmptyString(credsIn.secretId) || nonEmptyString(credsIn.SecretId) || nonEmptyString(draft.SecretId)
    const incomingSecretKey = nonEmptyString(draft.secretKey) || nonEmptyString(credsIn.secretKey) || nonEmptyString(credsIn.SecretKey) || nonEmptyString(draft.SecretKey)
    const id = draft.id || ('provider-' + (index + 1))

    if (incomingKey) {
      if (!keyRef) keyRef = 'DSH_MM_' + refSlug(id) + '_API_KEY'
      await storeSecret(keyRef, incomingKey)
    }
    if (incomingSecretId) {
      if (!secretIdRef) secretIdRef = 'DSH_MM_' + refSlug(id) + '_SECRET_ID'
      await storeSecret(secretIdRef, incomingSecretId)
    }
    if (incomingSecretKey) {
      if (!secretKeyRef) secretKeyRef = 'DSH_MM_' + refSlug(id) + '_SECRET_KEY'
      await storeSecret(secretKeyRef, incomingSecretKey)
    }
    // 支持表单提交额外多字段凭据（appid / SecretId 等 JSON 集合）：合并进 extraRef 指向的 JSON。
    const extraPatch = record(draft.extraCredentials) ? draft.extraCredentials : (record(credsIn.extraFields) ? credsIn.extraFields : null)
    if (extraPatch) {
      if (!extraRef) extraRef = 'DSH_MM_' + refSlug(id) + '_EXTRA'
      let current = {}
      const existing = await resolveSecret(extraRef)
      if (existing) { try { current = JSON.parse(existing) || {} } catch {} }
      for (const [k, v] of Object.entries(extraPatch)) {
        if (typeof v === 'string' && v) current[k] = v
        else if (v === null || v === '') delete current[k]
      }
      await storeSecret(extraRef, JSON.stringify(current))
    }

    for (const field of ['apiKey', 'secretId', 'SecretId', 'secretKey', 'SecretKey', 'key', 'extraCredentials']) delete draft[field]
    for (const field of ['keyRef', 'extraRef', 'secretIdRef', 'secretKeyRef']) delete draft[field]
    draft.credentials = normalizeCredentialsRefs({ keyRef, extraRef, secretIdRef, secretKeyRef, apiKeyEnv })
    return normalizeProviderV2(draft, index)
  }

  async function resolveFullCredentials(provider) {
    if (!provider) return { apiKey: '', secretId: '', secretKey: '', credentials: {} }
    const creds = record(provider.credentials) ? provider.credentials : {}
    const keyRef = creds.keyRef || provider.keyRef || provider.apiKeyEnv
    const secretIdRef = creds.secretIdRef || provider.secretIdRef
    const secretKeyRef = creds.secretKeyRef || provider.secretKeyRef
    const extraRef = creds.extraRef || provider.extraRef
    let apiKey = await resolveSecret(keyRef)
    if (!apiKey && creds.apiKeyEnv) apiKey = await resolveSecret(creds.apiKeyEnv)
    if (!apiKey && provider.key) apiKey = String(provider.key)
    const secretId = (await resolveSecret(secretIdRef))
      || nonEmptyString(provider.secretId) || ''
    let secretKey = await resolveSecret(secretKeyRef)
    let extra = {}
    if (extraRef) {
      const raw = await resolveSecret(extraRef)
      if (raw) { try { const parsed = JSON.parse(raw); if (record(parsed)) extra = parsed } catch {} }
    }
    const extraSecretId = nonEmptyString(extra.secretId) || nonEmptyString(extra.SecretId) || ''
    const extraSecretKey = nonEmptyString(extra.secretKey) || nonEmptyString(extra.SecretKey) || ''
    const finalSecretId = secretId || extraSecretId
    const finalSecretKey = secretKey || extraSecretKey || apiKey
    if (!apiKey) apiKey = finalSecretKey
    const credentials = { ...extra }
    if (finalSecretId) { credentials.secretId = finalSecretId; credentials.SecretId = finalSecretId }
    if (finalSecretKey) { credentials.secretKey = finalSecretKey; credentials.SecretKey = finalSecretKey }
    return { apiKey, secretId: finalSecretId, secretKey: finalSecretKey, credentials }
  }

  const api = {
    directory, configFile: file, moDirectory,
    read, readSync,
    get revision() { return revision },
    async publicView(config) {
      const cfg = config || await read()
      const providers = await Promise.all(cfg.providers.map(async (p, index) => {
        const clean = normalizeProviderV2(p, index)
        const refs = clean.credentials
        const [keySet, sidSet, skSet] = await Promise.all([
          Promise.all([refConfigured(refs.keyRef), refConfigured(refs.apiKeyEnv)]).then(v => v.some(Boolean)),
          refConfigured(refs.secretIdRef),
          Promise.all([refConfigured(refs.secretKeyRef), refConfigured(refs.keyRef)]).then(v => v.some(Boolean)),
        ])
        // extraRef 内的 SecretId/SecretKey 也要反映到状态灯。
        let extraHasSid = false
        let extraHasKey = false
        if (refs.extraRef) {
          const raw = await resolveSecret(refs.extraRef)
          if (raw) { try { const ex = JSON.parse(raw); extraHasSid = Boolean(ex?.secretId || ex?.SecretId); extraHasKey = Boolean(ex?.secretKey || ex?.SecretKey) } catch {} }
        }
        const hasSecretId = Boolean(sidSet || extraHasSid)
        const hasSecretKey = Boolean(skSet || extraHasKey || keySet)
        return {
          ...clean,
          credentials: {
            ...refs,
            hasKey: Boolean(keySet || extraHasKey || skSet),
            keyConfigured: Boolean(keySet || extraHasKey || skSet),
            secretId: hasSecretId,
            secretKey: hasSecretKey,
            hasSecretId,
            hasSecretKey,
          },
          hasKey: Boolean(keySet || extraHasKey || skSet),
          keyConfigured: Boolean(keySet || extraHasKey || skSet),
          hasSecretId,
          hasSecretKey,
        }
      }))
      return { version: 2, providers, active: structuredClone(cfg.active), behavior: structuredClone(cfg.behavior) }
    },
    async saveV2(input) {
      if (!record(input)) throw Object.assign(new Error('v2 config payload must be an object.'), { status: 400 })
      const body = record(input.config) && input.version === undefined && !input.providers && !input.active && !input.behavior
        ? input.config : input
      const sectionPatch = typeof input.section === 'string' && input.config !== undefined ? { [input.section]: input.config } : body
      return api.saveSections(sectionPatch)
    },
    async save(kind, value) {
      return api.saveSections({ [kind]: value })
    },
    async saveSections(patch) {
      const allowed = new Set(['providers', 'active', 'behavior'])
      const keys = Object.keys(patch || {}).filter(k => !['version'].includes(k))
      if (!keys.length) throw Object.assign(new Error('Expected a v2 config patch (providers, active, or behavior).'), { status: 400 })
      for (const key of keys) if (!allowed.has(key)) throw Object.assign(new Error('Unsupported v2 config field: ' + key), { status: 400 })

      return serialize(async () => {
        const current = await readInternal()
        let nextProviders = current.providers
        if (Object.hasOwn(patch, 'providers')) {
          if (!Array.isArray(patch.providers)) throw Object.assign(new Error('providers must be an array.'), { status: 400 })
          const prevById = new Map(current.providers.map(p => [p.id, p]))
          nextProviders = []
          for (let i = 0; i < patch.providers.length; i++) {
            const draft = patch.providers[i]
            if (!record(draft)) continue
            nextProviders.push(await sanitizeDraftProvider(draft, prevById.get(draft.id), i))
          }
        }
        let nextActive = current.active
        if (Object.hasOwn(patch, 'active')) {
          if (!record(patch.active)) throw Object.assign(new Error('active must be an object.'), { status: 400 })
          nextActive = { ...current.active }
          for (const kind of KINDS) {
            if (patch.active[kind] !== undefined) {
              if (!record(patch.active[kind])) throw Object.assign(new Error('active.' + kind + ' must be an object.'), { status: 400 })
              nextActive[kind] = { ...current.active[kind], ...patch.active[kind] }
            }
          }
        }
        let nextBehavior = current.behavior
        if (Object.hasOwn(patch, 'behavior')) {
          if (!record(patch.behavior)) throw Object.assign(new Error('behavior must be an object.'), { status: 400 })
          nextBehavior = { ...current.behavior, ...patch.behavior }
          if (patch.behavior.imageDefaults !== undefined) {
            nextBehavior.imageDefaults = { ...current.behavior.imageDefaults, ...(patch.behavior.imageDefaults || {}) }
          }
          if (Object.hasOwn(patch.behavior, 'outputLimit') && !Object.hasOwn(patch.behavior, 'outputLimits')) {
            const flag = patch.behavior.outputLimit !== false
            nextBehavior.outputLimits = { image: flag, audio: flag, video: flag }
          }
        }
        const next = normalizeV2Config({ version: 2, providers: nextProviders, active: nextActive, behavior: nextBehavior })
        await writeAtomic(next)
        await remember(next)
        revision++
        return next
      }).then(cfg => api.publicView(cfg))
    },
    async resolveImageCredential(provider) {
      const resolved = await resolveFullCredentials(provider)
      return { apiKey: resolved.apiKey, credentials: resolved.credentials }
    },
    async resolveMediaCredential(provider) {
      const resolved = await resolveFullCredentials(provider)
      return { apiKey: resolved.apiKey, credentials: resolved.credentials }
    },
    async resolveFullCredentials(provider) {
      return resolveFullCredentials(provider)
    },
  }
  return api
}
