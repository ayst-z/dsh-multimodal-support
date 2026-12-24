import {
  selectedPromptPreset,
  presetSettings,
  presetTemplate,
  presetPromptGuide,
  promptOptimizationEnabled
} from './presets.js';

/**
 * Prompt "dialect" descriptions and settings payloads for image generation.
 *
 * This module only describes how to write prompts and what the current model
 * selection looks like to the model. It never performs a request, reads
 * credentials, or touches the network.
 */

export const GENERATION_FORMULA = '主体 + 动作 + 环境 + 艺术风格 + 光影 + 构图 + 限制条件';
export const EDITING_FORMULA = '动作动词 + 目标元素 + 期望变化 + 风格细节';

export const CONFIG_STATE_VARIABLE = 'dsh_multimodal_image_config';
export const CONFIG_STATE_MARKER = '{{' + CONFIG_STATE_VARIABLE + '}}';

const PROMPT_TAG_OPEN = '<dsh-image-prompt>';
const PROMPT_TAG_CLOSE = '</dsh-image-prompt>';

function languageLabel(language) {
  if (language === 'en') return '英文优先';
  if (language === 'zh') return '中文优先';
  return '中英皆可，默认跟随用户';
}

/**
 * Model family -> prompt conventions. Model IDs are checked first, in this
 * order; the adapter mapping is only consulted when the ID is not recognized.
 */
const PROFILES = [
  {
    id: 'gpt-image',
    label: 'OpenAI GPT-Image',
    match: /gpt-?image|chatgpt-?image/i,
    language: 'en',
    supportsNegative: false,
    rules: [
      '按“场景或背景 → 主体 → 关键细节 → 明确约束”组织，不要只堆砌关键词。',
      '开头先交代用途和画幅（如电商主图、海报、UI、信息图或摄影），用方位词安排布局与留白。',
      '画面中的文字放进引号原样给出，并说明字体、颜色、字号和位置。'
    ],
    editRule: '只修改点名的元素，身份、构图、文字、光线与背景都要保持原样。'
  },
  {
    id: 'dall-e-3',
    label: 'OpenAI DALL·E 3',
    match: /dall-?e-?3/i,
    language: 'en',
    supportsNegative: false,
    rules: [
      '写成完整的自然语言段落，约 2–5 句，不要用关键词列表或标签堆叠。',
      '明确主体、动作、场景、媒介或风格、光线和氛围，细节要具体。',
      '文字渲染能力弱：尽量不写长段文字和 logo；排除项不要用 no 或 without 这类否定句。'
    ],
    editRule: '不支持参考图编辑；需要编辑时改用 GPT-Image、Seedream 或 Nano Banana 等支持编辑的模型。'
  },
  {
    id: 'nano-banana',
    label: 'Google Nano Banana / Gemini Image',
    match: /nano-?banana|gemini.*(?:image|flash)|imagen/i,
    language: 'any',
    supportsNegative: false,
    rules: [
      '用自然语言叙事：先写主体、动作和场景，再补构图、风格与镜头，不要只列关键词。',
      '正向描述：写“空荡的街道”，而不是“没有车”。',
      '参考图公式：参考图 + 关系指令 + 新场景；按图1、图2说明各自用途。'
    ],
    editRule: '用强动词开头，只改指定区域，并明确保持主体、构图和风格。'
  },
  {
    id: 'seedream',
    label: '字节 Seedream',
    match: /seedream|doubao.*(?:image|t2i)/i,
    language: 'zh',
    supportsNegative: false,
    rules: [
      '简洁连贯的中文自然语言：主体 + 行为 + 环境，再补风格、色彩、光影和构图。',
      '不要堆砌关键词；说明用途或类型（海报、电商、角色设定、分镜）和画幅。',
      '支持图1、图2参考和多图输入，按顺序说明每张图的作用。'
    ],
    editRule: '只说清改哪个对象、怎么改、其余保持不变；不要用“它”“那个”来指代。'
  },
  {
    id: 'qwen-image',
    label: '阿里 Qwen-Image',
    match: /qwen.*image|qwen-?image/i,
    language: 'zh',
    supportsNegative: true,
    rules: [
      '中文或英文自然语言均可，主体、场景、风格和构图写具体；支持长提示词和复杂版面。',
      '文字渲染强：文字放进引号，并指定字体、颜色、位置和层级。',
      '需要精确控制时，把“必须出现”“必须保留”的内容列成清单。'
    ],
    editRule: '只改指定区域，保持文字、版式和主体不变。'
  },
  {
    id: 'flux',
    label: 'Black Forest Labs FLUX',
    match: /flux|kontext/i,
    language: 'en',
    supportsNegative: false,
    rules: [
      '用自然语言散文，主体和动作前置；30–80 词最佳，最多约 512 tokens。',
      '顺序：主体 + 动作 + 风格或媒介 + 环境 + 光线 + 镜头或技术细节。',
      'Kontext 编辑：说明“改什么 + 保持什么”，参考图按图1、图2指代。'
    ],
    editRule: 'Kontext 编辑只改目标元素，保持主体、构图、背景和风格一致。'
  },
  {
    id: 'stable-diffusion',
    label: 'Stable Diffusion / Stability',
    match: /stable-?diffusion|sdxl|sd-?3|sd3|stable-image/i,
    adapter: 'stability',
    language: 'en',
    supportsNegative: true,
    rules: [
      'SD3.5 用自然语言段落；SDXL 或 1.5 用逗号分隔的短语标签。',
      '写清风格或媒介、主体、构图、光线和色彩；避免互相冲突的风格词。',
      '文字渲染弱；编辑时说明保留区域和修改区域。'
    ],
    editRule: '说明保留区域和修改区域；需要局部重绘时优先选支持蒙版的模型。'
  },
  {
    id: 'wanx',
    label: '阿里通义万相',
    match: /wanx|wan-?xiang|tongyi.*wan/i,
    adapter: 'dashscope-wanx',
    language: 'zh',
    supportsNegative: true,
    rules: [
      '中文自然语言：主体 + 场景 + 风格 + 光影 + 构图，简洁具体。',
      '写清画幅和用途；避免长文字渲染；用可画的细节替代抽象形容词。'
    ],
    editRule: '编辑能力有限；需要局部修改时换支持编辑的模型。'
  },
  {
    id: 'kolors',
    label: '快手 Kolors',
    match: /kolors/i,
    language: 'zh',
    supportsNegative: true,
    rules: [
      '中文自然语言，主体、场景、风格、光线和构图写具体；写实或插画均可。',
      '写清人物年龄、发型、服装、材质等可画细节；避免长文字。'
    ],
    editRule: '只改指定对象，保持人物身份、构图和光线不变。'
  }
];

