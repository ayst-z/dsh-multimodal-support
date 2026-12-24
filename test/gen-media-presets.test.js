import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MEDIA_KINDS,
  MEDIA_OUTPUT_LIMITS,
  VIDEO_IMAGE_MODES,
  VIDEO_IMAGE_INPUTS,
  VIDEO_IMAGE_MAX_COUNT,
  VIDEO_IMAGE_TOTAL_BYTES,
  MAX_AUDIO_REFERENCES,
  MAX_VIDEO_REFERENCES,
  MEDIA_PRESETS,
  mediaAudioType,
  mediaGeneratorId,
  mediaModelIdOf,
  mediaOptionSpec,
  mappedMediaOptionSpec,
  validMediaOption,
  mediaOptions,
  videoImageInput,
  videoImageModes,
  resolveVideoImageMode,
} from '../providers/media-presets.js';

const PRESET_IDS = [
  'elevenlabs', 'elevenlabs-music', 'elevenlabs-sound-effects', 'minimax-speech', 'minimax-music',
  'google-speech', 'openai-compatible-speech', 'openai-videos', 'runway', 'runway-seedance',
  'dashscope-video', 'dashscope-wan3', 'google-video', 'seedance-ark', 'kling', 'zhipu-video',
  'minimax-video', 'minimax-video-fast', 'bailian-tts', 'bailian-music', 'bailian-scene-audio',
  'kling-audio', 'siliconflow-speech', 'zhipu-speech', 'doubao-tts', 'doubao-tts-v3',
  'doubao-scene-audio', 'doubao-music', 'tencent-tts', 'tencent-mureka', 'tencent-vod-music',
  'tencent-vod-sfx', 'iflytek-tts', 'iflytek-long-tts', 'comfyui-audio', 'custom-audio',
  'comfyui-video', 'custom-video', 'kokoro-speech', 'gpt-sovits-speech', 'cosyvoice-speech',
  'ace-step-music', 'localai-speech', 'localai-music', 'localai-sound-effects',
  'vllm-omni-speech', 'vllm-omni-audio', 'localai-video', 'vllm-omni-video', 'sglang-video', 'mimo-tts',
];

const MIB = 1024 * 1024;

test('导出常量与上限数值与参考实现一致', () => {
  assert.deepEqual([...MEDIA_KINDS], ['audio', 'video']);
  assert.equal(MEDIA_KINDS.includes('audio'), true);
  assert.equal(MEDIA_KINDS.includes('video'), true);
  assert.equal(MEDIA_KINDS.includes('image'), false);
  assert.equal(MEDIA_OUTPUT_LIMITS.audio, 32 * MIB);
  assert.equal(MEDIA_OUTPUT_LIMITS.video, 128 * MIB);
  assert.deepEqual([...VIDEO_IMAGE_MODES], ['first_frame', 'first_last_frames', 'reference']);
  assert.deepEqual([...VIDEO_IMAGE_INPUTS], ['none', 'url', 'base64', 'data-url', 'json']);
  assert.equal(VIDEO_IMAGE_MAX_COUNT, 30);
  assert.equal(VIDEO_IMAGE_TOTAL_BYTES, 45 * MIB);
  assert.equal(MAX_AUDIO_REFERENCES, 10);
  assert.equal(MAX_VIDEO_REFERENCES, 10);
});

test('MEDIA_PRESETS 覆盖全部 51 个 preset 且结构与类型合法', () => {
  assert.equal(Object.keys(MEDIA_PRESETS).length, 51);
  assert.deepEqual(Object.keys(MEDIA_PRESETS), PRESET_IDS);
  for (const id of PRESET_IDS) {
    const preset = MEDIA_PRESETS[id];
    assert.equal(preset.id, id, id);
    assert.ok(MEDIA_KINDS.includes(preset.kind), id);
    assert.equal(typeof preset.label, 'string', id);
    assert.ok(preset.label.length > 0, id);
    assert.equal(typeof preset.baseUrl, 'string', id);
    assert.ok(Array.isArray(preset.models), id);
    assert.ok(Array.isArray(preset.catalogModels), id);
    assert.ok(preset.models.every((model) => preset.catalogModels.includes(model)), id);
    assert.ok(Array.isArray(preset.modelMatchers), id);
    assert.equal(typeof preset.options, 'object', id);
    assert.ok(preset.options !== null && !Array.isArray(preset.options), id);
    assert.ok(Array.isArray(preset.returnFormats), id);
    assert.ok(preset.returnFormats.length > 0, id);
    assert.equal(typeof preset.defaultAuth, 'object', id);
    assert.ok(Array.isArray(preset.credentials), id);
    assert.ok(preset.credentials.every((entry) => typeof entry.name === 'string' && entry.name), id);
    assert.equal(typeof preset.keyRequired, 'boolean', id);

    if (preset.kind === 'audio') {
      assert.equal(typeof preset.defaultAudioType, 'string', id);
      assert.ok(Object.hasOwn(preset.audioTypes, preset.defaultAudioType), id);
      for (const [type, generator] of Object.entries(preset.audioTypes)) {
        assert.ok(Array.isArray(generator.models), id + ' ' + type);
        assert.ok(generator.options && typeof generator.options === 'object', id + ' ' + type);
        assert.equal(typeof generator.outputId, 'string', id + ' ' + type);
        assert.ok(Array.isArray(generator.returnFormats), id + ' ' + type);
      }
      // 音频协议的 catalogModels 是各音频类型模型目录的并集。
      const union = [...new Set(Object.values(preset.audioTypes).flatMap((generator) => generator.models))];
      assert.deepEqual(preset.catalogModels, union, id);
    } else {
      assert.ok(preset.imageModes && typeof preset.imageModes === 'object', id);
      assert.ok(preset.videoReferences && typeof preset.videoReferences === 'object', id);
      assert.ok(preset.imageInputs && typeof preset.imageInputs === 'object', id);
      assert.ok(Object.hasOwn(preset, 'referenceNames'), id);
    }
  }
  assert.equal(PRESET_IDS.filter((id) => MEDIA_PRESETS[id].kind === 'audio').length, 35);
  assert.equal(PRESET_IDS.filter((id) => MEDIA_PRESETS[id].kind === 'video').length, 16);
});

