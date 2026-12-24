// HTTP transport, authentication, retries, polling, and media downloads.
import { setTimeout as delay } from 'node:timers/promises';
import { AUDIO_LIMIT, EXTENSION_MIME, MEDIA_OUTPUT_LIMITS, MIB } from './constants.js';
import {
  binaryMedia, decodeMedia, detectedBase64, detectedMedia, readBytes
} from './files.js';
import { pathId, submissionError, taskFailed } from './errors.js';
import { BINARY_OUTPUTS, parseProtocolOutput } from './outputs.js';
import { InlineMedia, normalizeMediaOutput, outputIdOf, setReferenceField } from './template.js';
import { cosyVoiceOutput, doubaoStreamOutput } from './special-outputs.js';

export const MAX_POLL_RETRIES = 5;
export const MAX_DOWNLOAD_RETRIES = 3;
const MAX_RETRY_AFTER_MS = 60 * 1000;

const NATIVE_OUTPUT_TYPES = new Set([
  'minimax-speech', 'minimax-music', 'mimo-tts', 'google-speech', 'google-video',
  'bailian-tts', 'bailian-music', 'bailian-scene-audio',
  'tencent-tts', 'tencent-mureka', 'tencent-vod-music', 'tencent-vod-sfx',
  'doubao-tts', 'doubao-scene-audio', 'doubao-music',
  'kling-audio', 'ace-step-music', 'iflytek-long-tts', 'iflytek-tts',
  'runway', 'runway-seedance', 'openai-videos', 'vllm-omni-video', 'sglang-video',
  'dashscope-video', 'dashscope-wan3', 'seedance-ark', 'kling', 'zhipu-video',
  'minimax-video', 'minimax-video-fast', 'localai-video', 'comfyui-audio', 'comfyui-video'
]);

const AUTH_MODES = new Set(['bearer', 'api-key', 'x-key', 'fal-key', 'custom', 'none', 'basic', 'query']);
const AUTH_HEADER_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const BLOCKED_AUTH_HEADERS = /^(?:host|cookie|set-cookie|content-length|content-type|transfer-encoding|connection|upgrade|proxy-.+)$/i;

export function normalizeAuthSpec(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (AUTH_MODES.has(lower)) return lower === 'query' ? null : { mode: lower };
    if (AUTH_HEADER_PATTERN.test(trimmed) && !BLOCKED_AUTH_HEADERS.test(trimmed)) return { mode: 'custom', header: trimmed };
    return null;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const mode = String(raw.mode || '').trim().toLowerCase();
  if (!AUTH_MODES.has(mode)) return null;
  if (mode === 'query') {
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    return /^[A-Za-z0-9_.~-]{1,64}$/.test(name) ? { mode, name } : null;
  }
  if (mode !== 'custom') return { mode };
  const header = typeof raw.header === 'string' ? raw.header.trim() : '';
  if (!AUTH_HEADER_PATTERN.test(header) || BLOCKED_AUTH_HEADERS.test(header)) return null;
  const result = { mode: 'custom', header };
  const prefix = typeof raw.prefix === 'string'
    ? raw.prefix.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 64) : '';
  if (prefix) result.prefix = prefix;
  return result;
}

export function authSpecOf(connection) {
  return normalizeAuthSpec(connection?.auth) || { mode: 'bearer' };
}

export function authHeaders(connection) {
  const key = String(connection?.key || '').trim();
  if (!key) return {};
  const spec = authSpecOf(connection);
  if (spec.mode === 'none' || spec.mode === 'query') return {};
  if (spec.mode === 'basic') return { Authorization: 'Basic ' + Buffer.from(key).toString('base64') };
  if (spec.mode === 'api-key') return { 'api-key': key };
  if (spec.mode === 'x-key') return { 'x-key': key };
  if (spec.mode === 'fal-key') return { Authorization: 'Key ' + key };
  if (spec.mode === 'custom') return { [spec.header]: (spec.prefix || '') + key };
  return { Authorization: 'Bearer ' + key };
}

export function authenticatedUrl(url, connection) {
  const spec = authSpecOf(connection);
  const key = String(connection?.key || '').trim();
  if (spec.mode !== 'query' || !key) return url;
  const target = new URL(url);
  target.searchParams.set(spec.name, key);
  return target.href;
}

