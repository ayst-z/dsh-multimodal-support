/**
 * Media prompt guidance: shared bases, generator-specific notes, lyrics /
 * negative-prompt option hints, and speech delivery rules.
 *
 * Everything here is pure text/metadata; no network or credential access.
 */

export const VIDEO_BASE = '用自然语言描述主体、动作、场景和镜头的变化。按实际片长安排动作，保留用户指定的台词、文字和限制。';
export const MUSIC_BASE = '写清曲风、情绪、速度、主要乐器和人声需求。歌词逐字保留。';
export const EFFECTS_BASE = '描述可听见的声源、材质、距离、起音与尾声。时间顺序比抽象形容词更有用。';

// Short aliases for callers that prefer the category name directly.
export const VIDEO = VIDEO_BASE;
export const MUSIC = MUSIC_BASE;
export const EFFECTS = EFFECTS_BASE;

// Notes follow the generation endpoint each generator uses. Options such as
// style and lyrics are only described when the user delegated those fields.
export const GENERATOR_NOTES = {
  'elevenlabs-music': '优先明确制作年代、配器、律动和段落进展，写清人声何时进入。此接口用自然语言描述结构。',
  'minimax-music': 'prompt 写编曲、演唱与制作要求。',
  'bailian-music': 'prompt 写歌曲的使用场景、音乐风格、情绪和乐器，中文或英文均可。',
  'doubao-music': '歌曲写场景、曲风、情绪和演唱语言。纯音乐写配器、律动与段落起伏，避免歌词。',
  'tencent-mureka': '歌词谱曲和纯音乐用紧凑的曲风、速度、情绪和人声短语，提示词控制在 1024 字符内。',
  'tencent-vod-music': '通过云点播调用 MiniMax Music 时，prompt 写风格、编曲和场景。',
  'elevenlabs-sound-effects': '以一个主音效为起点，用简短自然语言写动作、场所和声学质感。',
  'bailian-scene-audio': 'Qwen 场景音频按时间顺序写人声、背景和事件音。多人物逐句标明说话人并引用原台词。',
  'doubao-scene-audio': 'Seed Audio 用一段提示词组织前景对白、周围环境和同步音效。引号内给出台词，避免一小段内塞进过多对白。',
  'kling-audio': '用简洁的“发声事件 + 环境”说明要听到什么，优先描述单个主要事件。',
  'tencent-vod-sfx': '按可灵文生音效的方式描述单个事件及发生环境，按所需顺序写出明确的声响。',
  runway: 'Gen-4.5 用积极、可见的描述，区分画面构成与运动。标明主体和镜头各自怎么动，必要时用时间顺序。',
  'runway-seedance': 'Seedance 按镜头先后写画面变化，用摄影术语描述景别和运镜。对白标明说话人并原样引用。',
  'seedance-ark': '按镜头先后描述画面与声音，动作、摄影机运动及音效尽量对应。原样引用对白并注明说话人。',
  'dashscope-video': '万相 2.7 文生视频按主体、场景、运动、运镜与美学组织，可在主体动作处写清变化过程。',
  'dashscope-wan3': 'Wan 3.0 用清楚的景别、光线和运镜，按时间顺序写动作或镜头。需要声音时标明对白、音效与画面同步点。',
  'google-video': 'Gemini Omni 用自然语言写场景、主体、动作与镜头，明确要渲染的原文和声音的时机。',
  kling: '描述主体、环境和可见动作，再写景别、运镜及视觉风格。短片优先选择能连续完成的一组动作。',
  'zhipu-video': 'CogVideoX 用简洁自然语言描述具体动作、光线及场景变化，短片集中在一个画面。',
  'minimax-video': '海螺 H3 先写场景与连续动作，再用自然语言写明运镜及其发生时机。',
  'minimax-video-fast': '海螺 H3 系列优先描述一个连续动作与一项明确运镜，避免相互冲突的镜头要求。'
};

export const MEDIA_GENERATOR_NOTES = GENERATOR_NOTES;

const SPEECH_TRANSCRIPT = 'prompt 只放实际要说的话。用户给出的明确台词直接当逐字稿，原样保留用词、语言、标点和分段。不要额外添加称呼、引号、说话人标签、Markdown 或朗读说明，也不要把生成要求当成台词。';
const SPEECH_DRAFT = '用户只给了主题或大意并请你写稿时，用目标语言写适合开口说的短句，贴合场景和受众，避免套话，保留姓名、数字和事实。';
const SPEECH_DRAFT_OFF = '仅在用户要求代写且没给出台词时起草。';

