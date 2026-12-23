/**
 * 字段模板引擎：把 prompt / negative / model / n / image / quality 等逻辑字段
 * 写到请求体指定路径、提示词文本或 multipart 表单项里。
 *
 * 支持的形状：
 *   { path: 'a.b[0].c' } / { path: 'a[]', wrap: 'text' }   路径与数组追加
 *   { path: 'image', as: 'dataUrl'|'base64'|'url' }        参考图编码
 *   { inPrompt: true } / { appendToPrompt: '\n\nAvoid: ' }  拼进提示词
 *   { numbered: 'input_image', as: 'dataUrl' }              编号字段展开
 *   { multipart: 'image[]' }                                multipart 字段
 *   null / false                                           显式不发
 */
const PROMPT_GLUE = '\n';
const ENCODINGS = new Set(['dataUrl', 'base64', 'url']);
const SHAPES = {
  path: ['path', 'as'],
  append: ['path', 'wrap', 'as'],
  prompt: ['inPrompt'],
  appendPrompt: ['appendToPrompt'],
  numbered: ['numbered', 'as'],
  multipart: ['multipart']
};
const LAYERS = ['override', 'rule', 'preset'];
const BLOCKED = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function fail(message) { throw new Error('字段模板：' + message); }
function isPlainObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
function isImage(value) {
  if (!isPlainObject(value) || Buffer.isBuffer(value) || value instanceof Uint8Array) return false;
  return value.buffer != null || Boolean(value.preferUrl && value.url);
}
function isAbsent(value) { return value === undefined || value === null || value === false; }
function bufferOf(image) {
  if (Buffer.isBuffer(image.buffer)) return image.buffer;
  return Buffer.from(image.buffer);
}

function parsePath(field, raw) {
  if (typeof raw !== 'string' || raw.trim() === '') fail(field + ' 的 path 必须是非空字符串');
  const steps = [];
  let append = false;
  const parts = raw.split('.');
  if (parts.length > 32) fail(field + ' 的 path 层数过多');
  parts.forEach((part, partIndex) => {
    const match = /^([^.[\]]+)((?:\[\d+\]|\[\])*)$/.exec(part);
    if (!match) fail(field + ' 的 path 无法识别：' + raw);
    if (BLOCKED.has(match[1])) fail(field + ' 的 path 含无效字段');
    steps.push({ key: match[1] });
    const tails = Array.from(match[2].matchAll(/\[(\d*)\]/g), (item) => item[1]);
    tails.forEach((tail, tailIndex) => {
      if (tail !== '') {
        if (Number(tail) > 1024) fail(field + ' 的 path 数组索引过大');
        steps.push({ index: Number(tail) });
        return;
      }
      const atEnd = partIndex === parts.length - 1 && tailIndex === tails.length - 1;
      if (!atEnd) fail(field + ' 的 path 只有末尾才能用 []：' + raw);
      append = true;
    });
  });
  return { steps, append };
}

function checkShape(field, spec, kind) {
  for (const key of Object.keys(spec)) {
    if (!SHAPES[kind].includes(key)) fail(field + ' 的模板有无法识别的键 ' + JSON.stringify(key));
  }
}
function encodingOf(field, spec) {
  if (!('as' in spec)) return null;
  if (!ENCODINGS.has(spec.as)) fail(field + ' 的 as 只能是 dataUrl / base64 / url');
  return spec.as;
}
function nameOf(field, key, value) {
  if (typeof value !== 'string' || value.trim() === '') fail(field + ' 的 ' + key + ' 必须是非空字符串');
  if (BLOCKED.has(value)) fail(field + ' 的字段名无效');
  return value;
}
function otherKind(field, spec) {
  if ('inPrompt' in spec) {
    if (spec.inPrompt !== true) fail(field + ' 的 inPrompt 只能是 true');
    return 'prompt';
  }
  if ('appendToPrompt' in spec) {
    if (typeof spec.appendToPrompt !== 'string') fail(field + ' 的 appendToPrompt 必须是字符串');
    return 'appendPrompt';
  }
  if ('numbered' in spec) return 'numbered';
  if ('multipart' in spec) return 'multipart';
  return fail(field + ' 的模板没有可识别的形状：' + JSON.stringify(spec));
}

