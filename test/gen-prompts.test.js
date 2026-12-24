import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
  CONFIG_STATE_VARIABLE,
  CONFIG_STATE_MARKER,
  GENERATION_FORMULA,
  EDITING_FORMULA,
  resolvePromptProfile,
  describePromptProfile,
  listPromptProfiles,
  configStateText,
  settingsPayload,
  settingsForModel,
  sizeRuleText,
  promptSectionText
} from '../prompts/profiles.js';
import {
  normalizePromptLibraries,
  selectedPromptPreset,
  presetTemplate,
  presetSettings,
  promptOptimizationEnabled,
  presetPromptGuide,
  renderPresetPrompt
} from '../prompts/presets.js';
import {
  mediaPromptProfile,
  speechDeliveryForSettings,
  speechDeliverySpec,
  MINIMAX_EMOTION_MODELS,
  DOUBAO_DIRECTION_VOICES,
  TENCENT_EMOTION_VOICE,
  VIDEO_BASE,
  MUSIC_BASE,
  EFFECTS_BASE,
  VIDEO,
  MUSIC,
  EFFECTS,
  GENERATOR_NOTES,
  MEDIA_GENERATOR_NOTES
} from '../prompts/media-profiles.js';

// Legacy tool names are assembled so this test file itself never spells them.
const LEGACY_TOOL_PREFIXES = [
  ['mo', 'image', ''].join('_'),
  ['mo', 'media', ''].join('_'),
  ['mo', 'audio', ''].join('_'),
  ['mo', 'video', ''].join('_')
];

function assertNoLegacy(text) {
  assert.equal(typeof text, 'string');
  for (const prefix of LEGACY_TOOL_PREFIXES) {
    assert.equal(text.includes(prefix), false, 'unexpected legacy tool prefix ' + prefix);
  }
}

const TEMPLATED_PRESET = { id: 'p-template', name: '通用模板', content: '画面前缀：{prompt}；后缀保持不变。' };
const FIXED_PRESET = { id: 'p-fixed', name: '固定文案', content: '固定构图，不接收输入。' };
const AUDIO_PRESET = { id: 'p-audio', name: '音频模板', content: '为「{prompt}」配乐。' };
const VIDEO_PRESET = { id: 'p-video', name: '视频模板', content: '镜头：{prompt}。' };

function revisionOf(preset) {
  return createHash('sha256').update(JSON.stringify([preset.id, preset.content])).digest('hex').slice(0, 16);
}

function baseDefaults(extra = {}) {
  return {
    promptPresets: {
      image: [TEMPLATED_PRESET, FIXED_PRESET],
      audio: [AUDIO_PRESET],
      video: [VIDEO_PRESET]
    },
    promptPresetId: 'p-template',
    promptOptimization: true,
    outputLimit: true,
    proactiveRead: false,
    ...extra
  };
}

test('image prompt constants', () => {
  assert.equal(CONFIG_STATE_VARIABLE, 'dsh_multimodal_image_config');
  assert.equal(CONFIG_STATE_MARKER, '{{dsh_multimodal_image_config}}');
  assert.equal(typeof GENERATION_FORMULA, 'string');
  assert.equal(typeof EDITING_FORMULA, 'string');
  for (const word of ['主体', '动作', '环境', '艺术风格', '光影', '构图', '限制条件']) {
    assert.ok(GENERATION_FORMULA.includes(word));
  }
  for (const word of ['动作动词', '目标元素', '期望变化', '风格细节']) {
    assert.ok(EDITING_FORMULA.includes(word));
  }
  assertNoLegacy(GENERATION_FORMULA + EDITING_FORMULA);
});

test('listPromptProfiles returns nine families plus generic', () => {
  const list = listPromptProfiles();
  assert.equal(list.length, 10);
  assert.deepEqual(list.map((item) => item.id), [
    'gpt-image', 'dall-e-3', 'nano-banana', 'seedream', 'qwen-image',
    'flux', 'stable-diffusion', 'wanx', 'kolors', 'generic'
  ]);
  for (const item of list) {
    assert.deepEqual(Object.keys(item).sort(), ['id', 'label']);
    assert.equal(typeof item.label, 'string');
    assert.ok(item.label.length > 0);
  }
});

test('resolvePromptProfile maps model IDs to nine dialects and generic', () => {
  const expected = [
    ['gpt-image-1', 'gpt-image'],
    ['gpt-image-1.5', 'gpt-image'],
    ['GPT-Image-Mini', 'gpt-image'],
    ['chatgpt-image-latest', 'gpt-image'],
    ['dall-e-3', 'dall-e-3'],
    ['dalle3', 'dall-e-3'],
    ['nano-banana-pro', 'nano-banana'],
    ['gemini-2.5-flash-image', 'nano-banana'],
    ['gemini-2.5-flash', 'nano-banana'],
    ['imagen-4.0-generate', 'nano-banana'],
    ['seedream-3.0', 'seedream'],
    ['doubao-seedream-3-0-t2i', 'seedream'],
    ['qwen-image', 'qwen-image'],
    ['qwen-image-edit-plus', 'qwen-image'],
    ['flux-1.1-pro', 'flux'],
    ['flux-kontext-pro', 'flux'],
    ['stable-diffusion-3.5-large', 'stable-diffusion'],
    ['sdxl-turbo', 'stable-diffusion'],
    ['sd3.5-large', 'stable-diffusion'],
    ['stable-image-core', 'stable-diffusion'],
    ['wanx2.1-t2i-turbo', 'wanx'],
    ['wan-xiang-v2', 'wanx'],
    ['tongyi-wan', 'wanx'],
    ['kolors-virtual-try-on', 'kolors'],
    ['mystery-image-model', 'generic'],
    ['', 'generic']
  ];
  for (const [model, id] of expected) {
    assert.equal(resolvePromptProfile(model).id, id, model);
  }
});

test('prompt profile shapes, labels, language and negative support', () => {
  const table = {
    'gpt-image': ['OpenAI GPT-Image', 'en', false, 3],
    'dall-e-3': ['OpenAI DALL·E 3', 'en', false, 3],
    'nano-banana': ['Google Nano Banana / Gemini Image', 'any', false, 3],
    seedream: ['字节 Seedream', 'zh', false, 3],
    'qwen-image': ['阿里 Qwen-Image', 'zh', true, 3],
    flux: ['Black Forest Labs FLUX', 'en', false, 3],
    'stable-diffusion': ['Stable Diffusion / Stability', 'en', true, 3],
    wanx: ['阿里通义万相', 'zh', true, 2],
    kolors: ['快手 Kolors', 'zh', true, 2],
    generic: ['通用 OpenAI Images 兼容模型', 'any', false, 3]
  };
  const ids = {
    'gpt-image': 'gpt-image-1',
    'dall-e-3': 'dall-e-3',
    'nano-banana': 'nano-banana-pro',
    seedream: 'seedream-3.0',
    'qwen-image': 'qwen-image',
    flux: 'flux-1.1-pro',
    'stable-diffusion': 'stable-diffusion-3.5',
    wanx: 'wanx2.1',
    kolors: 'kolors',
    generic: 'unknown-model'
  };
  for (const [id, [label, language, supportsNegative, ruleCount]] of Object.entries(table)) {
    const profile = resolvePromptProfile(ids[id]);
    assert.equal(profile.id, id);
    assert.equal(profile.label, label);
    assert.equal(profile.language, language);
    assert.equal(profile.supportsNegative, supportsNegative);
    assert.equal(profile.rules.length, ruleCount);
    assert.ok(profile.rules.every((rule) => typeof rule === 'string' && rule.length > 0));
    assert.equal(typeof profile.editRule, 'string');
    assert.ok(profile.editRule.length > 0);
    assert.deepEqual(Object.keys(profile).sort(), ['editRule', 'id', 'label', 'language', 'rules', 'supportsNegative']);
    assertNoLegacy([...profile.rules, profile.editRule].join(' '));
  }
});

test('resolvePromptProfile falls back to adapter only after model matching', () => {
  assert.equal(resolvePromptProfile('mystery-model', { id: 'stability' }).id, 'stable-diffusion');
  assert.equal(resolvePromptProfile('mystery-model', 'stability').id, 'stable-diffusion');
  assert.equal(resolvePromptProfile('mystery-model', { id: 'dashscope-wanx' }).id, 'wanx');
  assert.equal(resolvePromptProfile('mystery-model', 'dashscope-wanx').id, 'wanx');
  assert.equal(resolvePromptProfile('mystery-model', { id: 'openai-images' }).id, 'generic');
  assert.equal(resolvePromptProfile('mystery-model', null).id, 'generic');
  assert.equal(resolvePromptProfile('mystery-model', undefined).id, 'generic');

  // A recognized model ID wins over any adapter hint.
  assert.equal(resolvePromptProfile('gpt-image-1', { id: 'stability' }).id, 'gpt-image');
  assert.equal(resolvePromptProfile('seedream-3.0', 'dashscope-wanx').id, 'seedream');
  assert.equal(resolvePromptProfile('flux-1.1-pro', { id: 'dashscope-wanx' }).id, 'flux');
  assert.equal(resolvePromptProfile('nano-banana', { id: 'stability' }).id, 'nano-banana');

  // Returned profiles are copies; mutating them does not affect later lookups.
  const first = resolvePromptProfile('gpt-image-1');
  first.rules.push('mutated');
  first.id = 'changed';
  assert.equal(resolvePromptProfile('gpt-image-1').id, 'gpt-image');
  assert.equal(resolvePromptProfile('gpt-image-1').rules.includes('mutated'), false);
});

test('describePromptProfile supports profile objects and model/adapter arguments', () => {
  assert.equal(describePromptProfile('gpt-image-1'), 'gpt-image (OpenAI GPT-Image)');
  assert.equal(describePromptProfile('qwen-image'), 'qwen-image (阿里 Qwen-Image)');
  assert.equal(describePromptProfile('mystery-model', { id: 'stability' }), 'stable-diffusion (Stable Diffusion / Stability)');
  assert.equal(describePromptProfile('unknown-xyz'), 'generic (通用 OpenAI Images 兼容模型)');
  assert.equal(describePromptProfile(resolvePromptProfile('seedream-3.0')), 'seedream (字节 Seedream)');
  assert.equal(describePromptProfile(null), '');
  assert.equal(describePromptProfile(undefined), '');
});

test('configStateText covers unread/fresh/stale/refresh with our tool names', () => {
  const unread = configStateText('unread');
  assert.ok(unread.includes('image_settings'));
  assert.ok(unread.includes('image_generate'));
  assert.ok(unread.includes('image_edit'));
  assert.ok(unread.includes('unknown tool'));

  const unreadUnavailable = configStateText('unread', false);
  assert.notEqual(unreadUnavailable, unread);
  assert.ok(unreadUnavailable.includes('image_generate'));
  assert.ok(unreadUnavailable.includes('image_edit'));

  assert.ok(configStateText('stale').includes('增量'));
  assert.ok(configStateText('stale').includes('image_generate'));
  assert.ok(configStateText('refresh').includes('完整配置'));
  assert.ok(configStateText('refresh').includes('image_edit'));
  assert.ok(configStateText('fresh').includes('refresh:true'));
  assert.equal(configStateText('bogus'), unread);
  assert.equal(configStateText(undefined), unread);
  for (const text of [unread, unreadUnavailable, configStateText('stale'), configStateText('refresh'), configStateText('fresh')]) {
    assertNoLegacy(text);
  }
});

test('settingsPayload reports empty selection and basic flags', () => {
  const empty = settingsPayload({
    model: '   ',
    provider: null,
    defaults: { outputLimit: false, proactiveRead: true },
    canEdit: true,
    sizeMode: 'fixed'
  });
  assert.equal(empty.provider, '');
  assert.equal(empty.model, '');
  assert.equal(empty.promptOptimization, true);
  assert.equal(empty.outputLimit, false);
  assert.equal(empty.proactiveRead, true);
  assert.equal(empty.canEdit, true);
  assert.equal(empty.sizeMode, 'fixed');
  assert.equal(empty.hint, '还没有选择生图模型，请让用户先到设置里选一个');
  assert.equal('promptPreset' in empty, false);
  assertNoLegacy(empty.hint);

  const basic = settingsPayload({
    provider: { id: 'prov-1', name: 'ignored' },
    model: 'gpt-image-1',
    defaults: baseDefaults(),
    canEdit: false,
    sizeMode: 'auto'
  });
  assert.equal(basic.provider, 'prov-1');
  assert.equal(basic.model, 'gpt-image-1');
  assert.equal(basic.promptOptimization, true);
  assert.equal(basic.outputLimit, true);
  assert.equal(basic.proactiveRead, false);
  assert.equal(basic.canEdit, false);
  assert.equal(basic.sizeMode, 'auto');
  assert.deepEqual(basic.promptPreset, {
    name: TEMPLATED_PRESET.name,
    template: TEMPLATED_PRESET.content,
    revision: revisionOf(TEMPLATED_PRESET)
  });
  const expectedHint = presetPromptGuide(
    TEMPLATED_PRESET.content,
    true,
    resolvePromptProfile('gpt-image-1').rules[0]
  ).replace(/。$/, '')
    + '；尺寸交给模型：可按构图或用户要求填 size（如 1024x1536），默认尺寸合适时留空';
  assert.equal(basic.hint, expectedHint);
  assertNoLegacy(basic.hint);

  // Defaults flags: absent outputLimit means enabled, proactiveRead requires true.
  const defaultsAbsent = settingsPayload({ model: 'gpt-image-1', defaults: {} });
  assert.equal(defaultsAbsent.outputLimit, true);
  assert.equal(defaultsAbsent.proactiveRead, false);
  assert.equal(defaultsAbsent.canEdit, false);
  assert.equal(defaultsAbsent.sizeMode, 'auto');
});

