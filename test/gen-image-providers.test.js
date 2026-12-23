import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IMAGE_ADAPTER_IDS, listImageAdapters, resolveImageAdapterId, imageModelCaps, executeImageApi
} from '../providers/image.js';
import { PROVIDER_PRESETS, presetProtocolOf, presetIdForProvider } from '../providers/image-presets.js';

const KEY = 'test-fake-key-0123456789abcdef';
const MASKED = '[redacted]';

/* 仅含合法 PNG IHDR 的 33 字节桩图：足够让大小/类型嗅探判定为 PNG，不联网、不依赖真实图片文件。 */
function tinyPng(width = 64, height = 64) {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

const PNG = tinyPng(64, 64);
const PNG_B64 = PNG.toString('base64');

function jsonResponse(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  });
}

function bytesResponse(bytes, contentType = 'image/png', status = 200) {
  return new Response(bytes, { status, headers: { 'content-type': contentType } });
}

function lowerHeaders(headers) {
  const out = {};
  if (!headers) return out;
  if (typeof headers.forEach === 'function' && typeof headers.get === 'function') {
    headers.forEach((value, name) => { out[String(name).toLowerCase()] = String(value); });
    return out;
  }
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined && value !== null) out[String(name).toLowerCase()] = String(value);
  }
  return out;
}

/** 记录全部请求的 fetch 桩：handler 返回 Response / {json} / {bytes}，绝不访问网络。 */
function makeFetch(handler) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const record = {
      url: String(url),
      method: String(init.method || 'GET').toUpperCase(),
      headers: lowerHeaders(init.headers),
      body: init.body,
      signal: init.signal
    };
    calls.push(record);
    const out = await handler(record, calls);
    if (out instanceof Response) return out;
    if (out && out.json !== undefined) return jsonResponse(out.json, out.status || 200, out.headers || {});
    if (out && out.bytes !== undefined) return bytesResponse(out.bytes, out.contentType || 'image/png', out.status || 200);
    throw new Error('fetch stub handler returned nothing for ' + record.url);
  };
  return { fetch, calls };
}

function parsedBody(record) {
  assert.equal(typeof record.body, 'string', 'expected a string body');
  return JSON.parse(record.body);
}

function formEntries(form) {
  const out = {};
  for (const [name, value] of form.entries()) {
    (out[name] ||= []).push(value);
  }
  return out;
}

function assertNoSecret(error, secret) {
  assert.ok(!String(error.message).includes(secret), 'error message leaked API key');
}

/* ------------------------------------------------------------------ 元数据 */

test('PROVIDER_PRESETS: 26 项、顺序与协议/预设反查稳定', () => {
  assert.equal(PROVIDER_PRESETS.length, 26);
  assert.deepEqual(PROVIDER_PRESETS.map((p) => p.id), [
    'gemini', 'openai', 'xai', 'recraft', 'ideogram', 'stability', 'together', 'fireworks', 'novita',
    'minimax', 'minimax-cn', 'moss', 'openrouter', 'azure', 'azure-mai', 'bfl', 'fal', 'replicate',
    'volcengine', 'volcengine-plan', 'dashscope', 'dashscope-wanx', 'tencent-tokenhub', 'siliconflow',
    'bigmodel', 'modelscope'
  ]);
  for (const preset of PROVIDER_PRESETS) {
    assert.ok(preset.name && preset.baseUrl, preset.id + ' missing name/baseUrl');
    assert.ok(Array.isArray(preset.models), preset.id + ' models must be an array');
    assert.ok(preset.fields && typeof preset.fields === 'object', preset.id + ' fields missing');
    assert.ok('prompt' in preset.fields && 'negative' in preset.fields);
  }
  assert.deepEqual(presetProtocolOf('openai'), { adapter: 'openai-images', protocolOptions: {} });
  assert.deepEqual(presetProtocolOf('xai'), { adapter: 'openai-images', protocolOptions: { edit: 'none' } });
  assert.deepEqual(presetProtocolOf('azure-mai'), { adapter: 'custom', protocolOptions: {} });
  assert.equal(presetProtocolOf('does-not-exist'), null);
  assert.equal(presetIdForProvider('openai-images', 'https://api.minimax.cn/v1', 'MiniMax 中国'), 'minimax-cn');
  assert.equal(presetIdForProvider('google-gemini', 'https://generativelanguage.googleapis.com/v1beta'), 'gemini');
  assert.equal(presetIdForProvider('custom', 'https://api.fireworks.ai/inference/v1', 'Fireworks AI'), 'fireworks');
  assert.equal(presetIdForProvider('openai-images', 'https://api.openai.com/v1', 'OpenAI'), 'openai');
});

test('适配器清单：18 个 id 稳定，解析兼容 presetId / legacy alias / 主机模型', () => {
  assert.equal(IMAGE_ADAPTER_IDS.length, 18);
  const expected = [
    'google-gemini', 'recraft', 'ideogram', 'stability', 'dashscope-qwen-image', 'dashscope-wanx',
    'a1111', 'comfyui', 'swarmui', 'bfl', 'fal', 'replicate', 'modelscope',
    'openai-responses', 'openrouter-images', 'tokenhub-hy-image', 'openai-chat', 'openai-images'
  ];
  assert.deepEqual([...IMAGE_ADAPTER_IDS], expected);
  const adapters = listImageAdapters();
  assert.deepEqual(adapters.map((item) => item.id), expected);
  for (const item of adapters) {
    assert.deepEqual(Object.keys(item), ['id', 'label', 'async', 'edit']);
    assert.equal(typeof item.label, 'string');
    assert.equal(typeof item.async, 'boolean');
    assert.equal(typeof item.edit, 'boolean');
  }
  assert.equal(resolveImageAdapterId({ presetId: 'gemini' }, ''), 'google-gemini');
  assert.equal(resolveImageAdapterId({ presetId: 'minimax-cn' }, 'MiniMax-H3-Image'), 'openai-images');
  assert.equal(resolveImageAdapterId({ protocol: 'together' }, ''), 'openai-images');
  assert.equal(resolveImageAdapterId({ adapter: 'azure-openai' }, ''), 'openai-images');
  assert.equal(resolveImageAdapterId({ adapter: 'comfyui', baseUrl: 'http://127.0.0.1:8188' }, ''), 'comfyui');
  assert.equal(resolveImageAdapterId({ baseUrl: 'https://api.bfl.ai/v1' }, 'flux-2-pro'), 'bfl');
  assert.equal(resolveImageAdapterId({ baseUrl: 'https://openrouter.ai/api/v1' }, ''), 'openrouter-images');
  assert.equal(resolveImageAdapterId({ baseUrl: 'https://api-inference.modelscope.cn' }, ''), 'modelscope');
  assert.equal(resolveImageAdapterId({ baseUrl: 'https://example.invalid/v1' }, 'gpt-image-1'), 'openai-images');
});

