import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { settingsPayload, settingsForModel } from '../prompts/profiles.js'
import { renderPresetPrompt, selectedPromptPreset } from '../prompts/presets.js'
import { presetTemplate } from '../prompts/presets.js'
import { imageModelCaps, executeImageApi } from '../providers/image.js'
import { generateMedia, validateMediaPrompt } from '../providers/media.js'
import {
  MEDIA_PRESETS, MEDIA_OUTPUT_LIMITS, VIDEO_IMAGE_MAX_COUNT, MAX_AUDIO_REFERENCES, MAX_VIDEO_REFERENCES,
} from '../providers/media-presets.js'
import { settingsSnapshot } from './settings-memory.js'
import { outputLimitDescription, outputParameters } from './output-auth.js'
import { API_PREFIX, FILE_MIME } from './routes.js'
import {
  mediaCatalogView, mediaModelDetail, mediaPresetOf, mediaSelectionFor, mergeCallOptions, protocolOf,
} from './media-state.js'
import { compatSections, imageDefaultsOf, defaultsForModel, resolveModelProfileProvider } from './v2-schema.js'

const IMAGE_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }
const IMAGE_EXTS_BY_MIME = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }
const MEDIA_FORMAT = {
  audio: { mp3: 'audio/mpeg', wav: 'audio/wav', pcm: 'audio/pcm', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', webm: 'audio/webm' },
  video: { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4' },
}
const MEDIA_KINDS = ['audio', 'video']
const MEDIA_SPEC = {
  audio: { folder: 'generated-audio', label: '音频', timeoutMs: 240000 },
  video: { folder: 'generated-videos', label: '视频', timeoutMs: 900000 },
}
const MAX_REF_BYTES = 15 * 1024 * 1024
const MAX_REF_TOTAL = 48 * 1024 * 1024
const MAX_REF_COUNT = 16

function settingsMismatch(reason) {
  const error = new Error('配置不匹配（未提交）：' + reason + '。请用 image_settings（refresh:true）获取最新设置后重试。')
  error.code = 'image_settings_mismatch'
  return error
}

function mediaMismatch(reason) {
  return new Error('Media settings mismatch (not submitted): ' + reason)
}

function safeCaps(provider, model) {
  try { return imageModelCaps(provider, model) } catch {
    return { adapterId: provider?.adapter || provider?.protocol || '', label: '', canEdit: false, sizeControl: '', qualityMode: 'unsupported', supportsNegative: false }
  }
}

function candidateImageState(provider, model, defaults, canEdit) {
  const caps = safeCaps(provider, model)
  return {
    provider, model, defaults, adapter: { id: caps.adapterId }, canEdit,
    editModel: model, editAdapter: { id: caps.adapterId },
    sizeMode: defaults?.auto === false ? 'fixed' : 'auto',
    control: caps.sizeControl || '',
    sizeOptions: caps.sizeOptions,
    qualityMode: caps.qualityMode || (caps.qualityOptions?.length ? 'auto' : 'unsupported'),
    qualityOptions: caps.qualityOptions,
    qualitySpec: caps.qualityOptions?.length ? { options: caps.qualityOptions.map(value => ({ value })) } : (caps.qualityMode === 'unsupported' ? undefined : {}),
    workflowParams: caps.workflowParams || [],
  }
}

function imageView(config) {
  const image = compatSections(config).image || { providers: [], active: {}, defaults: imageDefaultsOf(config) }
  const defaults = image.defaults || imageDefaultsOf(config)
  const provider = (image.providers || []).find(p => p.id === image.active?.providerId) || null
  const model = String(image.active?.model || '').trim()
  if (!provider || !model) return { state: { provider, model, defaults }, payload: settingsPayload({ provider: null, model, defaults }) }
  const models = Array.isArray(provider.models) ? provider.models : []
  const editModels = models.filter(id => safeCaps(provider, id).canEdit)
  if (model === 'auto') {
    const state = { ...candidateImageState(provider, 'auto', defaults, editModels.length > 0), canEdit: editModels.length > 0, models, editModels }
    const payload = settingsPayload(state)
    const candidates = models.map(id => settingsPayload(candidateImageState(provider, id, defaultsForModel(defaults, provider, id), editModels.includes(id)), { includeParamDetails: true }))
    payload.candidateRevision = createHash('sha256').update(JSON.stringify(candidates)).digest('hex').slice(0, 16)
    return { state, payload }
  }
  const canEdit = editModels.includes(model)
  const state = { ...candidateImageState(provider, model, defaultsForModel(defaults, provider, model), canEdit), canEdit, models, editModels }
  return { state, payload: settingsPayload(state) }
}

function sessionCwd(ctx, exec) {
  try {
    const dir = ctx.get?.('workingDirectory')?.get?.(exec?.agent?.session)
    if (typeof dir === 'string' && dir) return dir
  } catch {}
  const headerCwd = exec?.agent?.session?.header?.cwd
  if (typeof headerCwd === 'string' && path.isAbsolute(headerCwd)) return headerCwd
  return ''
}

function originOf(ctx) {
  try { const origin = ctx.webServer?.getOrigin?.(); if (origin) return String(origin).replace(/\/+$/, '') } catch {}
  try { if (ctx.webServer?.port) return 'http://127.0.0.1:' + ctx.webServer.port } catch {}
  return ''
}

function fileUrl(ctx, signer, file) {
  const token = signer.sign(file)
  return originOf(ctx) + API_PREFIX + '/files/' + encodeURIComponent(token)
}

function responseOk(res) {
  return typeof res?.ok === 'boolean' ? res.ok : (Number(res?.status) >= 200 && Number(res?.status) < 300)
}

function sniffImageType(buffer) {
  if (!buffer || buffer.length < 4) return ''
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png'
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return 'image/jpeg'
  if (buffer.toString('ascii', 0, 4) === 'GIF8') return 'image/gif'
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return ''
}

async function loadImageReferences(sources, cwd, fetchImpl, signal) {
  if (!Array.isArray(sources) || !sources.length) throw new Error('图片编辑至少需要 1 张参考图。')
  if (sources.length > MAX_REF_COUNT) throw new Error('参考图最多 ' + MAX_REF_COUNT + ' 张，当前 ' + sources.length + ' 张。')
  let total = 0
  const out = []
  for (let i = 0; i < sources.length; i++) {
    const raw = String(sources[i] || '').trim()
    if (!raw) throw new Error('参考图路径不能为空（第 ' + (i + 1) + ' 张）。')
    if (/^https?:\/\//i.test(raw)) {
      const res = await fetchImpl(raw, { signal })
      if (!responseOk(res)) throw new Error('下载参考图失败（第 ' + (i + 1) + ' 张）：HTTP ' + (res?.status || 0))
      const buffer = Buffer.from(await res.arrayBuffer())
      if (buffer.length > MAX_REF_BYTES) throw new Error('参考图超过 15MB（第 ' + (i + 1) + ' 张）')
      total += buffer.length
      const mime = sniffImageType(buffer) || String(res.headers?.get?.('content-type') || '').split(';')[0].trim()
      if (!IMAGE_EXTS_BY_MIME[mime]) throw new Error('参考图不是有效图片（第 ' + (i + 1) + ' 张）')
      out.push({ buffer, contentType: mime, filename: 'ref-' + (i + 1) + IMAGE_EXTS_BY_MIME[mime], url: raw })
      continue
    }
    const file = path.isAbsolute(raw) ? raw : path.resolve(cwd || process.cwd(), raw)
    const info = await stat(file).catch(() => { throw new Error('参考图不存在：' + raw) })
    if (!info.isFile()) throw new Error('参考图不是文件：' + raw)
    if (info.size > MAX_REF_BYTES) throw new Error('参考图超过 15MB：' + raw)
    const ext = path.extname(file).toLowerCase()
    const mime = IMAGE_MIME[ext]
    if (!mime) throw new Error('参考图只支持 png / jpg / jpeg / webp / gif：' + raw)
    const buffer = await readFile(file)
    if (!sniffImageType(buffer)) throw new Error('参考图不是有效图片：' + raw)
    total += buffer.length
    out.push({ buffer, contentType: mime, filename: path.basename(file) })
  }
  if (total > MAX_REF_TOTAL) throw new Error('参考图总大小超过 ' + Math.round(MAX_REF_TOTAL / 1024 / 1024) + 'MB，请减少图片数量。')
  return out
}

async function saveImageBytes(result, defaults, cwd, directory, fallbackModel) {
  const mime = result?.contentType && IMAGE_EXTS_BY_MIME[result.contentType] ? result.contentType : 'image/png'
  const ext = IMAGE_EXTS_BY_MIME[mime]
  const dir = path.join(cwd || path.join(directory, 'out'), 'generated-images')
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, 'mm-image-' + Date.now() + '-' + randomUUID().slice(0, 8) + ext)
  const tmp = file + '.tmp'
  try {
    await writeFile(tmp, result.bytes, { flag: 'wx' })
    await rename(tmp, file)
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
  return { file, mime, bytes: result.bytes.length, model: String(result.model || fallbackModel || '') }
}

async function saveMediaAsset(directory, asset, kind) {
  const ext = String(asset?.extension || '').replace(/^\./, '').toLowerCase()
  const contentType = MEDIA_FORMAT[kind][ext]
  const limit = MEDIA_OUTPUT_LIMITS?.[kind] || (kind === 'audio' ? 33554432 : 134217728)
  const dir = directory
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, kind + '-' + randomUUID() + '.' + ext)
  const tmp = file + '.part'
  try {
    if (!contentType) throw new Error('The provider returned an unsupported media format: ' + ext)
    if (asset?.stream) {
      const source = typeof asset.stream.pipe === 'function' ? asset.stream
        : Readable.fromWeb ? Readable.fromWeb(asset.stream) : asset.stream
      let count = 0
      const counter = (async function* () {
        for await (const chunk of source) {
          count += chunk.length || chunk.byteLength || 0
          if (count > limit) throw new Error('Generated media exceeds the size limit.')
          yield chunk
        }
      })()
      await pipeline(Readable.from(counter), createWriteStream(tmp, { flags: 'wx' }))
    } else if (asset?.bytes instanceof Uint8Array && asset.bytes.length > 0 && asset.bytes.length <= limit) {
      await writeFile(tmp, asset.bytes, { flag: 'wx' })
    } else {
      throw new Error('The provider returned an unsupported or oversized media file.')
    }
    await rename(tmp, file)
  } catch (error) {
    await unlink(tmp).catch(() => {})
    if (typeof asset?.retryDownload === 'function' && error?.code === 'media_network') {
      return saveMediaAsset(directory, await asset.retryDownload(error), kind)
    }
    throw error
  }
  return { path: file, contentType }
}

function toNodeStream(stream) {
  if (!stream) return null
  if (typeof stream.pipe === 'function') return stream
  return Readable.fromWeb ? Readable.fromWeb(stream) : Readable.from(stream)
}

async function attachMediaFile(ctx, payload, log) {
  try {
    const attachments = ctx.get?.('attachments')
    if (!attachments || typeof attachments.saveFile !== 'function') return
    const ref = await attachments.saveFile({ data: await readFile(payload.path), name: path.basename(payload.path) })
    const bytes = Number(ref?.bytes)
    if (ref?.attachmentId && Number.isFinite(bytes)) payload.file = { attachmentId: String(ref.attachmentId), name: String(ref.name || path.basename(payload.path)), bytes }
  } catch { log('generated media attachment failed') }
}

function makeSignal(exec, timeoutMs) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  return exec?.signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([exec.signal, timeoutSignal]) : timeoutSignal
}