const GENERIC_PROFILE = {
  id: 'generic',
  label: '通用 OpenAI Images 兼容模型',
  match: null,
  adapter: '',
  language: 'any',
  supportsNegative: false,
  rules: [
    '自然语言写清主体、动作、环境、风格、光影、构图和限制条件。',
    '具体到材质、颜色、镜头和光线；避免关键词堆砌和空泛质量词。',
    '图中文字用引号；编辑时只改 X，其余保持不变，按图1、图2指代参考图。'
  ],
  editRule: '只改 X，其余保持不变。'
};

function publicProfile(profile) {
  return {
    id: profile.id,
    label: profile.label,
    rules: profile.rules.slice(),
    editRule: profile.editRule,
    supportsNegative: profile.supportsNegative,
    language: profile.language
  };
}

/** List the nine dialect families followed by the generic fallback. */
export function listPromptProfiles() {
  return PROFILES.map((profile) => ({ id: profile.id, label: profile.label }))
    .concat([{ id: GENERIC_PROFILE.id, label: GENERIC_PROFILE.label }]);
}

/**
 * Resolve a model's prompt dialect: model ID first, then adapter family,
 * finally the generic fallback.
 * @param {string} modelId
 * @param {{id?: string}|string|null} adapter
 */
export function resolvePromptProfile(modelId, adapter) {
  const model = String(modelId || '');
  for (const profile of PROFILES) {
    if (profile.match && profile.match.test(model)) return publicProfile(profile);
  }
  const adapterId = typeof adapter === 'string' ? adapter : String((adapter && adapter.id) || '');
  if (adapterId) {
    const hit = PROFILES.find((profile) => profile.adapter && profile.adapter === adapterId);
    if (hit) return publicProfile(hit);
  }
  return publicProfile(GENERIC_PROFILE);
}

/**
 * Format a profile for display. Accepts either a profile object (legacy
 * helper style) or a model ID plus optional adapter.
 */
export function describePromptProfile(modelOrProfile, adapter) {
  let profile;
  if (typeof modelOrProfile === 'string') {
    profile = resolvePromptProfile(modelOrProfile, adapter);
  } else if (modelOrProfile && typeof modelOrProfile === 'object') {
    profile = modelOrProfile;
  }
  return profile ? profile.id + ' (' + profile.label + ')' : '';
}