test('imageModelCaps: 尺寸、质量、负面词与编辑能力', () => {
  const xai = imageModelCaps({ presetId: 'xai', baseUrl: 'https://api.x.ai/v1' }, 'grok-imagine-image-2.0');
  assert.equal(xai.adapterId, 'openai-images');
  assert.equal(xai.canEdit, false);
  assert.equal(xai.sizeControl, 'aspect');
  assert.deepEqual(xai.sizeOptions, ['1k', '2k']);
  assert.equal(xai.qualityMode, 'unsupported');
  assert.equal(xai.supportsNegative, true);

  const gpt = imageModelCaps({ presetId: 'openai', baseUrl: 'https://api.openai.com/v1' }, 'gpt-image-1');
  assert.equal(gpt.adapterId, 'openai-images');
  assert.equal(gpt.canEdit, true);
  assert.equal(gpt.sizeControl, 'wh');
  assert.equal(gpt.qualityMode, 'auto');
  assert.deepEqual(gpt.qualityOptions, ['off', 'low', 'medium', 'high', 'auto']);
  assert.equal(gpt.supportsNegative, false);

  const ideo = imageModelCaps({ presetId: 'ideogram', baseUrl: 'https://api.ideogram.ai' }, 'ideogram-4-6');
  assert.equal(ideo.adapterId, 'ideogram');
  assert.equal(ideo.canEdit, true);
  assert.equal(ideo.qualityMode, 'auto');
  assert.ok(ideo.qualityOptions.includes('very_low'));
  assert.equal(ideo.supportsNegative, true);
  const ideoLegacy = imageModelCaps({ presetId: 'ideogram', baseUrl: 'https://api.ideogram.ai' }, 'ideogram-3');
  assert.equal(ideoLegacy.canEdit, false);
  assert.ok(ideoLegacy.qualityOptions.includes('turbo'));

  const wan = imageModelCaps({ presetId: 'dashscope-wanx', baseUrl: 'https://dashscope.aliyuncs.com/api/v1' }, 'wan2.7-image');
  assert.equal(wan.adapterId, 'dashscope-wanx');
  assert.equal(wan.canEdit, true);
  assert.equal(wan.sizeControl, 'preset');
  const wan26 = imageModelCaps({ presetId: 'dashscope-wanx', baseUrl: 'https://dashscope.aliyuncs.com/api/v1' }, 'wan2.6-t2i');
  assert.equal(wan26.canEdit, false);

  const chat = imageModelCaps({ protocol: 'openai-chat', baseUrl: 'https://relay.test/v1' }, 'relay-image');
  assert.equal(chat.adapterId, 'openai-chat');
  assert.equal(chat.sizeControl, 'prompt');
  assert.equal(chat.canEdit, true);
});

/* ------------------------------------------------------------ openai-images */

test('openai-images: minimax-cn 预设使用 aspect_ratio + area，负面词拼进提示词', async () => {
  const { fetch, calls } = makeFetch(() => ({ json: { data: [{ b64_json: PNG_B64 }] } }));
  const result = await executeImageApi({
    kind: 'generate',
    provider: { presetId: 'minimax-cn', baseUrl: 'https://api.minimax.cn/v1' },
    model: 'MiniMax-H3-Image', apiKey: KEY, prompt: 'a cat', negativePrompt: 'blurry', size: '1024x1024', quality: 'high', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(result.contentType, 'image/png');
  assert.equal(result.generated, '64x64');
  assert.equal(result.size, '1024x1024');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, 'https://api.minimax.cn/v1/images/generations');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  assert.equal(calls[0].headers['content-type'], 'application/json');
  const body = parsedBody(calls[0]);
  assert.equal(body.prompt, 'a cat\n\nAvoid: blurry');
  assert.equal(body.model, 'MiniMax-H3-Image');
  assert.equal(body.aspect_ratio, '1:1');
  assert.equal(body.area, '1K');
  assert.equal(body.size, undefined);
  assert.equal(body.quality, undefined);
});

test('openai-images: edits 走 multipart，字段模板与文件字段正确', async () => {
  const { fetch, calls } = makeFetch(() => ({ json: { data: [{ b64_json: PNG_B64 }] } }));
  const result = await executeImageApi({
    kind: 'edit',
    provider: { presetId: 'openai', baseUrl: 'https://api.openai.com/v1' },
    model: 'gpt-image-1', apiKey: KEY, prompt: 'make it blue', negativePrompt: 'red', size: '1024x1024', quality: 'high',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'input.png' }], fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/images/edits');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  assert.equal(calls[0].headers['content-type'], undefined);
  assert.ok(calls[0].body instanceof FormData);
  const form = calls[0].body;
  assert.equal(form.get('prompt'), 'make it blue');
  assert.equal(form.get('model'), 'gpt-image-1');
  assert.equal(form.get('size'), '1024x1024');
  assert.equal(form.get('quality'), 'high');
  const file = form.get('image[]');
  assert.ok(file && typeof file === 'object');
  assert.equal(file.type, 'image/png');
  assert.equal(file.name, 'input.png');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), PNG);
});

test('openai-images: protocolOptions.edit=none 时 canEdit=false 且编辑请求被拒绝、不发网络请求', async () => {
  const provider = {
    adapter: 'openai-images', baseUrl: 'https://api.together.xyz/v1', protocolOptions: { edit: 'none' }
  };
  const caps = imageModelCaps(provider, 'black-forest-labs/FLUX.1-schnell');
  assert.equal(caps.adapterId, 'openai-images');
  assert.equal(caps.canEdit, false);
  let called = false;
  const fetch = async () => { called = true; return jsonResponse({}); };
  await assert.rejects(() => executeImageApi({
    kind: 'edit', provider, model: 'black-forest-labs/FLUX.1-schnell', apiKey: KEY, prompt: 'x', fetch,
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'a.png' }]
  }), /不支持图生图/);
  assert.equal(called, false);
});

/* -------------------------------------------------------------- 原生同步协议 */

test('google-gemini: x-goog-api-key、parts 文本包装、aspectRatio/imageSize 与 inlineData 解析', async () => {
  const { fetch, calls } = makeFetch(() => ({
    json: { candidates: [{ content: { parts: [{ thought: true, inlineData: { mimeType: 'image/png', data: PNG_B64 } }, { inlineData: { mimeType: 'image/png', data: PNG_B64 } }] } }] }
  }));
  const result = await executeImageApi({
    kind: 'generate',
    provider: { presetId: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
    model: 'gemini-3.1-flash-image', apiKey: KEY, prompt: 'sunset', negativePrompt: 'blur', size: '1024x1024', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent');
  assert.equal(calls[0].headers['x-goog-api-key'], KEY);
  assert.equal(calls[0].headers.authorization, undefined);
  const body = parsedBody(calls[0]);
  assert.deepEqual(body.contents, [{ role: 'user', parts: [{ text: 'sunset\n\nAvoid: blur' }] }]);
  assert.deepEqual(body.generationConfig.responseModalities, ['TEXT', 'IMAGE']);
  assert.deepEqual(body.generationConfig.imageConfig, { aspectRatio: '1:1', imageSize: '1K' });
  assert.equal('model' in body, false);
});

test('google-gemini: 编辑时参考图放在文本前，thought 部件被跳过', async () => {
  const { fetch, calls } = makeFetch(() => ({
    json: { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG_B64 } }] } }] }
  }));
  const result = await executeImageApi({
    kind: 'edit',
    provider: { presetId: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
    model: 'gemini-3.1-flash-image', apiKey: KEY, prompt: 'add stars',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'in.png' }], fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  const body = parsedBody(calls[0]);
  assert.equal(body.contents[0].parts.length, 2);
  assert.deepEqual(body.contents[0].parts[0], { inlineData: { mimeType: 'image/png', data: PNG_B64 } });
  assert.deepEqual(body.contents[0].parts[1], { text: 'add stars' });
  assert.equal(body.generationConfig.imageConfig, undefined);
});

