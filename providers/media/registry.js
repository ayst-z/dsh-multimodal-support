// Generator metadata and media-option contract helpers.
// These mirror the public preset contract so the engine can run against injected presets.
import {
  AUDIO_GENERATORS, DEFAULT_PROMPT_LIMIT, RUNWAY_HEADERS, VIDEO_IMAGE_INPUTS,
  VIDEO_IMAGE_MAX_COUNT, VIDEO_IMAGE_MODES
} from './constants.js';

const audio = (extra = {}) => ({ kind: 'audio', ...extra });
const video = (extra = {}) => ({ kind: 'video', ...extra });

// Prompt limits and transport traits belong to the generator (not the visible preset).
export const GENERATOR_META = Object.freeze({
  elevenlabs: audio({ promptLimit: { eleven_v4: 100000, eleven_multilingual_v2: 10000, eleven_flash_v2_5: 40000, eleven_v3: 5000 } }),
  'elevenlabs-music': audio({ promptLimit: 4100 }),
  'elevenlabs-sound-effects': audio(),
  'minimax-speech': audio({ promptLimit: 9999 }),
  'minimax-music': audio({ promptLimit: 2000 }),
  'mimo-tts': audio(),
  'google-speech': audio(),
  'openai-compatible-speech': audio(),
  'openai-videos': video(),
  runway: video({ promptLimit: { 'gen4.5': 1000 }, headers: RUNWAY_HEADERS }),
  'runway-seedance': video({ headers: RUNWAY_HEADERS }),
  'dashscope-video': video({ promptLimit: 5000 }),
  'dashscope-wan3': video(),
  'google-video': video(),
  'seedance-ark': video({ httpError: 'seedance-ark' }),
  kling: video({ promptLimit: { 'kling-4.0': 11000, 'kling-2.6': 2500, 'kling-2.5-turbo': 2500 } }),
  'zhipu-video': video({ promptLimit: 512 }),
  'minimax-video': video({ promptLimit: 7000 }),
  'minimax-video-fast': video({ promptLimit: 7000 }),
  'bailian-tts': audio({ promptLimit: 600 }),
  'bailian-music': audio({ promptLimit: 2000 }),
  'bailian-scene-audio': audio({ promptLimit: 3000 }),
  'kling-audio': audio({ promptLimit: 200 }),
  'siliconflow-speech': audio({ promptLimit: 128000 }),
  'zhipu-speech': audio({ promptLimit: 1024 }),
  'doubao-tts': audio({ promptLimit: 300 }),
  'doubao-tts-v3': audio(),
  'doubao-scene-audio': audio({ promptLimit: 3000 }),
  'doubao-music': audio({ promptLimit: 2000, signer: 'volcengine' }),
  'tencent-tts': audio({ promptLimit: 150, signer: 'tc3' }),
  'tencent-mureka': audio({ promptLimit: 2000 }),
  'tencent-vod-music': audio({ promptLimit: 1000, signer: 'tc3' }),
  'tencent-vod-sfx': audio({ promptLimit: 1000, signer: 'tc3' }),
  'iflytek-tts': audio({ promptLimit: 2000, transport: 'websocket' }),
  'iflytek-long-tts': audio({ promptLimit: 100000 }),
  'comfyui-audio': audio({ setup: 'workflow' }),
  'comfyui-video': video({ setup: 'workflow' }),
  'custom-audio': audio({ setup: 'request' }),
  'custom-video': video({ setup: 'request' }),
  'kokoro-speech': audio(),
  'gpt-sovits-speech': audio({ audioReferenceField: false }),
  'cosyvoice-speech': audio({ audioReferenceField: false }),
  'ace-step-music': audio({ audioReferenceField: false }),
  'localai-speech': audio(),
  'localai-music': audio({ audioReferenceField: false }),
  'localai-sound-effects': audio({ audioReferenceField: false }),
  'vllm-omni-speech': audio(),
  'vllm-omni-audio': audio({ audioReferenceField: false }),
  'localai-video': video(),
  'vllm-omni-video': video(),
  'sglang-video': video()
});

