import { randomUUID } from 'node:crypto'
import { createMediaConfigStore } from './config-store.js'
import { createSettingsMemory } from './settings-memory.js'
import { createOutputAuthorization } from './output-auth.js'
import { createPreviewSigner } from './http-util.js'
import { registerGenerationRoutes } from './routes.js'
import { createGenerationTools, imagePromptContext } from './tools.js'
import { createPricingStore } from './pricing.js'
import { CONFIG_STATE_MARKER, CONFIG_STATE_VARIABLE, GENERATION_APPROVAL_RULE_TEXT, GENERATION_INVOCATION_SKILL, GENERATION_REJECTION_CARD_HINT, GENERATION_TIMEOUT_CARD_HINT, configStateText, promptSectionText } from '../prompts/profiles.js'

const APPROVAL_TOOLS = {
  image_generate: { zh: '图像生成', en: 'Image generation', media: 'image' },
  image_edit: { zh: '图像编辑', en: 'Image editing', media: 'image' },
  audio_generate: { zh: '音频生成', en: 'Audio generation', media: 'audio' },
  audio_edit: { zh: '音频编辑', en: 'Audio editing', media: 'audio' },
  video_generate: { zh: '视频生成', en: 'Video generation', media: 'video' },
  video_edit: { zh: '视频编辑', en: 'Video editing', media: 'video' },
}

function cleanInline(value) { return String(value ?? '').replace(/\s+/g, ' ').trim() }

function clipText(value, max) {
  const text = cleanInline(value)
  return text.length > max ? text.slice(0, Math.max(1, max - 1)) + '…' : text
}

function baseNameOf(source) {
  const raw = String(source || '')
  const clean = raw.split(/[?#]/)[0]
  const parts = clean.split(/[\\/]/).filter(Boolean)
  return clipText(parts.length ? parts[parts.length - 1] : raw, 40)
}

function formatOptionValue(value) {
  if (value === null || value === undefined) return String(value)
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return clipText(value, 32)
  try { return clipText(JSON.stringify(value), 32) } catch { return clipText(String(value), 32) }
}

function compactOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) return ''
  const keys = Object.keys(options)
  const priority = ['voice', 'style', 'format', 'voiceDesign', 'instruction', 'duration', 'resolution', 'ratio', 'lyrics']
  keys.sort((a, b) => {
    const ia = priority.indexOf(a), ib = priority.indexOf(b)
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b)
  })
  return clipText(keys.map(k => k + '=' + formatOptionValue(options[k])).join(', '), 140)
}