export function createRedactor(connection, credentials = {}) {
  const secrets = new Set();
  const add = (raw) => {
    const value = String(raw ?? '').trim();
    if (!value) return;
    secrets.add(value);
    try { secrets.add(encodeURIComponent(value)); } catch { /* ignore */ }
    try { secrets.add(new URLSearchParams({ k: value }).toString().slice(2)); } catch { /* ignore */ }
    if (authSpecOf(connection).mode === 'basic') {
      try { secrets.add(Buffer.from(value).toString('base64')); } catch { /* ignore */ }
    }
  };
  add(connection?.key);
  for (const value of Object.values(credentials || {})) add(value);
  const ordered = [...secrets].sort((left, right) => right.length - left.length);
  return (input) => {
    let text = String(input ?? '');
    for (const secret of ordered) {
      if (text.includes(secret) && (secret.length >= 3 || text === secret)) text = text.split(secret).join('[redacted]');
    }
    return text;
  };
}

export function httpUrl(value, base) {
  let url;
  try { url = new URL(value, base); } catch { throw new Error('Invalid media endpoint URL'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Invalid media endpoint URL');
  }
  return url;
}

function headerValue(headers, name) {
  if (!headers) return '';
  try {
    if (typeof headers.get === 'function') return String(headers.get(name) || '');
  } catch { return ''; }
  if (typeof headers === 'object') {
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === name.toLowerCase()) return String(headers[key] ?? '');
    }
  }
  return '';
}

export function parseRetryAfter(headers) {
  const raw = headerValue(headers, 'retry-after').trim();
  if (!raw) return 0;
  let ms = 0;
  if (/^\d+(\.\d+)?$/.test(raw)) ms = Math.round(Number(raw) * 1000);
  else {
    const at = Date.parse(raw);
    if (Number.isFinite(at)) ms = at - Date.now();
  }
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.min(Math.round(ms), MAX_RETRY_AFTER_MS);
}

export function retryDelayMs(attempt) {
  const step = Math.max(1, Math.floor(Number(attempt) || 1)) - 1;
  return Math.min(2000 * Math.pow(2, Math.min(step, 16)), 8000);
}

const ERROR_TEXT_KEYS = ['message', 'msg', 'Message', 'detail', 'error', 'errors', 'reason', 'logs', 'fail_reason',
  'error_message', 'errorMessage', 'error_msg', 'status_msg', 'error_description', 'title'];

function errorTextOf(value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = errorTextOf(item, depth + 1);
      if (text) return text;
    }
    return '';
  }
  if (typeof value !== 'object') return '';
  for (const key of ERROR_TEXT_KEYS) {
    if (value[key] === undefined) continue;
    const text = errorTextOf(value[key], depth + 1);
    if (text) return text;
  }
  return '';
}