test('关键 preset 字段快照：MiniMax 系列、主流协议与自定义协议', () => {
  const speech = MEDIA_PRESETS['minimax-speech'];
  assert.deepEqual(speech.models, ['speech-2.8-hd', 'speech-2.8-turbo']);
  assert.equal(speech.defaultAudioType, 'speech');
  assert.equal(speech.catalogVisible, true);
  assert.deepEqual(Object.keys(speech.audioTypes), ['speech', 'music']);
  assert.deepEqual(speech.audioTypes.music.models, ['music-3.0', 'music-2.6']);
  assert.equal(speech.audioTypes.music.generatePath, '/music_generation');
  assert.equal(speech.audioTypes.music.outputId, 'minimax-speech');
  assert.deepEqual(Object.keys(speech.audioTypes.music.options), ['lyrics', 'instrumental', 'format']);
  assert.equal(speech.audioTypes.speech.generatePath, '/t2a_v2');
  assert.equal(speech.audioTypes.speech.audioReferenceField, true);
  assert.equal(speech.options.speed.baseline, 1);
  assert.deepEqual(speech.speechDelivery, { mode: 'emotion', models: ['speech-2.8-hd', 'speech-2.8-turbo'], option: 'emotion' });

  const music = MEDIA_PRESETS['minimax-music'];
  assert.deepEqual(music.models, ['music-3.0', 'music-2.6']);
  assert.equal(music.defaultAudioType, 'music');
  assert.equal(music.catalogVisible, false);
  assert.deepEqual(music.catalogModels, ['speech-2.8-hd', 'speech-2.8-turbo', 'music-3.0', 'music-2.6']);

  const video = MEDIA_PRESETS['minimax-video'];
  assert.equal(video.label, 'MiniMax · Hailuo');
  assert.equal(video.baseUrl, 'https://api.minimax.cn');
  assert.equal(video.generatePath, '/v2/video_generation');
  assert.equal(video.defaultAuth.mode, 'bearer');
  assert.equal(video.setup, undefined);
  assert.ok(Object.hasOwn(video, 'setup'));
  assert.deepEqual(video.imageModes['MiniMax-H3'], { first_frame: 1, first_last_frames: 2, reference: 9 });
  assert.deepEqual(video.videoReferences['MiniMax-H3'], {
    maxCount: 3, imageModes: ['reference'], supportsLocal: true, assetScheme: 'mm_file',
    formats: ['mp4'], maxLocalBytes: 45 * MIB, minSeconds: 2, maxSeconds: 15, maxTotalSeconds: 15,
  });
  assert.equal(video.imageInputs['MiniMax-H3'], 'data-url');

  const fast = MEDIA_PRESETS['minimax-video-fast'];
  assert.deepEqual(fast.models, ['MiniMax-H3-Highspeed', 'MiniMax-H3-Lite', 'MiniMax-H3-Max']);
  assert.equal(fast.generatePath, '/v2/video_generation');
  assert.equal(fast.protocolId, 'minimax-video');
  for (const model of fast.models) {
    assert.deepEqual(fast.imageModes[model], { first_frame: 1, first_last_frames: 2, reference: 9 });
    assert.equal(fast.imageInputs[model], 'data-url');
  }

  const elevenlabs = MEDIA_PRESETS.elevenlabs;
  assert.equal(elevenlabs.defaultAuth.mode, 'custom');
  assert.equal(elevenlabs.defaultAuth.header, 'xi-api-key');
  assert.deepEqual(Object.keys(elevenlabs.audioTypes), ['speech', 'music', 'sound-effects']);
  for (const type of ['speech', 'music', 'sound-effects']) {
    assert.equal(elevenlabs.audioTypes[type].audioReferenceField, true);
  }
  assert.equal(elevenlabs.audioTypes.speech.generatePath, '/text-to-speech/{voice}');
  assert.equal(elevenlabs.audioTypes.music.generatePath, '/music');
  assert.equal(elevenlabs.audioTypes['sound-effects'].generatePath, '/sound-generation');

  const tencent = MEDIA_PRESETS['tencent-tts'];
  assert.deepEqual(tencent.credentials.map((entry) => entry.name), ['secretId']);
  assert.equal(tencent.credentials[0].required, true);

  const kling = MEDIA_PRESETS.kling;
  assert.deepEqual(kling.imageModes['kling-4.0'], { first_frame: 1, first_last_frames: 2, reference: 10 });
  assert.equal(kling.imageModes['kling-2.6'].reference, undefined);
  assert.equal(kling.videoReferences['kling-4.0'].maxCount, 5);
  assert.equal(kling.videoReferences['kling-2.6'].requiredImages, 1);
  assert.equal(kling.imageInputs['kling-4.0'], 'base64');
  assert.deepEqual(kling.referenceNames, { image: 'url', video: 'url' });

  assert.equal(MEDIA_PRESETS['google-video'].imageInputs['gemini-omni-1.2-flash'], 'base64');
  assert.equal(MEDIA_PRESETS['vllm-omni-video'].imageInputs['Wan-AI/Wan2.1-I2V-14B-480P-Diffusers'], 'multipart');
  assert.equal(MEDIA_PRESETS['sglang-video'].imageInputs['Wan-AI/Wan2.2-I2V-A14B-Diffusers'], 'multipart');
  assert.deepEqual(MEDIA_PRESETS['dashscope-video'].imageModes, {});

  const customVideo = MEDIA_PRESETS['custom-video'];
  assert.equal(customVideo.setup, 'request');
  assert.equal(customVideo.optionalKey, true);
  assert.equal(customVideo.keyRequired, false);
  assert.deepEqual(customVideo.options, {});
  assert.deepEqual(customVideo.modelMatchers, []);
  assert.ok(customVideo.returnFormats.includes('binary'));

  const comfyVideo = MEDIA_PRESETS['comfyui-video'];
  assert.equal(comfyVideo.setup, 'workflow');
  assert.equal(comfyVideo.generatePath, '/prompt');
  assert.equal(comfyVideo.optionalKey, true);
  assert.equal(comfyVideo.keyRequired, false);

  const customAudio = MEDIA_PRESETS['custom-audio'];
  assert.equal(customAudio.setup, 'request');
  assert.equal(customAudio.defaultAudioType, 'speech');
  assert.deepEqual(Object.keys(customAudio.audioTypes), ['speech', 'music', 'sound-effects']);
  assert.equal(customAudio.generatePath, undefined);
});

