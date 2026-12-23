/**
 * 18 个图像协议适配器的请求构造与执行。
 * 同步适配器统一通过 executeGateway 的候选输出读取；异步适配器复用同一入口的 task 候选与轮询。
 */
import {
  ASPECT_CHOICES, MAX_IMAGE_BYTES, aspectLabel, authHeaders, baseUrlOf, credentialRef, dataUrlOf, decodeImagePayload,
  errorTextOf, headerOf, headersFor, imageContentTypeOf, imageSizeOf, isOk, joinEndpoint, nearestAspect,
  readJsonResponse, readResponseBytes, resolveHttpUrl, statusOf
} from './http.js';
import { applyFields, multipartFields, promptParts, resolveFields } from './fields.js';
import {
  fieldsFor, fieldsWithDefaults, operationFieldsFor, mapQuality, protocolConstants, customWorkflowOf,
  GEMINI_25_IMAGE, IDEOGRAM_EDIT, STABILITY_SD3_MODEL, WAN_26_T2I, WAN_27_IMAGE, WAN_27_IMAGE_PRO, TOKENHUB_HY_IMAGE
} from './catalog.js';
import { IDEOGRAM_45, IDEOGRAM_46, clampPixels, detectFieldRule, parseSize, sizePolicyFor } from './rules.js';
import { DEFAULT_EMPTY_MESSAGE, PROTOCOL_OUTPUTS } from './outputs.js';
import {
  executeGateway, fetchJson, readErrorDetail, sendRequest
} from './transport.js';

const DEFAULT_SIZE = '1024x1024';
const ASPECT_CHOICES_14 = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', '1:4', '4:1', '1:8', '8:1'];
const PROTECTED_PATH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);

/* ------------------------------------------------------------ 小工具 */

function asBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  return Buffer.from(value || []);
}

function jsonHeaders(provider, adapter, extra = {}) {
  return headersFor(provider, false, { ...(adapter.headers || {}), ...extra }, adapter);
}

function multipartHeaders(provider, adapter, extra = {}) {
  return headersFor(provider, true, { ...(adapter.headers || {}), ...extra }, adapter);
}

function referenceImages(input) {
  return (input.images || []).filter((image) => image && image.buffer && image.contentType);
}

function usableImages(input) {
  return (input.images || []).filter((image) => image && ((image.buffer && (image.contentType || image.preferUrl)) || image.url));
}

function imageParts(images) {
  return (Array.isArray(images) ? images : [])
    .filter((image) => image && image.buffer && image.contentType)
    .map((image) => ({ type: 'image_url', image_url: { url: dataUrlOf(image) } }));
}

function foldedPrompt(fields, input) {
  const negative = String((input && input.negativePrompt) || '').trim();
  return promptParts(fields, { prompt: input.prompt, negative: negative || undefined }).prompt;
}

function qualityOfRaw(input) {
  const quality = String((input && input.quality) || '').trim().toLowerCase();
  return quality && quality !== 'off' && quality !== 'auto' ? quality : undefined;
}

function sizeTextOf(input) {
  const fitted = input && input.fitted;
  if (!fitted || fitted.omit || fitted.size === 'none' || fitted.size === 'auto') return '';
  if (fitted.width && fitted.height) return fitted.width + 'x' + fitted.height;
  return String(fitted.size || '');
}

function sizeOf(input) {
  const fitted = input && input.fitted;
  if (!fitted || fitted.omit || fitted.size === 'none' || fitted.size === 'auto') return null;
  if (!fitted.width || !fitted.height) return null;
  return { width: fitted.width, height: fitted.height, aspect: fitted.aspect || '', tier: fitted.tier || '' };
}

function formOf(body) {
  const form = new FormData();
  for (const [field, value] of Object.entries(body)) {
    form.append(field, typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value));
  }
  return form;
}

function endpointPath(adapter, kind, input) {
  const value = adapter.endpoints[kind];
  const path = typeof value === 'function' ? value(input || {}) : value;
  return String(path || '').replace(/\{model\}/g, encodeURIComponent(String(input?.model || '')));
}

function postJsonProfile(ctx, path, body, output, options = {}) {
  return executeGateway(ctx, {
    path, method: options.method || 'POST',
    headers: options.headers || jsonHeaders(ctx.provider, ctx.adapter, options.extraHeaders),
    body: options.rawBody !== undefined ? options.rawBody : JSON.stringify(body),
    output: output || ctx.adapter.output,
    operation: options.operation,
    note: options.note,
    waitForSuccess: options.waitForSuccess
  });
}

function postJsonPath(ctx, path, body, output, options = {}) {
  return executeGateway(ctx, {
    path, method: options.method || 'POST',
    headers: jsonHeaders(ctx.provider, ctx.adapter, options.extraHeaders),
    body: options.rawBody !== undefined ? options.rawBody : JSON.stringify(body),
    output: output || ctx.adapter.output,
    note: options.note,
    waitForSuccess: options.waitForSuccess
  });
}

/* ---------------------------------------------------------- HTTP 参数表 */

const PARAM_TABLE_ROLES = ['prompt', 'negative', 'model', 'n'];
const PARAM_VALUE_TYPES = ['text', 'number', 'boolean', 'enum', 'json'];
const MANAGED_PARAM_KEYS = ['prompt', 'negative_prompt', 'model', 'image', 'image[]', 'size', 'width', 'height', 'n'];

function isParamTableRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  if (row.node !== undefined || row.input !== undefined || row.candidates !== undefined) return false;
  return typeof row.name === 'string' && row.name.trim() !== '';
}

export function paramTableOf(provider, model) {
  const options = provider && typeof provider === 'object' ? provider.modelOptions : null;
  const entry = options && typeof options === 'object' ? options[String(model || '')] : null;
  const rows = entry && Array.isArray(entry.params) ? entry.params : [];
  return rows.filter(isParamTableRow);
}

function paramValueOf(type, raw, options) {
  const kind = PARAM_VALUE_TYPES.includes(String(type || '').toLowerCase()) ? String(type).toLowerCase() : 'text';
  if (kind === 'number') {
    if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return undefined;
    const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
    return Number.isFinite(value) ? value : undefined;
  }
  if (kind === 'boolean') {
    if (typeof raw === 'boolean') return raw;
    const text = String(raw).trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(text)) return true;
    if (['false', '0', 'no', 'off'].includes(text)) return false;
    return undefined;
  }
  if (kind === 'enum' && Array.isArray(options) && options.length) {
    return options.some((option) => String(option?.value ?? option) === String(raw)) ? String(raw) : undefined;
  }
  if (kind === 'json') {
    try { return typeof raw === 'string' ? JSON.parse(raw) : JSON.parse(JSON.stringify(raw)); }
    catch (_error) { return undefined; }
  }
  return typeof raw === 'object' ? undefined : String(raw);
}

function safeParamPath(name) {
  return /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(name)
    && !name.split('.').some((key) => PROTECTED_PATH_KEYS.has(key));
}

function conflictsAt(target, path) {
  const segments = path.split('.');
  let current = target;
  for (const key of segments) {
    if (Array.isArray(current) || current === null || typeof current !== 'object') return true;
    if (!Object.hasOwn(current, key)) return false;
    current = current[key];
  }
  return true;
}

function fieldPatch(field, value) {
  const name = String(field || 'size');
  const path = name.split('.').map((part) => part.trim()).filter(Boolean);
  if (path.some((part) => PROTECTED_PATH_KEYS.has(part))) return {};
  if (path.length <= 1) return { [name]: value };
  const root = {};
  let node = root;
  for (let index = 0; index < path.length; index += 1) {
    const key = path[index];
    if (index === path.length - 1) node[key] = value;
    else { node[key] = {}; node = node[key]; }
  }
  return root;
}

function mergeFields(target, patch) {
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      target[key] = mergeFields(Object.assign({}, target[key] || {}), value);
    } else if (value !== undefined) target[key] = value;
  }
  return target;
}

/** 把模型选项里的 HTTP 参数行按默认值/暴露覆盖写进 body；受保护路径与冲突路径跳过。 */
export function applyHttpParams(body, provider, input, {
  blocked = new Set(), protectedPaths = [], adjustable = [], strict = true
} = {}) {
  const params = input.params && typeof input.params === 'object' && !Array.isArray(input.params) ? input.params : {};
  for (const row of paramTableOf(provider, input.model)) {
    const name = row.name.trim();
    if (row.role || !safeParamPath(name) || blocked.has(name) || blocked.has(name.split('.')[0])) continue;
    const overridden = row.expose === true && Object.hasOwn(params, name) && params[name] !== null && params[name] !== undefined;
    const fallback = row.default === undefined || row.default === null ? '' : row.default;
    const raw = overridden ? params[name] : fallback;
    if (!overridden && String(raw).trim() === '') continue;
    const collision = MANAGED_PARAM_KEYS.includes(name) || protectedPaths.some((path) => path === name
      || path.startsWith(name + '.') || path.startsWith(name + '[') || name.startsWith(path + '.'));
    if (collision || (conflictsAt(body, name) && !adjustable.includes(name))) {
      if (strict && overridden) throw new Error('参数 ' + name + ' 已由模型设置或协议管理');
      continue;
    }
    const value = paramValueOf(row.type, raw, row.options);
    if (value === undefined) {
      if (strict && overridden) throw new Error('参数 ' + name + ' 的值不符合 ' + row.type + ' 定义');
      continue;
    }
    let node = body;
    const keys = name.split('.');
    for (const key of keys.slice(0, -1)) node = node[key] ||= {};
    node[keys.at(-1)] = value;
  }
  return body;
}