const CONFIG_STATE_TEXT = {
  unread: '本会话还没读过 —— 先调用 image_settings；若返回 unknown tool，直接调用 image_generate 或 image_edit 接收配置',
  stale: '用户刚改过 —— 直接调用 image_generate 或 image_edit 接收增量',
  refresh: '需要重新对齐完整配置 —— 直接调用 image_generate 或 image_edit 接收完整配置',
  fresh: '和上次读到的一致 —— 仍在上下文就不用再读；缺少时用 refresh:true'
};

/** Turn a settings-memory state into one sentence the model can follow. */
export function configStateText(status, available = true) {
  if (status === 'unread' && !available) {
    return '本会话还没读过 —— 直接调用 image_generate 或 image_edit 接收配置';
  }
  return CONFIG_STATE_TEXT[status] || CONFIG_STATE_TEXT.unread;
}

const NUMERIC_ROLES = new Set(['width', 'height', 'seed', 'steps', 'batch_size']);

function paramType(param) {
  const type = String(param.type || 'STRING');
  if (NUMERIC_ROLES.has(param.name) && (type === 'STRING' || type === 'string')) return 'INT';
  return type;
}

function qualityOptionValues(state) {
  const fromSpec = state && state.qualitySpec && Array.isArray(state.qualitySpec.options)
    ? state.qualitySpec.options.map((item) => (item && typeof item === 'object' ? item.value : item))
    : null;
  const raw = Array.isArray(state && state.qualityOptions)
    ? state.qualityOptions.map((item) => (item && typeof item === 'object' ? item.value : item))
    : fromSpec;
  if (!raw) return undefined;
  return raw.filter((value) => typeof value === 'string' && value !== '' && value !== 'auto');
}

/**
 * Quality portion of the settings payload.
 *
 * The host normally pre-computes qualityMode / qualityOptions. When those are
 * absent we fall back to the older qualitySpec + defaults.quality derivation.
 */
function qualitySettings(state, catalog) {
  if (!state) return {};
  if (state.qualityMode === 'auto') {
    return { qualityMode: 'auto', qualityOptions: qualityOptionValues(state) || [] };
  }
  if (state.qualityMode === 'fixed' || state.qualityMode === 'unsupported') {
    return { qualityMode: state.qualityMode };
  }
  const hasSpec = state.qualitySpec !== undefined || state.qualityOptions !== undefined;
  const automatic = state.defaults && state.defaults.quality === 'auto';
  if (catalog) {
    if (!hasSpec && state.defaults?.quality === undefined) return {};
    return { qualityMode: automatic ? 'auto' : 'fixed' };
  }
  if (!hasSpec) return {};
  if (!state.qualitySpec && !Array.isArray(state.qualityOptions)) return { qualityMode: 'unsupported' };
  if (!automatic) return { qualityMode: 'fixed' };
  const options = qualityOptionValues(state) || [];
  return { qualityMode: 'auto', qualityOptions: options };
}

function qualityRuleText(settings) {
  if (!settings) return '';
  if (settings.qualityMode === 'auto') {
    return '质量为自动：可从 qualityOptions 选一个档位传 quality，不传则用上游默认。目录缺少档位时按候选查询。';
  }
  if (settings.qualityMode === 'fixed') return '质量由选择器固定，不要传 quality。';
  if (settings.qualityMode === 'unsupported') return '当前模型没有独立质量档位，不要传 quality。';
  return '';
}

function selectedImagePreset(state) {
  const defaults = state && state.defaults;
  const selection = state && state.promptPresetId !== undefined
    ? { promptPresetId: state.promptPresetId }
    : defaults;
  return selectedPromptPreset(defaults, selection, 'image');
}

function imagePromptSettings(state) {
  const preset = selectedImagePreset(state);
  const optimized = promptOptimizationEnabled(preset, state?.promptOptimization ?? state?.defaults?.promptOptimization);
  return { preset, optimized };
}

const PROFILE_HINTS = {
  'gpt-image': '自然语言：场景→主体→细节→约束；英文优先；无 negative prompt',
  'dall-e-3': '完整自然语言段落；英文优先；无 negative prompt',
  'nano-banana': '自然语言叙事，正向描述；中英皆可',
  seedream: '简洁中文叙事，主体+行为+环境；中文优先',
  'qwen-image': '中文自然语言，可用 negative prompt；中文优先',
  flux: '自然语言散文，主体+动作前置，30–80 词；英文优先；无 negative prompt',
  'stable-diffusion': '自然语言段落或短语标签；英文优先；可用 negative prompt',
  wanx: '中文自然语言，简洁具体；可用 negative prompt',
  kolors: '中文自然语言；可用 negative prompt',
  generic: '自然语言写清主体、动作、环境、风格、光影、构图；中英皆可'
};