test('mediaAudioType：按模型名推断 audioType、显式校验与非音频协议', () => {
  // 非音频协议一律 undefined，即使显式传入 audioType。
  assert.equal(mediaAudioType('minimax-video', 'MiniMax-H3'), undefined);
  assert.equal(mediaAudioType('minimax-video', 'MiniMax-H3', 'speech'), undefined);
  assert.equal(mediaAudioType('custom-video', 'any', 'speech'), undefined);
  assert.equal(mediaAudioType(MEDIA_PRESETS.runway, 'gen4.5'), undefined);

  // MiniMax speech：默认 speech，音乐模型推断为 music。
  assert.equal(mediaAudioType('minimax-speech', 'speech-2.8-hd'), 'speech');
  assert.equal(mediaAudioType('minimax-speech', 'speech-2.8-turbo'), 'speech');
  assert.equal(mediaAudioType('minimax-speech', 'music-3.0'), 'music');
  assert.equal(mediaAudioType('minimax-speech', 'music-2.6'), 'music');
  assert.equal(mediaAudioType('minimax-speech', 'unknown-model'), 'speech');
  assert.equal(mediaAudioType('minimax-speech', ''), 'speech');
  assert.equal(mediaAudioType('minimax-speech', undefined), 'speech');
  // 模型名归一化后推断：大小写与分隔符不敏感。
  assert.equal(mediaAudioType('minimax-speech', 'Music-3.0'), 'music');
  assert.equal(mediaAudioType('minimax-speech', 'speech.2.8.HD'), 'speech');
  // 显式指定优先于模型推断。
  assert.equal(mediaAudioType('minimax-speech', 'music-3.0', 'speech'), 'speech');
  assert.equal(mediaAudioType('minimax-speech', 'speech-2.8-hd', 'music'), 'music');
  // 空串视为未指定，走推断；非法显式值抛错。
  assert.equal(mediaAudioType('minimax-speech', 'music-3.0', ''), 'music');
  assert.throws(() => mediaAudioType('minimax-speech', 'music-3.0', 'sound-effects'),
    /Choose an audio type supported by this protocol\./);
  assert.throws(() => mediaAudioType('minimax-speech', 'music-3.0', 42),
    /Choose an audio type supported by this protocol\./);
  assert.throws(() => mediaAudioType('minimax-speech', 'music-3.0', null),
    /Choose an audio type supported by this protocol\./);

  // MiniMax music：默认 music，但也能从语音模型推断到 speech。
  assert.equal(mediaAudioType('minimax-music', 'music-3.0'), 'music');
  assert.equal(mediaAudioType('minimax-music', 'music-2.6'), 'music');
  assert.equal(mediaAudioType('minimax-music', 'speech-2.8-hd'), 'speech');
  assert.equal(mediaAudioType('minimax-music', 'speech-2.8-turbo'), 'speech');
  assert.equal(mediaAudioType('minimax-music', 'unknown'), 'music');
  assert.equal(mediaAudioType('minimax-music', 'music-3.0', 'speech'), 'speech');

  // 其他主流协议。
  assert.equal(mediaAudioType('elevenlabs', 'eleven_v4'), 'speech');
  assert.equal(mediaAudioType('elevenlabs', 'music_v2_5'), 'music');
  assert.equal(mediaAudioType('elevenlabs', 'eleven_text_to_sound_v3'), 'sound-effects');
  assert.equal(mediaAudioType('elevenlabs-music', 'eleven_v4'), 'speech');
  assert.equal(mediaAudioType('elevenlabs-music', 'music_v2'), 'music');
  assert.equal(mediaAudioType('elevenlabs-sound-effects', 'eleven_text_to_sound_v2'), 'sound-effects');
  assert.equal(mediaAudioType('doubao-tts-v3', 'seed-tts-2.0'), 'speech');
  assert.equal(mediaAudioType('doubao-tts-v3', 'seed-audio-1.0'), 'sound-effects');
  assert.equal(mediaAudioType('doubao-tts-v3', 'seed-tts-2.0', 'sound-effects'), 'sound-effects');
  assert.equal(mediaAudioType('bailian-music', 'fun-music-v1'), 'music');
  assert.equal(mediaAudioType('bailian-music', 'qwen-audio-3.1-tts-next'), 'sound-effects');
  assert.equal(mediaAudioType('tencent-vod-music', 'MiniMaxMusic'), 'music');
  assert.equal(mediaAudioType('tencent-vod-music', 'Kling'), 'sound-effects');
  assert.equal(mediaAudioType('tencent-vod-sfx', 'Kling'), 'sound-effects');
  assert.equal(mediaAudioType('kling-audio', 'kling-text-to-audio'), 'sound-effects');
  assert.equal(mediaAudioType('iflytek-long-tts', 'long-text-tts'), 'speech');
  assert.equal(mediaAudioType('ace-step-music', 'ace-step-v1'), 'music');
  assert.equal(mediaAudioType('openai-compatible-speech', 'tts-1'), 'speech');
  assert.equal(mediaAudioType('comfyui-audio', 'anything', 'music'), 'music');
  assert.equal(mediaAudioType('custom-audio', 'anything'), 'speech');
  assert.equal(mediaAudioType('custom-audio', 'anything', 'sound-effects'), 'sound-effects');
  // 接受 preset 对象。
  assert.equal(mediaAudioType(MEDIA_PRESETS['minimax-speech'], 'music-3.0'), 'music');
  assert.throws(() => mediaAudioType('no-such-protocol', 'x'), /Unknown media preset/);
});