test('dashscope-qwen-image: 生成与编辑的原生多模态消息形状', async () => {
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://cdn.test/qwen/out.png') return { bytes: PNG };
    return { json: { output: { choices: [{ message: { content: [{ image: 'https://cdn.test/qwen/out.png' }] } }] } } };
  });
  const provider = { presetId: 'dashscope', baseUrl: 'https://dashscope.aliyuncs.com/api/v1' };
  const generated = await executeImageApi({
    kind: 'generate', provider, model: 'qwen-image-3.0', apiKey: KEY, prompt: 'dog', negativePrompt: 'cat', size: '1024x1024', fetch
  });
  assert.deepEqual(Buffer.from(generated.bytes), PNG);
  const genBody = parsedBody(calls[0]);
  assert.equal(calls[0].url, 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  assert.deepEqual(genBody.input.messages[0].content, [{ text: 'dog\n\nAvoid: cat' }]);
  assert.equal(genBody.model, 'qwen-image-3.0');
  assert.deepEqual(genBody.parameters, { negative_prompt: 'cat', n: 1, size: '1024*1024' });
  assert.equal(genBody.input.messages[0].role, 'user');

  const edited = await executeImageApi({
    kind: 'edit', provider, model: 'qwen-image-3.0', apiKey: KEY, prompt: 'add hat', negativePrompt: 'ignore me', size: '1024x1024',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'in.png' }], fetch
  });
  assert.deepEqual(Buffer.from(edited.bytes), PNG);
  const editBody = parsedBody(calls[2]);
  assert.deepEqual(editBody.input.messages[0].content, [
    { image: 'data:image/png;base64,' + PNG_B64 },
    { text: 'add hat\n\nAvoid: ignore me' }
  ]);
  // 编辑不发送 parameters.negative_prompt 字段，但提示词里仍折叠 Avoid 文本（与参考协议一致）
  assert.equal(editBody.parameters.negative_prompt, undefined);
  assert.equal(editBody.parameters.size, undefined);
  assert.equal(editBody.parameters.n, 1);
});

test('dashscope-wanx: 老接口提交带异步头，轮询任务到出图并下载', async () => {
  let polls = 0;
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis') {
      return { json: { output: { task_id: 'wan-1', task_status: 'PENDING' } } };
    }
    if (record.url === 'https://dashscope.aliyuncs.com/api/v1/tasks/wan-1') {
      polls += 1;
      return { json: { output: polls === 1
        ? { task_id: 'wan-1', task_status: 'RUNNING' }
        : { task_id: 'wan-1', task_status: 'SUCCEEDED', results: [{ url: 'https://cdn.test/wan/out.png' }] } } };
    }
    if (record.url === 'https://cdn.test/wan/out.png') return { bytes: PNG };
    throw new Error('unexpected request ' + record.url);
  });
  const progress = [];
  const result = await executeImageApi({
    kind: 'generate',
    provider: { presetId: 'dashscope-wanx', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', pollIntervalMs: 1 },
    model: 'wanx2.1-t2i-turbo', apiKey: KEY, prompt: '夜雨', negativePrompt: 'lowres', size: '1280x1280', fetch,
    onProgress: (event) => progress.push(event.phase)
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.ok(polls >= 2);
  const submit = calls[0];
  assert.equal(submit.method, 'POST');
  assert.equal(submit.headers['x-dashscope-async'], 'enable');
  assert.equal(submit.headers.authorization, 'Bearer ' + KEY);
  const body = parsedBody(submit);
  assert.equal(body.input.prompt, '夜雨');
  assert.equal(body.input.negative_prompt, 'lowres');
  assert.equal(body.model, 'wanx2.1-t2i-turbo');
  assert.deepEqual(body.parameters, { n: 1, size: '1280*1280' });
  const pollCalls = calls.filter((c) => c.url.includes('/tasks/wan-1'));
  assert.equal(pollCalls[0].method, 'GET');
  assert.equal(pollCalls[0].headers.authorization, 'Bearer ' + KEY);
  assert.ok(progress.includes('poll'));
});

test('stability: 二进制图片响应、multipart 表单与 SD3 编辑附加字段', async () => {
  const { fetch, calls } = makeFetch(() => ({ bytes: PNG }));
  const result = await executeImageApi({
    kind: 'generate', provider: { presetId: 'stability', baseUrl: 'https://api.stability.ai' },
    model: 'core', apiKey: KEY, prompt: 'mountain', negativePrompt: 'text', size: '1024x1024', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(result.contentType, 'image/png');
  assert.equal(calls[0].url, 'https://api.stability.ai/v2beta/stable-image/generate/core');
  assert.equal(calls[0].headers.accept, 'image/*');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  assert.ok(calls[0].body instanceof FormData);
  const genForm = calls[0].body;
  assert.equal(genForm.get('prompt'), 'mountain');
  assert.equal(genForm.get('negative_prompt'), 'text');
  assert.equal(genForm.get('output_format'), 'png');
  assert.equal(genForm.get('aspect_ratio'), '1:1');

  const edited = await executeImageApi({
    kind: 'edit', provider: { presetId: 'stability', baseUrl: 'https://api.stability.ai' },
    model: 'sd3.5-large', apiKey: KEY, prompt: 'add snow',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'snow.png' }], fetch
  });
  assert.deepEqual(Buffer.from(edited.bytes), PNG);
  const editCall = calls[1];
  assert.equal(editCall.url, 'https://api.stability.ai/v2beta/stable-image/generate/sd3');
  const editForm = editCall.body;
  assert.equal(editForm.get('model'), 'sd3.5-large');
  assert.equal(editForm.get('mode'), 'image-to-image');
  assert.equal(editForm.get('strength'), '0.5');
  assert.equal(editForm.get('aspect_ratio'), null);
  const file = editForm.get('image');
  assert.ok(file && file.type === 'image/png');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), PNG);
});

test('recraft / ideogram: 请求形状与响应解析', async () => {
  const { fetch, calls } = makeFetch((record) => {
    if (record.url.endsWith('/recraft.png') || record.url.endsWith('/ideogram.png')) return { bytes: PNG };
    if (record.url === 'https://external.api.recraft.ai/v1/images/generations') {
      return { json: { data: [{ url: 'https://cdn.test/recraft.png' }] } };
    }
    if (record.url === 'https://api.ideogram.ai/v2/image/generate/ideogram-3') {
      return { json: { data: [{ url: 'https://cdn.test/ideogram.png' }] } };
    }
    throw new Error('unexpected ' + record.url);
  });
  const recraft = await executeImageApi({
    kind: 'generate', provider: { presetId: 'recraft', baseUrl: 'https://external.api.recraft.ai/v1' },
    model: 'recraftv3', apiKey: KEY, prompt: 'logo', negativePrompt: 'text', size: '1024x1024', fetch
  });
  assert.deepEqual(Buffer.from(recraft.bytes), PNG);
  assert.equal(calls[0].url, 'https://external.api.recraft.ai/v1/images/generations');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  const recraftBody = parsedBody(calls[0]);
  assert.deepEqual(recraftBody, {
    model: 'recraftv3', prompt: 'logo\n\nAvoid: text', n: 1, response_format: 'url', size: '1024x1024'
  });
  assert.equal(calls[1].headers.authorization, undefined);

  const ideogram = await executeImageApi({
    kind: 'generate', provider: { presetId: 'ideogram', baseUrl: 'https://api.ideogram.ai' },
    model: 'ideogram-3', apiKey: KEY, prompt: 'poster', negativePrompt: 'blur', quality: 'turbo', size: '1024x1024', fetch
  });
  assert.deepEqual(Buffer.from(ideogram.bytes), PNG);
  const ideoCall = calls[2];
  assert.equal(ideoCall.url, 'https://api.ideogram.ai/v2/image/generate/ideogram-3');
  assert.equal(ideoCall.headers['api-key'], KEY);
  assert.equal(ideoCall.headers.authorization, undefined);
  assert.ok(ideoCall.body instanceof FormData);
  assert.equal(ideoCall.body.get('prompt'), 'poster');
  assert.equal(ideoCall.body.get('negative_prompt'), 'blur');
  assert.equal(ideoCall.body.get('num_images'), '1');
  assert.equal(ideoCall.body.get('rendering_speed'), 'TURBO');
  assert.equal(ideoCall.body.get('aspect_ratio'), '1x1');
});

/* --------------------------------------------------------------- 异步任务 */