test('settingsPayload resolves preset selection, optimization override and fixed presets', () => {
  const presets = {
    promptPresets: { image: [TEMPLATED_PRESET, FIXED_PRESET], audio: [AUDIO_PRESET], video: [VIDEO_PRESET] },
    promptPresetId: 'p-template',
    promptOptimization: true
  };

  // Top-level promptOptimization overrides defaults.
  const off = settingsPayload({ model: 'gpt-image-1', defaults: presets, promptOptimization: false });
  assert.equal(off.promptOptimization, false);
  // The final full stop of the preset guide is trimmed before the size hint is appended.
  assert.ok(off.hint.includes('提示词优化：Off。沿用用户原话，不要扩写；尺寸交给模型'));
  assert.ok(off.hint.includes('默认尺寸合适时留空'));

  const onOverride = settingsPayload({ model: 'gpt-image-1', defaults: { ...presets, promptOptimization: false }, promptOptimization: true });
  assert.equal(onOverride.promptOptimization, true);
  assert.ok(onOverride.hint.includes('提示词优化：On。'));

  // A fixed preset has no {prompt} slot, so optimization is always off.
  const fixed = settingsPayload({
    model: 'gpt-image-1',
    defaults: { ...presets, promptPresetId: 'p-fixed', promptOptimization: true }
  });
  assert.equal(fixed.promptOptimization, false);
  assert.equal('template' in fixed.promptPreset, false);
  assert.equal(fixed.promptPreset.name, FIXED_PRESET.name);
  assert.equal(fixed.promptPreset.revision, revisionOf(FIXED_PRESET));
  const fixedPrefix = presetPromptGuide(undefined, false).replace(/。$/, '');
  assert.ok(fixed.hint.startsWith(fixedPrefix + '；尺寸交给模型：'));
  assert.ok(fixed.hint.endsWith('默认尺寸合适时留空'));

  // state.promptPresetId overrides defaults.promptPresetId.
  const overridden = settingsPayload({
    model: 'gpt-image-1',
    defaults: presets,
    promptPresetId: 'p-fixed'
  });
  assert.equal(overridden.promptPreset.name, FIXED_PRESET.name);
  assert.equal(overridden.promptOptimization, false);
  assert.equal('template' in overridden.promptPreset, false);

  const cleared = settingsPayload({ model: 'gpt-image-1', defaults: presets, promptPresetId: '' });
  assert.equal('promptPreset' in cleared, false);
  assert.equal(cleared.promptOptimization, true);
  assert.ok(cleared.hint.startsWith('自然语言：场景→主体→细节→约束；英文优先；无 negative prompt；尺寸交给模型'));

  // Defaults pointing at an audio preset must not leak into the image library.
  const wrongKind = settingsPayload({
    model: 'gpt-image-1',
    defaults: { ...presets, promptPresetId: 'p-audio' }
  });
  assert.equal('promptPreset' in wrongKind, false);
  assert.ok(wrongKind.hint.startsWith('自然语言：场景→主体→细节→约束'));

  const unknownId = settingsPayload({ model: 'gpt-image-1', defaults: { ...presets, promptPresetId: 'missing' } });
  assert.equal('promptPreset' in unknownId, false);

  // No preset and optimization off yields the raw wording hint.
  const offNoPreset = settingsPayload({
    model: 'gpt-image-1',
    defaults: { ...presets, promptPresetId: undefined, promptOptimization: false }
  });
  assert.equal(offNoPreset.promptOptimization, false);
  assert.ok(offNoPreset.hint.startsWith('直接用用户原话，不要扩写，不要补 negative prompt；尺寸交给模型'));

  // Every profile has a dialect hint when optimization is on.
  for (const [model, profile] of [
    ['gpt-image-1', 'gpt-image'],
    ['dall-e-3', 'dall-e-3'],
    ['nano-banana', 'nano-banana'],
    ['seedream-3.0', 'seedream'],
    ['qwen-image', 'qwen-image'],
    ['flux-1.1-pro', 'flux'],
    ['sdxl', 'stable-diffusion'],
    ['wanx2.1', 'wanx'],
    ['kolors', 'kolors'],
    ['mystery-model', 'generic']
  ]) {
    const payload = settingsPayload({ model, defaults: { promptPresets: { image: [] } } });
    assert.ok(payload.hint.length > 0, profile);
    assert.ok(payload.hint.includes('尺寸交给模型'));
    assertNoLegacy(payload.hint);
  }
});

test('settingsPayload builds the Auto catalog payload', () => {
  const state = {
    provider: { id: 'auto-provider' },
    model: 'auto',
    defaults: {
      ...baseDefaults(),
      promptPresetId: undefined,
      outputLimit: true,
      proactiveRead: true
    },
    canEdit: true,
    sizeMode: 'auto',
    sizeOptions: ['1K', '2K'],
    control: 'aspect',
    qualityMode: 'auto',
    qualityOptions: ['off', 'low', 'high', 'auto', 0, null, ''],
    models: ['gpt-image-1', 'seedream-3.0', '', null, 0],
    editModels: ['gpt-image-1', false],
    referenceWorkflows: [{ index: 0, purposes: ['subject'] }, { index: 2 }],
    workflowParams: [{ name: 'steps', type: 'INT' }]
  };
  const payload = settingsPayload(state);
  assert.equal(payload.provider, 'auto-provider');
  assert.equal(payload.model, 'auto');
  assert.equal(payload.promptOptimization, true);
  assert.equal(payload.outputLimit, true);
  assert.equal(payload.proactiveRead, true);
  assert.equal(payload.canEdit, true);
  assert.equal(payload.sizeMode, 'auto');
  assert.equal(payload.qualityMode, 'auto');
  assert.deepEqual(payload.qualityOptions, ['off', 'low', 'high']);
  assert.deepEqual(payload.models, ['gpt-image-1', 'seedream-3.0']);
  assert.deepEqual(payload.editModels, ['gpt-image-1']);
  assert.deepEqual(payload.referenceModelIndexes, [0, 2]);
  assert.equal('promptPreset' in payload, false);
  assert.equal('control' in payload, false);
  assert.equal('sizeOptions' in payload, false);
  assert.equal('params' in payload, false);
  assert.ok(payload.hint.startsWith('按所选模型的方言写'));
  assert.ok(payload.hint.includes('image_settings'));
  assert.ok(payload.hint.includes('models'));
  assert.ok(payload.hint.includes('editModels'));
  assert.ok(payload.hint.includes('candidateRevision'));
  assert.ok(payload.hint.includes('质量为自动：可从 qualityOptions 选一个档位传 quality'));
  assertNoLegacy(payload.hint);

  // settingsForModel converts editModels to indexes without dropping other fields.
  const forModel = settingsForModel(payload);
  assert.deepEqual(forModel.editModelIndexes, [0]);
  assert.equal('editModels' in forModel, false);
  assert.deepEqual(forModel.models, ['gpt-image-1', 'seedream-3.0']);
  assert.deepEqual(forModel.qualityOptions, ['off', 'low', 'high']);
  assert.equal(forModel.hint, payload.hint);
  assert.deepEqual(payload.editModels, ['gpt-image-1']); // input not mutated

  // When all listed models are editable the index list collapses to "all".
  const all = settingsForModel(settingsPayload({
    model: 'auto',
    defaults: {},
    models: ['a', 'b'],
    editModels: ['b', 'a']
  }));
  assert.equal(all.editModelIndexes, 'all');
  assert.equal('editModels' in all, false);

  // A preset controls the catalog hint prefix too.
  const withPreset = settingsPayload({
    model: 'auto',
    defaults: baseDefaults(),
    qualityMode: 'fixed',
    qualityOptions: ['low']
  });
  assert.equal(withPreset.promptOptimization, true);
  assert.equal(withPreset.promptPreset.name, TEMPLATED_PRESET.name);
  assert.equal(withPreset.qualityMode, 'fixed');
  assert.equal('qualityOptions' in withPreset, false);
  assert.ok(withPreset.hint.startsWith(presetPromptGuide(TEMPLATED_PRESET.content, true).replace(/。$/, '')));
  assert.ok(withPreset.hint.includes('image_settings'));
  assert.ok(withPreset.hint.includes('质量由选择器固定，不要传 quality。'));
  assert.deepEqual(withPreset.models, []);
  assert.deepEqual(withPreset.editModels, []);

  // Fixed built-in preset in catalog mode: optimization is off.
  const fixedPreset = settingsPayload({
    model: 'auto',
    defaults: { ...baseDefaults(), promptPresetId: 'p-fixed' }
  });
  assert.equal(fixedPreset.promptOptimization, false);
  assert.equal('template' in fixedPreset.promptPreset, false);
  assert.ok(fixedPreset.hint.startsWith('系统直接使用选中的提示词预设，省略 prompt'));

  // Off optimization with no preset uses the raw wording hint.
  const offCatalog = settingsPayload({ model: 'auto', defaults: { promptPresetId: undefined }, promptOptimization: false });
  assert.equal(offCatalog.promptOptimization, false);
  assert.ok(offCatalog.hint.startsWith('直接用用户原话，不要扩写'));
  assert.ok(offCatalog.hint.includes('image_settings'));

  // includeParamDetails turns Auto into a detail view for the requested candidate.
  const detail = settingsPayload({
    model: 'auto',
    defaults: { promptPresetId: undefined },
    canEdit: true,
    sizeMode: 'auto',
    control: 'aspect',
    sizeOptions: ['1024x1024', '1536x1024'],
    models: ['a'],
    editModels: ['a'],
    workflowParams: [{ name: 'steps', type: 'NUMBER', default: 20 }]
  }, { includeParamDetails: true });
  assert.equal(detail.model, 'auto');
  assert.equal('models' in detail, false);
  assert.equal('editModels' in detail, false);
  assert.equal(detail.control, 'aspect');
  assert.deepEqual(detail.sizeOptions, ['1024x1024', '1536x1024']);
  assert.deepEqual(detail.params, [{ name: 'steps', type: 'NUMBER', default: 20 }]);
  assert.ok(detail.hint.startsWith('自然语言写清主体、动作、环境、风格、光影、构图；中英皆可'));
  assert.ok(detail.hint.includes('尺寸交给模型'));
  assert.ok(detail.hint.includes('可用 params 覆盖这些参数'));
});

test('settingsPayload quality modes and legacy qualitySpec fallback', () => {
  for (const mode of ['fixed', 'unsupported']) {
    const payload = settingsPayload({
      model: 'gpt-image-1',
      defaults: { promptPresetId: undefined },
      qualityMode: mode,
      qualityOptions: ['low', 'high']
    });
    assert.equal(payload.qualityMode, mode);
    assert.equal('qualityOptions' in payload, false);
    assert.ok(payload.hint.includes(mode === 'fixed' ? '质量由选择器固定，不要传 quality。' : '当前模型没有独立质量档位，不要传 quality。'));
  }

  // Auto mode carries the selectable levels (minus the implicit "auto").
  const auto = settingsPayload({
    model: 'gpt-image-1',
    defaults: { promptPresetId: undefined },
    qualityMode: 'auto',
    qualityOptions: ['auto', 'low', 'high']
  });
  assert.equal(auto.qualityMode, 'auto');
  assert.deepEqual(auto.qualityOptions, ['low', 'high']);
  assert.ok(auto.hint.includes('质量为自动'));

  // Explicit mode auto without options still exposes an empty array.
  const autoEmpty = settingsPayload({ model: 'gpt-image-1', defaults: { promptPresetId: undefined }, qualityMode: 'auto' });
  assert.equal(autoEmpty.qualityMode, 'auto');
  assert.deepEqual(autoEmpty.qualityOptions, []);

  // Without any quality information no quality fields or hints appear.
  const none = settingsPayload({ model: 'gpt-image-1', defaults: { promptPresetId: undefined } });
  assert.equal('qualityMode' in none, false);
  assert.equal('qualityOptions' in none, false);
  assert.equal(none.hint.includes('质量'), false);

  // Legacy fallback from qualitySpec + defaults.quality.
  const legacyAuto = settingsPayload({
    model: 'gpt-image-1',
    defaults: { promptPresetId: undefined, quality: 'auto' },
    qualitySpec: { options: [{ value: 'auto' }, { value: 'low' }, { value: 'high' }] }
  });
  assert.equal(legacyAuto.qualityMode, 'auto');
  assert.deepEqual(legacyAuto.qualityOptions, ['low', 'high']);

  const legacyFixed = settingsPayload({
    model: 'gpt-image-1',
    defaults: { promptPresetId: undefined },
    qualitySpec: { options: [{ value: 'low' }] }
  });
  assert.equal(legacyFixed.qualityMode, 'fixed');
  assert.equal('qualityOptions' in legacyFixed, false);

  const legacyUnsupported = settingsPayload({
    model: 'gpt-image-1',
    defaults: { promptPresetId: undefined },
    qualitySpec: null
  });
  assert.equal(legacyUnsupported.qualityMode, 'unsupported');

  const catalogLegacy = settingsPayload({
    model: 'auto',
    defaults: { promptPresetId: undefined, quality: 'auto' },
    qualitySpec: { options: [{ value: 'low' }] }
  });
  assert.equal(catalogLegacy.qualityMode, 'auto');
  assert.equal('qualityOptions' in catalogLegacy, false);
});