test('mediaGeneratorId：音频类型到生成器 id 的映射与默认回落', () => {
  assert.equal(mediaGeneratorId('minimax-speech', undefined), 'minimax-speech');
  assert.equal(mediaGeneratorId('minimax-speech', ''), 'minimax-speech');
  assert.equal(mediaGeneratorId('minimax-speech', 'speech'), 'minimax-speech');
  assert.equal(mediaGeneratorId('minimax-speech', 'music'), 'minimax-music');
  assert.equal(mediaGeneratorId('minimax-music', 'speech'), 'minimax-speech');
  assert.equal(mediaGeneratorId('minimax-music', 'music'), 'minimax-music');
  assert.equal(mediaGeneratorId('minimax-music'), 'minimax-music');

  assert.equal(mediaGeneratorId('elevenlabs', 'speech'), 'elevenlabs');
  assert.equal(mediaGeneratorId('elevenlabs', 'music'), 'elevenlabs-music');
  assert.equal(mediaGeneratorId('elevenlabs', 'sound-effects'), 'elevenlabs-sound-effects');
  assert.equal(mediaGeneratorId('elevenlabs-music', 'speech'), 'elevenlabs');
  assert.equal(mediaGeneratorId('elevenlabs-sound-effects', 'music'), 'elevenlabs-music');

  assert.equal(mediaGeneratorId('doubao-tts-v3', 'speech'), 'doubao-tts-v3');
  assert.equal(mediaGeneratorId('doubao-tts-v3', 'sound-effects'), 'doubao-scene-audio');
  assert.equal(mediaGeneratorId('bailian-music', 'sound-effects'), 'bailian-scene-audio');
  assert.equal(mediaGeneratorId('bailian-music', 'music'), 'bailian-music');
  assert.equal(mediaGeneratorId('tencent-vod-music', 'sound-effects'), 'tencent-vod-sfx');
  assert.equal(mediaGeneratorId('tencent-vod-music', 'music'), 'tencent-vod-music');
  assert.equal(mediaGeneratorId('localai-music', 'sound-effects'), 'localai-sound-effects');
  assert.equal(mediaGeneratorId('localai-sound-effects', 'music'), 'localai-music');
  assert.equal(mediaGeneratorId('vllm-omni-audio', 'music'), 'vllm-omni-audio');
  assert.equal(mediaGeneratorId('vllm-omni-audio', 'sound-effects'), 'vllm-omni-audio');
  assert.equal(mediaGeneratorId('comfyui-audio', 'music'), 'comfyui-audio');
  assert.equal(mediaGeneratorId('custom-audio', 'sound-effects'), 'custom-audio');
  assert.equal(mediaGeneratorId('kling-audio', 'sound-effects'), 'kling-audio');
  assert.equal(mediaGeneratorId('google-speech', 'speech'), 'google-speech');

  // 视频协议没有 audioType 时原样返回；带 audioType 视为配置错误。
  assert.equal(mediaGeneratorId('minimax-video'), 'minimax-video');
  assert.equal(mediaGeneratorId('custom-video', undefined), 'custom-video');
  assert.throws(() => mediaGeneratorId('minimax-video', 'speech'), /does not support audio types/);

  // 全量一致性：每个音频协议、每个 audioType 都指向真实生成器，且模型目录/请求路径吻合。
  for (const [id, preset] of Object.entries(MEDIA_PRESETS)) {
    if (preset.kind !== 'audio') continue;
    const keys = Object.keys(preset.audioTypes);
    // 默认类型 = 第一个映射回自身的 audioType。
    assert.equal(preset.defaultAudioType, keys.find((type) => mediaGeneratorId(id, type) === id), id);
    for (const type of keys) {
      const generatorId = mediaGeneratorId(id, type);
      const generator = MEDIA_PRESETS[generatorId];
      assert.ok(generator, id + ' → ' + type + ' → ' + generatorId);
      assert.equal(generator.kind, 'audio', id + ' → ' + generatorId);
      assert.deepEqual(preset.audioTypes[type].models, generator.models, id + ' ' + type);
      assert.equal(preset.audioTypes[type].generatePath, generator.generatePath, id + ' ' + type);
    }
  }
});

test('mediaModelIdOf：精确目录、matcher 归一化、weight/supported 消歧', () => {
  // 精确匹配 catalogModels，并去除首尾空白。
  assert.equal(mediaModelIdOf('minimax-video', 'MiniMax-H3'), 'MiniMax-H3');
  assert.equal(mediaModelIdOf('minimax-video', '  MiniMax-H3  '), 'MiniMax-H3');
  assert.equal(mediaModelIdOf('minimax-speech', 'speech-2.8-hd'), 'speech-2.8-hd');
  assert.equal(mediaModelIdOf('minimax-speech', 'music-3.0'), 'music-3.0');
  assert.equal(mediaModelIdOf('minimax-music', 'speech-2.8-turbo'), 'speech-2.8-turbo');
  // preset 对象与 id 等价。
  assert.equal(mediaModelIdOf(MEDIA_PRESETS['minimax-video'], 'MiniMax-H3'), 'MiniMax-H3');

  // 大小写与分隔符归一化。
  assert.equal(mediaModelIdOf('minimax-video', 'minimax-h3'), 'MiniMax-H3');
  assert.equal(mediaModelIdOf('minimax-video', 'MINIMAX.H3'), 'MiniMax-H3');
  assert.equal(mediaModelIdOf('minimax-speech', 'Speech-2.8-HD'), 'speech-2.8-hd');
  assert.equal(mediaModelIdOf('minimax-music', 'MUSIC_3_0'), 'music-3.0');
  assert.equal(mediaModelIdOf('kling', 'Kling-4.0'), 'kling-4.0');
  // 允许前缀命名空间，按标识符边界匹配。
  assert.equal(mediaModelIdOf('minimax-video', 'provider/MiniMax-H3'), 'MiniMax-H3');
  assert.equal(mediaModelIdOf('minimax-video-fast', 'vendor/MiniMax-H3-Lite'), 'MiniMax-H3-Lite');

  // 不在目录但命中 unsupported 兄弟模型：返回 undefined，避免把兄弟能力错配给当前预设。
  assert.equal(mediaModelIdOf('minimax-video', 'MiniMax-H3-Highspeed'), undefined);
  assert.equal(mediaModelIdOf('minimax-video', 'MiniMax-H3-Lite'), undefined);
  assert.equal(mediaModelIdOf('minimax-video', 'MiniMax-H3-Max'), undefined);
  assert.equal(mediaModelIdOf('minimax-video-fast', 'MiniMax-H3'), undefined);

  // fast 预设目录内包含高速/轻量/满血模型；最高 weight 命中 supported 规则。
  assert.equal(mediaModelIdOf('minimax-video-fast', 'MiniMax-H3-Highspeed'), 'MiniMax-H3-Highspeed');
  assert.equal(mediaModelIdOf('minimax-video-fast', 'minimax.h3.highspeed'), 'MiniMax-H3-Highspeed');
  assert.equal(mediaModelIdOf('minimax-video-fast', 'MiniMax-H3-Max'), 'MiniMax-H3-Max');
  assert.equal(mediaModelIdOf('minimax-video-fast', 'vendor-MiniMax-H3-Max'), 'MiniMax-H3-Max');

  // 边界：不能把 gen4.5 错配到 gen4.50 之类的更长 token。
  assert.equal(mediaModelIdOf('runway', 'gen4.5'), 'gen4.5');
  assert.equal(mediaModelIdOf('runway', 'gen4.50'), undefined);

  assert.equal(mediaModelIdOf('minimax-video', 'totally-unknown'), undefined);
  assert.equal(mediaModelIdOf('minimax-video', ''), undefined);
  assert.equal(mediaModelIdOf('minimax-video', undefined), undefined);
  assert.equal(mediaModelIdOf('minimax-video', null), undefined);
  assert.equal(mediaModelIdOf('no-such-protocol', 'MiniMax-H3'), undefined);
  assert.equal(mediaModelIdOf(undefined, 'MiniMax-H3'), undefined);
  assert.equal(mediaModelIdOf('minimax-video', 'toString'), undefined);
});

