/**
 * 请求发送、可信目标判定、结果下载与异步轮询。
 * 所有网络访问都走调用方传入的 fetchImpl（默认 globalThis.fetch），便于离线单测。
 */
import {
  MAX_IMAGE_BYTES, authHeaders, authHeaderNameOf, authSpecOf, authenticatedUrl, baseUrlOf, credentialRef,
  credentialText, decodeImagePayload, errorTextOf, getPath, headerOf, imageContentTypeOf, isOk, joinEndpoint,
  looksLikeImage, readJsonResponse, readResponseBytes, readUpstreamError, redactSecrets, resolveHttpUrl, sniffType,
  statusOf
} from './http.js';
import { providerCustomHeaderList } from '../request-profile.js';
import {
  DEFAULT_EMPTY_MESSAGE, backoffOf, nextBackoff, outputCandidatesOf, readOutput, readTaskImage,
  resultNodeOf, taskIdOf, taskPlanOf, taskResultCandidates, taskStateOf, viaUrlOf
} from './outputs.js';

export const TOTAL_BUDGET_MS = 340 * 1000;
const MAX_POLL_FAILURES = 4;

/* ------------------------------------------------------------ 时间与取消 */

export function abortErrorOf(signal, deadline) {
  const reason = signal && signal.reason;
  if (signal && signal.aborted) {
    if (reason && reason.name === 'TimeoutError') {
      const error = new Error(reason.message || '操作超时');
      error.name = 'TimeoutError';
      error.code = 'timeout';
      return error;
    }
    const error = new Error(reason instanceof Error ? reason.message : '操作已取消');
    error.name = reason?.name || 'AbortError';
    error.code = 'cancelled';
    return error;
  }
  const error = new Error('生图超时：本次调用已用完全部时间预算。');
  error.name = 'TimeoutError';
  error.code = 'timeout';
  return error;
}

export function checkAbort(signal, deadline) {
  if (signal && signal.aborted) throw abortErrorOf(signal, deadline);
  if (deadline && Date.now() >= deadline) throw abortErrorOf(null, deadline);
}

export function requestSignal(signal, deadline) {
  const remaining = deadline ? Math.max(1, deadline - Date.now()) : 340 * 1000;
  let timeout;
  try { timeout = AbortSignal.timeout(remaining); } catch (_error) { timeout = null; }
  if (signal && timeout && typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout]);
  return signal || timeout || undefined;
}

export function sleepWithSignal(ms, signal, deadline) {
  return new Promise((resolve, reject) => {
    let timer = null;
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); try { reject(abortErrorOf(signal, deadline)); } catch (error) { reject(error); } };
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', fail);
    };
    try { checkAbort(signal, deadline); } catch (error) { reject(error); return; }
    if (signal) signal.addEventListener('abort', fail, { once: true });
    const wait = Math.max(0, Math.min(Number(ms) || 0, deadline ? Math.max(0, deadline - Date.now()) : Infinity));
    timer = setTimeout(done, wait);
  });
}

export function progressOf(onProgress, event) {
  if (typeof onProgress !== 'function') return;
  try { onProgress(event); } catch (_error) { /* 观察者异常不影响请求 */ }
}

/* ------------------------------------------------------------ 可信目标 */

function originOf(url) {
  try { return new URL(url).origin; } catch (_error) { return ''; }
}

function declaredTargetMatches(entries, target) {
  if (!Array.isArray(entries)) return false;
  const host = target.host.toLowerCase();
  const hostname = target.hostname.toLowerCase();
  for (const raw of entries) {
    let entry = String(raw || '').trim().toLowerCase();
    if (!entry) continue;
    if (/^https?:\/\//.test(entry)) {
      try { if (new URL(entry).origin === target.origin) return true; } catch (_error) { /* ignore */ }
      continue;
    }
    if (entry.startsWith('*.')) entry = entry.slice(2);
    else if (entry.startsWith('.')) entry = entry.slice(1);
    if (entry === host || entry === hostname) return true;
  }
  return false;
}