export const MINIMAX_EMOTION_MODELS = ['speech-2.8-hd', 'speech-2.8-turbo'];
export const DOUBAO_DIRECTION_VOICES = ['zh_female_vv_uranus_bigtts', 'zh_female_xiaohe_uranus_bigtts'];
export const TENCENT_EMOTION_VOICE = '601008';

// Known model families only; catalog IDs arrive already normalized.
const speechDirections = {
  elevenlabs: {
    mode: 'tags',
    models: ['eleven_v4', 'eleven_v4_turbo', 'eleven_v3'],
    inline: '需要表演变化时，只在对应台词前插入短方括号标签，如 [excited]、[whispers]。台词本身原样保留。'
  },
  'siliconflow-speech': {
    mode: 'separated',
    models: ['FunAudioLLM/CosyVoice2-0.5B'],
    inline: '需要指定语气或情绪时，按「简短指令 <|endofprompt|>原台词」传入 prompt。需要具体笑声或换气时，可在对应位置使用 [laughter] 或 [breath]。'
  },
  'google-speech': {
    mode: 'instructions',
    models: ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'],
    option: 'style',
    direction: '整段语气、情绪和节奏写进 options.style，例如「语速偏慢，带一点惊喜」。',
    inline: '明确需要某处停顿或叹气时，可在该处加 <short pause> 或 <sigh>。'
  },
  'openai-compatible-speech': {
    mode: 'instructions',
    manual: true,
    pattern: /(?:^|[^a-z\d])gpt[-_.]4o[-_.]mini[-_.]tts(?=$|[^a-z\d])/i.source,
    option: 'instructions',
    direction: '需要指定口音、语气、节奏或情绪变化时，写进 options.instructions。'
  },
  'minimax-speech': {
    mode: 'emotion',
    models: MINIMAX_EMOTION_MODELS,
    option: 'emotion',
    direction: '整段情绪从 options.emotion 的可选值中选择。',
    inline: '明确需要精准停顿或笑声时，可在对应位置用 <#0.5#>（停半秒）或 (laughs)。'
  },
  'doubao-tts-v3': {
    mode: 'instructions',
    models: ['seed-tts-2.0'],
    voices: DOUBAO_DIRECTION_VOICES,
    option: 'style',
    direction: '将所需情绪、语气和节奏写进 options.style。'
  },
  'tencent-tts': {
    mode: 'emotion',
    models: ['TextToVoice'],
    voices: [TENCENT_EMOTION_VOICE],
    option: 'emotion',
    direction: '从 options.emotion 选择整段情绪。'
  }
};

const hasOwn = (record, key) => Object.prototype.hasOwnProperty.call(record, key);

function speechDirectionRule(generator) {
  return typeof generator === 'string' && hasOwn(speechDirections, generator)
    ? speechDirections[generator]
    : undefined;
}

/** Delivery metadata (without prose guidance) for generators that support speech delivery control. */
export function speechDeliverySpec(generator) {
  const rule = speechDirectionRule(generator);
  if (!rule) return undefined;
  const { inline, direction, ...spec } = rule;
  return {
    ...spec,
    ...(Array.isArray(rule.models) ? { models: rule.models.slice() } : {}),
    ...(Array.isArray(rule.voices) ? { voices: rule.voices.slice() } : {})
  };
}

const DEFAULT_OPTION_TEXT_LIMIT = 2048;

function validOptionValue(value, spec) {
  if (!spec || typeof value !== spec.type || (spec.excludedChoices && spec.excludedChoices.includes(value))) return false;
  if (spec.choices && !spec.choices.includes(value)) return false;
  if (spec.type === 'string') return value.length <= (spec.maxLength ?? DEFAULT_OPTION_TEXT_LIMIT);
  if (spec.type === 'number') {
    return Number.isFinite(value) && !(value < spec.min || value > spec.max) && (!spec.integer || Number.isInteger(value));
  }
  return spec.type === 'boolean';
}

function voiceIds(spec, ...values) {
  if (!spec || !spec.voice) return [];
  if (spec.choices) return spec.choices;
  return [...new Set([spec.default, ...Object.keys(spec.labels || {}), ...values])]
    .filter((value) => typeof value === 'string' && value && validOptionValue(value, spec));
}