const OPTIMIZE_PROMPT = '- 优化粗略需求，保留主体、限制、指定语言和逐字文本；已有适用成稿或用户要求原样时直接用。';
const REUSE_GUIDANCE = '- 复用上下文已有写法；缺少所需指引时才加载相应 skill。';

const DELIVERY_RULES = [
  '- 只交付图片行。除非用户明确要求看图或解说，否则不读取成品、不评价画质、不描述画面。',
  '- 只用选择器里的提供商和模型：不要自行切换，也不要用本地生图、建模、脚本绘图替代。',
  '- 明确失败可调整参数，沿用原模型和序号最多重试 3 次。结果不明不重发，需换模型可以问用户。',
  '- 收到 needsSettings：应用同一步返回的设置，只调整受影响的内容，再发起新调用。'
];

/**
 * Build the structured settings payload for the image tools.
 * @param {object} state current image selection and capabilities
 * @param {{includeParamDetails?: boolean}} [options]
 */
export function settingsPayload(state, { includeParamDetails = false } = {}) {
  const provider = (state && state.provider) || null;
  const model = String((state && state.model) || '').trim();
  const { preset, optimized } = imagePromptSettings(state);
  const catalog = model === 'auto' && !includeParamDetails;
  const payload = {
    provider: provider ? String(provider.id || '') : '',
    model,
    promptOptimization: optimized,
    ...presetSettings(preset),
    outputLimit: state?.defaults?.outputLimit !== false,
    proactiveRead: state?.defaults?.proactiveRead === true,
    canEdit: Boolean(state && state.canEdit),
    // In auto mode the model chooses the size; in fixed mode the picker wins.
    sizeMode: state && state.sizeMode === 'fixed' ? 'fixed' : 'auto',
    ...qualitySettings(state, catalog),
    hint: ''
  };
  if (!model) {
    payload.hint = '还没有选择生图模型，请让用户先到设置里选一个';
    return payload;
  }
  const qualityHint = qualityRuleText(payload);
  const profile = catalog ? null : resolvePromptProfile(model, state?.adapter);
  if (preset) {
    // The preset occupies the prompt slot; only its guide belongs in hint.
    payload.hint = presetPromptGuide(payload.promptPreset.template, optimized, profile?.rules[0]).replace(/。$/, '');
  } else if (catalog) {
    payload.hint = optimized ? '按所选模型的方言写' : '直接用用户原话，不要扩写';
  } else {
    payload.hint = optimized ? (PROFILE_HINTS[profile.id] || profile.label) : '直接用用户原话，不要扩写，不要补 negative prompt';
  }
  if (catalog) {
    payload.hint += '；models 是可选生图模型，editModels 是可改图模型；缺少候选细节或 candidateRevision 变化时，传该 model 给 image_settings 查询。';
    if (qualityHint) payload.hint += ' ' + qualityHint;
    payload.models = (Array.isArray(state && state.models) ? state.models : []).filter(Boolean).map(String);
    // Editing only works with image-input models; the host narrows this list.
    payload.editModels = (Array.isArray(state && state.editModels) ? state.editModels : []).filter(Boolean).map(String);
    if (state?.referenceWorkflows?.length) {
      payload.referenceModelIndexes = state.referenceWorkflows.map((item) => item.index);
    } else if (Array.isArray(state?.referenceModelIndexes) && state.referenceModelIndexes.length) {
      payload.referenceModelIndexes = state.referenceModelIndexes.slice();
    }
    return payload;
  }
  const sizeMode = payload.sizeMode;
  if (state?.control && (sizeMode === 'auto' || state.control === 'prompt')) payload.control = String(state.control);
  if (sizeMode === 'fixed') {
    payload.hint += '；尺寸已固定，不要填 size，用户要别的形状就让他去选择器改';
  } else {
    if (state && Array.isArray(state.sizeOptions) && state.sizeOptions.length) {
      payload.sizeOptions = state.sizeOptions.map(String);
    }
    payload.hint += '；尺寸交给模型：可按构图或用户要求填 size（如 1024x1536），默认尺寸合适时留空';
  }
  if (qualityHint) payload.hint += '；' + qualityHint;
  if (state?.referenceImages?.length) {
    payload.referenceImages = state.referenceImages.map(({ index, purpose }) => ({
      index,
      ...(purpose ? { purpose } : {})
    }));
  }
  const workflowParams = Array.isArray(state && state.workflowParams)
    ? state.workflowParams.filter((param) => param && param.expose !== false)
    : [];
  if (workflowParams.length) {
    // Extras travel only through structured params, not repeated in hint text.
    payload.params = workflowParams.map((param) => {
      const out = { name: param.name, type: paramType(param) };
      if (Array.isArray(param.options)) out.options = param.options;
      if (param.description) out.description = param.description;
      if (includeParamDetails && param.default !== undefined && param.default !== '') out.default = param.default;
      return out;
    });
    payload.hint += '；可用 params 覆盖这些参数，不传就用默认值';
  }
  return payload;
}