function capLines(lines, max = 900) {
  const text = lines.filter(Boolean).join('\n')
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

/** Normalize a call into its deliverable list: explicit `tasks`, `output_count` copies, or the single call itself. */
function taskListOf(args) {
  const raw = Array.isArray(args?.tasks) ? args.tasks.filter(t => t && typeof t === 'object' && !Array.isArray(t)) : []
  if (raw.length) return raw
  const count = Number.isSafeInteger(args?.output_count) && args.output_count > 1 ? Math.min(args.output_count, 16) : 0
  if (count > 1) return Array.from({ length: count }, () => ({ ...args, output_count: 1, output_index: 1, batch_confirmation: undefined, tasks: undefined }))
  return null
}

function refsOf(args, showRefs) {
  const zh = [], en = [], refs = []
  for (const [key, zhLabel, enLabel] of [['images', '参考图', 'ref images'], ['audios', '参考音频', 'ref audios'], ['videos', '参考视频', 'ref videos']]) {
    const list = Array.isArray(args[key]) ? args[key] : []
    if (!list.length) continue
    const names = list.slice(0, 4).map(baseNameOf)
    refs.push({ kind: key, labelZh: zhLabel, labelEn: enLabel, count: list.length, names: showRefs ? list.slice(0, 8).map(baseNameOf) : [] })
    if (!showRefs) { zh.push(zhLabel + ' ' + list.length + ' 项'); en.push(enLabel + ' ' + list.length); continue }
    zh.push(zhLabel + ' ' + list.length + ' 项：' + names.join('、') + (list.length > 4 ? ' 等' : ''))
    en.push(enLabel + ' ' + list.length + ': ' + names.join(', ') + (list.length > 4 ? ', …' : ''))
  }
  return { zh, en, refs }
}

function paramsOf(args, showRefs) {
  const zh = [], en = []
  const optsText = compactOptions(args.options)
  if (args.size) { zh.push('size=' + clipText(args.size, 32)); en.push('size=' + clipText(args.size, 32)) }
  if (args.quality) { zh.push('quality=' + clipText(args.quality, 32)); en.push('quality=' + clipText(args.quality, 32)) }
  if (optsText) { zh.push('options: ' + optsText); en.push('options: ' + optsText) }
  const refs = refsOf(args, showRefs)
  if (refs.zh.length) { zh.push(clipText(refs.zh.join('；'), 150)); en.push(clipText(refs.en.join('; '), 150)) }
  if (args.inspect_result === true) { zh.push('inspect_result=true'); en.push('inspect_result=true') }
  return { zh, en }
}

/** Build the localized confirmation card detail and short audit reason for a generation call. */
export function buildGenerationApproval(toolName, rawArgs = {}, activeModel = '', pricingInfo, options = {}) {
  const meta = APPROVAL_TOOLS[toolName] || { zh: '媒体生成', en: 'Media generation', media: '' }
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {}
  const opts = options && typeof options === 'object' ? options : {}
  const showFullPrompt = opts.showFullPrompt !== false
  const showRefs = opts.showRefs !== false
  const timeoutSeconds = Number.isFinite(opts.timeoutSeconds) ? Math.max(0, Math.floor(opts.timeoutSeconds)) : 120
  const providerLabel = clipText(opts.providerName || opts.providerId || '', 60)
  const explicitModel = typeof args.model === 'string' ? args.model.trim() : ''
  const fixedActive = activeModel && activeModel !== 'auto' ? activeModel : ''
  const modelZh = clipText(explicitModel || (fixedActive ? fixedActive + '（当前选择 / active model）' : '当前选择（Auto）/ active model'), 90)
  const modelEn = clipText(explicitModel || (fixedActive ? fixedActive + ' (active model)' : 'current selection (Auto / active model)'), 90)
  const promptLimit = showFullPrompt ? 600 : 160
  const taskList = taskListOf(args)
  const count = taskList ? taskList.length : (Number.isSafeInteger(args.output_count) && args.output_count > 0 ? args.output_count : 1)
  const index = Number.isSafeInteger(args.output_index) && args.output_index > 0 ? args.output_index : 1
  const promptOf = (task) => clipText(task.prompt ?? '', promptLimit)
  const promptZh = taskList
    ? taskList.slice(0, 3).map((t, i) => '任务 ' + (i + 1) + '：' + (promptOf(t) || '（未提供 prompt）')).join('；') + (taskList.length > 3 ? '；…等 ' + taskList.length + ' 个任务' : '')
    : (promptOf(args) || '（未提供 prompt）')
  const promptEn = taskList
    ? taskList.slice(0, 3).map((t, i) => 'Task ' + (i + 1) + ': ' + (promptOf(t) || '(no prompt provided)')).join('; ') + (taskList.length > 3 ? '; … ' + taskList.length + ' tasks in total' : '')
    : (promptOf(args) || '(no prompt provided)')

  let paramsZh = [], paramsEn = []
  if (taskList) {
    const partsZh = [], partsEn = []
    taskList.slice(0, 3).forEach((task, i) => {
      const p = paramsOf(task, showRefs)
      partsZh.push('任务 ' + (i + 1) + '：' + (p.zh.length ? p.zh.join('，') : '默认参数'))
      partsEn.push('Task ' + (i + 1) + ': ' + (p.en.length ? p.en.join('; ') : 'defaults'))
    })
    if (taskList.length > 3) { partsZh.push('…等 ' + taskList.length + ' 个任务'); partsEn.push('… ' + taskList.length + ' tasks') }
    paramsZh = [clipText(partsZh.join('；'), 320)]
    paramsEn = [clipText(partsEn.join('; '), 320)]
  } else {
    const p = paramsOf(args, showRefs)
    paramsZh = p.zh; paramsEn = p.en
  }

  const timeoutZh = timeoutSeconds > 0
    ? '超时：若 ' + timeoutSeconds + ' 秒内未回复，将自动取消本次生成（不提交、不扣额度）。'
    : '超时：不超时，将一直等待你的选择。'
  const timeoutEn = timeoutSeconds > 0
    ? 'Timeout: if you do not reply within ' + timeoutSeconds + ' s, this generation is cancelled automatically (nothing is submitted or charged).'
    : 'Timeout: none — the card waits for your choice.'
  const afterZh = taskList
    ? '允许后将同时提交 ' + count + ' 个后台生成任务（并发执行），完成后自动通知；可用 job_kill 取消。'
    : '允许后将提交后台生成任务，完成后自动通知；可用 job_kill 取消。'
  const afterEn = taskList
    ? 'After you allow, ' + count + ' background generation tasks are submitted together and run concurrently; you are notified on completion, and job_kill cancels them.'
    : 'After you allow, a background generation job starts and notifies you on completion; use job_kill to cancel.'

  const quantityZh = taskList
    ? '数量：' + count + ' 个任务（一次同时提交，并发执行）'
    : (count > 1 ? '数量：' + count + ' 份（一次同时提交，并发执行）' : '数量：output_count=' + count + '，output_index=' + index + '（本次为第 ' + index + '/' + count + ' 条）')
  const quantityEn = taskList
    ? 'Quantity: ' + count + ' tasks (submitted together, run concurrently)'
    : (count > 1 ? 'Quantity: ' + count + ' deliverables (submitted together, run concurrently)' : 'Quantity: output_count=' + count + ', output_index=' + index + ' (item ' + index + ' of ' + count + ')')
  const reason = 'Confirm ' + toolName + ' with model ' + (explicitModel || fixedActive || 'Auto') + (taskList ? ' (tasks=' + count + ')' : ' (output_count=' + count + ', output_index=' + index + ')') + ' before submitting a billable generation request.'
  const zh = capLines([
    '【' + meta.zh + '】请确认是否执行（' + toolName + '）',
    ...(providerLabel ? ['供应商：' + providerLabel] : []),
    '模型：' + modelZh,
    '提示词/台词：' + promptZh,
    quantityZh,
    '关键参数：' + (paramsZh.length ? paramsZh.join('；') : '默认参数'),
    ...(pricingInfo && pricingInfo.textZh ? [clipText(pricingInfo.textZh, 260)] : []),
    timeoutZh,
    afterZh,
    '确认后才提交生成请求，可能消耗账户额度。请核对模型与参数后选择允许或拒绝。',
  ], 1100)
  const en = capLines([
    '[' + meta.en + '] Confirm execution (' + toolName + ')',
    ...(providerLabel ? ['Provider: ' + providerLabel] : []),
    'Model: ' + modelEn,
    'Prompt: ' + promptEn,
    quantityEn,
    'Parameters: ' + (paramsEn.length ? paramsEn.join('; ') : 'defaults'),
    ...(pricingInfo && pricingInfo.textEn ? [clipText(pricingInfo.textEn, 260)] : []),
    timeoutEn,
    afterEn,
    'The generation request is submitted only after confirmation and may consume account credits.',
  ], 1100)
  return { reason, zh, en }
}

/** Structured payload served to the client confirmation card (never contains credentials). */
export function buildConfirmationPayload(toolName, rawArgs = {}, activeSel = {}, pricingInfo, conf = {}) {
  const meta = APPROVAL_TOOLS[toolName] || { zh: '媒体生成', en: 'Media generation', media: '' }
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {}
  const showFullPrompt = conf.showFullPrompt !== false
  const showRefs = conf.showRefs !== false
  const taskList = taskListOf(args) || [args]
  const explicitModel = typeof args.model === 'string' ? args.model.trim() : ''
  const fixedActive = activeSel.modelId && activeSel.modelId !== 'auto' ? activeSel.modelId : ''
  const modelZh = clipText(explicitModel || (fixedActive ? fixedActive + '（当前选择 / active model）' : '当前选择（Auto）/ active model'), 90)
  const modelEn = clipText(explicitModel || (fixedActive ? fixedActive + ' (active model)' : 'current selection (Auto / active model)'), 90)
  const tasks = taskList.map((task, i) => {
    const refs = refsOf(task, showRefs).refs
    return {
      index: i + 1,
      prompt: clipText(task.prompt ?? '', showFullPrompt ? 600 : 160),
      size: task.size ? String(task.size) : '',
      quality: task.quality ? String(task.quality) : '',
      options: task.options && typeof task.options === 'object' && !Array.isArray(task.options) ? task.options : null,
      params: task.params && typeof task.params === 'object' && !Array.isArray(task.params) ? task.params : null,
      refs,
      rawArgs: task,
    }
  })
  return {
    id: '', toolName, actionZh: meta.zh, actionEn: meta.en,
    providerName: activeSel.providerName || '', providerId: activeSel.providerId || '',
    model: explicitModel || fixedActive || 'auto', modelZh, modelEn,
    count: tasks.length,
    tasks,
    pricing: pricingInfo ? { configured: pricingInfo.configured !== false, textZh: String(pricingInfo.textZh || ''), textEn: String(pricingInfo.textEn || '') } : null,
    timeoutSeconds: Number.isFinite(conf.timeoutSeconds) ? Math.max(0, Math.floor(conf.timeoutSeconds)) : 120,
    showFullPrompt, showRefs, showCost: conf.showCost !== false,
    preferences: args.preferences && typeof args.preferences === 'object' && !Array.isArray(args.preferences) ? args.preferences : null,
    createdAt: Date.now(),
  }
}

function hasPreferences(args) {
  const prefs = args && typeof args === 'object' ? args.preferences : undefined
  return Boolean(prefs && typeof prefs === 'object' && !Array.isArray(prefs) && Object.keys(prefs).length > 0)
}

function resolveUserQuestions(ctx) {
  try {
    const service = typeof ctx.get === 'function' ? ctx.get('userQuestions') : ctx.userQuestions
    if (service) return service
  } catch {}
  try { return ctx.userQuestions } catch { return undefined }
}

const DEFAULT_CONFIRMATION = Object.freeze({
  timeoutSeconds: 120, showCost: true, showFullPrompt: true, showRefs: true, hintAfterReject: true, skipModels: 'mimo-tts, mimo-v2.5-tts',
})

function readConfirmationSettings(store) {
  try {
    const cfg = store.readSync()
    const raw = cfg && cfg.behavior && typeof cfg.behavior === 'object' && cfg.behavior.confirmation && typeof cfg.behavior.confirmation === 'object' ? cfg.behavior.confirmation : {}
    const t = Number(raw.timeoutSeconds)
    const timeoutSeconds = Number.isFinite(t) && t >= 0 ? Math.min(3600, Math.floor(t)) : DEFAULT_CONFIRMATION.timeoutSeconds
    return {
      timeoutSeconds,
      showCost: raw.showCost !== false,
      showFullPrompt: raw.showFullPrompt !== false,
      showRefs: raw.showRefs !== false,
      hintAfterReject: raw.hintAfterReject !== false,
      skipModels: typeof raw.skipModels === 'string' ? raw.skipModels : DEFAULT_CONFIRMATION.skipModels,
    }
  } catch { return { ...DEFAULT_CONFIRMATION } }
}

function isExemptModel(skipModels, providerId, modelId) {
  const tokens = String(skipModels || '').split(/[\n,，;；]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
  if (!tokens.length) return false
  const pid = String(providerId || '').toLowerCase()
  const mid = String(modelId || '').toLowerCase()
  return tokens.some(tok => (pid && tok === pid) || (mid && (mid === tok || mid.startsWith(tok))))
}

function readActiveSelection(store, mediaKind) {
  try {
    const cfg = store.readSync()
    const sec = cfg?.[mediaKind] || cfg?.media?.[mediaKind] || {}
    const providerId = String(sec?.active?.providerId ?? cfg?.active?.[mediaKind]?.providerId ?? '')
    const modelId = String(sec?.active?.model ?? cfg?.active?.[mediaKind]?.modelId ?? '')
    let providerName = ''
    try {
      const list = Array.isArray(sec?.providers) ? sec.providers : (Array.isArray(cfg?.providers) ? cfg.providers : [])
      const found = list.find(p => p && String(p.id) === providerId)
      if (found) providerName = String(found.name || found.id || '')
    } catch {}
    return { providerId, modelId, providerName }
  } catch { return { providerId: '', modelId: '', providerName: '' } }
}

function safeEstimate(pricing, input) {
  try { return pricing && typeof pricing.estimate === 'function' ? pricing.estimate(input) : undefined } catch { return undefined }
}

export function applyGeneration(ctx, options = {}) {
  const log = (msg) => { try { (ctx.logger?.info || ctx.logger?.log)?.bind(ctx.logger)(String(msg)) } catch {} }
  const disposers = []
  const store = options.store || createMediaConfigStore({
    directory: options.directory,
    moDirectory: options.moDirectory,
    credentials: () => { try { return ctx.get?.('credentials') } catch { return undefined } },
    log,
  })
  // Warm up config + one-time migration immediately so prompt sections see settings before first tool call.
  store.read().catch(() => {})
  const settingsMemory = options.settingsMemory || createSettingsMemory(ctx)
  const authorizeOutput = options.authorizeOutput || createOutputAuthorization(ctx)
  const signer = options.signer || createPreviewSigner(store.directory)
  const pricing = options.pricing || createPricingStore({ directory: store.directory, log })
  const confirmations = new Map()
  const { tools } = createGenerationTools(ctx, { store, settingsMemory, authorizeOutput, signer, options, pricing })
  const registered = new Set()

  if (ctx.tools && typeof ctx.tools.register === 'function') {
    for (const tool of tools) {
      try {
        if (typeof ctx.effect === 'function') ctx.effect(() => ctx.tools.register(tool), 'dsh-multimodal-support: ' + tool.name)
        else disposers.push(ctx.tools.register(tool))
        registered.add(tool.name)
      } catch (error) {
        log('generation tool ' + tool.name + ' registration failed: ' + (error?.message || String(error)))
      }
    }
  }

  if (typeof ctx.on === 'function') {
    try {
      const disposeGate = ctx.on('tools/pre-execute', async (exec, next) => {
        const meta = APPROVAL_TOOLS[exec?.name]
        if (!meta) return next()
        const prior = await next()
        if (prior && prior.kind !== 'allow') return prior
        const args = exec?.arguments && typeof exec.arguments === 'object' ? exec.arguments : {}
        // Pre-call handshake: without `preferences` the tool only returns the question rules to the model
        // (it does not submit anything), so no confirmation card is needed for that call.
        if (!hasPreferences(args)) return { kind: 'allow' }
        const conf = readConfirmationSettings(store)
        const activeSel = readActiveSelection(store, meta.media)
        const explicitModel = typeof args.model === 'string' && args.model.trim() ? args.model.trim() : ''
        const resolvedModel = explicitModel || activeSel.modelId
        // Free models (default: Xiaomi MiMo TTS) are exempt from confirmation and may be called freely.
        if (isExemptModel(conf.skipModels, activeSel.providerId, resolvedModel)) return { kind: 'allow' }
        const pricingInfo = conf.showCost ? safeEstimate(pricing, { toolName: exec.name, args, providerId: activeSel.providerId, modelId: resolvedModel }) : undefined
        const approval = buildGenerationApproval(exec.name, exec?.arguments, activeSel.modelId || explicitModel, pricingInfo, {
          providerName: activeSel.providerName, providerId: activeSel.providerId,
          showFullPrompt: conf.showFullPrompt, showRefs: conf.showRefs, timeoutSeconds: conf.timeoutSeconds,
        })
        // Prefer the user-questions seam: its approval-intent card is not gated by the session approval policy
        // (danger-full-access presets set approval: never, which would auto-reject an approval-service ask without
        // showing a card). The plugin's client registers its own multi-level confirmation card for ids starting
        // with `confirm-generation`; the structured payload below is served by the private confirmations route.
        const uq = resolveUserQuestions(ctx)
        if (uq && typeof uq.ask === 'function' && exec?.agent) {
          const confirmId = 'confirm-generation-' + randomUUID()
          const payload = buildConfirmationPayload(exec.name, args, { ...activeSel, modelId: activeSel.modelId || explicitModel }, pricingInfo, conf)
          payload.id = confirmId
          confirmations.set(confirmId, payload)
          const dropConfirmation = () => {
            const timer = setTimeout(() => { confirmations.delete(confirmId) }, 60000)
            if (typeof timer.unref === 'function') timer.unref()
          }
          try {
            const request = {
              agent: exec.agent,
              signal: exec.signal,
              questions: [{
                id: confirmId,
                header: '生成确认',
                question: '是否执行本次生成？',
                detail: approval.zh,
                options: [
                  { label: '允许执行', description: '确认后提交生成请求，可能消耗账户额度。' },
                  { label: '拒绝', description: '不提交请求，不消耗额度。' },
                ],
                intent: {
                  kind: 'approval',
                  approve: '允许执行',
                  reject: '拒绝',
                  display: {
                    question: { en: 'Confirm generation', zh: '确认生成' },
                    detail: { en: approval.en, zh: approval.zh },
                    approve: { en: 'Allow', zh: '允许执行' },
                  },
                },
              }],
            }
            if (conf.timeoutSeconds > 0) request.timeoutMs = conf.timeoutSeconds * 1000
            const answer = await uq.ask(request)
            const item = answer && Array.isArray(answer.answers) ? answer.answers[0] : undefined
            const selected = item && Array.isArray(item.selected) ? item.selected : []
            if (selected.includes('允许执行')) return { kind: 'allow' }
            return { kind: 'deny', reason: 'the user rejected tool "' + exec.name + '"', info: { name: 'ApprovalError', code: 'APPROVAL_REJECTED' } }
          } catch (error) {
            const code = error && error.code ? String(error.code) : ''
            if (code === 'ASK_ABORTED') return { kind: 'cancel' }
            if (code === 'ASK_TIMED_OUT') {
              return {
                kind: 'deny',
                reason: 'the user did not respond to the confirmation within ' + conf.timeoutSeconds + 's; the generation was not submitted',
                info: { name: 'ApprovalError', code: 'APPROVAL_TIMEOUT' },
              }
            }
            // DELEGATED_CALLER (subagent), NO_PROVIDER, BAD_INTENT, etc.: log the code and fall back to the native approval service.
            log('generation confirmation card unavailable (' + (code || (error && error.name) || 'error') + '): ' + String((error && error.message) || error) + '; falling back to the native approval service')
          } finally { dropConfirmation() }
        }
        return { kind: 'ask', reason: approval.reason, displayReason: { en: approval.en, zh: approval.zh } }
      })
      if (typeof disposeGate === 'function') disposers.push(disposeGate)

    } catch (error) {
      log('generation approval gate mount failed: ' + (error?.message || String(error)))
    }
    try {
      // When the user rejects or cancels the approval card, append a model-facing hint that asks for a
      // selectable options card (ask_user_question) instead of letting the model silently retry.
      const disposeRejectionHint = ctx.on('tools/post-execute', async (exec, result, next) => {
        const decision = await next()
        const meta = APPROVAL_TOOLS[exec?.name]
        if (!meta || !result || result.isError !== true) return decision
        if (decision && decision.kind === 'block') return decision
        const conf = readConfirmationSettings(store)
        if (!conf.hintAfterReject) return decision
        const info = result.error && result.error.info && typeof result.error.info === 'object' ? result.error.info : undefined
        const code = info ? String(info.code || '') : ''
        const message = String((result.error && result.error.message) || '')
        const timedOut = code === 'APPROVAL_TIMEOUT' || /did not respond to the confirmation/i.test(message)
        const deniedByUser = code === 'APPROVAL_REJECTED' || code === 'APPROVAL_CANCELLED'
          || /the user rejected tool|approval for tool .* was cancelled/i.test(message)
        if (!timedOut && !deniedByUser) return decision
        const priorContent = decision && decision.kind === 'accept' && Array.isArray(decision.content)
          ? decision.content
          : (Array.isArray(result.content) ? result.content : [])
        if (priorContent.some(block => block && block.type === 'text' && typeof block.text === 'string' && block.text.includes('ask_user_question'))) return decision
        return {
          kind: 'accept',
          content: [...priorContent, { type: 'text', text: timedOut ? GENERATION_TIMEOUT_CARD_HINT : GENERATION_REJECTION_CARD_HINT }],
          ...(decision && decision.additionalContexts ? { additionalContexts: decision.additionalContexts } : {}),
        }
      })
      if (typeof disposeRejectionHint === 'function') disposers.push(disposeRejectionHint)
    } catch (error) {
      log('generation rejection hint mount failed: ' + (error?.message || String(error)))
    }
  }

  const mountOptionalService = (name, mount) => {
    try {
      if (typeof ctx.inject === 'function') {
        ctx.inject([name], target => mount(target) || (() => {}))
      } else if (ctx[name]) {
        const dispose = mount(ctx)
        if (dispose) disposers.push(dispose)
      }
    } catch (error) {
      log(name + ' mount failed: ' + (error?.message || String(error)))
    }
  }

  // Bundled runtime skill: the model-facing catalog advertises `media-generation`, and the body is loaded on demand
  // through the skill tool. Registration is optional so hosts without the skill service keep working unchanged.
  mountOptionalService('skills', (target) => {
    const registry = target.skills
    if (!registry || typeof registry.register !== 'function') return () => {}
    const dispose = registry.register({
      name: GENERATION_INVOCATION_SKILL.name,
      description: GENERATION_INVOCATION_SKILL.description,
      whenToUse: GENERATION_INVOCATION_SKILL.whenToUse,
      content: GENERATION_INVOCATION_SKILL.content,
      source: 'bundled',
      provider: 'dsh-multimodal-support',
    })
    return () => { try { dispose?.() } catch {} }
  })

  mountOptionalService('webServer', target => registerGenerationRoutes(target, { store, signer, log, pricing, confirmations }))

  mountOptionalService('systemPrompt', (target) => {
    if (!target.systemPrompt || typeof target.systemPrompt.section !== 'function') return () => {}
    let marker = ''
    let disposeVar
    if (typeof target.systemPrompt.variable === 'function') {
      try {
        disposeVar = target.systemPrompt.variable(CONFIG_STATE_VARIABLE, (context) => {
          try {
            const { signature } = imagePromptContext(store.readSync())
            return configStateText(settingsMemory.state(context?.agent?.session, signature, ''), registered.has('image_settings'))
          } catch { return configStateText('unread', registered.has('image_settings')) }
        })
        marker = CONFIG_STATE_MARKER
      } catch { marker = '' }
    }
    const section = {
      name: 'dsh-multimodal-support:image-prompt',
      order: 2950,
      text: (context) => {
        const hasGateTool = Object.keys(APPROVAL_TOOLS).some(toolName => registered.has(toolName))
        if (!registered.has('image_generate') && !registered.has('image_edit') && !hasGateTool) return ''
        try {
          const { state, signature } = imagePromptContext(store.readSync())
          const effectiveMarker = marker || configStateText(settingsMemory.state(context?.agent?.session, signature, ''), registered.has('image_settings'))
          const base = promptSectionText(state, effectiveMarker)
          return hasGateTool ? [base, GENERATION_APPROVAL_RULE_TEXT].filter(Boolean).join('\n') : base
        } catch (error) {
          log('image prompt section error: ' + (error?.message || String(error)))
          return hasGateTool ? GENERATION_APPROVAL_RULE_TEXT : ''
        }
      },
    }
    const disposeSection = target.systemPrompt.section(section)
    return () => { try { disposeSection?.() } catch {}; try { disposeVar?.() } catch {} }
  })

  return {
    store, settingsMemory, authorizeOutput, signer, pricing, tools, registered, confirmations,
    dispose() { for (const d of disposers.splice(0).reverse()) { try { d?.() } catch {} } try { pricing.dispose?.() } catch {} },
  }
}