export const AUDIO_VARIANT_PRESETS = new Set([
  'elevenlabs-music', 'elevenlabs-sound-effects', 'minimax-music',
  'bailian-scene-audio', 'doubao-scene-audio', 'tencent-vod-sfx'
]);

const firstFrameModes = { first_frame: 1 };
const keyframeModes = { first_frame: 1, first_last_frames: 2 };
const withReferences = (count) => ({ first_frame: 1, first_last_frames: 2, reference: count });
const wanImageToVideo = {
  'Wan-AI/Wan2.1-I2V-14B-480P-Diffusers': firstFrameModes,
  'Wan-AI/Wan2.1-I2V-14B-720P-Diffusers': firstFrameModes,
  'Wan-AI/Wan2.2-I2V-A14B-Diffusers': firstFrameModes,
  'Wan-AI/Wan2.2-TI2V-5B-Diffusers': firstFrameModes
};

export const VIDEO_IMAGE_MODELS = {
  'localai-video': { 'longcat-video': firstFrameModes },
  'vllm-omni-video': wanImageToVideo,
  'sglang-video': wanImageToVideo,
  runway: { 'gen4.5': firstFrameModes },
  'runway-seedance': { seedance2_5: withReferences(30), seedance2_5_flash: withReferences(10) },
  'dashscope-wan3': { 'wan3.0-video': withReferences(10), 'wan3.0-video-prime': withReferences(10) },
  'google-video': { 'gemini-omni-1.2-flash': withReferences(6) },
  'seedance-ark': { 'doubao-seedance-2-5-260628': withReferences(30), 'doubao-seedance-2-0-260128': withReferences(9) },
  kling: { 'kling-4.0': withReferences(10), 'kling-2.6': keyframeModes, 'kling-2.5-turbo': keyframeModes },
  'zhipu-video': { 'cogvideox-3': keyframeModes, 'cogvideox-2': firstFrameModes, 'cogvideox-flash': firstFrameModes },
  'minimax-video': { 'MiniMax-H3': withReferences(9) },
  'minimax-video-fast': {
    'MiniMax-H3-Highspeed': withReferences(9), 'MiniMax-H3-Lite': withReferences(9), 'MiniMax-H3-Max': withReferences(9)
  }
};

const mixedVideoReferences = (maxCount, limits = {}) => ({ maxCount, imageModes: ['reference'], ...limits });
const runwayVideoReferences = (maxCount) => mixedVideoReferences(maxCount, {
  httpsOnly: true, acceptsRunwayUri: true, supportsLocal: true, formats: ['mp4', 'mov', 'webm'],
  maxLocalBytes: 3_749_900, maxLocalTotalBytes: maxCount * 3_749_900, maxTotalSeconds: 30
});
const wanVideoReferences = mixedVideoReferences(5, { formats: ['mp4', 'mov'], minSeconds: 1, maxSeconds: 15, maxTotalSeconds: 15 });
const minimaxVideoReferences = mixedVideoReferences(3, {
  supportsLocal: true, assetScheme: 'mm_file', formats: ['mp4'], maxLocalBytes: 45 * 1024 * 1024,
  minSeconds: 2, maxSeconds: 15, maxTotalSeconds: 15
});
export const VIDEO_REFERENCE_MODELS = {
  'runway-seedance': { seedance2_5: runwayVideoReferences(10), seedance2_5_flash: runwayVideoReferences(5) },
  'dashscope-wan3': { 'wan3.0-video': wanVideoReferences, 'wan3.0-video-prime': wanVideoReferences },
  'google-video': { 'gemini-omni-1.2-flash': mixedVideoReferences(3, {
    httpsOnly: true, supportsLocal: true, formats: ['mp4', 'mov', 'webm'],
    maxLocalBytes: 45 * 1024 * 1024, maxSeconds: 3
  }) },
  'seedance-ark': {
    'doubao-seedance-2-5-260628': mixedVideoReferences(10, { acceptsAssetId: true, formats: ['mp4', 'mov'], minSeconds: 2, maxSeconds: 30, maxTotalSeconds: 30 }),
    'doubao-seedance-2-0-260128': mixedVideoReferences(3, { acceptsAssetId: true, formats: ['mp4', 'mov'], minSeconds: 2, maxSeconds: 15, maxTotalSeconds: 15 })
  },
  kling: {
    'kling-4.0': mixedVideoReferences(5, { httpsOnly: true, formats: ['mp4', 'mov'], minSeconds: 3, maxSeconds: 30, maxTotalSeconds: 30 }),
    'kling-2.6': { maxCount: 1, imageModes: ['first_frame'], requiredImages: 1, formats: ['mp4', 'mov'], minSeconds: 3, maxSeconds: 30 }
  },
  'minimax-video': { 'MiniMax-H3': minimaxVideoReferences },
  'minimax-video-fast': {
    'MiniMax-H3-Highspeed': minimaxVideoReferences, 'MiniMax-H3-Lite': minimaxVideoReferences, 'MiniMax-H3-Max': minimaxVideoReferences
  }
};

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const asRecord = (value) => (value && typeof value === 'object' ? value : {});

