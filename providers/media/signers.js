// Request signers for providers that authenticate with computed signatures.
import { createHash, createHmac } from 'node:crypto';

const sha256Hex = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const hmacRaw = (key, text) => createHmac('sha256', key).update(text, 'utf8').digest();
const hmacHex = (key, text) => createHmac('sha256', key).update(text, 'utf8').digest('hex');

export function tc3Headers({
  secretId, secretKey, host, body, service, action, version,
  timestamp = Math.floor(Date.now() / 1000), region, contentType = 'application/json; charset=utf-8'
}) {
  if (typeof secretId !== 'string' || !secretId.trim()) throw new Error('Tencent Cloud requires a Secret ID');
  if (typeof secretKey !== 'string' || !secretKey.trim()) throw new Error('Tencent Cloud requires a Secret Key');
  if (typeof body !== 'string') throw new Error('Tencent Cloud requests need a JSON body');
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const signedHeaders = 'content-type;host';
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\n`;
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, sha256Hex(body)].join('\n');
  const scope = `${date}/${service}/tc3_request`;
  const stringToSign = ['TC3-HMAC-SHA256', timestamp, scope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = hmacRaw(hmacRaw(hmacRaw('TC3' + secretKey, date), service), 'tc3_request');
  const signature = hmacHex(signingKey, stringToSign);
  const headers = {
    Host: host,
    'Content-Type': contentType,
    Authorization: `TC3-HMAC-SHA256 Credential=${secretId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'X-TC-Action': action,
    'X-TC-Version': version,
    'X-TC-Timestamp': String(timestamp)
  };
  if (region) headers['X-TC-Region'] = region;
  return headers;
}

export function volcengineHeaders({ accessKey, secretKey, host, pathname, query, body, service, region, now = Date.now() }) {
  if (!accessKey?.trim() || !secretKey?.trim()) throw new Error('Volcengine music requires both an Access Key ID and a Secret Access Key');
  const time = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const date = time.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const contentType = 'application/json';
  const signedHeaders = 'content-type;host;x-content-sha256;x-date';
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\nx-content-sha256:${payloadHash}\nx-date:${time}\n`;
  const canonicalRequest = ['POST', pathname, query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${date}/${region}/${service}/request`;
  const stringToSign = ['HMAC-SHA256', time, scope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = hmacRaw(hmacRaw(hmacRaw(hmacRaw(secretKey, date), region), service), 'request');
  return {
    Host: host,
    'Content-Type': contentType,
    'X-Content-Sha256': payloadHash,
    'X-Date': time,
    Authorization: `HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${hmacHex(signingKey, stringToSign)}`
  };
}

export function xfyunSignedUrl({ url, apiKey, apiSecret, now = Date.now(), method = 'GET' }) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('iFlytek requires an API Key');
  if (typeof apiSecret !== 'string' || !apiSecret.trim()) throw new Error('iFlytek requires an API Secret');
  const target = new URL(url);
  const date = new Date(now).toUTCString();
  const origin = `host: ${target.host}\ndate: ${date}\n${method} ${target.pathname} HTTP/1.1`;
  const signature = createHmac('sha256', apiSecret).update(origin, 'utf8').digest('base64');
  const authorization = Buffer.from(
    `api_key="${apiKey}",algorithm="hmac-sha256",headers="host date request-line",signature="${signature}"`, 'utf8'
  ).toString('base64');
  target.searchParams.set('host', target.host);
  target.searchParams.set('date', date);
  target.searchParams.set('authorization', authorization);
  return target.toString();
}

export function webSocketUrl(baseUrl, path) {
  const url = new URL(baseUrl);
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  url.pathname = path;
  url.search = '';
  return url.toString();
}