function createCallRegistry() {
  const entries = new Map()
  return {
    async run(key, fingerprint, fn) {
      if (!key) return fn()
      const hit = entries.get(key)
      if (hit && hit.fingerprint === fingerprint) return hit.promise
      const promise = Promise.resolve().then(fn)
      entries.set(key, { fingerprint, promise })
      if (entries.size > 256) entries.delete(entries.keys().next().value)
      return promise
    },
  }
}

function invocationKey(exec, tool) {
  const callId = String(exec?.callId || '').trim()
  if (!callId || !exec?.agent?.session) return ''
  return tool + ':' + (exec.agent.session.header?.id || exec.agent.session.id || '') + ':' + callId
}

const BACKGROUND_HINT = '已提交后台生成，完成后会自动通知；可用 job_output(job_id, wait:true) 等待，job_kill 取消'
const BACKGROUND_DESCRIPTION = ' Runs in background: returns status "running" and jobId immediately, and delivers the result automatically when done (use job_output with wait:true to wait, or job_kill to cancel).'
const APPROVAL_DESCRIPTION = ' 每次执行前会请求用户审批（列出模型与具体参数；免确认的免费模型除外，如小米 MiMo TTS）。'
const PREFERENCES_DESCRIPTION = '用户对生成前问题的回答摘要（画幅/分辨率/风格/数量/提示词等）；首次调用省略，工具会返回提问规则；提问后带上它重新调用。用户已明确全部偏好或要求直接生成时传 { skipped: true }。'
const preferencesParameter = { type: 'object', additionalProperties: true, description: PREFERENCES_DESCRIPTION }

function hasPreferences(args) {
  const p = args?.preferences
  return Boolean(p && typeof p === 'object' && !Array.isArray(p) && Object.keys(p).length > 0)
}

function qOption(label, description) { return { label, description: description || label + ' 选项' } }
function qItem(id, header, labels, questionText) {
  return { id, header, question: questionText || '请选择' + header, options: labels.map(l => qOption(l)), multi_select: false }
}
function promptQuestionLabels(editSimple) {
  return editSimple
    ? ['自动扩写（推荐）', '我提供原文', '保留原话']
    : ['按我的需求自动扩写（推荐）', '我提供原文（请在自定义回答填写）', '保留原话不优化']
}

const IMAGE_SIZE_TABLE = {
  '1K': { '1:1': '1024x1024', '3:4': '1024x1365', '4:3': '1365x1024', '16:9': '1280x720', '9:16': '720x1280' },
  '2K': { '1:1': '2048x2048', '3:4': '1536x2048', '4:3': '2048x1536', '16:9': '2048x1152', '9:16': '1152x2048' },
  '4K': { '1:1': '4096x4096', '3:4': '3072x4096', '4:3': '4096x3072', '16:9': '4096x2304', '9:16': '2304x4096' },
}

function buildQuestionRules(toolName) {
  const mediaKind = toolName.startsWith('image_') ? 'image' : toolName.startsWith('audio_') ? 'audio' : 'video'
  const instructionsBase = '请先调用 ask_user_question 工具向用户提出 questions 中的问题（每题 multi_select=false；可依用户需求调整措辞与选项，用户已明确的项目可省略），把回答并入参数（如 aspect/resolution 映射成 size 或 options、duration 映射成 options.duration、style 写入提示词或 options、count 决定数量或 tasks 等），并携带非空 preferences 对象重新调用本工具。若用户已明确全部偏好或要求直接生成，可传 preferences:{ skipped:true } 跳过提问。'
  let questions
  let sizeTable
  let instructions = instructionsBase
  if (toolName === 'image_generate') {
    questions = [
      qItem('aspect', '画幅', ['1:1 方图（推荐）', '3:4 竖图', '4:3 横图', '16:9 横屏', '9:16 竖屏']),
      qItem('resolution', '分辨率', ['1K（推荐）', '2K', '4K']),
      qItem('style', '风格', ['写实摄影（推荐）', '电影感胶片', '插画 / 动漫', '3D 渲染', '极简扁平']),
      qItem('count', '数量', ['1 张（推荐）', '2 张', '3 张', '4 张']),
      qItem('prompt', '提示词', promptQuestionLabels(false), '提示词如何处理？'),
    ]
    sizeTable = IMAGE_SIZE_TABLE
    instructions += ' 参考 sizeTable 将分辨率与画幅组合换算成 size（如 2K 3:4 → 1536x2048，1K 1:1 → 1024x1024，4K 16:9 → 4096x2304）。'
  } else if (toolName === 'image_edit') {
    questions = [
      qItem('scope', '改动幅度', ['只改指定部分（推荐）', '中度调整', '大幅重绘']),
      qItem('count', '数量', ['1 张（推荐）', '2 张']),
      qItem('prompt', '提示词', promptQuestionLabels(false), '提示词如何处理？'),
    ]
  } else if (toolName === 'video_generate') {
    questions = [
      qItem('aspect', '画幅', ['16:9 横屏（推荐）', '9:16 竖屏', '1:1 方图', '4:3', '3:4']),
      qItem('resolution', '分辨率', ['768P（推荐）', '2K']),
      qItem('duration', '时长', ['6 秒（推荐）', '10 秒', '15 秒']),
      qItem('style', '风格', ['电影感写实（推荐）', '动画', '纪录片', '广告质感']),
      qItem('audio', '是否含音频', ['含音频（推荐）', '静音']),
    ]
  } else if (toolName === 'video_edit') {
    questions = [
      qItem('scope', '改动幅度', ['只改指定部分（推荐）', '中度调整', '大幅重绘']),
      qItem('count', '数量', ['1 个（推荐）', '2 个']),
      qItem('prompt', '提示词', promptQuestionLabels(true), '提示词如何处理？'),
    ]
  } else if (toolName === 'audio_generate') {
    questions = [
      qItem('style', '风格/情绪', ['轻快（推荐）', '舒缓', '史诗', '悬疑', '温暖治愈']),
      qItem('duration', '时长', ['30 秒（推荐）', '15 秒', '60 秒']),
      qItem('vocal', '人声', ['纯音乐（推荐）', '带人声']),
      qItem('count', '数量', ['1 个（推荐）', '2 个']),
    ]
    instructions += ' 若当前是 TTS 语音模型，可改问 voice 音色（冰糖（推荐）/茉莉/苏打/白桦/Mia/Chloe/Milo/Dean）与 tone 语气（自然（推荐）/温柔/活泼/沉稳），并省略 duration/vocal 两问。'
  } else {
    questions = [
      qItem('scope', '改动幅度', ['只改指定部分（推荐）', '中度调整', '大幅重绘']),
      qItem('count', '数量', ['1 个（推荐）', '2 个']),
      qItem('prompt', '提示词', promptQuestionLabels(true), '提示词如何处理？'),
    ]
  }
  return {
    kind: mediaKind,
    tool: toolName,
    questions,
    instructions,
    ...(sizeTable ? { sizeTable } : {}),
    example: { preferences: { ...(questions[0] ? { [questions[0].id]: questions[0].options[0].label } : {}), note: '填写用户回答摘要或传 { skipped: true }' } },
  }
}