/** Collapse the catalog's duplicate model listing into index references. */
export function settingsForModel(payload) {
  if (!Array.isArray(payload?.models) || !Array.isArray(payload?.editModels)) return payload;
  const { editModels, models, ...settings } = payload;
  const editable = new Set(editModels);
  const indexes = [];
  for (const [index, model] of models.entries()) {
    if (editable.has(model)) indexes.push(index);
  }
  const editModelIndexes = indexes.length && indexes.length === models.length ? 'all' : indexes;
  return { ...settings, models, editModelIndexes };
}

/**
 * Size guidance. Must agree with settingsPayload.sizeMode: fixed means the
 * model cannot pass size; auto means size is the model's decision.
 */
export function sizeRuleText(state, options) {
  const mode = state && state.sizeMode === 'fixed' ? 'fixed' : 'auto';
  const control = String((state && state.control) || '');
  const modelByPicker = !(options && options.modelByPicker === false);
  const tail = modelByPicker
    ? '提供商和模型同样由选择器控制。'
    : '模型必须从当前提供商的目录里选，提供商不能换。';
  const parts = [];
  if (mode === 'fixed') {
    parts.push('- 尺寸由选择器固定，不要传 size；要别的尺寸让用户去选择器改。' + tail);
  } else {
    const sizeValues = Array.isArray(state && state.sizeOptions) ? state.sizeOptions.filter(Boolean) : [];
    parts.push('- 尺寸由你决定：可按构图或用户要求传 size（如 1024x1536），默认尺寸合适时省略；' + tail
      + (sizeValues.length ? '可选尺寸：' + sizeValues.join(' / ') : ''));
  }
  if (mode === 'auto' && control === 'aspect') {
    parts.push('- 该模型按宽高比控制尺寸：size 优先传「宽x高」（如 1536x2048 表示 3:4，可结合可选档位换算）；仅当模型支持时才传 3:4 这类比例字符串。');
  } else if (control === 'prompt' && !selectedImagePreset(state)) {
    parts.push('- 该模型不收尺寸：尺寸会自动写进提示词，不要重复写。');
  }
  return parts.join('\n');
}

function autoSectionText(state, marker, preset, optimized) {
  const qualityText = qualityRuleText(qualitySettings(state, true));
  return [
    PROMPT_TAG_OPEN,
    '仅生成/编辑图片时使用，其他任务忽略。',
    ...(marker ? ['- 配置状态：' + marker] : []),
    '- 当前模型：Auto。用设置结果中 models 的原始 ID。',
    '- 生图传 model；改图从 editModelIndexes 选，或省略以使用首个可改图模型。',
    '- 缺少候选细节或 candidateRevision 变化时，查询 image_settings({ model })。',
    preset ? presetPromptGuide(presetTemplate(preset), optimized) : optimized
      ? '- 提示词优化：On，按所选模型的方言写。'
      : '- 提示词优化：Off，直接用用户原话，不要扩写，不要套用公式或自动补 negative_prompt。只有用户明确要求优化时才改写。',
    ...(optimized ? [OPTIMIZE_PROMPT] : []),
    REUSE_GUIDANCE,
    sizeRuleText(state, { modelByPicker: false }),
    ...(qualityText ? [qualityText] : []),
    ...DELIVERY_RULES,
    PROMPT_TAG_CLOSE
  ].join('\n');
}

/**
 * The image prompt section injected into the system prompt. Returns an empty
 * string when no image model is configured.
 * @param {object} state
 * @param {string} [marker] config-state placeholder; omitted when unavailable
 */
