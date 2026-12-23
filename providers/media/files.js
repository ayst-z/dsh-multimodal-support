// Output size limits, media sniffing, and base64/hex decoding.
import {
  EXTENSION_MIME, MEDIA_FORMATS, MEDIA_OUTPUT_LIMITS, MIB
} from './constants.js';

const MIME_EXTENSION = new Map(Object.entries(EXTENSION_MIME).map(([extension, mime]) => [mime, extension]));
for (const [mime, extension] of [
  ['audio/mp4', 'm4a'], ['audio/x-m4a', 'm4a'], ['audio/mp3', 'mp3'], ['audio/x-wav', 'wav'],
  ['audio/wave', 'wav'], ['audio/vnd.wave', 'wav'], ['audio/x-flac', 'flac'], ['audio/x-pcm', 'pcm'],
  ['audio/l16', 'pcm'], ['audio/aacp', 'aac'], ['application/ogg', 'ogg']
]) MIME_EXTENSION.set(mime, extension);

export function oversizedResponse(limit) {
  return new Error(`Media provider response exceeds ${limit / MIB} MiB`);
}

async function responseBody(response, limit) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > limit) {
    await response.body?.cancel?.().catch(() => {});
    throw oversizedResponse(limit);
  }
  return response.body;
}

export async function readBytes(response, limit) {
  const body = await responseBody(response, limit);
  if (!body) return Buffer.alloc(0);
  const reader = body.getReader();
  const pieces = [];
  let total = 0;
  try {
    for (;;) {
      let part;
      try { part = await reader.read(); } catch {
        throw Object.assign(new Error('Media provider response was interrupted'), { code: 'media_network' });
      }
      if (part.done) break;
      total += part.value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        throw oversizedResponse(limit);
      }
      pieces.push(part.value);
    }
    return Buffer.concat(pieces, total);
  } finally {
    reader.releaseLock();
  }
}

export function decodeMedia(data, encoding, limit) {
  if (typeof data !== 'string' || !data) throw new Error('Media provider returned no encoded media');
  const isHex = encoding === 'hex';
  if (data.length > (isHex ? 2 * limit : 4 * Math.ceil(limit / 3))) {
    throw new Error(`Generated media exceeds ${limit / MIB} MiB`);
  }
  const valid = isHex
    ? data.length % 2 === 0 && !/[^0-9a-f]/i.test(data)
    : data.length % 4 !== 1 && /^[a-zA-Z0-9+/]+={0,2}$/.test(data);
  if (!valid) throw new Error('Media provider returned invalid encoded media');
  const bytes = Buffer.from(data, isHex ? 'hex' : 'base64');
  if (bytes.length > limit) throw new Error(`Generated media exceeds ${limit / MIB} MiB`);
  return bytes;
}

export function mediaResult(bytes, extension, extra = {}) {
  if (!bytes?.length) throw new Error('Media provider returned no media');
  return { bytes, extension, contentType: EXTENSION_MIME[extension], ...extra };
}

export function encodedMedia(data, encoding, extension, extra = {}) {
  const limit = MEDIA_FORMATS.video.includes(extension) ? MEDIA_OUTPUT_LIMITS.video : MEDIA_OUTPUT_LIMITS.audio;
  return mediaResult(decodeMedia(data, encoding, limit), extension, extra);
}

const HEADER_HINTS = 4096;

function fileExtension(name) {
  return /\.([a-z0-9]+)$/i.exec(name || '')?.[1].toLowerCase();
}

function urlExtension(url) {
  if (!url) return undefined;
  try { return fileExtension(new URL(url).pathname); } catch { return undefined; }
}

export function responseFilename(disposition) {
  const extended = /(?:^|;)\s*filename\*=utf-8'[^']*'([^;]+)/i.exec(disposition || '')?.[1].trim();
  if (extended) { try { return decodeURIComponent(extended); } catch { /* fall through */ } }
  const plain = /(?:^|;)\s*filename=(?:"([^"]+)"|([^;]+))/i.exec(disposition || '');
  return plain?.[1] || plain?.[2]?.trim();
}