test('settingsPayload non-auto controls, sizes, references and params', () => {
  const state = {
    provider: { id: 'prov-9' },
    model: 'qwen-image-max',
    defaults: { promptPresets: { image: [] }, promptPresetId: undefined, promptOptimization: true },
    canEdit: true,
    sizeMode: 'auto',
    control: 'aspect',
    sizeOptions: ['1:1', '3:4', 16],
    qualityMode: 'auto',
    qualityOptions: ['off', 'low', 'high', 'auto'],
    referenceImages: [{ index: 0, purpose: '主体参考' }, { index: 1, purpose: '' }],
    workflowParams: [
      { name: 'width', type: 'STRING', default: '1024', expose: true },
      { name: 'height', type: 'string', default: '1024' },
      { name: 'seed', type: 'STRING', default: 0, description: '随机种子', options: [1, 2] },
      { name: 'prompt', type: 'string', default: 'x', description: '提示词' },
      { name: 'steps', type: 'NUMBER', default: 20, expose: false },
      { name: 'batch_size', type: 'STRING', expose: true, default: '' },
      null
    ]
  };
  const payload = settingsPayload(state);
  assert.equal(payload.provider, 'prov-9');
  assert.equal(payload.model, 'qwen-image-max');
  assert.equal(payload.promptOptimization, true);
  assert.equal(payload.sizeMode, 'auto');
  assert.equal(payload.control, 'aspect');
  assert.deepEqual(payload.sizeOptions, ['1:1', '3:4', '16']);
  assert.equal(payload.qualityMode, 'auto');
  assert.deepEqual(payload.qualityOptions, ['off', 'low', 'high']);
  assert.deepEqual(payload.referenceImages, [{ index: 0, purpose: '主体参考' }, { index: 1 }]);
  assert.deepEqual(payload.params, [
    { name: 'width', type: 'INT' },
    { name: 'height', type: 'INT' },
    { name: 'seed', type: 'INT', options: [1, 2], description: '随机种子' },
    { name: 'prompt', type: 'string', description: '提示词' },
    { name: 'batch_size', type: 'INT' }
  ]);
  assert.ok(payload.hint.startsWith('中文自然语言，可用 negative prompt；中文优先'));
  assert.ok(payload.hint.includes('尺寸交给模型：可按构图或用户要求填 size（如 1024x1536）'));
  assert.ok(payload.hint.includes('质量为自动'));
  assert.ok(payload.hint.includes('可用 params 覆盖这些参数，不传就用默认值'));
  assert.ok(payload.hint.endsWith('可用 params 覆盖这些参数，不传就用默认值'));
  assertNoLegacy(payload.hint);

  // Param defaults appear only when details are requested.
  const detailed = settingsPayload(state, { includeParamDetails: true });
  assert.deepEqual(detailed.params[0], { name: 'width', type: 'INT', default: '1024' });
  assert.deepEqual(detailed.params[1], { name: 'height', type: 'INT', default: '1024' });
  assert.deepEqual(detailed.params[2], { name: 'seed', type: 'INT', options: [1, 2], description: '随机种子', default: 0 });
  assert.deepEqual(detailed.params[3], { name: 'prompt', type: 'string', description: '提示词', default: 'x' });
  assert.deepEqual(detailed.params[4], { name: 'batch_size', type: 'INT' });

  // Without workflow params no params key and no params hint.
  const noParams = settingsPayload({
    model: 'gpt-image-1',
    defaults: { promptPresetId: undefined },
    sizeMode: 'auto',
    control: 'prompt',
    workflowParams: [{ name: 'hidden', expose: false }]
  });
  assert.equal('params' in noParams, false);
  assert.equal(noParams.control, 'prompt');
  assert.equal(noParams.hint.includes('可用 params'), false);
  assert.equal('sizeOptions' in noParams, false);
  assert.ok(noParams.hint.includes('尺寸交给模型'));

  // Fixed size mode: no sizeOptions, generic control omitted, prompt control kept.
  const fixed = settingsPayload({
    model: 'flux-1.1-pro',
    defaults: { promptPresetId: undefined },
    sizeMode: 'fixed',
    control: 'aspect',
    sizeOptions: ['1K', '2K'],
    qualityMode: 'auto',
    qualityOptions: ['low']
  });
  assert.equal(fixed.sizeMode, 'fixed');
  assert.equal('control' in fixed, false);
  assert.equal('sizeOptions' in fixed, false);
  assert.equal(fixed.qualityMode, 'auto');
  assert.deepEqual(fixed.qualityOptions, ['low']);
  assert.ok(fixed.hint.startsWith('自然语言散文，主体+动作前置，30–80 词；英文优先；无 negative prompt'));
  assert.ok(fixed.hint.includes('尺寸已固定，不要填 size，用户要别的形状就让他去选择器改'));
  assert.ok(fixed.hint.includes('质量为自动'));
  assertNoLegacy(fixed.hint);

  const fixedPrompt = settingsPayload({
    model: 'flux-1.1-pro',
    defaults: { promptPresetId: undefined },
    sizeMode: 'fixed',
    control: 'prompt'
  });
  assert.equal(fixedPrompt.control, 'prompt');
});

test('settingsForModel handles catalog indexes and no-op shapes', () => {
  const payload = { models: ['a', 'b', 'c'], editModels: ['a', 'c'], model: 'auto', hint: 'x' };
  const converted = settingsForModel(payload);
  assert.deepEqual(converted, { models: ['a', 'b', 'c'], editModelIndexes: [0, 2], model: 'auto', hint: 'x' });
  assert.equal('editModels' in converted, false);
  assert.deepEqual(payload.editModels, ['a', 'c']);

  assert.equal(settingsForModel({ models: ['a', 'b'], editModels: ['a', 'b'] }).editModelIndexes, 'all');
  assert.equal(settingsForModel({ models: ['a'], editModels: ['a'] }).editModelIndexes, 'all');
  assert.deepEqual(settingsForModel({ models: ['a', 'b'], editModels: [] }).editModelIndexes, []);
  assert.deepEqual(settingsForModel({ models: [], editModels: [] }).editModelIndexes, []);

  const missingEdit = { models: ['a'] };
  assert.strictEqual(settingsForModel(missingEdit), missingEdit);
  const missingModels = { editModels: ['a'] };
  assert.strictEqual(settingsForModel(missingModels), missingModels);
  const plain = { model: 'gpt-image-1' };
  assert.strictEqual(settingsForModel(plain), plain);
  assert.equal(settingsForModel(null), null);
  assert.equal(settingsForModel(undefined), undefined);
});

test('sizeRuleText mirrors payload size modes and controls', () => {
  const auto = sizeRuleText({ sizeMode: 'auto', sizeOptions: ['1K', '2K'] });
  assert.ok(auto.startsWith('- 尺寸由你决定：可按构图或用户要求传 size（如 1024x1536），默认尺寸合适时省略；提供商和模型同样由选择器控制。可选尺寸：1K / 2K'));
  assert.ok(!auto.includes('宽高比'));

  const autoNoOptions = sizeRuleText({});
  assert.equal(autoNoOptions, '- 尺寸由你决定：可按构图或用户要求传 size（如 1024x1536），默认尺寸合适时省略；提供商和模型同样由选择器控制。');

  const pickerOff = sizeRuleText({ sizeMode: 'auto', sizeOptions: ['1024x1024'] }, { modelByPicker: false });
  assert.ok(pickerOff.includes('模型必须从当前提供商的目录里选，提供商不能换。可选尺寸：1024x1024'));
  assert.ok(!pickerOff.includes('提供商和模型同样由选择器控制'));

  const fixed = sizeRuleText({ sizeMode: 'fixed', sizeOptions: ['1K', '2K'], control: 'aspect' });
  assert.ok(fixed.startsWith('- 尺寸由选择器固定，不要传 size；要别的尺寸让用户去选择器改。提供商和模型同样由选择器控制。'));
  assert.ok(!fixed.includes('1K'));
  assert.ok(!fixed.includes('宽高比'));

  const aspect = sizeRuleText({ sizeMode: 'auto', control: 'aspect', sizeOptions: ['3:4'] });
  assert.ok(aspect.includes('可选尺寸：3:4'));
  assert.ok(aspect.includes('- 该模型按宽高比控制尺寸：size 优先传「宽x高」（如 1536x2048 表示 3:4，可结合可选档位换算）；仅当模型支持时才传 3:4 这类比例字符串。'));

  const prompt = sizeRuleText({ sizeMode: 'auto', control: 'prompt' });
  assert.ok(prompt.includes('- 该模型不收尺寸：尺寸会自动写进提示词，不要重复写。'));

  const promptWithPreset = sizeRuleText({
    sizeMode: 'auto',
    control: 'prompt',
    defaults: baseDefaults()
  });
  assert.ok(!promptWithPreset.includes('该模型不收尺寸'));

  const promptClearedPreset = sizeRuleText({
    sizeMode: 'auto',
    control: 'prompt',
    defaults: baseDefaults(),
    promptPresetId: ''
  });
  assert.ok(promptClearedPreset.includes('该模型不收尺寸'));

  for (const text of [auto, autoNoOptions, pickerOff, fixed, aspect, prompt, promptWithPreset, promptClearedPreset]) {
    assertNoLegacy(text);
  }
});

test('promptSectionText returns empty without a model and uses dsh tags', () => {
  assert.equal(promptSectionText({ model: '', defaults: {} }, CONFIG_STATE_MARKER), '');
  assert.equal(promptSectionText({ model: '   ' }), '');
  assert.equal(promptSectionText(null), '');

  const text = promptSectionText({ model: 'gpt-image-1', defaults: { promptPresetId: undefined } });
  assert.ok(text.startsWith('<dsh-image-prompt>\n'));
  assert.ok(text.endsWith('\n</dsh-image-prompt>'));
  assert.equal(text.split('<dsh-image-prompt>').length, 2);
  assert.equal(text.split('</dsh-image-prompt>').length, 2);
  assert.equal(text.includes('配置状态'), false);
  assertNoLegacy(text);
});

test('promptSectionText Auto branch covers optimization, preset, marker and quality', () => {
  const state = {
    model: 'auto',
    defaults: { promptPresets: { image: [TEMPLATED_PRESET, FIXED_PRESET] }, promptPresetId: 'p-template' },
    canEdit: true,
    sizeMode: 'auto',
    control: 'aspect',
    sizeOptions: ['1K', '2K'],
    qualityMode: 'auto',
    qualityOptions: ['off', 'low', 'high'],
    models: ['gpt-image-1', 'seedream-3.0'],
    editModels: ['gpt-image-1']
  };
  const text = promptSectionText(state, CONFIG_STATE_MARKER);
  assertNoLegacy(text);
  assert.ok(text.startsWith('<dsh-image-prompt>\n'));
  assert.ok(text.endsWith('\n</dsh-image-prompt>'));
  assert.ok(text.includes('- 配置状态：' + CONFIG_STATE_MARKER));
  assert.ok(text.includes('- 当前模型：Auto。用设置结果中 models 的原始 ID。'));
  assert.ok(text.includes('editModelIndexes'));
  assert.ok(text.includes('image_settings({ model })'));
  assert.ok(text.includes('candidateRevision'));
  assert.ok(text.includes(presetPromptGuide(TEMPLATED_PRESET.content, true)));
  assert.ok(text.includes('提示词优化：On'));
  assert.ok(text.includes('- 优化粗略需求，保留主体、限制、指定语言和逐字文本；已有适用成稿或用户要求原样时直接用。'));
  assert.ok(text.includes('- 复用上下文已有写法；缺少所需指引时才加载相应 skill。'));
  assert.ok(text.includes('模型必须从当前提供商的目录里选，提供商不能换。'));
  assert.ok(!text.includes('提供商和模型同样由选择器控制'));
  assert.ok(text.includes('可选尺寸：1K / 2K'));
  assert.ok(text.includes('- 该模型按宽高比控制尺寸：size 优先传「宽x高」（如 1536x2048 表示 3:4，可结合可选档位换算）；仅当模型支持时才传 3:4 这类比例字符串。'));
  assert.ok(text.includes('质量为自动：可从 qualityOptions 选一个档位传 quality，不传则用上游默认。目录缺少档位时按候选查询。'));
  assert.ok(text.includes('- 只交付图片行。除非用户明确要求看图或解说，否则不读取成品、不评价画质、不描述画面。'));
  assert.ok(text.includes('- 收到 needsSettings：应用同一步返回的设置，只调整受影响的内容，再发起新调用。'));
  assert.ok(!text.includes('生成公式'));
  assert.ok(!text.includes('编辑公式'));
  // No blank lines from empty optional segments.
  assert.equal(text.includes('\n\n'), false);

  // Without a marker the config-state line is omitted.
  const noMarker = promptSectionText(state);
  assert.equal(noMarker.includes('配置状态'), false);

  // Preset in Auto mode with optimization disabled.
  const presetOff = promptSectionText({
    model: 'auto',
    defaults: { promptPresets: { image: [TEMPLATED_PRESET] }, promptPresetId: 'p-template' },
    promptOptimization: false,
    sizeMode: 'auto'
  });
  assert.ok(presetOff.includes(presetPromptGuide(TEMPLATED_PRESET.content, false)));
  assert.ok(presetOff.includes('提示词优化：Off。沿用用户原话，不要扩写。'));
  assert.ok(!presetOff.includes('优化粗略需求，保留主体'));
  assert.ok(!presetOff.includes('提示词优化：On'));

  // No preset: optimization On vs Off wording.
  const on = promptSectionText({ model: 'auto', defaults: {}, promptOptimization: true, sizeMode: 'auto' });
  assert.ok(on.includes('- 提示词优化：On，按所选模型的方言写。'));
  assert.ok(on.includes('优化粗略需求'));
  assert.ok(!on.includes('生成公式'));

  const off = promptSectionText({ model: 'auto', defaults: {}, promptOptimization: false, sizeMode: 'auto' });
  assert.ok(off.includes('- 提示词优化：Off，直接用用户原话，不要扩写，不要套用公式或自动补 negative_prompt。只有用户明确要求优化时才改写。'));
  assert.ok(!off.includes('优化粗略需求'));
  assert.ok(!off.includes('提示词优化：On'));

  // Fixed preset (no placeholder) makes optimization impossible.
  const fixedPreset = promptSectionText({
    model: 'auto',
    defaults: { promptPresets: { image: [FIXED_PRESET] }, promptPresetId: 'p-fixed' },
    promptOptimization: true,
    sizeMode: 'auto'
  });
  assert.ok(fixedPreset.includes('系统直接使用选中的提示词预设，省略 prompt。'));
  assert.ok(!fixedPreset.includes('提示词优化：On'));
  assert.ok(!fixedPreset.includes('提示词优化：Off'));
  assert.ok(!fixedPreset.includes('优化粗略需求'));

  // state.promptPresetId overrides the default selection here too.
  const overridden = promptSectionText({
    model: 'auto',
    defaults: baseDefaults(),
    promptPresetId: 'p-fixed',
    sizeMode: 'auto'
  });
  assert.ok(overridden.includes('系统直接使用选中的提示词预设，省略 prompt。'));
  assert.ok(!overridden.includes('画面前缀'));

  // Quality fixed / unsupported and absent quality info.
  const qFixed = promptSectionText({ model: 'auto', defaults: {}, sizeMode: 'auto', qualityMode: 'fixed' });
  assert.ok(qFixed.includes('质量由选择器固定，不要传 quality。'));
  const qUnsupported = promptSectionText({ model: 'auto', defaults: {}, sizeMode: 'auto', qualityMode: 'unsupported' });
  assert.ok(qUnsupported.includes('当前模型没有独立质量档位，不要传 quality。'));
  const qAbsent = promptSectionText({ model: 'auto', defaults: {}, sizeMode: 'auto' });
  assert.equal(qAbsent.includes('质量'), false);
  assert.equal(qAbsent.includes('\n\n'), false);

  // Fixed size in Auto mode.
  const fixedSize = promptSectionText({ model: 'auto', defaults: {}, sizeMode: 'fixed', sizeOptions: ['1K'] });
  assert.ok(fixedSize.includes('尺寸由选择器固定，不要传 size'));
  assert.ok(!fixedSize.includes('可选尺寸'));
});

