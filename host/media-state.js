import { createHash } from 'node:crypto'
import { stableStringify } from './stable.js'
import { presetSettings, presetTemplate, presetPromptGuide, promptOptimizationEnabled, selectedPromptPreset } from '../prompts/presets.js'
import { mediaPromptProfile } from '../prompts/media-profiles.js'
import {
  MEDIA_PRESETS, mediaAudioType, mediaGeneratorId, mediaModelIdOf, mediaOptionSpec,
  mediaOptions, mappedMediaOptionSpec, videoImageInput, videoImageModes,
} from '../providers/media-presets.js'
import { resolveModelProfileProvider } from '../providers/request-profile.js'
import { compatSections, outputLimitForKind } from './v2-schema.js'

export const AUTO_MODEL = 'auto'

function digest(value) {
  return createHash('sha256').update(stableStringify(value)).digest('hex').slice(0, 16)
}

export function protocolOf(provider) {
  return String(provider?.protocol || provider?.adapter || provider?.presetId || '')
}

export function mediaPresetOf(provider) {
  const id = protocolOf(provider)
  return MEDIA_PRESETS[id] || (provider?.presetId && MEDIA_PRESETS[provider.presetId]) || undefined
}

function missingExtraCredentials(preset, credentials) {
  return (preset?.credentials || []).filter(c => typeof c === 'object' && c.required && !credentials?.[c.name]).map(c => c.name)
}

export async function mediaSelectionFor(store, config, kind) {
  const section = compatSections(config)[kind]
  const activeModel = String(section?.active?.model ?? config?.active?.[kind]?.modelId ?? '')
  const provider = (section?.providers || []).find(p => p.id === section?.active?.providerId)
  const outputLimit = outputLimitForKind(config?.behavior, kind)
  if (!provider) return { kind, provider: undefined, activeModel, model: activeModel, outputLimit, issue: 'Choose an active ' + kind + ' model in the settings page.' }
  const preset = mediaPresetOf(provider)
  const { apiKey, credentials } = await store.resolveMediaCredential(provider)
  let issue
  const needsKey = !preset?.optionalKey && (provider.auth?.mode !== 'none' || preset?.keyRequired)
  if (!apiKey && needsKey) issue = 'Add an API key for the active ' + kind + ' provider in settings.'
  if (!issue && activeModel !== 'auto') {
    const activePreset = preset
    const missingExtra = missingExtraCredentials(activePreset || preset, credentials)
    if (missingExtra.length) issue = 'Add the ' + missingExtra.join(', ') + ' credential for the active ' + kind + ' provider in settings.'
  }
  return { kind, provider, activeModel, model: activeModel, outputLimit, apiKey, credentials, issue, preset }
}

