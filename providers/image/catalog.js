/**
 * 适配器目录、协议解析、预设反查与字段模板合并。
 * 把 provider 配置（含老的 protocol/adapter 别名、presetId、protocolOptions、custom operations）
 * 收敛成适配器执行所需的运行时描述符。
 */
import { PROVIDER_PRESETS, LOCAL_IMAGE_PRESETS, presetProtocolOf } from '../image-presets.js';
import { baseUrlOf, normalizeAuthSpec, resolveHttpUrl } from './http.js';
import { resolveFields } from './fields.js';
import {
  detectFieldRule, qualitySpecFor as qualitySpecFromRule, mapQuality as mapQualityWithField,
  GEMINI_25_IMAGE, IDEOGRAM_EDIT, WAN_26_T2I, WAN_27_IMAGE, WAN_27_IMAGE_PRO, STABILITY_SD3_MODEL, TOKENHUB_HY_IMAGE
} from './rules.js';
import { PROTOCOL_OUTPUTS, GENERIC_PROFILE, resolveOperationOutput } from './outputs.js';

export const ADAPTER_IDS = Object.freeze([
  'google-gemini', 'recraft', 'ideogram', 'stability', 'dashscope-qwen-image', 'dashscope-wanx',
  'a1111', 'comfyui', 'swarmui', 'bfl', 'fal', 'replicate', 'modelscope',
  'openai-responses', 'openrouter-images', 'tokenhub-hy-image', 'openai-chat', 'openai-images'
]);