test('promptSectionText preset + optimization Off branch', () => {
  const state = {
    model: 'gpt-image-1',
    defaults: baseDefaults(),
    promptOptimization: false,
    canEdit: false,
    sizeMode: 'auto',
    sizeOptions: ['1024x1024', '1536x1024'],
    qualityMode: 'fixed',
    qualityOptions: ['low']
  };
  const text = promptSectionText(state, CONFIG_STATE_MARKER);
  assertNoLegacy(text);
  assert.ok(text.startsWith('<dsh-image-prompt>\n'));
  assert.ok(text.endsWith('\n</dsh-image-prompt>'));
  assert.ok(text.includes('- 配置状态：' + CONFIG_STATE_MARKER));
  assert.ok(text.includes('- 当前模型：gpt-image-1'));
  assert.ok(text.includes(presetPromptGuide(TEMPLATED_PRESET.content, false)));
  assert.ok(text.includes('提示词优化：Off。沿用用户原话，不要扩写。'));
  assert.ok(text.includes('- 尺寸由你决定：可按构图或用户要求传 size（如 1024x1536），默认尺寸合适时省略；提供商和模型同样由选择器控制。可选尺寸：1024x1024 / 1536x1024'));
  assert.ok(text.includes('质量由选择器固定，不要传 quality。'));
  assert.ok(text.includes('- 只交付图片行'));
  assert.ok(text.includes('- 收到 needsSettings'));
  assert.ok(!text.includes('生成公式'));
  assert.ok(!text.includes('编辑公式'));
  assert.ok(!text.includes('提示词优化：On'));
  assert.ok(!text.includes('优化粗略需求'));
  // The preset branch stays compact: no edit-capability note, no profile rules.
  assert.ok(!text.includes('该模型不支持图生图'));
  assert.ok(!text.includes('没有选择生图模型'));
  assert.equal(text.includes('\n\n'), false);

  // Fixed preset with optimization nominally On also lands in this branch.
  const fixed = promptSectionText({
    model: 'gpt-image-1',
    defaults: { promptPresets: { image: [FIXED_PRESET] }, promptPresetId: 'p-fixed' },
    promptOptimization: true,
    sizeMode: 'auto'
  });
  assert.ok(fixed.includes('系统直接使用选中的提示词预设，省略 prompt。'));
  assert.ok(!fixed.includes('提示词优化：Off。沿用用户原话，不要扩写。'));
  assert.ok(!fixed.includes('生成公式'));
});

test('promptSectionText optimization Off branch without a preset', () => {
  const state = {
    model: 'seedream-3.0',
    promptOptimization: false,
    canEdit: false,
    sizeMode: 'fixed',
    qualityMode: 'unsupported',
    defaults: { promptPresets: { image: [] } }
  };
  const text = promptSectionText(state, CONFIG_STATE_MARKER);
  assertNoLegacy(text);
  assert.ok(text.startsWith('<dsh-image-prompt>\n'));
  assert.ok(text.endsWith('\n</dsh-image-prompt>'));
  assert.ok(text.includes('- 配置状态：' + CONFIG_STATE_MARKER));
  assert.ok(text.includes('- 当前模型：seedream-3.0；提示词优化：Off。'));
  assert.ok(text.includes('- 该模型不支持图生图：微调/重做先换支持编辑的模型。'));
  assert.ok(text.includes('- 不用传 model：用选择器里的当前模型；传了不一致的值会被拒绝。'));
  assert.ok(text.includes('- 直接把用户原话当 prompt：不要扩写、改写，不补风格/光线/构图，不替用户做提示词工程。'));
  assert.ok(text.includes('- 只做最低限度整理：保留主体、动作、文字、语言和限制；分段可原样拼接，不加用户没说的内容。'));
  assert.ok(text.includes('- 不要自动补 negative_prompt：用户没说的排除项不加。'));
  assert.ok(text.includes('- 尺寸由选择器固定，不要传 size；要别的尺寸让用户去选择器改。提供商和模型同样由选择器控制。'));
  assert.ok(text.includes('当前模型没有独立质量档位，不要传 quality。'));
  assert.ok(text.includes('- 不要套用公式或模板。'));
  assert.ok(text.includes('- 复用上下文已有写法；缺少所需指引时才加载相应 skill。'));
  assert.ok(text.includes('- 只有用户明确要求“优化/改写提示词”时，才按当前模型方言改写，并说明是应要求改写。'));
  assert.ok(text.includes('- 编辑时 prompt 同样只写原话或最小必要修改；images 按用户指定的参考图传。'));
  assert.ok(text.includes('- 只交付图片行'));
  assert.ok(text.includes('- 收到 needsSettings'));
  assert.ok(!text.includes('生成公式'));
  assert.ok(!text.includes('编辑公式'));
  assert.ok(!text.includes('支持 negative prompt'));
  assert.ok(!text.includes('无 negative prompt'));
  assert.ok(!text.includes('按所选模型的方言写'));
  assert.equal(text.includes('\n\n'), false);

  // canEdit true removes the edit-capability note; no quality info removes its line.
  const noQuality = promptSectionText({
    model: 'seedream-3.0',
    promptOptimization: false,
    canEdit: true,
    sizeMode: 'auto'
  });
  assert.ok(!noQuality.includes('该模型不支持图生图'));
  assert.equal(noQuality.includes('质量'), false);
  assert.ok(!noQuality.includes('配置状态'));
  assert.ok(noQuality.includes('尺寸由你决定'));
  assert.equal(noQuality.includes('\n\n'), false);
});

test('promptSectionText optimization On branch per dialect', () => {
  const gpt = promptSectionText({
    model: 'gpt-image-1',
    promptOptimization: true,
    canEdit: true,
    sizeMode: 'auto',
    sizeOptions: ['1024x1024', '1536x1024'],
    qualityMode: 'auto',
    qualityOptions: ['low', 'high']
  }, CONFIG_STATE_MARKER);
  assertNoLegacy(gpt);
  assert.ok(gpt.startsWith('<dsh-image-prompt>\n'));
  assert.ok(gpt.endsWith('\n</dsh-image-prompt>'));
  assert.ok(gpt.includes('- 配置状态：' + CONFIG_STATE_MARKER));
  assert.ok(gpt.includes('- 当前模型：gpt-image-1（OpenAI GPT-Image），按其方言写。'));
  assert.ok(gpt.includes('- 优化粗略需求，保留主体、限制、指定语言和逐字文本；已有适用成稿或用户要求原样时直接用。'));
  assert.ok(!gpt.includes('该模型不支持图生图'));
  assert.ok(gpt.includes('- 不用传 model：用选择器里的当前模型；传了不一致的值会被拒绝。'));
  assert.ok(gpt.includes('- 只交付图片行'));
  assert.ok(gpt.includes('- 收到 needsSettings'));
  assert.ok(gpt.includes('生成公式：' + GENERATION_FORMULA + '。'));
  for (const rule of resolvePromptProfile('gpt-image-1').rules) assert.ok(gpt.includes('- ' + rule));
  assert.ok(gpt.includes('- 无 negative prompt：用正面描述和硬约束表达排除项。'));
  assert.ok(!gpt.includes('- 支持 negative prompt：'));
  assert.ok(gpt.includes('- 提示词语言：英文优先；用户明确指定时从用户。'));
  assert.ok(gpt.includes('尺寸由你决定：可按构图或用户要求传 size（如 1024x1536），默认尺寸合适时省略；提供商和模型同样由选择器控制。可选尺寸：1024x1024 / 1536x1024'));
  assert.ok(gpt.includes('质量为自动：可从 qualityOptions 选一个档位传 quality，不传则用上游默认。目录缺少档位时按候选查询。'));
  assert.ok(gpt.includes('编辑公式：' + EDITING_FORMULA + '。'));
  assert.ok(gpt.includes('编辑：' + resolvePromptProfile('gpt-image-1').editRule));
  assert.ok(gpt.includes('- 复用上下文已有写法；缺少所需指引时才加载相应 skill。'));
  assert.ok(!gpt.includes('使用预设时不要传 negative_prompt'));
  assert.ok(!gpt.includes('可调参数'));
  assert.equal(gpt.includes('\n\n'), false);

  const qwen = promptSectionText({ model: 'qwen-image', promptOptimization: true, canEdit: true, sizeMode: 'auto' });
  assert.ok(qwen.includes('- 当前模型：qwen-image（阿里 Qwen-Image），按其方言写。'));
  assert.ok(qwen.includes('- 支持 negative prompt：把畸变、水印、多余文字等放进 negative_prompt。'));
  assert.ok(!qwen.includes('- 无 negative prompt：'));
  assert.ok(qwen.includes('- 提示词语言：中文优先；用户明确指定时从用户。'));

  const nano = promptSectionText({ model: 'nano-banana', promptOptimization: true, sizeMode: 'auto' });
  assert.ok(nano.includes('- 当前模型：nano-banana（Google Nano Banana / Gemini Image），按其方言写。'));
  assert.ok(nano.includes('- 提示词语言：中英皆可，默认跟随用户；用户明确指定时从用户。'));
  assert.ok(nano.includes('- 无 negative prompt：'));

  const flux = promptSectionText({ model: 'flux-1.1-pro', promptOptimization: true, sizeMode: 'fixed', canEdit: false });
  assert.ok(flux.includes('- 该模型不支持图生图：微调/重做先换支持编辑的模型。'));
  assert.ok(flux.includes('- 尺寸由选择器固定，不要传 size；要别的尺寸让用户去选择器改。提供商和模型同样由选择器控制。'));
  assert.ok(flux.includes('- 提示词语言：英文优先；用户明确指定时从用户。'));

  const sdxl = promptSectionText({ model: 'sdxl', promptOptimization: true, canEdit: true, sizeMode: 'auto' });
  assert.ok(sdxl.includes('- 当前模型：sdxl（Stable Diffusion / Stability），按其方言写。'));
  assert.ok(sdxl.includes('- 支持 negative prompt：'));
  assert.ok(!sdxl.includes('- 无 negative prompt：'));

  const seedream = promptSectionText({ model: 'seedream-3.0', promptOptimization: true, sizeMode: 'auto' });
  assert.ok(seedream.includes('- 当前模型：seedream-3.0（字节 Seedream），按其方言写。'));
  assert.ok(seedream.includes('- 无 negative prompt：'));

  const wanx = promptSectionText({ model: 'wanx2.1', promptOptimization: true, sizeMode: 'auto' });
  assert.ok(wanx.includes('- 支持 negative prompt：'));

  const kolors = promptSectionText({ model: 'kolors', promptOptimization: true, sizeMode: 'auto' });
  assert.ok(kolors.includes('- 支持 negative prompt：'));
  assert.ok(kolors.includes('- 提示词语言：中文优先；用户明确指定时从用户。'));

  const generic = promptSectionText({ model: 'mystery-image', promptOptimization: true, sizeMode: 'auto' });
  assert.ok(generic.includes('- 当前模型：mystery-image（通用 OpenAI Images 兼容模型），按其方言写。'));
  assert.ok(generic.includes('- 无 negative prompt：'));
  assert.ok(generic.includes('- 提示词语言：中英皆可，默认跟随用户；用户明确指定时从用户。'));
});

