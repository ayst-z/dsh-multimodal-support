// Media generation orchestrator.
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import {
  DEFAULT_TIMEOUT_MS, MAX_AUDIO_REFERENCES, VIDEO_IMAGE_INPUTS
} from './constants.js';
import {
  GENERATOR_META, mappedMediaOptionSpec, mediaAudioType, mediaGeneratorId, mediaModelIdOf, mediaOptionSpec,
  mediaSpeechDelivery, normalizeOptions, normalizeVideoReferenceJson,
  resolveVideoImageMode, validateMediaPrompt, validateVideoReferences, videoImageInput, videoImageModes,
  videoReferenceCapability, videoReferenceImageMode
} from './registry.js';
import { GENERATORS } from './generators.js';
import { createClient, createRedactor, httpUrl, plannedOutput } from './transport.js';
import { normalizeReferenceFields, normalizeVideoImageJson, referenceValue } from './template.js';
import { mergeHeaderMaps, mergeHeaderLists, headersToObject, resolveModelProfileParts } from '../request-profile.js';

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function modelEntryOrProfile(input) {
  const entry = input.modelEntry || input.modelProfile;
  return entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : null;
}

const IMAGE_MIME_BY_EXT = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif'
};

function sniffImageMime(buffer) {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 6 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buffer.length >= 6 && buffer.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  return undefined;
}

async function normalizeImage(source, index, signal) {
  signal?.throwIfAborted?.();
  if (typeof source === 'string') {
    const value = source.trim();
    const dataUrl = /^data:([^;,]+);base64,(.*)$/is.exec(value);
    if (dataUrl) {
      return { buffer: Buffer.from(dataUrl[2], 'base64'), contentType: dataUrl[1].toLowerCase(), filename: `image-${index + 1}` };
    }
    if (/^https?:\/\//i.test(value)) {
      const url = new URL(value);
      if (url.username || url.password) throw new Error('Invalid image URL');
      return { url: value };
    }
    const buffer = await readFile(value);
    const ext = extname(value).slice(1).toLowerCase();
    return {
      buffer,
      contentType: IMAGE_MIME_BY_EXT[ext] || sniffImageMime(buffer) || 'application/octet-stream',
      filename: basename(value)
    };
  }
  if (!source || typeof source !== 'object') throw new Error(`第 ${index + 1} 张视频参考图格式不适用。`);
  const entry = { ...source };
  if (entry.buffer !== undefined) {
    entry.buffer = Buffer.isBuffer(entry.buffer) ? entry.buffer : Buffer.from(entry.buffer);
  } else if (typeof entry.path === 'string') {
    entry.buffer = await readFile(entry.path);
    entry.filename ||= basename(entry.path);
  } else if (typeof entry.file === 'string') {
    entry.buffer = await readFile(entry.file);
    entry.filename ||= basename(entry.file);
  }
  let contentType = entry.contentType || entry.mimeType || entry.mime;
  if (!contentType && entry.filename) contentType = IMAGE_MIME_BY_EXT[extname(entry.filename).slice(1).toLowerCase()];
  if (!contentType && entry.buffer) contentType = sniffImageMime(entry.buffer);
  if (contentType) entry.contentType = String(contentType).toLowerCase();
  return entry;
}

async function normalizeImages(images, signal) {
  if (images === undefined || images === null) return [];
  if (!Array.isArray(images)) throw new Error('参考图必须是数组。');
  return Promise.all(images.map((image, index) => normalizeImage(image, index, signal)));
}

function validateImage(protocol, image, index, source) {
  if (source === 'url' || source === 'both') {
    if (!image?.url) throw new Error(`第 ${index + 1} 张视频参考图需要可访问的 HTTP(S) URL。`);
    httpUrl(image.url);
    if (source === 'url') return;
  }
  const formats = ['image/png', 'image/jpeg'];
  if (protocol !== 'kling' && protocol !== 'zhipu-video') formats.push('image/webp');
  if (protocol === 'seedance-ark' || protocol === 'custom-video') formats.push('image/gif');
  if (!Buffer.isBuffer(image?.buffer) || !image.buffer.length || !formats.includes(image.contentType)) {
    throw new Error(`第 ${index + 1} 张视频参考图格式不适用，请使用 ${formats.map((type) => type.slice(6).toUpperCase()).join(' / ')}。`);
  }
  const bytes = image.buffer.length;
  if (protocol === 'zhipu-video' && bytes > 5_000_000) throw new Error(`第 ${index + 1} 张视频参考图超过 5 MB。`);
  if ((protocol === 'runway' || protocol === 'runway-seedance') && 4 * Math.ceil(bytes / 3) + 32 > 5_000_000) {
    throw new Error(`第 ${index + 1} 张视频参考图编码后超过 Runway 的 5 MB 限制。`);
  }
}