function scrubUrls(text) {
  return text.replace(/(https?:\/\/[^\s<>"'?]+)\?[^\s<>"']+/gi, '$1?[redacted]')
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();
}

export function upstreamErrorOf(body, redact = (value) => value) {
  const sources = [body?.error, body?.detail, body?.errors?.[0], body?.Response?.Error,
    body?.ResponseMetadata?.Error, body?.base_resp, body];
  const message = sources.map((source) => errorTextOf(source)).find(Boolean) || '';
  const code = [...sources.flatMap((source) => [source?.code, source?.Code, source?.error_code, source?.status_code]), body?.detail?.status]
    .find((value) => (typeof value === 'string' || Number.isFinite(value)) && /^[\w.-]{1,80}$/.test(String(value)));
  const param = body?.error?.param ?? body?.param;
  const field = typeof param === 'string' ? redact(param) : '';
  return {
    body,
    message: scrubUrls(redact(message)),
    code: code === undefined ? '' : redact(String(code)),
    param: /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(field) ? field : undefined
  };
}

export function upstreamErrorDetail({ code, message, param }) {
  const field = param && !message.includes(param) ? `(${param})` : '';
  return [code && `[${code}]`, message, field].filter(Boolean).join(' ');
}

function parseUpstreamText(text, redact) {
  const raw = String(text || '').trim();
  try { return upstreamErrorOf(JSON.parse(raw), redact); } catch {
    const unusable = /^(?:<|\{\s*"|\[\s*[{"])/.test(raw) || raw.includes('\ufffd');
    return upstreamErrorOf(unusable ? '' : raw, redact);
  }
}

export async function readUpstreamError(response, { limit = 128 * 1024, redact = (value) => value } = {}) {
  let text = '';
  try { text = (await readBytes(response, limit)).toString('utf8'); } catch { /* status still matters */ }
  return parseUpstreamText(text, redact);
}

function httpFailure(operation, status, upstream) {
  const detail = upstreamErrorDetail(upstream).slice(0, 600);
  return new Error(`${operation} failed (HTTP ${status})` + (detail ? ': ' + detail : ''));
}

function arkVideoHttpError(upstream, status, method) {
  if (status !== 404) return undefined;
  const submitting = method === 'POST';
  const stage = submitting ? 'Seedance 任务提交' : 'Seedance 任务查询';
  const message = `${stage}失败（HTTP ${status}）`;
  switch (upstream.code) {
    case 'ModelNotOpen': return new Error(message + '。方舟错误码 ModelNotOpen，当前账号尚未开通该模型。');
    case 'InvalidEndpointOrModel.NotFound': return new Error(message + '。方舟错误码 InvalidEndpointOrModel.NotFound，模型或推理接入点不存在，或当前账号无权访问。');
    case 'InvalidEndpointOrModel.ModelIDAccessDisabled': return new Error(message + '。方舟错误码 InvalidEndpointOrModel.ModelIDAccessDisabled，当前账号需使用有权限的推理接入点 ID（ep- 开头）。');
    default:
      if (upstreamErrorDetail(upstream)) return undefined;
      return new Error(message + (submitting
        ? '。重试前请核对 API 地址、模型开通状态和接入权限。'
        : '。请确认当前 API Key 能访问该任务，且任务 ID 仍有效。'));
  }
}

function serializeJsonMedia(data) {
  if (data === undefined || typeof data === 'string') return { body: data };
  const json = JSON.stringify(data, (_key, value) => (value instanceof InlineMedia
    ? value.prefix + value.buffer.toString('base64') : value));
  return { body: json };
}

function jobStatusText(value) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim().toLowerCase() : '';
}

function retryMediaRead(read, signal, pollIntervalMs, phase, onRetry) {
  const limit = phase === 'poll' ? MAX_POLL_RETRIES : MAX_DOWNLOAD_RETRIES;
  let retries = 0;
  async function attempt() {
    signal?.throwIfAborted?.();
    try {
      const result = await read();
      if (retries) onRetry?.(0, limit);
      return result;
    } catch (error) {
      signal?.throwIfAborted?.();
      const transient = error.code === 'media_network' || [408, 429, 500, 502, 503, 504].includes(error.status)
        || (phase === 'poll' && ['media_invalid_json', 'media_unknown_status'].includes(error.code))
        || (phase === 'download' && [202, 204, 404].includes(error.status));
      if (!transient || retries >= limit) {
        if (retries && phase === 'poll') error.message += ` · 轮询重试 (${retries}/${limit})`;
        throw error;
      }
      retries += 1;
      onRetry?.(retries, limit);
      const waitMs = Math.max(pollIntervalMs ?? retryDelayMs(retries), error.retryAfterMs || 0);
      if (waitMs > 0) {
        if (signal) await delay(waitMs, undefined, { signal });
        else await delay(waitMs);
      }
      return attempt();
    }
  }
  return attempt();
}

export async function pollMediaJob(read, spec) {
  const { ready, pending, state, failed, interval = 5000, signal, pollIntervalMs, redact, initial, onRetry } = spec;
  const waiting = new Set([...pending.map(jobStatusText), 'submitted', 'queued', 'waiting', 'pending', 'starting', 'running', 'processing', 'in_progress']);
  function settled(result, submitted = false) {
    const raw = state(result);
    const status = jobStatusText(raw);
    if (status === jobStatusText(ready)) return true;
    if (waiting.has(status)) return false;
    const label = /^[a-z0-9_]{1,40}$/.test(status) ? ` (${redact(String(raw).trim())})` : '';
    const detail = upstreamErrorDetail(upstreamErrorOf(result, redact)).slice(0, 600);
    const reason = label + (detail ? ': ' + detail : '');
    if (/^(failed|failure|fail|error)$/.test(status) || (failed !== undefined && status === jobStatusText(failed))) {
      throw taskFailed('Media provider job failed' + reason);
    }
    if (/^(canceled|cancelled|aborted|expired|rejected)$/.test(status)) {
      throw Object.assign(new Error('Media provider job stopped' + reason), { code: 'task_stopped', submissionState: 'accepted' });
    }
    if (submitted) return false;
    const error = new Error('Media provider job status unconfirmed' + reason);
    if (!result?.error && !result?.errors?.length) error.code = 'media_unknown_status';
    throw error;
  }
  if (initial && settled(initial, true)) return initial;
  let waitMs = initial ? pollIntervalMs ?? interval : undefined;
  for (;;) {
    if (waitMs !== undefined && waitMs > 0) {
      if (signal) await delay(waitMs, undefined, { signal });
      else await delay(waitMs);
    }
    waitMs = pollIntervalMs ?? interval;
    const result = await retryMediaRead(async () => {
      try {
        const value = await read();
        return settled(value) ? value : undefined;
      } catch (error) {
        if (error.code !== 'media_no_status') throw error;
        waitMs = Math.max(waitMs, error.retryAfterMs || 0);
        return undefined;
      }
    }, signal, pollIntervalMs, 'poll', onRetry);
    if (result !== undefined) return result;
  }
}

export function createClient({ baseUrl, headers: extraHeaders, connection, credentials, fetch: fetchImpl, signal, httpError,
  kind, output, referenceFields, pollIntervalMs, onJob, redact }) {
  const base = httpUrl(baseUrl);
  if (base.search || base.hash) throw new Error('Media base URL must not contain a query string or fragment');
  const root = base.href.replace(/\/+$/, '');
  const headers = { ...authHeaders(connection), ...extraHeaders };
  let pendingFields = referenceFields;
  let jobReady = false;
  const describeHttpError = httpError === 'seedance-ark' ? arkVideoHttpError : undefined;

  async function send(url, init, operation, { allowRedirect = false, describeError } = {}) {
    signal?.throwIfAborted?.();
    let response;
    try { response = await fetchImpl(String(url), { ...init, signal }); } catch {
      signal?.throwIfAborted?.();
      throw Object.assign(new Error(`${operation} request failed`), { code: 'media_network' });
    }
    if (response.ok || (allowRedirect && [301, 302, 303, 307, 308].includes(response.status))) return response;
    const { status } = response;
    const upstream = await readUpstreamError(response, { redact });
    const error = (await describeError?.(upstream, status, init.method)) || httpFailure(operation, status, upstream);
    error.message = redact(error.message);
    error.status = status;
    error.retryAfterMs = parseRetryAfter(response.headers);
    if (upstream.code) error.upstreamCode = upstream.code;
    throw error;
  }

  function request(path, data, extraHeaders) {
    const multipart = typeof FormData !== 'undefined' && data instanceof FormData;
    if (data !== undefined && pendingFields) {
      let target = data;
      if (!multipart && typeof target === 'string') {
        try { target = JSON.parse(target); } catch { target = undefined; }
      }
      if (target !== undefined) {
        for (const [name, value] of pendingFields) {
          if (multipart) data.set(name, typeof value === 'string' ? value : JSON.stringify(value));
          else setReferenceField(target, name, value);
        }
        data = target;
      }
      pendingFields = undefined;
    }
    const commonHeaders = { ...headers, ...extraHeaders };
    let init;
    if (data === undefined) {
      init = { method: 'GET', headers: commonHeaders };
    } else if (multipart) {
      init = { method: 'POST', headers: commonHeaders, body: data };
    } else {
      const payload = serializeJsonMedia(data);
      init = { method: 'POST', headers: { 'Content-Type': 'application/json', ...commonHeaders }, body: payload.body };
    }
    return send(authenticatedUrl(`${root}${path}`, connection), { ...init, redirect: 'error' }, 'Media provider', { describeError: describeHttpError });
  }

  async function parseJson(response, limit) {
    const bytes = await readBytes(response, limit);
    try { return JSON.parse(bytes.toString('utf8')); } catch {
      throw Object.assign(new Error('Media provider returned invalid JSON'), {
        code: !bytes.length && [202, 204].includes(response.status) ? 'media_no_status' : 'media_invalid_json',
        retryAfterMs: parseRetryAfter(response.headers)
      });
    }
  }

  const json = async (path, data, extraHeaders, limit = MIB) => parseJson(await request(path, data, extraHeaders), limit);
  const base64Limit = 4 * Math.ceil(MEDIA_OUTPUT_LIMITS[kind] / 3) + MIB;
  const jsonLimit = (type) => {
    if (type === 'minimax-speech' || type === 'minimax-music') return 2 * AUDIO_LIMIT + MIB;
    if (['base64', 'google-speech', 'google-video', 'doubao-scene-audio', 'tencent-tts', 'doubao-tts', 'iflytek-tts'].includes(type)) return base64Limit;
    return MIB;
  };
  const jobJson = (path, data, extraHeaders, limit = MIB) => json(path, data, extraHeaders,
    Math.max(jsonLimit(output?.responseType), limit));

  async function waitForJob(id, read, spec) {
    const taskId = /^[a-zA-Z0-9_-]{1,200}$/.test(id) && redact(id) === id ? id : undefined;
    onJob?.({ taskId, phase: 'poll' });
    const onRetry = (attempt, limit) => onJob?.({ taskId, phase: 'poll', attempt, limit });
    const result = await pollMediaJob(read, { ...spec, signal, pollIntervalMs, redact, onRetry });
    jobReady = true;
    onJob?.({ taskId, phase: 'download' });
    return result;
  }

  async function downloadOnce(target, extension, { authenticated = false, detect = false } = {}) {
    if (typeof target !== 'string' || !target.trim()) throw new Error('Media provider returned no download URL');
    let url = httpUrl(target, `${root}/`);
    const originalUrl = url;
    for (let redirects = 0; redirects < 6; redirects++) {
      const trusted = authenticated && url.origin === base.origin;
      const response = await send(trusted ? authenticatedUrl(url, connection) : url, {
        method: 'GET', redirect: 'manual', headers: trusted ? headers : {}
      }, 'Media download', { allowRedirect: true });
      if (response.ok) {
        if (jobReady && [202, 204].includes(response.status)) {
          await response.body?.cancel?.().catch(() => {});
          throw Object.assign(new Error('Media download is not ready'), {
            status: response.status, retryAfterMs: parseRetryAfter(response.headers)
          });
        }
        if (detect) return detectedMedia(response, kind, extension, url, originalUrl);
        return extension ? binaryMedia(response, extension) : detectedMedia(response, kind, undefined, url, originalUrl);
      }
      const location = response.headers?.get?.('location');
      await response.body?.cancel?.().catch(() => {});
      if (!location) throw new Error('Media download returned an invalid redirect');
      url = httpUrl(location, url);
      const spec = authSpecOf(connection);
      if (trusted && url.origin !== base.origin && spec.mode === 'query') url.searchParams.delete(spec.name);
    }
    throw new Error('Media download returned too many redirects');
  }

  function download(target, extension, options = {}) {
    const read = () => downloadOnce(target, extension, options);
    return jobReady ? retryMediaRead(read, signal, pollIntervalMs, 'download') : read();
  }

  const parseOutput = async (result, spec) => {
    if (NATIVE_OUTPUT_TYPES.has(spec.responseType)) {
      const ctx = {
        get: (url, fallback) => download(url, fallback, { authenticated: true, detect: true }),
        download, waitForJob, json, format: spec.format, responsePath: spec.responsePath
      };
      return parseProtocolOutput(spec.responseType, result, ctx);
    }
    if (spec.responseType === 'base64' || spec.responseType === 'url') {
      if (!spec.responsePath) throw new Error('Unsupported output format: ' + spec.responseType);
      const value = spec.responsePath.split('.').reduce((entry, key) =>
        (entry && typeof entry === 'object' && Object.hasOwn(entry, key) ? entry[key] : undefined), result);
      if (spec.responseType === 'base64') return detectedBase64(value, kind, spec.format);
      return download(value, spec.format, { authenticated: true, detect: true });
    }
    throw new Error('Unsupported output format: ' + spec.responseType);
  };

  async function readOutput(response, spec) {
    if (spec.responseType === 'cosyvoice-speech') return cosyVoiceOutput(response, { sampleRate: 22050 });
    if (spec.responseType === 'doubao-tts-v3') return doubaoStreamOutput(response, { format: spec.format || 'mp3' }, signal);
    if (spec.responseType === 'binary' || BINARY_OUTPUTS.has(spec.responseType)) {
      let responseUrl;
      if (response.url) { try { responseUrl = httpUrl(response.url); } catch { responseUrl = undefined; } }
      return detectedMedia(response, kind, spec.format, responseUrl, responseUrl);
    }
    return parseOutput(await parseJson(response, jsonLimit(spec.responseType)), spec);
  }

  const finalRequest = async (path, data, parse, extraHeaders, limit) => (output
    ? readOutput(await request(path, data, extraHeaders), output)
    : parse(await json(path, data, extraHeaders, limit)));
  const finalBinary = (response, extension) => ((output || !extension)
    ? readOutput(response, { responseType: 'binary', format: extension, ...output })
    : binaryMedia(response, extension));
  const finalJob = (result, parse) => (output ? parseOutput(result, output) : parse());

  return { request, json, jobJson, waitForJob, download, finalRequest, finalBinary, finalJob, readOutput, parseOutput, base, root };
}

export async function fetchWithJob(options) {
  return createClient(options);
}

export function plannedOutput(output, kind, preset, providerId, generatorId, type) {
  const native = output?.responseType === providerId || output?.responseType === generatorId
    || (output?.responseType !== 'binary' && output?.responseType === outputIdOf(generatorId));
  if (!output || native) return undefined;
  return normalizeMediaOutput(output, kind, preset?.audioTypes?.[type]?.returnFormats ?? preset?.returnFormats);
}