test('promptSectionText On branch handles presets, adapters, workflows and edit models', () => {
  const withPreset = promptSectionText({
    model: 'gpt-image-1',
    defaults: baseDefaults(),
    promptOptimization: true,
    sizeMode: 'auto'
  });
  assert.ok(withPreset.includes(presetPromptGuide(TEMPLATED_PRESET.content, true)));
  assert.ok(withPreset.includes('- 使用预设时不要传 negative_prompt。'));
  assert.ok(!withPreset.includes('无 negative prompt：用正面描述'));
  assert.ok(!withPreset.includes('支持 negative prompt：把畸变'));
  // Profile rules still apply beneath a preset.
  assert.ok(withPreset.includes('- ' + resolvePromptProfile('gpt-image-1').rules[0]));

  const withParams = promptSectionText({
    model: 'gpt-image-1',
    promptOptimization: true,
    sizeMode: 'auto',
    workflowParams: [{ name: 'steps', type: 'INT', expose: true }]
  });
  assert.ok(withParams.includes('- 按需调整设置结果里的可调参数，拿不准就留空；额外指引见「参数调优」。'));

  const editDifferent = promptSectionText({
    model: 'gpt-image-1',
    editModel: 'seedream-3.0',
    promptOptimization: true,
    sizeMode: 'auto'
  });
  assert.ok(editDifferent.includes('编辑模型：seedream-3.0（字节 Seedream）——' + resolvePromptProfile('seedream-3.0').editRule));
  assert.ok(!editDifferent.includes('编辑：' + resolvePromptProfile('gpt-image-1').editRule));

  const editSame = promptSectionText({
    model: 'gpt-image-1',
    editModel: 'gpt-image-1',
    promptOptimization: true,
    sizeMode: 'auto'
  });
  assert.ok(editSame.includes('编辑：' + resolvePromptProfile('gpt-image-1').editRule));
  assert.ok(!editSame.includes('编辑模型：'));

  // Adapter fallback for an unrecognized model ID, including edit adapter fallback.
  const byAdapter = promptSectionText({
    model: 'custom-endpoint-model',
    adapter: { id: 'dashscope-wanx' },
    editModel: 'another-custom-model',
    editAdapter: { id: 'stability' },
    promptOptimization: true,
    sizeMode: 'auto'
  });
  assert.ok(byAdapter.includes('- 当前模型：custom-endpoint-model（阿里通义万相），按其方言写。'));
  assert.ok(byAdapter.includes('编辑模型：another-custom-model（Stable Diffusion / Stability）——' + resolvePromptProfile('unknown', 'stability').editRule));

  // Fixed size + aspect control inside the On branch.
  const sized = promptSectionText({
    model: 'qwen-image',
    promptOptimization: true,
    sizeMode: 'auto',
    control: 'aspect',
    sizeOptions: ['1:1', '16:9']
  });
  assert.ok(sized.includes('可选尺寸：1:1 / 16:9'));
  assert.ok(sized.includes('- 该模型按宽高比控制尺寸：size 优先传「宽x高」（如 1536x2048 表示 3:4，可结合可选档位换算）；仅当模型支持时才传 3:4 这类比例字符串。'));

  for (const text of [withPreset, withParams, editDifferent, editSame, byAdapter, sized]) {
    assertNoLegacy(text);
    assert.equal(text.includes('\n\n'), false);
    assert.ok(text.startsWith('<dsh-image-prompt>\n'));
    assert.ok(text.endsWith('\n</dsh-image-prompt>'));
  }
});

test('normalizePromptLibraries seeds three libraries from built-in examples', () => {
  for (const raw of [undefined, null, {}, 42, 'not-a-library']) {
    const libraries = normalizePromptLibraries(raw);
    assert.deepEqual(Object.keys(libraries), ['image', 'audio', 'video']);
    assert.deepEqual(libraries.image.map((item) => item.id), [
      'example-image-turnaround', 'example-image-anime', 'example-image-pixel', 'example-image-isometric'
    ]);
    assert.deepEqual(libraries.audio.map((item) => item.id), [
      'example-audio-narration', 'example-audio-foley', 'example-audio-music'
    ]);
    assert.deepEqual(libraries.video.map((item) => item.id), [
      'example-video-push', 'example-video-orbit', 'example-video-loop'
    ]);
    assert.deepEqual(libraries.image.map((item) => item.name), ['角色三视图', '动漫赛璐璐插画', '像素游戏道具', '等距游戏场景']);
    assert.equal(libraries.audio[0].name, '语音 · 开场白');
    assert.equal(libraries.video[2].name, '循环环境镜头');
    for (const kind of ['image', 'audio', 'video']) {
      for (const preset of libraries[kind]) {
        assert.deepEqual(Object.keys(preset).sort(), ['content', 'id', 'name']);
        assert.ok(preset.name.length > 0 && preset.name.length <= 20);
        assert.ok(preset.content.trim().length > 0);
        assertNoLegacy(preset.name + preset.content);
      }
    }
    assert.ok(libraries.image.every((item) => item.content.includes('{prompt}')));
    assert.ok(libraries.video.every((item) => item.content.includes('{prompt}')));
    assert.ok(libraries.audio[0].content.includes('{prompt}') === false);
    assert.ok(libraries.audio[1].content.includes('{prompt}'));
  }

  // Fresh objects on every call; mutating one result never leaks into the next.
  const first = normalizePromptLibraries();
  first.image[0].name = 'changed';
  first.image.push({ id: 'extra', name: 'x', content: 'y' });
  const second = normalizePromptLibraries();
  assert.equal(second.image[0].name, '角色三视图');
  assert.equal(second.image.length, 4);
});

test('normalizePromptLibraries migrates the legacy shared array into every library', () => {
  const legacy = [
    { id: 'legacy-1', name: '  旧预设一  ', content: '旧内容 {prompt}' },
    { id: 'example-image-anime', name: '覆盖内置', content: '覆盖内容' },
    { id: 'bad-name', name: '   ', content: 'x' },
    { id: 'bad-content', name: '坏内容', content: '   ' },
    { id: 123, name: '坏 id', content: 'x' },
    { id: '', name: '空 id', content: 'x' },
    { id: 'no-name', content: 'x' },
    { id: 'no-content', name: '缺内容' },
    { id: 'trimmed', name: '  两边空白  ', content: ' 保留原样 ' },
    null
  ];
  const libraries = normalizePromptLibraries(legacy);
  assert.deepEqual(Object.keys(libraries), ['image', 'audio', 'video']);
  assert.deepEqual(libraries.image.map((item) => item.id), [
    'legacy-1', 'example-image-anime', 'trimmed',
    'example-image-turnaround', 'example-image-pixel', 'example-image-isometric'
  ]);
  assert.deepEqual(libraries.audio.map((item) => item.id), [
    'legacy-1', 'example-image-anime', 'trimmed',
    'example-audio-narration', 'example-audio-foley', 'example-audio-music'
  ]);
  assert.deepEqual(libraries.video.map((item) => item.id), [
    'legacy-1', 'example-image-anime', 'trimmed',
    'example-video-push', 'example-video-orbit', 'example-video-loop'
  ]);

  // Names are trimmed; content is preserved verbatim.
  assert.equal(libraries.image[0].name, '旧预设一');
  assert.equal(libraries.image[0].content, '旧内容 {prompt}');
  assert.equal(libraries.image[1].name, '覆盖内置');
  assert.equal(libraries.image[1].content, '覆盖内容');
  assert.equal(libraries.image[2].name, '两边空白');
  assert.equal(libraries.image[2].content, ' 保留原样 ');

  // Supplying one kind still falls back to examples for the other two.
  const partial = normalizePromptLibraries({ audio: [{ id: 'a1', name: ' 单音频 ', content: '鸣笛' }] });
  assert.deepEqual(partial.audio, [{ id: 'a1', name: '单音频', content: '鸣笛' }]);
  assert.equal(partial.image.length, 4);
  assert.equal(partial.video.length, 3);

  // Non-array category values fall back to examples.
  const fallback = normalizePromptLibraries({ image: 'nope', audio: null, video: {} });
  assert.equal(fallback.image.length, 4);
  assert.equal(fallback.audio.length, 3);
  assert.equal(fallback.video.length, 3);

  // Names are capped at 20 Unicode code points (emoji count as one each).
  const longEmoji = '  ' + '😀'.repeat(25) + '  ';
  const longChinese = '一二三四五六七八九十一二三四五六七八九十多出来';
  const capped = normalizePromptLibraries([
    { id: 'emoji', name: longEmoji, content: 'x' },
    { id: 'chinese', name: longChinese, content: 'y' }
  ]);
  const emoji = capped.image.find((item) => item.id === 'emoji');
  const chinese = capped.image.find((item) => item.id === 'chinese');
  assert.equal(Array.from(emoji.name).length, 20);
  assert.equal(emoji.name, '😀'.repeat(20));
  assert.equal(Array.from(chinese.name).length, 20);
  assert.equal(chinese.name, '一二三四五六七八九十一二三四五六七八九十');
});

test('selectedPromptPreset resolves defaults, per-model selection and kinds', () => {
  const defaults = {
    promptPresetId: 'p-template',
    promptPresets: {
      image: [TEMPLATED_PRESET, FIXED_PRESET],
      audio: [AUDIO_PRESET],
      video: [VIDEO_PRESET]
    }
  };
  assert.equal(selectedPromptPreset(defaults), TEMPLATED_PRESET);
  assert.equal(selectedPromptPreset(defaults, undefined, 'image'), TEMPLATED_PRESET);
  assert.equal(selectedPromptPreset(defaults, { promptPresetId: 'p-fixed' }), FIXED_PRESET);
  assert.equal(selectedPromptPreset(defaults, { promptPresetId: 'p-audio' }, 'audio'), AUDIO_PRESET);
  assert.equal(selectedPromptPreset(defaults, { promptPresetId: 'p-video' }, 'video'), VIDEO_PRESET);
  assert.equal(selectedPromptPreset(defaults, { promptPresetId: 'p-audio' }, 'image'), undefined);
  assert.equal(selectedPromptPreset(defaults, { promptPresetId: 'nope' }), undefined);
  assert.equal(selectedPromptPreset(defaults, {}), undefined);
  assert.equal(selectedPromptPreset(defaults, { promptPresetId: '' }, 'audio'), undefined);
  assert.equal(selectedPromptPreset({ promptPresets: { image: [TEMPLATED_PRESET] } }, { promptPresetId: 'p-template' }), TEMPLATED_PRESET);
  assert.equal(selectedPromptPreset(defaults, undefined, 'poster'), undefined);
  assert.equal(selectedPromptPreset(undefined, { promptPresetId: 'p-template' }), undefined);
  assert.equal(selectedPromptPreset({}, {}), undefined);
});

test('presetTemplate and promptOptimizationEnabled follow template presence', () => {
  assert.equal(presetTemplate(TEMPLATED_PRESET), TEMPLATED_PRESET.content);
  assert.equal(presetTemplate(FIXED_PRESET), undefined);
  assert.equal(presetTemplate({ id: 'x', name: 'x', content: '前缀 {prompt} 后缀' }), '前缀 {prompt} 后缀');
  assert.equal(presetTemplate({ id: 'x', name: 'x', content: '没有占位符' }), undefined);
  assert.equal(presetTemplate(null), undefined);
  assert.equal(presetTemplate(undefined), undefined);
  assert.equal(presetTemplate({ id: 'x', name: 'x' }), undefined);

  assert.equal(promptOptimizationEnabled(undefined, undefined), true);
  assert.equal(promptOptimizationEnabled(null, true), true);
  assert.equal(promptOptimizationEnabled(undefined, false), false);
  assert.equal(promptOptimizationEnabled(TEMPLATED_PRESET, true), true);
  assert.equal(promptOptimizationEnabled(TEMPLATED_PRESET, undefined), true);
  assert.equal(promptOptimizationEnabled(TEMPLATED_PRESET, false), false);
  assert.equal(promptOptimizationEnabled(FIXED_PRESET, true), false);
  assert.equal(promptOptimizationEnabled(FIXED_PRESET, undefined), false);
  assert.equal(promptOptimizationEnabled(FIXED_PRESET, false), false);
});

test('presetSettings hashes id+content and exposes templates only when present', () => {
  const templated = presetSettings(TEMPLATED_PRESET);
  assert.deepEqual(templated, {
    promptPreset: {
      name: TEMPLATED_PRESET.name,
      template: TEMPLATED_PRESET.content,
      revision: revisionOf(TEMPLATED_PRESET)
    }
  });
  assert.equal(templated.promptPreset.revision.length, 16);
  assert.match(templated.promptPreset.revision, /^[0-9a-f]{16}$/);

  const fixed = presetSettings(FIXED_PRESET);
  assert.deepEqual(fixed, {
    promptPreset: { name: FIXED_PRESET.name, revision: revisionOf(FIXED_PRESET) }
  });
  assert.equal('template' in fixed.promptPreset, false);
  assert.notEqual(templated.promptPreset.revision, fixed.promptPreset.revision);

  assert.deepEqual(presetSettings(null), {});
  assert.deepEqual(presetSettings(undefined), {});
  // Revision tracks content as well as id.
  const changed = presetSettings({ ...TEMPLATED_PRESET, content: '另一个 {prompt}' });
  assert.notEqual(changed.promptPreset.revision, templated.promptPreset.revision);
});