function needsQuestionsResult(mediaKind, toolName, args) {
  if (hasPreferences(args)) return null
  return {
    status: 'needs_questions',
    kind: mediaKind,
    tool: toolName,
    rules: buildQuestionRules(toolName),
    note: '请先调用 ask_user_question 向用户提出 rules.questions 中的问题（可依用户需求调整措辞/选项；用户已明确的项目可省略），得到回答后把结果并入参数并带上 preferences 对象重新调用本工具。',
  }
}

function resolveJobsService(ctx) {
  try {
    const jobs = typeof ctx.get === 'function' ? ctx.get('jobs') : ctx.jobs
    if (jobs) return jobs
  } catch {}
  try { return ctx.jobs } catch { return undefined }
}

function runningRenderText(value) {
  if (value?.count > 1) return '已提交 ' + value.count + ' 个并发生成任务（jobId：' + String(value?.jobId || '') + '，模型：' + String(value?.model || '') + '）。' + (value?.hint || BACKGROUND_HINT)
  return '已提交后台生成任务（jobId：' + String(value?.jobId || '') + '，模型：' + String(value?.model || '') + '）。' + (value?.hint || BACKGROUND_HINT) + '。'
}

function imageResultText(ctx, signer, value) {
  return '![' + String.fromCharCode(29983, 25104, 22270, 29255) + '](' + fileUrl(ctx, signer, value.path) + ')\n生成图片本地路径：' + value.path
}

function mediaResultText(signer, label, value) {
  const lines = [label + '本地路径：' + value.path]
  lines.push('链接：' + API_PREFIX + '/files/' + encodeURIComponent(signer.sign(value.path)))
  if (value.durationSeconds > 0) lines.push('时长：' + value.durationSeconds + ' 秒')
  return lines.join('\n')
}

function batchImageResultText(ctx, signer, value) {
  const lines = ['已生成 ' + value.succeeded + '/' + value.total + ' 张图片']
  value.items.forEach((item, i) => {
    if (item.ok && item.payload?.path) lines.push(imageResultText(ctx, signer, item.payload))
    else lines.push('任务 ' + (i + 1) + ' 失败：' + (item.error || '未知错误'))
  })
  return lines.join('\n')
}

function batchMediaResultText(signer, label, unitWord, value) {
  const lines = ['已生成 ' + value.succeeded + '/' + value.total + ' ' + unitWord]
  value.items.forEach((item, i) => {
    if (item.ok && item.payload?.path) lines.push(mediaResultText(signer, label, item.payload))
    else lines.push('任务 ' + (i + 1) + ' 失败：' + (item.error || '未知错误'))
  })
  return lines.join('\n')
}

function shortErrorText(error, max = 300) {
  const status = Number(error?.status || error?.statusCode || 0)
  const raw = String(error?.message || error || '未知错误').replace(/\s+/g, ' ').trim()
  return ((status ? 'HTTP ' + status + '：' : '') + raw).slice(0, max)
}

const tasksParameter = {
  type: 'array', minItems: 1,
  items: { type: 'object', additionalProperties: true },
  description: '一次提交多个独立生成任务（数量不限，至少 1 个），每项接受该工具的单任务字段（prompt/size/quality/params/negative_prompt/images/audios/videos/image_mode/options/model/inspect_result 等）；提供 tasks 时忽略 output_count/output_index/batch_confirmation；所有任务并发执行，返回一个 jobId。',
}

/** Returns null for single-task execution, or an array of per-task arg objects for batch execution. */
function normalizeBatchArgs(args) {
  if (args?.tasks !== undefined) {
    if (!Array.isArray(args.tasks) || args.tasks.length < 1) {
      throw new Error('tasks 必须是由至少 1 个任务对象组成的数组（数量不限）。')
    }
    for (const item of args.tasks) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('tasks 的每一项必须是对象（该工具的单任务参数字段）。')
    }
    return args.tasks.map(item => {
      const task = { ...item }
      // Per-task copies are not allowed: strip batch/copy controls so a task item cannot multiply
      // deliverables or inflate usage records.
      delete task.output_count; delete task.output_index; delete task.batch_confirmation; delete task.tasks; delete task.preferences
      return task
    })
  }
  const count = args?.output_count
  if (count !== undefined && (!Number.isSafeInteger(count) || count < 1)) {
    throw new Error('output_count 必须是大于等于 1 的整数（默认 1，数量不限）。')
  }
  if (Number.isSafeInteger(count) && count >= 2) {
    const base = { ...args }
    delete base.output_count; delete base.output_index; delete base.batch_confirmation; delete base.tasks
    return Array.from({ length: count }, () => ({ ...base }))
  }
  return null
}

function summarizeBatch(items, total) {
  return { items, total, succeeded: items.filter(item => item.ok).length }
}

function batchJobOutcome(value, text) {
  if (value.succeeded > 0) return { status: 'completed', result: text }
  const firstErr = value.items.find(item => !item.ok)?.error || '批量任务全部失败'
  return { status: 'failed', detail: String(firstErr).slice(0, 200), result: text }
}

function failureOutcome(error, action) {
  const short = shortErrorText(error, 300)
  return {
    status: 'failed',
    detail: short,
    result: action + '失败：' + short,
  }
}

/**
 * Start an upstream+save task on the DSH jobs registry and return immediately with a running handle.
 * Returns null when jobs/tool-jobs are unavailable or admission is refused, so the caller runs the
 * original synchronous path unchanged.
 */
function startMediaBackground({ ctx, log, exec, mediaKind, action, model, prompt, timeoutMs, progress, submitWork, formatResult, count, hintText, labelText, descriptionText, mapOutcome }) {
  const jobs = resolveJobsService(ctx)
  const owner = exec?.agent?.id
  if (!jobs || typeof jobs.start !== 'function' || !owner) return null
  const controller = new AbortController()
  let cancelled = false
  let cancelReason = ''
  const summary = String(prompt || '').replace(/\s+/g, ' ').trim().slice(0, 60)
  const label = action + ' · ' + String(model || '') + (summary ? ' · ' + summary : '')
  let startedId
  try {
    startedId = jobs.start({
      kind: 'media-generation',
      label: labelText || label,
      description: descriptionText || action + '（后台媒体生成任务）',
      owner,
      toolCall: { callId: exec.callId, rootCallId: exec.rootCallId ?? exec.callId },
      outputLimitBytes: 65536,
      run(job) {
        try { job.updateProgress?.(progress) } catch {}
        const signal = makeSignal({ signal: controller.signal }, timeoutMs)
        const done = (async () => {
          try {
            const value = await submitWork(signal, job)
            if (mapOutcome) return mapOutcome(value)
            return { status: 'completed', result: formatResult(value) }
          } catch (error) {
            if (cancelled || controller.signal.aborted) {
              return { status: 'killed', detail: cancelReason || '生成任务已取消' }
            }
            return failureOutcome(error, action)
          }
        })()
        return {
          cancel(reason) {
            if (cancelled) return
            cancelled = true
            cancelReason = typeof reason === 'string' && reason.trim() ? reason.trim() : '生成任务已取消'
            try { controller.abort() } catch {}
          },
          done,
        }
      },
    })
  } catch (error) {
    try { controller.abort() } catch {}
    try { log('media background job unavailable, running synchronously: ' + (error?.message || String(error))) } catch {}
    return null
  }
  const jobId = typeof startedId === 'string' ? startedId : startedId?.id != null ? String(startedId.id) : ''
  if (!jobId) return null
  return { status: 'running', jobId, kind: mediaKind, model: String(model || ''), ...(count ? { count } : {}), hint: hintText || BACKGROUND_HINT }
}

