/**
 * 输出格式描述符与读取：从同步 JSON、二进制响应、异步任务轮询载荷中取出生图结果。
 * 描述符词汇与内置协议输出数据整理自 dsh-mo-anything 参考实现（仅事实性协议形状）。
 */
import {
  base64ToImage, baseUrlOf, decodeImagePayload, errorTextOf, getPath, joinEndpoint, resolveHttpUrl
} from './http.js';

export const DEFAULT_EMPTY_MESSAGE = '生图接口没有返回图片';

/* ------------------------------------------------------- 通用任务读取路径 */

const TASK_NODE_PREFIXES = ['', 'data.', 'output.', 'result.'];
const taskPaths = (keys, suffixes) => keys.flatMap((key) => TASK_NODE_PREFIXES.flatMap(
  (prefix) => (suffixes || ['']).map((suffix) => prefix + key + suffix)
));
const GENERIC_TASK_ID_KEYS = ['task_id', 'taskId', 'job_id', 'jobId', 'request_id', 'requestId',
  'generation_id', 'generationId', 'prediction_id', 'predictionId', 'id'];
const GENERIC_TASK_URL_KEYS = ['polling_url', 'pollingUrl', 'poll_url', 'pollUrl', 'status_url', 'statusUrl',
  'task_url', 'taskUrl', 'get_url', 'getUrl', 'result_url', 'resultUrl'];
const GENERIC_STATUS_KEYS = ['task_status', 'taskStatus', 'status', 'state'];
const GENERIC_RESULT_KEYS = ['output_images', 'outputImages', 'images', 'image_urls', 'data', 'outputs', 'output',
  'result', 'results', 'artifacts', 'files', 'url', 'image_url', 'imageUrl', 'b64_json', 'base64', 'image'];