/* ---------------------------------------------------- 通用尺寸字段编码 */

function widthHeightFields(policy) {
  let width = String(policy.field || '') || 'width';
  let height = String(policy.second?.field || '') || 'height';
  if (height === width) height = 'height';
  if (height === width) width = 'width';
  return [width, height];
}

function secondSizeField(policy, fitted) {
  const second = policy && policy.second;
  if (!second || !second.field) return null;
  if (String(policy.style || '') === 'width-height') return null;
  const from = second.from === 'tier' ? 'tier' : 'aspect';
  let value = '';
  if (from === 'tier') value = String(fitted.tier || '');
  else {
    const aspects = Array.isArray(policy.aspects) ? policy.aspects : [];
    const fallback = aspectLabel(fitted.width || 1024, fitted.height || 1024);
    const wanted = String(fitted.aspect || '');
    value = wanted && (!aspects.length || aspects.includes(wanted)) ? wanted : fallback;
  }
  return value ? { field: String(second.field), value } : null;
}

function encodeSizePrimary(policy, fitted) {
  const field = policy.field || 'size';
  const style = policy.style || 'string';
  const tiers = policy.tierLabels === true
    ? (Array.isArray(policy.tiers) && policy.tiers.length ? policy.tiers : null)
    : null;
  if (tiers) {
    const parsed = parseSize(fitted.size);
    const isLabel = !parsed && String(fitted.size || '').trim() !== '';
    if (isLabel) return { [field]: fitted.size };
    const pixels = (fitted.width || 1024) * (fitted.height || 1024);
    for (const tier of tiers) {
      if (!tier || !tier.pixels) continue;
      if (Math.abs(pixels - tier.pixels) / tier.pixels <= 0.12) return { [field]: tier.value };
    }
    return { [field]: fitted.size };
  }
  if (style === 'width-height') {
    const [widthField, heightField] = widthHeightFields(policy);
    return { [widthField]: fitted.width, [heightField]: fitted.height };
  }
  if (style === 'aspect') {
    const aspects = policy.aspects || ['1:1'];
    if (aspects.includes(fitted.aspect)) return { [field]: fitted.aspect };
    const label = aspectLabel(fitted.width || 1024, fitted.height || 1024);
    let chosen = aspects.includes(label) ? label : null;
    if (!chosen) {
      let bestScore = Infinity;
      for (const item of aspects) {
        const parts = String(item).split(':');
        const a = Number(parts[0]);
        const b = Number(parts[1]);
        if (!a || !b) continue;
        const score = Math.abs(Math.log(a / b) - Math.log((fitted.width || 1024) / (fitted.height || 1024)));
        if (score < bestScore) { bestScore = score; chosen = item; }
      }
    }
    return { [field]: chosen || aspects[0] };
  }
  const separator = policy.separator || 'x';
  return { [field]: separator === 'x' ? fitted.size : String(fitted.size).split('x').join(separator) };
}

/** 把 fitted 尺寸编码成协议要的字段对象；不发尺寸时返回 {}。 */
export function encodeSize(policy, fitted) {
  if (!policy || !fitted || fitted.omit || fitted.size === 'none') return {};
  if (policy.control === 'prompt' || policy.stitch === true) return {};
  if (policy.control === 'none' || policy.style === 'none') return {};
  const out = encodeSizePrimary(policy, fitted);
  const second = secondSizeField(policy, fitted);
  return second ? Object.assign(out, fieldPatch(second.field, second.value)) : out;
}

function sizeParamPaths(policy) {
  if (!policy || policy.control === 'none' || policy.control === 'prompt' || policy.stitch === true) return [];
  if (policy.style === 'width-height') return widthHeightFields(policy);
  return [policy.field || 'size', policy.second?.field].filter(Boolean);
}