export function mediaGeneratorId(protocol, audioType) {
  if (!audioType) return protocol;
  const table = AUDIO_GENERATORS[protocol];
  if (!table) return undefined;
  return hasOwn(table, audioType) ? table[audioType] : undefined;
}

export function mediaModelIdOf(preset, id) {
  const raw = String(id || '').trim();
  if (!preset || !raw) return undefined;
  const catalog = Array.isArray(preset.catalogModels) ? preset.catalogModels : (Array.isArray(preset.models) ? preset.models : []);
  if (catalog.includes(raw)) return raw;
  const rules = Array.isArray(preset.modelMatchers) ? [...preset.modelMatchers] : [];
  rules.sort((left, right) => (Number(right.weight) || 0) - (Number(left.weight) || 0));
  let hit;
  for (const rule of rules) {
    let pattern;
    try { pattern = new RegExp(rule.pattern, 'i'); } catch { continue; }
    if (!pattern.test(raw)) continue;
    if (hit) return undefined;
    hit = rule;
  }
  if (!hit) return undefined;
  return hit.supported === false ? undefined : hit.model;
}

export function inferMediaAudioType(preset, model) {
  const canonical = mediaModelIdOf(preset, model) || model;
  const types = asRecord(preset?.audioTypes);
  return Object.keys(types).find((type) => Array.isArray(types[type]?.models) && types[type].models.includes(canonical))
    || preset?.defaultAudioType;
}

export function mediaAudioType(preset, model, explicit) {
  if (preset?.kind !== 'audio') return undefined;
  const types = asRecord(preset.audioTypes);
  if (explicit !== undefined && explicit !== '') {
    if (typeof explicit !== 'string' || !hasOwn(types, explicit)) {
      throw new Error('Choose an audio type supported by this protocol.');
    }
    return explicit;
  }
  return inferMediaAudioType(preset, model);
}

export function mediaOptionSpec(preset, model, audioType) {
  const options = asRecord(preset?.audioTypes?.[audioType]?.options || preset?.options);
  const overrides = asRecord(preset?.modelOptionOverrides);
  const canonical = mediaModelIdOf(preset, model);
  if (!hasOwn(overrides, canonical) || !overrides[canonical] || typeof overrides[canonical] !== 'object') return options;
  const merged = { ...options, ...overrides[canonical] };
  return Object.fromEntries(Object.entries(merged).filter(([, field]) => field !== null && field !== undefined));
}

