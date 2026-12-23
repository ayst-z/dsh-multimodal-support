/**
 * 图像协议适配公共入口（host 侧）。
 *
 * 导出契约：
 *   IMAGE_ADAPTER_IDS                 18 个内置图像协议 id（按稳定顺序）
 *   listImageAdapters()               [{ id, label, async, edit }]
 *   resolveImageAdapterId(provider, model?)  解析生效协议 id（含 custom）
 *   imageModelCaps(provider, model)   { adapterId, label, canEdit, sizeControl, sizeOptions?, qualityMode, qualityOptions?, supportsNegative, workflowParams? }
 *   executeImageApi({ kind, provider, model, apiKey, prompt, negativePrompt, size, quality, images, params, signal, fetch, onProgress, remoteOnly })
 *                                     → { bytes, contentType, model?, size?, generated?, original?, note?, jobId? }
 *   resumeImageJob(...) / listImageProviderModels(...)  可选便利导出
 */
import {
  baseUrlOf, credentialText, headersFor, imageSizeOf, joinEndpoint, readJsonResponse, redactSecrets, sniffType
} from './image/http.js';
import {
  ADAPTER_IDS, adapterLabel, listAdaptersInfo, resolveAdapterIdFor, upgradeLegacyProtocol, runtimeFor, fieldsFor,
  operationFieldsFor, qualitySpecFor
} from './image/catalog.js';
import { fitSize, qualityChoice, sizeOptionsOf, sizeSpecFor } from './image/rules.js';
import { executeAdapter, A1111_PARAMS } from './image/adapters.js';
import { pollTask, TOTAL_BUDGET_MS } from './image/transport.js';
import { resolveModelProfileProvider } from './request-profile.js';

function withModelProfile(provider, model, explicitProfile) {
  const raw = provider && typeof provider === 'object' ? provider : {};
  const mp = explicitProfile || (raw.modelProfiles && typeof raw.modelProfiles === 'object' ? raw.modelProfiles[String(model || '')] : undefined);
  if (!mp && raw.defaultHeaders === undefined && raw.customHeaders === undefined) return raw;
  return resolveModelProfileProvider(raw, model, mp);
}

export const IMAGE_ADAPTER_IDS = Object.freeze([...ADAPTER_IDS]);

/** 适配器清单（固定顺序与字段）。async 表示该协议可能返回异步任务。 */
export function listImageAdapters() {
  return listAdaptersInfo().map((item) => ({ id: item.id, label: item.label, async: item.async, edit: item.edit }));
}

/** 解析 provider 实际使用的图像协议 id；未知的显式 adapter/protocol 会抛错。 */
export function resolveImageAdapterId(provider, model) {
  return resolveAdapterIdFor(upgradeLegacyProtocol(withModelProfile(provider, model)), model);
}

function canEditFor(adapter, provider, model) {
  const optionEdit = String(provider?.protocolOptions?.edit || '').trim().toLowerCase();
  if (optionEdit === 'none') return false;
  if (!adapter) return false;
  if (adapter.id === 'custom') {
    if (!adapter.endpoints?.edit) return false;
    const operation = adapter.operations?.edit;
    if (!operation) return false;
    const fields = operation.fields || {};
    if (operation.input === 'explicit') {
      if (!Object.prototype.hasOwnProperty.call(fields, 'image')) return false;
    }
    if (fields.image === null || fields.image === false) return false;
    return Boolean(adapter.edit);
  }
  if (adapter.id === 'comfyui') {
    const entry = provider?.modelOptions?.[String(model || '')];
    if (entry && entry.workflow) {
      if (typeof entry.workflow === 'string' && /\{\{\s*image\s*\}\}/.test(entry.workflow)) return true;
      if (typeof entry.workflow === 'object') {
        try { if (/\{\{\s*image\s*\}\}/.test(JSON.stringify(entry.workflow))) return true; } catch (_error) { /* ignore */ }
      }
      const target = entry.mapping && typeof entry.mapping === 'object' ? entry.mapping.image : null;
      return Boolean(target && target.node && target.input);
    }
    return true;
  }
  if (!adapter.edit || !adapter.endpoints?.edit) return false;
  if (adapter.id === 'openai-images') {
    try {
      const fields = fieldsFor(adapter, provider, model);
      if (Object.prototype.hasOwnProperty.call(fields, 'image') && (fields.image === null || fields.image === false)) return false;
      const template = fields.image;
      if (adapter.transport?.edit === 'multipart' && template && typeof template === 'object' && template.multipart === undefined) {
        if (!(typeof template.path === 'string' && (template.path.includes('[]') || template.path === 'image'))) return false;
      }
    } catch (_error) { return false; }
  }
  return true;
}