test('presetPromptGuide gives slot and optimization instructions', () => {
  assert.equal(presetPromptGuide(undefined, true), '系统直接使用选中的提示词预设，省略 prompt。');
  assert.equal(presetPromptGuide('', true, 'extra'), '系统直接使用选中的提示词预设，省略 prompt。');

  const on = presetPromptGuide('T {prompt}', true, ' 额外模型指引');
  assert.ok(on.startsWith('根据 promptPreset.template 的上下文，仅用 prompt 提供 {prompt} 处要填入的内容，不要重复预设文字。'));
  assert.ok(on.includes('提示词优化：On。按当前模型的写法只优化填入内容，以预设上下文为准，保留用户指定的原文。'));
  assert.ok(on.endsWith(' 额外模型指引'));
  assert.ok(!on.includes('提示词优化：Off'));
  assert.ok(!on.includes('undefined'));

  const onNoGuide = presetPromptGuide('T {prompt}', true);
  assert.ok(onNoGuide.includes('提示词优化：On。'));
  assert.ok(onNoGuide.endsWith('保留用户指定的原文。'));

  const off = presetPromptGuide('T {prompt}', false, '不会出现');
  assert.ok(off.startsWith('根据 promptPreset.template 的上下文，仅用 prompt 提供 {prompt} 处要填入的内容，不要重复预设文字。'));
  assert.ok(off.includes('提示词优化：Off。沿用用户原话，不要扩写。'));
  assert.ok(!off.includes('提示词优化：On'));
  assert.ok(!off.includes('不会出现'));

  const falsy = presetPromptGuide('T {prompt}', 0, '也不会出现');
  assert.ok(falsy.includes('提示词优化：Off。沿用用户原话，不要扩写。'));
  assert.ok(!falsy.includes('也不会出现'));

  for (const text of [on, onNoGuide, off, falsy]) assertNoLegacy(text);
});

test('renderPresetPrompt fills placeholders, honors fixed presets and rejects blank input', () => {
  const multi = { id: 'multi', name: '多槽位', content: 'A {prompt} B {prompt} C' };
  assert.equal(renderPresetPrompt(multi, 'x $& y'), 'A x $& y B x $& y C');
  assert.equal(renderPresetPrompt(TEMPLATED_PRESET, '一只猫'), '画面前缀：一只猫；后缀保持不变。');
  assert.equal(renderPresetPrompt(TEMPLATED_PRESET, '多行\n输入'), '画面前缀：多行\n输入；后缀保持不变。');
  assert.equal(renderPresetPrompt(TEMPLATED_PRESET, ''), undefined);
  assert.equal(renderPresetPrompt(TEMPLATED_PRESET, '   '), undefined);
  assert.equal(renderPresetPrompt(TEMPLATED_PRESET, '\n\t'), undefined);
  assert.equal(renderPresetPrompt(TEMPLATED_PRESET, undefined), undefined);
  assert.equal(renderPresetPrompt(TEMPLATED_PRESET, null), undefined);
  assert.equal(renderPresetPrompt(TEMPLATED_PRESET, 42), undefined);

  assert.equal(renderPresetPrompt(FIXED_PRESET, '用户输入被忽略'), FIXED_PRESET.content);
  assert.equal(renderPresetPrompt(FIXED_PRESET, undefined), FIXED_PRESET.content);
  assert.equal(renderPresetPrompt(null, '原样返回'), '原样返回');
  assert.equal(renderPresetPrompt(undefined, '原样返回'), '原样返回');
  assert.equal(renderPresetPrompt(undefined, undefined), undefined);
});

test('media bases, constants and generator notes are exported', () => {
  assert.equal(typeof VIDEO_BASE, 'string');
  assert.equal(typeof MUSIC_BASE, 'string');
  assert.equal(typeof EFFECTS_BASE, 'string');
  assert.ok(VIDEO_BASE.includes('镜头') && VIDEO_BASE.includes('台词'));
  assert.ok(MUSIC_BASE.includes('曲风') && MUSIC_BASE.includes('歌词'));
  assert.ok(EFFECTS_BASE.includes('声源') && EFFECTS_BASE.includes('起音'));
  assert.equal(VIDEO, VIDEO_BASE);
  assert.equal(MUSIC, MUSIC_BASE);
  assert.equal(EFFECTS, EFFECTS_BASE);
  assert.equal(MEDIA_GENERATOR_NOTES, GENERATOR_NOTES);

  assert.deepEqual(MINIMAX_EMOTION_MODELS, ['speech-2.8-hd', 'speech-2.8-turbo']);
  assert.deepEqual(DOUBAO_DIRECTION_VOICES, ['zh_female_vv_uranus_bigtts', 'zh_female_xiaohe_uranus_bigtts']);
  assert.equal(TENCENT_EMOTION_VOICE, '601008');

  const expectedKeys = [
    'elevenlabs-music', 'minimax-music', 'bailian-music', 'doubao-music', 'tencent-mureka',
    'tencent-vod-music', 'elevenlabs-sound-effects', 'bailian-scene-audio', 'doubao-scene-audio',
    'kling-audio', 'tencent-vod-sfx', 'runway', 'runway-seedance', 'seedance-ark',
    'dashscope-video', 'dashscope-wan3', 'google-video', 'kling', 'zhipu-video',
    'minimax-video', 'minimax-video-fast'
  ];
  assert.deepEqual(Object.keys(GENERATOR_NOTES), expectedKeys);
  for (const key of expectedKeys) {
    assert.equal(typeof GENERATOR_NOTES[key], 'string');
    assert.ok(GENERATOR_NOTES[key].length > 0);
    assertNoLegacy(GENERATOR_NOTES[key]);
  }
  assert.ok(GENERATOR_NOTES['minimax-video'].includes('海螺 H3'));
  assert.ok(GENERATOR_NOTES['minimax-video-fast'].includes('H3 系列'));
  assert.ok(GENERATOR_NOTES['minimax-music'].includes('编曲'));
  assert.ok(GENERATOR_NOTES['elevenlabs-music'].includes('配器'));
  assert.ok(GENERATOR_NOTES['doubao-music'].includes('纯音乐'));
});

test('mediaPromptProfile chooses bases and honors enabled off switch', () => {
  const OFF = '直接使用用户给出的描述，保留原语言和措辞。';
  assert.equal(mediaPromptProfile('minimax-video', 'video', 'm', undefined, {}, false), OFF);
  assert.equal(mediaPromptProfile('minimax-music', 'audio', 'm', 'music', { lyrics: {}, negativePrompt: {} }, false), OFF);
  assert.equal(mediaPromptProfile('minimax-speech', 'audio', 'm', 'music', {}, false), OFF);

  assert.equal(mediaPromptProfile('mystery-generator', 'video', 'm', undefined, {}, true), VIDEO_BASE);
  assert.equal(mediaPromptProfile('mystery-generator', 'audio', 'm', undefined, {}, true), EFFECTS_BASE);
  assert.equal(mediaPromptProfile('mystery-generator', 'audio', 'm', 'music', {}, true), MUSIC_BASE);
  assert.equal(mediaPromptProfile('mystery-generator', 'video', 'm', 'music', {}, true), MUSIC_BASE);
  assert.equal(mediaPromptProfile('mystery-generator', 'audio', 'm', 'sound-effects', { lyrics: {} }, true), EFFECTS_BASE + ' 歌词单独放 options.lyrics，曲风留在 prompt。');

  // Unknown generator has no note and no stray spaces.
  assert.equal(mediaPromptProfile('unknown', 'video', 'm', undefined, {}, true).includes('  '), false);
  assert.equal(mediaPromptProfile('unknown', 'video', 'm', undefined, null, true), VIDEO_BASE);
});

test('mediaPromptProfile covers minimax-video and minimax-video-fast notes', () => {
  const slow = mediaPromptProfile('minimax-video', 'video', 'MiniMax-Hailuo-3', undefined, {}, true);
  assert.equal(slow, VIDEO_BASE + ' ' + GENERATOR_NOTES['minimax-video']);
  assert.ok(slow.includes('海螺 H3 先写场景与连续动作，再用自然语言写明运镜及其发生时机。'));

  const fast = mediaPromptProfile('minimax-video-fast', 'video', 'MiniMax-Hailuo-3-Fast', undefined, {}, true);
  assert.equal(fast, VIDEO_BASE + ' ' + GENERATOR_NOTES['minimax-video-fast']);
  assert.ok(fast.includes('海螺 H3 系列优先描述一个连续动作与一项明确运镜，避免相互冲突的镜头要求。'));

  // negativePrompt option is appended for both.
  for (const generator of ['minimax-video', 'minimax-video-fast']) {
    const withNegative = mediaPromptProfile(generator, 'video', 'MiniMax-Hailuo-3', undefined, { negativePrompt: {} }, true);
    assert.ok(withNegative.endsWith(' 需排除的具体元素放在 options.negativePrompt。'));
    assert.ok(withNegative.startsWith(VIDEO_BASE + ' ' + GENERATOR_NOTES[generator]));
  }
});

test('mediaPromptProfile covers minimax-music, other music notes and lyrics options', () => {
  const minimax = mediaPromptProfile('minimax-music', 'audio', 'music-2.6', 'music', {}, true);
  assert.equal(minimax, MUSIC_BASE + ' ' + GENERATOR_NOTES['minimax-music']);
  assert.ok(minimax.includes('prompt 写编曲、演唱与制作要求。'));

  const lyrics = mediaPromptProfile('minimax-music', 'audio', 'music-2.6', 'music', { lyrics: {} }, true);
  assert.ok(lyrics.includes('歌词单独放 options.lyrics，可用 [Verse]、[Chorus] 组织段落。'));
  assert.ok(lyrics.startsWith(MUSIC_BASE + ' ' + GENERATOR_NOTES['minimax-music']));

  const tencentVod = mediaPromptProfile('tencent-vod-music', 'audio', 'm', 'music', { lyrics: {} }, true);
  assert.ok(tencentVod.includes('歌词单独放 options.lyrics，可用 [Verse]、[Chorus] 组织段落。'));
  assert.ok(tencentVod.startsWith(MUSIC_BASE + ' ' + GENERATOR_NOTES['tencent-vod-music']));

  const bailian = mediaPromptProfile('bailian-music', 'audio', 'qwen-music', 'music', { lyrics: {} }, true);
  assert.ok(bailian.includes('歌词单独放 options.lyrics，曲风留在 prompt。'));
  assert.ok(bailian.includes(GENERATOR_NOTES['bailian-music']));

  const eleven = mediaPromptProfile('elevenlabs-music', 'audio', 'music_v2_5', 'music', { lyrics: {} }, true);
  assert.ok(eleven.includes('歌词单独放 options.lyrics，曲风留在 prompt。'));
  assert.ok(eleven.includes(GENERATOR_NOTES['elevenlabs-music']));

  const doubao = mediaPromptProfile('doubao-music', 'audio', 'doubao-music-2', 'music', { lyrics: {} }, true);
  assert.ok(doubao.includes('歌词单独放 options.lyrics，曲风留在 prompt。'));
  assert.ok(doubao.includes('纯音乐写配器、律动与段落起伏，避免歌词。'));

  const both = mediaPromptProfile('minimax-music', 'audio', 'music-2.6', 'music', { lyrics: {}, negativePrompt: {} }, true);
  assert.ok(both.includes('歌词单独放 options.lyrics，可用 [Verse]、[Chorus] 组织段落。'));
  assert.ok(both.includes('需排除的具体元素放在 options.negativePrompt。'));
  assert.ok(both.indexOf('options.lyrics') < both.indexOf('options.negativePrompt'));
  assert.ok(both.startsWith(MUSIC_BASE + ' ' + GENERATOR_NOTES['minimax-music']));

  // Without the delegated options no lyrics / negative guidance appears.
  assert.equal(lyrics.includes('options.negativePrompt'), false);
  assert.equal(minimax.includes('options.lyrics'), false);
});

test('mediaPromptProfile applies model-specific note replacements and appendices', () => {
  // elevenlabs-sound-effects: v2 has a dedicated note, v3 keeps the generic one.
  const sfxV2 = mediaPromptProfile('elevenlabs-sound-effects', 'audio', 'eleven_text_to_sound_v2', 'sound-effects', {}, true);
  assert.equal(sfxV2, EFFECTS_BASE + ' 每次描述一个清晰的音效，避免一条提示词要求多层复杂声场。');
  assert.ok(!sfxV2.includes(GENERATOR_NOTES['elevenlabs-sound-effects']));
  const sfxV3 = mediaPromptProfile('elevenlabs-sound-effects', 'audio', 'eleven_text_to_sound_v3', 'sound-effects', {}, true);
  assert.equal(sfxV3, EFFECTS_BASE + ' ' + GENERATOR_NOTES['elevenlabs-sound-effects']);

  // zhipu-video: Vidu Q1 replaces CogVideoX note; other models keep CogVideoX.
  const vidu = mediaPromptProfile('zhipu-video', 'video', 'viduq1-text', undefined, {}, true);
  assert.equal(vidu, VIDEO_BASE + ' Vidu Q1 先描述主体、背景与镜头角度，再写主体怎样移动。用清晰的画面和风格词。');
  assert.ok(!vidu.includes('CogVideoX'));
  const cog = mediaPromptProfile('zhipu-video', 'video', 'cogvideox-4', undefined, {}, true);
  assert.equal(cog, VIDEO_BASE + ' ' + GENERATOR_NOTES['zhipu-video']);

  // kling: kling-4.0 and kling-2.6 append extra guidance; other versions do not.
  const kling4 = mediaPromptProfile('kling', 'video', 'kling-4.0', undefined, {}, true);
  assert.equal(kling4, VIDEO_BASE + ' ' + GENERATOR_NOTES.kling + '有多镜头时写清时间顺序与转场。指定语言的对白用该语言放在引号内。');
  assert.ok(kling4.includes('多镜头'));
  const kling26 = mediaPromptProfile('kling', 'video', 'kling-2.6', undefined, {}, true);
  assert.equal(kling26, VIDEO_BASE + ' ' + GENERATOR_NOTES.kling + '需要声音时把对白、环境音和动作对应，台词加引号。');
  assert.ok(kling26.includes('台词加引号'));
  const klingOther = mediaPromptProfile('kling', 'video', 'kling-v1', undefined, {}, true);
  assert.equal(klingOther, VIDEO_BASE + ' ' + GENERATOR_NOTES.kling);
  assert.ok(!klingOther.includes('多镜头'));
  assert.ok(!klingOther.includes('台词加引号'));

  // seedance-ark: only the doubao-seedance-2-5-* family gets the multi-shot appendix.
  const seedance25 = mediaPromptProfile('seedance-ark', 'video', 'doubao-seedance-2-5-pro', undefined, {}, true);
  assert.equal(seedance25, VIDEO_BASE + ' ' + GENERATOR_NOTES['seedance-ark'] + '复杂镜头分段写清各段的时间、构图变化与声音。');
  assert.ok(seedance25.includes('复杂镜头分段'));
  const seedance20 = mediaPromptProfile('seedance-ark', 'video', 'doubao-seedance-2-0', undefined, {}, true);
  assert.equal(seedance20, VIDEO_BASE + ' ' + GENERATOR_NOTES['seedance-ark']);
  assert.ok(!seedance20.includes('复杂镜头分段'));

  // doubao-music: bgm model replaces the song-oriented note with an instrumental note.
  const bgm = mediaPromptProfile('doubao-music', 'audio', 'doubao-music-bgm', 'music', {}, true);
  assert.equal(bgm, MUSIC_BASE + ' 纯音乐写用途、配器、律动和段落起伏，避免歌词和人声描述。');
  assert.ok(!bgm.includes(GENERATOR_NOTES['doubao-music']));
  const song = mediaPromptProfile('doubao-music', 'audio', 'doubao-music-2', 'music', {}, true);
  assert.equal(song, MUSIC_BASE + ' ' + GENERATOR_NOTES['doubao-music']);

  for (const text of [sfxV2, sfxV3, vidu, cog, kling4, kling26, klingOther, seedance25, seedance20, bgm, song]) {
    assertNoLegacy(text);
    assert.equal(text.includes('  '), false);
  }
});