function compileSpec(field, spec) {
  if (!isPlainObject(spec)) fail(field + ' 的模板必须是对象或 null/false');
  const parsed = 'path' in spec ? parsePath(field, spec.path) : null;
  const kind = parsed ? (parsed.append ? 'append' : 'path') : otherKind(field, spec);
  checkShape(field, spec, kind);
  const as = encodingOf(field, spec);
  if (parsed) {
    const descriptor = { field, kind, raw: spec.path, steps: parsed.steps, as };
    if (kind === 'append') descriptor.wrap = hasOwn(spec, 'wrap') ? nameOf(field, 'wrap', spec.wrap) : null;
    return descriptor;
  }
  if (kind === 'numbered') return { field, kind, name: nameOf(field, 'numbered', spec.numbered), as };
  if (kind === 'multipart') return { field, kind, name: nameOf(field, 'multipart', spec.multipart) };
  if (kind === 'appendPrompt') return { field, kind, prefix: spec.appendToPrompt };
  return { field, kind };
}

function compileFields(fields) {
  if (fields === undefined || fields === null) return [];
  if (!isPlainObject(fields)) fail('fields 必须是对象');
  const out = [];
  for (const [field, spec] of Object.entries(fields)) {
    if (spec === null || spec === false) continue;
    out.push(compileSpec(field, spec));
  }
  return out;
}

function encode(value, as) {
  if (as === null) {
    if (isImage(value) && value.preferUrl && value.url) return value.url;
    return value;
  }
  if (as === 'url') {
    const url = typeof value === 'string' ? value : (value && value.url);
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) fail('参考图映射要求 HTTP(S) URL');
    return url;
  }
  if (as === 'base64') {
    if (isImage(value)) {
      if (value.url && value.preferUrl) return value.url;
      return bufferOf(value).toString('base64');
    }
    if (Buffer.isBuffer(value)) return value.toString('base64');
    return String(value);
  }
  // dataUrl
  if (isImage(value)) {
    if (value.url && (value.preferUrl || !value.buffer)) return value.url;
    return 'data:' + (value.contentType || 'image/png') + ';base64,' + bufferOf(value).toString('base64');
  }
  return String(value);
}

function listOf(value) { return Array.isArray(value) ? value.filter((item) => !isAbsent(item)) : [value]; }

function assertContainer(node, label) {
  if (!isPlainObject(node) && !Array.isArray(node)) fail('路径 ' + label + ' 与已有的 body 结构冲突（中间是 ' + typeof node + '）');
}
function readChild(node, step, label) {
  assertContainer(node, label);
  if (step.index !== undefined) {
    if (!Array.isArray(node)) fail('路径 ' + label + ' 的 [' + step.index + '] 遇到非数组容器');
    return node[step.index];
  }
  if (Array.isArray(node)) fail('路径 ' + label + ' 的 ' + step.key + ' 遇到数组容器');
  return node[step.key];
}
function writeChild(node, step, value, label) {
  assertContainer(node, label);
  if (step.index !== undefined) {
    if (!Array.isArray(node)) fail('路径 ' + label + ' 的 [' + step.index + '] 遇到非数组容器');
    node[step.index] = value;
    return;
  }
  if (Array.isArray(node)) fail('路径 ' + label + ' 的 ' + step.key + ' 遇到数组容器');
  node[step.key] = value;
}
function walk(root, steps, label) {
  let node = root;
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    if (index === steps.length - 1) return { node, step };
    let child = readChild(node, step, label);
    if (child === undefined || child === null) {
      child = steps[index + 1].index !== undefined ? [] : {};
      writeChild(node, step, child, label);
    }
    node = child;
  }
  return fail('path 不能为空');
}
function writeAt(body, descriptor, value) {
  const { node, step } = walk(body, descriptor.steps, descriptor.raw);
  writeChild(node, step, value, descriptor.raw);
}
function appendAt(body, descriptor, value) {
  const { node, step } = walk(body, descriptor.steps, descriptor.raw);
  let list = readChild(node, step, descriptor.raw);
  if (list === undefined || list === null) {
    list = [];
    writeChild(node, step, list, descriptor.raw);
  } else if (!Array.isArray(list)) {
    fail(descriptor.field + ' 的路径 ' + descriptor.raw + ' 不是数组，无法追加');
  }
  list.push(value);
}

