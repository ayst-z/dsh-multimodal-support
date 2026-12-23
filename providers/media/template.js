// Request-template helpers for custom and ComfyUI protocols.
import { EXTENSION_MIME, HTTP_RETURN_FORMATS, MEDIA_FORMATS } from './constants.js';

export class InlineMedia {
  constructor(buffer, prefix = '') {
    this.buffer = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    this.prefix = prefix;
  }
}

export const MEDIA_REFERENCE_TYPES = Object.freeze(['audio', 'image', 'video']);

export function normalizeReferenceFields(fields) {
  const result = {};
  for (const kind of MEDIA_REFERENCE_TYPES) {
    const field = fields?.[kind];
    if (!field) continue;
    const name = typeof field.name === 'string' ? field.name.trim() : '';
    if (!name || name.length > 256 || ['__proto__', 'prototype', 'constructor'].includes(name)) {
      throw new Error('Provide a valid reference ' + kind + ' parameter name.');
    }
    result[kind] = { name, ...(field.multiple === true && { multiple: true }) };
  }
  return result;
}

export function referenceValue(field, values) {
  return field.multiple ? values : values[0];
}

export function setReferenceField(body, defaultName, value, name = defaultName) {
  if (Object.hasOwn(body, name)) throw new Error('Reference parameter conflicts with an existing request field: ' + name);
  Object.defineProperty(body, name, { value, enumerable: true, configurable: true, writable: true });
  return body;
}

const TEMPLATE_VARIABLE = /\{\{\s*(\w+)\s*\}\}/g;
const EXACT_MEDIA_VARIABLE = /^\{\{\s*((?:image|video)\w*)\s*\}\}$/;
const joinStrings = (parts) => parts.join('');

function fillString(value, variables, preserveMediaValues, join) {
  if (preserveMediaValues) {
    const exact = EXACT_MEDIA_VARIABLE.exec(value);
    if (exact && Object.hasOwn(variables, exact[1])) return variables[exact[1]];
  }
  const pieces = [];
  let start = 0;
  for (const match of value.matchAll(TEMPLATE_VARIABLE)) {
    const key = match[1];
    if (!Object.hasOwn(variables, key) || Array.isArray(variables[key])) continue;
    pieces.push(value.slice(start, match.index), variables[key] ?? '');
    start = match.index + match[0].length;
  }
  return start ? join([...pieces, value.slice(start)]) : value;
}

export function fillMediaTemplate(value, variables, preserveMediaValues = false, join = joinStrings) {
  if (typeof value === 'string') return fillString(value, variables, preserveMediaValues, join);
  if (Array.isArray(value)) return value.map((item) => fillMediaTemplate(item, variables, preserveMediaValues, join));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) =>
      [key, fillMediaTemplate(item, variables, preserveMediaValues, join)]));
  }
  return value;
}