test('bfl: x-key 鉴权、提交 / 轮询 / 结果下载，轮询头同源带凭据、CDN 不带', async () => {
  let polls = 0;
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://api.bfl.ai/v1/flux-2-pro') {
      return { json: { id: 'bfl-1', polling_url: 'https://api.bfl.ai/v1/get_result?id=bfl-1', status: 'Task queued' } };
    }
    if (record.url === 'https://api.bfl.ai/v1/get_result?id=bfl-1') {
      polls += 1;
      return polls === 1
        ? { json: { id: 'bfl-1', status: 'Pending' } }
        : { json: { id: 'bfl-1', status: 'Ready', result: { sample: 'https://cdn.test/bfl/out.png' } } };
    }
    if (record.url === 'https://cdn.test/bfl/out.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'generate', provider: { presetId: 'bfl', baseUrl: 'https://api.bfl.ai/v1', pollIntervalMs: 1 },
    model: 'flux-2-pro', apiKey: KEY, prompt: 'glass', negativePrompt: 'noise', size: '512x512', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.ok(polls >= 2);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers['x-key'], KEY);
  assert.equal(calls[0].headers.authorization, undefined);
  const body = parsedBody(calls[0]);
  assert.equal(body.prompt, 'glass\n\nAvoid: noise');
  assert.equal(body.width, 512);
  assert.equal(body.height, 512);
  assert.equal(body.output_format, 'png');
  assert.equal(calls[1].method, 'GET');
  assert.equal(calls[1].headers['x-key'], KEY);
  assert.equal(calls.at(-1).headers['x-key'], undefined);
});

test('fal: Key 鉴权、flux-2-pro 路由、状态轮询、via 二次 GET 与结果下载', async () => {
  let polls = 0;
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://queue.fal.run/fal-ai/flux-2-pro') {
      return { json: {
        request_id: 'fal-1',
        status_url: 'https://queue.fal.run/fal-ai/flux-2-pro/requests/fal-1/status',
        response_url: 'https://queue.fal.run/fal-ai/flux-2-pro/requests/fal-1'
      } };
    }
    if (record.url === 'https://queue.fal.run/fal-ai/flux-2-pro/requests/fal-1/status') {
      polls += 1;
      return { json: { status: polls === 1 ? 'IN_PROGRESS' : 'COMPLETED' } };
    }
    if (record.url === 'https://queue.fal.run/fal-ai/flux-2-pro/requests/fal-1') {
      return { json: { images: [{ url: 'https://cdn.test/fal/out.png' }] } };
    }
    if (record.url === 'https://cdn.test/fal/out.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'generate', provider: { presetId: 'fal', baseUrl: 'https://queue.fal.run', pollIntervalMs: 1 },
    model: 'fal-ai/flux-2-pro', apiKey: KEY, prompt: 'neon', negativePrompt: 'blur', size: '1024x1024', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.ok(polls >= 2);
  assert.equal(calls[0].headers.authorization, 'Key ' + KEY);
  const body = parsedBody(calls[0]);
  assert.equal(body.prompt, 'neon\n\nAvoid: blur');
  assert.equal(body.output_format, 'jpeg');
  assert.deepEqual(body.image_size, { width: 1024, height: 1024 });
  assert.equal('num_images' in body, false);
  assert.equal('model' in body, false);
  const statusCall = calls.find((c) => c.url.endsWith('/status'));
  const viaCall = calls.find((c) => c.url === 'https://queue.fal.run/fal-ai/flux-2-pro/requests/fal-1');
  assert.equal(statusCall.headers.authorization, 'Key ' + KEY);
  assert.equal(viaCall.headers.authorization, 'Key ' + KEY);
  assert.equal(calls.at(-1).headers.authorization, undefined);
});

test('replicate: Input schema 决定参考图/尺寸字段，urls.get 轮询到 output 下载', async () => {
  let polls = 0;
  const schema = {
    latest_version: { openapi_schema: { components: { schemas: { Input: { properties: {
      prompt: { type: 'string' }, width: { type: 'integer' }, height: { type: 'integer' },
      input_image: { type: 'string', format: 'uri' }
    } } } } } }
  };
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://api.replicate.com/v1/models/black-forest-labs/flux-2-pro') return { json: schema };
    if (record.url === 'https://api.replicate.com/v1/models/black-forest-labs/flux-2-pro/predictions') {
      return { json: { id: 'rp-1', status: 'starting', urls: { get: 'https://api.replicate.com/v1/predictions/rp-1' } } };
    }
    if (record.url === 'https://api.replicate.com/v1/predictions/rp-1') {
      polls += 1;
      return polls === 1
        ? { json: { id: 'rp-1', status: 'processing', output: [] } }
        : { json: { id: 'rp-1', status: 'succeeded', output: ['https://cdn.test/replicate/out.png'] } };
    }
    if (record.url === 'https://cdn.test/replicate/out.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'edit', provider: { presetId: 'replicate', baseUrl: 'https://api.replicate.com/v1', pollIntervalMs: 1 },
    model: 'black-forest-labs/flux-2-pro', apiKey: KEY, prompt: 'robot', negativePrompt: 'blurry', size: '512x512',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'in.png' }], fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.ok(polls >= 2);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].url, 'https://api.replicate.com/v1/models/black-forest-labs/flux-2-pro');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  const submit = calls.find((c) => c.url.endsWith('/predictions') && c.method === 'POST');
  assert.equal(submit.headers.authorization, 'Bearer ' + KEY);
  const body = parsedBody(submit);
  assert.equal(body.input.prompt, 'robot\n\nAvoid: blurry');
  assert.equal(body.input.width, 512);
  assert.equal(body.input.height, 512);
  assert.equal(body.input.input_image, 'data:image/png;base64,' + PNG_B64);
  const pollCall = calls.find((c) => c.url.endsWith('/predictions/rp-1'));
  assert.equal(pollCall.headers.authorization, 'Bearer ' + KEY);
  assert.equal(calls.at(-1).headers.authorization, undefined);
});

test('异步任务失败：返回失败状态时报错且错误文案脱敏', async () => {
  const { fetch } = makeFetch((record) => {
    if (record.url === 'https://api.bfl.ai/v1/flux-2-pro') {
      return { json: { id: 'b-err', polling_url: 'https://api.bfl.ai/v1/get_result?id=b-err' } };
    }
    if (record.url.startsWith('https://api.bfl.ai/v1/get_result')) {
      return { json: { id: 'b-err', status: 'Error', detail: 'bad credential ' + KEY } };
    }
    throw new Error('unexpected ' + record.url);
  });
  await assert.rejects(() => executeImageApi({
    kind: 'generate', provider: { presetId: 'bfl', baseUrl: 'https://api.bfl.ai/v1', pollIntervalMs: 1 },
    model: 'flux-2-pro', apiKey: KEY, prompt: 'x', fetch
  }), (error) => {
    assert.match(error.message, /生图任务失败/);
    assert.match(error.message, /ERROR/);
    assertNoSecret(error, KEY);
    assert.ok(error.message.includes(MASKED));
    return true;
  });
});

/* ---------------------------------------------------- OpenAI 系 / 网关协议 */