function mappedSpec(spec, rows) {
  if (!Array.isArray(rows) || !rows.length) return spec;
  const normalized = rows.map((row) => (typeof row === 'string' ? { value: row } : row)).filter(Boolean);
  const excluded = new Set(normalized.filter((row) => row.hidden).map((row) => row.value));
  const excludedLabels = new Set([...excluded].map(String));
  const choices = Array.isArray(spec.choices) ? spec.choices.filter((value) => !excluded.has(value)) : undefined;
  const labels = Object.fromEntries(Object.entries(asRecord(spec.labels)).filter(([value]) => !excludedLabels.has(value)));
  const custom = normalized.filter((row) => !row.hidden && row.value !== undefined && row.value !== '');
  for (const row of custom) {
    Object.defineProperty(labels, row.value, {
      value: row.label || (hasOwn(labels, row.value) ? labels[row.value] : String(row.value)),
      enumerable: true, configurable: true, writable: true
    });
  }
  const fallback = choices || [...Object.keys(labels), ...custom.map((row) => row.value)];
  return { ...spec, labels, excludedChoices: [...excluded], ...(choices && { choices }),
    default: excluded.has(spec.default) ? fallback[0] : spec.default };
}

export function mappedMediaOptionSpec(spec, mappings) {
  if (!mappings || typeof mappings !== 'object') return spec;
  if (Array.isArray(mappings)) return mappedSpec(spec, mappings);
  if (!Object.keys(mappings).length) return spec;
  return Object.fromEntries(Object.entries(asRecord(spec)).map(([key, field]) =>
    [key, mappedSpec(field, hasOwn(mappings, key) ? mappings[key] : undefined)]));
}

export function validMediaOption(value, spec) {
  if (!spec || typeof value !== spec.type) return false;
  if (Array.isArray(spec.excludedChoices) && spec.excludedChoices.includes(value)) return false;
  if (Array.isArray(spec.choices) && !spec.choices.includes(value)) return false;
  if (spec.type === 'string') return value.length <= (spec.maxLength ?? 2048);
  if (spec.type === 'number') return Number.isFinite(value) && !(value < spec.min || value > spec.max)
    && (!spec.integer || Number.isInteger(value));
  return spec.type === 'boolean';
}

export function normalizeOptions(specs, supplied) {
  const chosen = {};
  for (const [key, spec] of Object.entries(asRecord(specs))) {
    const value = supplied?.[key] ?? spec.default;
    if (value === undefined) continue;
    if (!validMediaOption(value, spec)) {
      const range = spec.min !== undefined && spec.max !== undefined ? ' (' + spec.min + '–' + spec.max + ')' : '';
      throw new Error('Invalid media option: ' + key + range);
    }
    chosen[key] = value;
  }
  return chosen;
}

export function mediaSpeechDelivery(preset, model, saved) {
  const rule = preset?.speechDelivery;
  if (!rule) return { mode: 'none', modes: ['none'] };
  const id = mediaModelIdOf(preset, model) || model;
  const recognized = Array.isArray(rule.models) && rule.models.includes(id)
    || (rule.pattern && new RegExp(rule.pattern, 'i').test(id));
  const modes = recognized || rule.manual ? ['none', ...(rule.voices ? [] : [rule.mode]), 'voices'] : ['none'];
  const defaultMode = recognized ? (rule.voices ? 'voices' : rule.mode) : 'none';
  const mode = modes.includes(saved?.mode) ? saved.mode : defaultMode;
  const voices = mode === 'voices' ? (Array.isArray(saved?.voices) ? saved.voices : rule.voices || []) : undefined;
  return { mode, modes, defaultMode, voices, option: rule.option };
}

export function validateMediaPrompt(prompt, generatorId, canonicalModel, preset) {
  const limits = preset?.promptLimit ?? GENERATOR_META[generatorId]?.promptLimit;
  const configured = typeof limits === 'number' ? limits : limits?.[canonicalModel];
  const limit = Number.isInteger(configured) ? configured : DEFAULT_PROMPT_LIMIT;
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Provide a nonempty prompt.');
  if (prompt.length > limit) throw new Error(`The selected media model accepts prompts of up to ${limit} characters`);
}