/**
 * Derive the effective speech delivery mode for a generator rule and model.
 * A recognized model (or a manual rule) exposes its default plus "voices";
 * other models stay at "none" unless a saved mode is valid.
 */
function resolveSpeechDelivery(rule, model, saved) {
  if (!rule) return { mode: 'none', modes: ['none'] };
  const id = String(model || '');
  const recognized = Boolean((Array.isArray(rule.models) && rule.models.includes(id))
    || (rule.pattern && new RegExp(rule.pattern, 'i').test(id)));
  const modes = recognized || rule.manual
    ? ['none', ...(rule.voices ? [] : [rule.mode]), 'voices']
    : ['none'];
  const defaultMode = recognized ? (rule.voices ? 'voices' : rule.mode) : 'none';
  const mode = modes.includes(saved?.mode) ? saved.mode : defaultMode;
  const voices = mode === 'voices' ? (Array.isArray(saved?.voices) ? saved.voices : rule.voices || []) : undefined;
  return { mode, modes, defaultMode, voices, option: rule.option };
}

/**
 * Reconcile a delivery choice with the effective option specs:
 * - restrict voice lists to voices the current model actually offers;
 * - a hidden delivery option forces mode "none";
 * - the delivery option becomes an automatically exposed field unless the
 *   user explicitly set it; a delegated auto field is removed when the
 *   protocol no longer exposes that option.
 *
 * @param {object} delivery result from mediaSpeechDelivery
 * @param {{autoSpec: object, options: object, optionSpec: object, hiddenParams: Set<string>|string[]}} context
 */
export function speechDeliveryForSettings(delivery, { autoSpec, options, optionSpec, hiddenParams } = {}) {
  autoSpec = autoSpec || {};
  options = options || {};
  optionSpec = optionSpec || {};
  if (!delivery || typeof delivery !== 'object') return { delivery, autoSpec };
  const key = delivery.option;
  let active = delivery;
  if (delivery.voices) {
    const choices = autoSpec.voice
      ? voiceIds(optionSpec.voice, options.voice)
      : [options.voice ?? optionSpec.voice?.default];
    const voices = delivery.voices.filter((voice) => choices.includes(voice));
    active = voices.length ? { ...delivery, voices } : { ...delivery, mode: 'none' };
  }
  const hidden = hiddenParams && typeof hiddenParams.has === 'function'
    ? hiddenParams.has(key)
    : Array.isArray(hiddenParams) && hiddenParams.includes(key);
  if (hidden) active = { ...active, mode: 'none' };
  const delegated = Boolean(key && hasOwn(autoSpec, key));
  if (active.mode !== 'none' && key && hasOwn(optionSpec, key) && (delegated || !hasOwn(options, key))) {
    return {
      delivery: active,
      autoSpec: delegated ? autoSpec : { ...autoSpec, [key]: optionSpec[key] }
    };
  }
  if (!delegated) return { delivery: active, autoSpec };
  const { [key]: omitted, ...rest } = autoSpec;
  return { delivery: active, autoSpec: rest };
}

function speechPromptProfile(generator, model, auto, enabled, selectedDelivery) {
  const rule = speechDirectionRule(generator);
  const guide = [SPEECH_TRANSCRIPT, enabled ? SPEECH_DRAFT : SPEECH_DRAFT_OFF];
  const delivery = selectedDelivery ?? resolveSpeechDelivery(rule, model);
  if (rule && delivery.mode !== 'none') {
    const independent = Boolean(rule.option && hasOwn(auto, rule.option));
    const inline = enabled && rule.inline;
    if (delivery.voices?.length && (independent || inline)) {
      guide.push('本语气规则只适用于这些音色 ID：' + delivery.voices.join('、') + '。');
    }
    if (independent) {
      const when = enabled
        ? '需要控制表演时才填写独立参数。'
        : '只有用户明确要求语气、情绪或说话方式时才填写独立参数，否则留空。';
      guide.push(when + rule.direction);
    }
    if (inline) {
      guide.push('仅按用户要求或场景确实需要时使用该模型的控制标记。用户要求只提交原文时省略标记。' + rule.inline);
    }
  }
  return guide.join(' ');
}