export const GENERATION_APPROVAL_RULE_TEXT = [
  '【生成前询问与强制确认规则 / Pre-call questions & mandatory confirmation】',
  '调用生成/编辑工具（image_generate、image_edit、audio_generate、audio_edit、video_generate、video_edit）的标准流程：① 先直接调用工具（不带 preferences）——工具不会提交，而是返回 status:"needs_questions" 与 rules.questions（提问规则：图片问画幅/分辨率/风格/数量/提示词；视频问画幅/分辨率/时长/风格/是否含音频；音频/编辑按返回的规则）；② 你据此自主调用 ask_user_question 向用户提出这些问题（可依用户需求调整措辞/选项；用户已明确的项目可省略；用户说「直接生成/不用问」时跳过）；③ 拿到回答后，把结果并入参数并带上 preferences 对象再次调用同一工具；④ 提交前会弹出多级确认卡（一级醒目显示数量/模型/费用或未配置价目表提示/超时，二级可展开完整提示词与参数），用户点「允许执行」后才真正提交后台任务，无需再等一次文字同意。免确认的免费模型（默认小米 MiMo TTS：供应商 mimo-tts，模型 mimo-v2.5-tts*）不弹确认卡、可直接调用、不限次数（同样先按工具返回的规则询问，或用户已明确时带 preferences:{skipped:true} 直接调用）。多张图片/多个任务同时提交：用 tasks 数组（任意数量任务，至少 1 个，一次调用并发提交，返回一个 jobId）或 output_count（同参数多份，任意正整数，默认 1）；数量不设上限，每一次提交都会先经过确认卡，不要用旧的两步 batch_confirmation 流程。用户拒绝、取消或超时未回复时：不得重试、改参数或换工具绕过；必须立即调用 ask_user_question 给出选项卡（至少包含「按原参数重新确认」「修改参数后重试」「取消本次生成」；有具体备选就列为选项），按用户选择行动；无 ask_user_question 时用简短编号选项等待。',
  `Media generation workflow: (1) Call the generation tool WITHOUT preferences first — it submits nothing and returns status:"needs_questions" with rules.questions (image: aspect / resolution / style / count / prompt; video: aspect / resolution / duration / style / audio; audio and edit tools follow the returned rules). (2) Autonomously call ask_user_question with those questions (adapt wording/options to the user; skip items the user already specified; skip all when the user says generate directly). (3) After the answers, merge them into the arguments and call the same tool again WITH a preferences object. (4) A multi-level confirmation card appears (level 1 highlights count, model, estimated cost or missing-price-list notice, timeout; level 2 expands full prompts and parameters); only after the user clicks Allow is the background job submitted — do not wait for a separate text confirmation. Free models exempt from confirmation (by default Xiaomi MiMo TTS: provider mimo-tts, models mimo-v2.5-tts*) never show a confirmation card and may be called directly without limit (still ask per the returned rules first, or pass preferences:{skipped:true} when the user already specified everything). Multiple images / multiple tasks at once: use the tasks array (any number of tasks, at least 1, submitted concurrently in one call, returning one jobId) or output_count (same parameters repeated, any positive integer, default 1); there is no upper limit, and every submission goes through the confirmation card first. Do not use the deprecated two-step batch_confirmation flow. When the user rejects, cancels, or does not reply before the timeout: never retry, alter parameters, or switch tools to bypass it; immediately call ask_user_question with selectable options (at least retry as-is / change parameters and retry / cancel this generation; list concrete alternatives when known) and act on the choice; without ask_user_question use short numbered options and wait.`,
].join('\n');

/** Appended to a generation tool result when the user rejects or cancels the approval card. */
export const GENERATION_REJECTION_CARD_HINT = '【审批被拒绝 / Approval rejected】用户拒绝或取消了本次生成（未提交生成请求、未消耗额度）。不要自行重试、改参数或换工具绕过。请立即调用 ask_user_question 工具向用户给出选项卡（至少包含「按原参数重新确认」「修改参数后重试」「取消本次生成」；若有具体备选参数/模型/风格，直接列为选项），并按用户的选择行动；若当前环境没有 ask_user_question 工具，则用简短编号选项向用户提问并等待选择。Next: call ask_user_question with selectable options (retry as-is / change parameters and retry / cancel) instead of retrying on your own.';

/** Appended to a generation tool result when the confirmation card timed out without a reply. */
export const GENERATION_TIMEOUT_CARD_HINT = '【确认超时 / Confirmation timed out】用户未在限定时间内回复，本次生成已自动取消（未提交生成请求、未消耗额度）。不要自行重试、改参数或换工具绕过。请告知用户确认已超时，并立即调用 ask_user_question 工具向用户给出选项卡（至少包含「按原参数重新确认」「修改参数后重试」「取消本次生成」；若有具体备选参数/模型/风格，直接列为选项），按用户的选择行动；若当前环境没有 ask_user_question 工具，则用简短编号选项向用户提问并等待选择。Next: tell the user the confirmation timed out, then call ask_user_question with selectable options (retry as-is / change parameters and retry / cancel) instead of retrying on your own.';