test('openrouter-images: body / input_references 与 data[0].b64_json + media_type 解析', async () => {
  const { fetch, calls } = makeFetch(() => ({ json: { data: [{ b64_json: PNG_B64, media_type: 'image/png' }] } }));
  const result = await executeImageApi({
    kind: 'edit', provider: { presetId: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1' },
    model: 'google/gemini-3.1-flash-image', apiKey: KEY, prompt: 'cat', negativePrompt: 'ugly', size: '1024x1024',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'in.png' }], fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(result.contentType, 'image/png');
  assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/images');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  const body = parsedBody(calls[0]);
  assert.equal(body.prompt, 'cat\n\nAvoid: ugly');
  assert.equal(body.model, 'google/gemini-3.1-flash-image');
  assert.equal(body.n, 1);
  assert.equal(body.output_format, 'png');
  assert.equal(body.aspect_ratio, '1:1');
  assert.equal(body.resolution, '1K');
  assert.deepEqual(body.input_references, [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' + PNG_B64 } }]);
});

test('openai-chat: 尺寸写入提示词，messages content 为字符串，从 content 内 data URL 解析图片', async () => {
  const content = 'Here you go:\n![img](data:image/png;base64,' + PNG_B64 + ')';
  const { fetch, calls } = makeFetch(() => ({ json: { choices: [{ message: { content } }] } }));
  const result = await executeImageApi({
    kind: 'generate', provider: { protocol: 'openai-chat', baseUrl: 'https://relay.test/v1' },
    model: 'gpt-image-relay', apiKey: KEY, prompt: 'paper boat', negativePrompt: 'photo', size: '1024x1024', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(result.contentType, 'image/png');
  assert.match(result.note, /该模型不接收尺寸参数/);
  assert.equal(calls[0].url, 'https://relay.test/v1/chat/completions');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  const body = parsedBody(calls[0]);
  assert.deepEqual(body.modalities, ['image', 'text']);
  assert.equal(body.model, 'gpt-image-relay');
  assert.equal(body.messages[0].role, 'user');
  assert.equal(body.messages[0].content, 'paper boat\n\nOutput size: 1024x1024 (1:1).\n\nAvoid: photo');
});

test('openai-responses: tools[0] 写入模型/质量/尺寸，input 字符串，解析 output[].result', async () => {
  const { fetch, calls } = makeFetch(() => ({
    json: { output: [{ type: 'reasoning' }, { type: 'image_generation_call', result: PNG_B64 }] }
  }));
  const result = await executeImageApi({
    kind: 'generate',
    provider: { protocol: 'openai-responses', baseUrl: 'https://api.openai.com/v1', hostModel: 'gpt-5.2' },
    model: 'gpt-image-1', apiKey: KEY, prompt: 'city at night', negativePrompt: 'blur', quality: 'high', size: '1024x1024', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/responses');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  const body = parsedBody(calls[0]);
  assert.equal(body.model, 'gpt-5.2');
  assert.deepEqual(body.tool_choice, { type: 'image_generation' });
  assert.deepEqual(body.tools, [{ type: 'image_generation', output_format: 'png', model: 'gpt-image-1', quality: 'high', size: '1024x1024' }]);
  assert.equal(body.input, 'city at night\n\nAvoid: blur');
});

/* ------------------------------------------------------------- 自定义操作 */

test('custom operations: 显式 JSON 字段映射、请求头与 output 预设', async () => {
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://custom.test/v1/make') {
      return { json: { image_url: 'https://cdn.test/custom/out.png' } };
    }
    if (record.url === 'https://cdn.test/custom/out.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const provider = {
    adapter: 'custom', baseUrl: 'https://custom.test/v1',
    operations: {
      version: 1,
      generate: {
        path: 'make', method: 'POST', transport: 'json', input: 'explicit',
        body: { fixed: 'x' },
        fields: {
          prompt: { path: 'text' }, negative: { inPrompt: true }, model: { path: 'engine' },
          width: { path: 'w' }, height: { path: 'h' }, image: null
        },
        headers: { 'X-Extra': '1' },
        output: 'image-url'
      }
    }
  };
  const result = await executeImageApi({
    kind: 'generate', provider, model: 'demo-model', apiKey: KEY, prompt: 'hello', negativePrompt: 'bad', size: '512x512', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls[0].url, 'https://custom.test/v1/make');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  assert.equal(calls[0].headers['x-extra'], '1');
  assert.equal(calls[0].headers['content-type'], 'application/json');
  const body = parsedBody(calls[0]);
  assert.deepEqual(body, { fixed: 'x', text: 'hello\nbad', engine: 'demo-model', w: 512, h: 512 });
  assert.equal(calls[1].headers.authorization, undefined);
});

test('customEndpoints + provider.fields: 继承字段模板并默认走通用网关输出', async () => {
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://local.test/v1/make') return { json: { data: [{ url: 'https://cdn.test/endpoint/out.png' }] } };
    if (record.url === 'https://cdn.test/endpoint/out.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const provider = {
    adapter: 'custom', baseUrl: 'https://local.test',
    customEndpoints: { generate: 'v1/make' },
    fields: {
      prompt: { path: 'input.text' }, negative: { inPrompt: true }, model: { path: 'model' },
      n: null, image: null
    }
  };
  const result = await executeImageApi({ kind: 'generate', provider, model: 'demo', prompt: 'hello', negativePrompt: 'bad', fetch });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls[0].url, 'https://local.test/v1/make');
  assert.deepEqual(parsedBody(calls[0]), { input: { text: 'hello\nbad' }, model: 'demo' });
  assert.equal(result.generated, '64x64');
});

test('custom operations: 显式 multipart 编辑、多图字段与数组上限/类型校验', async () => {
  const { fetch, calls } = makeFetch(() => ({ json: { img: { b64: PNG_B64 } } }));
  const provider = {
    adapter: 'custom', baseUrl: 'https://custom.test/v1',
    operations: {
      version: 1,
      edit: {
        path: 'edit', method: 'POST', transport: 'multipart', input: 'explicit', maxImages: 2, imageTypes: ['image/png'],
        fields: {
          prompt: { multipart: 'p' }, negative: { inPrompt: true }, model: { multipart: 'm' }, image: { multipart: 'img' }
        },
        output: { kind: 'json', pick: [{ path: 'img.b64', as: 'base64' }] }
      }
    }
  };
  const result = await executeImageApi({
    kind: 'edit', provider, model: 'demo', prompt: 'cat', negativePrompt: 'dog', fetch,
    images: [
      { buffer: PNG, contentType: 'image/png', filename: 'a.png' },
      { buffer: PNG, contentType: 'image/png', filename: 'b.png' }
    ]
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls[0].url, 'https://custom.test/v1/edit');
  assert.ok(calls[0].body instanceof FormData);
  const entries = formEntries(calls[0].body);
  assert.deepEqual(entries.p.map(String), ['cat\ndog']);
  assert.deepEqual(entries.m.map(String), ['demo']);
  assert.equal(entries.img.length, 2);
  assert.equal(entries.img[0].name, 'a.png');
  assert.equal(entries.img[1].name, 'b.png');
  assert.deepEqual(Buffer.from(await entries.img[0].arrayBuffer()), PNG);
  await assert.rejects(() => executeImageApi({
    kind: 'edit', provider, model: 'demo', prompt: 'cat', fetch,
    images: [1, 2, 3].map((i) => ({ buffer: PNG, contentType: 'image/png', filename: i + '.png' }))
  }), /最多接受 2 张参考图/);
});

/* --------------------------------------------------------------- 错误脱敏 */

test('错误脱敏: 上游 401 回显 API Key 时消息中只出现 [redacted]', async () => {
  const secret = 'sk-test-secret-987654321';
  const { fetch } = makeFetch(() => ({
    status: 401,
    json: { error: { message: 'Incorrect API key provided: ' + secret, code: 'invalid_api_key' } }
  }));
  await assert.rejects(() => executeImageApi({
    kind: 'generate', provider: { presetId: 'openai', baseUrl: 'https://api.openai.com/v1' },
    model: 'gpt-image-1', apiKey: secret, prompt: 'x', fetch
  }), (error) => {
    assert.match(error.message, /401/);
    assertNoSecret(error, secret);
    assert.ok(error.message.includes(MASKED));
    return true;
  });
});
/* -------------------------------------------------- 其余内置协议覆盖 */

test('modelscope: 异步提交头、任务轮询头与 output_images 解析', async () => {
  let polls = 0;
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://api-inference.modelscope.cn/v1/images/generations') {
      return { json: { task_id: 'ms-1', task_status: 'PENDING' } };
    }
    if (record.url === 'https://api-inference.modelscope.cn/v1/tasks/ms-1') {
      polls += 1;
      return { json: polls === 1
        ? { task_status: 'RUNNING', output_images: [] }
        : { task_status: 'SUCCEEDED', output_images: ['https://cdn.test/ms/out.png'] } };
    }
    if (record.url === 'https://cdn.test/ms/out.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'generate', provider: { presetId: 'modelscope', baseUrl: 'https://api-inference.modelscope.cn', pollIntervalMs: 1 },
    model: 'Qwen/Qwen-Image-2.1', apiKey: KEY, prompt: 'tower', negativePrompt: 'blur', size: '1024x1024', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.ok(polls >= 2);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers['x-modelscope-async-mode'], 'true');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  const body = parsedBody(calls[0]);
  assert.equal(body.prompt, 'tower');
  assert.equal(body.negative_prompt, 'blur');
  assert.equal(body.model, 'Qwen/Qwen-Image-2.1');
  assert.equal(body.size, '1024x1024');
  const pollCall = calls.find((c) => c.url.endsWith('/tasks/ms-1'));
  assert.equal(pollCall.method, 'GET');
  assert.equal(pollCall.headers['x-modelscope-task-type'], 'image_generation');
  assert.equal(pollCall.headers.authorization, 'Bearer ' + KEY);
});

test('tokenhub-hy-image: 混元消息体（文本 + 参考图）与 choices.delta.image.url 解析', async () => {
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://tokenhub.tencentmaas.com/v1/wand/hunyuan-image/v35-generation') {
      return { json: { choices: [{ delta: { image: { url: 'https://cdn.test/tokenhub/out.png' } } }] } };
    }
    if (record.url === 'https://cdn.test/tokenhub/out.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'edit', provider: { presetId: 'tencent-tokenhub', baseUrl: 'https://tokenhub.tencentmaas.com/v1' },
    model: 'hy-image-v3.5-preview', apiKey: KEY, prompt: 'boat', negativePrompt: 'text', size: '1024x1024',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'in.png' }], fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls[0].url, 'https://tokenhub.tencentmaas.com/v1/wand/hunyuan-image/v35-generation');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  const body = parsedBody(calls[0]);
  assert.equal(body.model, 'hy-image-v3.5-preview');
  assert.equal(body.size, '1024x1024');
  assert.deepEqual(body.messages[0].content, [
    { type: 'text', text: 'boat\n\nAvoid: text' },
    { type: 'image_url', image_url: { url: 'data:image/png;base64,' + PNG_B64 } }
  ]);
  await assert.rejects(() => executeImageApi({
    kind: 'generate', provider: { presetId: 'tencent-tokenhub', baseUrl: 'https://tokenhub.tencentmaas.com/v1' },
    model: 'other-model', apiKey: KEY, prompt: 'x', fetch
  }), /仅支持混元/);
});

test('a1111: 采样参数行、生成 txt2img 与编辑 img2img（尺寸取参考图）', async () => {
  const { fetch, calls } = makeFetch(() => ({ json: { images: [PNG_B64] } }));
  const provider = {
    adapter: 'a1111', baseUrl: 'http://127.0.0.1:7860',
    modelOptions: { 'sdxl-model': { expose: { steps: true, cfg_scale: true, denoising_strength: true } } }
  };
  const generated = await executeImageApi({
    kind: 'generate', provider, model: 'sdxl-model', prompt: 'castle', negativePrompt: 'fog', size: '512x512',
    params: { steps: 12, cfg_scale: 5.5, denoising_strength: 0.4, unknown: 1 }, fetch
  });
  assert.deepEqual(Buffer.from(generated.bytes), PNG);
  assert.equal(calls[0].url, 'http://127.0.0.1:7860/sdapi/v1/txt2img');
  const body = parsedBody(calls[0]);
  assert.equal(body.prompt, 'castle');
  assert.equal(body.negative_prompt, 'fog');
  assert.equal(body.width, 512);
  assert.equal(body.height, 512);
  assert.equal(body.batch_size, 1);
  assert.equal(body.n_iter, 1);
  assert.equal(body.steps, 12);
  assert.equal(body.cfg_scale, 5.5);
  assert.equal(body.denoising_strength, undefined);
  assert.deepEqual(body.override_settings, { sd_model_checkpoint: 'sdxl-model' });
  assert.match(generated.note, /unknown/);

  const edited = await executeImageApi({
    kind: 'edit', provider, model: 'sdxl-model', prompt: 'add tower', size: 'auto',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'in.png' }],
    params: { steps: 12, cfg_scale: 5.5, denoising_strength: 0.4 }, fetch
  });
  assert.deepEqual(Buffer.from(edited.bytes), PNG);
  assert.equal(calls[1].url, 'http://127.0.0.1:7860/sdapi/v1/img2img');
  const editBody = parsedBody(calls[1]);
  assert.deepEqual(editBody.init_images, [PNG_B64]);
  assert.equal(editBody.denoising_strength, 0.4);
  assert.equal(editBody.steps, 12);
  assert.equal(editBody.width, 64);
  assert.equal(editBody.height, 64);
  assert.equal(editBody.batch_size, 1);
  assert.equal(editBody.negative_prompt, '');
});

test('swarmui: 新会话 → 生成请求 → images.0 data URL 解析；编辑明确拒绝', async () => {
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'http://127.0.0.1:7801/API/GetNewSession') return { json: { session_id: 'sess-1' } };
    if (record.url === 'http://127.0.0.1:7801/API/GenerateText2Image') {
      return { json: { images: ['data:image/png;base64,' + PNG_B64] } };
    }
    throw new Error('unexpected ' + record.url);
  });
  const provider = { adapter: 'swarmui', baseUrl: 'http://127.0.0.1:7801' };
  const result = await executeImageApi({
    kind: 'generate', provider, model: 'Swarm-1', prompt: 'desert', negativePrompt: 'rain', size: '512x512', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(result.contentType, 'image/png');
  assert.equal(calls[0].url, 'http://127.0.0.1:7801/API/GetNewSession');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[1].url, 'http://127.0.0.1:7801/API/GenerateText2Image');
  const body = parsedBody(calls[1]);
  assert.equal(body.session_id, 'sess-1');
  assert.equal(body.images, 1);
  assert.equal(body.prompt, 'desert');
  assert.equal(body.negativeprompt, 'rain');
  assert.equal(body.model, 'Swarm-1');
  assert.equal(body.width, 512);
  assert.equal(body.height, 512);
  assert.equal(body.cfgscale, 7);
  assert.equal(body.steps, 20);
  assert.equal(body.seed, -1);
  await assert.rejects(() => executeImageApi({
    kind: 'edit', provider, model: 'Swarm-1', prompt: 'x', fetch,
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'a.png' }]
  }), /不支持图生图/);
});