function mimoSpeechProfile(model, enabled) {
  const id = String(model || '');
  const guide = [SPEECH_TRANSCRIPT, enabled ? SPEECH_DRAFT : SPEECH_DRAFT_OFF];
  if (id === 'mimo-v2.5-tts-voiceclone') {
    guide.push('当前是小米 MiMo 音色克隆模型：请用 audio_edit 调用，把 1 个参考音频的 HTTP(S) URL（WAV 或 MP3 格式）放进 audios 数组，prompt 只放要合成的话。无需设置音色 voice，也不要把音色描述写进 prompt。');
  } else if (id === 'mimo-v2.5-tts-voicedesign') {
    guide.push('当前是小米 MiMo 音色设计模型：prompt 只放要朗读的台词，音色描述必须写进 options.voiceDesign（例如「中年男性，低沉磁性，纪录片旁白」），不要把音色描述与台词混在一起，options.format 可选 wav 或 mp3。');
  } else {
    guide.push('当前是小米 MiMo TTS（默认朗读，音色可用 options.voice 选 冰糖、茉莉、苏打、白桦、Mia、Chloe、Milo、Dean）。用户要求唱歌或演唱时传 options.style="sing"，prompt 放分行歌词（保留换行，不要改成散文），也可在 options.instruction 补充演唱风格；普通旁白省略 options.style（或传 "speak"），语速、语气、情绪等风格要求写 options.instruction。唱歌模式按歌词生成旋律唱腔，不能保证贴合某首原曲曲调。');
  }
  return guide.join(' ');
}

/**
 * Prompt guidance for a media generation request.
 *
 * @param {string} generator generator id from the media protocol/audio type
 * @param {'audio'|'video'|string} kind media kind
 * @param {string} model canonical model ID
 * @param {string|undefined} audioType e.g. 'speech', 'music', 'sound-effects'
 * @param {object} auto auto-exposed option specs keyed by option name
 * @param {boolean} enabled prompt optimization flag
 * @param {object} [speechDelivery] resolved speech delivery for the model
 */
export function mediaPromptProfile(generator, kind, model, audioType, auto, enabled, speechDelivery) {
  const autoSpec = auto && typeof auto === 'object' ? auto : {};
  if (audioType === 'speech') {
    if (generator === 'mimo-tts') return mimoSpeechProfile(model, enabled);
    return speechPromptProfile(generator, model, autoSpec, enabled, speechDelivery);
  }
  if (!enabled) return '直接使用用户给出的描述，保留原语言和措辞。';
  const base = audioType === 'music' ? MUSIC_BASE : kind === 'audio' ? EFFECTS_BASE : VIDEO_BASE;
  const modelId = String(model || '');
  let notes = typeof generator === 'string' && hasOwn(GENERATOR_NOTES, generator)
    ? GENERATOR_NOTES[generator]
    : '';
  if (generator === 'elevenlabs-sound-effects' && modelId === 'eleven_text_to_sound_v2') {
    notes = '每次描述一个清晰的音效，避免一条提示词要求多层复杂声场。';
  } else if (generator === 'zhipu-video' && modelId === 'viduq1-text') {
    notes = 'Vidu Q1 先描述主体、背景与镜头角度，再写主体怎样移动。用清晰的画面和风格词。';
  } else if (generator === 'kling' && modelId === 'kling-4.0') {
    notes += '有多镜头时写清时间顺序与转场。指定语言的对白用该语言放在引号内。';
  } else if (generator === 'kling' && modelId === 'kling-2.6') {
    notes += '需要声音时把对白、环境音和动作对应，台词加引号。';
  } else if (generator === 'seedance-ark' && modelId.startsWith('doubao-seedance-2-5-')) {
    notes += '复杂镜头分段写清各段的时间、构图变化与声音。';
  } else if (generator === 'doubao-music' && modelId === 'doubao-music-bgm') {
    notes = '纯音乐写用途、配器、律动和段落起伏，避免歌词和人声描述。';
  }
  const options = [];
  if (hasOwn(autoSpec, 'lyrics')) {
    options.push(generator === 'minimax-music' || generator === 'tencent-vod-music'
      ? '歌词单独放 options.lyrics，可用 [Verse]、[Chorus] 组织段落。'
      : '歌词单独放 options.lyrics，曲风留在 prompt。');
  }
  if (hasOwn(autoSpec, 'negativePrompt')) {
    options.push('需排除的具体元素放在 options.negativePrompt。');
  }
  return [base, notes, ...options].filter(Boolean).join(' ');
}