export function imageTemplateFor(fields, requested, multipart) {
  const hasSpec = !!fields && typeof fields === 'object' && hasOwn(fields, 'image');
  const spec = hasSpec ? fields.image : undefined;
  if (hasSpec && (spec === null || spec === false)) return null;
  const fallback = multipart ? { multipart: requested || 'image' } : { path: requested || 'image', as: 'dataUrl' };
  if (!spec || typeof spec !== 'object') return fallback;
  const declared = spec.multipart !== undefined
    ? String(spec.multipart) : (typeof spec.path === 'string' ? spec.path : '');
  if (spec.multipart !== undefined && !multipart) return fallback;
  if (multipart && spec.multipart === undefined && (declared.includes('[]') || declared === requested)) {
    return { multipart: requested || declared };
  }
  if (!requested || !declared || requested === declared) return spec;
  if (/[.[]/.test(declared)) return spec;
  return multipart ? { multipart: requested } : { path: requested, as: 'dataUrl' };
}

/* ------------------------------------------------------ 通用请求体组装 */

function fieldValues(adapter, provider, input) {
  return {
    prompt: input.prompt,
    negative: input.negativePrompt,
    model: input.model,
    n: adapter.maxN ? Math.min(input.n || 1, adapter.maxN) : undefined,
    quality: mapQuality(provider, input.model, input.quality, adapter)
  };
}

function declaredFieldsOf(adapter, provider, input, kind) {
  try { return operationFieldsFor(adapter, provider, input.model, kind) || {}; }
  catch (_error) { return {}; }
}

function composeBody(adapter, provider, input, kind) {
  const operation = adapter.operations?.[kind];
  const body = operation?.body ? structuredClone(operation.body) : {};
  const explicit = operation?.input === 'explicit';
  const fields = declaredFieldsOf(adapter, provider, input, kind);
  if (!adapter.ownBody) {
    const values = fieldValues(adapter, provider, input);
    if (operation && input.fitted && !input.fitted.omit) {
      const { size, width, height, aspect, tier } = input.fitted;
      Object.assign(values, { size, width, height, aspect: aspect || (width && height ? aspectLabel(width, height) : undefined), tier });
    }
    const folded = promptParts(fields, values);
    const written = { ...values, prompt: folded.prompt };
    applyFields(body, fields, written);
    if (!explicit) {
      for (const [key, value] of Object.entries(protocolConstants(adapter, provider, input))) {
        if (value === undefined || value === null) continue;
        if (Object.hasOwn(operation?.body || {}, key)) continue;
        body[key] = value;
      }
    }
  }
  const boundSize = Boolean(operation && operation.fields && ['size', 'width', 'height', 'aspect', 'tier'].some((key) => hasOwn(operation.fields, key)));
  const sizePolicy = explicit || boundSize ? null : sizePolicyFor(provider, input.model, adapter);
  if (sizePolicy && input.fitted) {
    for (const [key, value] of Object.entries(encodeSize(sizePolicy, input.fitted))) {
      mergeFields(body, fieldPatch(key, value));
    }
  }
  if (!adapter.ownBody) {
    const protectedPaths = Object.values(fields).flatMap((spec) => [spec?.path, spec?.numbered, spec?.multipart].filter(Boolean))
      .concat(sizeParamPaths(sizePolicy));
    applyHttpParams(body, provider, input, {
      protectedPaths,
      adjustable: ['response_format', 'watermark', 'watermark_enabled', 'output_format']
    });
  }
  return { body, fields };
}

/* ---------------------------------------------------- 通用（非自有 body） */

/** stability / dashscope-wanx（老接口）/ openai-images 等由模板组装请求的协议。 */
async function executeComposed(ctx, input) {
  const { adapter, provider } = ctx;
  const kind = input.kind;
  const { body, fields } = composeBody(adapter, provider, input, kind);
  if (kind === 'edit' && typeof adapter.editDrops === 'function') {
    for (const key of adapter.editDrops(input) || []) delete body[key];
  } else if (kind === 'edit' && Array.isArray(adapter.editDrops)) {
    for (const key of adapter.editDrops) delete body[key];
  }
  const transport = adapter.transport[kind];
  const path = endpointPath(adapter, kind, input);
  const images = kind === 'edit' ? usableImages(input) : [];
  let imageTemplate = null;
  if (kind === 'edit') {
    if (adapter.maxEditImages && images.length !== adapter.maxEditImages) {
      throw new Error('该编辑接口需要 ' + adapter.maxEditImages + ' 张参考图。');
    }
    imageTemplate = imageTemplateFor(fields, undefined, transport === 'multipart');
  }
  const headers = headersFor(provider, transport === 'multipart', adapter.headers, adapter);
  if (transport === 'multipart') {
    const form = formOf(body);
    if (kind === 'edit') {
      for (const [key, value] of Object.entries(adapter.editExtras || {})) form.append(key, String(value));
      if (images.length && imageTemplate) {
        const formTemplate = imageTemplate.multipart ? imageTemplate : { multipart: 'image' };
        const entries = multipartFields({ image: formTemplate }, { image: images }, images);
        entries.forEach((entry, index) => {
          form.append(entry.name, new Blob([entry.value], { type: entry.contentType || 'image/png' }), images[index]?.filename || 'image.png');
        });
      }
    }
    return executeGateway(ctx, {
      path, method: 'POST', headers, body: form, output: adapter.output, waitForSuccess: adapter.waitForTaskSuccess === true
    });
  }
  if (kind === 'edit' && images.length && imageTemplate) {
    if (imageTemplate.multipart) throw new Error('当前传输方式需要 JSON 或文本形式的参考图映射');
    applyFields(body, { image: imageTemplate }, { image: images });
  }
  return executeGateway(ctx, {
    path, method: 'POST', headers, body: JSON.stringify(body), output: adapter.output,
    waitForSuccess: adapter.waitForTaskSuccess === true
  });
}

/* ------------------------------------------------------------ Gemini */

async function executeGemini(ctx, input) {
  const { adapter, provider } = ctx;
  const model = String(input.model || '').replace(/^models\//, '').trim();
  if (!model) throw new Error('Gemini 模型 ID 不能为空');
  const images = referenceImages(input);
  const is25 = GEMINI_25_IMAGE.test(model);
  const referenceLimit = is25 ? 3 : 14;
  if (images.length > referenceLimit) throw new Error('Gemini 一次最多 ' + referenceLimit + ' 张参考图（该模型上限）');
  const fields = fieldsFor(adapter, provider, model);
  const body = { contents: [{ role: 'user', parts: [] }] };
  for (const image of images) {
    body.contents[0].parts.push({
      inlineData: { mimeType: image.contentType || 'image/png', data: asBuffer(image.buffer).toString('base64') }
    });
  }
  const folded = promptParts(fields, { prompt: input.prompt, negative: input.negativePrompt || undefined });
  applyFields(body, fields, { prompt: folded.prompt });
  const explicit = Boolean(input.fitted && !input.fitted.omit);
  const generationConfig = { responseModalities: ['TEXT', 'IMAGE'] };
  if (explicit) {
    const aspect = input.fitted.aspect || nearestAspect(input.fitted.width, input.fitted.height, is25 ? ASPECT_CHOICES : ASPECT_CHOICES_14);
    const imageConfig = { aspectRatio: aspect };
    if (input.fitted.tier) imageConfig.imageSize = String(input.fitted.tier);
    generationConfig.imageConfig = imageConfig;
  }
  body.generationConfig = generationConfig;
  applyHttpParams(body, provider, input, { protectedPaths: ['contents', 'generationConfig'] });
  const path = '/models/' + encodeURIComponent(model) + ':generateContent';
  return postJsonPath(ctx, path, body, adapter.output);
}

/* ------------------------------------------------------------ Recraft */

async function executeRecraft(ctx, input) {
  const { adapter, provider } = ctx;
  let prompt = String(input.prompt || '');
  if (input.negativePrompt) prompt += '\n\nAvoid: ' + String(input.negativePrompt);
  if (input.kind === 'edit') {
    const images = referenceImages(input);
    if (images.length !== 1 || !images[0]?.buffer) throw new Error('Recraft 图生图需要且只接受一张参考图。');
    const body = { model: input.model, prompt, strength: 0.5 };
    applyHttpParams(body, provider, input, { adjustable: ['strength'], protectedPaths: ['image'] });
    const form = formOf(body);
    const image = images[0];
    form.append('image', new Blob([asBuffer(image.buffer)], { type: image.contentType || 'image/png' }), image.filename || 'image.png');
    return executeGateway(ctx, {
      path: '/images/imageToImage', method: 'POST', headers: multipartHeaders(provider, adapter), body: form, output: adapter.output
    });
  }
  const body = { model: input.model, prompt, n: 1, response_format: 'url' };
  if (input.fitted && !input.fitted.omit && input.fitted.size) body.size = input.fitted.size;
  applyHttpParams(body, provider, input, { adjustable: ['response_format'], protectedPaths: ['prompt', 'model', 'size', 'n'] });
  return postJsonPath(ctx, '/images/generations', body, adapter.output);
}

/* ------------------------------------------------------------ Ideogram */

function ideogramPath(input) {
  const model = String((input && input.model) || 'ideogram-3').trim().replace(/^\/+/, '') || 'ideogram-3';
  return '/v2/image/generate/' + encodeURIComponent(model);
}

function ideogramPrompt(input, fields) {
  const prompt = String(input.prompt || '');
  const negative = input.negativePrompt;
  if (!negative || !fields || !fields.negative) return prompt;
  if (prompt.trimStart().startsWith('{')) {
    try {
      const structured = JSON.parse(prompt);
      if (typeof structured?.high_level_description === 'string') {
        structured.high_level_description += ' Avoid: ' + negative;
        return JSON.stringify(structured);
      }
    } catch (_error) { /* natural language */ }
  }
  return promptParts(fields, { prompt, negative }).prompt;
}

function fitIdeogram45Edit(fitted) {
  if (!fitted || fitted.omit) return fitted;
  const requested = fitted.requested || parseSize(fitted.size);
  if (!requested) return fitted;
  const { width, height } = clampPixels(requested.width, requested.height, 0, 2048 ** 2, 32, 256, 0, 6);
  const size = width + 'x' + height;
  const adjusted = size !== requested.text;
  return { ...fitted, width, height, size, requested, adjusted, reason: adjusted ? requested.text + ' → ' + size : '' };
}

async function executeIdeogramModern(ctx, input, model) {
  const { adapter, provider } = ctx;
  const isEdit = input.kind === 'edit';
  const is45 = IDEOGRAM_45.test(model);
  const rule = detectFieldRule(model, '', 'ideogram');
  const fields = rule?.fields || {};
  const body = { prompt: ideogramPrompt(input, fields), num_images: 1 };
  let fitted = isEdit && is45 ? fitIdeogram45Edit(input.fitted) : input.fitted;
  if (fitted !== input.fitted) input = { ...input, fitted };
  const size = fitted && !fitted.omit ? fitted.size : '';
  if (size) body.size = size;
  const quality = isEdit && is45 && input.quality === 'very_low'
    ? 'very_low' : mapQuality(provider, model, input.quality, adapter);
  if (quality) body.quality = quality;
  if (IDEOGRAM_46.test(model) && quality === 'very_low'
    && (size === 'auto_4k' || fitted?.width * fitted?.height > 2048 ** 2 || Math.max(fitted?.width || 0, fitted?.height || 0) > 4608)) {
    throw new Error('Ideogram 4.6 的 Very Low 档最高支持 2K、单边最多 4608 像素。请调低尺寸或换一个质量档。');
  }
  const protectedPaths = ['images', 'negative_prompt', 'rendering_speed', 'resolution', 'quality', 'num_images', 'async', 'webhook_url', 'prompt', 'size'];
  const path = ideogramPath(input);
  if (!isEdit) {
    applyHttpParams(body, provider, input, { protectedPaths });
    return postJsonPath(ctx, path, body, adapter.output);
  }
  const operation = { maxImages: 5, imageTypes: ['image/jpeg', 'image/png', 'image/webp'], fields: { image: { multipart: 'images' } } };
  const images = input.images || [];
  if (!images.length) throw new Error('Ideogram 编辑需要至少一张参考图。');
  if (images.length > operation.maxImages) throw new Error('此编辑接口最多接受 ' + operation.maxImages + ' 张参考图，当前 ' + images.length + ' 张。');
  for (const image of images) {
    if (!operation.imageTypes.includes(image?.contentType)) throw new Error('Ideogram 参考图只支持 JPEG、PNG 或 WebP。');
    if (image.buffer?.length > 25_000_000) throw new Error('Ideogram 单张参考图不能超过 25 MB。');
    const dimensions = imageSizeOf(image.buffer);
    if (!dimensions) throw new Error('Ideogram 无法读取参考图尺寸。');
    const { width, height } = dimensions;
    if (Math.max(width, height) > 6 * Math.min(width, height)) throw new Error('Ideogram 参考图宽高比必须在 1:6 和 6:1 之间。');
  }
  applyHttpParams(body, provider, input, { protectedPaths });
  if (input.canvasMask) delete body.size;
  const form = formOf(body);
  for (const image of images) {
    form.append('images', new Blob([asBuffer(image.buffer)], { type: image.contentType }), image.filename || 'image.png');
  }
  if (input.canvasMask) {
    form.append('mask', new Blob([asBuffer(input.canvasMask.buffer)], { type: 'image/png' }), input.canvasMask.filename || 'mask.png');
  }
  return executeGateway(ctx, {
    path, method: 'POST', headers: multipartHeaders(provider, adapter), body: form, output: adapter.output
  });
}

async function executeIdeogram(ctx, input) {
  const { adapter, provider } = ctx;
  const model = String(input.model || 'ideogram-3');
  if (IDEOGRAM_EDIT.test(model)) return executeIdeogramModern(ctx, input, model);
  if (input.kind === 'edit') throw new Error('此 Ideogram 模型的原生编辑暂未支持，可选择 Ideogram 4.5 或 4.6。');
  const fitted = input.fitted && !input.fitted.omit ? input.fitted : null;
  const speed = input.quality && input.quality !== 'off'
    ? ({ turbo: 'TURBO', default: 'DEFAULT', quality: 'QUALITY' })[String(input.quality).toLowerCase()] : '';
  const isTransparent = /ideogram-4-transparent/i.test(model);
  const is4 = !isTransparent && /ideogram-4/i.test(model);
  const fields = fieldsFor(adapter, provider, model);
  const body = applyFields({}, fields, {
    prompt: String(input.prompt || ''),
    negative: input.negativePrompt || undefined,
    n: 1
  });
  const protectedPaths = ['rendering_speed', 'resolution', 'aspect_ratio', 'output_resolution'];
  if (is4) {
    if (fitted && fitted.size) body.resolution = String(fitted.size);
    if (speed) body.rendering_speed = speed;
    applyHttpParams(body, provider, input, { protectedPaths });
    return postJsonPath(ctx, ideogramPath(input), body, adapter.output);
  }
  if (speed) body.rendering_speed = speed;
  if (fitted) {
    const aspect = fitted.aspect || nearestAspect(fitted.width, fitted.height);
    body.aspect_ratio = String(aspect).replace(':', 'x');
    if (isTransparent && fitted.tier) body.output_resolution = String(fitted.tier);
  }
  applyHttpParams(body, provider, input, { protectedPaths });
  return executeGateway(ctx, {
    path: ideogramPath(input), method: 'POST', headers: multipartHeaders(provider, adapter), body: formOf(body), output: adapter.output
  });
}

/* ------------------------------------------------------- Qwen-Image */

function qwenPromptOf(input) {
  const prompt = String(input.prompt || '');
  const negative = String(input.negativePrompt || '').trim();
  return negative ? prompt + '\n\nAvoid: ' + negative : prompt;
}

function negativeOf(input) {
  return String((input && input.negativePrompt) || '') || undefined;
}

async function executeQwenImage(ctx, input) {
  const { adapter, provider } = ctx;
  const fields = fieldsFor(adapter, provider, input.model);
  const body = { input: { messages: [{ role: 'user' }] } };
  const images = input.kind === 'edit'
    ? (input.images || []).filter((image) => image && image.buffer && image.contentType).slice(0, input.canvasImages || 3)
    : [];
  if (input.kind === 'edit') {
    if (!images.length) throw new Error('百炼 Qwen-Image 图生图需要一张参考图');
    applyFields(body, { image: fields.image }, { image: images });
  }
  applyFields(body, { prompt: fields.prompt }, { prompt: qwenPromptOf(input) });
  applyFields(body,
    input.kind === 'edit' ? { model: fields.model, n: fields.n } : { model: fields.model, n: fields.n, negative: fields.negative },
    { model: input.model, n: 1, negative: negativeOf(input) });
  if (input.kind !== 'edit') {
    const size = input.fitted && !input.fitted.omit ? input.fitted : { width: 1024, height: 1024 };
    body.parameters = Object.assign({}, body.parameters, { size: size.width + '*' + size.height });
  }
  applyHttpParams(body, provider, input, { protectedPaths: ['input', 'parameters', 'model'] });
  return postJsonPath(ctx, adapter.endpoints.generate, body, adapter.output);
}

/* ------------------------------------------------------- Wanx 多模态 */

function wanMultimodalSize(fitted, textOnly, canUse4K) {
  if (!fitted || fitted.omit || !fitted.size || ['none', 'auto'].includes(fitted.size)) return undefined;
  if (textOnly) return fitted.width + '*' + fitted.height;
  const text = String(fitted.size).toUpperCase();
  const tier = /^(1|2|4)K$/.exec(text);
  if (tier) {
    if (tier[1] === '4' && !canUse4K) throw new Error('万相 2.7 的这项操作最高支持 2K，请调低出图尺寸。');
    return text;
  }
  const pixels = fitted.width * fitted.height;
  if (!canUse4K && pixels > 2048 ** 2) throw new Error('万相 2.7 的这项操作最高支持 2K，请调低出图尺寸。');
  return fitted.width + '*' + fitted.height;
}

async function executeWanMultimodal(ctx, input) {
  const { adapter, provider } = ctx;
  const model = input.model;
  const textOnly = WAN_26_T2I.test(model);
  const fields = detectFieldRule(model, '', 'dashscope-wanx')?.fields || {};
  const images = input.kind === 'edit' ? referenceImages(input) : [];
  if (input.kind === 'edit' && !images.length) throw new Error('百炼万相图生图需要至少一张参考图');
  if (input.kind === 'edit' && images.length > 9) throw new Error('此编辑接口最多接受 9 张参考图，当前 ' + images.length + ' 张。');
  const body = { input: { messages: [{ role: 'user' }] } };
  if (images.length) applyFields(body, { image: fields.image }, { image: images });
  const values = { model: input.model, prompt: String(input.prompt || ''), negative: negativeOf(input), n: 1 };
  for (const key of Object.keys(values)) if (values[key] === undefined) delete values[key];
  applyFields(body, fields, { ...values, prompt: promptParts(fields, values).prompt });
  const size = wanMultimodalSize(input.fitted, textOnly, input.kind === 'generate' && WAN_27_IMAGE_PRO.test(input.model));
  if (size) body.parameters = Object.assign({}, body.parameters, { size });
  applyHttpParams(body, provider, input, { protectedPaths: ['input', 'parameters', 'model'] });
  return postJsonPath(ctx, adapter.endpoints.generate, body, adapter.output);
}

/* ------------------------------------------------------------ A1111 */

export const A1111_PARAMS = Object.freeze([
  { name: 'steps', type: 'number', default: '20' },
  { name: 'cfg_scale', type: 'number', default: '7' },
  { name: 'sampler_name', type: 'text', default: 'euler' },
  { name: 'scheduler', type: 'text', default: 'normal' },
  { name: 'seed', type: 'number', default: '-1' },
  { name: 'denoising_strength', type: 'number', default: '0.6' }
]);
const A1111_EDIT_ONLY = new Set(['denoising_strength']);
const A1111_RESERVED = new Set(['prompt', 'negative_prompt', 'width', 'height', 'batch_size', 'n_iter', 'init_images', 'override_settings']);

function a1111ParamRows(provider, model) {
  const rows = paramTableOf(provider, model);
  if (rows.length) return rows;
  const entry = provider?.modelOptions?.[String(model || '')];
  const expose = entry && entry.expose && typeof entry.expose === 'object' ? entry.expose : null;
  return A1111_PARAMS.map((param) => ({
    name: param.name, type: param.type, default: '', expose: expose ? expose[param.name] === true : false
  }));
}

function applyA1111Rows(body, provider, model, input, kind) {
  const table = a1111ParamRows(provider, model);
  const params = input && input.params && typeof input.params === 'object' && !Array.isArray(input.params) ? input.params : null;
  const accepted = new Set();
  for (const row of table) {
    const name = String(row.name || '').trim();
    if (!name) continue;
    const [root, child] = name.split('.').map((part) => part.trim()).filter(Boolean);
    if (A1111_RESERVED.has(root) && (root !== 'override_settings' || !child || child === 'sd_model_checkpoint')) continue;
    if (kind !== 'edit' && A1111_EDIT_ONLY.has(name)) continue;
    const fallback = String(row.default === undefined || row.default === null ? '' : row.default).trim();
    let raw = fallback;
    let present = fallback !== '';
    let overridden = false;
    if (row.expose === true && params && Object.prototype.hasOwnProperty.call(params, name)) {
      const given = params[name];
      if (given !== undefined && given !== null) { raw = given; present = true; overridden = true; }
    }
    if (!present) continue;
    const value = paramValueOf(row.type, raw, row.options);
    if (value === undefined) continue;
    mergeFields(body, fieldPatch(name, value));
    if (overridden) accepted.add(name);
  }
  const ignored = Object.keys(params || {}).filter((name) => !accepted.has(name));
  return { applied: [...accepted], ignored };
}

async function executeA1111(ctx, input) {
  const { adapter, provider } = ctx;
  const kind = input.kind;
  const body = {};
  const tuned = applyA1111Rows(body, provider, input.model, input, kind);
  const fitted = input.fitted && !input.fitted.omit ? { width: input.fitted.width, height: input.fitted.height } : {};
  Object.assign(body, {
    prompt: input.prompt,
    negative_prompt: input.negativePrompt || '',
    batch_size: 1,
    n_iter: 1,
    ...fitted
  });
  if (input.model) {
    body.override_settings = { ...(body.override_settings || {}), sd_model_checkpoint: input.model };
  }
  let endpoint = adapter.endpoints.generate;
  if (kind === 'edit') {
    const image = (input.images || [])[0];
    if (!image) throw new Error('A1111 编辑需要参考图');
    const dimensions = fitted.width && fitted.height ? fitted : (imageSizeOf(image.buffer) || {});
    body.init_images = [asBuffer(image.buffer).toString('base64')];
    if (input.canvasMask) {
      body.mask = asBuffer(input.canvasMask.buffer).toString('base64');
      body.inpainting_mask_invert = 0;
    }
    if (body.denoising_strength === undefined) body.denoising_strength = 0.6;
    if (dimensions.width) body.width = dimensions.width;
    if (dimensions.height) body.height = dimensions.height;
    endpoint = adapter.endpoints.edit;
  }
  const note = tuned.ignored.length ? '这些参数当前模型不支持或取值无效，已忽略：' + tuned.ignored.join('、') : '';
  return postJsonPath(ctx, endpoint, body, adapter.output, { note });
}

/* ------------------------------------------------------------ SwarmUI */

async function swarmSession(ctx) {
  const { adapter, provider } = ctx;
  const sent = await sendRequest(ctx, '/API/GetNewSession', {
    method: 'POST', headers: jsonHeaders(provider, adapter), body: '{}'
  });
  const payload = await readJsonResponse(sent.response, 2 * 1024 * 1024, provider, adapter);
  const session = payload && payload.session_id;
  if (!session) throw new Error('SwarmUI 没有返回 session_id');
  return String(session);
}

async function executeSwarm(ctx, input) {
  const { adapter, provider } = ctx;
  if (input.kind === 'edit') throw new Error('SwarmUI 原生编辑暂未支持；请改用支持 /images/edits 的兼容网关');
  const session = await swarmSession(ctx);
  const body = {
    session_id: session, images: 1, prompt: input.prompt, negativeprompt: input.negativePrompt || '',
    model: input.model, cfgscale: 7, steps: 20, seed: -1
  };
  if (input.fitted && !input.fitted.omit) {
    body.width = input.fitted.width;
    body.height = input.fitted.height;
  }
  applyHttpParams(body, provider, input, { adjustable: ['cfgscale', 'steps', 'seed'], protectedPaths: ['session_id', 'prompt', 'negativeprompt', 'model', 'images'] });
  return postJsonPath(ctx, '/API/GenerateText2Image', body, adapter.output);
}

/* ------------------------------------------------------------ BFL / fal */

async function executeBfl(ctx, input) {
  const { adapter, provider } = ctx;
  const model = String(input.model || '');
  const fields = fieldsFor(adapter, provider, model);
  const images = usableImages(input);
  const values = { prompt: String(input.prompt || ''), negative: negativeOf(input), model, n: 1 };
  for (const key of Object.keys(values)) if (values[key] === undefined) delete values[key];
  const body = applyFields({}, fields, { ...values, prompt: promptParts(fields, values).prompt });
  const size = sizeOf(input) || { width: 1024, height: 1024 };
  if (/^flux-3/i.test(model)) {
    body.aspect_ratio = size.aspect || nearestAspect(size.width, size.height);
    if (size.tier) body.resolution = String(size.tier);
    if (images.length) applyFields(body, fields, { image: images.slice(0, 10) });
  } else if (/kontext|ultra/i.test(model)) {
    body.aspect_ratio = nearestAspect(size.width, size.height);
    body.output_format = 'png';
    if (images.length) applyFields(body, fields, { image: images.slice(0, 4) });
  } else {
    body.width = size.width;
    body.height = size.height;
    body.output_format = 'png';
    if (input.seed !== undefined && input.seed !== null && input.seed !== '') body.seed = input.seed;
    if (images.length) applyFields(body, fields, { image: images.slice(0, 8) });
  }
  applyHttpParams(body, provider, input, {
    protectedPaths: ['prompt', 'width', 'height', 'aspect_ratio', 'resolution', 'output_format', 'input_image', 'images']
  });
  const path = '/' + model.replace(/^\/+/, '');
  return postJsonPath(ctx, path, body, adapter.output, { waitForSuccess: true });
}

const FAL_FLUX_2_PRO = 'fal-ai/flux-2-pro';
const FAL_KONTEXT_PRO = 'fal-ai/flux-pro/kontext';
const FAL_KONTEXT_ASPECTS = ['21:9', '16:9', '4:3', '3:2', '1:1', '2:3', '3:4', '9:16', '9:21'];
const FAL_IMAGE_SINGLE = { path: 'image_url', as: 'dataUrl' };
const FAL_IMAGE_MULTI = { path: 'image_urls[]', as: 'dataUrl' };

function falRoute(input, imageCount) {
  const model = String(input.model || '').trim().replace(/^\/+/, '');
  if (model === FAL_FLUX_2_PRO || model === FAL_FLUX_2_PRO + '/edit') {
    return { path: '/' + FAL_FLUX_2_PRO + (imageCount ? '/edit' : ''), image: FAL_IMAGE_MULTI, sendsImageCount: false };
  }
  if ([FAL_KONTEXT_PRO, FAL_KONTEXT_PRO + '/text-to-image', FAL_KONTEXT_PRO + '/multi'].includes(model)) {
    const multi = imageCount > 1 || model.endsWith('/multi');
    const suffix = imageCount === 0 ? '/text-to-image' : multi ? '/multi' : '';
    return { path: '/' + FAL_KONTEXT_PRO + suffix, image: multi ? FAL_IMAGE_MULTI : FAL_IMAGE_SINGLE, aspects: FAL_KONTEXT_ASPECTS };
  }
  return { path: '/' + model, image: imageCount > 1 ? FAL_IMAGE_MULTI : FAL_IMAGE_SINGLE };
}

async function executeFal(ctx, input) {
  const { adapter, provider } = ctx;
  const fields = fieldsFor(adapter, provider, String(input.model || ''));
  const images = usableImages(input);
  const route = falRoute(input, images.length);
  const values = { prompt: String(input.prompt || ''), negative: negativeOf(input), model: String(input.model || ''), n: 1 };
  for (const key of Object.keys(values)) if (values[key] === undefined) delete values[key];
  if (route.sendsImageCount === false) delete values.n;
  const body = applyFields({}, fields, { ...values, prompt: promptParts(fields, values).prompt });
  body.output_format = 'jpeg';
  const size = sizeOf(input);
  if (size && route.aspects) body.aspect_ratio = nearestAspect(size.width, size.height, route.aspects);
  else if (size) body.image_size = { width: size.width, height: size.height };
  if (images.length) {
    const declared = fields.image;
    const template = declared && typeof declared === 'object' ? declared : route.image;
    applyFields(body, { image: template }, { image: images });
  }
  applyHttpParams(body, provider, input, {
    protectedPaths: ['prompt', 'image_url', 'image_urls', 'image_size', 'aspect_ratio', 'output_format']
  });
  return postJsonPath(ctx, route.path, body, adapter.output, { waitForSuccess: true });
}

/* ------------------------------------------------------------ Replicate */

const schemaCache = new Map();
const schemaInflight = new Map();
const SCHEMA_TTL = 10 * 60 * 1000;
const SCHEMA_CACHE_LIMIT = 100;

export function resetAsyncSchemaCache() {
  schemaCache.clear();
  schemaInflight.clear();
}

function replicateName(model) {
  return String(model || '').trim().replace(/^\/+/, '');
}

async function inputSchemaOf(ctx, provider, model) {
  const name = replicateName(model);
  if (!name.includes('/')) return null;
  const key = baseUrlOf(provider) + '|' + name + '|' + credentialRef(provider, ctx.adapter);
  const cached = schemaCache.get(key);
  if (cached && Date.now() - cached.at < SCHEMA_TTL) return cached.value;
  const pending = schemaInflight.get(key);
  if (pending) return pending;
  const adapter = ctx.adapter;
  const task = (async () => {
    try {
      const sent = await sendRequest(ctx, '/models/' + name, { method: 'GET', headers: jsonHeaders(provider, adapter) });
      const payload = await readJsonResponse(sent.response, 5 * 1024 * 1024, provider, adapter);
      const properties = payload?.latest_version?.openapi_schema?.components?.schemas?.Input?.properties || null;
      if (!properties) return null;
      if (schemaCache.size >= SCHEMA_CACHE_LIMIT) {
        const oldest = schemaCache.keys().next().value;
        if (oldest) schemaCache.delete(oldest);
      }
      schemaCache.set(key, { at: Date.now(), value: properties });
      return properties;
    } catch (_error) { return null; }
  })();
  let tracked;
  tracked = task.finally(() => { if (schemaInflight.get(key) === tracked) schemaInflight.delete(key); });
  schemaInflight.set(key, tracked);
  return tracked;
}

const SCALAR_IMAGE_FIELDS = ['input_image', 'image', 'image_url'];
const ARRAY_IMAGE_FIELDS = ['images', 'image_urls'];

function isImageStringSpec(spec) {
  return !!spec && (spec.type === 'string' || spec.format === 'uri');
}

function imageFieldOf(properties) {
  if (!properties) return null;
  for (const name of SCALAR_IMAGE_FIELDS) {
    if (isImageStringSpec(properties[name])) return { name, array: false };
  }
  for (const name of ARRAY_IMAGE_FIELDS) {
    const spec = properties[name];
    if (!spec) continue;
    if (spec.type === 'array') return { name, array: true };
    if (isImageStringSpec(spec)) return { name, array: false };
  }
  return null;
}

function sizeFieldsOf(properties, size) {
  if (!properties || !size) return null;
  const numeric = (spec) => !!spec && (spec.type === 'integer' || spec.type === 'number');
  if (numeric(properties.width) && numeric(properties.height)) return { width: size.width, height: size.height };
  if (properties.aspect_ratio) {
    const allowed = Array.isArray(properties.aspect_ratio.enum) ? properties.aspect_ratio.enum : undefined;
    return { aspect_ratio: nearestAspect(size.width, size.height, allowed) };
  }
  return null;
}

function referenceUrlFor(image) {
  if (image?.url && (image.preferUrl || !image.buffer)) return image.url;
  return dataUrlOf(image);
}

async function executeReplicate(ctx, input) {
  const { adapter, provider } = ctx;
  const images = usableImages(input);
  const properties = await inputSchemaOf(ctx, provider, input.model);
  const fields = fieldsFor(adapter, provider, String(input.model || ''));
  const notes = [];
  const values = { prompt: String(input.prompt || ''), negative: negativeOf(input), model: input.model, n: 1 };
  for (const key of Object.keys(values)) if (values[key] === undefined) delete values[key];
  const body = applyFields({}, fields, { ...values, prompt: promptParts(fields, values).prompt });
  const payload = body.input && typeof body.input === 'object' && !Array.isArray(body.input) ? body.input : (body.input = {});
  if (images.length) {
    const field = imageFieldOf(properties);
    if (!field) notes.push('未识别模型输入字段，已省略参考图');
    else if (field.array) payload[field.name] = images.map(referenceUrlFor);
    else {
      payload[field.name] = referenceUrlFor(images[0]);
      if (images.length > 1) notes.push('该模型只接受一张参考图，已只用第一张');
    }
  }
  const size = sizeOf(input);
  if (size) {
    const sizeFields = sizeFieldsOf(properties, size);
    if (sizeFields) Object.assign(payload, sizeFields);
    else notes.push('未识别模型的尺寸字段，已省略尺寸；要锁定尺寸请开启严格模式');
  }
  applyHttpParams(body, provider, input, { protectedPaths: ['input', 'prompt'] });
  const built = { note: notes.join('；') };
  const result = await postJsonPath(ctx, '/models/' + replicateName(input.model) + '/predictions', body, adapter.output, {
    note: built.note, waitForSuccess: true
  });
  return result;
}

/* ------------------------------------------------------------ ModelScope */

function modelscopeRoot(provider) {
  return baseUrlOf(provider).replace(/\/v1$/i, '');
}

async function executeModelScope(ctx, input) {
  const { adapter, provider } = ctx;
  const fields = fieldsFor(adapter, provider, String(input.model || ''));
  const values = { prompt: String(input.prompt || ''), negative: negativeOf(input), model: input.model, n: 1 };
  for (const key of Object.keys(values)) if (values[key] === undefined) delete values[key];
  const body = applyFields({}, fields, { ...values, prompt: promptParts(fields, values).prompt });
  const size = sizeOf(input);
  if (size) body.size = size.width + 'x' + size.height;
  const images = usableImages(input);
  if (images.length) applyFields(body, fields, { image: images.slice(0, 10) });
  applyHttpParams(body, provider, input, { protectedPaths: ['prompt', 'negative_prompt', 'model', 'size', 'image_url'] });
  const path = modelscopeRoot(provider) + '/v1/images/generations';
  return postJsonPath(ctx, path, body, adapter.output, { waitForSuccess: true });
}

/* ------------------------------------------------ OpenAI Responses / Chat */

const TOKENHUB_HY_PATH = '/wand/hunyuan-image/v35-generation';
const RESPONSES_FIELDS = {
  prompt: null, negative: { appendToPrompt: '\n\nAvoid: ' }, model: { path: 'tools[0].model' },
  n: null, image: null, quality: { path: 'tools[0].quality' }
};
const CHAT_FIELDS = {
  prompt: null, negative: { appendToPrompt: '\n\nAvoid: ' }, model: { path: 'model' },
  n: null, image: null, quality: null
};
const OPENROUTER_FIELDS = {
  prompt: { path: 'prompt' }, negative: { appendToPrompt: '\n\nAvoid: ' },
  model: { path: 'model' }, n: { path: 'n' }, image: null, quality: null
};

async function executeResponses(ctx, input) {
  const { adapter, provider } = ctx;
  const hostModel = String((provider && provider.hostModel) || 'gpt-5.2').trim();
  const fields = fieldsWithDefaults(RESPONSES_FIELDS, provider, input.model);
  const tool = { type: 'image_generation', output_format: 'png' };
  const body = { model: hostModel, tools: [tool], tool_choice: { type: 'image_generation' } };
  applyFields(body, { model: fields.model, quality: fields.quality }, {
    model: String(input.model || '').trim(), quality: qualityOfRaw(input)
  });
  const size = sizeTextOf(input);
  if (size) tool.size = size;
  const prompt = foldedPrompt(fields, input);
  const images = referenceImages(input);
  body.input = (input.kind === 'edit' || images.length)
    ? [{
        role: 'user',
        content: [{ type: 'input_text', text: prompt }].concat(images.map((image) => ({
          type: 'input_image', image_url: dataUrlOf(image), detail: 'auto'
        })))
      }]
    : prompt;
  applyHttpParams(body, provider, input, { protectedPaths: ['input', 'tools', 'tool_choice', 'model'] });
  return postJsonPath(ctx, '/responses', body, adapter.output);
}

async function executeOpenRouter(ctx, input) {
  const { adapter, provider } = ctx;
  const fields = resolveFields({ override: fieldsFor(adapter, provider, input.model), preset: OPENROUTER_FIELDS });
  const values = {
    prompt: input.prompt, model: input.model, n: 1,
    negative: String((input && input.negativePrompt) || '').trim() || undefined
  };
  const folded = promptParts(fields, values);
  const body = applyFields({}, fields, Object.assign({}, values, { prompt: folded.prompt }));
  body.output_format = 'png';
  if (input.fitted && !input.fitted.omit && input.fitted.width && input.fitted.height) {
    body.aspect_ratio = input.fitted.aspect || nearestAspect(input.fitted.width, input.fitted.height);
    if (input.fitted.tier) body.resolution = String(input.fitted.tier);
  }
  const references = imageParts(input.images);
  if (references.length) body.input_references = references;
  applyHttpParams(body, provider, input, {
    protectedPaths: ['prompt', 'model', 'n', 'aspect_ratio', 'resolution', 'input_references']
  });
  return postJsonPath(ctx, '/images', body, adapter.output);
}

async function executeTokenhub(ctx, input) {
  const { adapter, provider } = ctx;
  const model = input.model;
  if (!TOKENHUB_HY_IMAGE.test(model)) throw new Error('此 TokenHub 协议仅支持混元 Hy-Image-3.5-preview 系列。');
  const fields = fieldsWithDefaults(CHAT_FIELDS, provider, model);
  const images = input.kind === 'edit' ? referenceImages(input) : [];
  if (input.kind === 'edit' && !images.length) throw new Error('混元图生图需要至少一张参考图。');
  if (images.length > 20 || images.some((image) => asBuffer(image.buffer).length > 20 * 1024 * 1024)) {
    throw new Error('混元图生图最多接受 20 张参考图，每张不超过 20 MB。');
  }
  const content = [{ type: 'text', text: foldedPrompt(fields, input) }, ...imageParts(images)];
  const body = { messages: [{ role: 'user', content }] };
  applyFields(body, { model: fields.model }, { model });
  const size = sizeTextOf(input);
  if (size) body.size = size;
  applyHttpParams(body, provider, input, { protectedPaths: ['model', 'messages', 'size'] });
  return postJsonPath(ctx, TOKENHUB_HY_PATH, body, adapter.output);
}

async function executeChat(ctx, input) {
  const { adapter, provider } = ctx;
  const fields = fieldsWithDefaults(CHAT_FIELDS, provider, input.model);
  const body = { modalities: ['image', 'text'] };
  applyFields(body, { model: fields.model }, { model: input.model });
  const parts = [{ type: 'text', text: foldedPrompt(fields, input) }].concat(imageParts(input.images));
  body.messages = [{ role: 'user', content: parts.length === 1 ? parts[0].text : parts }];
  applyHttpParams(body, provider, input, { protectedPaths: ['model', 'messages', 'modalities'] });
  return postJsonPath(ctx, '/chat/completions', body, adapter.output);
}

/* ------------------------------------------------------------ ComfyUI */

const objectInfoCache = new Map();
const OBJECT_INFO_TTL = 5 * 60 * 1000;

export function resetComfyObjectInfoCache() { objectInfoCache.clear(); }

async function comfyObjectInfo(ctx) {
  const key = baseUrlOf(ctx.provider) + '|' + credentialRef(ctx.provider, ctx.adapter);
  const hit = objectInfoCache.get(key);
  if (hit && Date.now() - hit.at < OBJECT_INFO_TTL) return hit.data;
  const sent = await sendRequest(ctx, '/object_info', { method: 'GET', headers: jsonHeaders(ctx.provider, ctx.adapter) });
  const payload = await readJsonResponse(sent.response, 24 * 1024 * 1024, ctx.provider, ctx.adapter);
  if (objectInfoCache.size >= 30) objectInfoCache.delete(objectInfoCache.keys().next().value);
  objectInfoCache.set(key, { at: Date.now(), data: payload });
  return payload;
}

function comfyOptions(info, nodeClass, field) {
  const spec = info?.[nodeClass]?.input?.required?.[field] || info?.[nodeClass]?.input?.optional?.[field];
  const values = Array.isArray(spec) ? spec[0] : null;
  return Array.isArray(values) ? values.map((item) => String(item)) : [];
}

async function comfyUploadImage(ctx, image) {
  const { adapter, provider } = ctx;
  const form = new FormData();
  form.append('image', new Blob([asBuffer(image.buffer)], { type: image.contentType || 'image/png' }), image.filename || 'reference.png');
  const sent = await sendRequest(ctx, '/upload/image', {
    method: 'POST', headers: multipartHeaders(provider, adapter), body: form
  });
  const payload = await readJsonResponse(sent.response, 2 * 1024 * 1024, provider, adapter);
  const name = payload && payload.name;
  if (!name) throw new Error('ComfyUI 上传参考图失败');
  return (payload.subfolder ? String(payload.subfolder) + '/' : '') + String(name);
}

function comfyCheckpointWorkflow({ kind, input, model, width, height, seed, imageName }) {
  const workflow = {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } },
    '2': { class_type: 'CLIPTextEncode', inputs: { text: input.prompt, clip: ['1', 1] } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: (input && input.negativePrompt) || '', clip: ['1', 1] } }
  };
  if (kind === 'edit') {
    workflow['4'] = { class_type: 'LoadImage', inputs: { image: imageName } };
    workflow['5'] = { class_type: 'VAEEncode', inputs: { pixels: ['4', 0], vae: ['1', 2] } };
    workflow['6'] = {
      class_type: 'KSampler',
      inputs: {
        seed, steps: 20, cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 0.6,
        model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['5', 0]
      }
    };
    workflow['7'] = { class_type: 'VAEDecode', inputs: { samples: ['6', 0], vae: ['1', 2] } };
    workflow['8'] = { class_type: 'SaveImage', inputs: { filename_prefix: 'dsh-multimodal-image', images: ['7', 0] } };
    return workflow;
  }
  workflow['4'] = { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } };
  workflow['5'] = {
    class_type: 'KSampler',
    inputs: {
      seed, steps: 20, cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 1,
      model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0]
    }
  };
  workflow['6'] = { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } };
  workflow['7'] = { class_type: 'SaveImage', inputs: { filename_prefix: 'dsh-multimodal-image', images: ['6', 0] } };
  return workflow;
}