function negativeSupported(adapter, provider, model) {
  if (['openai-chat', 'openai-responses', 'tokenhub-hy-image'].includes(adapter.id)) return true;
  if (adapter.id === 'custom') {
    for (const kind of ['generate', 'edit']) {
      if (kind === 'edit' && !adapter.edit) continue;
      try {
        const fields = operationFieldsFor(adapter, provider, model, kind) || {};
        if (Object.prototype.hasOwnProperty.call(fields, 'negative')) return Boolean(fields.negative);
      } catch (_error) { /* ignore */ }
    }
    return false;
  }
  try {
    const fields = fieldsFor(adapter, provider, model) || {};
    return Boolean(fields.negative);
  } catch (_error) { return false; }
}

function workflowParamsOf(provider, model, adapter) {
  if (!adapter) return undefined;
  const options = provider && provider.modelOptions && typeof provider.modelOptions === 'object' ? provider.modelOptions : null;
  if (!options) return undefined;
  try {
    let source = options[String(model || '')] && typeof options[String(model || '')] === 'object' ? options[String(model || '')] : null;
    if (!source && adapter.id === 'a1111') {
      source = Object.values(options).find((item) => item && typeof item === 'object'
        && (Array.isArray(item.params) || (item.expose && typeof item.expose === 'object'))) || null;
    }
    const expose = source && source.expose && typeof source.expose === 'object' ? source.expose : {};
    const rows = source && Array.isArray(source.params) ? source.params : [];
    const takesRows = adapter.id !== 'comfyui';
    const out = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
      const name = typeof row.name === 'string' ? row.name.trim() : '';
      if (!name || ['prompt', 'negative', 'negative_prompt'].includes(name)) continue;
      const workflowRow = row.node !== undefined || row.input !== undefined || row.candidates !== undefined;
      const exposed = row.expose === true || expose[name] === true || String(row.role || '').toLowerCase() === 'model';
      if (!exposed) continue;
      if (workflowRow) {
        if (adapter.id !== 'comfyui' || !row.node || !row.input) continue;
      } else if (!takesRows) continue;
      out.push({ ...row, expose: true });
    }
    if (adapter.id === 'a1111' && !rows.length) {
      for (const param of A1111_PARAMS) {
        if (expose[param.name] === true) out.push({ name: param.name, type: param.type });
      }
    }
    return out.length ? out : undefined;
  } catch (_error) { return undefined; }
}

/**
 * 模型能力描述（给工具/UI 用）。qualityMode：
 *   unsupported = 该模型没有可发送的质量字段；
 *   fixed       = 只有一档质量；
 *   auto        = 可选多档（options 首项 'off' 表示不发送该参数）。
 */
export function imageModelCaps(provider, model) {
  const rawProvider = withModelProfile(provider, model);
  const modelId = String(model || '').trim();
  const effective = upgradeLegacyProtocol(rawProvider);
  const adapter = runtimeFor(effective, modelId);
  const spec = sizeSpecFor(effective, modelId, adapter);
  const qualitySpec = qualitySpecFor(effective, modelId, adapter);
  const choice = qualityChoice(qualitySpec);
  const sizeOptions = sizeOptionsOf(spec);
  const workflowParams = workflowParamsOf(effective, modelId, adapter);
  return {
    adapterId: adapter.id,
    label: adapter.label || adapterLabel(adapter.id),
    canEdit: canEditFor(adapter, effective, modelId),
    sizeControl: spec.control || 'none',
    ...(sizeOptions ? { sizeOptions } : {}),
    qualityMode: choice.mode,
    ...(choice.options ? { qualityOptions: choice.options } : {}),
    supportsNegative: negativeSupported(adapter, effective, modelId),
    ...(workflowParams ? { workflowParams } : {})
  };
}

/* -------------------------------------------------------- 输入与输出 */