function isTrustedFor(adapter, provider, url, stage) {
  let target;
  try { target = new URL(url); } catch (_error) { return false; }
  const base = resolveHttpUrl(baseUrlOf(provider));
  const baseOrigin = base ? originOf(base) : '';
  if (baseOrigin && target.origin === baseOrigin) return true;
  if (adapter?.operationOrigin && target.origin === adapter.operationOrigin) return true;
  const entries = stage === 'poll'
    ? [...(adapter?.pollOrigins || []), ...(adapter?.trustedPollOrigins || [])]
    : (adapter?.resultAuthOrigins || []);
  return declaredTargetMatches(entries, target);
}

/** 轮询 / 下载阶段的请求头：同源或显式声明信任的目标才带凭据。 */
export function headersForStage(stage, adapter, provider, url) {
  if (!isTrustedFor(adapter, provider, url, stage)) return {};
  const authName = authHeaderNameOf(provider, adapter).toLowerCase();
  const extra = {};
  const source = stage === 'poll' ? adapter?.pollHeaders : null;
  for (const [name, value] of Object.entries(source || {})) {
    if (name.toLowerCase() !== authName) extra[name] = String(value);
  }
  if (stage === 'poll') {
    if (adapter?.id === 'modelscope') extra['X-ModelScope-Task-Type'] = 'image_generation';
  }
  for (const entry of providerCustomHeaderList(provider || {})) {
    const lower = entry.name.toLowerCase();
    if (lower === authName || lower === 'content-type') continue;
    for (const key of Object.keys(extra)) if (key.toLowerCase() === lower) delete extra[key];
    extra[entry.name] = entry.value;
  }
  return { ...extra, ...authHeaders(provider, adapter) };
}

export function finalUrlFor(url, provider, adapter, stage) {
  return isTrustedFor(adapter, provider, url, stage) ? authenticatedUrl(url, provider, adapter) : url;
}

/* ---------------------------------------------------------- 低层请求 */

export async function rawFetch(fetchImpl, url, init) {
  if (typeof fetchImpl !== 'function') throw new Error('当前环境没有可用的 fetch 实现');
  return fetchImpl(url, init);
}

export async function readErrorDetail(response, provider, adapter) {
  const detail = await readUpstreamError(response, {
    redact: (value) => credentialText(value, provider, adapter)
  });
  return { message: detail.message || '', code: detail.code || '', param: detail.param || '' };
}

export function httpErrorText(prefix, response, detail) {
  const status = statusOf(response);
  const code = detail?.code ? '[' + detail.code + '] ' : '';
  const message = detail?.message || '';
  return prefix + status + (message || code ? '：' + (code + message).trim() : '');
}

/**
 * 发出单次提供商请求（相对路径按 provider.baseUrl 拼），不读取响应体。
 * init.body 为 JSON 字符串或 FormData；headers 由调用方给出（已含鉴权）。
 */
export async function sendRequest(ctx, pathOrUrl, { method = 'POST', headers = {}, body, signal } = {}) {
  checkAbort(ctx.signal, ctx.deadline);
  const { provider, adapter, fetchImpl } = ctx;
  const base = baseUrlOf(provider);
  const rawUrl = /^https?:\/\//i.test(String(pathOrUrl)) ? String(pathOrUrl) : joinEndpoint(base, pathOrUrl);
  const submitUrl = resolveHttpUrl(rawUrl);
  if (!submitUrl) throw new Error('提供商提交地址无效');
  const url = authenticatedUrl(submitUrl, provider, adapter);
  const requestHeaders = { ...headers };
  if (body !== undefined && body !== null && !(typeof FormData !== 'undefined' && body instanceof FormData)
    && !Object.keys(requestHeaders).some((name) => name.toLowerCase() === 'content-type')) {
    requestHeaders['Content-Type'] = 'application/json';
  }
  const init = { method, headers: requestHeaders, signal: signal || requestSignal(ctx.signal, ctx.deadline) };
  if (body !== undefined && body !== null && method !== 'GET' && method !== 'HEAD') init.body = body;
  return { response: await rawFetch(fetchImpl, url, init), submitUrl, url };
}

/* ------------------------------------------------------ 结果下载与任务 */