function comfyFluxAssets(info, model) {
  if (!/flux[._\-\s]?2/i.test(String(model || ''))) {
    throw new Error('ComfyUI 内置工作流只支持 FLUX.2 系列（diffusion_models）；其它架构请使用自定义 API 工作流。');
  }
  const clips = comfyOptions(info, 'CLIPLoader', 'clip_name');
  const vaes = comfyOptions(info, 'VAELoader', 'vae_name');
  const clip = clips.find((name) => /qwen[._\-\s]?3[._\-\s]?4b/i.test(name))
    || clips.find((name) => /qwen/i.test(name) && !/qwen3?[._\-\s]?5|9b/i.test(name))
    || (clips.length === 1 ? clips[0] : null);
  const vae = vaes.find((name) => /flux[._\-\s]?2/i.test(name) && !/_small/i.test(name))
    || (vaes.length === 1 ? vaes[0] : null);
  if (!clip) throw new Error('ComfyUI 里找不到 FLUX.2 的文本编码器（models/text_encoders/qwen_3_4b.safetensors）。');
  if (!vae) throw new Error('ComfyUI 里找不到 FLUX.2 的 VAE（models/vae/flux2-vae.safetensors）。');
  return { clip, vae };
}

async function comfyFluxWorkflow(ctx, input, model, width, height, seed, info) {
  const assets = comfyFluxAssets(info, model);
  const workflow = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: model, weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: assets.clip, type: 'flux2', device: 'default' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: assets.vae } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: input.prompt, clip: ['2', 0] } },
    '5': { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['4', 0] } },
    '6': { class_type: 'EmptyFlux2LatentImage', inputs: { width, height, batch_size: 1 } },
    '7': { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
    '8': { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    '9': { class_type: 'Flux2Scheduler', inputs: { steps: 4, width, height } },
    '12': { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
    '13': { class_type: 'SaveImage', inputs: { filename_prefix: 'dsh-multimodal-image', images: ['12', 0] } }
  };
  if (input.kind === 'edit') {
    const reference = (input.images || [])[0];
    if (!reference || !reference.buffer) throw new Error('ComfyUI 编辑需要一张参考图');
    const imageName = await comfyUploadImage(ctx, reference);
    workflow['20'] = { class_type: 'LoadImage', inputs: { image: imageName } };
    workflow['21'] = {
      class_type: 'ImageScaleToTotalPixels',
      inputs: { image: ['20', 0], upscale_method: 'nearest-exact', megapixels: 1.0, resolution_steps: 1 }
    };
    workflow['22'] = { class_type: 'VAEEncode', inputs: { pixels: ['21', 0], vae: ['3', 0] } };
    workflow['23'] = { class_type: 'ReferenceLatent', inputs: { conditioning: ['4', 0], latent: ['22', 0] } };
    workflow['24'] = { class_type: 'ReferenceLatent', inputs: { conditioning: ['5', 0], latent: ['22', 0] } };
    workflow['10'] = { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive: ['23', 0], negative: ['24', 0], cfg: 1 } };
  } else {
    workflow['10'] = { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive: ['4', 0], negative: ['5', 0], cfg: 1 } };
  }
  workflow['11'] = {
    class_type: 'SamplerCustomAdvanced',
    inputs: { noise: ['7', 0], guider: ['10', 0], sampler: ['8', 0], sigmas: ['9', 0], latent_image: ['6', 0] }
  };
  return workflow;
}