export function validMediaPath(value) {
  return typeof value === 'string' && value.length <= 2048 && /^\/(?!\/)[^\\\s#]*$/.test(value);
}

const OUTPUT_ALIASES = new Map([
  ['minimax-music', 'minimax-speech'],
  ['bailian-music', 'bailian-tts'], ['bailian-scene-audio', 'bailian-tts'],
  ['tencent-vod-sfx', 'tencent-vod-music'],
  ['runway-seedance', 'runway'], ['dashscope-wan3', 'dashscope-video'],
  ['minimax-video-fast', 'minimax-video'],
  ['vllm-omni-video', 'openai-videos'], ['sglang-video', 'openai-videos']
]);
const BINARY_OUTPUT_IDS = new Set([
  'elevenlabs', 'elevenlabs-music', 'elevenlabs-sound-effects', 'openai-compatible-speech',
  'siliconflow-speech', 'zhipu-speech', 'kokoro-speech', 'gpt-sovits-speech',
  'localai-speech', 'localai-music', 'localai-sound-effects', 'vllm-omni-speech', 'vllm-omni-audio'
]);

export function outputIdOf(id) {
  if (OUTPUT_ALIASES.has(id)) return OUTPUT_ALIASES.get(id);
  if (BINARY_OUTPUT_IDS.has(id)) return 'binary';
  return id;
}

export function normalizeMediaOutput(value, kind, returnFormats = HTTP_RETURN_FORMATS) {
  const { responseType, responsePath, format } = value || {};
  const allowed = Array.isArray(returnFormats) && returnFormats.length ? returnFormats : HTTP_RETURN_FORMATS;
  if (typeof responseType !== 'string' || (!allowed.includes(responseType) && !allowed.includes(outputIdOf(responseType))
      && !allowed.includes(OUTPUT_ALIASES.get(responseType)))) {
    throw new Error('Choose a return format supported by this protocol.');
  }
  const needsPath = responseType === 'url' || responseType === 'base64';
  if (needsPath && (typeof responsePath !== 'string' || responsePath.length > 256
      || !/^[\w-]+(?:\.[\w-]+)*$/.test(responsePath))) {
    throw new Error('Enter the JSON response field path, for example data.0.url.');
  }
  return {
    responseType,
    ...(needsPath && { responsePath }),
    ...(MEDIA_FORMATS[kind]?.includes(format) && { format })
  };
}

export function normalizeMediaRequest(value, kind, { optionalPath = false } = {}) {
  const { path, body } = value || {};
  if (!validMediaPath(path) && !(optionalPath && path === '')) {
    throw new Error('Enter an API path beginning with a single slash, for example /generate.');
  }
  let template;
  if (typeof body === 'string' && body.length <= 256 * 1024) {
    try { template = JSON.parse(body); } catch { template = undefined; }
  }
  if (!template || typeof template !== 'object' || Array.isArray(template)) {
    throw new Error('The request body must be a JSON object (up to 256 KiB).');
  }
  return { path, body, ...normalizeMediaOutput(value, kind) };
}

const IMAGE_JSON_FORMATS = {
  url: ['image_url', 'images_url'], base64: ['image_base64', 'images_base64'],
  'data-url': ['image_data_url', 'images_data_url']
};

function containsTemplateValue(value, pattern) {
  if (typeof value === 'string') return pattern.test(value);
  return value !== null && typeof value === 'object' && Object.values(value).some((item) => containsTemplateValue(item, pattern));
}

export function normalizeVideoImageJson(value) {
  let template;
  if (typeof value === 'string' && value.length <= 32 * 1024) {
    try { template = JSON.parse(value); } catch { template = undefined; }
  } else if (value && typeof value === 'object' && !Array.isArray(value)) {
    template = value;
  }
  if (!template || typeof template !== 'object' || Array.isArray(template) || !Object.keys(template).length) {
    throw new Error('参考图输入需要一个非空的 JSON 对象，最多 32 KiB。');
  }
  const formats = Object.entries(IMAGE_JSON_FORMATS).filter(([, [single, array]]) =>
    containsTemplateValue(template, new RegExp(`\\{\\{\\s*${single}\\s*\\}\\}`))
    || containsTemplateValue(template, new RegExp(`^\\{\\{\\s*${array}\\s*\\}\\}$`)));
  if (!formats.length) throw new Error('参考图 JSON 至少需要一个参考图占位值，例如 {{image_data_url}}。');
  const list = formats.some(([, [, key]]) => containsTemplateValue(template, new RegExp(`^\\{\\{\\s*${key}\\s*\\}\\}$`)));
  const usesUrl = formats.some(([format]) => format === 'url');
  return { template, formats, list, source: usesUrl ? (formats.length === 1 ? 'url' : 'both') : 'bytes' };
}

function mergeInputFields(body, fields, combineReferenceFields = false) {
  const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
  const patch = {};
  for (const [key, value] of Object.entries(fields)) {
    const original = Object.hasOwn(body, key) ? body[key] : undefined;
    if (isObject(original) && isObject(value)) {
      patch[key] = mergeInputFields(original, value, combineReferenceFields);
      continue;
    }
    if (combineReferenceFields && original !== undefined) {
      if (Array.isArray(original) && Array.isArray(value)) { patch[key] = [...original, ...value]; continue; }
      throw new Error('参考图和参考视频的 JSON 映射使用了相同字段，请分别设置字段。');
    }
    patch[key] = value;
  }
  return { ...body, ...patch };
}

function encodeImageValue(image, encoding) {
  if (encoding === 'url') return image.url;
  if (encoding === 'base64') return image.buffer.toString('base64');
  return `data:${image.contentType};base64,${image.buffer.toString('base64')}`;
}

const CUSTOM_BODY_LIMIT = 64 * 1024 * 1024;

export function customMediaBody({ body, model, prompt, images, imageFormat, imageJson, videos = [], videoInput, videoJson,
  inputOverrides = [], audios = [], referenceFields = {} }) {
  const variables = { model, prompt };
  const imageValues = imageFormat ? images.map((image) => encodeImageValue(image, imageFormat)) : [];
  variables.images = referenceFields.image ? [] : imageValues;
  variables.image = referenceFields.image ? null : (imageValues[0] ?? null);
  const videoValues = videos.map(({ url }) => url);
  const videoVariables = { video: videoValues[0] ?? null, videos: videoValues, video_url: videoValues[0] ?? null, videos_url: videoValues };
  if (videoInput === 'url' && !referenceFields.video) Object.assign(variables, videoVariables);
  else if (videoInput) Object.assign(variables, { video: null, videos: [], video_url: null, videos_url: [] });
  const parsed = JSON.parse(body);
  const base = { ...fillMediaTemplate(parsed, variables, true),
    ...Object.fromEntries(inputOverrides.map(({ key, value }) => [key, value])) };
  let references;
  if (imageJson && images.length) {
    for (const [encoding, [single, array]] of imageJson.formats) {
      variables[array] = images.map((image) => encodeImageValue(image, encoding));
      variables[single] = variables[array][0];
    }
    references = fillMediaTemplate(imageJson.template, variables, true);
  }
  if (videoJson && videos.length) {
    const videoFields = fillMediaTemplate(videoJson, { ...variables, ...videoVariables }, true);
    references = references ? mergeInputFields(references, videoFields, true) : videoFields;
  }
  const merged = references ? mergeInputFields(base, references) : base;
  for (const [kind, values] of [['audio', audios], ['image', imageValues], ['video', videoInput === 'url' ? videoValues : []]]) {
    const field = referenceFields[kind];
    if (field && values.length) setReferenceField(merged, field.name, referenceValue(field, values));
  }
  const serialized = JSON.stringify(merged);
  if (Buffer.byteLength(serialized) > CUSTOM_BODY_LIMIT) throw new Error('Custom media request body exceeds 64 MiB');
  return serialized;
}

// ---- ComfyUI workflow helpers (API-format graphs only) ----
const TEMPLATE_NAME = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

export function workflowPlaceholders(text) {
  return new Set(Array.from(text.matchAll(TEMPLATE_NAME), (match) =>
    match[1] === 'negativePrompt' ? 'negative_prompt' : match[1]));
}

function collectPlaceholders(value, found) {
  if (typeof value === 'string' && value.includes('{{')) {
    for (const name of workflowPlaceholders(value)) found.add(name);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectPlaceholders(item, found);
  }
}

export function workflowInputPlaceholders(graph) {
  const found = new Set();
  for (const node of Object.values(graph || {})) {
    if (node && typeof node === 'object') collectPlaceholders(node.inputs, found);
  }
  return found;
}

function stripLineComments(text) {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index++) {
    const ch = text[index];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index++;
      out += '\n';
      continue;
    }
    out += ch;
  }
  return out;
}