export const GENERATION_INVOCATION_SKILL = {
  name: 'media-generation',
  description: '本机已启用多模态生成能力（生图/改图、音乐与音效、TTS 语音/唱歌/声音克隆、视频生成/编辑）。当用户要求画图、改图、生成音频、配音、唱歌、作曲或生成/编辑视频时，加载本技能了解调用规则：先由工具返回提问规则、模型自主提问、带 preferences 提交、多级确认卡允许、后台并发任务与多任务同时提交。',
  whenToUse: '用户要求生成或编辑图片、音频、音乐、语音、视频，或询问能否生成时。',
  content: [
    '# 多模态生成（media generation）申请生成流程',
    '',
    '本机已安装 dsh-multimodal-support 的生成工具，是首选生成方式；不要用本地绘图/建模脚本或 ffmpeg 合成替代。若工具列表里看不到这些工具，说明组件被禁用或未完成预检，请告知用户在「设置 → 生成」检查，不要假装已调用。',
    '',
    '## 工具（8 个）',
    '- 图片：`image_generate`（文生图）、`image_edit`（改图、多参考图编辑）',
    '- 音频：`audio_generate`（音乐、音效、TTS 语音）、`audio_edit`（参考音频编辑、声音克隆）',
    '- 视频：`video_generate`（文生视频、图生视频）、`video_edit`（视频编辑）',
    '- 设置：`image_settings`、`media_settings`（读当前模型与可传参数）',
    '',
    '## 申请生成流程（按顺序）',
    '1. **先读设置**：本会话首次使用某类生成前，调用 `image_settings`（图片）或 `media_settings`（音频/视频）；返回 `needsSettings` 时应用返回的 settings，下一步重试。',
    '2. **握手拿提问规则**：直接调用目标生成工具，**不带 preferences**。工具不会提交，而是返回 `{ status: "needs_questions", rules: { questions, instructions, sizeTable? } }`。',
    '3. **模型自主提问**：按 `rules.questions` 调用一次 `ask_user_question`（可依用户需求调整措辞/选项；用户已明确的项目可省略；用户说「直接生成/不用问」时跳过）。推荐项放第一个并在 label 末尾加 `（推荐）`。',
    '4. **带 preferences 提交申请**：把回答整理成 `preferences` 对象（如 `{ aspect, resolution, style, count, prompt }`；用户已明确全部偏好或要求直接生成时传 `{ skipped: true }`），连同最终参数再次调用同一工具。',
    '5. **多级确认卡（每次申请单独确认）**：提交前弹出确认卡（一级醒目显示数量/模型/预估费用或未配置价目表提示/超时；二级可展开完整提示词与参数）。用户点「允许执行」后直接提交，无需再等一次文字同意。',
    '6. **后台任务**：允许后立即返回 `{ status: "running", jobId, count, hint }`，完成后自动通知；期间可继续做别的事；`job_kill(jobId)` 取消（批量取消整批）。',
    '7. **拒绝 / 取消 / 超时**：不得自行重试、改参数或换工具绕过；立即调用 `ask_user_question` 给出选项卡（至少「按原参数重新确认」「修改参数后重试」「取消本次生成」，有具体备选就列为选项），按用户选择行动。',
    '8. **申请规则**：每次工具调用都是一次独立申请，单独确认、不跨调用复用；所有任务放进同一次申请（`tasks`），不要分批绕过确认；用量只记实际成功生成的任务，失败/取消/未提交不计。',
    '',
    '## 多张图片与多任务同时提交',
    '- 多任务：`tasks: [{ prompt, size?, quality?, params?, ... }]`，数量不限（至少 1 个），一次调用**并发提交**，只返回一个 `jobId`；完成通知逐项列出结果。',
    '- 同提示词多张：`output_count: N`（任意正整数，默认 1，无上限）。',
    '- 音频/视频同样支持 `tasks`；旧参数 `output_index` / `batch_confirmation` 已弃用，不要传。',
    '',
    '## 免费模型',
    '- 小米 MiMo TTS（供应商 `mimo-tts`，模型 `mimo-v2.5-tts` / `mimo-v2.5-tts-voiceclone` / `mimo-v2.5-tts-voicedesign`）免费、免确认，可直接调用、不限次数；仍按规则先问偏好，用户已明确时可传 `preferences: { skipped: true }`。',
    '',
    '## 详细用法在哪里',
    '- 各工具参数、供应商/模型选项、MiMo TTS 音色与 Auto 键、画幅×分辨率→size 对照表、完整示例与常见错误：见文档 `docs/README.zh.md`「媒体生成子系统」与 `docs/DETAIL.md`，以及工具 description 与 settings 返回的 hint。',
    '- 当次调用的提问模板与 sizeTable 以工具返回的 `rules` 为准。',
  ].join('\n'),
};
/** Registers the bundled `media-generation` skill so models can discover the generation tools on demand. */
export function promptSectionText(state, marker) {
  const model = String((state && state.model) || '').trim();
  if (!model) return '';
  const { preset, optimized } = imagePromptSettings(state);
  if (model === 'auto') return autoSectionText(state, marker, preset, optimized);
  if (preset && !optimized) {
    return [
      PROMPT_TAG_OPEN,
      '仅生成/编辑图片时使用，其他任务忽略。',
      marker && '- 配置状态：' + marker,
      '- 当前模型：' + model,
      presetPromptGuide(presetTemplate(preset), false),
      sizeRuleText(state),
      qualityRuleText(qualitySettings(state, false)),
      ...DELIVERY_RULES,
      PROMPT_TAG_CLOSE
    ].filter(Boolean).join('\n');
  }
  const qualityText = qualityRuleText(qualitySettings(state, false));
  if (!optimized) {
    return [
      PROMPT_TAG_OPEN,
      '仅生成/编辑图片时使用，其他任务忽略。',
      ...(marker ? ['- 配置状态：' + marker] : []),
      '- 当前模型：' + model + '；提示词优化：Off。',
      ...(state && state.canEdit === false ? ['- 该模型不支持图生图：微调/重做先换支持编辑的模型。'] : []),
      '- 不用传 model：用选择器里的当前模型；传了不一致的值会被拒绝。',
      '- 直接把用户原话当 prompt：不要扩写、改写，不补风格/光线/构图，不替用户做提示词工程。',
      '- 只做最低限度整理：保留主体、动作、文字、语言和限制；分段可原样拼接，不加用户没说的内容。',
      '- 不要自动补 negative_prompt：用户没说的排除项不加。',
      sizeRuleText(state),
      ...(qualityText ? [qualityText] : []),
      '- 不要套用公式或模板。',
      REUSE_GUIDANCE,
      '- 只有用户明确要求“优化/改写提示词”时，才按当前模型方言改写，并说明是应要求改写。',
      '- 编辑时 prompt 同样只写原话或最小必要修改；images 按用户指定的参考图传。',
      ...DELIVERY_RULES,
      PROMPT_TAG_CLOSE
    ].join('\n');
  }
  const profile = resolvePromptProfile(model, (state && state.adapter) || null);
  const editModel = String((state && state.editModel) || '').trim();
  const editProfile = editModel && editModel !== model
    ? resolvePromptProfile(editModel, (state && state.editAdapter) || (state && state.adapter) || null)
    : null;

  const lines = [];
  lines.push(PROMPT_TAG_OPEN);
  lines.push('仅生成/编辑图片时使用，其他任务忽略。');
  if (marker) lines.push('- 配置状态：' + marker);
  lines.push('- 当前模型：' + model + '（' + profile.label + '），按其方言写。');
  if (preset) lines.push(presetPromptGuide(presetTemplate(preset), true));
  lines.push(OPTIMIZE_PROMPT);
  if (state && state.canEdit === false) lines.push('- 该模型不支持图生图：微调/重做先换支持编辑的模型。');
  lines.push('- 不用传 model：用选择器里的当前模型；传了不一致的值会被拒绝。');
  for (const rule of DELIVERY_RULES) lines.push(rule);
  lines.push('生成公式：' + GENERATION_FORMULA + '。');
  for (const rule of profile.rules) lines.push('- ' + rule);
  if (preset) lines.push('- 使用预设时不要传 negative_prompt。');
  else lines.push('- ' + (profile.supportsNegative
    ? '支持 negative prompt：把畸变、水印、多余文字等放进 negative_prompt。'
    : '无 negative prompt：用正面描述和硬约束表达排除项。'));
  lines.push('- 提示词语言：' + languageLabel(profile.language) + '；用户明确指定时从用户。');
  lines.push(sizeRuleText(state));
  if (qualityText) lines.push(qualityText);
  const exposedParams = Array.isArray(state && state.workflowParams) ? state.workflowParams : [];
  if (exposedParams.length) {
    lines.push('- 按需调整设置结果里的可调参数，拿不准就留空；额外指引见「参数调优」。');
  }
  lines.push('编辑公式：' + EDITING_FORMULA + '。');
  if (editProfile) {
    lines.push('编辑模型：' + editModel + '（' + editProfile.label + '）——' + editProfile.editRule);
  } else {
    lines.push('编辑：' + profile.editRule);
  }
  lines.push(REUSE_GUIDANCE);
  lines.push(PROMPT_TAG_CLOSE);
  return lines.join('\n');
}