function fillWorkflowPlaceholders(graph, values) {
  const exact = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/;
  const any = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
  const visit = (node) => {
    if (typeof node === 'string') {
      const match = exact.exec(node);
      if (match) {
        const value = values[match[1]];
        return value === undefined ? '' : value;
      }
      return node.replace(any, (_all, key) => {
        const value = values[key];
        return value === undefined ? '' : String(value);
      });
    }
    if (Array.isArray(node)) return node.map(visit);
    if (node && typeof node === 'object') {
      const out = {};
      for (const [key, value] of Object.entries(node)) out[key] = visit(value);
      return out;
    }
    return node;
  };
  return visit(graph);
}

async function comfyCustomGraph(ctx, input, raw, seed) {
  const { provider } = ctx;
  let parsed;
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw); } catch (_error) { throw new Error('ComfyUI 工作流不是有效的 JSON'); }
  } else parsed = structuredClone(raw);
  if (parsed && Array.isArray(parsed.nodes)) throw new Error('暂不支持 ComfyUI UI 格式工作流，请在 ComfyUI 中导出 API 格式 JSON。');
  if (parsed && parsed.prompt && typeof parsed.prompt === 'object') parsed = parsed.prompt;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('ComfyUI 工作流必须是 API 格式的对象');
  const graph = parsed;
  const entry = provider?.modelOptions?.[String(input.model || '')] || {};
  const mapping = entry.mapping && typeof entry.mapping === 'object' ? entry.mapping : {};
  const explicit = input.fitted && !input.fitted.omit ? { width: input.fitted.width, height: input.fitted.height } : {};
  const width = explicit.width ?? 1024;
  const height = explicit.height ?? 1024;
  const values = {
    prompt: input.prompt || '',
    negative_prompt: input.negativePrompt || '',
    negativePrompt: input.negativePrompt || '',
    width, height, seed, model: input.model,
    quality: mapQuality(provider, input.model, input.quality, ctx.adapter)
  };
  const rawText = typeof raw === 'string' ? raw : JSON.stringify(raw);
  const hasImagePlaceholder = /\{\{\s*image\s*\}\}/.test(rawText);
  const images = input.kind === 'edit' ? referenceImages(input) : [];
  if (input.kind === 'edit') {
    if (!images.length) throw new Error('ComfyUI 编辑需要一张参考图');
    if (!hasImagePlaceholder && !(mapping.image && mapping.image.node && mapping.image.input)) {
      throw new Error('该 ComfyUI 工作流不支持图生图：找不到可用的参考图输入。请将参考图输入设为 {{image}} 或配置 mapping.image。');
    }
    let index = 0;
    for (const image of images) {
      const uploaded = await comfyUploadImage(ctx, image);
      values[index === 0 ? 'image' : 'image_' + (index + 1)] = uploaded;
      index += 1;
    }
    values.image = values.image || '';
  }
  let out = fillWorkflowPlaceholders(graph, values);
  for (const [role, target] of Object.entries(mapping)) {
    if (!target || typeof target !== 'object') continue;
    const value = values[role];
    if (value === undefined) continue;
    if (target.node && target.input && out[String(target.node)]?.inputs) {
      out[String(target.node)].inputs[target.input] = value;
    }
  }
  const declared = (Array.isArray(entry.params) ? entry.params : [])
    .filter((param) => param && param.node && param.input);
  const overrides = input.params && typeof input.params === 'object' ? input.params : null;
  const ignored = [];
  if (overrides) {
    for (const [name, rawValue] of Object.entries(overrides)) {
      const param = declared.find((item) => item.name === name);
      const exposed = param && (param.expose === true || entry.expose?.[name] === true);
      if (!param || !exposed) { ignored.push(name); continue; }
      const target = out[String(param.node)]?.inputs;
      if (!target) { ignored.push(name); continue; }
      const value = param.type ? paramValueOf(param.type, rawValue, param.options) : rawValue;
      if (value === undefined) { ignored.push(name); continue; }
      target[param.input] = value;
    }
  }
  return { graph: out, note: ignored.length ? '这些参数当前模型不支持或取值无效，已忽略：' + ignored.join('、') : '' };
}