export async function downloadCandidate(ctx, image, base) {
  if (!image) throw new Error('没有可下载的图片结果');
  if (image.bytes) {
    const bytes = Buffer.isBuffer(image.bytes) ? image.bytes : Buffer.from(image.bytes);
    const type = imageContentTypeOf(image.contentType) || sniffType(bytes);
    return { bytes, contentType: type === 'application/octet-stream' ? 'image/png' : type };
  }
  if (!image.url) throw new Error('上游没有返回可下载的图片地址');
  const url = resolveHttpUrl(image.url, base || baseUrlOf(ctx.provider));
  if (!url) throw new Error('上游返回了无效的图片地址');
  const headers = headersForStage('result', ctx.adapter, ctx.provider, url);
  const response = await rawFetch(ctx.fetchImpl, finalUrlFor(url, ctx.provider, ctx.adapter, 'result'), {
    method: 'GET', headers, signal: requestSignal(ctx.signal, ctx.deadline)
  });
  const status = statusOf(response);
  if (!isOk(response) || status === 202 || status === 204) {
    const detail = await readErrorDetail(response, ctx.provider, ctx.adapter);
    throw new Error('下载生成图失败：HTTP ' + status + (detail.message ? '：' + detail.message : ''));
  }
  const bytes = await readResponseBytes(response, MAX_IMAGE_BYTES);
  const contentType = imageContentTypeOf(headerOf(response, 'content-type'));
  if (!bytes.length || (!contentType && !looksLikeImage(bytes))) {
    throw new Error('下载生成图失败：返回内容不是有效图片');
  }
  return { bytes, contentType: contentType || sniffType(bytes) };
}

function taskErrorOf(state, provider, adapter) {
  const status = String(state.status || '').trim();
  const message = String(state.message || '').trim();
  const error = new Error('生图任务失败' + (status ? '（' + status + '）' : '') + (message ? '：' + message : ''));
  error.code = 'task_failed';
  error.phase = 'poll';
  if (status) error.status = status;
  return error;
}

async function readTaskResult(ctx, spec, payload, state, taskId, target, submission, submitUrl) {
  const { provider, adapter } = ctx;
  let source = payload;
  let base = target;
  if (spec.via) {
    if (state.state !== 'success') return null;
    const rawUrl = viaUrlOf(spec.via, submission, null) || viaUrlOf(spec.via, {}, payload);
    const url = resolveHttpUrl(rawUrl, submitUrl) || resolveHttpUrl(rawUrl, target);
    if (!url) return null;
    const headers = { Accept: 'application/json', ...headersForStage('result', adapter, provider, url) };
    const response = await rawFetch(ctx.fetchImpl, finalUrlFor(url, provider, adapter, 'result'), {
      method: 'GET', headers, signal: requestSignal(ctx.signal, ctx.deadline)
    });
    if (!isOk(response)) {
      const detail = await readErrorDetail(response, provider, adapter);
      throw new Error('读取任务结果失败：HTTP ' + statusOf(response) + (detail.message ? '：' + detail.message : ''));
    }
    const bytes = await readResponseBytes(response, spec.via.maxBytes || 64 * 1024 * 1024);
    try { source = JSON.parse(bytes.toString('utf8')); }
    catch (_error) { throw new Error('读取任务结果失败：返回的不是 JSON'); }
    const responseUrl = typeof response.url === 'string' && response.url ? response.url : '';
    base = resolveHttpUrl(responseUrl, url) || url;
  }
  let lastError = null;
  const options = {
    taskId, baseUrl: baseUrlOf(provider), responseUrl: adapter.id === 'custom' ? target : undefined,
    done: state.state === 'success'
  };
  for (const candidate of taskResultCandidates(spec, source, options)) {
    try {
      return await downloadCandidate(ctx, candidate, base);
    } catch (error) {
      if (ctx.signal?.aborted) throw error;
      lastError = error;
    }
  }
  if (state.state === 'success') {
    if (lastError) throw lastError;
    // 节点存在但读不出图时保留 decodeImagePayload 的原始错误
    if (!spec.resultAs && !spec.thenUrl && spec.via && resultNodeOf(source, spec, taskId) !== null) {
      return await downloadCandidate(ctx, readTaskImage(resultNodeOf(source, spec, taskId), spec), base);
    }
  }
  return null;
}