test('mediaOptionSpec：按 audioType 选子表、合并模型覆盖并剔除 null', () => {
  // 基础 spec 形状为 { [optionName]: fieldSpec }。
  const speechSpec = mediaOptionSpec('minimax-speech', 'speech-2.8-hd', 'speech');
  assert.deepEqual(Object.keys(speechSpec), ['voice', 'format', 'speed', 'emotion']);
  assert.equal(speechSpec.voice.type, 'string');
  assert.equal(speechSpec.voice.voice, true);
  assert.deepEqual(speechSpec.format.choices, ['mp3', 'wav', 'flac']);
  assert.equal(speechSpec.format.default, 'mp3');
  assert.equal(speechSpec.speed.min, 0.5);
  assert.equal(speechSpec.speed.max, 2);
  assert.deepEqual(speechSpec.emotion.choices, ['happy', 'sad', 'angry', 'fearful', 'disgusted', 'surprised', 'calm']);
  // 覆盖只作用于命中模型，基础 options 不被污染。
  assert.equal(Object.hasOwn(MEDIA_PRESETS['minimax-speech'].options, 'emotion'), false);
  assert.equal(Object.hasOwn(mediaOptionSpec('minimax-speech', 'unknown', 'speech'), 'emotion'), false);

  // audioType 子表优先于协议基础 options。
  const musicSpec = mediaOptionSpec('minimax-speech', 'music-3.0', 'music');
  assert.deepEqual(Object.keys(musicSpec), ['lyrics', 'instrumental', 'format']);
  assert.deepEqual(musicSpec.format.choices, ['mp3', 'wav']);
  assert.equal(musicSpec.instrumental.type, 'boolean');
  // 未传 / 未知 audioType 回落到协议基础 options。
  assert.deepEqual(Object.keys(mediaOptionSpec('minimax-speech', 'unknown')), ['voice', 'format', 'speed']);
  assert.deepEqual(Object.keys(mediaOptionSpec('minimax-speech', 'unknown', 'bogus')), ['voice', 'format', 'speed']);
  // 但模型覆盖只由 model 决定，未指定 audioType 时仍会命中 speech-2.8-hd 的覆盖。
  assert.deepEqual(Object.keys(mediaOptionSpec('minimax-speech', 'speech-2.8-hd')), ['voice', 'format', 'speed', 'emotion']);

  // null 覆盖会删除继承字段：fun-music-preview 去掉 gender。
  const bailianBase = mediaOptionSpec('bailian-music', 'fun-music-v1', 'music');
  assert.ok(Object.hasOwn(bailianBase, 'gender'));
  const bailianPreview = mediaOptionSpec('bailian-music', 'fun-music-preview', 'music');
  assert.equal(Object.hasOwn(bailianPreview, 'gender'), false);
  assert.deepEqual(Object.keys(bailianPreview), ['lyrics', 'instrumental', 'format']);

  // zhipu-video viduq1-text：字段增删改并存。
  const vidu = mediaOptionSpec('zhipu-video', 'viduq1-text');
  assert.deepEqual(Object.keys(vidu), ['size', 'duration', 'ratio', 'style', 'movementAmplitude']);
  assert.deepEqual(vidu.size.choices, ['1920x1080']);
  assert.equal(vidu.duration.default, 5);
  assert.deepEqual(vidu.duration.choices, [5]);
  assert.equal(vidu.ratio.default, '16:9');
  assert.deepEqual(vidu.style.choices, ['general', 'anime']);
  assert.deepEqual(vidu.movementAmplitude.choices, ['auto', 'small', 'medium', 'large']);

  // seedance：2.0 模型的 duration 上限被覆盖为 15，2.5 模型维持 30。
  const seedance25 = mediaOptionSpec('seedance-ark', 'doubao-seedance-2-5-260628');
  const seedance20 = mediaOptionSpec('seedance-ark', 'doubao-seedance-2-0-260128');
  assert.equal(seedance25.duration.max, 30);
  assert.equal(seedance25.duration.default, 5);
  assert.equal(seedance20.duration.max, 15);
  assert.equal(seedance20.duration.default, 5);
  assert.equal(seedance20.duration.min, 4);
  assert.equal(seedance20.resolution.default, '720p');

  // 无覆盖的协议返回基础 options；空 options 协议返回 {}。
  assert.deepEqual(mediaOptionSpec('kling', 'kling-4.0'), MEDIA_PRESETS.kling.options);
  assert.deepEqual(mediaOptionSpec('custom-video', 'any'), {});
  assert.deepEqual(mediaOptionSpec('custom-audio', 'any', 'music'), {});
  // 接受 preset 对象。
  assert.equal(mediaOptionSpec(MEDIA_PRESETS['minimax-speech'], 'speech-2.8-turbo', 'speech').emotion.type, 'string');
  assert.throws(() => mediaOptionSpec('no-such-protocol', 'x'), /Unknown media preset/);
});

test('mappedMediaOptionSpec：隐藏选项剔除、自定义标签注入与默认值回退', () => {
  const field = {
    label: 'Voice', type: 'string', default: 'a', choices: ['a', 'b', 'c'],
    labels: { a: 'A', b: 'B', c: 'C' }, voice: true,
  };
  const spec = { voice: field, format: { type: 'string', choices: ['mp3', 'wav'] } };

  // 没有映射时原样返回同一个 spec 对象。
  assert.equal(mappedMediaOptionSpec(spec), spec);
  assert.equal(mappedMediaOptionSpec(spec, {}), spec);
  assert.equal(mappedMediaOptionSpec(spec, undefined), spec);

  const mapped = mappedMediaOptionSpec(spec, {
    voice: [
      { value: 'a', label: 'Alpha', hidden: true },
      { value: 'b', label: 'Beta custom' },
      { value: 'x', label: '' },
      { value: 'y', label: 'Why' },
    ],
  });
  assert.deepEqual(mapped.voice.choices, ['b', 'c']);
  assert.deepEqual(mapped.voice.excludedChoices, ['a']);
  // 隐藏项 a 从 labels 移除；未映射的 c 保留；自定义标签覆盖/补充。
  assert.deepEqual(mapped.voice.labels, { b: 'Beta custom', c: 'C', x: 'x', y: 'Why' });
  // 默认值 a 被隐藏后回退到首个可用 choice。
  assert.equal(mapped.voice.default, 'b');
  assert.equal(mapped.voice.voice, true);
  assert.equal(mapped.voice.type, 'string');
  // 未出现在 mappings 的字段保持原对象。
  assert.equal(mapped.format, spec.format);
  // 原 spec 不被修改。
  assert.deepEqual(spec.voice.choices, ['a', 'b', 'c']);
  assert.deepEqual(spec.voice.labels, { a: 'A', b: 'B', c: 'C' });
  assert.equal(spec.voice.default, 'a');

  // 无 choices 的 voice 字段：labels 合并后，默认值被隐藏时回退到 labels 首个键。
  const voiceOnly = { voice: { value: 'v1', type: 'string', default: 'v1', voice: true, labels: { v1: 'V1', v2: 'V2' } } };
  const mappedVoice = mappedMediaOptionSpec(voiceOnly, {
    voice: [{ value: 'v1', hidden: true }, { value: 'v3', label: 'V3' }],
  });
  assert.equal(mappedVoice.voice.choices, undefined);
  assert.deepEqual(mappedVoice.voice.labels, { v2: 'V2', v3: 'V3' });
  assert.equal(mappedVoice.voice.default, 'v2');

  // 已有 label 但行未提供 label 时沿用旧 label；空 label 的新值走 String(value)。
  const reuse = mappedMediaOptionSpec({ v: { type: 'string', default: 'a', choices: ['a', 'b'], labels: { a: 'A', b: 'B' } } }, {
    v: [{ value: 'b', label: '' }, { value: 'c' }],
  });
  assert.deepEqual(reuse.v.labels, { a: 'A', b: 'B', c: 'c' });
  assert.deepEqual(reuse.v.choices, ['a', 'b']);

  // 字段值不在 mappings 中时保持原字段对象，但顶层仍返回新对象。
  const untouched = mappedMediaOptionSpec(spec, { format: [] });
  assert.notEqual(untouched, spec);
  assert.equal(untouched.voice, spec.voice);
  assert.equal(untouched.format, spec.format);
});