function magicExtension(bytes) {
  const at = (offset, text) => bytes.length >= offset + text.length
    && bytes.toString('latin1', offset, offset + text.length) === text;
  if ((at(0, 'RIFF') || at(0, 'RF64')) && at(8, 'WAVE')) return 'wav';
  if (at(0, 'fLaC')) return 'flac';
  if (at(0, 'OggS')) return bytes.includes('OpusHead', 27) ? 'opus' : 'ogg';
  if (at(0, 'ID3')) return 'mp3';
  if (bytes[0] === 0xff && bytes.length >= 3) {
    if ((bytes[1] & 0xf6) === 0xf0 && (bytes[2] & 0x3c) !== 0x3c) return 'aac';
    if ((bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x18) !== 0x08
        && (bytes[1] & 0x06) !== 0 && (bytes[2] & 0xf0) !== 0xf0 && (bytes[2] & 0x0c) !== 0x0c) return 'mp3';
  }
  if (bytes.length >= 4 && bytes.readUInt32BE(0) === 0x1a45dfa3 && bytes.includes('webm', 4)) return 'webm';
  if (at(4, 'ftyp')) {
    if (at(8, 'qt  ')) return 'mov';
    if (at(8, 'M4A ') || at(8, 'M4B ')) return 'm4a';
    if (/^(?:iso[0-9m]|mp4[0-9]|avc1|M4V |dash)/.test(bytes.toString('latin1', 8, 12))) return 'mp4';
  }
  return undefined;
}

export function detectExtension(kind, bytes, { mime, filename, url, fallback, originalUrl } = {}) {
  const allowed = MEDIA_FORMATS[kind] || [];
  const hints = [fileExtension(filename), MIME_EXTENSION.get(mime), urlExtension(url), urlExtension(originalUrl)];
  const declared = hints.find((extension) => extension && allowed.includes(extension));
  const signature = magicExtension(bytes.subarray(0, HEADER_HINTS));
  if ((signature === 'mp4' && declared === 'm4a') || (signature === 'mp3' && declared === 'aac')) return declared;
  if (signature && allowed.includes(signature)) return signature;
  if (!signature && (declared || allowed.includes(fallback))) return declared || fallback;
  throw new Error('Could not identify a supported ' + kind + ' file in the response.');
}

export function detectedBase64(data, kind, fallback) {
  const prefix = typeof data === 'string' ? /^data:([a-z0-9.+/-]+);base64,/i.exec(data) : null;
  const bytes = decodeMedia(prefix ? data.slice(prefix[0].length) : data, 'base64', MEDIA_OUTPUT_LIMITS[kind]);
  const extension = detectExtension(kind, bytes, { mime: prefix?.[1].toLowerCase(), fallback });
  return mediaResult(bytes, extension);
}

export async function binaryMedia(response, extension) {
  const mime = response.headers?.get?.('content-type')?.split(';')[0].trim().toLowerCase();
  const type = EXTENSION_MIME[extension].split('/')[0];
  if (mime && mime !== 'application/octet-stream' && !mime.startsWith(`${type}/`)
      && !(extension === 'opus' && mime === 'application/ogg')) {
    await response.body?.cancel?.().catch(() => {});
    throw new Error(`Media provider did not return ${type} content`);
  }
  return mediaResult(await readBytes(response, MEDIA_OUTPUT_LIMITS[type]), extension);
}

export async function detectedMedia(response, kind, fallback, url, originalUrl) {
  const mime = response.headers?.get?.('content-type')?.split(';')[0].trim().toLowerCase();
  if (mime && (/^(?:text\/|application\/(?:json$|[^;]+\+json$|xml$))/.test(mime)
      || (/^(audio|video|image)\//.test(mime) && !mime.startsWith(kind + '/')))) {
    await response.body?.cancel?.().catch(() => {});
    throw new Error('Media provider did not return ' + kind + ' content');
  }
  const bytes = await readBytes(response, MEDIA_OUTPUT_LIMITS[kind]);
  const filename = responseFilename(response.headers?.get?.('content-disposition'));
  const extension = detectExtension(kind, bytes, { mime, filename, url, fallback, originalUrl });
  return mediaResult(bytes, extension);
}

export function mediaExtensionOfFile(name) {
  return fileExtension(name);
}