export async function pollTask(ctx) {
  const { provider, adapter, spec, submission, taskId, pollTargets, submitUrl, fetchImpl, signal, onProgress, deadline } = ctx;
  if (!pollTargets || !pollTargets.length) throw new Error('生图接口返回了任务，但没有可用的轮询地址');
  const overrideRaw = Number(provider?.pollIntervalMs);
  const intervalOverride = Number.isFinite(overrideRaw) && overrideRaw >= 0 ? overrideRaw : null;
  const backoff = backoffOf(spec);
  let delay = intervalOverride !== null ? intervalOverride : backoff.startMs;
  let index = 0;
  let failures = 0;
  let lastDownloadError = null;
  let emptyTries = 0;
  while (true) {
    checkAbort(signal, deadline);
    await sleepWithSignal(Math.min(delay, Math.max(0, deadline - Date.now())), signal, deadline);
    checkAbort(signal, deadline);
    const target = pollTargets[index];
    let response = null;
    let payload = null;
    let retryAfterMs = 0;
    try {
      const headers = { Accept: 'application/json', ...headersForStage('poll', adapter, provider, target) };
      response = await rawFetch(fetchImpl, finalUrlFor(target, provider, adapter, 'poll'), {
        method: 'GET', headers, signal: requestSignal(signal, deadline)
      });
      retryAfterMs = Number(headerOf(response, 'retry-after')) > 0 ? Number(headerOf(response, 'retry-after')) * 1000 : 0;
    } catch (error) {
      if (signal?.aborted) throw abortErrorOf(signal, deadline);
      failures += 1;
      if (failures > MAX_POLL_FAILURES) throw new Error('轮询生图任务失败：' + (error?.message || '网络错误'));
      delay = intervalOverride !== null ? intervalOverride : nextBackoff(delay, spec);
      continue;
    }
    const status = statusOf(response);
    if ([404, 405].includes(status) && index + 1 < pollTargets.length) {
      index += 1;
      delay = intervalOverride !== null ? intervalOverride : backoff.startMs;
      continue;
    }
    if (status === 404 && adapter.pollNotFoundPending) {
      delay = intervalOverride !== null ? intervalOverride : nextBackoff(delay, spec);
      continue;
    }
    if (!isOk(response)) {
      const detail = await readErrorDetail(response, provider, adapter);
      if ([408, 429, 500, 502, 503, 504].includes(status) && failures < MAX_POLL_FAILURES) {
        failures += 1;
        delay = intervalOverride !== null ? intervalOverride : Math.max(nextBackoff(delay, spec), retryAfterMs);
        continue;
      }
      const error = new Error('生图任务查询失败：HTTP ' + status + (detail.message ? '：' + detail.message : ''));
      error.code = status === 401 || status === 403 ? 'auth' : 'poll_failed';
      error.status = status;
      error.phase = 'poll';
      throw error;
    }
    try {
      if (spec.pollOutput === 'binary') {
        const bytes = await readResponseBytes(response, spec.maxBytes || MAX_IMAGE_BYTES);
        if (bytes.length && looksLikeImage(bytes)) {
          const type = imageContentTypeOf(headerOf(response, 'content-type')) || sniffType(bytes);
          return { bytes, contentType: type };
        }
        if (bytes.length) throw new Error('轮询结果不是有效的二进制图片');
        if ([202, 204].includes(status)) { delay = intervalOverride !== null ? intervalOverride : nextBackoff(delay, spec); continue; }
      }
      const bytes = await readResponseBytes(response, spec.maxBytes || MAX_IMAGE_BYTES);
      if (!bytes.length && [202, 204].includes(status)) {
        delay = intervalOverride !== null ? intervalOverride : nextBackoff(delay, spec);
        continue;
      }
      try { payload = JSON.parse(bytes.toString('utf8')); }
      catch (_error) {
        failures += 1;
        if (failures > MAX_POLL_FAILURES) {
          const error = new Error('生图任务查询返回的不是 JSON（HTTP ' + status + '）');
          error.code = 'protocol_mismatch';
          error.phase = 'poll';
          throw error;
        }
        delay = intervalOverride !== null ? intervalOverride : nextBackoff(delay, spec);
        continue;
      }
    } catch (error) {
      if (error.code === 'protocol_mismatch' || signal?.aborted) throw error;
      failures += 1;
      if (failures > MAX_POLL_FAILURES) throw error;
      delay = intervalOverride !== null ? intervalOverride : nextBackoff(delay, spec);
      continue;
    }
    if (!payload || typeof payload !== 'object') {
      failures += 1;
      if (failures > MAX_POLL_FAILURES) throw new Error('生图任务查询返回了无效载荷');
      delay = intervalOverride !== null ? intervalOverride : nextBackoff(delay, spec);
      continue;
    }
    const state = taskStateOf(spec, payload, taskId);
    progressOf(onProgress, { phase: 'poll', state: state.state, status: state.status, taskId, attempt: failures });
    if (state.state === 'failure') throw taskErrorOf(state, provider, adapter);
    const done = state.state === 'success';
    if (done || !ctx.waitForSuccess) {
      try {
        const image = await readTaskResult(ctx, spec, payload, state, taskId, target, submission, submitUrl);
        if (image) return { ...image, jobId: taskId || undefined };
        if (done) lastDownloadError = null;
      } catch (error) {
        if (signal?.aborted) throw abortErrorOf(signal, deadline);
        lastDownloadError = error;
        if (done) {
          emptyTries += 1;
          if (emptyTries > 2) throw error;
        }
      }
    }
    if (done) {
      emptyTries += 1;
      if (emptyTries > 2) {
        if (lastDownloadError) throw lastDownloadError;
        const error = new Error(spec.emptyMessage || DEFAULT_EMPTY_MESSAGE);
        error.code = 'image_invalid';
        error.phase = 'download';
        throw error;
      }
    }
    failures = 0;
    delay = intervalOverride !== null ? intervalOverride : Math.max(nextBackoff(delay, spec), retryAfterMs);
  }
}