test('validMediaOption：类型、枚举、长度、数值范围与整数判定', () => {
  const strLimit = { type: 'string', maxLength: 3 };
  assert.equal(validMediaOption('abc', strLimit), true);
  assert.equal(validMediaOption('abcd', strLimit), false);
  assert.equal(validMediaOption('x'.repeat(2048), { type: 'string' }), true);
  assert.equal(validMediaOption('x'.repeat(2049), { type: 'string' }), false);
  assert.equal(validMediaOption(123, strLimit), false);

  const choices = { type: 'string', choices: ['mp3', 'wav'], excludedChoices: ['wav'] };
  assert.equal(validMediaOption('mp3', choices), true);
  assert.equal(validMediaOption('wav', choices), false);
  assert.equal(validMediaOption('ogg', choices), false);
  assert.equal(validMediaOption('MP3', choices), false);

  const num = { type: 'number', min: 4, max: 15, integer: true };
  assert.equal(validMediaOption(4, num), true);
  assert.equal(validMediaOption(15, num), true);
  assert.equal(validMediaOption(5, num), true);
  assert.equal(validMediaOption(4.5, num), false);
  assert.equal(validMediaOption(1.5, { type: 'number', min: 0.5, max: 2 }), true);
  assert.equal(validMediaOption(2.5, { type: 'number', min: 0.5, max: 2 }), false);
  assert.equal(validMediaOption(3, num), false);
  assert.equal(validMediaOption(16, num), false);
  assert.equal(validMediaOption(NaN, num), false);
  assert.equal(validMediaOption(Infinity, num), false);
  assert.equal(validMediaOption(-Infinity, num), false);
  assert.equal(validMediaOption('5', num), false);
  assert.equal(validMediaOption(Number.MAX_SAFE_INTEGER, { type: 'number' }), true);

  const bool = { type: 'boolean', default: false };
  assert.equal(validMediaOption(true, bool), true);
  assert.equal(validMediaOption(false, bool), true);
  assert.equal(validMediaOption(1, bool), false);
  assert.equal(validMediaOption('true', bool), false);

  assert.equal(validMediaOption(undefined, strLimit), false);
  assert.equal(validMediaOption(null, strLimit), false);
  assert.equal(validMediaOption('x', undefined), false);
  assert.equal(validMediaOption('x', null), false);

  // 真实 preset 字段。
  const speech = MEDIA_PRESETS['minimax-speech'];
  assert.equal(validMediaOption('English_expressive_narrator', speech.options.voice), true);
  assert.equal(validMediaOption('mp3', speech.options.format), true);
  assert.equal(validMediaOption('ogg', speech.options.format), false);
  assert.equal(validMediaOption(1, speech.options.speed), true);
  assert.equal(validMediaOption(0.5, speech.options.speed), true);
  assert.equal(validMediaOption(2, speech.options.speed), true);
  assert.equal(validMediaOption(0.4, speech.options.speed), false);
  assert.equal(validMediaOption(2.1, speech.options.speed), false);
  const seedance = mediaOptionSpec('seedance-ark', 'doubao-seedance-2-0-260128');
  assert.equal(validMediaOption(15, seedance.duration), true);
  assert.equal(validMediaOption(16, seedance.duration), false);
  assert.equal(validMediaOption(7.5, seedance.duration), false);
});

test('mediaOptions：undefined/非对象/未知键/null 自动值/非法值/干净返回', () => {
  const spec = mediaOptionSpec('minimax-speech', 'speech-2.8-hd', 'speech');

  assert.deepEqual(mediaOptions(undefined, spec), {});
  assert.deepEqual(mediaOptions(undefined, spec, true), {});
  assert.deepEqual(mediaOptions(undefined), {});

  for (const bad of [null, [], 'x', 1, true]) {
    assert.throws(() => mediaOptions(bad, spec), (error) => {
      assert.equal(error.message, 'Options must be an object.');
      assert.equal(error.status, 400);
      return true;
    });
  }

  assert.throws(() => mediaOptions({ bogus: 1 }, spec), (error) => {
    assert.equal(error.message, 'Unsupported option: bogus');
    assert.equal(error.status, 400);
    return true;
  });
  assert.throws(() => mediaOptions({ toString: 'x' }, spec), /Unsupported option: toString/);
  const longKey = 'k'.repeat(100);
  assert.throws(() => mediaOptions({ [longKey]: 1 }, spec), (error) => {
    assert.equal(error.message, 'Unsupported option: ' + 'k'.repeat(64));
    return true;
  });
  assert.throws(() => mediaOptions(JSON.parse('{"__proto__": "x"}'), spec), /Unsupported option: __proto__/);

  // 非法值（类型、范围、枚举）抛 Invalid value for <key>，带 400 状态。
  for (const invalid of [
    { format: 'ogg' }, { speed: 9 }, { speed: 'fast' }, { voice: 3 }, { emotion: 'bored' },
  ]) {
    assert.throws(() => mediaOptions(invalid, spec), (error) => {
      const key = Object.keys(invalid)[0];
      assert.equal(error.message, 'Invalid value for ' + key);
      assert.equal(error.status, 400);
      return true;
    });
  }
  // 未知键在值校验之前报错。
  assert.throws(() => mediaOptions({ bogus: null }, spec, true), /Unsupported option: bogus/);

  // allowAuto=false 时 null 非法；allowAuto=true 时 null 表示自动/继承并原样保留。
  assert.throws(() => mediaOptions({ emotion: null }, spec, false), /Invalid value for emotion/);
  assert.deepEqual(mediaOptions({ emotion: null }, spec, true), { emotion: null });
  assert.deepEqual(mediaOptions({ emotion: null, format: 'wav' }, spec, true), { emotion: null, format: 'wav' });
  // allowAuto 只放行 null，不放过其他非法值。
  assert.throws(() => mediaOptions({ emotion: null, speed: 9 }, spec, true), /Invalid value for speed/);

  const input = { voice: 'English_expressive_narrator', format: 'wav', speed: 1.2 };
  const output = mediaOptions(input, spec);
  assert.deepEqual(output, input);
  assert.notEqual(output, input);
  // 只拷贝输入的自有可枚举键，原型上的内容不参与。
  const inherited = Object.create({ format: 'mp3' });
  inherited.speed = 0.8;
  assert.deepEqual(mediaOptions(inherited, spec), { speed: 0.8 });
  assert.deepEqual(mediaOptions({}, spec), {});
  assert.throws(() => mediaOptions({ a: null }, {}, true), /Unsupported option: a/);
});