function normalizeImages(images, remoteOnly) {
  const list = Array.isArray(images) ? images : [];
  return list.map((image, index) => {
    if (!image || typeof image !== 'object') throw new Error('参考图格式无效');
    const rawUrl = typeof image.url === 'string' ? image.url.trim() : '';
    const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';
    let buffer = null;
    if (image.buffer !== undefined && image.buffer !== null) {
      buffer = Buffer.isBuffer(image.buffer) ? image.buffer : Buffer.from(image.buffer);
    }
    if (remoteOnly && !url) throw new Error('该模型要求参考图使用可访问的 HTTP(S) URL');
    if (!buffer && !url) throw new Error('参考图缺少内容');
    const contentType = image.contentType || (buffer ? sniffType(buffer) : 'image/png');
    const ext = contentType === 'image/jpeg' ? '.jpg' : contentType === 'image/webp' ? '.webp' : '.png';
    return {
      ...image, buffer, url, contentType,
      filename: image.filename || ('reference-' + (index + 1) + ext),
      preferUrl: Boolean(remoteOnly && url)
    };
  });
}

function stitchSizePrompt(prompt, fitted) {
  const text = String(prompt || '');
  if (!fitted || fitted.omit || !fitted.width || !fitted.height) return text;
  return text + '\n\nOutput size: ' + fitted.width + 'x' + fitted.height
    + ' (' + aspectLabelLocal(fitted.width, fitted.height) + ').';
}

function aspectLabelLocal(width, height) {
  let a = Math.abs(Number(width) || 0);
  let b = Math.abs(Number(height) || 0);
  if (!a || !b) return '1:1';
  while (b) { const t = a % b; a = b; b = t; }
  return (Number(width) / a) + ':' + (Number(height) / a);
}

function sizeLabelOf(fitted) {
  if (!fitted) return '';
  if (fitted.omit || fitted.size === 'none') return 'auto';
  if (fitted.size === 'auto') return fitted.width && fitted.height ? fitted.width + 'x' + fitted.height : 'auto';
  return fitted.size;
}

function finalizeResult(raw, { model, fitted, note }) {
  if (!raw || !raw.bytes) throw new Error('生图接口没有返回图片');
  const bytes = Buffer.isBuffer(raw.bytes) ? raw.bytes : Buffer.from(raw.bytes);
  if (!bytes.length) throw new Error('生图接口没有返回图片');
  const contentType = String(raw.contentType || sniffType(bytes) || 'image/png');
  const dimensions = imageSizeOf(bytes);
  const notes = [raw.note, note].filter((text) => typeof text === 'string' && text.trim());
  return {
    bytes,
    contentType,
    model,
    size: sizeLabelOf(fitted),
    generated: dimensions ? dimensions.width + 'x' + dimensions.height : '',
    ...(notes.length ? { note: notes.join('；') } : {}),
    ...(raw.jobId ? { jobId: raw.jobId } : {})
  };
}

/**
 * 执行一次图像生成 / 编辑。所有网络访问都通过传入的 fetch（默认 globalThis.fetch）。
 * 不会读取任何本地配置文件；apiKey 仅用于本次请求并在错误消息中脱敏。
 */
export async function executeImageApi(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const kind = String(opts.kind || 'generate').trim().toLowerCase();
  if (kind !== 'generate' && kind !== 'edit') throw new Error('kind 只支持 generate 或 edit');
  const rawProvider = opts.provider && typeof opts.provider === 'object' ? opts.provider : {};
  const model = String(opts.model !== undefined && opts.model !== null ? opts.model : (rawProvider.model || '')).trim();
  const key = String(opts.apiKey !== undefined && opts.apiKey !== null ? opts.apiKey : (rawProvider.key || '')).trim();
  const provider = withModelProfile({ ...rawProvider, key }, model, opts.modelProfile);
  const fetchImpl = opts.fetch || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  if (typeof fetchImpl !== 'function') throw new Error('当前环境没有可用的 fetch 实现');
  try {
    const effective = upgradeLegacyProtocol(provider);
    const adapter = runtimeFor(provider, model);
    if (kind === 'edit' && !canEditFor(adapter, effective, model)) {
      throw new Error('该模型不支持图生图（' + (model || adapter.label) + '）。请换一个支持编辑的模型或协议。');
    }
    const images = normalizeImages(opts.images, opts.remoteOnly === true);
    const sizeText = opts.size === undefined || opts.size === null ? '' : String(opts.size).trim();
    const fitted = fitSize(effective, sizeText, model, adapter);
    let prompt = String(opts.prompt === undefined || opts.prompt === null ? '' : opts.prompt);
    let stitchNote = '';
    if (fitted.stitch === true && !fitted.omit) {
      const next = stitchSizePrompt(prompt, fitted);
      if (next !== prompt) {
        prompt = next;
        stitchNote = '该模型不接收尺寸参数，尺寸 ' + fitted.width + 'x' + fitted.height + ' 已写进提示词';
      }
    }
    const nValue = Number(opts.n);
    const input = {
      kind, model, prompt,
      negativePrompt: opts.negativePrompt === undefined || opts.negativePrompt === null ? undefined : String(opts.negativePrompt),
      quality: opts.quality === undefined || opts.quality === null ? undefined : String(opts.quality),
      fitted, images,
      params: opts.params && typeof opts.params === 'object' && !Array.isArray(opts.params) ? opts.params : undefined,
      n: Number.isFinite(nValue) && nValue > 0 ? Math.floor(nValue) : 1,
      seed: opts.seed,
      canvasMask: opts.canvasMask,
      canvasImages: opts.canvasImages
    };
    const budget = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs)
      : (Number(provider.timeoutMs) > 0 ? Number(provider.timeoutMs) : TOTAL_BUDGET_MS);
    const ctx = {
      provider, adapter, fetchImpl, signal: opts.signal, deadline: Date.now() + budget,
      onProgress: opts.onProgress
    };
    const raw = await executeAdapter(adapter, provider, input, ctx);
    return finalizeResult(raw, { model, fitted, note: stitchNote });
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    const secrets = new Set([key, rawProvider.key && String(rawProvider.key)].filter(Boolean));
    for (const secret of secrets) {
      const variants = [secret, encodeURIComponent(secret), Buffer.from(secret).toString('base64')];
      for (const variant of variants) {
        if (variant) err.message = err.message.split(variant).join('[redacted]');
      }
    }
    err.message = redactSecrets(err.message, [...secrets]);
    throw err;
  }
}