/* ---------------------------------------------------------- 网关式执行 */

function isJsonLike(bytes) {
  const head = bytes.toString('utf8', 0, Math.min(bytes.length, 64)).trimStart();
  return head.startsWith('{') || head.startsWith('[');
}

function looksLikePreviewImage(bytes) {
  return looksLikeImage(bytes);
}

/**
 * 提交响应按输出描述符候选顺序落地：同步图片 / 任务包络 / Location / 兜底扫描。
 * 用于 openai-images、custom 操作与旧的万能网关。
 */
export async function executeGateway(ctx, built) {
  const { provider, adapter, fetchImpl, signal, onProgress } = ctx;
  const submit = await sendRequest(ctx, built.path, {
    method: built.method || 'POST', headers: built.headers || {}, body: built.body
  });
  const { response, submitUrl } = submit;
  const operation = built.operation || null;
  let activeAdapter = adapter;
  if (operation) {
    activeAdapter = {
      ...adapter,
      operationOrigin: originOf(submitUrl),
      pollOrigins: operation.pollOrigins || [],
      resultAuthOrigins: operation.resultOrigins || [],
      pollHeaders: operation.pollHeaders || undefined,
      pollNotFoundPending: operation.pollNotFoundPending === true
    };
  }
  const location = headerOf(response, 'location');
  const status = statusOf(response);
  const output = built.output || activeAdapter.output;
  const candidates0 = outputCandidatesOf(output);
  const acceptsLocation = candidates0.some((profile) => profile.pollUrlFrom === 'location');
  if (!isOk(response) && !(acceptsLocation && [302, 303, 307, 308].includes(status) && location)) {
    const detail = await readErrorDetail(response, provider, activeAdapter);
    const error = new Error('生图接口返回 HTTP ' + status + (detail.message ? '：' + detail.message : ''));
    error.status = status;
    error.phase = 'submit';
    if (status === 401 || status === 403) error.code = 'auth';
    else if (status === 429) error.code = 'rate_limit';
    else error.code = 'upstream';
    throw error;
  }
  progressOf(onProgress, { phase: 'submit', status });
  const candidates = outputCandidatesOf(output);
  const maxBytes = candidates.length ? Math.max(...candidates.map((item) => Number(item.maxBytes) || MAX_IMAGE_BYTES)) : MAX_IMAGE_BYTES;
  const bytes = await readResponseBytes(response, maxBytes);
  const contentType = headerOf(response, 'content-type');
  let payload = null;
  if (bytes.length && !looksLikePreviewImage(bytes)) {
    try { payload = JSON.parse(bytes.toString('utf8')); } catch (_error) { payload = null; }
  }
  const subCtx = { ...ctx, adapter: activeAdapter, fetchImpl, signal };
  const waitForSuccess = built.waitForSuccess === true || activeAdapter.waitForTaskSuccess === true
    || Boolean(operation && operation.output !== adapter.output && operation.output !== undefined);
  let lastError = null;
  let downloadError = null;
  for (const candidate of candidates) {
    if (candidate.kind === 'task') {
      const plan = taskPlanOf(candidate, payload || {}, { provider, submitUrl, location });
      if (!plan || !plan.pollTargets.length) continue;
      const state = taskStateOf(candidate, payload || {}, plan.taskId);
      if (state.state === 'failure') throw taskErrorOf(state, provider, activeAdapter);
      if (!candidate.via && (state.state === 'success' || !waitForSuccess)) {
        try {
          const image = await readTaskResult(subCtx, candidate, payload || {}, state, plan.taskId, submitUrl, payload || {}, submitUrl);
          if (image) return { ...image, jobId: plan.taskId || undefined, note: built.note };
        } catch (error) {
          if (signal?.aborted) throw abortErrorOf(signal, ctx.deadline);
          downloadError = error;
        }
      }
      progressOf(onProgress, { phase: 'poll', status: state.status, taskId: plan.taskId, state: state.state });
      const result = await pollTask({
        ...subCtx, spec: candidate, submission: payload || {}, taskId: plan.taskId,
        pollTargets: plan.pollTargets, submitUrl,
        waitForSuccess: candidate.via ? true : waitForSuccess,
        fetchImpl, signal, onProgress
      });
      return { ...result, note: built.note };
    }
    let image;
    try {
      image = readOutput(payload, candidate, {
        binary: bytes, contentType, baseUrl: baseUrlOf(provider),
        responseUrl: activeAdapter.id === 'custom' ? submitUrl : undefined
      });
    } catch (error) {
      lastError = error;
      continue;
    }
    try {
      const result = await downloadCandidate(subCtx, image, submitUrl);
      return { ...result, note: built.note };
    } catch (error) {
      if (signal?.aborted) throw abortErrorOf(signal, ctx.deadline);
      downloadError = error;
    }
  }
  if (downloadError) throw downloadError;
  if (lastError) throw lastError;
  if (payload && (payload.task_id || payload.task_status) && !payload.data) {
    throw new Error('该接口返回异步任务。请在自定义操作中配置任务轮询或对应的返回格式描述符。');
  }
  throw new Error(DEFAULT_EMPTY_MESSAGE);
}

/** 发送 JSON 请求并解析响应（用于节点列表、模型 schema、会话创建等辅助调用）。 */
export async function fetchJson(ctx, pathOrUrl, { method = 'GET', headers = {}, body, maxBytes = 10 * 1024 * 1024 } = {}) {
  const sent = await sendRequest(ctx, pathOrUrl, { method, headers, body });
  const payload = await readJsonResponse(sent.response, maxBytes, ctx.provider, ctx.adapter);
  return { payload, response: sent.response, submitUrl: sent.submitUrl };
}

/** 简单 GET 原始响应读取（自定义协议可能返回图片二进制）。 */
export async function readRawResponse(response, maxBytes = MAX_IMAGE_BYTES) {
  return readResponseBytes(response, maxBytes);
}

export { credentialRef };