test('videoImageInput / videoImageModes：原生编码、自定义模板与 JSON 列表', () => {
  // 原生编码：data-url / base64 / multipart 与 none。
  assert.equal(videoImageInput('minimax-video', 'MiniMax-H3'), 'data-url');
  assert.equal(videoImageInput('minimax-video-fast', 'MiniMax-H3-Highspeed'), 'data-url');
  assert.equal(videoImageInput('minimax-video-fast', 'MiniMax-H3-Lite'), 'data-url');
  assert.equal(videoImageInput('kling', 'kling-4.0'), 'base64');
  assert.equal(videoImageInput('google-video', 'gemini-omni-1.2-flash'), 'base64');
  assert.equal(videoImageInput('vllm-omni-video', 'Wan-AI/Wan2.1-I2V-14B-480P-Diffusers'), 'multipart');
  assert.equal(videoImageInput('sglang-video', 'Wan-AI/Wan2.2-TI2V-5B-Diffusers'), 'multipart');
  assert.equal(videoImageInput('runway', 'gen4.5'), 'data-url');
  assert.equal(videoImageInput('seedance-ark', 'doubao-seedance-2-0-260128'), 'data-url');
  assert.equal(videoImageInput('zhipu-video', 'cogvideox-3'), 'data-url');
  assert.equal(videoImageInput('localai-video', 'longcat-video'), 'data-url');
  assert.equal(videoImageInput('dashscope-video', 'wan2.7-t2v'), 'none');
  assert.equal(videoImageInput('openai-videos', 'sora-2'), 'none');
  assert.equal(videoImageInput('custom-video', 'any'), 'none');
  assert.equal(videoImageInput('minimax-video', 'unknown-model'), 'none');
  assert.equal(videoImageInput('minimax-speech', 'speech-2.8-hd'), 'none');

  // 原生 imageModes 表。
  assert.deepEqual(videoImageModes('kling', 'kling-4.0', 'base64'), { first_frame: 1, first_last_frames: 2, reference: 10 });
  assert.deepEqual(videoImageModes('kling', 'kling-2.6', 'base64'), { first_frame: 1, first_last_frames: 2 });
  assert.deepEqual(videoImageModes('kling', 'Kling-4.0', 'base64'), { first_frame: 1, first_last_frames: 2, reference: 10 });
  assert.deepEqual(videoImageModes('minimax-video', 'MiniMax-H3', 'data-url'), { first_frame: 1, first_last_frames: 2, reference: 9 });
  assert.deepEqual(videoImageModes('zhipu-video', 'cogvideox-3', 'data-url'), { first_frame: 1, first_last_frames: 2 });
  assert.deepEqual(videoImageModes('zhipu-video', 'cogvideox-2', 'data-url'), { first_frame: 1 });
  assert.deepEqual(videoImageModes('google-video', 'gemini-omni-1.2-flash', 'base64'), { first_frame: 1, first_last_frames: 2, reference: 6 });
  assert.deepEqual(videoImageModes('vllm-omni-video', 'Wan-AI/Wan2.1-I2V-14B-480P-Diffusers', 'multipart'), { first_frame: 1 });
  assert.deepEqual(videoImageModes('dashscope-video', 'wan2.7-t2v', 'url'), {});
  // imageInput 为 none 或无原生能力时返回空表。
  assert.deepEqual(videoImageModes('kling', 'kling-4.0', 'none'), {});
  assert.deepEqual(videoImageModes('minimax-video', 'unknown-model', 'data-url'), {});

  // 自定义参考图字段：单值字段回落为仅首帧，多值字段回落为首帧 + 30 张参考图。
  const singleField = { name: 'image', multiple: false };
  const multiField = { name: 'images', multiple: true };
  assert.deepEqual(videoImageModes('minimax-video', 'unknown-model', 'url', undefined, undefined, singleField), { first_frame: 1 });
  assert.deepEqual(videoImageModes('minimax-video', 'unknown-model', 'url', undefined, undefined, multiField), { first_frame: 1, reference: 30 });
  assert.deepEqual(videoImageModes('dashscope-video', 'wan2.7-t2v', 'url', undefined, undefined, singleField), { first_frame: 1 });
  // 原生能力优先于自定义字段（kling-2.6 只支持首帧和首尾帧）。
  assert.deepEqual(videoImageModes('kling', 'kling-2.6', 'base64', undefined, undefined, multiField), { first_frame: 1, first_last_frames: 2 });
  // 自定义字段必须配合非空 imageInput。
  assert.deepEqual(videoImageModes('dashscope-video', 'wan2.7-t2v', '', undefined, undefined, singleField), {});

  // custom-video + imageInput === 'json'：由 imageJson.list 决定是否支持多张参考图。
  assert.deepEqual(videoImageModes('custom-video', 'm', 'json', undefined, { list: true, source: 'url' }), { first_frame: 1, reference: 30 });
  assert.deepEqual(videoImageModes('custom-video', 'm', 'json', undefined, { list: false, source: 'bytes' }), { first_frame: 1 });
  assert.deepEqual(videoImageModes('custom-video', 'm', 'json', undefined, undefined), { first_frame: 1 });

  // custom-video + 请求模板：独立 {{images}} → 首帧 + 30 参考图；含 {{image}} → 仅首帧。
  assert.deepEqual(videoImageModes('custom-video', 'm', 'url', { body: JSON.stringify({ prompt: 'hi', images: '{{images}}' }) }), { first_frame: 1, reference: 30 });
  assert.deepEqual(videoImageModes('custom-video', 'm', 'url', { body: JSON.stringify({ prompt: 'hi', image: '{{ image }}' }) }), { first_frame: 1 });
  assert.deepEqual(videoImageModes('custom-video', 'm', 'url', { body: JSON.stringify({ nested: [{ img: '{{image}}' }] }) }), { first_frame: 1 });
  // 请求模板只识别 {{image}} / 独立的 {{images}}，不会把 {{image_data_url}} 等键名当成单图占位符。
  assert.deepEqual(videoImageModes('custom-video', 'm', 'url', { body: JSON.stringify({ nested: [{ img: '{{image_data_url}}' }] }) }), {});
  assert.deepEqual(videoImageModes('custom-video', 'm', 'url', { body: JSON.stringify({ nested: ['{{images}}'] }) }), { first_frame: 1, reference: 30 });
  assert.deepEqual(videoImageModes('custom-video', 'm', 'url', { body: JSON.stringify({ note: '{{images}} suffix' }) }), {});
  assert.deepEqual(videoImageModes('custom-video', 'm', 'url', { body: JSON.stringify({ prompt: 'no placeholders' }) }), {});
  // 已保存 referenceField 时跳过模板解析，走字段能力。
  assert.deepEqual(videoImageModes('custom-video', 'm', 'url', { body: JSON.stringify({ images: '{{images}}' }) }, undefined, { name: 'images', multiple: true }), { first_frame: 1, reference: 30 });
});