async function recordPricingUsage(pricing, log, payload) {
  if (!pricing || typeof pricing.recordUsage !== 'function') return
  try { await pricing.recordUsage(payload) } catch (error) {
    try { log('pricing recordUsage failed: ' + (error?.message || String(error))) } catch {}
  }
}

export function createGenerationTools(ctx, { store, settingsMemory, authorizeOutput, signer, options = {}, pricing: pricingOption }) {
  const pricing = pricingOption || options.pricing
  const log = options.log || (() => {})
  const fetchImpl = options.fetch || globalThis.fetch
  const calls = createCallRegistry()
  const runImageApi = options.executeImageApi || ((req) => executeImageApi(req))
  const runGenerateMedia = options.generateMedia || ((req) => generateMedia(req))

  const presentFile = (exec, file, description) => {
    try {
      const projections = ctx.get?.('sessionProjections')
      const boundary = projections && exec?.agent ? projections.stateOf(exec.agent.session, 'turnBoundary') : undefined
      if (boundary && boundary.openTurnStartSeq !== null && boundary.lastTurn !== undefined) {
        pendingPresentations.set(exec, { session: exec.agent.session, turn: boundary.lastTurn, callId: exec.callId, file, description })
      }
    } catch {}
  }
  const pendingPresentations = new Map()
  ctx.on?.('tools/result', (exec, result) => {
    const item = pendingPresentations.get(exec)
    if (!item) return
    pendingPresentations.delete(exec)
    if (result?.isError) return
    try { item.session.append('deliverables/presented', { turn: item.turn, callId: item.callId, files: [{ path: item.file, description: item.description }] }) } catch {}
  })

  const imageSnapshotOf = (config) => {
    const view = imageView(config)
    return { view, current: settingsSnapshot(view.payload) }
  }

  function imageHandoff(exec, kind, config) {
    const session = exec?.agent?.session
    if (!session) return null
    const { view, current } = imageSnapshotOf(config)
    const payload = current.payload
    if (!payload.model) {
      return { path: '', needsSettings: true, settings: settingsForModel(payload), note: '还没有选择生图模型，这次没有生成。请让用户先在设置里选择一个模型，再按 settings 写提示词调用本工具。' }
    }
    if (kind === 'edit' && payload.canEdit === false) return null
    const signature = current.signature
    if (settingsMemory.readInStep(exec.toolSet, signature, '')) {
      return { path: '', needsSettings: true, note: '这次没有生成。使用同一步返回的配置结果，在下一步重新调用。' }
    }
    const { state, reply } = settingsMemory.read(session, current, { step: exec.toolSet, scope: '', onlyIfNeeded: true, transform: settingsForModel })
    if (!reply) return null
    return {
      path: '', needsSettings: true, settings: reply,
      note: (state === 'stale' ? '配置在你上次读取后改过了，这次没有生成。' : state === 'refresh' ? '已重新返回完整配置，这次没有生成。' : '本会话还没读过生图配置，这次没有生成。')
        + (reply.changes ? '按变更更新已有配置；找不到对应基线时用 refresh:true 重读。' : '使用这份 settings。')
        + '保留仍符合设置的参数，再发起新调用。',
    }
  }

  function pickImage(config, kind, args) {
    const image = compatSections(config).image
    const providers = image?.providers || []
    if (!providers.length) throw new Error('还没有配置生图模型，请先在设置里添加提供商、模型和 API Key。')
    const active = image.active || {}
    if (!active.providerId) throw new Error('还没有选择当前生图提供商。')
    const provider = providers.find(p => p.id === active.providerId)
    if (!provider) throw new Error('当前选中的生图提供商不存在。')
    const activeModel = String(active.model || '').trim()
    if (!activeModel) throw new Error('还没有选择当前生图模型。')
    const requestedProvider = String(args?.provider || '').trim()
    if (requestedProvider && requestedProvider !== provider.id && requestedProvider !== provider.name) {
      throw settingsMismatch('提供商由用户在设置里固定（当前：' + (provider.name || provider.id) + '），请求的是 ' + requestedProvider + '。请沿用当前提供商')
    }
    const requestedModel = String(args?.model || '').trim()
    const models = Array.isArray(provider.models) ? provider.models : []
    const editCapable = models.filter(id => safeCaps(provider, id).canEdit)
    let model
    if (activeModel === 'auto') {
      if (requestedModel && models.length && !models.includes(requestedModel)) throw settingsMismatch('Auto 模式只能选当前提供商列表里的模型 ID（models）')
      if (kind === 'edit') {
        const chosen = requestedModel || editCapable[0] || ''
        if (!chosen || !editCapable.includes(chosen)) {
          if (editCapable.length) throw settingsMismatch('Auto 模式下该模型不支持图生图：' + (requestedModel || chosen) + '。请核对 editModelIndexes')
          throw new Error('Auto 模式下当前提供商没有支持图生图的模型，请换一个支持编辑的模型。')
        }
        model = chosen
      } else {
        if (!models.length) throw new Error('模型列表为空，请先添加模型。')
        if (!requestedModel) throw settingsMismatch('Auto 模式下必须由你选一个模型：从 models 选择并通过 model 传入')
        model = requestedModel
      }
    } else {
      if (requestedModel && requestedModel !== activeModel) throw settingsMismatch('当前选中的模型是 ' + activeModel + '（提供商 ' + (provider.name || provider.id) + '），请求的是 ' + requestedModel + '。模型只能由用户切换，固定时省略 model')
      model = activeModel
    }
    if (!models.includes(model)) throw new Error(models.length ? '当前模型不在提供商的模型目录里，请补全目录。' : '当前提供商还没有模型 ID。')
    const caps = safeCaps(provider, model)
    if (kind === 'edit' && !caps.canEdit) throw new Error('该模型不支持图生图：' + model + '。请换一个支持编辑的模型。')
    const resolvedProvider = resolveModelProfileProvider(provider, model)
    if (!resolvedProvider.baseUrl) throw new Error('生图提供商缺少 API 地址（baseUrl）。')
    if (!caps.adapterId || caps.adapterId === 'auto') throw new Error('提供商还没有选择有效的 API 协议（adapter）。')
    return { provider: resolvedProvider, rawProvider: provider, model, caps }
  }

  async function executeImage(kind, args, exec) {
    const preGate = needsQuestionsResult('image', kind === 'edit' ? 'image_edit' : 'image_generate', args)
    if (preGate) return preGate
    const config = await store.read()
    const defaults = imageDefaultsOf(config)
    const run = async () => {
      const handoff = imageHandoff(exec, kind, config)
      if (handoff) return handoff
      const authorization = authorizeOutput('image', args, exec, defaults.outputLimit !== false)
      if (authorization.warning) return authorization.warning
      const batchTasks = normalizeBatchArgs(args)
      const cwd = sessionCwd(ctx, exec)
      const prepareOne = async (taskArgs) => {
        const picked = pickImage(config, kind, taskArgs)
        const { provider, model, caps } = picked
        const mDefaults = defaultsForModel(defaults, picked.rawProvider || provider, model)
        const preset = selectedPromptPreset(mDefaults)
        const prompt = preset ? renderPresetPrompt(preset, taskArgs.prompt) : String(taskArgs?.prompt || '').trim()
        if (preset && !prompt) throw new Error('当前预设包含 {prompt}，请在 prompt 中传入要填充的内容。')
        if (!prompt) throw new Error('prompt 不能为空。')
        const negativePrompt = preset ? '' : String(taskArgs?.negative_prompt || '').trim()
        if (kind === 'edit' && (!Array.isArray(taskArgs.images) || !taskArgs.images.length)) throw new Error('图片编辑至少需要 1 张参考图（images）。')
        const { apiKey } = await store.resolveImageCredential(picked.rawProvider || provider)
        if (!apiKey && !provider.optionalKey && provider.auth?.mode !== 'none') {
          throw new Error('生图提供商「' + (provider.name || provider.id) + '」缺少 API Key，请在设置或凭据库配置后重试。')
        }
        const qualityFixed = mDefaults.quality && mDefaults.quality !== 'auto'
        let quality
        if (qualityFixed) quality = mDefaults.quality
        else if (taskArgs.quality && taskArgs.quality !== 'auto') {
          if (caps.qualityOptions?.length && !caps.qualityOptions.includes(taskArgs.quality)) throw settingsMismatch('当前模型不支持质量档位 ' + String(taskArgs.quality).slice(0, 32) + '。可选：' + caps.qualityOptions.join(' / '))
          quality = taskArgs.quality
        }
        const sizeModeFixed = mDefaults.auto === false
        let size
        if (sizeModeFixed) size = String(mDefaults.preset || (String(mDefaults.width || 1024) + 'x' + String(mDefaults.height || 1024)))
        else size = String(taskArgs.size || '').trim() || undefined
        const run = async (signal, job) => {
          let images = []
          if (kind === 'edit') images = await loadImageReferences(taskArgs.images, cwd, fetchImpl, signal)
          const result = await runImageApi({
            kind, provider, model, apiKey, prompt, negativePrompt: negativePrompt || undefined,
            size, quality, images, params: taskArgs.params, signal, fetch: fetchImpl,
            onProgress: p => { try { options.onProgress?.(exec, p) } catch {} },
          })
          const saved = await saveImageBytes(result, defaults, cwd, store.directory, model)
          const payload = { path: saved.file, model: saved.model }
          if (cwd && saved.file.startsWith(path.resolve(cwd) + path.sep)) payload.workspaceFile = true
          for (const key of ['size', 'generated', 'original', 'note', 'jobId']) if (result?.[key]) payload[key] = result[key]
          if (defaults.proactiveRead === true) {
            try {
              const attachments = ctx.get?.('attachments')
              if (typeof attachments?.saveImage === 'function') {
                const ref = await attachments.saveImage({ data: result.bytes, mediaType: saved.mime, name: path.basename(saved.file) })
                if (ref?.attachmentId) payload.image = {
                  attachmentId: String(ref.attachmentId), mediaType: ref.mediaType, bytes: ref.bytes, width: ref.width, height: ref.height,
                  ...(ref.name !== undefined ? { name: String(ref.name) } : {}),
                  ...(ref.originalDimensions ? { originalDimensions: { width: ref.originalDimensions.width, height: ref.originalDimensions.height } } : {}),
                }
              }
            } catch { log('generated image attach failed') }
          }
          if (!job) presentFile(exec, saved.file, 'AI 生成图片')
          await recordPricingUsage(pricing, log, { toolName: kind === 'edit' ? 'image_edit' : 'image_generate', args: taskArgs, providerId: (picked.rawProvider || provider)?.id || '', modelId: model, result: payload, jobId: job?.id, status: 'completed' })
          return payload
        }
        return { taskArgs, provider, model, prompt, run }
      }
      const action = kind === 'edit' ? '编辑图片' : '生成图片'
      if (!batchTasks) {
        const single = await prepareOne(args)
        const running = startMediaBackground({
          ctx, log, exec, mediaKind: 'image', action, model: single.model, prompt: single.prompt, timeoutMs: 360000,
          progress: (kind === 'edit' ? '图像编辑中 · ' : '图像生成中 · ') + single.model,
          submitWork: (signal, job) => authorization.submit(() => single.run(signal, job), { provider: single.provider, model: single.model }),
          formatResult: value => imageResultText(ctx, signer, value),
        })
        if (running) return running
        return authorization.submit(() => single.run(makeSignal(exec, 360000), undefined), { provider: single.provider, model: single.model })
      }
      const prepared = await Promise.all(batchTasks.map(prepareOne))
      const n = prepared.length
      const runBatch = async (signal, job) => {
        const settled = await Promise.allSettled(prepared.map(p => p.run(signal, job)))
        const items = settled.map(r => r.status === 'fulfilled' ? { ok: true, payload: r.value } : { ok: false, error: shortErrorText(r.reason) })
        return summarizeBatch(items, n)
      }
      const batchText = value => batchImageResultText(ctx, signer, value)
      const running = startMediaBackground({
        ctx, log, exec, mediaKind: 'image', action, model: prepared[0].model,
        prompt: n + ' 个任务：' + prepared[0].prompt, timeoutMs: 360000,
        progress: action + '中 · ' + n + ' 个任务并发',
        labelText: action + ' ×' + n + ' · ' + prepared[0].model + ' · ' + n + ' 个任务',
        descriptionText: action + '（批量 ' + n + ' 个并发任务）',
        count: n,
        hintText: '已同时提交 ' + n + ' 个任务，完成后自动通知；可用 job_kill 取消整批，或 job_output 查看结果',
        submitWork: (signal, job) => runBatch(signal, job),
        formatResult: batchText,
        mapOutcome: value => batchJobOutcome(value, batchText(value)),
      })
      if (running) return running
      return runBatch(makeSignal(exec, 360000), undefined)
    }
    return calls.run(invocationKey(exec, kind === 'edit' ? 'image_edit' : 'image_generate'), JSON.stringify(args || {}), run)
  }

  function mediaSnapshot(payload) {
    return settingsSnapshot(payload)
  }

  function mediaHandoff(kind, exec, current, issue) {
    const session = exec?.agent?.session
    if (!session) return null
    const scope = kind
    if (settingsMemory.readInStep(exec.toolSet, current.signature, scope)) {
      return { path: '', needsSettings: true, note: issue || '这次没有生成。使用同一步返回的配置结果，在下一步重新调用。' }
    }
    const { state, reply } = settingsMemory.read(session, current, { scope, step: exec.toolSet, onlyIfNeeded: true })
    if (issue) return { path: '', needsSettings: true, ...(reply && { settings: reply }), note: issue }
    if (!reply) return null
    return {
      path: '', needsSettings: true, settings: reply,
      note: (state === 'stale' ? '配置在你上次读取后改过了，这次没有生成。' : state === 'refresh' ? '已重新返回完整配置，这次没有生成。' : '本会话还没读过此类媒体配置，这次没有生成。')
        + (reply.changes ? '应用变更；缺少对应基线时用 refresh:true 重读。' : '使用这份 settings。') + '保留仍符合设置的参数，再发起新调用。',
    }
  }

  const mediaSettingsOutput = {
    schema: { type: 'object', additionalProperties: true, properties: { audio: { type: 'object' }, video: { type: 'object' } } },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
  }

  const tools = []
  tools.push({
    name: 'image_settings',
    description: 'Read image generation/editing settings before first use or when image_generate/image_edit returns needsSettings. Returns either a full snapshot (with revision), a delta (apply changes at baseRevision, remove keys in removed, keep the rest), or { unchanged: true }. Pass refresh:true to force a full snapshot, or model with an exact ID from models to read candidate details. In Model Auto, editModelIndexes lists editable candidates (or "all"); candidateRevision stays stable while the candidate catalog is unchanged. With promptPreset.template, pass only the slot text for {prompt} in the prompt argument; with a fixed preset without template, omit prompt.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        refresh: { type: 'boolean', description: 'Force a full snapshot instead of a delta or unchanged reply.' },
        model: { type: 'string', description: 'Exact model ID from models (or the fixed active model) to read candidate capabilities, size/quality modes, and parameters.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { hint: { type: 'string' }, revision: { type: 'integer' }, baseRevision: { type: 'integer' }, unchanged: { type: 'boolean' } } },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    timeoutMs: 15000,
    async execute(args, exec) {
      const config = await store.read()
      const requested = String(args?.model || '').trim()
      const session = exec?.agent?.session
      const readOptions = { step: exec?.toolSet, refresh: args?.refresh === true, transform: settingsForModel }
      if (requested) {
        const imgSection = compatSections(config).image
        const provider = imgSection.providers.find(p => p.id === imgSection.active.providerId)
        const models = provider?.models || []
        const model = imgSection.active.model
        const allowed = provider && (model === 'auto' ? models.includes(requested) : model === requested)
        if (!allowed) return { hint: '该模型不在当前可选范围内。请从当前设置的模型目录 models 里选择。' }
        const editModels = models.filter(id => safeCaps(provider, id).canEdit)
        const payload = settingsPayload(candidateImageState(provider, requested, defaultsForModel(imgSection.defaults, provider, requested), editModels.includes(requested)), { includeParamDetails: true })
        return settingsMemory.read(session, settingsSnapshot(payload), { ...readOptions, scope: '', candidate: true }).reply
      }
      const { current } = imageSnapshotOf(config)
      return settingsMemory.read(session, current, { ...readOptions, scope: '' }).reply
    },
  })

  const imageOutput = {
    schema: {
      type: 'object', additionalProperties: true,
      properties: {
        path: { type: 'string' }, workspaceFile: { type: 'boolean' }, model: { type: 'string' },
        size: { type: 'string' }, generated: { type: 'string' }, original: { type: 'string' }, note: { type: 'string' },
        batch_confirmation: { type: 'string' }, jobId: { type: 'string' }, needsSettings: { type: 'boolean' }, settings: { type: 'object' },
        status: { type: 'string' }, kind: { type: 'string' }, hint: { type: 'string' }, rules: { type: 'object' }, tool: { type: 'string' }, count: { type: 'number' }, total: { type: 'number' }, succeeded: { type: 'number' }, items: { type: 'array' },
      },
    },
    presentationMeta(_args, result) {
      return result?.path && !result.needsSettings && result.status !== 'running' ? { dshMultimodalImage: { path: result.path, url: fileUrl(ctx, signer, result.path) } } : null
    },
    render(_args, value) {
      if (value?.status === 'needs_questions') return [{ type: 'text', text: JSON.stringify(value) }]
      if (value?.status === 'running') return [{ type: 'text', text: runningRenderText(value) }]
      if (Array.isArray(value?.items)) {
        const blocks = [{ type: 'text', text: '已生成 ' + value.succeeded + '/' + value.total + ' 张图片' }]
        value.items.forEach((item, i) => {
          if (item?.ok && item.payload?.path) {
            blocks.push({ type: 'text', text: '![' + String.fromCharCode(29983, 25104, 22270, 29255) + '](' + fileUrl(ctx, signer, item.payload.path) + ')' })
            blocks.push({ type: 'text', text: '生成图片本地路径：' + item.payload.path })
          } else blocks.push({ type: 'text', text: '任务 ' + (i + 1) + ' 失败：' + (item?.error || '未知错误') })
        })
        return blocks
      }
      if (value?.batch_confirmation || value?.needsSettings) return [{ type: 'text', text: JSON.stringify(value) }]
      const blocks = []
      if (value?.path) blocks.push({ type: 'text', text: '![' + String.fromCharCode(29983, 25104, 22270, 29255) + '](' + fileUrl(ctx, signer, value.path) + ')' })
      if (value?.path) blocks.push({ type: 'text', text: '生成图片本地路径：' + value.path })
      if (value?.note) blocks.push({ type: 'text', text: value.note })
      if (value?.jobId) blocks.push({ type: 'text', text: '任务 ID ' + value.jobId })
      if (value?.image) blocks.push({ type: 'image', attachment: value.image })
      return blocks
    },
  }

  const commonImageProps = {
    ...outputParameters,
    tasks: tasksParameter,
    preferences: preferencesParameter,
    prompt: { type: 'string', description: 'Final prompt (or only the slot content when settings.promptPreset.template is present; omit prompt for a fixed preset without template). Preserve exact quoted in-image text and constraints.' },
    negative_prompt: { type: 'string', description: 'Optional elements to avoid, only for models that support negative prompts and when prompt presets are not active.' },
    size: { type: 'string', description: 'Size like "1024x1536", an accepted aspect or tier, only when settings.sizeMode is "auto". Omit in fixed size mode.' },
    quality: { type: 'string', description: 'Quality value from settings.qualityOptions, only when settings.qualityMode is "auto".' },
    model: { type: 'string', description: 'Model ID. Required in Model Auto for image_generate (and selectable from editModels for edit); omit or pass the exact active model in fixed mode. Never used to switch away from the user selection.' },
    provider: { type: 'string', description: 'Optional consistency check against the selected provider id or name; mismatches are rejected.' },
    params: { type: 'object', additionalProperties: true, description: 'Optional workflow parameters listed in settings.params.' },
  }

  tools.push({
    name: 'image_generate',
    description: [
      'Generate a new image from text with the active image model and provider chosen by the user. For editing an existing image with reference images use image_edit.',
      'Before first use in a chat, read image_settings. If a call returns needsSettings, no image was submitted: apply the returned settings (delta or full snapshot) and call again on a later step.',
      outputLimitDescription,
      'Model selection is controlled by the user: in Model Auto (settings.model === "auto"), pass model from settings.models; in fixed model mode omit model. provider, when passed, must match the active provider. Size and quality arguments are honored only in their auto modes (sizeMode / qualityMode); fixed values always win.',
      'When promptOptimization is true, write a clear prompt in the active model family dialect (subject, action, environment, composition, lighting, style as appropriate; follow settings.hint and promptPreset). When promptOptimization is false or a fixed preset applies, keep the user wording / preset template without creative expansion.',
      'With settings.promptPreset.template present, pass only the {prompt} slot content; with a fixed preset template (no {prompt}), omit prompt. On success return the Markdown image line or local path cleanly; never claim to have inspected the result unless the user asks and you actually read it with read_image.' + BACKGROUND_DESCRIPTION + APPROVAL_DESCRIPTION,
    ].join(' '),
    parameters: { type: 'object', additionalProperties: false, properties: { ...commonImageProps } },
    output: imageOutput, timeoutMs: 360000,
    async execute(args, exec) { return executeImage('generate', args, exec) },
  })
  tools.push({
    name: 'image_edit',
    description: [
      'Edit or remix existing images using the active image provider and model. For text-only generation without references use image_generate. For redo without references use image_generate.',
      'Before first use in a chat, read image_settings. A needsSettings result submits nothing; apply the settings update and call again on a later step.',
      outputLimitDescription,
      'Pass 1 to 16 reference images in images (absolute local paths or http(s) URLs). Refer to them in order as 图1/图2 in the edit prompt, stating exactly what changes and what must stay unchanged. Respect fixed model/size/quality settings; in Model Auto omit model to use the first edit-capable candidate or choose one in editModelIndexes. provider must match the active provider if supplied.',
      'When promptOptimization is true, describe the edit clearly in the model dialect; when false, keep the user instruction wording. Do not describe changes you did not make. On success return the Markdown image line or local path cleanly; do not judge the output unless explicitly asked (use read_image if asked).' + BACKGROUND_DESCRIPTION + APPROVAL_DESCRIPTION,
    ].join(' '),
    parameters: {
      type: 'object', additionalProperties: false,
      properties: { ...commonImageProps, images: { type: 'array', minItems: 1, maxItems: MAX_REF_COUNT, items: { type: 'string' }, description: 'Ordered 1-16 reference images as local paths or http(s) URLs.' } },
    },
    output: imageOutput, timeoutMs: 360000,
    async execute(args, exec) { return executeImage('edit', args, exec) },
  })

  tools.push({
    name: 'media_settings',
    description: 'Read audio or video generation settings before using audio_generate, audio_edit, video_generate, or video_edit in a chat, or after a needsSettings handoff. Omit kind to read both kinds; pass kind (and optionally model) to narrow. In Model Auto, returns models and candidateRevision; query model to get that candidate promptGuide, audioType, delegated Auto options, and reference capabilities. Reuse cached candidate details while candidateRevision is unchanged. Apply needsSettings updates (changes at baseRevision, delete removed keys) before retrying; unchanged:true means settings have not changed. Only pass parameter keys listed in settings.options for Auto parameters; leave fixed picker settings out.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: MEDIA_KINDS, description: 'Media kind to read. Required when model is specified.' },
        model: { type: 'string', minLength: 1, maxLength: 256, description: 'Exact candidate ID from models for Model Auto, or the fixed model ID.' },
        refresh: { type: 'boolean', description: 'Force full settings snapshots instead of deltas or unchanged markers.' },
      },
    },
    output: mediaSettingsOutput, timeoutMs: 15000,
    async execute(args, exec) {
      const requested = args?.model !== undefined ? String(args.model).trim() : ''
      if (args?.model !== undefined && (!requested || requested.length > 256)) throw mediaMismatch('Pass a nonempty model ID from the current selection.')
      if (requested && !MEDIA_KINDS.includes(args?.kind)) throw mediaMismatch('Specify audio or video as kind when querying a model.')
      const kinds = args?.kind ? MEDIA_KINDS.filter(k => k === args.kind) : MEDIA_KINDS
      const config = await store.read()
      const imageDefaults = imageDefaultsOf(config)
      const out = {}
      for (const kind of kinds) {
        const selection = await mediaSelectionFor(store, config, kind)
        selection.proactiveRead = imageDefaults.proactiveRead === true
        if (requested) {
          let model = ''
          if (selection.provider) {
            if (selection.activeModel === 'auto') model = selection.provider.models?.includes(requested) ? requested : ''
            else model = requested === selection.activeModel ? requested : ''
          }
          if (!model) { out[kind] = { hint: 'This model is outside the current selection. Read the current settings to see available models.' }; continue }
          const detail = mediaModelDetail(selection, model, imageDefaults)
          out[kind] = settingsMemory.read(exec?.agent?.session, mediaSnapshot(detail.payload), { scope: kind, step: exec?.toolSet, refresh: args?.refresh === true, candidate: true }).reply
        } else {
          const payload = selection.activeModel === 'auto' && selection.provider
            ? mediaCatalogView(selection, imageDefaults)
            : selection.provider ? mediaModelDetail(selection, selection.activeModel, imageDefaults).payload
              : { configured: false, model: '', outputLimit: selection.outputLimit, proactiveRead: imageDefaults.proactiveRead === true, hint: selection.issue }
          out[kind] = settingsMemory.read(exec?.agent?.session, mediaSnapshot(payload), { scope: kind, step: exec?.toolSet, refresh: args?.refresh === true }).reply
        }
      }
      return out
    },
  })

  for (const kind of MEDIA_KINDS) {
    for (const editing of [false, true]) {
      const spec = MEDIA_SPEC[kind]
      const name = (kind === 'video' ? 'video_' : 'audio_') + (editing ? 'edit' : 'generate')
      const isVideo = kind === 'video'
      const description = [
        editing ? 'Edit or create ' + kind + ' from user-supplied reference material. For text-only creation use ' + (isVideo ? 'video_generate' : 'audio_generate') + '.' : 'Generate ' + kind + ' from a text prompt using the active ' + kind + ' model selected by the user. For reference-guided creation or editing use ' + (isVideo ? 'video_edit' : 'audio_edit') + '.',
        'Call media_settings with kind "' + kind + '" before the first call in this chat. A needsSettings result submits nothing: apply the returned settings and retry on a later step.',
        outputLimitDescription,
        'Model Auto: pass model with an exact ID from settings.models (read candidate details with media_settings model=... when needed). Fixed model: omit model or pass the exact active model ID; a different model is rejected. Never switch providers to bypass a failure.',
        'Follow settings.promptGuide when writing prompts. When promptOptimization is false keep the user wording unless they request a rewrite. With settings.promptPreset: pass only {prompt} slot text when template is present, otherwise omit prompt.',
        isVideo && !editing ? 'To watch an existing video or check generated video when the user asks, use read_video; if the model lacks native video input, extract frames with shell ffmpeg and read them with read_image. Simple titles, charts and page animations are better built with deterministic code.' : '',
        isVideo && editing ? 'Pass ordered reference images in images (local absolute paths or HTTP(S) URLs) or reference videos in videos. Use image_mode ("first_frame", "first_last_frames", or "reference") for the role of the images; describe what moves and what stays consistent.' : '',
        !isVideo && editing ? 'Pass ordered HTTP(S) reference audio URLs in audios (respecting settings.audioReference maxCount when present). When audioType is speech, prompt is the transcript to synthesize; follow promptGuide for supported delivery and emotion cues.' : '',
        !isVideo && !editing ? 'When settings.audioType is speech, prompt is the exact text to speak; for music or sound effects describe style, mood, instruments and structure as promptGuide suggests. To listen to existing audio use read_audio.' : '',
        'Choose values for Auto parameters listed in settings.options via options; leave fixed settings out. Report unresolved failures verbatim. On success DSH delivers the file/player; only analyze the output when the user explicitly asks (set inspect_result true to get its path, then read with read_video/read_audio or ffmpeg + read_image when native media input is unsupported). Do not open, transcribe, or critique the result on your own initiative.' + BACKGROUND_DESCRIPTION + APPROVAL_DESCRIPTION,
      ].filter(Boolean).join(' ')

      const tool = {
        name, description,
        parameters: {
          type: 'object', additionalProperties: false,

          properties: {
            ...outputParameters,
            tasks: tasksParameter,
    preferences: preferencesParameter,
            prompt: { type: 'string', description: 'Prompt text, transcript (for speech), or {prompt} slot content for a prompt preset.' },
            model: { type: 'string', minLength: 1, maxLength: 256, description: 'Required in Model Auto (exact ID from settings.models); omit in fixed model mode.' },
            ...(!isVideo && editing ? { audios: { type: 'array', minItems: 1, maxItems: MAX_AUDIO_REFERENCES || 16, items: { type: 'string' }, description: 'Ordered HTTP(S) reference audio URLs.' } } : {}),
            ...(isVideo && editing ? {
              images: { type: 'array', minItems: 1, maxItems: VIDEO_IMAGE_MAX_COUNT || 16, items: { type: 'string' }, description: 'Ordered local absolute paths or HTTP(S) URLs of reference images.' },
              videos: { type: 'array', minItems: 1, maxItems: MAX_VIDEO_REFERENCES || 4, items: { type: 'string' }, description: 'Ordered reference video URLs or provider asset IDs.' },
              image_mode: { type: 'string', enum: ['first_frame', 'first_last_frames', 'reference'], description: 'Role of reference images; defaults based on image count.' },
            } : {}),
            options: { type: 'object', additionalProperties: true, description: 'Values for Auto parameters listed in settings.options.' },
            inspect_result: { type: 'boolean', description: 'Only when the user explicitly asks to inspect the result: return the path so it can be checked with read_video/read_audio (or ffmpeg + read_image).' },
          },
        },
        output: {
          schema: {
            type: 'object', additionalProperties: true,
            properties: { path: { type: 'string' }, model: { type: 'string' }, contentType: { type: 'string' }, durationSeconds: { type: 'number' }, batch_confirmation: { type: 'string' }, needsSettings: { type: 'boolean' }, settings: { type: 'object' }, note: { type: 'string' }, status: { type: 'string' }, kind: { type: 'string' }, jobId: { type: 'string' }, hint: { type: 'string' }, rules: { type: 'object' }, tool: { type: 'string' }, count: { type: 'number' }, total: { type: 'number' }, succeeded: { type: 'number' }, items: { type: 'array' } },
          },
          presentationMeta(_args, result) {
            if (!result?.path || result.needsSettings || result.batch_confirmation || result.status === 'running') return null
            const token = signer.sign(result.path)
            return {
              dshMultimodalMedia: {
                kind, token, url: API_PREFIX + '/files/' + encodeURIComponent(token),
                ...(result.contentType && { contentType: result.contentType }),
                ...(result.durationSeconds > 0 && { durationSeconds: result.durationSeconds }),
              },
            }
          },
          render(args, result) {
            if (result?.status === 'needs_questions') return [{ type: 'text', text: JSON.stringify(result) }]
            if (result?.status === 'running') return [{ type: 'text', text: runningRenderText(result) }]
            if (Array.isArray(result?.items)) {
              const blocks = [{ type: 'text', text: '已生成 ' + result.succeeded + '/' + result.total + ' ' + (isVideo ? '个视频' : '个音频') }]
              result.items.forEach((item, i) => {
                if (item?.ok && item.payload?.path) {
                  if (args?.inspect_result === true) blocks.push({ type: 'text', text: JSON.stringify({ path: item.payload.path }) })
                  else blocks.push({ type: 'text', text: spec.label + '本地路径：' + item.payload.path })
                  if (item.payload.file) blocks.push({ type: 'file', attachment: item.payload.file })
                } else blocks.push({ type: 'text', text: '任务 ' + (i + 1) + ' 失败：' + (item?.error || '未知错误') })
              })
              return blocks
            }
            if (result?.needsSettings || result?.batch_confirmation) return [{ type: 'text', text: JSON.stringify(result) }]
            const blocks = []
            if (args?.inspect_result === true) blocks.push({ type: 'text', text: JSON.stringify({ path: result.path }) })
            else if (result?.path) blocks.push({ type: 'text', text: spec.label + '本地路径：' + result.path })
            if (result?.file) blocks.push({ type: 'file', attachment: result.file })
            return blocks
          },
        },
        timeoutMs: spec.timeoutMs,
        async execute(args, exec) {
          const preGate = needsQuestionsResult(kind, name, args)
          if (preGate) return preGate
          const batchTasks = normalizeBatchArgs(args)
          const checkMediaRefs = (a) => {
            const hasAudio = a?.audios !== undefined
            const hasVisuals = a?.images !== undefined || a?.videos !== undefined
            if (!editing && (hasAudio || hasVisuals || a?.image_mode !== undefined)) throw new Error('带参考素材请使用 ' + (isVideo ? 'video_edit' : 'audio_edit') + '。')
            if (editing && (isVideo ? (!hasVisuals) : (!hasAudio || hasVisuals || a?.image_mode !== undefined))) {
              throw new Error(isVideo ? '视频编辑需要 images 或 videos 作为参考。' : '音频编辑需要 audios 作为参考。')
            }
          }
          if (!batchTasks) checkMediaRefs(args)
          const config = await store.read()
          const imageDefaults = imageDefaultsOf(config)
          const selection = await mediaSelectionFor(store, config, kind)
          selection.proactiveRead = imageDefaults.proactiveRead === true
          const activeModel = selection.activeModel
          const auto = activeModel === 'auto'
          const outerModelValid = args?.model === undefined || (typeof args.model === 'string' && args.model.trim() && args.model.length <= 256)
          if (!batchTasks && !outerModelValid) throw mediaMismatch('Pass a nonempty model ID from the current selection.')
          const requestedModel = outerModelValid && typeof args?.model === 'string' ? args.model.trim() : ''
          let model = ''
          if (selection.provider) {
            if (auto) model = requestedModel && requestedModel !== 'auto' && selection.provider.models?.includes(requestedModel) ? requestedModel : ''
            else model = !requestedModel || requestedModel === activeModel ? activeModel : ''
          }
          const viewDetail = auto ? (model ? mediaModelDetail(selection, model, imageDefaults) : null)
            : (selection.provider ? mediaModelDetail(selection, activeModel, imageDefaults) : null)
          const currentPayload = auto ? (selection.provider ? mediaCatalogView(selection, imageDefaults) : { configured: false, model: 'auto', hint: selection.issue })
            : viewDetail ? viewDetail.payload : { configured: false, model: activeModel, hint: selection.issue }
          const current = mediaSnapshot(currentPayload)
          const cwd = sessionCwd(ctx, exec)
          const outputDir = path.join(cwd || path.join(store.directory, 'out'), spec.folder)

          const run = async () => {
            const handoff = mediaHandoff(kind, exec, current, selection.issue)
            if (handoff) return handoff
            authorizeOutput(kind, args, exec, selection.outputLimit !== false)
            if (selection.issue) throw new Error(selection.issue)
            const prepareOne = async (taskArgs) => {
              checkMediaRefs(taskArgs)
              let taskRequestedModel = ''
              if (taskArgs?.model !== undefined) {
                if (typeof taskArgs.model !== 'string' || !taskArgs.model.trim() || taskArgs.model.length > 256) throw mediaMismatch('Pass a nonempty model ID from the current selection.')
                taskRequestedModel = taskArgs.model.trim()
              }
              let taskModel = ''
              if (selection.provider) {
                if (auto) taskModel = taskRequestedModel && taskRequestedModel !== 'auto' && selection.provider.models?.includes(taskRequestedModel) ? taskRequestedModel : ''
                else taskModel = !taskRequestedModel || taskRequestedModel === activeModel ? activeModel : ''
              }
              if (!taskModel) throw mediaMismatch(auto
                ? (taskRequestedModel ? 'Model Auto accepts only a model ID from the current provider catalog.' : 'Model Auto requires a model ID from settings.models.')
                : 'The user has fixed the model to ' + activeModel + '. Omit model to use that selection.')
              const detail = mediaModelDetail(selection, taskModel, imageDefaults)
              const promptPreset = detail.promptPreset || detailForExec(selection, taskModel, imageDefaults)?.promptPreset
              const prompt = promptPreset ? renderPresetPrompt(promptPreset, taskArgs.prompt) : String(taskArgs?.prompt || '').trim()
              if (detail.promptPreset && !prompt) throw new Error('当前预设包含 {prompt}，请在 prompt 中传入要填充的内容。')
              validateMediaPrompt(prompt, detail.generatorId, detail.canonicalModel)
              const provider = selection.provider
              const missingCreds = (detail.preset?.credentials || []).filter(c => c && typeof c === 'object' && c.required && !selection.credentials?.[c.name]).map(c => c.name)
              if (missingCreds.length) throw new Error('Add the ' + missingCreds.join(', ') + ' credential for the active provider in settings.')
              const sources = isVideo ? taskArgs?.images : undefined
              const videoSources = isVideo ? taskArgs?.videos : undefined
              const audioSources = !isVideo ? taskArgs?.audios : undefined
              const maxImg = VIDEO_IMAGE_MAX_COUNT || 16
              if (sources !== undefined && (!Array.isArray(sources) || !sources.length || sources.length > maxImg
                || sources.some(s => typeof s !== 'string' || !(path.isAbsolute(s.trim()) || /^https?:\/\//i.test(s.trim()))))) {
                throw new Error('请按顺序提供参考图（本地绝对路径或 HTTP(S) URL，数量不超过上限）。')
              }
              if (videoSources !== undefined && (!Array.isArray(videoSources) || !videoSources.length || videoSources.some(s => typeof s !== 'string' || !s.trim() || s.length > 8192))) {
                throw new Error('请按顺序提供参考视频来源（非空 URL 或路径）。')
              }
              if (audioSources !== undefined) {
                if (!Array.isArray(audioSources) || !audioSources.length || audioSources.some(u => typeof u !== 'string' || u.length > 8192 || !/^https?:\/\//i.test(u))) {
                  throw new Error('请提供 HTTP(S) URL 形式的参考音频 audios。')
                }
              }
              const optionsValue = mergeCallOptions(detail, taskArgs.options)
              const work = async (signal, job) => {
                const images = sources ? await loadImageReferences(sources, cwd, fetchImpl, signal) : undefined
                const asset = await runGenerateMedia({
                  providerId: detail.protocolId || protocolOf(provider), model: taskModel, schemaModel: taskModel, audioType: detail.audioType,
                  prompt, baseUrl: detail.baseUrl || provider.baseUrl, apiKey: selection.apiKey || '', auth: provider.auth,
                  headers: detail.headersObject || {},
                  credentials: selection.credentials || {}, options: optionsValue, optionMappings: detail.optionMappings,
                  images: images || [], imageMode: taskArgs.image_mode, imageInput: detail.resolved.imageInput,
                  videos: videoSources || [], audios: audioSources || [], signal,
                  fetch: fetchImpl,
                })
                const saved = await saveMediaAsset(outputDir, asset, kind)
                const payload = { ...saved, model: taskModel }
                if (asset.durationSeconds > 0) payload.durationSeconds = asset.durationSeconds
                if (selection.proactiveRead) await attachMediaFile(ctx, payload, log)
                if (!job) presentFile(exec, saved.path, 'AI ' + spec.label)
                await recordPricingUsage(pricing, log, { toolName: name, args: taskArgs, providerId: provider?.id || '', modelId: taskModel, result: payload, jobId: job?.id, status: 'completed' })
                return payload
              }
              return { model: taskModel, prompt, run: work }
            }
            const action = (editing ? '编辑' : '生成') + spec.label
            if (!batchTasks) {
              const single = await prepareOne(args)
              const running = startMediaBackground({
                ctx, log, exec, mediaKind: kind, action, model: single.model, prompt: single.prompt, timeoutMs: spec.timeoutMs - 5000,
                progress: (editing ? spec.label + '编辑中 · ' : spec.label + '生成中 · ') + single.model,
                submitWork: (signal, job) => single.run(signal, job),
                formatResult: value => mediaResultText(signer, spec.label, value),
              })
              if (running) return running
              return single.run(makeSignal(exec, spec.timeoutMs - 5000), undefined)
            }
            const prepared = await Promise.all(batchTasks.map(prepareOne))
            const n = prepared.length
            const runBatch = async (signal, job) => {
              const settled = await Promise.allSettled(prepared.map(p => p.run(signal, job)))
              const items = settled.map(r => r.status === 'fulfilled' ? { ok: true, payload: r.value } : { ok: false, error: shortErrorText(r.reason) })
              return summarizeBatch(items, n)
            }
            const batchText = value => batchMediaResultText(signer, spec.label, isVideo ? '个视频' : '个音频', value)
            const running = startMediaBackground({
              ctx, log, exec, mediaKind: kind, action, model: prepared[0].model,
              prompt: n + ' 个任务：' + prepared[0].prompt, timeoutMs: spec.timeoutMs - 5000,
              progress: action + '中 · ' + n + ' 个任务并发',
              labelText: action + ' ×' + n + ' · ' + prepared[0].model + ' · ' + n + ' 个任务',
              descriptionText: action + '（批量 ' + n + ' 个并发任务）',
              count: n,
              hintText: '已同时提交 ' + n + ' 个任务，完成后自动通知；可用 job_kill 取消整批，或 job_output 查看结果',
              submitWork: (signal, job) => runBatch(signal, job),
              formatResult: batchText,
              mapOutcome: value => batchJobOutcome(value, batchText(value)),
            })
            if (running) return running
            return runBatch(makeSignal(exec, spec.timeoutMs - 5000), undefined)
          }
          const result = await calls.run(invocationKey(exec, name), JSON.stringify(args || {}), run)
          if (result?.path && args?.inspect_result !== true && selection.outputLimit !== false && args?.output_count === 1) {
            try { exec?.concludeTurn?.() } catch {}
          }
          return result
        },
      }
      tools.push(tool)
    }
  }
  return { tools }
}

export function imagePromptContext(config) {
  const view = imageView(config)
  return { state: view.state, signature: settingsSnapshot(view.payload).signature }
}

function detailForExec(selection, model, imageDefaults) {
  try { return mediaModelDetail(selection, model, imageDefaults) } catch { return null }
}