/** 可选：恢复一个已提交的异步任务（调用方需提供任务描述符、轮询地址与提交载荷）。 */
export async function resumeImageJob(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const rawProvider = opts.provider && typeof opts.provider === 'object' ? opts.provider : {};
  const key = String(opts.apiKey !== undefined && opts.apiKey !== null ? opts.apiKey : (rawProvider.key || '')).trim();
  const provider = { ...rawProvider, key };
  const model = String(opts.model || '').trim();
  const job = opts.job || {};
  if (!job.taskSpec || !Array.isArray(job.pollTargets) || !job.pollTargets.length) {
    throw new Error('缺少可恢复的异步任务信息');
  }
  const fetchImpl = opts.fetch || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  if (typeof fetchImpl !== 'function') throw new Error('当前环境没有可用的 fetch 实现');
  try {
    const adapter = runtimeFor(provider, model);
    const budget = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : TOTAL_BUDGET_MS;
    const ctx = { provider, adapter, fetchImpl, signal: opts.signal, deadline: Date.now() + budget, onProgress: opts.onProgress };
    const raw = await pollTask({
      ...ctx, spec: job.taskSpec, submission: job.submission || {}, taskId: job.taskId || '',
      pollTargets: job.pollTargets, submitUrl: job.submitUrl || '', waitForSuccess: true
    });
    return finalizeResult(raw, { model, fitted: job.fitted || { size: 'auto', omit: true }, note: job.note || '' });
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    err.message = redactSecrets(err.message, [key]);
    throw err;
  }
}

/** 可选：拉取 OpenAI 兼容的模型列表（只读 GET，使用传入的 fetch）。 */
export async function listImageProviderModels(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const rawProvider = opts.provider && typeof opts.provider === 'object' ? opts.provider : {};
  const key = String(opts.apiKey !== undefined && opts.apiKey !== null ? opts.apiKey : (rawProvider.key || '')).trim();
  const provider = { ...rawProvider, key };
  const adapter = runtimeFor(provider, '');
  const fetchImpl = opts.fetch || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  if (typeof fetchImpl !== 'function') throw new Error('当前环境没有可用的 fetch 实现');
  try {
    const url = joinEndpoint(baseUrlOf(provider), '/models');
    const headers = headersFor(provider, false, adapter.headers, adapter);
    const signal = opts.signal || (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(30000) : undefined);
    const response = await fetchImpl(url, { method: 'GET', headers, signal });
    const payload = await readJsonResponse(response, 5 * 1024 * 1024, provider, adapter);
    const rows = Array.isArray(payload?.data) ? payload.data
      : Array.isArray(payload?.models) ? payload.models
        : Array.isArray(payload?.results) ? payload.results : [];
    return rows.flatMap((item) => {
      if (typeof item === 'string') return [item];
      const id = String(item?.id || item?.name || '').trim();
      return id ? [id] : [];
    }).slice(0, 500);
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    err.message = redactSecrets(err.message, [key]);
    throw err;
  }
}

export { TOTAL_BUDGET_MS };