test('resolveVideoImageMode：默认用途、数量校验、尾帧能力与错误信息', () => {
  assert.equal(resolveVideoImageMode('minimax-video', 'MiniMax-H3', 0, undefined, 'data-url'), undefined);
  assert.throws(() => resolveVideoImageMode('minimax-video', 'MiniMax-H3', 0, 'first_frame', 'data-url'),
    /请提供与图片用途对应的视频参考图。/);
  assert.throws(() => resolveVideoImageMode('minimax-video', 'MiniMax-H3', 0, null, 'data-url'),
    /请提供与图片用途对应的视频参考图。/);

  // 不支持图生视频的模型。
  assert.throws(() => resolveVideoImageMode('dashscope-video', 'wan2.7-t2v', 1, undefined, 'url'),
    /该模型不支持图生视频：wan2\.7-t2v。请到设置 → 视频模型换一个支持参考图的模型。/);

  // 单图默认首帧；多图优先 reference（有额度时），否则首尾帧。
  assert.equal(resolveVideoImageMode('kling', 'kling-4.0', 1, undefined, 'base64'), 'first_frame');
  assert.equal(resolveVideoImageMode('kling', 'kling-4.0', 2, undefined, 'base64'), 'reference');
  assert.equal(resolveVideoImageMode('kling', 'kling-4.0', 10, undefined, 'base64'), 'reference');
  assert.throws(() => resolveVideoImageMode('kling', 'kling-4.0', 11, undefined, 'base64'),
    /当前模型最多支持 10 张参考图。/);
  assert.equal(resolveVideoImageMode('kling', 'kling-2.6', 2, undefined, 'base64'), 'first_last_frames');
  assert.equal(resolveVideoImageMode('kling', 'kling-2.6', 2, 'first_last_frames', 'base64'), 'first_last_frames');
  assert.equal(resolveVideoImageMode('minimax-video', 'MiniMax-H3', 1, 'first_frame', 'data-url'), 'first_frame');
  assert.equal(resolveVideoImageMode('minimax-video', 'MiniMax-H3', 2, 'first_last_frames', 'data-url'), 'first_last_frames');
  assert.equal(resolveVideoImageMode('minimax-video', 'MiniMax-H3', 9, 'reference', 'data-url'), 'reference');
  assert.equal(resolveVideoImageMode('kling', 'kling-4.0', 1, 'reference', 'base64'), 'reference');

  // 用途与数量不匹配。
  assert.throws(() => resolveVideoImageMode('kling', 'kling-4.0', 1, 'first_last_frames', 'base64'),
    /此图片用途需要 2 张图。/);
  assert.throws(() => resolveVideoImageMode('kling', 'kling-4.0', 3, 'first_frame', 'base64'),
    /此图片用途需要 1 张图。/);
  assert.throws(() => resolveVideoImageMode('kling', 'kling-2.6', 3, undefined, 'base64'),
    /此图片用途需要 2 张图。/);
  assert.throws(() => resolveVideoImageMode('kling', 'kling-4.0', 2, 'first_frame', 'base64'),
    /此图片用途需要 1 张图。/);
  assert.throws(() => resolveVideoImageMode('kling', 'kling-4.0', 1, 'bogus', 'base64'),
    /当前模型 kling-4\.0 不支持此图片用途或数量。/);

  // 尾帧（last_frame）仅 MiniMax H3 系列在 tail 开启时对单图放行。
  assert.equal(resolveVideoImageMode('minimax-video', 'MiniMax-H3', 1, 'last_frame', 'data-url', undefined, undefined, undefined, true), 'last_frame');
  assert.equal(resolveVideoImageMode('minimax-video-fast', 'MiniMax-H3-Highspeed', 1, 'last_frame', 'data-url', undefined, undefined, undefined, true), 'last_frame');
  assert.throws(() => resolveVideoImageMode('minimax-video', 'MiniMax-H3', 1, 'last_frame', 'data-url', undefined, undefined, undefined, false),
    /当前模型 MiniMax-H3 不支持此图片用途或数量。/);
  assert.throws(() => resolveVideoImageMode('minimax-video', 'MiniMax-H3', 2, 'last_frame', 'data-url', undefined, undefined, undefined, true),
    /当前模型 MiniMax-H3 不支持此图片用途或数量。/);
  assert.throws(() => resolveVideoImageMode('kling', 'kling-4.0', 1, 'last_frame', 'base64', undefined, undefined, undefined, true),
    /当前模型 kling-4\.0 不支持此图片用途或数量。/);
  // tail 开启但未请求尾帧时仍按常规默认用途处理。
  assert.equal(resolveVideoImageMode('minimax-video', 'MiniMax-H3', 1, undefined, 'data-url', undefined, undefined, undefined, true), 'first_frame');
});