test('comfyui: 内置 checkpoint 工作流（object_info → /prompt → /history → /view 下载）', async () => {
  let historyPolls = 0;
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'http://127.0.0.1:8188/object_info') {
      return { json: { UNETLoader: { input: { required: { unet_name: [['other-model.safetensors']] } } } } };
    }
    if (record.url === 'http://127.0.0.1:8188/prompt') return { json: { prompt_id: 'pid-1' } };
    if (record.url === 'http://127.0.0.1:8188/history/pid-1') {
      historyPolls += 1;
      return historyPolls === 1 ? { json: {} } : { json: { 'pid-1': {
        status: { status_str: 'success' },
        outputs: { '7': { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] } }
      } } };
    }
    if (record.url === 'http://127.0.0.1:8188/view?filename=out.png&subfolder=&type=output') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'generate', provider: { adapter: 'comfyui', baseUrl: 'http://127.0.0.1:8188', pollIntervalMs: 1 },
    model: 'sdxl-local.safetensors', prompt: 'forest', negativePrompt: 'rain', size: '512x576', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(result.jobId, 'pid-1');
  assert.ok(historyPolls >= 2);
  const submit = calls.find((c) => c.url.endsWith('/prompt'));
  assert.equal(submit.method, 'POST');
  const body = parsedBody(submit);
  assert.equal(body.prompt['1'].class_type, 'CheckpointLoaderSimple');
  assert.equal(body.prompt['1'].inputs.ckpt_name, 'sdxl-local.safetensors');
  assert.equal(body.prompt['4'].class_type, 'EmptyLatentImage');
  assert.equal(body.prompt['4'].inputs.width, 512);
  assert.equal(body.prompt['4'].inputs.height, 576);
  assert.equal(body.prompt['2'].inputs.text, 'forest');
  assert.equal(body.prompt['3'].inputs.text, 'rain');
});

