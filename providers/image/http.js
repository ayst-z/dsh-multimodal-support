/**
 * 图像协议公共工具：地址拼接、鉴权、响应读取、图片嗅探、错误归类与凭据脱敏。
 * 本文件是独立实现，不依赖参考包运行时。
 */
import { createHash } from 'node:crypto';
import { providerCustomHeaderList } from '../request-profile.js';

export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;

export const ASPECT_CHOICES = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];

export function aspectLabel(width, height) {
  let a = Math.abs(Number(width) || 0);
  let b = Math.abs(Number(height) || 0);
  if (!a || !b) return '1:1';
  while (b) { const t = a % b; a = b; b = t; }
  return (Number(width) / a) + ':' + (Number(height) / a);
}

export function nearestAspect(width, height, choices = ASPECT_CHOICES) {
  const w = Number(width) || 1024;
  const h = Number(height) || 1024;
  const target = Math.log(w / h);
  let best = choices[0] || '1:1';
  let bestScore = Infinity;
  for (const item of choices || []) {
    const parts = String(item).split(':');
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    if (!a || !b) continue;
    const score = Math.abs(Math.log(a / b) - target);
    if (score < bestScore) { bestScore = score; best = item; }
  }
  return best;
}

export function baseUrlOf(provider) {
  return String((provider && provider.baseUrl) || '').trim().replace(/\/+$/, '');
}

/** 把协议相对路由接到提供商 baseUrl 上；保留 baseUrl 查询串，不被路由覆盖。 */
export function joinEndpoint(base, route) {
  const path = String(route || '').trim();
  const root = String(base || '').trim().replace(/\/+$/, '');
  if (!path || /^https?:\/\//i.test(path) || !root) return path;
  const [withoutHash] = root.split('#');
  const queryAt = withoutHash.indexOf('?');
  const prefix = queryAt === -1 ? withoutHash : withoutHash.slice(0, queryAt);
  const query = queryAt === -1 ? '' : withoutHash.slice(queryAt + 1);
  const target = prefix.replace(/\/+$/, '') + '/' + path.replace(/^\/+/, '');
  if (!query) return target;
  const url = new URL(target);
  const overridden = new Set(url.searchParams.keys());
  for (const [key, value] of new URLSearchParams(query)) {
    if (!overridden.has(key)) url.searchParams.append(key, value);
  }
  return url.toString();
}

export function resolveHttpUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim(), base || undefined);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    url.hash = '';
    return url.href;
  } catch (_error) { return ''; }
}

/* --------------------------------------------------------------- 鉴权 */

export const AUTH_MODES = ['bearer', 'api-key', 'x-key', 'fal-key', 'custom', 'none', 'basic', 'query'];
const AUTH_MODE_SET = new Set(AUTH_MODES);
export const AUTH_HEADER_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
export const AUTH_PREFIX_MAX = 64;
const BLOCKED_AUTH_HEADERS = /^(?:host|cookie|set-cookie|content-length|content-type|transfer-encoding|connection|upgrade|proxy-.+)$/i;

/** 校验 provider.auth；认不出返回 null（表示回落协议默认）。 */
export function normalizeAuthSpec(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const mode = String(raw.mode || '').trim().toLowerCase();
  if (!AUTH_MODE_SET.has(mode)) return null;
  if (mode === 'query') {
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    return /^[A-Za-z0-9_.~-]{1,64}$/.test(name) ? { mode, name } : null;
  }
  if (mode !== 'custom') return { mode };
  const header = typeof raw.header === 'string' ? raw.header.trim() : '';
  if (!AUTH_HEADER_PATTERN.test(header) || BLOCKED_AUTH_HEADERS.test(header)) return null;
  const out = { mode, header };
  const prefix = typeof raw.prefix === 'string'
    ? raw.prefix.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, AUTH_PREFIX_MAX)
    : '';
  if (prefix) out.prefix = prefix;
  return out;
}