const META = {
  'google-gemini': {
    label: 'Google Gemini', defaultAuth: { mode: 'custom', header: 'x-goog-api-key' },
    endpoints: { generate: '/models', edit: '/models' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS['google-gemini'],
    maxN: 1, ownBody: true, edit: true, async: false, acceptsHttpParams: true
  },
  recraft: {
    label: 'Recraft', endpoints: { generate: '/images/generations', edit: '/images/imageToImage' },
    transport: { generate: 'json', edit: 'multipart' }, output: PROTOCOL_OUTPUTS.recraft,
    maxN: 1, ownBody: true, edit: true, async: false, acceptsHttpParams: true,
    editFields: ['image'], editExtras: { strength: 0.5 }
  },
  ideogram: {
    label: 'Ideogram', defaultAuth: { mode: 'custom', header: 'Api-Key' },
    endpoints: { generate: '/v2/image/generate/{model}', edit: '' },
    transport: { generate: 'multipart', edit: 'json' }, output: PROTOCOL_OUTPUTS.ideogram,
    maxN: 1, ownBody: true, edit: false, async: false, acceptsHttpParams: true
  },
  stability: {
    label: 'Stability AI', endpoints: { generate: '/v2beta/stable-image/generate/core', edit: '/v2beta/stable-image/generate/sd3' },
    transport: { generate: 'multipart', edit: 'multipart' }, headers: { Accept: 'image/*' },
    binary: true, output: PROTOCOL_OUTPUTS.stability, maxN: 1, ownBody: false, edit: true, async: false,
    editFields: ['image'], acceptsHttpParams: true
  },
  'dashscope-qwen-image': {
    label: 'DashScope Qwen-Image',
    endpoints: { generate: '/services/aigc/multimodal-generation/generation', edit: '/services/aigc/multimodal-generation/generation' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS['dashscope-qwen-image'],
    maxN: 6, ownBody: true, edit: true, async: false, acceptsHttpParams: true
  },
  'dashscope-wanx': {
    label: 'DashScope Wanx',
    endpoints: { generate: '/services/aigc/text2image/image-synthesis', edit: '' },
    transport: { generate: 'json', edit: 'json' }, headers: { 'X-DashScope-Async': 'enable' },
    output: PROTOCOL_OUTPUTS['dashscope-wanx'], maxN: 4, ownBody: false, edit: false, async: true,
    acceptsHttpParams: true, waitForTaskSuccess: true
  },
  a1111: {
    label: 'AUTOMATIC1111', endpoints: { generate: '/sdapi/v1/txt2img', edit: '/sdapi/v1/img2img' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS.a1111,
    maxN: 1, ownBody: true, edit: true, async: false, acceptsHttpParams: true
  },
  comfyui: {
    label: 'ComfyUI', endpoints: { generate: '/prompt', edit: '/prompt' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS.comfyui,
    maxN: 1, ownBody: true, edit: true, async: true, acceptsHttpParams: false,
    pollNotFoundPending: true, waitForTaskSuccess: true
  },
  swarmui: {
    label: 'SwarmUI', endpoints: { generate: '/API/GenerateText2Image', edit: '' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS.swarmui,
    maxN: 1, ownBody: true, edit: false, async: false, acceptsHttpParams: true
  },
  bfl: {
    label: 'Black Forest Labs', authHeader: 'x-key', endpoints: { generate: '/v1', edit: '/v1' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS.bfl,
    maxN: 1, ownBody: true, edit: true, async: true, acceptsHttpParams: true, waitForTaskSuccess: true
  },
  fal: {
    label: 'fal.ai', authHeader: 'fal-key', resultAuthOrigins: ['https://queue.fal.run'],
    endpoints: { generate: '/', edit: '/' }, transport: { generate: 'json', edit: 'json' },
    output: PROTOCOL_OUTPUTS.fal, maxN: 1, ownBody: true, edit: true, async: true, acceptsHttpParams: true, waitForTaskSuccess: true
  },
  replicate: {
    label: 'Replicate', authHeader: 'bearer', endpoints: { generate: '/', edit: '/' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS.replicate,
    maxN: 1, ownBody: true, edit: true, async: true, acceptsHttpParams: true, waitForTaskSuccess: true
  },
  modelscope: {
    label: 'ModelScope', authHeader: 'bearer', endpoints: { generate: '/v1/images/generations', edit: '/v1/images/generations' },
    transport: { generate: 'json', edit: 'json' }, headers: { 'X-ModelScope-Async-Mode': 'true' },
    output: PROTOCOL_OUTPUTS.modelscope, maxN: 1, ownBody: true, edit: true, async: true, acceptsHttpParams: true, waitForTaskSuccess: true
  },
  'openai-responses': {
    label: 'OpenAI Responses', endpoints: { generate: '/responses', edit: '/responses' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS['openai-responses'],
    maxN: 1, ownBody: true, edit: true, async: false, acceptsHttpParams: true
  },
  'openrouter-images': {
    label: 'OpenRouter Images', endpoints: { generate: '/images', edit: '/images' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS['openrouter-images'],
    maxN: 10, ownBody: true, edit: true, async: false, acceptsHttpParams: true
  },
  'tokenhub-hy-image': {
    label: 'Tencent TokenHub Hunyuan Image',
    endpoints: { generate: '/wand/hunyuan-image/v35-generation', edit: '/wand/hunyuan-image/v35-generation' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS['tokenhub-hy-image'],
    maxN: 1, ownBody: true, edit: true, async: false, acceptsHttpParams: true
  },
  'openai-chat': {
    label: 'OpenAI Chat', endpoints: { generate: '/chat/completions', edit: '/chat/completions' },
    transport: { generate: 'json', edit: 'json' }, output: PROTOCOL_OUTPUTS['openai-chat'],
    maxN: 1, ownBody: true, edit: true, async: false, acceptsHttpParams: true,
    size: { control: 'prompt', stitch: true, wire: [], style: 'string', field: 'size', default: '1024x1024' }
  },
  'openai-images': {
    label: 'OpenAI Images', endpoints: { generate: '/images/generations', edit: '/images/edits' },
    transport: { generate: 'json', edit: 'multipart' }, output: GENERIC_PROFILE,
    maxN: 4, ownBody: false, edit: true, async: true, autoAsync: true, acceptsHttpParams: true,
    editFields: ['image[]', 'image']
  }
};

const ALL_PRESETS = [...PROVIDER_PRESETS, ...LOCAL_IMAGE_PRESETS];
const PRESETS_BY_ID = new Map(ALL_PRESETS.map((preset) => [preset.id, preset]));

export function adapterLabel(id) { return META[id]?.label || String(id || ''); }
export function getPresetById(id) { return PRESETS_BY_ID.get(String(id || '')) || null; }

export function listAdaptersInfo() {
  return ADAPTER_IDS.map((id) => ({
    id,
    label: META[id].label,
    async: Boolean(META[id].async),
    edit: Boolean(META[id].edit) || id === 'ideogram' || id === 'dashscope-wanx'
  }));
}

/* ----------------------------------------------------- 老协议别名迁移 */

export const LEGACY_PROTOCOL_ALIASES = Object.freeze({
  'dall-e-3': { adapter: 'openai-images', protocolOptions: {} },
  'gpt-image': { adapter: 'openai-images', protocolOptions: {} },
  together: { adapter: 'openai-images', protocolOptions: { edit: 'none' } },
  localai: { adapter: 'openai-images', protocolOptions: { edit: 'none' } },
  siliconflow: { adapter: 'openai-images', protocolOptions: { edit: 'same' } },
  'volcengine-ark': { adapter: 'openai-images', protocolOptions: { edit: 'same' } },
  'azure-openai': { adapter: 'openai-images', protocolOptions: {}, auth: { mode: 'api-key' } },
  'xai-imagine': { adapter: 'openai-images', protocolOptions: { edit: 'none' } },
  zhipu: { adapter: 'openai-images', protocolOptions: { edit: 'none' } }
});

export function normalizeProtocolOptions(adapterId, raw) {
  const id = String(adapterId || '').trim().toLowerCase();
  if (id !== 'openai-images') return {};
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const value = String(source.edit || '').trim().toLowerCase();
  return ['edits', 'same', 'none'].includes(value) ? { edit: value } : {};
}

export function upgradeLegacyProtocol(provider) {
  if (!provider || typeof provider !== 'object') return {};
  const aliased = (value) => LEGACY_PROTOCOL_ALIASES[String(value || '').trim().toLowerCase()] || null;
  const byAdapter = aliased(provider.adapter);
  const byProtocol = aliased(provider.protocol);
  if (!byAdapter && !byProtocol) return provider;
  const target = byAdapter || byProtocol;
  const next = { ...provider, adapter: target.adapter };
  if (byProtocol) next.protocol = byProtocol.adapter;
  const merged = { ...target.protocolOptions, ...normalizeProtocolOptions(target.adapter, provider.protocolOptions) };
  if (Object.keys(merged).length) next.protocolOptions = merged;
  if (target.auth && !next.auth) {
    const legacy = normalizeAuthSpec({ mode: provider.protocolOptions?.auth });
    next.auth = legacy || { ...target.auth };
  }
  return next;
}

/* ------------------------------------------- OpenAI 兼容主机默认选项 */

const KNOWN_OPENAI_HOSTS = [
  { host: /(^|\.)api\.openai\.com$/, options: {} },
  { host: /(^|\.)openai\.azure\.com$|(^|\.)services\.ai\.azure\.com$/, path: /^(?!\/mai\/v1(?:\/|$))/i, options: {}, auth: 'api-key' },
  { host: /(^|\.)api\.together\.xyz$/, options: { edit: 'none' } },
  { host: /(^|\.)api\.siliconflow\.cn$/, options: { edit: 'same' } },
  { host: /(^|\.)volces\.com$/, options: { edit: 'same' } },
  { host: /(^|\.)api\.x\.ai$/, options: { edit: 'none' } },
  { host: /(^|\.)bigmodel\.cn$/, options: { edit: 'none' } },
  { host: /^api\.mosi\.cn$/, options: { edit: 'none' } },
  { host: /(^|\.)api\.minimax\.io$|(^|\.)api\.minimax\.cn$/, options: {} },
  { host: /(^|\.)api\.deepseek\.com$/, options: {} }
];

const PRESETS_BY_HOST = new Map(PROVIDER_PRESETS
  .filter((preset) => preset.adapter === 'openai-images')
  .map((preset) => { try { return [new URL(preset.baseUrl).host.toLowerCase(), preset]; } catch (_e) { return null; } })
  .filter(Boolean));

export function knownOpenAiHostOf(baseUrl) {
  let url;
  try { url = new URL(String(baseUrl || '')); } catch (_error) { return null; }
  const host = url.host.toLowerCase();
  const known = KNOWN_OPENAI_HOSTS.find((entry) => entry.host.test(host) && (!entry.path || entry.path.test(url.pathname)));
  if (known) return known;
  const preset = PRESETS_BY_HOST.get(host);
  return preset ? { options: preset.protocolOptions || {}, auth: preset.auth } : null;
}

export function protocolOptionsOf(provider, adapterId) {
  const id = String(adapterId === undefined ? (provider && provider.adapter) : adapterId).trim().toLowerCase();
  if (id !== 'openai-images') return {};
  const chosen = normalizeProtocolOptions(id, provider && provider.protocolOptions);
  const known = knownOpenAiHostOf(provider && provider.baseUrl);
  const defaults = known && known.options && typeof known.options === 'object' ? known.options : {};
  for (const [name, value] of Object.entries(defaults)) {
    if (chosen[name] !== undefined) continue;
    if (name === 'edit' && ['edits', 'same', 'none'].includes(String(value))) chosen[name] = value;
  }
  const presetDefaults = PRESETS_BY_ID.get(provider?.presetId)?.protocolOptions || {};
  for (const [name, value] of Object.entries(presetDefaults)) {
    if (chosen[name] !== undefined) continue;
    if (name === 'edit' && ['edits', 'same', 'none'].includes(String(value))) chosen[name] = value;
  }
  return chosen;
}

/* ------------------------------------------------ 预设匹配与字段模板 */

function hostOfBase(baseUrl) {
  try { return new URL(baseUrl).host.toLowerCase(); } catch (_error) { return ''; }
}

function hostOfProviderBase(baseUrl) {
  try { return new URL(baseUrl).hostname.toLowerCase(); } catch (_error) { return ''; }
}

function presetMatchesHost(preset, host) {
  if (!host) return false;
  let presetHost = '';
  try { presetHost = new URL(preset.baseUrl).hostname.toLowerCase(); } catch (_error) { presetHost = ''; }
  if (presetHost === host) return true;
  if (preset.id === 'azure') return /(^|\.)(openai\.azure\.com|services\.ai\.azure\.com)$/.test(host);
  return false;
}

function fieldOverrideOf(provider, model) {
  const options = provider && typeof provider === 'object' ? provider.modelOptions : null;
  const entry = options && typeof options === 'object' ? options[String(model || '')] : null;
  const fields = entry && entry.fields;
  return fields && typeof fields === 'object' && !Array.isArray(fields) ? fields : null;
}

function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }

const GENERIC_FIELDS = {
  prompt: { path: 'prompt' }, negative: { path: 'negative_prompt' }, model: { path: 'model' },
  n: { path: 'n' }, image: { multipart: 'image[]' }
};

function genericPresets(presets, adapterId) {
  const plain = presets.filter((preset) => !Object.keys(normalizeProtocolOptions(adapterId, preset.protocolOptions)).length);
  return plain.length ? plain : presets;
}

function narrowByOptions(presets, provider, adapterId) {
  const wanted = protocolOptionsOf(upgradeLegacyProtocol(provider), adapterId);
  const declaredOf = (preset) => normalizeProtocolOptions(adapterId, preset.protocolOptions);
  let best = -1;
  let tied = [];
  for (const preset of presets) {
    const declared = declaredOf(preset);
    const score = Object.keys(declared).filter((name) => wanted[name] === declared[name]).length;
    if (score > best) { best = score; tied = [preset]; }
    else if (score === best) tied.push(preset);
  }
  const fewest = Math.min(...tied.map((preset) => Object.keys(declaredOf(preset)).length));
  return tied.filter((preset) => Object.keys(declaredOf(preset)).length === fewest);
}

/**
 * provider 落在哪份预设上：同模型同协议反查；provider.presetId 是首选依据。
 * 返回预设对象或 null。
 */
export function presetForProvider(adapter, provider, model) {
  if (!adapter || !adapter.id) return null;
  const declared = PRESETS_BY_ID.get(provider?.presetId);
  if (declared) {
    try {
      if (resolveAdapterIdFor(declared, model) === adapter.id) return declared;
    } catch (_error) { /* ignore */ }
  }
  const host = hostOfProviderBase(baseUrlOf(provider));
  const wantedAdapter = String((provider && provider.adapter) || '').trim().toLowerCase();
  const candidates = [];
  for (const preset of ALL_PRESETS) {
    try {
      if (resolveAdapterIdFor(preset, model) === adapter.id) candidates.push(preset);
    } catch (_error) { /* ignore */ }
  }
  if (!candidates.length) return null;
  const sameHost = candidates.filter((preset) => presetMatchesHost(preset, host));
  let shortlist;
  if (sameHost.length > 1) shortlist = narrowByOptions(sameHost, provider, adapter.id);
  else if (sameHost.length === 1) shortlist = sameHost;
  else if (adapter.id === 'openai-images') {
    return PRESETS_BY_ID.get(wantedAdapter === 'openai-images' ? 'openai-gateway' : 'openai') || null;
  } else shortlist = genericPresets(candidates, adapter.id);
  const sameAdapter = shortlist.filter((preset) => String(preset.adapter || '').trim().toLowerCase() === wantedAdapter);
  return sameAdapter[0] || shortlist[0] || null;
}

export function fieldsFor(adapter, provider, model) {
  const rule = detectFieldRule(model, provider && provider.baseUrl, adapter?.id || '');
  const preset = presetForProvider(adapter, provider, model);
  const providerFields = isPlainObject(provider?.fields) ? provider.fields : null;
  const presetFields = preset || providerFields
    ? { ...(preset?.fields || {}), ...(providerFields || {}) }
    : null;
  const fallback = presetFields ?? (adapter?.ownBody ? null : GENERIC_FIELDS);
  return resolveFields({
    override: fieldOverrideOf(provider, model),
    rule: rule && rule.fields ? rule.fields : null,
    preset: fallback
  });
}

export function fieldsWithDefaults(defaults, provider, model) {
  const declared = fieldOverrideOf(provider, model);
  return resolveFields({ override: declared, preset: defaults });
}

function hasExplicitPresetInput(adapter, provider, kind) {
  const preset = PRESETS_BY_ID.get(provider?.presetId);
  return adapter.id === 'custom' && adapter.operations?.[kind]?.input === 'explicit'
    && preset?.operations?.[kind]?.input === 'explicit';
}

export function operationFieldsFor(adapter, provider, model, kind) {
  const operation = adapter.operations?.[kind];
  if (operation?.input === 'explicit') {
    const override = hasExplicitPresetInput(adapter, provider, kind) ? fieldOverrideOf(provider, model) : null;
    return resolveFields({ override, preset: operation.fields || {} });
  }
  return resolveFields({ override: operation?.fields || null, preset: fieldsFor(adapter, provider, model) });
}

/* --------------------------------------------------- 自定义操作编译 */

function mergePlain(base, override) {
  if (!base && !override) return undefined;
  return { ...(base || {}), ...(override || {}) };
}

function plainClone(value, depth = 0) {
  if (depth > 16) throw new Error('操作配置最多嵌套 16 层');
  if (Array.isArray(value)) return value.map((item) => plainClone(item, depth + 1));
  if (isPlainObject(value)) {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('操作配置包含无效属性 ' + key);
      out[key] = plainClone(item, depth + 1);
    }
    return out;
  }
  return value;
}

/** 合并 provider.operations 与 modelOptions[model].operations（字段按名合并）。 */
export function providerOperationsOf(provider, model) {
  const base = isPlainObject(provider?.operations) ? provider.operations : {};
  const entry = provider?.modelOptions?.[String(model || '')];
  const override = isPlainObject(entry?.operations) ? entry.operations : {};
  const out = {};
  for (const kind of ['generate', 'edit', 'models']) {
    if (!isPlainObject(base[kind]) && !isPlainObject(override[kind])) continue;
    const merged = { ...(isPlainObject(base[kind]) ? base[kind] : {}), ...(isPlainObject(override[kind]) ? override[kind] : {}) };
    if (base[kind]?.fields || override[kind]?.fields) merged.fields = mergePlain(base[kind]?.fields, override[kind]?.fields);
    out[kind] = merged;
  }
  return out;
}

function validateOperationTransport(kind, operation, transport) {
  if (operation.method === 'GET' && transport !== 'query') throw new Error('GET 操作必须使用 query 传输');
  for (const [name, spec] of Object.entries(operation.fields || {})) {
    if (!spec) continue;
    if (spec.multipart && (transport !== 'multipart' || (name === 'image' && kind !== 'edit'))) {
      throw new Error(name + ' 的 multipart 映射与操作的传输方式不符');
    }
    if (name === 'image' && kind === 'edit') {
      if (transport === 'multipart' && !spec.multipart) throw new Error('参考图字段映射与编辑操作的传输方式不符');
      if (transport !== 'multipart' && !spec.multipart && !spec.as) throw new Error('参考图字段映射与编辑操作的传输方式不符');
    }
  }
}

function compileCustomAdapter(provider, model) {
  const declaredPreset = PRESETS_BY_ID.get(provider?.presetId);
  const presetOperations = declaredPreset && isPlainObject(declaredPreset.operations) ? declaredPreset.operations : {};
  const providedOperations = isPlainObject(provider?.operations) ? provider.operations : {};
  const baseOperations = {};
  for (const kind of ['version', 'generate', 'edit', 'models']) {
    if (kind === 'version') {
      if (providedOperations.version !== undefined || presetOperations.version !== undefined) baseOperations.version = providedOperations.version ?? presetOperations.version;
    } else if (isPlainObject(presetOperations[kind]) || isPlainObject(providedOperations[kind])) {
      baseOperations[kind] = { ...(isPlainObject(presetOperations[kind]) ? presetOperations[kind] : {}), ...(isPlainObject(providedOperations[kind]) ? providedOperations[kind] : {}) };
      if (isPlainObject(presetOperations[kind]?.fields) || isPlainObject(providedOperations[kind]?.fields)) {
        baseOperations[kind].fields = { ...(presetOperations[kind]?.fields || {}), ...(providedOperations[kind]?.fields || {}) };
      }
    }
  }
  const operations = providerOperationsOf({ ...provider, operations: baseOperations }, model);
  const rawEndpoints = isPlainObject(provider.customEndpoints) ? provider.customEndpoints : {};
  const pickPath = (kind) => String(operations[kind]?.path ?? rawEndpoints[kind] ?? '').trim();
  const prepareScope = (kind, fallbackTransport) => {
    const raw = isPlainObject(operations[kind]) ? plainClone(operations[kind]) : {};
    const method = String(raw.method || 'POST').trim().toUpperCase();
    const transport = String(raw.transport || (method === 'GET' ? 'query' : fallbackTransport)).trim().toLowerCase();
    if (!['GET', 'POST', 'PUT', 'PATCH'].includes(method)) throw new Error(kind + ' 的 HTTP 方法无效');
    if (!['json', 'multipart', 'form', 'query'].includes(transport)) throw new Error(kind + ' 的传输方式无效');
    if (raw.fields !== undefined && !isPlainObject(raw.fields)) throw new Error('fields 必须是对象');
    validateOperationTransport(kind, raw, transport);
    return {
      ...raw, method, transport,
      output: resolveOperationOutput(raw.output, GENERIC_PROFILE)
    };
  };
  const generateSpec = prepareScope('generate', 'json');
  const editSpec = prepareScope('edit', 'multipart');
  const generatePath = pickPath('generate');
  const editPath = pickPath('edit');
  const modelsPath = pickPath('models');
  const editHasImage = editSpec.fields ? editSpec.fields.image !== null && editSpec.fields.image !== false : true;
  const editSupported = Boolean(editPath) && editHasImage && (editSpec.input !== 'explicit' || Boolean(editSpec.fields?.image));
  return {
    id: 'custom', label: '自定义', ownBody: false, custom: true,
    transport: { generate: generateSpec.transport, edit: editSpec.transport },
    endpoints: { generate: generatePath, edit: editPath, models: modelsPath },
    operations: { generate: generateSpec, edit: editSpec, models: operations.models },
    output: GENERIC_PROFILE, async: true, autoAsync: true, maxN: 4,
    edit: editSupported, acceptsHttpParams: true,
    editFields: editSpec.fields?.image ? [] : editSpec.transport === 'multipart' ? ['image[]', 'image'] : ['image']
  };
}

/* --------------------------------------------------- 协议解析与运行时 */

function concreteProtocolId(value) {
  const id = String(value || '').trim().toLowerCase();
  if (['', 'auto', 'images', 'openai-images'].includes(id)) return '';
  if (id === 'custom') return 'custom';
  return ADAPTER_IDS.includes(id) ? id : '';
}

/** 解析适配器 id：protocol（具体协议）> adapter > presetId > 主机/模型匹配 > openai-images。 */
export function resolveAdapterIdFor(provider, model, { skipPreset = false } = {}) {
  const effective = provider && typeof provider === 'object' ? provider : {};
  const protocolRaw = String(effective.protocol || '').trim().toLowerCase();
  const adapterRaw = String(effective.adapter || '').trim().toLowerCase();
  const legacyProtocol = LEGACY_PROTOCOL_ALIASES[protocolRaw];
  const legacyAdapter = LEGACY_PROTOCOL_ALIASES[adapterRaw];
  if (legacyProtocol) return legacyProtocol.adapter;
  if (legacyAdapter) return legacyAdapter.adapter;
  if (protocolRaw === 'custom') return 'custom';
  if (protocolRaw && !['auto', 'images', 'openai-images'].includes(protocolRaw)) {
    if (ADAPTER_IDS.includes(protocolRaw)) return protocolRaw;
    throw new Error('暂不支持该生图协议：' + protocolRaw + '（可用：' + [...ADAPTER_IDS, 'custom'].join(' / ') + '）');
  }
  if (adapterRaw === 'custom') return 'custom';
  if (adapterRaw) {
    if (ADAPTER_IDS.includes(adapterRaw)) return adapterRaw;
    throw new Error('找不到生图适配器：' + adapterRaw + '（可用：' + [...ADAPTER_IDS, 'custom'].join(' / ') + '）');
  }
  if (!skipPreset) {
    const presetAdapter = presetProtocolOf(effective.presetId)?.adapter;
    if (presetAdapter) {
      if (presetAdapter === 'custom' || ADAPTER_IDS.includes(presetAdapter)) return presetAdapter;
    }
  }
  return matchAdapterByHost(provider, model);
}

function matchAdapterByHost(provider, model) {
  const baseUrl = String(provider?.baseUrl || '');
  let host = '';
  try { host = new URL(baseUrl).hostname.toLowerCase(); } catch (_error) { host = ''; }
  const modelText = String(model || '');
  if (/(^|\.)generativelanguage\.googleapis\.com$/.test(host)) return 'google-gemini';
  if (/(^|\.)external\.api\.recraft\.ai$/.test(host)) return 'recraft';
  if (/(^|\.)api\.ideogram\.ai$/.test(host)) return 'ideogram';
  if (/stability\.ai/i.test(baseUrl)) return 'stability';
  if (/dashscope(?:-intl)?\.aliyuncs\.com/i.test(host) || /(^|\.)dashscope-intl\.aliyuncs\.com$/.test(host)) {
    if (/qwen-image/i.test(modelText)) return 'dashscope-qwen-image';
    if (/wanx|wan[0-9]/i.test(modelText)) return 'dashscope-wanx';
    return 'dashscope-wanx';
  }
  if (/\.maas\.aliyuncs\.com$/i.test(host) && (WAN_26_T2I.test(modelText) || WAN_27_IMAGE.test(modelText))) return 'dashscope-wanx';
  if (/(^|\.)bfl\.ai$/i.test(host)) return 'bfl';
  if (/(^|\.)(queue\.)?fal(run)?\.(run|com)$/i.test(host)) return 'fal';
  if (host === 'api.replicate.com') return 'replicate';
  if (/(^|\.)api-inference\.modelscope\.(cn|ai)$/i.test(host)) return 'modelscope';
  if (host === 'openrouter.ai') return 'openrouter-images';
  if (/^tokenhub(?:-intl)?\.tencentmaas\.(?:com|cn)$/.test(host) && (!modelText || TOKENHUB_HY_IMAGE.test(modelText))) return 'tokenhub-hy-image';
  return 'openai-images';
}

/** 给外部用的解析函数（custom 也返回 'custom'）。 */
export function resolveImageAdapterId(provider, model) {
  return resolveAdapterIdFor(upgradeLegacyProtocol(provider), model);
}

function buildCustomRuntime(provider, model) {
  const adapter = compileCustomAdapter(provider, model);
  const preset = PRESETS_BY_ID.get(provider?.presetId);
  const auth = preset?.auth ? normalizeAuthSpec(preset.auth) : null;
  if (auth) adapter.defaultAuth = auth;
  let outputOverride = null;
  try {
    const presetExplicit = preset && (preset.operations?.generate?.input === 'explicit' || preset.operations?.edit?.input === 'explicit');
    if (presetExplicit && provider?.modelOptions?.[String(model || '')]?.operations) {
      // 模型级响应格式覆盖仍由 operation.output 合并处理，这里保持默认。
      outputOverride = null;
    }
  } catch (_error) { /* ignore */ }
  adapter.preset = preset || null;
  adapter.modelOptions = provider?.modelOptions;
  if (outputOverride) adapter.output = outputOverride;
  return adapter;
}

/**
 * 把 provider + model 解析成运行时适配器描述符：含模型相关分支、协议选项与默认鉴权。
 */
export function runtimeFor(rawProvider, rawModel) {
  const provider = upgradeLegacyProtocol(rawProvider || {});
  const model = String(rawModel || '').trim();
  const id = resolveAdapterIdFor(provider, model);
  if (id === 'custom') return buildCustomRuntime({ ...provider, adapter: 'custom' }, model);

  const base = META[id];
  if (!base) throw new Error('找不到生图适配器：' + id);
  const adapter = {
    ...base,
    id,
    endpoints: { ...base.endpoints },
    transport: { ...base.transport },
    headers: base.headers ? { ...base.headers } : undefined,
    output: base.output,
    operations: undefined
  };
  adapter.preset = presetForProvider(adapter, provider, model);
  const presetAuth = adapter.preset?.auth ? normalizeAuthSpec(adapter.preset.auth) : null;

  if (id === 'openai-images') {
    const options = protocolOptionsOf(provider, id);
    adapter.protocolOptions = options;
    if (options.edit === 'edits' || options.edit === 'same' || options.edit === 'none') {
      if (options.edit === 'edits') {
        adapter.endpoints.edit = '/images/edits';
        adapter.transport.edit = 'multipart';
        adapter.editFields = ['image[]', 'image'];
      } else if (options.edit === 'same') {
        adapter.endpoints.edit = '/images/generations';
        adapter.transport.edit = 'json';
        adapter.editFields = ['image'];
      } else {
        adapter.endpoints.edit = '';
        adapter.transport.edit = 'json';
        adapter.editFields = [];
      }
    }
    adapter.edit = Boolean(adapter.endpoints.edit);
    adapter.editDrops = (input) => (/qwen-image-edit/i.test(String(input?.model || '')) ? ['image_size'] : []);
    const known = knownOpenAiHostOf(provider.baseUrl);
    const authDefault = typeof known?.auth === 'string' ? normalizeAuthSpec({ mode: known.auth }) : normalizeAuthSpec(known?.auth);
    if (authDefault) adapter.defaultAuth = authDefault;
  } else if (id === 'ideogram') {
    if (IDEOGRAM_EDIT.test(model)) {
      adapter.endpoints.edit = '/v2/image/generate/{model}';
      adapter.transport.edit = 'multipart';
      adapter.edit = true;
      adapter.modernEdit = true;
      adapter.operations = {
        edit: {
          maxImages: 5,
          imageTypes: ['image/jpeg', 'image/png', 'image/webp'],
          fields: { image: { multipart: 'images' } }
        }
      };
    } else {
      adapter.endpoints.edit = '';
      adapter.edit = false;
    }
  } else if (id === 'recraft') {
    if (/recraftv2(?!\d)|recraftv4_1_flash_v2(?!\d)/i.test(model)) {
      adapter.endpoints.edit = '';
      adapter.edit = false;
    }
  } else if (id === 'stability') {
    if (model && !STABILITY_SD3_MODEL.test(model)) {
      adapter.endpoints = { generate: '/v2beta/stable-image/generate/core', edit: '' };
      adapter.edit = false;
    } else if (model) {
      adapter.endpoints = { generate: '/v2beta/stable-image/generate/sd3', edit: '/v2beta/stable-image/generate/sd3' };
      adapter.editExtras = { mode: 'image-to-image', strength: 0.5 };
      adapter.editDrops = ['aspect_ratio'];
      adapter.maxEditImages = 1;
    }
  } else if (id === 'dashscope-wanx') {
    const textOnly = WAN_26_T2I.test(model);
    if (textOnly || WAN_27_IMAGE.test(model)) {
      const path = '/services/aigc/image-generation/generation';
      adapter.variant = 'wan-multimodal';
      adapter.ownBody = true;
      adapter.endpoints = { generate: path, edit: textOnly ? '' : path };
      adapter.edit = !textOnly;
      adapter.output = PROTOCOL_OUTPUTS['dashscope-wanx-multimodal'];
      adapter.async = true;
      adapter.waitForTaskSuccess = true;
      adapter.headers = { 'X-DashScope-Async': 'enable' };
      adapter.maxN = 1;
      adapter.operations = {
        generate: { input: 'explicit' },
        ...(!textOnly ? { edit: { maxImages: 9, imageTypes: ['image/jpeg', 'image/png', 'image/bmp', 'image/webp'], fields: { image: { path: 'input.messages[0].content[]', wrap: 'image', as: 'dataUrl' } }, input: 'explicit' } } : {})
      };
    } else {
      adapter.variant = 'wan-legacy';
      adapter.ownBody = false;
      adapter.edit = false;
      adapter.async = true;
      adapter.waitForTaskSuccess = true;
    }
  } else if (id === 'swarmui' || id === 'a1111' || id === 'comfyui') {
    // 元数据已经给出默认能力
  }

  if (presetAuth && !adapter.defaultAuth) adapter.defaultAuth = presetAuth;
  return adapter;
}

export { GEMINI_25_IMAGE, IDEOGRAM_EDIT, STABILITY_SD3_MODEL, WAN_26_T2I, WAN_27_IMAGE, WAN_27_IMAGE_PRO, TOKENHUB_HY_IMAGE };

/* ------------------------------------------------ 质量与自定义工作流 */

export function customWorkflowOf(provider, model) {
  const entry = provider?.modelOptions?.[String(model || '')];
  const workflow = entry?.workflow;
  if (typeof workflow === 'string' && workflow.trim()) return workflow;
  if (workflow && typeof workflow === 'object') return workflow;
  return null;
}

/** 当前模型是否有可写入的质量字段（模板），没有返回 null。 */
export function qualityFieldFor(adapter, provider, model) {
  if (adapter?.id === 'custom') {
    for (const kind of ['generate', 'edit']) {
      if (kind === 'edit' && !adapter.edit) continue;
      try {
        const field = operationFieldsFor(adapter, provider, model, kind).quality;
        if (field) return field;
      } catch (_error) { /* ignore */ }
    }
    return null;
  }
  try { return fieldsFor(adapter, provider, model).quality || null; }
  catch (_error) { return null; }
}

export function qualitySpecFor(provider, model, adapter) {
  const field = qualityFieldFor(adapter, provider, model);
  return qualitySpecFromRule(provider, model, adapter, field, {
    comfyCustom: Boolean(adapter?.id === 'comfyui' && customWorkflowOf(provider, model))
  });
}

export function mapQuality(provider, model, quality, adapter) {
  const field = qualityFieldFor(adapter, provider, model);
  return mapQualityWithField(provider, model, quality, adapter, field);
}

export function protocolConstants(adapter, provider, input) {
  const rule = detectConstant(adapter, provider, input);
  const fixed = rule && rule.constants && typeof rule.constants === 'object' ? rule.constants : null;
  const pick = (name, fallback) => (fixed && fixed[name] !== undefined ? fixed[name] : fallback);
  return {
    response_format: pick('response_format', adapter.responseFormat),
    watermark: pick('watermark', adapter.watermark),
    watermark_enabled: pick('watermark_enabled'),
    output_format: pick('output_format', adapter.binary ? 'png' : adapter.outputFormat)
  };
}

import { detectConstantRule } from './rules.js';
function detectConstant(adapter, provider, input) {
  return detectConstantRule(input && input.model, baseUrlOf(provider), adapter.id);
}