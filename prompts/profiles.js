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
    parts.push('- 该模型只吃宽高比：size 给 3:4 这类比例即可。');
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