async function executeComfy(ctx, input) {
  const { adapter, provider } = ctx;
  const explicit = Boolean(input.fitted && !input.fitted.omit);
  const width = explicit ? input.fitted.width : undefined;
  const height = explicit ? input.fitted.height : undefined;
  const builtinWidth = explicit ? width : 1024;
  const builtinHeight = explicit ? height : 1024;
  const seed = Math.floor(Math.random() * 2147483647);
  const model = input.model;
  let graph;
  let note = '';
  const custom = customWorkflowOf(provider, model);
  if (custom) {
    const built = await comfyCustomGraph(ctx, input, custom, seed);
    graph = built.graph;
    note = built.note;
  } else if (input.kind === 'edit' && (input.images || []).length !== 1) {
    throw new Error('ComfyUI 编辑需要一张参考图');
  } else {
    const info = await comfyObjectInfo(ctx);
    const diffusionModels = comfyOptions(info, 'UNETLoader', 'unet_name');
    if (diffusionModels.includes(model)) {
      if (/moss/i.test(model)) throw new Error('ComfyUI 内置的 MOSS-Image 工作流暂未支持，请使用自定义 API 工作流。');
      graph = await comfyFluxWorkflow(ctx, input, model, builtinWidth, builtinHeight, seed, info);
    } else {
      let imageName = null;
      if (input.kind === 'edit') {
        const reference = (input.images || [])[0];
        if (!reference || !reference.buffer) throw new Error('ComfyUI 编辑需要一张参考图');
        imageName = await comfyUploadImage(ctx, reference);
      }
      graph = comfyCheckpointWorkflow({ kind: input.kind, input, model, width: builtinWidth, height: builtinHeight, seed, imageName });
    }
  }
  const body = { prompt: graph, client_id: 'dsh-multimodal-support' };
  return postJsonPath(ctx, '/prompt', body, adapter.output, { note, waitForSuccess: true });
}