function containsTemplatedValue(value, pattern) {
  if (typeof value === 'string') return pattern.test(value);
  return value !== null && typeof value === 'object' && Object.values(value).some((item) => containsTemplatedValue(item, pattern));
}
const CUSTOM_IMAGE_LIST = /^\{\{\s*images\s*\}\}$/;
const CUSTOM_SINGLE_IMAGE = /\{\{\s*image\s*\}\}/;
const VIDEO_SINGLE_TEMPLATE = /\{\{\s*(?:video|video_url)\s*\}\}/;
const VIDEO_LIST_TEMPLATE = /^\{\{\s*(?:videos|videos_url)\s*\}\}$/;

function imageModesTable(protocol, preset) {
  const fromPreset = preset?.imageModes;
  if (fromPreset && typeof fromPreset === 'object') return fromPreset;
  return VIDEO_IMAGE_MODELS[protocol] || {};
}

export function videoImageInput(protocol, model, preset) {
  if (!Object.keys(videoImageModes(protocol, model, 'data-url', undefined, undefined, undefined, preset)).length) return 'none';
  if (protocol === 'vllm-omni-video' || protocol === 'sglang-video') return 'multipart';
  return protocol === 'google-video' || protocol === 'kling' ? 'base64' : 'data-url';
}

export function videoImageModes(protocol, model, imageInput, request, imageJson, field, preset) {
  if (imageInput === 'none') return {};
  if (protocol === 'custom-video' && imageInput === 'json') {
    return imageJson?.list ? { first_frame: 1, reference: VIDEO_IMAGE_MAX_COUNT } : { first_frame: 1 };
  }
  if (protocol === 'custom-video' && !field && request?.body && imageInput) {
    let template;
    try { template = JSON.parse(request.body); } catch { template = undefined; }
    if (template) {
      if (containsTemplatedValue(template, CUSTOM_IMAGE_LIST)) return { first_frame: 1, reference: VIDEO_IMAGE_MAX_COUNT };
      if (containsTemplatedValue(template, CUSTOM_SINGLE_IMAGE)) return { first_frame: 1 };
    }
  }
  const rows = imageModesTable(protocol, preset);
  const canonical = mediaModelIdOf(preset, model) || model;
  if (hasOwn(rows, canonical)) return rows[canonical];
  return field && imageInput ? (field.multiple ? { first_frame: 1, reference: VIDEO_IMAGE_MAX_COUNT } : { first_frame: 1 }) : {};
}

export function resolveVideoImageMode(protocol, model, count, requested, imageInput, request, imageJson, field, allowTail = false, preset) {
  if (!count) {
    if (requested !== undefined) throw new Error('请提供与图片用途对应的视频参考图。');
    return undefined;
  }
  const modes = videoImageModes(protocol, model, imageInput, request, imageJson, field, preset);
  if (allowTail && requested === 'last_frame' && count === 1 && modes.first_frame
      && ['minimax-video', 'minimax-video-fast'].includes(protocol)) return 'last_frame';
  if (!Object.keys(modes).length) {
    throw new Error(`该模型不支持图生视频：${model}。请到设置 → 视频模型换一个支持参考图的模型。`);
  }
  const mode = requested ?? (count === 1 ? 'first_frame' : modes.reference ? 'reference' : 'first_last_frames');
  if (!hasOwn(modes, mode)) throw new Error(`当前模型 ${model} 不支持此图片用途或数量。`);
  const limit = modes[mode];
  if (mode === 'reference' ? count > limit : count !== limit) {
    throw new Error(mode === 'reference' ? `当前模型最多支持 ${limit} 张参考图。` : `此图片用途需要 ${limit} 张图。`);
  }
  return mode;
}

function templateVideoCount(template) {
  if (containsTemplatedValue(template, VIDEO_LIST_TEMPLATE)) return 10;
  return containsTemplatedValue(template, VIDEO_SINGLE_TEMPLATE) ? 1 : 0;
}