/** 按模板把逻辑字段值写入 body（就地修改并返回同一对象）。 */
export function applyFields(body, fields, values) {
  if (!isPlainObject(body)) fail('body 必须是对象');
  const descriptors = compileFields(fields);
  const source = isPlainObject(values) ? values : {};
  for (const descriptor of descriptors) {
    const value = source[descriptor.field];
    if (isAbsent(value)) continue;
    if (descriptor.kind === 'path') {
      const items = listOf(value).map((item) => encode(item, descriptor.as));
      if (items.length === 1) writeAt(body, descriptor, items[0]);
      else if (items.length > 1) writeAt(body, descriptor, items);
      continue;
    }
    if (descriptor.kind === 'append') {
      for (const item of listOf(value)) {
        const encoded = encode(item, descriptor.as);
        appendAt(body, descriptor, descriptor.wrap ? { [descriptor.wrap]: encoded } : encoded);
      }
      continue;
    }
    if (descriptor.kind === 'numbered') {
      listOf(value).forEach((item, index) => {
        const key = index === 0 ? descriptor.name : descriptor.name + '_' + (index + 1);
        body[key] = encode(item, descriptor.as);
      });
    }
  }
  return body;
}

/** 三层合并：override > rule > preset；null/false 显式不发会保留。 */
export function resolveFields(layers) {
  const input = isPlainObject(layers) ? layers : {};
  const merged = {};
  for (const name of LAYERS) {
    const layer = input[name];
    if (layer === undefined || layer === null) continue;
    if (!isPlainObject(layer)) fail(name + ' 层必须是对象，收到 ' + typeof layer);
    for (const [field, spec] of Object.entries(layer)) {
      if (hasOwn(merged, field)) continue;
      if (spec !== null && spec !== false && !isPlainObject(spec)) {
        fail(name + '.' + field + ' 必须是模板对象或 null/false');
      }
      merged[field] = spec;
    }
  }
  return merged;
}

/** multipart 字段 → [{ name, value, contentType? }]。 */
export function multipartFields(fields, values, images) {
  const descriptors = compileFields(fields);
  const source = isPlainObject(values) ? values : {};
  const entries = [];
  for (const descriptor of descriptors) {
    if (descriptor.kind !== 'multipart') continue;
    const fromImages = descriptor.field === 'image' && images !== undefined;
    const raw = fromImages ? images : source[descriptor.field];
    if (isAbsent(raw)) continue;
    for (const item of listOf(raw)) {
      if (isImage(item)) {
        entries.push({ name: descriptor.name, value: bufferOf(item), contentType: item.contentType || 'image/png' });
      } else {
        entries.push({ name: descriptor.name, value: String(item) });
      }
    }
  }
  return entries;
}

/** 计算提示词文本：inPrompt 用换行粘合，appendToPrompt 用声明的前缀。 */
export function promptParts(fields, values) {
  const descriptors = compileFields(fields);
  const source = isPlainObject(values) ? values : {};
  const parts = [];
  for (const descriptor of descriptors) {
    if (descriptor.kind !== 'prompt' && descriptor.kind !== 'appendPrompt') continue;
    const value = source[descriptor.field];
    if (isAbsent(value)) continue;
    const glue = descriptor.kind === 'appendPrompt' ? descriptor.prefix : PROMPT_GLUE;
    parts.push({ field: descriptor.field, text: glue + String(value) });
  }
  const base = isAbsent(source.prompt) ? '' : String(source.prompt);
  return { prompt: base + parts.map((part) => part.text).join(''), parts };
}