test('speech profile for elevenlabs and siliconflow controls inline tags', () => {
  const transcript = 'prompt 只放实际要说的话。用户给出的明确台词直接当逐字稿，原样保留用词、语言、标点和分段。';
  const draftOn = '用户只给了主题或大意并请你写稿时，用目标语言写适合开口说的短句，贴合场景和受众，避免套话，保留姓名、数字和事实。';
  const draftOff = '仅在用户要求代写且没给出台词时起草。';

  const on = mediaPromptProfile('elevenlabs', 'audio', 'eleven_v3', 'speech', {}, true);
  assert.ok(on.startsWith(transcript));
  assert.ok(on.includes(draftOn));
  assert.ok(on.includes('短方括号标签'));
  assert.ok(on.includes('[excited]、[whispers]'));
  assert.ok(on.includes('台词本身原样保留'));
  assert.ok(!on.includes('options.'));

  const off = mediaPromptProfile('elevenlabs', 'audio', 'eleven_v3', 'speech', {}, false);
  assert.ok(off.startsWith(transcript));
  assert.ok(off.includes(draftOff));
  assert.ok(!off.includes(draftOn));
  assert.ok(!off.includes('短方括号标签'));
  assert.ok(!off.includes('[excited]'));

  // Unrecognized model: delivery stays at none unless explicitly selected.
  const unknown = mediaPromptProfile('elevenlabs', 'audio', 'eleven_monolingual_v1', 'speech', {}, true);
  assert.ok(unknown.startsWith(transcript));
  assert.ok(unknown.includes(draftOn));
  assert.ok(!unknown.includes('短方括号标签'));

  const forced = mediaPromptProfile('elevenlabs', 'audio', 'eleven_monolingual_v1', 'speech', {}, true, { mode: 'tags', modes: ['none', 'tags'] });
  assert.ok(forced.includes('短方括号标签'));

  const none = mediaPromptProfile('elevenlabs', 'audio', 'eleven_v3', 'speech', {}, true, { mode: 'none', modes: ['none', 'tags'] });
  assert.ok(!none.includes('短方括号标签'));

  // elevenlabs has no independent option, so a style option delegation adds nothing.
  const withStyle = mediaPromptProfile('elevenlabs', 'audio', 'eleven_v3', 'speech', { style: {} }, true);
  assert.ok(!withStyle.includes('options.style'));
  assert.ok(withStyle.includes('[excited]'));

  const cosy = mediaPromptProfile('siliconflow-speech', 'audio', 'FunAudioLLM/CosyVoice2-0.5B', 'speech', {}, true);
  assert.ok(cosy.includes('按「简短指令 <|endofprompt|>原台词」传入 prompt'));
  assert.ok(cosy.includes('[laughter] 或 [breath]'));
  assert.ok(!cosy.includes('options.'));

  const cosyOff = mediaPromptProfile('siliconflow-speech', 'audio', 'FunAudioLLM/CosyVoice2-0.5B', 'speech', {}, false);
  assert.ok(cosyOff.includes(draftOff));
  assert.ok(!cosyOff.includes('[laughter]'));
  assert.ok(!cosyOff.includes('<|endofprompt|>'));

  const cosyUnknown = mediaPromptProfile('siliconflow-speech', 'audio', 'some-other-model', 'speech', {}, true);
  assert.ok(!cosyUnknown.includes('[laughter]'));
});

test('speech profile for google, openai-compatible, doubao and tencent options', () => {
  // Google: independent option is options.style, inline markers enabled only when optimizing.
  const google = mediaPromptProfile('google-speech', 'audio', 'gemini-3.8-flash-tts', 'speech', { style: {} }, true);
  assert.ok(google.includes('需要控制表演时才填写独立参数。整段语气、情绪和节奏写进 options.style，例如「语速偏慢，带一点惊喜」。'));
  assert.ok(google.includes('<short pause> 或 <sigh>'));
  assert.ok(google.includes('仅按用户要求或场景确实需要时使用该模型的控制标记。'));

  const googleNoStyle = mediaPromptProfile('google-speech', 'audio', 'gemini-3.8-flash-tts', 'speech', {}, true);
  assert.ok(!googleNoStyle.includes('options.style'));
  assert.ok(googleNoStyle.includes('<short pause>'));

  const googleOff = mediaPromptProfile('google-speech', 'audio', 'gemini-3.8-flash-tts', 'speech', { style: {} }, false);
  assert.ok(googleOff.includes('只有用户明确要求语气、情绪或说话方式时才填写独立参数，否则留空。整段语气、情绪和节奏写进 options.style'));
  assert.ok(!googleOff.includes('<short pause>'));
  assert.ok(!googleOff.includes('<sigh>'));

  const googleUnknown = mediaPromptProfile('google-speech', 'audio', 'gemini-2.0-flash-preview-tts', 'speech', { style: {} }, true);
  assert.ok(!googleUnknown.includes('options.style'));
  assert.ok(!googleUnknown.includes('<short pause>'));

  // OpenAI-compatible: manual rule with gpt-4o-mini-tts pattern (case-insensitive).
  const oai = mediaPromptProfile('openai-compatible-speech', 'audio', 'gpt-4o-mini-tts', 'speech', { instructions: {} }, true);
  assert.ok(oai.includes('需要控制表演时才填写独立参数。需要指定口音、语气、节奏或情绪变化时，写进 options.instructions。'));
  assert.ok(!oai.includes('<short pause>'));
  const oaiNoOption = mediaPromptProfile('openai-compatible-speech', 'audio', 'gpt-4o-mini-tts', 'speech', {}, true);
  assert.ok(!oaiNoOption.includes('options.instructions'));
  const oaiUpper = mediaPromptProfile('openai-compatible-speech', 'audio', 'GPT-4O-MINI-TTS', 'speech', { instructions: {} }, true);
  assert.ok(oaiUpper.includes('options.instructions'));
  const oaiOther = mediaPromptProfile('openai-compatible-speech', 'audio', 'tts-1', 'speech', { instructions: {} }, true);
  assert.ok(!oaiOther.includes('options.instructions'));
  const oaiForced = mediaPromptProfile('openai-compatible-speech', 'audio', 'tts-1', 'speech', { instructions: {} }, true,
    { mode: 'instructions', modes: ['none', 'instructions', 'voices'], option: 'instructions' });
  assert.ok(oaiForced.includes('options.instructions'));

  // Doubao: recognized seed-tts-2.0 uses voices mode; voice restriction needs option or inline.
  const doubao = mediaPromptProfile('doubao-tts-v3', 'audio', 'seed-tts-2.0', 'speech', { style: {} }, true);
  assert.ok(doubao.includes('本语气规则只适用于这些音色 ID：zh_female_vv_uranus_bigtts、zh_female_xiaohe_uranus_bigtts。'));
  assert.ok(doubao.includes('将所需情绪、语气和节奏写进 options.style。'));
  const doubaoNoOption = mediaPromptProfile('doubao-tts-v3', 'audio', 'seed-tts-2.0', 'speech', {}, true);
  assert.ok(!doubaoNoOption.includes('只适用于这些音色 ID'));
  assert.ok(!doubaoNoOption.includes('options.style'));
  const doubaoOff = mediaPromptProfile('doubao-tts-v3', 'audio', 'seed-tts-2.0', 'speech', { style: {} }, false);
  assert.ok(doubaoOff.includes('只有用户明确要求语气、情绪或说话方式时才填写独立参数，否则留空。将所需情绪、语气和节奏写进 options.style。'));
  assert.ok(doubaoOff.includes('本语气规则只适用于这些音色 ID：zh_female_vv_uranus_bigtts、zh_female_xiaohe_uranus_bigtts。'));
  const doubaoUnknown = mediaPromptProfile('doubao-tts-v3', 'audio', 'seed-tts-1.0', 'speech', { style: {} }, true);
  assert.ok(!doubaoUnknown.includes('options.style'));
  assert.ok(!doubaoUnknown.includes('只适用于这些音色 ID'));
  const doubaoForced = mediaPromptProfile('doubao-tts-v3', 'audio', 'seed-tts-1.0', 'speech', { style: {} }, true,
    { mode: 'voices', modes: ['none', 'voices'], option: 'style', voices: ['zh_female_vv_uranus_bigtts'] });
  assert.ok(doubaoForced.includes('本语气规则只适用于这些音色 ID：zh_female_vv_uranus_bigtts。'));
  assert.ok(doubaoForced.includes('options.style'));

  // Tencent: recognized TextToVoice uses emotion mode and a fixed voice.
  const tencent = mediaPromptProfile('tencent-tts', 'audio', 'TextToVoice', 'speech', { emotion: {} }, true);
  assert.ok(tencent.includes('本语气规则只适用于这些音色 ID：601008。'));
  assert.ok(tencent.includes('从 options.emotion 选择整段情绪。'));
  const tencentNoOption = mediaPromptProfile('tencent-tts', 'audio', 'TextToVoice', 'speech', {}, true);
  assert.ok(!tencentNoOption.includes('只适用于这些音色 ID'));
  assert.ok(!tencentNoOption.includes('options.emotion'));
  const tencentUnknown = mediaPromptProfile('tencent-tts', 'audio', 'OtherVoice', 'speech', { emotion: {} }, true);
  assert.ok(!tencentUnknown.includes('options.emotion'));
  assert.ok(!tencentUnknown.includes('只适用于这些音色 ID'));

  for (const text of [google, googleNoStyle, googleOff, googleUnknown, oai, oaiNoOption, oaiUpper, oaiOther, oaiForced, doubao, doubaoNoOption, doubaoOff, doubaoUnknown, doubaoForced, tencent, tencentNoOption, tencentUnknown]) {
    assertNoLegacy(text);
  }
});

test('speech profile for minimax covers emotion option and pause/laugh markers', () => {
  for (const model of MINIMAX_EMOTION_MODELS) {
    const text = mediaPromptProfile('minimax-speech', 'audio', model, 'speech', { emotion: {} }, true);
    assert.ok(text.includes('prompt 只放实际要说的话'));
    assert.ok(text.includes('需要控制表演时才填写独立参数。整段情绪从 options.emotion 的可选值中选择。'));
    assert.ok(text.includes('仅按用户要求或场景确实需要时使用该模型的控制标记。用户要求只提交原文时省略标记。'));
    assert.ok(text.includes('<#0.5#>（停半秒）或 (laughs)'));
  }

  // Without the delegated emotion option only the inline markers remain.
  const noOption = mediaPromptProfile('minimax-speech', 'audio', 'speech-2.8-hd', 'speech', {}, true);
  assert.ok(!noOption.includes('options.emotion'));
  assert.ok(noOption.includes('<#0.5#>（停半秒）或 (laughs)'));

  // Optimization off: direction stays but only for explicit user requests; inline markers are dropped.
  const off = mediaPromptProfile('minimax-speech', 'audio', 'speech-2.8-hd', 'speech', { emotion: {} }, false);
  assert.ok(off.includes('仅在用户要求代写且没给出台词时起草。'));
  assert.ok(off.includes('只有用户明确要求语气、情绪或说话方式时才填写独立参数，否则留空。整段情绪从 options.emotion 的可选值中选择。'));
  assert.ok(!off.includes('(laughs)'));
  assert.ok(!off.includes('<#0.5#>'));
  assert.ok(!off.includes('控制标记'));

  // Older model: delivery defaults to none, so neither option guidance nor markers appear.
  const old = mediaPromptProfile('minimax-speech', 'audio', 'speech-02-hd', 'speech', { emotion: {} }, true);
  assert.ok(!old.includes('options.emotion'));
  assert.ok(!old.includes('(laughs)'));
  assert.ok(!old.includes('<#0.5#>'));
  assert.ok(old.includes('prompt 只放实际要说的话'));

  // An explicit selectedDelivery re-enables the mode for an older model.
  const forced = mediaPromptProfile('minimax-speech', 'audio', 'speech-02-hd', 'speech', { emotion: {} }, true,
    { mode: 'emotion', modes: ['none', 'emotion', 'voices'], option: 'emotion' });
  assert.ok(forced.includes('options.emotion'));
  assert.ok(forced.includes('<#0.5#>'));
  assert.ok(forced.includes('(laughs)'));

  // Missing auto argument is treated like an empty option set.
  assert.doesNotThrow(() => mediaPromptProfile('minimax-speech', 'audio', 'speech-2.8-hd', 'speech', undefined, true));
  const noAuto = mediaPromptProfile('minimax-speech', 'audio', 'speech-2.8-hd', 'speech', undefined, true);
  assert.ok(!noAuto.includes('options.emotion'));
  assert.ok(noAuto.includes('(laughs)'));

  // Unknown generator: only the transcript and draft sentences.
  const unknown = mediaPromptProfile('mystery-tts', 'audio', 'm', 'speech', { emotion: {} }, true);
  assert.ok(unknown.includes('prompt 只放实际要说的话'));
  assert.ok(unknown.includes('用户只给了主题或大意并请你写稿时'));
  assert.ok(!unknown.includes('options.emotion'));
  assert.ok(!unknown.includes('控制标记'));
  assertNoLegacy(unknown);
});