export function mediaModelDetail(selection, model, imageDefaults = {}) {
  const { provider } = selection
  const entry = provider?.modelOptions?.[model] || {}
  const effProv = resolveModelProfileProvider(provider, model, entry)
  const protocolId = effProv.protocol || effProv.adapter
  const preset = MEDIA_PRESETS[protocolId] || mediaPresetOf(provider)
  const kind = preset?.kind || entry.kind || selection.kind || 'audio'
  const video = kind === 'video'
  let audioType
  try { audioType = mediaAudioType(preset || protocolId, model, entry.audioType) } catch { audioType = entry.audioType }
  let optionSpec = {}
  try {
    const baseSpec = mediaOptionSpec(preset || protocolId, model, audioType) || {}
    optionSpec = entry.optionMappings ? mappedMediaOptionSpec(baseSpec, entry.optionMappings) : baseSpec
  } catch { optionSpec = {} }
  const overrides = entry.options && typeof entry.options === 'object' ? entry.options : {}
  const hidden = new Set(entry.hiddenParams || [])
  const merged = {}
  for (const [k, v] of Object.entries(provider.options || {})) if (v !== null && overrides[k] === undefined && !hidden.has(k)) merged[k] = v
  for (const [k, v] of Object.entries(overrides)) {
    if (hidden.has(k)) continue
    if (v !== null && v !== undefined) merged[k] = v
  }
  const autoSpecRaw = {}
  for (const [k, spec] of Object.entries(optionSpec)) {
    if (overrides[k] === null && !hidden.has(k)) autoSpecRaw[k] = spec
  }
  const options = {}
  for (const [k, spec] of Object.entries(autoSpecRaw)) {
    const { labelZh, default: _d, defaultLabel, baselineLabel, voice, group, role, picker, excludedChoices, ...rest } = spec || {}
    options[k] = rest
  }
  let canonicalModel = model
  try { canonicalModel = (preset && mediaModelIdOf(preset, model)) || model } catch {}
  const generatorId = mediaGeneratorId(protocolId, audioType)
  const modelPromptOpt = entry.promptOptimization !== false
  let promptPreset
  try {
    promptPreset = selectedPromptPreset(imageDefaults, { promptPresetId: entry.promptPresetId || imageDefaults.promptPresetId }, kind)
  } catch {}
  const optimization = promptPreset ? promptOptimizationEnabled(promptPreset, modelPromptOpt) : modelPromptOpt
  const guide = promptPreset
    ? presetPromptGuide(presetTemplate(promptPreset), optimization)
    : mediaPromptProfile(generatorId, kind, canonicalModel, audioType, autoSpecRaw, optimization, entry.speechDelivery)
  let imageInput = 'none'
  let imageModes = {}
  if (kind === 'video') {
    try { imageInput = videoImageInput(protocolId, model) || 'none' } catch {}
    try {
      const m = videoImageModes(protocolId, model, imageInput)
      imageModes = Array.isArray(m) ? Object.fromEntries(m.map(key => [key, {}])) : (m && typeof m === 'object' ? m : {})
    } catch { imageModes = {} }
  }
  const modelName = provider.names?.[model] || preset?.catalogNames?.[canonicalModel]
  const payload = {
    configured: !selection.issue,
    provider: provider.name || provider.id,
    model,
    ...(modelName && { modelName }),
    ...(audioType && { audioType }),
    promptOptimization: optimization,
    outputLimit: selection.outputLimit !== false,
    ...(video ? { imageModes } : {}),
    ...(video && (imageInput === 'url') ? { imageRequiresUrl: true } : {}),
    ...(Object.keys(options).length ? { options } : {}),
    ...presetSettings(promptPreset),
    promptGuide: guide,
    ...(selection.issue && { hint: selection.issue }),
    proactiveRead: imageDefaults?.proactiveRead === true,
  }
  return {
    payload, promptPreset, audioType, canonicalModel, generatorId, kind,
    protocolId, baseUrl: effProv.baseUrl, headersObject: effProv.headersObject,
    preset, credentials: entry.speechDelivery,
    resolved: { audioType, mergedOptions: merged, autoSpec: autoSpecRaw, optionSpec, imageInput },
    optionMappings: entry.optionMappings, promptOptimization: optimization,
  }
}

export function mediaCatalogView(selection, imageDefaults = {}) {
  const provider = selection.provider
  const preset = selection.preset || mediaPresetOf(provider)
  const kind = selection.kind || preset?.kind || 'audio'
  const models = Array.isArray(provider.models) ? provider.models : []
  const candidates = models.map(id => mediaModelDetail(selection, id, imageDefaults).payload)
  const candidateRevision = digest(candidates)
  const catalog = { model: AUTO_MODEL, models, candidateRevision }
  if (kind === 'audio') {
    const byType = new Map()
    candidates.forEach((p, index) => {
      const t = p.audioType || 'speech'
      if (!byType.has(t)) byType.set(t, [])
      byType.get(t).push(index)
    })
    catalog.audioTypeIndexes = Object.fromEntries([...byType].map(([t, idx]) => [t, idx.length === models.length ? 'all' : idx]))
  } else {
    const refIdx = []
    candidates.forEach((p, i) => { if (Object.keys(p.imageModes || {}).length) refIdx.push(i) })
    if (refIdx.length) catalog.referenceModelIndexes = refIdx.length === models.length ? 'all' : refIdx
  }
  return {
    configured: !selection.issue, provider: provider.name || provider.id, ...catalog,
    outputLimit: selection.outputLimit !== false, proactiveRead: imageDefaults?.proactiveRead === true,
    ...(selection.issue && { hint: selection.issue }),
  }
}

export function mergeCallOptions(detail, rawOptions) {
  try {
    const validated = mediaOptions(rawOptions, detail.resolved.autoSpec, false)
    return { ...detail.resolved.mergedOptions, ...validated }
  } catch (error) {
    throw new Error('Media settings mismatch (not submitted): ' + (error?.message || String(error)))
  }
}