test('comfyui: 自定义 API 工作流占位符替换（prompt/negative/width/height）', async () => {
  const workflow = {
    '10': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}', note: '{{negative_prompt}}' } },
    '11': { class_type: 'EmptyLatentImage', inputs: { width: '{{width}}', height: '{{height}}', batch_size: 1 } },
    '12': { class_type: 'SaveImage', inputs: { images: ['10', 0] } }
  };
  let historyPolls = 0;
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'http://127.0.0.1:8188/prompt') return { json: { prompt_id: 'pid-wf' } };
    if (record.url === 'http://127.0.0.1:8188/history/pid-wf') {
      historyPolls += 1;
      return historyPolls === 1 ? { json: {} } : { json: { 'pid-wf': {
        status: { status_str: 'success' },
        outputs: { '12': { images: [{ filename: 'wf.png', subfolder: 'sub', type: 'output' }] } }
      } } };
    }
    if (record.url === 'http://127.0.0.1:8188/view?filename=wf.png&subfolder=sub&type=output') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'generate',
    provider: { adapter: 'comfyui', baseUrl: 'http://127.0.0.1:8188', pollIntervalMs: 1,
      modelOptions: { 'my-workflow': { workflow } } },
    model: 'my-workflow', prompt: 'lighthouse', negativePrompt: 'fog', size: '768x512', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  const submit = calls.find((c) => c.url.endsWith('/prompt'));
  const graph = parsedBody(submit).prompt;
  assert.equal(graph['10'].inputs.text, 'lighthouse');
  assert.equal(graph['10'].inputs.note, 'fog');
  assert.equal(graph['11'].inputs.width, 768);
  assert.equal(graph['11'].inputs.height, 512);
});

test('ideogram 4.6 编辑：JSON→multipart 表单、负面词折叠、质量映射、图片字段与大小/比例校验', async () => {
  const { fetch, calls } = makeFetch(() => ({ json: { data: [{ b64_json: PNG_B64 }] } }));
  const provider = { presetId: 'ideogram', baseUrl: 'https://api.ideogram.ai' };
  const result = await executeImageApi({
    kind: 'edit', provider, model: 'ideogram-4-6', apiKey: KEY, prompt: 'cat', negativePrompt: 'dog', quality: 'medium', size: '1024x1024',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'cat.png' }], fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls[0].url, 'https://api.ideogram.ai/v2/image/generate/ideogram-4-6');
  assert.equal(calls[0].headers['api-key'], KEY);
  assert.ok(calls[0].body instanceof FormData);
  const form = calls[0].body;
  assert.equal(form.get('prompt'), 'cat\n\nAvoid: dog');
  assert.equal(form.get('num_images'), '1');
  assert.equal(form.get('size'), '1024x1024');
  assert.equal(form.get('quality'), 'medium');
  const file = form.get('images');
  assert.ok(file && file.type === 'image/png');
  assert.equal(file.name, 'cat.png');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), PNG);
  await assert.rejects(() => executeImageApi({
    kind: 'edit', provider, model: 'ideogram-4-6', apiKey: KEY, prompt: 'cat', fetch,
    images: [{ buffer: PNG, contentType: 'image/gif', filename: 'a.gif' }]
  }), /只支持 JPEG、PNG 或 WebP/);
});

test('recraft 图生图：单图 multipart 与 strength 默认值', async () => {
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://external.api.recraft.ai/v1/images/imageToImage') return { json: { data: [{ url: 'https://cdn.test/recraft-edit.png' }] } };
    if (record.url === 'https://cdn.test/recraft-edit.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'edit', provider: { presetId: 'recraft', baseUrl: 'https://external.api.recraft.ai/v1' },
    model: 'recraftv3', apiKey: KEY, prompt: 'vintage', negativePrompt: 'modern',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'src.png' }], fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls[0].url, 'https://external.api.recraft.ai/v1/images/imageToImage');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  assert.ok(calls[0].body instanceof FormData);
  const form = calls[0].body;
  assert.equal(form.get('prompt'), 'vintage\n\nAvoid: modern');
  assert.equal(form.get('model'), 'recraftv3');
  assert.equal(form.get('strength'), '0.5');
  const file = form.get('image');
  assert.ok(file && file.type === 'image/png');
  assert.equal(file.name, 'src.png');
  await assert.rejects(() => executeImageApi({
    kind: 'edit', provider: { presetId: 'recraft', baseUrl: 'https://external.api.recraft.ai/v1' },
    model: 'recraftv3', apiKey: KEY, prompt: 'x', fetch, images: []
  }), /只接受一张参考图/);
});

test('openai-images 通用网关: 同步响应带任务信封时轮询到出图', async () => {
  let polls = 0;
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://gateway.test/v1/images/generations') {
      return { json: { task_id: 'gw-1', status: 'PENDING' } };
    }
    if (record.url === 'https://gateway.test/v1/tasks/gw-1') {
      polls += 1;
      return { json: { status: 'SUCCEEDED', output: { images: ['https://cdn.test/gw/out.png'] } } };
    }
    if (record.url === 'https://cdn.test/gw/out.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'generate', provider: { adapter: 'openai-images', baseUrl: 'https://gateway.test/v1', pollIntervalMs: 1 },
    model: 'flux-test', apiKey: KEY, prompt: 'gateway', size: '512x512', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(result.jobId, 'gw-1');
  assert.ok(polls >= 1);
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  assert.equal(calls.find((c) => c.url.endsWith('/tasks/gw-1')).headers.authorization, 'Bearer ' + KEY);
  const body = parsedBody(calls[0]);
  assert.equal(body.prompt, 'gateway');
  assert.equal(body.size, '512x512');
});

test('鉴权: query 模式把 key 放到查询串且不发 Authorization 头', async () => {
  const { fetch, calls } = makeFetch(() => ({ json: { data: [{ b64_json: PNG_B64 }] } }));
  const result = await executeImageApi({
    kind: 'generate', provider: { adapter: 'openai-images', baseUrl: 'https://api.example.test/v1', auth: { mode: 'query', name: 'key' } },
    model: 'generic-image', apiKey: KEY, prompt: 'q', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls[0].url, 'https://api.example.test/v1/images/generations?key=' + KEY);
  assert.equal(calls[0].headers.authorization, undefined);
});

test('remoteOnly: 参考图有 URL 时优先发送 URL 而不是 data URL', async () => {
  let polls = 0;
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://queue.fal.run/fal-ai/flux-pro/kontext') {
      return { json: {
        request_id: 'fal-r',
        status_url: 'https://queue.fal.run/fal-ai/flux-pro/kontext/requests/fal-r/status',
        response_url: 'https://queue.fal.run/fal-ai/flux-pro/kontext/requests/fal-r'
      } };
    }
    if (record.url.endsWith('/requests/fal-r/status')) {
      polls += 1;
      return { json: { status: polls === 1 ? 'IN_PROGRESS' : 'COMPLETED' } };
    }
    if (record.url.endsWith('/requests/fal-r')) return { json: { images: [{ url: 'https://cdn.test/fal/remote.png' }] } };
    if (record.url === 'https://cdn.test/fal/remote.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'edit', provider: { presetId: 'fal', baseUrl: 'https://queue.fal.run', pollIntervalMs: 1 },
    model: 'fal-ai/flux-pro/kontext', apiKey: KEY, prompt: 'keep style', remoteOnly: true, fetch,
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'in.png', url: 'https://public.example/ref.png' }]
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  const submit = calls.find((c) => c.url === 'https://queue.fal.run/fal-ai/flux-pro/kontext');
  const body = parsedBody(submit);
  assert.equal(body.image_url, 'https://public.example/ref.png');
});