test('speechDeliverySpec exposes direction metadata only', () => {
  assert.equal(speechDeliverySpec('unknown'), undefined);
  assert.equal(speechDeliverySpec(''), undefined);
  assert.equal(speechDeliverySpec(undefined), undefined);
  assert.equal(speechDeliverySpec('toString'), undefined);

  assert.deepEqual(speechDeliverySpec('elevenlabs'), {
    mode: 'tags',
    models: ['eleven_v4', 'eleven_v4_turbo', 'eleven_v3']
  });
  assert.deepEqual(speechDeliverySpec('siliconflow-speech'), {
    mode: 'separated',
    models: ['FunAudioLLM/CosyVoice2-0.5B']
  });
  assert.deepEqual(speechDeliverySpec('google-speech'), {
    mode: 'instructions',
    models: ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'],
    option: 'style'
  });
  const openai = speechDeliverySpec('openai-compatible-speech');
  assert.equal(openai.mode, 'instructions');
  assert.equal(openai.manual, true);
  assert.equal(openai.option, 'instructions');
  assert.equal(typeof openai.pattern, 'string');
  assert.equal('models' in openai, false);
  const pattern = new RegExp(openai.pattern, 'i');
  assert.equal(pattern.test('gpt-4o-mini-tts'), true);
  assert.equal(pattern.test('GPT-4O-MINI-TTS'), true);
  assert.equal(pattern.test('my-gpt-4o-mini-tts'), true);
  assert.equal(pattern.test('gpt-4o-mini-tts-hd'), true);
  assert.equal(pattern.test('gpt-4o-mini-ttsx'), false);

  assert.deepEqual(speechDeliverySpec('minimax-speech'), {
    mode: 'emotion',
    models: ['speech-2.8-hd', 'speech-2.8-turbo'],
    option: 'emotion'
  });
  assert.deepEqual(speechDeliverySpec('doubao-tts-v3'), {
    mode: 'instructions',
    models: ['seed-tts-2.0'],
    voices: ['zh_female_vv_uranus_bigtts', 'zh_female_xiaohe_uranus_bigtts'],
    option: 'style'
  });
  assert.deepEqual(speechDeliverySpec('tencent-tts'), {
    mode: 'emotion',
    models: ['TextToVoice'],
    voices: ['601008'],
    option: 'emotion'
  });

  for (const generator of ['elevenlabs', 'siliconflow-speech', 'google-speech', 'openai-compatible-speech', 'minimax-speech', 'doubao-tts-v3', 'tencent-tts']) {
    const spec = speechDeliverySpec(generator);
    assert.equal('inline' in spec, false);
    assert.equal('direction' in spec, false);
  }

  // Returned arrays are defensively copied.
  const spec = speechDeliverySpec('elevenlabs');
  spec.models.push('mutated');
  assert.equal(speechDeliverySpec('elevenlabs').models.includes('mutated'), false);
  assert.equal(MINIMAX_EMOTION_MODELS.includes('mutated'), false);
});

test('speechDeliveryForSettings toggles delegated auto fields and hides delivery options', () => {
  const optionSpec = {
    emotion: { type: 'string', choices: ['happy', 'sad'], picker: false },
    voice: { type: 'string', voice: true, default: 'v1', labels: { v1: 'V1', v2: 'V2' } }
  };
  const delivery = { mode: 'emotion', modes: ['none', 'emotion', 'voices'], option: 'emotion' };

  // No explicit option and auto field absent: expose the option spec automatically.
  const exposed = speechDeliveryForSettings(delivery, { autoSpec: {}, options: {}, optionSpec, hiddenParams: new Set() });
  assert.strictEqual(exposed.delivery, delivery);
  assert.equal(exposed.autoSpec.emotion, optionSpec.emotion);
  assert.deepEqual(exposed.autoSpec, { emotion: optionSpec.emotion });

  // The user set the option explicitly: do not auto-expose it.
  const explicit = speechDeliveryForSettings(delivery, { autoSpec: {}, options: { emotion: 'happy' }, optionSpec, hiddenParams: new Set() });
  assert.strictEqual(explicit.delivery, delivery);
  assert.deepEqual(explicit.autoSpec, {});

  // Already delegated: leave autoSpec untouched.
  const autoSpec = { emotion: optionSpec.emotion };
  const delegated = speechDeliveryForSettings(delivery, { autoSpec, options: {}, optionSpec, hiddenParams: new Set() });
  assert.equal(delegated.autoSpec, autoSpec);
  assert.strictEqual(delegated.delivery, delivery);

  // Delegated but the protocol no longer has that option: drop it from a copy.
  const staleAuto = { emotion: optionSpec.emotion, other: { type: 'string' } };
  const dropped = speechDeliveryForSettings(delivery, { autoSpec: staleAuto, options: {}, optionSpec: {}, hiddenParams: new Set() });
  assert.equal('emotion' in dropped.autoSpec, false);
  assert.equal(dropped.autoSpec.other, staleAuto.other);
  assert.equal(staleAuto.emotion, optionSpec.emotion); // original untouched
  assert.strictEqual(dropped.delivery, delivery);

  // Hidden delivery option forces mode none; it is not auto-exposed.
  const hidden = speechDeliveryForSettings(delivery, { autoSpec: {}, options: {}, optionSpec, hiddenParams: new Set(['emotion']) });
  assert.equal(hidden.delivery.mode, 'none');
  assert.notStrictEqual(hidden.delivery, delivery);
  assert.deepEqual(hidden.autoSpec, {});
  assert.equal(delivery.mode, 'emotion'); // original untouched

  // Hidden + delegated: the stale auto field is removed.
  const hiddenDelegated = speechDeliveryForSettings(delivery, { autoSpec: { emotion: optionSpec.emotion }, options: {}, optionSpec, hiddenParams: new Set(['emotion']) });
  assert.equal(hiddenDelegated.delivery.mode, 'none');
  assert.deepEqual(hiddenDelegated.autoSpec, {});

  // hiddenParams as array is accepted too.
  const hiddenArray = speechDeliveryForSettings(delivery, { autoSpec: {}, options: {}, optionSpec, hiddenParams: ['emotion'] });
  assert.equal(hiddenArray.delivery.mode, 'none');

  // Delivery without an option key is passed through.
  const noOption = { mode: 'tags', modes: ['none', 'tags'] };
  const passthrough = speechDeliveryForSettings(noOption, { autoSpec: {}, options: {}, optionSpec, hiddenParams: new Set() });
  assert.strictEqual(passthrough.delivery, noOption);
  assert.deepEqual(passthrough.autoSpec, {});

  // Missing delivery / missing context fields do not throw.
  assert.deepEqual(speechDeliveryForSettings(undefined, { autoSpec: {}, options: {}, optionSpec: {}, hiddenParams: new Set() }), { delivery: undefined, autoSpec: {} });
  const defaults = speechDeliveryForSettings(delivery);
  assert.strictEqual(defaults.delivery, delivery);
  assert.deepEqual(defaults.autoSpec, {});
});

test('speechDeliveryForSettings filters voices against model choices', () => {
  const labelVoice = { type: 'string', voice: true, default: 'v1', labels: { v1: 'One', v2: 'Two', v3: 'Three' } };
  const baseOptionSpec = { style: { type: 'string' }, voice: labelVoice };

  // autoSpec.voice truthy -> voice IDs come from the spec labels/default plus values; no style delegation when options.style set.
  const delivery = { mode: 'voices', modes: ['none', 'voices'], option: 'style', voices: ['v1', 'v2'] };
  const autoSpec = { voice: labelVoice };
  const options = { voice: 'v2', style: 'whisper', emotion: 'x' };
  const out = speechDeliveryForSettings(delivery, { autoSpec, options, optionSpec: baseOptionSpec, hiddenParams: new Set() });
  assert.equal(out.autoSpec, autoSpec);
  assert.equal(out.delivery.mode, 'voices');
  assert.deepEqual(out.delivery.voices, ['v1', 'v2']);

  // voices not present in the spec are dropped.
  const filtered = speechDeliveryForSettings(
    { mode: 'voices', modes: ['none', 'voices'], option: 'style', voices: ['v1', 'v9'] },
    { autoSpec, options: { voice: 'v1', style: 'x' }, optionSpec: baseOptionSpec, hiddenParams: new Set() }
  );
  assert.deepEqual(filtered.delivery.voices, ['v1']);
  assert.equal(filtered.delivery.mode, 'voices');

  // All voices filtered out -> mode none, without mutating the original delivery.
  const original = { mode: 'voices', modes: ['none', 'voices'], option: 'style', voices: ['v9'] };
  const emptied = speechDeliveryForSettings(original, {
    autoSpec: { voice: labelVoice },
    options: { voice: 'v1', style: 'x' },
    optionSpec: baseOptionSpec,
    hiddenParams: new Set()
  });
  assert.equal(emptied.delivery.mode, 'none');
  assert.deepEqual(emptied.delivery.voices, ['v9']);
  assert.equal(original.mode, 'voices');

  // options.voice is absent and autoSpec.voice is absent -> optionSpec.voice.default is the only choice.
  const defaultChoice = speechDeliveryForSettings(
    { mode: 'voices', modes: ['none', 'voices'], option: 'style', voices: ['v1', 'v2'] },
    { autoSpec: {}, options: { style: 'x' }, optionSpec: baseOptionSpec, hiddenParams: new Set() }
  );
  assert.deepEqual(defaultChoice.delivery.voices, ['v1']);
  assert.equal(defaultChoice.delivery.mode, 'voices');

  // Explicit options.voice without autoSpec.voice picks only that voice from the delivery list.
  const picked = speechDeliveryForSettings(
    { mode: 'voices', modes: ['none', 'voices'], option: 'style', voices: ['v1', 'v2'] },
    { autoSpec: {}, options: { voice: 'v2', style: 'x' }, optionSpec: baseOptionSpec, hiddenParams: new Set() }
  );
  assert.deepEqual(picked.delivery.voices, ['v2']);

  // A voice spec with fixed choices uses the choices list as the allow-list.
  const choiceVoice = { type: 'string', voice: true, default: 'v1', choices: ['v1', 'v2'] };
  const byChoices = speechDeliveryForSettings(
    { mode: 'voices', modes: ['none', 'voices'], option: 'style', voices: ['v1', 'v2', 'v3'] },
    { autoSpec: { voice: choiceVoice }, options: { style: 'x' }, optionSpec: { style: { type: 'string' }, voice: choiceVoice }, hiddenParams: new Set() }
  );
  assert.deepEqual(byChoices.delivery.voices, ['v1', 'v2']);

  // No voices survive when choices do not include any delivered voice.
  const noneLeft = speechDeliveryForSettings(
    { mode: 'voices', modes: ['none', 'voices'], option: 'style', voices: ['v3'] },
    { autoSpec: { voice: choiceVoice }, options: { style: 'x' }, optionSpec: { style: { type: 'string' }, voice: choiceVoice }, hiddenParams: new Set() }
  );
  assert.equal(noneLeft.delivery.mode, 'none');

  // Mapped-out choices (excludedChoices) are filtered when spec has no explicit choices array.
  const mappedVoice = { type: 'string', voice: true, default: 'v1', labels: { v1: 'One', v2: 'Two' }, excludedChoices: ['v2'] };
  const mapped = speechDeliveryForSettings(
    { mode: 'voices', modes: ['none', 'voices'], option: 'style', voices: ['v1', 'v2'] },
    { autoSpec: { voice: mappedVoice }, options: { style: 'x' }, optionSpec: { style: { type: 'string' }, voice: mappedVoice }, hiddenParams: new Set() }
  );
  assert.deepEqual(mapped.delivery.voices, ['v1']);

  // Voice restriction applies before option delegation: a surviving voice still auto-exposes style.
  const delegatedVoice = speechDeliveryForSettings(
    { mode: 'voices', modes: ['none', 'voices'], option: 'style', voices: ['v1'] },
    { autoSpec: {}, options: { voice: 'v1' }, optionSpec: baseOptionSpec, hiddenParams: new Set() }
  );
  assert.equal(delegatedVoice.autoSpec.style, baseOptionSpec.style);
  assert.equal(delegatedVoice.delivery.mode, 'voices');
});