/** provider.auth > 协议默认（adapter.defaultAuth）> adapter.authHeader > bearer。 */
export function authSpecOf(provider, adapter) {
  const declared = normalizeAuthSpec(provider && provider.auth);
  if (declared) return declared;
  const native = normalizeAuthSpec(adapter && adapter.defaultAuth);
  if (native) return native;
  const fallback = String((adapter && adapter.authHeader) || '').trim().toLowerCase();
  return { mode: AUTH_MODE_SET.has(fallback) && fallback !== 'custom' ? fallback : 'bearer' };
}

export function authKeyOf(provider) {
  return String((provider && provider.key) || '').trim();
}

/** 按 provider.auth 生成本次请求的鉴权头；query / none 无头。 */
export function authHeaders(provider, adapter) {
  const key = authKeyOf(provider);
  if (!key) return {};
  const spec = authSpecOf(provider, adapter);
  if (spec.mode === 'none' || spec.mode === 'query') return {};
  if (spec.mode === 'basic') return { Authorization: 'Basic ' + Buffer.from(key).toString('base64') };
  if (spec.mode === 'api-key') return { 'api-key': key };
  if (spec.mode === 'x-key') return { 'x-key': key };
  if (spec.mode === 'fal-key') return { Authorization: 'Key ' + key };
  if (spec.mode === 'custom') return { [spec.header]: (spec.prefix || '') + key };
  return { Authorization: 'Bearer ' + key };
}

export function authHeaderNameOf(provider, adapter) {
  const spec = authSpecOf(provider, adapter);
  if (spec.mode === 'custom') return spec.header;
  if (spec.mode === 'api-key' || spec.mode === 'x-key') return spec.mode;
  return spec.mode === 'none' || spec.mode === 'query' ? '' : 'authorization';
}