let loadedPresets;

async function resolvePresets(deps) {
  if (deps?.presets && typeof deps.presets === 'object') return deps.presets;
  if (!loadedPresets) {
    try {
      const module = await import('../media-presets.js');
      loadedPresets = module.MEDIA_PRESETS || {};
    } catch (error) {
      if (error?.code === 'ERR_MODULE_NOT_FOUND') {
        throw new Error('Media presets are unavailable; pass deps.presets to generateMedia');
      }
      throw error;
    }
  }
  return loadedPresets;
}

function normalizeAudios(audios, { allowInline = false } = {}) {
  if (audios === undefined || audios === null) return [];
  if (!Array.isArray(audios)) throw new Error('参考音频必须是数组。');
  return audios.map((url) => {
    const value = typeof url === 'object' && url ? (url.url || url.path) : url;
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(allowInline ? '参考音频必须是非空字符串。' : '参考音频必须是 HTTP(S) URL 字符串。');
    }
    const trimmed = value.trim();
    if (allowInline && (/^data:audio\//i.test(trimmed) || !/^https?:\/\//i.test(trimmed))) return trimmed;
    return httpUrl(trimmed).href;
  });
}

function normalizeVideos(videos) {
  if (videos === undefined || videos === null) return [];
  if (!Array.isArray(videos)) throw new Error('参考视频必须是数组。');
  return videos.map((video) => (typeof video === 'string' ? { url: video } : video));
}

export async function generateMedia(input = {}, deps = {}) {
  if (!input || typeof input !== 'object') throw new Error('Media generation input must be an object');
  let {
    providerId, model, schemaModel = model, audioType, prompt, baseUrl, apiKey, auth, credentials = {},
    options, optionMappings, speechDelivery, workflow, workflowFormat, request, output, inputOverrides = [],
    images = [], imageMode: requestedImageMode, imageInput: customImageInput, imageInputJson,
    videos = [], videoInput, videoInputJson, audios = [], referenceFields: savedReferenceFields,
    sceneLimit = 0, canvasVideo, signal, pollIntervalMs, onJob, webSocket
  } = input;
  const profileEntry = modelEntryOrProfile(input);
  const profileParts = resolveModelProfileParts(
    { adapter: providerId, protocol: providerId, baseUrl: baseUrl || '', defaultHeaders: input.defaultHeaders },
    model, profileEntry
  );
  const customHeadersObject = profileEntry
    ? profileParts.headersObject
    : headersToObject(mergeHeaderLists(input.defaultHeaders, input.headers));
  if (profileEntry) {
    providerId = profileParts.adapter || providerId;
    baseUrl = profileParts.baseUrl || baseUrl;
  }
  const fetchImpl = input.fetch || deps.fetch || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('No fetch implementation available for media generation');
  const presets = await resolvePresets(deps);
  if (typeof providerId !== 'string' || !hasOwn(presets, providerId)) throw new Error('Unknown media provider preset');
  const preset = presets[providerId];
  const type = mediaAudioType(preset, model, audioType);
  const generatorId = mediaGeneratorId(providerId, type);
  const meta = GENERATOR_META[generatorId];
  const generate = GENERATORS[generatorId];
  if (!meta || typeof generate !== 'function') throw new Error('Media protocol not implemented yet: ' + (generatorId ?? providerId));
  if (typeof model !== 'string' || !model.trim()) throw new Error('Media generation requires a model');
  const canonicalModel = mediaModelIdOf(preset, schemaModel) || model;
  validateMediaPrompt(prompt, generatorId, canonicalModel, preset);

  const kind = preset.kind || meta.kind;
  const clientSignal = signal || AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
  const refFields = normalizeReferenceFields(savedReferenceFields);
  let imageList = await normalizeImages(images, clientSignal);
  const nativeImages = videoImageInput(providerId, schemaModel, preset);
  const imageInput = providerId === 'custom-video' && VIDEO_IMAGE_INPUTS.includes(customImageInput)
    ? customImageInput : customImageInput === 'none' ? 'none' : nativeImages !== 'none' ? nativeImages : refFields.image ? 'url' : 'none';
  const imageJson = imageInput === 'json' ? normalizeVideoImageJson(imageInputJson) : undefined;
  const videoJson = providerId === 'custom-video' && videoInput === 'json' ? normalizeVideoReferenceJson(videoInputJson) : undefined;
  const videoReference = videoReferenceCapability(preset, schemaModel, videoInput, request, videoJson, refFields.video);
  let videoList = normalizeVideos(videos);
  validateVideoReferences(videoList, videoReference, model);
  const modeTable = videoImageModes(providerId, schemaModel, imageInput, request, imageJson, refFields.image, preset);
  const requestedMode = videoList.length ? videoReferenceImageMode(videoReference, modeTable, imageList.length, requestedImageMode) : requestedImageMode;
  let imageMode = resolveVideoImageMode(providerId, schemaModel, imageList.length, requestedMode, imageInput, request, imageJson, refFields.image, canvasVideo?.tail, preset);
  imageList.forEach((image, index) => validateImage(providerId, image, index, imageJson?.source ?? imageInput));

  const audioField = refFields.audio;
  const scene = !audioField && sceneLimit > 0 && ['bailian-scene-audio', 'doubao-scene-audio'].includes(generatorId);
  const nativeAudioInput = generatorId === 'mimo-tts';
  const audioCount = nativeAudioInput ? 1
    : scene ? Math.min(3, sceneLimit) : audioField ? (audioField.multiple ? MAX_AUDIO_REFERENCES : 1) : 0;
  const film = kind === 'video' && canvasVideo?.audios > 0
    && ['seedance-ark', 'dashscope-wan3', 'minimax-video', 'minimax-video-fast'].includes(generatorId);
  const audioRefEnabled = preset.audioTypes?.[type]?.audioReferenceField ?? (meta.audioReferenceField !== false);
  const configurableAudio = audioRefEnabled && !preset.setup && !meta.setup && !meta.signer
    && meta.transport !== 'websocket' && generatorId !== 'iflytek-long-tts';
  const acceptsAudio = film ? audioListLength(audios) <= canvasVideo.audios && (!imageList.length || imageMode === 'reference')
    : kind === 'audio' && (nativeAudioInput || preset.setup === 'request' || configurableAudio) && audioListLength(audios) <= audioCount;
  if (audioListLength(audios) && !acceptsAudio) throw new Error('当前模型未启用参考音频或音频数量超出上限。');
  let audioList = normalizeAudios(audios, { allowInline: nativeAudioInput });

  const extraFields = [];
  if (preset.setup !== 'request') {
    if (audioList.length && !scene && !film && !nativeAudioInput) extraFields.push([audioField.name, referenceValue(audioField, audioList)]);
    if (imageList.length && nativeImages === 'none' && refFields.image) {
      extraFields.push([refFields.image.name, referenceValue(refFields.image, imageList.map(({ url }) => url))]);
      imageList = [];
      imageMode = undefined;
    }
    if (videoList.length && !(preset.videoReferences && hasOwn(preset.videoReferences, canonicalModel)) && refFields.video) {
      extraFields.push([refFields.video.name, referenceValue(refFields.video, videoList.map(({ url }) => url))]);
      videoList = [];
    }
  }

  const connection = { key: apiKey, auth: auth || preset.defaultAuth };
  const redact = createRedactor(connection, credentials);
  const resolvedOutput = plannedOutput(output, kind, preset, providerId, generatorId, type);
  const client = createClient({
    baseUrl: baseUrl || preset.baseUrl,
    headers: mergeHeaderMaps(meta.headers, customHeadersObject),
    connection,
    credentials,
    fetch: fetchImpl,
    signal: clientSignal,
    httpError: meta.httpError,
    kind,
    output: resolvedOutput,
    referenceFields: extraFields.length ? extraFields : undefined,
    pollIntervalMs,
    onJob,
    redact
  });
  const normalized = normalizeOptions(mappedMediaOptionSpec(mediaOptionSpec(preset, schemaModel, type), optionMappings), options);
  if (type === 'speech' && preset.speechDelivery?.option) {
    const delivery = mediaSpeechDelivery(preset, model, speechDelivery);
    if ((speechDelivery && delivery.mode === 'none') || (delivery.voices && !delivery.voices.includes(normalized.voice))) {
      delete normalized[delivery.option];
    }
  }
  onJob?.({ phase: 'submit' });
  return generate({
    client, providerId, model, canonicalModel, prompt,
    images: imageList, imageMode, imageInput, imageJson,
    videos: videoList, videoInput, videoJson, audios: audioList,
    referenceFields: refFields,
    sceneReferences: scene && audioList.length ? audioList.map((audio_url) => ({ audio_url })) : undefined,
    options: normalized, workflow, workflowFormat, request, inputOverrides,
    apiKey, credentials, webSocket: webSocket || deps.webSocket,
    baseUrl: baseUrl || preset.baseUrl, signal: clientSignal, redact
  });
}

function audioListLength(audios) {
  return Array.isArray(audios) ? audios.length : 0;
}

export default generateMedia;