/* ---------------------------------------------------------- 自定义操作 */

function buildCustomRequest(ctx, input) {
  const { adapter, provider } = ctx;
  const kind = input.kind;
  const operation = adapter.operations?.[kind];
  if (!operation) throw new Error('该自定义操作没有配置 ' + kind + ' 端点');
  const { body, fields } = composeBody(adapter, provider, input, kind);
  const transport = operation.transport;
  let path = adapter.endpoints[kind];
  if (!path) throw new Error('自定义操作缺少 ' + kind + ' 路径');
  path = String(path).replace(/\{model\}/g, encodeURIComponent(String(input.model || '')));
  const headers = headersFor(provider, transport !== 'json', operation.headers, adapter);
  const images = kind === 'edit' ? usableImages(input) : [];
  if (kind === 'edit' && operation.maxImages && images.length > operation.maxImages) {
    throw new Error('此编辑接口最多接受 ' + operation.maxImages + ' 张参考图，当前 ' + images.length + ' 张。');
  }
  if (kind === 'edit' && operation.imageTypes && images.some((image) => !operation.imageTypes.includes(image?.contentType))) {
    throw new Error('此编辑接口只支持这些参考图格式：' + operation.imageTypes.join('、') + '。');
  }
  let imageTemplate = null;
  if (kind === 'edit') {
    const ownImage = Object.prototype.hasOwnProperty.call(operation.fields || {}, 'image');
    if (ownImage) imageTemplate = fields.image;
    else if (operation.input !== 'explicit') imageTemplate = imageTemplateFor(fields, undefined, transport === 'multipart');
  }
  if (transport === 'multipart') {
    const form = formOf(body);
    const { image: _unused, ...mappings } = fields;
    const inputs = { ...fieldValues(adapter, provider, input) };
    if (input.fitted && !input.fitted.omit) {
      const { width, height } = input.fitted;
      Object.assign(inputs, input.fitted, { aspect: input.fitted.aspect || (width && height ? aspectLabel(width, height) : undefined) });
    }
    inputs.prompt = promptParts(fields, inputs).prompt;
    const imageFields = imageTemplate && typeof imageTemplate === 'object' ? { image: imageTemplate } : {};
    const effectiveImageFields = kind === 'edit' && images.length && imageTemplate && !imageTemplate.multipart
      ? { image: { multipart: 'image' } } : imageFields;
    const entries = multipartFields({ ...mappings, ...effectiveImageFields }, inputs, kind === 'edit' ? images : []);
    let imageIndex = 0;
    for (const entry of entries) {
      if (entry.contentType) {
        const image = images[imageIndex++] || {};
        form.append(entry.name, new Blob([entry.value], { type: entry.contentType }), image.filename || 'image.png');
      } else form.append(entry.name, entry.value);
    }
    return { path, method: operation.method || 'POST', headers, body: form, output: operation.output, operation };
  }
  if (kind === 'edit' && images.length && imageTemplate) {
    if (imageTemplate.multipart) throw new Error('当前传输方式需要 JSON 或文本形式的参考图映射');
    applyFields(body, { image: imageTemplate }, { image: images });
  }
  if (transport === 'json') {
    const built = { path, method: operation.method || 'POST', headers, body: JSON.stringify(body), output: operation.output, operation };
    if (operation.method === 'GET') { built.method = 'GET'; delete built.body; }
    return built;
  }
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(body)) {
    if (value === undefined || value === null) continue;
    params.append(name, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  if (transport === 'query') {
    const url = new URL(joinEndpoint(baseUrlOf(provider), path));
    for (const [name, value] of params) url.searchParams.set(name, value);
    return { path: url.href, method: operation.method || 'GET', headers, body: undefined, output: operation.output, operation };
  }
  headers['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
  return { path, method: operation.method || 'POST', headers, body: params.toString(), output: operation.output, operation };
}

async function executeCustom(ctx, input) {
  const operation = ctx.adapter.operations?.[input.kind];
  const built = buildCustomRequest(ctx, input);
  if (operation?.input === 'explicit' && built.output === ctx.adapter.output) built.waitForSuccess = false;
  return executeGateway(ctx, built);
}

/* ------------------------------------------------------------ 分发入口 */

export async function executeAdapter(runtime, provider, input, ctx) {
  const call = { ...ctx, adapter: runtime, provider };
  switch (runtime.id) {
    case 'google-gemini': return executeGemini(call, input);
    case 'recraft': return executeRecraft(call, input);
    case 'ideogram': return executeIdeogram(call, input);
    case 'stability': return executeComposed(call, input);
    case 'dashscope-qwen-image': return executeQwenImage(call, input);
    case 'dashscope-wanx':
      return runtime.variant === 'wan-multimodal' ? executeWanMultimodal(call, input) : executeComposed(call, input);
    case 'a1111': return executeA1111(call, input);
    case 'comfyui': return executeComfy(call, input);
    case 'swarmui': return executeSwarm(call, input);
    case 'bfl': return executeBfl(call, input);
    case 'fal': return executeFal(call, input);
    case 'replicate': return executeReplicate(call, input);
    case 'modelscope': return executeModelScope(call, input);
    case 'openai-responses': return executeResponses(call, input);
    case 'openrouter-images': return executeOpenRouter(call, input);
    case 'tokenhub-hy-image': return executeTokenhub(call, input);
    case 'openai-chat': return executeChat(call, input);
    case 'openai-images': return executeComposed(call, input);
    case 'custom': return executeCustom(call, input);
    default: throw new Error('暂不支持该生图协议：' + runtime.id);
  }
}