export function headersFor(provider, multipart, extra, adapter) {
  const auth = authHeaders(provider, adapter);
  const headerName = authHeaderNameOf(provider, adapter).toLowerCase();
  const headers = {};
  const setCaseInsensitive = (name, value) => {
    const lower = String(name).toLowerCase();
    for (const existing of Object.keys(headers)) if (existing.toLowerCase() === lower && existing !== name) delete headers[existing];
    headers[name] = String(value);
  };
  for (const [name, value] of Object.entries(extra || {})) if (String(name).toLowerCase() !== headerName) setCaseInsensitive(name, value);
  for (const entry of providerCustomHeaderList(provider || {})) {
    if (entry.name.toLowerCase() !== headerName) setCaseInsensitive(entry.name, entry.value);
  }
  Object.assign(headers, auth);
  if (!multipart && !Object.keys(headers).some((name) => name.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

/** 在确认目标可信之后，把 query 鉴权凭据拼到 URL 上。 */
export function authenticatedUrl(url, provider, adapter) {
  const spec = authSpecOf(provider, adapter);
  const key = authKeyOf(provider);
  if (spec.mode !== 'query' || !key) return url;
  const target = new URL(url);
  target.searchParams.set(spec.name, key);
  return target.href;
}

export function credentialRef(provider, adapter) {
  const auth = authSpecOf(provider, adapter);
  const key = auth.mode === 'none' ? '' : authKeyOf(provider);
  return createHash('sha256').update(JSON.stringify([auth, key])).digest('hex');
}

/* ---------------------------------------------------------- 凭据脱敏 */

export function credentialText(text, provider, adapter) {
  const key = authKeyOf(provider);
  const value = String(text || '');
  if (!key) return value;
  const variants = new Set([key, encodeURIComponent(key), new URLSearchParams({ k: key }).toString().slice(2)]);
  if (authSpecOf(provider, adapter).mode === 'basic') variants.add(Buffer.from(key).toString('base64'));
  return [...variants].reduce((result, secret) => result.split(secret).join('[redacted]'), value);
}

/** 额外的 key 列表脱敏（用于 apiKey 参数与 provider.key 不一致的场景）。 */
export function redactSecrets(text, secrets) {
  let value = String(text ?? '');
  for (const secret of secrets || []) {
    const key = String(secret || '');
    if (!key) continue;
    const variants = new Set([key, encodeURIComponent(key), new URLSearchParams({ k: key }).toString().slice(2)]);
    variants.add(Buffer.from(key).toString('base64'));
    for (const variant of variants) {
      if (variant) value = value.split(variant).join('[redacted]');
    }
  }
  return value.replace(/(https?:\/\/[^\s<>"'?]+)\?[^\s<>"']+/gi, '$1?[redacted]');
}

export function getPath(node, path) {
  if (!path) return node;
  let current = node;
  for (const key of String(path).split('.')) {
    if (current === null || current === undefined || !Object.hasOwn(current, key)) return null;
    current = current[key];
  }
  return current === undefined ? null : current;
}

/* ------------------------------------------------------------ 响应读取 */

export function headerOf(response, name) {
  const headers = response && response.headers;
  if (!headers) return '';
  try {
    if (typeof headers.get === 'function') return String(headers.get(name) || '');
    const wanted = String(name).toLowerCase();
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === wanted) {
        const value = headers[key];
        return value === undefined || value === null ? '' : String(value);
      }
    }
  } catch (_error) { /* ignore */ }
  return '';
}

export function statusOf(response) {
  const status = Number(response && response.status);
  return Number.isFinite(status) && status > 0 ? status : 200;
}

export function isOk(response) {
  if (!response) return false;
  if (typeof response.ok === 'boolean') return response.ok;
  const status = statusOf(response);
  return status >= 200 && status < 300;
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (typeof value === 'string') return Buffer.from(value);
  return Buffer.alloc(0);
}

/** 读响应体字节；兼容 Web Response 与带 arrayBuffer/json/text 的 stub。 */
export async function readResponseBytes(response, maxBytes = MAX_IMAGE_BYTES) {
  const limit = Number(maxBytes) > 0 ? Number(maxBytes) : MAX_IMAGE_BYTES;
  const declared = Number(headerOf(response, 'content-length'));
  if (Number.isFinite(declared) && declared > limit) throw new Error('响应体超过大小限制');
  let buffer;
  if (response && typeof response.arrayBuffer === 'function') buffer = Buffer.from(await response.arrayBuffer());
  else if (response && typeof response.json === 'function') buffer = Buffer.from(JSON.stringify(await response.json()));
  else if (response && typeof response.text === 'function') buffer = Buffer.from(await response.text());
  else if (response && response.body !== undefined && response.body !== null) buffer = toBuffer(response.body);
  else if (response && response.bytes !== undefined) buffer = toBuffer(response.bytes);
  else buffer = Buffer.alloc(0);
  if (buffer.length > limit) throw new Error('响应体超过大小限制');
  return buffer;
}

export function errorTextOf(value, depth = 0) {
  if (depth > 5 || value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = errorTextOf(item, depth + 1);
      if (text) return text;
    }
    return '';
  }
  if (typeof value !== 'object') return '';
  for (const key of ['message', 'msg', 'Message', 'detail', 'error', 'errors', 'reason', 'logs', 'fail_reason',
    'error_message', 'errorMessage', 'error_msg', 'status_msg', 'error_description', 'title']) {
    if (value[key] === undefined) continue;
    const text = errorTextOf(value[key], depth + 1);
    if (text) return text;
  }
  return '';
}

function cleanUpstreamText(text) {
  return String(text || '').replace(/(https?:\/\/[^\s<>"'?]+)\?[^\s<>"']+/gi, '$1?[redacted]')
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();
}

export function upstreamErrorOf(body, redact = (v) => v) {
  const sources = [body?.error, body?.detail, body?.errors?.[0], body?.Response?.Error,
    body?.ResponseMetadata?.Error, body?.base_resp, body?.output, body];
  const message = sources.map((source) => errorTextOf(source)).find(Boolean) || '';
  const code = [...sources.flatMap((source) => [source?.code, source?.Code, source?.error_code, source?.status_code]), body?.detail?.status]
    .find((value) => (typeof value === 'string' || Number.isFinite(value)) && /^[\w.-]{1,80}$/.test(String(value)));
  const param = body?.error?.param ?? body?.param;
  return {
    message: cleanUpstreamText(redact(message)),
    code: code === undefined ? '' : String(code),
    param: typeof param === 'string' ? param : undefined
  };
}

export function upstreamErrorDetail({ code, message, param }) {
  const field = param && !String(message || '').includes(param) ? '(' + param + ')' : '';
  return [code && '[' + code + ']', message, field].filter(Boolean).join(' ');
}

export function parseUpstreamError(text, redact = (v) => v) {
  const raw = String(text || '').trim();
  try {
    return upstreamErrorOf(JSON.parse(raw), redact);
  } catch (_error) {
    const unusable = /^(?:<|\{\s*"|\[\s*[{\"])/.test(raw) || raw.includes('\ufffd');
    return upstreamErrorOf(unusable ? '' : raw, redact);
  }
}

export async function readUpstreamError(response, { limit = 128 * 1024, redact = (v) => v } = {}) {
  let text = '';
  try { text = (await readResponseBytes(response, limit)).toString('utf8'); } catch (_error) { /* status still usable */ }
  return parseUpstreamError(text, redact);
}

export function classifyFailure(status, detail) {
  const d = typeof detail === 'object' && detail ? detail : parseUpstreamError(detail);
  const message = upstreamErrorDetail(d) || ('HTTP ' + status);
  if (status === 401 || status === 403) return { kind: 'auth', message };
  if (status === 404 || status === 405) return { kind: 'endpoint', message };
  if (status === 413) return { kind: 'payload', message };
  if (status === 429) return { kind: 'rate', message, retryable: true };
  if (status === 408 || status >= 500) return { kind: 'upstream', message, retryable: true };
  return { kind: 'unknown', message, drop: d.param };
}

export async function readJsonResponse(response, maxBytes = 10 * 1024 * 1024, provider, adapter) {
  if (!isOk(response)) {
    const detail = upstreamErrorDetail(await readUpstreamError(response, {
      redact: (value) => credentialText(value, provider, adapter)
    })).slice(0, 600);
    const error = new Error('上游接口返回 HTTP ' + statusOf(response) + (detail ? '：' + detail : ''));
    error.status = statusOf(response);
    error.phase = 'submit';
    throw error;
  }
  const buffer = await readResponseBytes(response, maxBytes);
  try { return JSON.parse(buffer.toString('utf8')); }
  catch (_error) {
    const error = new Error('上游接口返回的不是 JSON');
    error.status = statusOf(response);
    error.phase = 'submit';
    throw error;
  }
}

/* ---------------------------------------------------------- 图片识别 */

function asciiAt(buffer, offset, text) {
  const expected = Buffer.from(String(text), 'latin1');
  if (buffer.length < offset + expected.length) return false;
  for (let index = 0; index < expected.length; index += 1) {
    if (buffer[offset + index] !== expected[index]) return false;
  }
  return true;
}

function pngSizeOf(buffer) {
  if (buffer.length < 24 || !asciiAt(buffer, 0, '\x89PNG\r\n\x1a\n') || !asciiAt(buffer, 12, 'IHDR')) return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function gifSizeOf(buffer) {
  if (buffer.length < 13) return null;
  if (!asciiAt(buffer, 0, 'GIF87a') && !asciiAt(buffer, 0, 'GIF89a')) return null;
  const width = buffer.readUInt16LE(6);
  const height = buffer.readUInt16LE(8);
  return width > 0 && height > 0 ? { width, height } : null;
}

function webpSizeOf(buffer) {
  if (buffer.length < 20 || !asciiAt(buffer, 0, 'RIFF') || !asciiAt(buffer, 8, 'WEBP')) return null;
  const chunk = buffer.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') {
    if (buffer.length < 30) return null;
    return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    if (buffer.length < 25) return null;
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') {
    if (buffer.length < 30) return null;
    return {
      width: (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16)) + 1,
      height: (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16)) + 1
    };
  }
  return null;
}

function isSofMarker(marker) {
  return (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)
    || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
}

function jpegSizeOf(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) { offset++; continue; }
    const marker = buffer[offset + 1];
    if (marker === 0xff) { offset++; continue; }
    if (marker === 0x00 || marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) { offset += 2; continue; }
    if (marker === 0xda) return null;
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2) return null;
    const next = offset + 2 + length;
    if (next > buffer.length) return null;
    if (isSofMarker(marker)) {
      if (length < 8 || offset + 9 > buffer.length) return null;
      const height = buffer.readUInt16BE(offset + 5);
      const width = buffer.readUInt16BE(offset + 7);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    offset = next;
  }
  return null;
}

export function imageSizeOf(buffer) {
  const bytes = toBuffer(buffer);
  try {
    return pngSizeOf(bytes) || gifSizeOf(bytes) || webpSizeOf(bytes) || jpegSizeOf(bytes) || null;
  } catch (_error) { return null; }
}

export function sniffType(buffer) {
  const bytes = toBuffer(buffer);
  const png = bytes.length >= 8 && asciiAt(bytes, 0, '\x89PNG\r\n\x1a\n');
  if (png) return 'image/png';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (asciiAt(bytes, 0, 'RIFF') && asciiAt(bytes, 8, 'WEBP')) return 'image/webp';
  if (asciiAt(bytes, 0, 'GIF87a') || asciiAt(bytes, 0, 'GIF89a')) return 'image/gif';
  return 'application/octet-stream';
}

export function looksLikeImage(buffer) { return imageSizeOf(buffer) !== null; }

export function dataUrlOf(image) {
  if (image && image.preferUrl && image.url) return image.url;
  const buffer = Buffer.isBuffer(image?.buffer) ? image.buffer : Buffer.from(image?.buffer || []);
  return 'data:' + (image?.contentType || 'image/png') + ';base64,' + buffer.toString('base64');
}

/**
 * base64 / data URL / 裸 Buffer → { bytes, contentType }。
 * strict=true 时要求文件头是可识别图片（扫描兜底用）；显式协议字段用 strict=false。
 */
export function base64ToImage(text, { strict = true } = {}) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const dataUrl = /^data:image\/([a-z0-9.+-]+);base64,(.+)$/is.exec(raw);
  const payload = dataUrl ? dataUrl[2] : raw;
  const compact = payload.replace(/\s+/g, '');
  if (!compact || !/^[A-Za-z0-9+/=_-]+$/.test(compact)) return null;
  let buffer;
  try { buffer = Buffer.from(compact.replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }
  catch (_error) { return null; }
  if (!buffer.length) return null;
  if (strict && !looksLikeImage(buffer) && !dataUrl) return null;
  const type = dataUrl ? 'image/' + dataUrl[1].toLowerCase() : sniffType(buffer);
  return { bytes: buffer, contentType: type === 'application/octet-stream' ? 'image/png' : type };
}

function collectStrings(node, out, depth) {
  if (!node || depth > 6 || out.length > 120) return;
  if (typeof node === 'string') { out.push(node); return; }
  if (Buffer.isBuffer(node) || node instanceof Uint8Array) return;
  if (Array.isArray(node)) { for (const item of node) collectStrings(item, out, depth + 1); return; }
  if (typeof node === 'object') for (const key of Object.keys(node)) collectStrings(node[key], out, depth + 1);
}

/** 从任意形状响应中找图：二进制 / base64 / dataURL / URL。 */
export function decodeImagePayload(payload, binary) {
  if (binary) {
    const bytes = toBuffer(binary);
    if (looksLikeImage(bytes)) return { bytes, contentType: sniffType(bytes) };
  }
  if (!payload) throw new Error('生图接口没有返回图片');
  const strings = [];
  collectStrings(payload, strings, 0);
  for (const text of strings) {
    const image = base64ToImage(text, { strict: true });
    if (image) return image;
  }
  for (const text of strings) {
    if (!/^https?:\/\//i.test(text)) continue;
    if (/\.(png|jpe?g|webp|gif)(\?|#|$)/i.test(text)) return { url: text };
  }
  for (const text of strings) if (/^https?:\/\//i.test(text)) return { url: text };
  throw new Error('生图接口返回格式不认识');
}

export function imageContentTypeOf(value) {
  const type = String(value || '').split(';')[0].trim().toLowerCase();
  return /^image\/[a-z0-9.+-]+$/.test(type) ? type : '';
}

export function isImageContent(value) {
  return Boolean(imageContentTypeOf(value));
}