export function normalizeVideoReferenceJson(value) {
  let template;
  if (typeof value === 'string' && value.length <= 32 * 1024) {
    try { template = JSON.parse(value); } catch { template = undefined; }
  } else if (value && typeof value === 'object' && !Array.isArray(value)) {
    template = value;
  }
  if (!template || typeof template !== 'object' || Array.isArray(template) || !templateVideoCount(template)) {
    throw new Error('参考视频 JSON 需要一个不超过 32 KiB 的对象，包含 {{video_url}} 或独立的 {{videos_url}} 值。');
  }
  return template;
}

function simpleVideoReference(field) {
  return {
    maxCount: field.multiple ? 10 : 1,
    imageModes: ['reference', 'first_frame', 'first_last_frames']
  };
}

export function videoReferenceCapability(preset, model, input, request, template, field) {
  if (preset?.kind !== 'video' || input === 'none') return null;
  if (preset.id === 'custom-video') {
    if (input !== 'url' && input !== 'json') return null;
    let source = template;
    if (input === 'url' && request?.body) {
      try { source = JSON.parse(request.body); } catch { return null; }
    }
    const maxCount = templateVideoCount(source);
    if (field && input === 'url') return simpleVideoReference(field);
    return maxCount ? { maxCount, imageModes: ['reference', 'first_frame'] } : null;
  }
  const canonical = mediaModelIdOf(preset, model);
  const configured = preset?.videoReferences && canonical && hasOwn(preset.videoReferences, canonical)
    ? preset.videoReferences[canonical] : undefined;
  const fallback = canonical ? VIDEO_REFERENCE_MODELS[preset.id]?.[canonical] : undefined;
  return configured || fallback || (field && preset?.setup !== 'workflow' ? simpleVideoReference(field) : null);
}

export function referenceUrlAllowed(value, reference) {
  if (typeof value !== 'string' || value.length > 8192) return '';
  if (reference.acceptsAssetId && /^asset:\/\/[\w.-]{1,256}$/.test(value)) return value;
  if (reference.assetScheme === 'mm_file' && /^mm_file:\/\/[\w.-]{1,256}$/.test(value)) return value;
  if (reference.acceptsRunwayUri && /^runway:\/\/[\w/.-]{1,2048}$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.username || url.password || reference.allowUrl === false) return '';
    if (url.protocol === 'https:' || (!reference.httpsOnly && url.protocol === 'http:')) return url.href;
  } catch { /* not a URL */ }
  return '';
}

export function validateVideoReferences(videos, reference, model) {
  if (!Array.isArray(videos)) throw new Error('参考视频必须是数组。');
  if (!videos.length) return;
  if (!reference) {
    throw new Error(`当前模型 ${model} 未启用参考视频。请在模型的输入设置中启用支持，或选择支持参考视频的模型。`);
  }
  if (videos.length > reference.maxCount) throw new Error(`当前模型最多支持 ${reference.maxCount} 个参考视频。`);
  for (const [index, entry] of videos.entries()) {
    if (entry?.url !== undefined) {
      if (!referenceUrlAllowed(entry.url, reference)) throw new Error(`第 ${index + 1} 个参考视频的链接不受当前模型支持。`);
      continue;
    }
    throw new Error(`第 ${index + 1} 个参考视频需要可访问的 URL。`);
  }
}

export function videoReferenceImageMode(reference, imageModes, imageCount, requested) {
  if (reference.requiredImages && imageCount !== reference.requiredImages) {
    throw new Error(`当前模型使用参考视频时需要 ${reference.requiredImages} 张参考图。`);
  }
  if (!imageCount) return requested;
  const mode = requested ?? (imageModes.reference && reference.imageModes?.includes('reference')
    ? 'reference' : imageCount === 1 ? 'first_frame' : 'first_last_frames');
  if (!reference.imageModes?.includes(mode)) {
    throw new Error('当前模型不支持将参考视频与这种参考图用途混用。');
  }
  return mode;
}

export { VIDEO_IMAGE_MODES, VIDEO_IMAGE_INPUTS };