function parseJsonLenient(source) {
  try { return JSON.parse(source); } catch (first) {
    const cleaned = stripLineComments(source).replace(/,\s*([}\]])/g, '$1');
    try { return JSON.parse(cleaned); } catch {
      throw new Error('工作流不是合法 JSON：' + String(first?.message ?? first));
    }
  }
}

export function parseWorkflow(text) {
  const source = String(text || '').replace(/^\uFEFF/, '');
  const parsed = parseJsonLenient(source);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('工作流必须是 ComfyUI 的 API 格式对象或 UI 格式工作流。');
  }
  if (Array.isArray(parsed.nodes) && Array.isArray(parsed.links)) return { format: 'ui', ui: parsed, warnings: [] };
  const entries = Object.entries(parsed);
  const apiStyle = entries.length > 0 && entries.every(([, node]) =>
    node && typeof node === 'object' && !Array.isArray(node) && typeof node.class_type === 'string');
  if (apiStyle) return { format: 'api', graph: parsed, warnings: [] };
  throw new Error('工作流必须是 ComfyUI 的 API 格式对象或 UI 格式工作流。');
}

export function parseMediaWorkflow(value) {
  const parsed = parseWorkflow(value);
  if (parsed.format !== 'api' || !workflowInputPlaceholders(parsed.graph).has('prompt')) {
    throw new Error('Export a ComfyUI API-format workflow and put {{prompt}} in a text input.');
  }
  return parsed.graph;
}

export { EXTENSION_MIME };