const GENERIC_ERROR_KEYS = ['error', 'errors', 'fail_reason', 'error_message'];
const GENERIC_MESSAGE_KEYS = [...GENERIC_ERROR_KEYS, 'message', 'msg', 'detail', 'logs', 'reason'];
const GENERIC_SUCCESS_WORDS = ['SUCCEED', 'SUCCEEDED', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED', 'COMPLETE', 'DONE', 'FINISHED', 'READY'];
const GENERIC_FAILURE_WORDS = ['FAILED', 'FAILURE', 'ERROR', 'CANCELED', 'CANCELLED', 'ABORTED', 'REJECTED', 'EXPIRED', 'MODERATED'];
const GENERIC_TASK_READING = {
  statusPath: taskPaths(GENERIC_STATUS_KEYS, ['', '.status', '.state']),
  success: GENERIC_SUCCESS_WORDS.slice(),
  failure: GENERIC_FAILURE_WORDS.slice(),
  errorPath: taskPaths(GENERIC_ERROR_KEYS),
  failureMessagePath: taskPaths(GENERIC_MESSAGE_KEYS),
  resultPath: taskPaths(GENERIC_RESULT_KEYS),
  scan: true,
  intervalMs: 2000,
  timeoutMs: 300000,
  maxBytes: 32 * 1024 * 1024,
  emptyMessage: '生图接口没有返回图片'
};

const GENERIC_GATEWAY_OUTPUT = Object.freeze([
  Object.freeze({
    kind: 'json',
    pick: [{ path: 'data.0.url', as: 'url' }, { path: 'data.0.b64_json', as: 'base64' }],
    maxBytes: 32 * 1024 * 1024,
    emptyMessage: '生图接口没有返回图片'
  }),
  Object.freeze({
    kind: 'task',
    idPath: taskPaths(GENERIC_TASK_ID_KEYS),
    pollUrlPath: taskPaths([...GENERIC_TASK_URL_KEYS, 'urls.get']),
    path: ['{root}/v1/tasks/{taskId}', '/tasks/{taskId}', '{submitUrl}/{taskId}'],
    ...GENERIC_TASK_READING
  }),
  Object.freeze({
    kind: 'task',
    pollUrlFrom: 'location',
    ...GENERIC_TASK_READING
  }),
  Object.freeze({ kind: 'json', scan: true, maxBytes: 32 * 1024 * 1024, emptyMessage: '生图接口没有返回图片' })
]);

export const GENERIC_PROFILE = GENERIC_GATEWAY_OUTPUT;

/* ----------------------------------------------------- 内置协议输出描述符 */

export const PROTOCOL_OUTPUTS = Object.freeze({
  'openai-images': GENERIC_GATEWAY_OUTPUT,
  'google-gemini': {
    kind: 'json',
    pick: [{
      path: 'candidates.0.content.parts[]',
      as: 'base64',
      select: 'last',
      where: [{ path: 'thought', notEquals: true }],
      any: ['inlineData.data', 'inline_data.data'],
      contentTypePath: ['inlineData.mimeType', 'inline_data.mime_type']
    }],
    maxBytes: 48 * 1024 * 1024,
    emptyMessage: 'Gemini 没有返回图片',
    emptyDetail: { path: 'candidates.0.finishReason', label: 'finishReason' }
  },
  'recraft': { kind: 'json', scan: true, maxBytes: 32 * 1024 * 1024, emptyMessage: 'Recraft 没有返回图片' },
  'ideogram': {
    kind: 'json',
    pick: [{ path: 'data.0.b64_json', as: 'base64' }, { path: 'data.0.url', as: 'url' }],
    scan: true,
    maxBytes: 32 * 1024 * 1024,
    emptyMessage: '生图接口没有返回图片'
  },
  'stability': { kind: 'binary', maxBytes: 32 * 1024 * 1024, emptyMessage: '生图接口没有返回图片' },
  'dashscope-wanx': {
    kind: 'task', path: '/tasks/{taskId}', idPath: 'output.task_id', statusPath: 'output.task_status',
    resultPath: 'output.results', success: ['SUCCEEDED'], failure: ['FAILED', 'CANCELED', 'UNKNOWN'],
    intervalMs: 2000, timeoutMs: 300000, maxBytes: 32 * 1024 * 1024, emptyMessage: '生图接口没有返回图片'
  },
  'a1111': {
    kind: 'json', pick: [{ path: 'images.0', as: 'base64' }],
    maxBytes: 50 * 1024 * 1024, emptyMessage: 'A1111 没有返回图片'
  },
  'comfyui': {
    kind: 'task', idPath: 'prompt_id', path: '/history/{taskId}', completeWhen: 'key',
    dynamicKey: { from: 'taskId' }, statusPath: 'status.status_str',
    success: [], failure: ['error'],
    failureMessagePath: ['status.messages.*.1.exception_message', 'status.messages.*.1.exception_type'],
    resultPath: 'outputs.*.images.0',
    thenUrl: {
      template: '/view?filename={filename}&subfolder={subfolder}&type={type}',
      defaults: { subfolder: '', type: 'output' }
    },
    backoff: { startMs: 1000, maxMs: 5000, jitter: true },
    timeoutMs: 300000, maxBytes: 10 * 1024 * 1024, emptyMessage: 'ComfyUI 没有返回图片'
  },
  'swarmui': {
    kind: 'json',
    from: [
      { path: 'images.0', as: 'dataUrl' },
      { path: 'images.0', as: 'url' },
      { path: 'images.0', as: 'relative' }
    ],
    maxBytes: 5 * 1024 * 1024,
    emptyMessage: 'SwarmUI 没有返回图片'
  },
  'openai-responses': {
    kind: 'json',
    pick: [{ path: 'output[]', as: 'base64', any: ['result'], where: [{ path: 'type', equals: 'image_generation_call' }] }],
    maxBytes: 64 * 1024 * 1024,
    emptyMessage: 'Responses API 没有返回图片（检查 tool_choice 与主模型是否支持 image_generation）'
  },
  'openrouter-images': {
    kind: 'json',
    pick: [{ path: 'data.0.b64_json', as: 'base64', contentTypePath: 'media_type' }],
    maxBytes: 64 * 1024 * 1024,
    emptyMessage: 'OpenRouter 没有返回图片'
  },
  'tokenhub-hy-image': {
    kind: 'json',
    pick: [{ path: 'choices.0.delta.image.url', as: 'url' }],
    maxBytes: 2 * 1024 * 1024,
    emptyMessage: '腾讯云 TokenHub 没有返回最终图片，请在 TokenHub 查看请求状态。'
  },
  'openai-chat': {
    kind: 'json',
    from: [
      { path: 'choices.0.message.images[]', as: 'auto', any: ['image_url.url', 'url', ''] },
      {
        path: 'choices.0.message.content',
        text: [
          { regex: 'data:image/[a-z+]+;base64,[A-Za-z0-9+/=\\r\\n]+', as: 'base64' },
          { regex: 'https?://[^\\s)"\'<>]+\\.(?:png|jpe?g|webp)(?:\\?[^\\s)"\'<>]*)?', as: 'url' }
        ]
      }
    ],
    scan: true,
    maxBytes: 64 * 1024 * 1024,
    emptyMessage: '该中转没有返回图片（检查 modalities 或换用 OpenRouter 专用接口）'
  },
  'dashscope-wanx-multimodal': {
    kind: 'task', path: '/tasks/{taskId}', idPath: 'output.task_id', statusPath: 'output.task_status',
    resultPath: 'output.choices[].message.content[].image', resultAs: 'url',
    success: ['SUCCEEDED'], failure: ['FAILED', 'CANCELED', 'UNKNOWN'],
    failureMessagePath: ['output.message', 'message', 'output.code', 'code'],
    intervalMs: 2000, maxBytes: 32 * 1024 * 1024, emptyMessage: '百炼万相没有返回图片'
  },
  'dashscope-qwen-image': {
    kind: 'json', pick: [{ path: 'output.choices.0.message.content[].image', as: 'url' }],
    maxBytes: 32 * 1024 * 1024, emptyMessage: '百炼 Qwen-Image 没有返回图片'
  },
  'bfl': {
    kind: 'task', pollUrlPath: 'polling_url', statusPath: 'status',
    success: ['READY'], failure: ['ERROR', 'REQUEST MODERATED', 'CONTENT MODERATED', 'NO CARD GENERATED', 'TASK NOT FOUND'],
    failureMessagePath: ['detail'], resultPath: 'result.sample', intervalMs: 1000, timeoutMs: 300000,
    maxBytes: 32 * 1024 * 1024, emptyMessage: 'BFL 任务完成了但没有返回图片'
  },
  'fal': {
    kind: 'task', pollUrlPath: 'status_url', statusPath: 'status', success: ['COMPLETED'], failure: [],
    errorPath: 'error', resultPath: 'images.0.url',
    via: { kind: 'json-get', urlPath: ['submission.response_url', 'payload.response_url'], maxBytes: 64 * 1024 * 1024 },
    intervalMs: 1000, timeoutMs: 300000, maxBytes: 32 * 1024 * 1024, emptyMessage: 'fal 没有返回图片'
  },
  'replicate': {
    kind: 'task', pollUrlPath: 'urls.get', statusPath: 'status', success: ['succeeded'],
    failure: ['failed', 'canceled', 'aborted'], failureMessagePath: ['error'], resultPath: 'output',
    intervalMs: 1000, timeoutMs: 300000, maxBytes: 32 * 1024 * 1024, emptyMessage: 'Replicate 任务完成了但没有返回图片'
  },
  'modelscope': {
    kind: 'task', idPath: 'task_id', path: '{root}/v1/tasks/{taskId}', statusPath: 'task_status',
    success: ['SUCCEED', 'SUCCEEDED', 'SUCCESS'], failure: ['FAILED', 'CANCELED', 'CANCELLED', 'ERROR'],
    failureMessagePath: ['message', 'msg', 'detail', 'error', 'errors', 'reason', 'logs'],
    resultPath: ['output_images', 'data.0.url'], intervalMs: 2000, timeoutMs: 300000,
    maxBytes: 32 * 1024 * 1024, emptyMessage: 'ModelScope 任务完成了但没有返回图片'
  }
});

/* --------------------------------------------------- 自定义操作输出预设 */

const ROUTE_TASK_FIELDS = {
  statusPath: ['status', 'state'],
  success: ['succeeded', 'success', 'completed', 'done', 'ready'],
  failure: ['failed', 'error', 'canceled', 'cancelled'],
  resultPath: ['output', 'result', 'images', 'url']
};
const OUTPUT_PRESETS = {
  openai: { kind: 'json', pick: [{ path: 'data.0.b64_json', as: 'base64' }, { path: 'data.0.url', as: 'url' }] },
  binary: { kind: 'binary' },
  'image-url': { kind: 'json', pick: [{ path: 'image_url', as: 'url' }, { path: 'url', as: 'url' }] },
  'image-base64': { kind: 'json', pick: [{ path: 'image', as: 'base64' }, { path: 'base64', as: 'base64' }] },
  'task-location': { kind: 'task', pollUrlFrom: 'location', ...ROUTE_TASK_FIELDS },
  'task-json': { kind: 'task', idPath: ['task_id', 'job_id', 'id'], path: '/tasks/{taskId}', ...ROUTE_TASK_FIELDS }
};

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeCustomProfile(raw) {
  if (typeof raw === 'string') {
    if (Object.hasOwn(PROTOCOL_OUTPUTS, raw)) return PROTOCOL_OUTPUTS[raw];
    if (Object.hasOwn(OUTPUT_PRESETS, raw)) return normalizeCustomProfile(OUTPUT_PRESETS[raw]);
    throw new Error('未知的返回格式预设：' + raw);
  }
  if (!isPlainObject(raw)) throw new Error('无效的返回格式描述符');
  const profile = { maxBytes: 32 * 1024 * 1024, emptyMessage: DEFAULT_EMPTY_MESSAGE, ...raw };
  if (!['json', 'task', 'binary'].includes(profile.kind)) {
    throw new Error('返回格式描述符的 kind 只支持 json / task / binary');
  }
  if (profile.kind === 'task') {
    if (profile.intervalMs === undefined && profile.backoff === undefined) profile.intervalMs = 2000;
    if (profile.failure === undefined) profile.failure = [];
    if (profile.success === undefined) {
      if (profile.completeWhen === 'key') profile.success = [];
      else if (['statusPath', 'errorPath'].some((key) => profile[key] !== undefined)
        || profile.pollUrlFrom === 'location') profile.success = ROUTE_TASK_FIELDS.success;
    }
    for (const key of ['statusPath', 'resultPath']) {
      if (profile[key] === undefined && profile.completeWhen !== 'key' && !(key === 'resultPath' && profile.resultAs)) {
        profile[key] = ROUTE_TASK_FIELDS[key];
      }
    }
    if (profile.failureMessagePath === undefined) profile.failureMessagePath = ['message', 'msg', 'detail', 'error'];
  }
  return profile;
}

export function resolveOperationOutput(raw, fallback) {
  if (raw === undefined || raw === null || raw === 'auto') return fallback;
  if (Array.isArray(raw)) {
    if (!raw.length) throw new Error('返回格式候选列表不能为空');
    if (raw.length > 8) throw new Error('最多配置 8 个返回格式候选');
    return raw.map((item) => normalizeCustomProfile(item));
  }
  return normalizeCustomProfile(raw);
}

function pathsOf(value) {
  if (value === undefined || value === null) return [];
  const raw = Array.isArray(value) ? value : [value];
  return raw.map((item) => (item === null || item === undefined ? '' : String(item).trim())).filter(Boolean);
}

function valuesOfPath(payload, path) {
  const raw = path === undefined || path === null ? '' : String(path).trim();
  if (!raw) return [];
  if (!raw.includes('[]') && !raw.includes('*')) {
    const value = getPath(payload, raw);
    return value === undefined || value === null ? [] : [value];
  }
  let nodes = [payload];
  for (const segment of raw.split('.')) {
    const list = segment.endsWith('[]');
    const wildcard = segment === '*';
    const key = list ? segment.slice(0, -2) : segment;
    const next = [];
    for (const node of nodes) {
      if (node === null || node === undefined) continue;
      if (wildcard) {
        if (typeof node !== 'object') continue;
        for (const item of Object.values(node)) {
          if (item !== undefined && item !== null) next.push(item);
        }
        continue;
      }
      const value = node[key];
      if (value === undefined || value === null) continue;
      if (list) {
        if (Array.isArray(value)) for (const item of value) next.push(item);
      } else next.push(value);
    }
    nodes = next;
  }
  return nodes;
}

function imageOfPick(value, pick, options) {
  if (value === undefined || value === null) return null;
  const as = pick.as === undefined ? 'auto' : String(pick.as);
  if (as === 'url') return typeof value === 'string' && /^https?:\/\//i.test(value) ? { url: value } : null;
  if (as === 'dataUrl') {
    return typeof value === 'string' && /^data:image\//i.test(value) ? base64ToImage(value, { strict: false }) : null;
  }
  if (as === 'base64') return base64ToImage(String(value), { strict: false });
  if (as === 'relative') {
    const text = typeof value === 'string' ? value.trim() : '';
    const base = String(options && options.baseUrl || '').trim().replace(/\/+$/, '');
    if (!text || /^data:/i.test(text) || /^https?:\/\//i.test(text)) return null;
    const url = options?.responseUrl ? resolveHttpUrl(text, options.responseUrl) : (base ? joinEndpoint(base, text) : '');
    return url ? { url } : null;
  }
  return base64ToImage(String(value), { strict: false })
    || (typeof value === 'string' && /^https?:\/\//i.test(value) ? { url: value } : null);
}

function anyValueOf(value, any) {
  if (!Array.isArray(any) || !any.length) return value;
  for (const path of any) {
    if (!path) return value;
    const candidate = getPath(value, path);
    if (candidate === undefined || candidate === null || candidate === '') continue;
    return candidate;
  }
  return null;
}

function matchesWhere(value, conditions) {
  for (const condition of conditions) {
    const actual = getPath(value, condition.path);
    if (condition.equals !== undefined) {
      if (actual !== condition.equals) return false;
    } else if (actual === condition.notEquals) return false;
  }
  return true;
}

function textsOf(value) {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const part of value) {
    if (typeof part === 'string') out.push(part);
    else if (part && typeof part.text === 'string') out.push(part.text);
  }
  return out;
}

function parentPathOf(path) {
  const text = String(path || '').trim();
  const at = text.lastIndexOf('.');
  return at > 0 ? text.slice(0, at) : '';
}

function withContentType(image, value, payload, pick) {
  if (!pick.contentTypePath || !image || !image.bytes) return image;
  const context = value && typeof value === 'object' ? value : getPath(payload, parentPathOf(pick.path));
  if (!context) return image;
  const candidates = Array.isArray(pick.contentTypePath) ? pick.contentTypePath : [pick.contentTypePath];
  for (const path of candidates) {
    const type = getPath(context, path);
    if (typeof type === 'string' && type.trim()) return { bytes: image.bytes, contentType: type.trim() };
  }
  return image;
}

function readPick(payload, pick, options) {
  if (!pick || typeof pick !== 'object') return null;
  let values = valuesOfPath(payload, pick.path);
  if (Array.isArray(pick.where) && pick.where.length) values = values.filter((value) => matchesWhere(value, pick.where));
  if (pick.select === 'last') values = values.slice().reverse();
  if (pick.text !== undefined) {
    const texts = [];
    for (const value of values) texts.push(...textsOf(value));
    for (const rule of pick.text) {
      const pattern = new RegExp(rule.regex, rule.flags === undefined ? 'i' : String(rule.flags));
      for (const text of texts) {
        const hit = pattern.exec(text);
        if (!hit) continue;
        const found = imageOfPick(hit[0], { as: rule.as === undefined ? 'auto' : rule.as });
        if (found) return found;
      }
    }
    return null;
  }
  for (const value of values) {
    const found = imageOfPick(anyValueOf(value, pick.any), pick, options);
    if (!found) continue;
    return withContentType(found, value, payload, pick);
  }
  return null;
}

function emptyMessageOf(profile, payload) {
  const base = profile.emptyMessage || DEFAULT_EMPTY_MESSAGE;
  const detail = profile.emptyDetail;
  if (!detail) return base;
  const value = getPath(payload, detail.path);
  const text = value === undefined || value === null ? '' : String(value).trim();
  return text ? base + '（' + detail.label + '=' + text + '）' : base;
}

/** 按 JSON 描述符（pick/from/scan/text/where…）从响应载荷取图。不下载。 */
export function readOutput(payload, profile, options = {}) {
  if (Array.isArray(profile)) return readOutputCandidates(payload, profile, options);
  const output = profile || {};
  if (output.kind === 'binary') {
    if (payload) return decodeImagePayload(payload, null);
    if (options.binary) {
      const bytes = Buffer.isBuffer(options.binary) ? options.binary : Buffer.from(options.binary);
      if (bytes.length) {
        const type = String(options.contentType || '').split(';')[0].trim().toLowerCase();
        const size = (awaitSize(bytes));
        if (size || /^image\//.test(type)) {
          return { bytes, contentType: /^image\//.test(type) ? type : 'image/png' };
        }
      }
    }
    throw new Error(output.emptyMessage || DEFAULT_EMPTY_MESSAGE);
  }
  if (output.kind !== 'json') throw new Error('readOutput 只支持 json / binary');
  for (const pick of [...(output.pick || []), ...(output.from || [])]) {
    const found = readPick(payload, pick, options);
    if (found) return found;
  }
  if (output.scan) {
    try {
      return decodeImagePayload(payload, options.binary || null);
    } catch (error) {
      if (!Array.isArray(output.from) || !output.from.length) throw error;
      throw new Error(emptyMessageOf(output, payload));
    }
  }
  throw new Error(emptyMessageOf(output, payload));
}

// 仅用于 binary 响应的轻量图片头检查，避免为了判定再拉一整份解码器。
import { looksLikeImage } from './http.js';
function awaitSize(bytes) { return looksLikeImage(bytes); }

export function outputCandidatesOf(output) {
  if (Array.isArray(output)) return output;
  return output && typeof output === 'object' ? [output] : [];
}

export function readOutputCandidates(payload, output, options = {}) {
  const candidates = outputCandidatesOf(output);
  if (!candidates.length) throw new Error('返回格式描述符候选列表是空的');
  let lastError = null;
  for (const candidate of candidates) {
    if (candidate && candidate.kind === 'task') continue;
    try { return readOutput(payload, candidate, options); }
    catch (error) { lastError = error; }
  }
  if (lastError) throw lastError;
  throw new Error(candidates[candidates.length - 1].emptyMessage || DEFAULT_EMPTY_MESSAGE);
}

/* ---------------------------------------------------------- 任务读取 */

function resultPathsOf(spec) {
  const raw = spec && spec.resultPath;
  const list = Array.isArray(raw) ? raw : [raw];
  const paths = list.map((item) => (item === undefined || item === null ? '' : String(item).trim())).filter(Boolean);
  return paths.length ? paths : ['output'];
}

export function taskBasisOf(spec, payload, taskId) {
  const profile = spec || {};
  if (profile.dynamicKey === undefined) return payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const key = taskId === undefined || taskId === null ? '' : String(taskId).trim();
  if (!key) return null;
  const value = payload[key];
  return value === undefined || value === null ? null : value;
}

export function resultNodeOf(payload, spec, taskId) {
  const basis = taskBasisOf(spec, payload, taskId);
  if (basis === undefined || basis === null) return null;
  for (const path of resultPathsOf(spec)) {
    for (const value of valuesOfPath(basis, path)) {
      if (Array.isArray(value) && !value.length) continue;
      if (typeof value === 'string' && !value.trim()) continue;
      return value;
    }
  }
  return null;
}

function firstStringOfPaths(node, paths) {
  for (const path of paths || []) {
    for (const value of valuesOfPath(node, path)) {
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  }
  return '';
}

function firstErrorTextOfPaths(node, paths) {
  for (const path of paths || []) {
    for (const value of valuesOfPath(node, path)) {
      const text = errorTextOf(value);
      if (text) return text;
    }
  }
  return '';
}

export function taskFailureMessageOf(spec, payload, taskId) {
  const profile = spec || {};
  const declared = Array.isArray(profile.failureMessagePath) && profile.failureMessagePath.length
    ? profile.failureMessagePath : ['output.message', 'message'];
  const basis = taskBasisOf(profile, payload, taskId);
  if (basis === undefined || basis === null) return '';
  return firstErrorTextOfPaths(basis, declared);
}

function errorTextAt(profile, payload, taskId) {
  const paths = pathsOf(profile.errorPath);
  if (!paths.length) return '';
  const basis = taskBasisOf(profile, payload, taskId);
  if (basis === undefined || basis === null) return '';
  return firstErrorTextOfPaths(basis, paths);
}

/** 轮询载荷 → { state: 'pending'|'success'|'failure', status, message?, node? }。 */
export function taskStateOf(spec, payload, taskId) {
  const profile = spec || {};
  const basis = taskBasisOf(profile, payload, taskId);
  const missingKey = profile.dynamicKey !== undefined && (basis === undefined || basis === null);
  const status = missingKey ? '' : firstStringOfPaths(basis, pathsOf(profile.statusPath)).toUpperCase();
  const upper = (list, fallback) => (Array.isArray(list) && list.length ? list : fallback)
    .map((item) => String(item).toUpperCase());
  const success = upper(profile.success, ['SUCCEEDED']);
  const failure = upper(profile.failure, ['FAILED', 'CANCELED']);
  if (profile.completeWhen === 'key') {
    if (missingKey) return { state: 'pending', status };
    if (failure.includes(status)) {
      return { state: 'failure', status, message: taskFailureMessageOf(profile, payload, taskId) || status };
    }
    if (['RUNNING', 'QUEUED', 'PENDING', 'PROCESSING', 'IN_PROGRESS'].includes(status)
      || (!status && basis?.status?.completed === false)) return { state: 'pending', status };
    return { state: 'success', status, node: resultNodeOf(payload, profile, taskId) };
  }
  if (status && success.includes(status)) {
    const message = errorTextAt(profile, payload, taskId);
    if (message) return { state: 'failure', status, message };
    return { state: 'success', status, node: resultNodeOf(payload, profile, taskId) };
  }
  if (status && failure.includes(status)) {
    return { state: 'failure', status, message: taskFailureMessageOf(profile, payload, taskId) || status };
  }
  if (!status) {
    const message = errorTextAt(profile, payload, taskId);
    if (message) return { state: 'failure', status: '', message };
    return { state: 'pending', status: '' };
  }
  return { state: 'pending', status };
}

export function backoffOf(spec) {
  const profile = spec || {};
  const backoff = profile.backoff && typeof profile.backoff === 'object' ? profile.backoff : null;
  const start = backoff && Number(backoff.startMs) > 0 ? Number(backoff.startMs)
    : (Number(profile.intervalMs) > 0 ? Number(profile.intervalMs) : 2000);
  const maxMs = backoff && Number(backoff.maxMs) > 0 ? Number(backoff.maxMs) : 5000;
  return { startMs: start, maxMs, jitter: Boolean(backoff && backoff.jitter) };
}

export function nextBackoff(current, spec) {
  const { maxMs, jitter } = backoffOf(spec);
  const factor = 1.15 + (jitter ? Math.random() * 0.15 : 0);
  return Math.min(maxMs, Math.round((Number(current) || 0) * factor));
}

export function taskIdOf(spec, submission) {
  for (const path of pathsOf(spec?.idPath)) {
    for (const value of valuesOfPath(submission, path)) {
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (Number.isSafeInteger(value)) return String(value);
    }
  }
  return '';
}

export function taskPollTargets(spec, provider, submission, taskId, submitUrl) {
  const profile = spec || {};
  const base = baseUrlOf(provider);
  const targets = [];
  const push = (value, relativeTo) => {
    const resolved = resolveHttpUrl(value, relativeTo);
    if (resolved && !targets.includes(resolved)) targets.push(resolved);
  };
  const direct = firstStringOfPaths(submission, pathsOf(profile.pollUrlPath));
  if (direct) push(direct, submitUrl || base + '/');
  const rawId = taskIdOf(profile, submission) || (taskId === undefined || taskId === null ? '' : String(taskId).trim());
  if (rawId) {
    const root = base.replace(/\/v\d+[a-z0-9]*$/i, '');
    const submitRoot = String(submitUrl || '').trim().replace(/\/+$/, '');
    for (const template of pathsOf(profile.path)) {
      if (template.includes('{submitUrl}') && !submitRoot) continue;
      const target = template
        .replace(/\{root\}/g, root)
        .replace(/\{submitUrl\}/g, submitRoot)
        .replace(/\{taskId\}/g, encodeURIComponent(rawId));
      push(joinEndpoint(base, target));
    }
  }
  return targets;
}

/** 提交响应 → { spec, taskId, pollTargets }；认不出任务返回 null。 */
export function taskPlanOf(candidate, submission, options = {}) {
  if (!candidate || candidate.kind !== 'task') return null;
  if (candidate.pollUrlFrom === 'location') {
    const location = resolveHttpUrl(options.location, options.submitUrl || baseUrlOf(options.provider) + '/');
    if (!location) return null;
    return { spec: candidate, taskId: taskIdOf(candidate, submission), pollTargets: [location] };
  }
  const taskId = String(options.taskId || taskIdOf(candidate, submission) || '').trim();
  const pollTargets = taskPollTargets(candidate, options.provider, submission, taskId, options.submitUrl);
  if (!taskId && !pollTargets.length) return null;
  return { spec: candidate, taskId, pollTargets };
}

export function thenUrlOf(spec, node, baseUrl) {
  const then = (spec || {}).thenUrl;
  if (!then) return '';
  if (!node || typeof node !== 'object' || Array.isArray(node)) return '';
  const template = String(then.template || '');
  const defaults = then.defaults && typeof then.defaults === 'object' ? then.defaults : {};
  const values = new Map();
  for (const match of template.matchAll(/\{([A-Za-z0-9_.]+)\}/g)) {
    const token = match[1];
    if (values.has(token)) continue;
    const raw = node[token];
    const text = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
    if (text) values.set(token, text);
    else if (Object.prototype.hasOwnProperty.call(defaults, token)) values.set(token, defaults[token]);
    else return '';
  }
  const fill = (segment) => segment.replace(/\{([A-Za-z0-9_.]+)\}/g, (_all, token) => values.get(token));
  const at = template.indexOf('?');
  const pathPart = fill(at >= 0 ? template.slice(0, at) : template);
  const queryPart = at >= 0 ? template.slice(at + 1) : '';
  let query = '';
  if (queryPart) {
    const params = new URLSearchParams();
    for (const pair of queryPart.split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      params.append(fill(eq >= 0 ? pair.slice(0, eq) : pair), fill(eq >= 0 ? pair.slice(eq + 1) : ''));
    }
    query = params.toString();
  }
  const path = query ? pathPart + '?' + query : pathPart;
  if (/^https?:\/\//i.test(path)) return path;
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) return '';
  return base + (path.startsWith('/') ? path : '/' + path);
}

/** 任务结果字段 → 图片候选序列（惰性生成；不下载）。 */
export function* taskResultCandidates(spec, payload, options = {}) {
  const profile = spec || {};
  const basis = taskBasisOf(profile, payload, options.taskId);
  if (basis === undefined || basis === null) return;
  const seen = new Set();
  const fresh = (image) => {
    if (!image) return false;
    const key = image.url || (image.bytes ? image.bytes.length + ':' + Buffer.from(image.bytes).subarray(0, 16).toString('hex') : '');
    if (key && seen.has(key)) return false;
    if (key) seen.add(key);
    return true;
  };
  for (const path of resultPathsOf(profile)) {
    for (const value of valuesOfPath(basis, path)) {
      if (profile.thenUrl !== undefined) {
        const url = thenUrlOf(profile, value, options.baseUrl);
        if (url && fresh({ url })) yield { url };
        continue;
      }
      try {
        const image = profile.resultAs
          ? imageOfPick(value, { as: profile.resultAs }, options)
          : decodeImagePayload(value, null);
        if (fresh(image)) yield image;
      } catch (_error) { /* 换下一条 */ }
    }
  }
  if (!seen.size && profile.scan === true && options.done === true) {
    try {
      const image = decodeImagePayload(basis, null);
      if (fresh(image)) yield image;
    } catch (_error) { /* 兜底也落空 */ }
  }
}

export function taskResultImagesOf(spec, payload, options = {}) {
  return [...taskResultCandidates(spec, payload, options)];
}

export function taskResultImageOf(spec, payload, options = {}) {
  return taskResultCandidates(spec, payload, options).next().value || null;
}

export function viaUrlOf(via, submission, payload) {
  const paths = Array.isArray(via && via.urlPath) ? via.urlPath : [];
  for (const entry of paths) {
    const path = String(entry || '').trim();
    if (!path) continue;
    let value;
    if (path.startsWith('submission.')) value = getPath(submission, path.slice('submission.'.length));
    else if (path.startsWith('payload.')) value = getPath(payload, path.slice('payload.'.length));
    else value = getPath(payload, path);
    const text = value === undefined || value === null ? '' : String(value).trim();
    if (text) return text;
  }
  return '';
}

export function readTaskImage(node, spec) {
  if (node === undefined || node === null) throw new Error((spec && spec.emptyMessage) || DEFAULT_EMPTY_MESSAGE);
  return decodeImagePayload(node, null);
}