test('custom 预设回退: fireworks 使用预设 operations，binary 输出原样落图', async () => {
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://api.fireworks.ai/inference/v1/workflows/accounts/fireworks/models/flux-1-schnell-fp8/text_to_image') {
      return { bytes: PNG, contentType: 'image/png' };
    }
    throw new Error('unexpected ' + record.url);
  });
  const result = await executeImageApi({
    kind: 'generate', provider: { presetId: 'fireworks', baseUrl: 'https://api.fireworks.ai/inference/v1' },
    model: 'flux-1-schnell-fp8', apiKey: KEY, prompt: 'fox', negativePrompt: 'blur', size: '1024x1024', fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(result.contentType, 'image/png');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.accept, 'image/png');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + KEY);
  const body = parsedBody(calls[0]);
  assert.equal(body.prompt, 'fox\nblur');
  assert.equal(body.aspect_ratio, '1:1');
});

test('取消: 已中止的 signal 在发包前立即报错，不调用 fetch', async () => {
  const controller = new AbortController();
  controller.abort();
  let called = false;
  const fetch = async () => { called = true; return jsonResponse({ data: [{ b64_json: PNG_B64 }] }); };
  await assert.rejects(() => executeImageApi({
    kind: 'generate', provider: { presetId: 'openai', baseUrl: 'https://api.openai.com/v1' },
    model: 'gpt-image-1', apiKey: KEY, prompt: 'x', fetch, signal: controller.signal
  }), (error) => {
    assert.equal(error.name, 'AbortError');
    assert.match(error.message, /取消|aborted/i);
    return true;
  });
  assert.equal(called, false);
});

test('轮询超时: provider.timeoutMs 触发 TimeoutError 并停止轮询', async () => {
  let polls = 0;
  const { fetch } = makeFetch((record) => {
    if (record.url.endsWith('/images/generations')) return { json: { task_id: 'gw-timeout', status: 'PENDING' } };
    if (record.url.endsWith('/tasks/gw-timeout')) { polls += 1; return { json: { status: 'PENDING' } }; }
    throw new Error('unexpected ' + record.url);
  });
  await assert.rejects(() => executeImageApi({
    kind: 'generate', provider: { adapter: 'openai-images', baseUrl: 'https://gateway.test/v1', pollIntervalMs: 5, timeoutMs: 60 },
    model: 'slow', apiKey: KEY, prompt: 'x', fetch
  }), (error) => {
    assert.equal(error.name, 'TimeoutError');
    assert.match(error.message, /超时/);
    return true;
  });
  assert.ok(polls >= 1);
});

test('dashscope-wanx 2.7 多模态：生成/编辑消息体、2K 限制与异步轮询', async () => {
  let polls = 0;
  const { fetch, calls } = makeFetch((record) => {
    if (record.url === 'https://dashscope.aliyuncs.com/api/v1/services/aigc/image-generation/generation') {
      return { json: { output: { task_id: 'wan-mm-1', task_status: 'PENDING' } } };
    }
    if (record.url === 'https://dashscope.aliyuncs.com/api/v1/tasks/wan-mm-1') {
      polls += 1;
      return { json: polls === 1
        ? { output: { task_id: 'wan-mm-1', task_status: 'RUNNING' } }
        : { output: { task_id: 'wan-mm-1', task_status: 'SUCCEEDED', choices: [{ message: { content: [{ image: 'https://cdn.test/wan/mm.png' }] } }] } } };
    }
    if (record.url === 'https://cdn.test/wan/mm.png') return { bytes: PNG };
    throw new Error('unexpected ' + record.url);
  });
  const provider = { presetId: 'dashscope-wanx', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', pollIntervalMs: 1 };
  const generated = await executeImageApi({
    kind: 'generate', provider, model: 'wan2.7-image', apiKey: KEY, prompt: '雨后', negativePrompt: '模糊', size: '2K', fetch
  });
  assert.deepEqual(Buffer.from(generated.bytes), PNG);
  assert.equal(calls[0].url, 'https://dashscope.aliyuncs.com/api/v1/services/aigc/image-generation/generation');
  assert.equal(calls[0].headers['x-dashscope-async'], 'enable');
  const genBody = parsedBody(calls[0]);
  assert.deepEqual(genBody.input.messages, [{ role: 'user', content: [{ text: '雨后\n\nAvoid: 模糊' }] }]);
  assert.equal(genBody.model, 'wan2.7-image');
  assert.equal(genBody.parameters.size, '2K');
  assert.equal(genBody.parameters.n, 1);

  const edited = await executeImageApi({
    kind: 'edit', provider, model: 'wan2.7-image', apiKey: KEY, prompt: '加一只猫', size: '2K', fetch,
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'in.png' }]
  });
  assert.deepEqual(Buffer.from(edited.bytes), PNG);
  const editCall = calls.filter((c) => c.method === 'POST')[1];
  const editBody = parsedBody(editCall);
  assert.deepEqual(editBody.input.messages[0].content, [
    { image: 'data:image/png;base64,' + PNG_B64 },
    { text: '加一只猫' }
  ]);
  await assert.rejects(() => executeImageApi({
    kind: 'edit', provider, model: 'wan2.7-image-pro', apiKey: KEY, prompt: 'x', size: '4K', fetch,
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'in.png' }]
  }), /最高支持 2K/);
  await assert.rejects(() => executeImageApi({
    kind: 'edit', provider, model: 'wan2.7-image', apiKey: KEY, prompt: 'x', fetch
  }), /需要至少一张参考图/);
});

test('openai-images edit=same: JSON 端点发送 data URL 的 image，不发 multipart', async () => {
  const { fetch, calls } = makeFetch(() => ({ json: { data: [{ b64_json: PNG_B64 }] } }));
  const provider = {
    presetId: 'siliconflow', baseUrl: 'https://api.siliconflow.cn/v1', adapter: 'openai-images',
    protocolOptions: { edit: 'same' }
  };
  const caps = imageModelCaps(provider, 'Qwen/Qwen-Image-Edit');
  assert.equal(caps.adapterId, 'openai-images');
  assert.equal(caps.canEdit, true);
  const result = await executeImageApi({
    kind: 'edit', provider, model: 'Qwen/Qwen-Image-Edit', apiKey: KEY, prompt: '换成蓝色',
    images: [{ buffer: PNG, contentType: 'image/png', filename: 'in.png' }], fetch
  });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(calls[0].url, 'https://api.siliconflow.cn/v1/images/generations');
  assert.equal(calls[0].headers['content-type'], 'application/json');
  assert.equal(typeof calls[0].body, 'string');
  const body = parsedBody(calls[0]);
  assert.equal(body.model, 'Qwen/Qwen-Image-Edit');
  assert.equal(body.image, 'data:image/png;base64,' + PNG_B64);
  assert.equal(body.prompt, '换成蓝色');
});
