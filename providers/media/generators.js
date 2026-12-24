// Protocol generators. Each generator receives a request client and the normalized call context.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { AUDIO_LIMIT, GENERATE_PATHS, MIB, VIDEO_LIMIT, VIDEO_IMAGE_TOTAL_BYTES } from './constants.js';
import { detectedBase64, encodedMedia, mediaResult, oversizedResponse, readBytes } from './files.js';
import { pathId, pathSegment, submissionError, taskFailed } from './errors.js';
import {
  InlineMedia, customMediaBody, fillMediaTemplate, normalizeMediaRequest, parseMediaWorkflow, setReferenceField
} from './template.js';
import { tc3Headers, volcengineHeaders, webSocketUrl, xfyunSignedUrl } from './signers.js';
import { cosyVoiceOutput, doubaoStreamOutput } from './special-outputs.js';
import { doubaoSceneResult, doubaoSpeechResult, googleOutput, googleVideoResult } from './outputs.js';

const imageDataUri = ({ buffer, contentType }) => `data:${contentType};base64,${buffer.toString('base64')}`;

function videoImageRole(mode, index) {
  if (mode === 'reference') return 'reference_image';
  if (mode === 'last_frame') return 'last_frame';
  return index === 0 ? 'first_frame' : 'last_frame';
}

function audioUrlContent(urls) {
  return urls.map((url) => ({ type: 'audio_url', role: 'reference_audio', audio_url: { url } }));
}

function imageUrlContent(images, mode, encode = imageDataUri, name) {
  return images.map((image, index) => setReferenceField({ type: 'image_url', role: videoImageRole(mode, index) },
    'image_url', { url: encode(image) }, name));
}

function inlineReferenceBytes(images, videos) {
  return [...images, ...videos].reduce((total, { buffer }) => total + (buffer?.length ?? 0), 0);
}

function localVideoDimensions(size) {
  if (size === undefined) return {};
  const match = /^([1-9]\d{0,4})\s*[x×]\s*([1-9]\d{0,4})$/i.exec(String(size).trim());
  if (!match) throw new Error('Enter a video size in WIDTHxHEIGHT format, for example 1280x720.');
  return { width: Number(match[1]), height: Number(match[2]) };
}

// ---- ElevenLabs ----
async function elevenLabsSpeech({ client, model, prompt, options }) {
  const voiceId = pathId(options.voice, 'ElevenLabs voice ID');
  const query = new URLSearchParams({ output_format: options.format });
  const response = await client.request(GENERATE_PATHS.elevenlabs.replace('{voice}', voiceId) + '?' + query,
    { text: prompt, model_id: model });
  return client.finalBinary(response, 'mp3');
}

async function elevenLabsMusic({ client, model, prompt, options }) {
  const response = await client.request(GENERATE_PATHS['elevenlabs-music'], {
    model_id: model, prompt, force_instrumental: options.instrumental,
    music_length_ms: options.duration === undefined ? undefined : options.duration * 1000
  });
  return client.finalBinary(response, 'mp3');
}

async function elevenLabsSoundEffects({ client, model, prompt, options }) {
  const query = new URLSearchParams({ output_format: options.format });
  const response = await client.request(GENERATE_PATHS['elevenlabs-sound-effects'] + '?' + query, {
    text: prompt, model_id: model, duration_seconds: options.duration, loop: options.loop,
    prompt_influence: options.promptInfluence
  });
  return client.finalBinary(response, 'mp3');
}

// ---- MiniMax audio ----
function miniMaxAudio(result, extension) {
  const code = result?.base_resp?.status_code;
  if (Number.isInteger(code) && code !== 0) throw submissionError(`MiniMax generation failed (code ${code})`);
  const extra = {};
  const length = Number(result?.extra_info?.audio_length);
  if (Number.isFinite(length) && length > 0) extra.durationSeconds = length / 1000;
  return encodedMedia(result?.data?.audio, 'hex', extension, extra);
}

async function miniMaxSpeech({ client, model, prompt, options }) {
  return client.finalRequest(GENERATE_PATHS['minimax-speech'], {
    model, text: prompt, stream: false, output_format: 'hex', language_boost: 'auto',
    voice_setting: { voice_id: options.voice, speed: options.speed, emotion: options.emotion },
    audio_setting: { format: options.format }
  }, (result) => miniMaxAudio(result, options.format), undefined, 2 * AUDIO_LIMIT + MIB);
}

async function miniMaxMusic({ client, model, prompt, options }) {
  const lyrics = options.lyrics?.trim() || undefined;
  const { instrumental } = options;
  if (lyrics && instrumental) throw new Error('Lyrics require instrumental to be disabled');
  return client.finalRequest(GENERATE_PATHS['minimax-music'], {
    model, prompt, lyrics, stream: false, output_format: 'hex', is_instrumental: instrumental,
    lyrics_optimizer: !instrumental && !lyrics, audio_setting: { format: options.format }
  }, (result) => miniMaxAudio(result, options.format), undefined, 2 * AUDIO_LIMIT + MIB);
}

// ---- OpenAI-compatible speech family ----
async function compatibleSpeech({ client, model, prompt, options }) {
  const response = await client.request(GENERATE_PATHS['openai-compatible-speech'], {
    model, input: prompt, voice: options.voice, response_format: options.format,
    instructions: options.instructions, speed: options.speed, task_type: options.taskType, ref_text: options.referenceText
  });
  return client.finalBinary(response, options.format);
}

async function gptSoVitsSpeech({ client, prompt, options }) {
  const referencePath = options.referencePath?.trim();
  if (!referencePath) throw new Error('Set the GPT-SoVITS reference audio path on the server in Model Options.');
  const response = await client.request(GENERATE_PATHS['gpt-sovits-speech'], {
    text: prompt, text_lang: options.language, ref_audio_path: referencePath,
    prompt_lang: options.referenceLanguage, prompt_text: options.referenceText || '',
    speed_factor: options.speed, media_type: 'wav', streaming_mode: false
  });
  return client.finalBinary(response, 'wav');
}

async function cosyVoiceSpeech({ client, prompt, options }) {
  const form = new FormData();
  form.set('tts_text', prompt);
  form.set('spk_id', options.voice);
  return cosyVoiceOutput(await client.request(GENERATE_PATHS['cosyvoice-speech'], form), options);
}

async function vllmOmniAudio({ client, model, prompt, options }) {
  return client.finalBinary(await client.request(GENERATE_PATHS['vllm-omni-audio'], {
    model, input: prompt, audio_length: options.duration, response_format: options.format
  }), options.format);
}

async function localAiSound({ client, model, prompt, options }) {
  if (options.lyrics && options.instrumental) throw new Error('Lyrics require instrumental to be disabled');
  const response = await client.request(GENERATE_PATHS['localai-sound-effects'], {
    model_id: model, text: prompt, caption: options.lyrics ? prompt : undefined,
    duration_seconds: options.duration, lyrics: options.lyrics, instrumental: options.instrumental
  });
  return client.finalBinary(response);
}

// ---- Xiaomi MiMo TTS (chat.completions + audio) ----
export const MIMO_TTS_INSTRUCTIONS = Object.freeze({
  normal: '用清晰、自然、准确的声音表达，语速适中，停顿自然，语气自然得体。',
  sing: '用唱歌的方式演唱下面的歌词，保持清晰的旋律起伏和稳定的节拍，每一句都唱出音高变化，像真正在唱一首歌，不要朗读。'
});

function sniffAudioMime(buffer, fallback = 'audio/wav') {
  if (buffer.length >= 12 && buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WAVE') return 'audio/wav';
  if (buffer.length >= 3 && buffer.toString('latin1', 0, 3) === 'ID3') return 'audio/mpeg';
  if (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (buffer.length >= 12 && buffer.toString('latin1', 4, 8) === 'ftyp') return 'audio/mp4';
  if (buffer.length >= 4 && buffer.toString('latin1', 0, 4) === 'OggS') return 'audio/ogg';
  if (buffer.length >= 4 && buffer.toString('latin1', 0, 4) === 'fLaC') return 'audio/flac';
  return fallback;
}

async function loadMimoReferenceBytes(client, source) {
  const value = typeof source === 'string' ? source.trim() : '';
  if (value.startsWith('data:')) {
    const match = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(value);
    if (!match) throw new Error('MiMo 参考音频的 data URI 格式无效。');
    return Buffer.from(match[2], 'base64');
  }
  if (/^https?:\/\//i.test(value)) {
    const media = await client.download(value, undefined, { detect: true });
    return media.bytes;
  }
  try {
    return await readFile(value);
  } catch (error) {
    throw new Error('读取 MiMo 参考音频文件失败：' + (error?.message || String(error)));
  }
}

function mimoAudioOutput(result, format, redact = (value) => value) {
  if (result?.error) {
    const detail = result.error.message || JSON.stringify(result.error);
    throw new Error('MiMo TTS 生成失败：' + redact(String(detail)).slice(0, 500));
  }
  const data = result?.choices?.[0]?.message?.audio?.data;
  if (typeof data !== 'string' || !data.trim()) {
    const finish = result?.choices?.[0]?.finish_reason;
    throw new Error('MiMo TTS 响应中没有音频数据（choices[0].message.audio.data 缺失）'
      + (finish ? '，finish_reason=' + redact(String(finish)).slice(0, 80) : '') + '。');
  }
  try {
    return detectedBase64(data, 'audio', format);
  } catch (error) {
    throw new Error('MiMo TTS 返回的音频无法解码或格式不受支持：' + (error?.message || String(error)));
  }
}

async function mimoTts({ client, canonicalModel, model, prompt, options, audios = [], redact }) {
  const id = canonicalModel || model;
  const format = options.format || 'wav';
  let body;
  if (id === 'mimo-v2.5-tts-voiceclone') {
    if (!audios.length) {
      throw new Error('小米 MiMo 音色克隆（mimo-v2.5-tts-voiceclone）需要 1 段参考音频：请使用 audio_edit 并在 audios 中传入 WAV 或 MP3 的 HTTP(S) URL。');
    }
    const bytes = await loadMimoReferenceBytes(client, audios[0]);
    if (!bytes.length) throw new Error('MiMo 参考音频内容为空。');
    const mime = sniffAudioMime(bytes);
    if (mime !== 'audio/wav' && mime !== 'audio/mpeg') {
      throw new Error('MiMo 音色克隆仅支持 WAV 或 MP3 参考音频（当前识别为 ' + mime + '），请先转换为 24 kHz 单声道 WAV 或 MP3 后再传入。');
    }
    body = {
      model: 'mimo-v2.5-tts-voiceclone',
      messages: [{ role: 'user', content: '' }, { role: 'assistant', content: prompt }],
      audio: { format, voice: 'data:' + mime + ';base64,' + bytes.toString('base64') }
    };
  } else {
    if (audios.length) throw new Error('当前模型 ' + id + ' 不使用参考音频；克隆音色请改用 mimo-v2.5-tts-voiceclone 配合 audio_edit。');
    if (id === 'mimo-v2.5-tts-voicedesign') {
      const description = String(options.voiceDesign || '').trim();
      if (!description) {
        throw new Error('小米 MiMo 音色设计（mimo-v2.5-tts-voicedesign）需要通过 options.voiceDesign 提供音色描述（例如「中年男性，低沉磁性，纪录片旁白」），prompt 只放要朗读的台词。');
      }
      body = {
        model: 'mimo-v2.5-tts-voicedesign',
        messages: [{ role: 'user', content: description }, { role: 'assistant', content: prompt }],
        audio: { format }
      };
    } else {
      const sing = options.style === 'sing';
      const style = String(options.instruction || '').trim() || (sing ? MIMO_TTS_INSTRUCTIONS.sing : MIMO_TTS_INSTRUCTIONS.normal);
      body = {
        model: 'mimo-v2.5-tts',
        messages: [{ role: 'user', content: style }, { role: 'assistant', content: prompt }],
        audio: { format, voice: options.voice || '冰糖' }
      };
    }
  }
  const base64Limit = 4 * Math.ceil(AUDIO_LIMIT / 3) + MIB;
  return client.finalRequest(GENERATE_PATHS['mimo-tts'], body,
    (result) => mimoAudioOutput(result, format, redact), { Accept: 'application/json' }, base64Limit);
}

// ---- ACE-Step ----
function aceStepData(response, redact, submitting = false) {
  if (response?.code === 200) return response.data;
  throw submissionError('ACE-Step request failed' + (typeof response?.error === 'string' ? ': ' + redact(response.error).slice(0, 600) : '.'),
    submitting && Number.isInteger(response?.code));
}

async function aceStepMusic({ client, model, prompt, options, redact }) {
  const created = aceStepData(await client.json(GENERATE_PATHS['ace-step-music'], {
    model, prompt, lyrics: options.lyrics, audio_duration: options.duration, audio_format: options.format, batch_size: 1
  }), redact, true);
  const id = pathId(created?.task_id, 'ACE-Step task ID');
  const job = await client.waitForJob(id, async () => {
    const results = aceStepData(await client.jobJson('/query_result', { task_id_list: [id] }), redact);
    if (!Array.isArray(results)) throw new Error('ACE-Step returned an invalid task list.');
    const result = results.find((entry) => entry?.task_id === id);
    if (String(result?.status ?? '').trim() === '2' && typeof result.result === 'string') return { ...result, error: result.result };
    return result;
  }, { ready: 1, failed: 2, pending: [0], state: (result) => result?.status });
  let tracks;
  try { tracks = JSON.parse(job.result); } catch { throw new Error('ACE-Step returned invalid audio results.'); }
  if (!Array.isArray(tracks)) throw new Error('ACE-Step returned invalid audio results.');
  return client.finalJob({ ...job, result: tracks }, () => {
    const file = tracks.find((track) => String(track?.status ?? '').trim() === '1' && typeof track.file === 'string' && track.file.trim())?.file;
    return client.download(file, options.format, { authenticated: true, detect: true });
  });
}

// ---- Video (generic + OpenAI Videos family) ----
async function localAiVideo({ client, model, prompt, images, options }) {
  const result = await client.jobJson(GENERATE_PATHS['localai-video'], {
    model, prompt, ...localVideoDimensions(options.size), num_frames: options.frames, fps: options.fps, seed: options.seed,
    ...(images[0]?.buffer && { start_image: new InlineMedia(images[0].buffer, `data:${images[0].contentType};base64,`) })
  });
  return client.finalJob(result, () => client.download(result?.data?.[0]?.url, 'mp4', { authenticated: true, detect: true }));
}

async function finishVideoJob(client, path, initial) {
  const id = pathId(initial?.id, 'video job ID');
  const jobPath = `${path}/${id}`;
  const job = await client.waitForJob(id, () => client.jobJson(jobPath), {
    initial, ready: 'completed', pending: ['queued', 'in_progress', 'processing', 'pending', 'running'], state: (result) => result?.status
  });
  return client.finalJob(job, () => client.download(job.video_url || job.url || `${jobPath.slice(1)}/content`, 'mp4',
    { authenticated: !job.video_url, detect: true }));
}

async function openaiVideos({ client, model, prompt, options }) {
  const path = GENERATE_PATHS['openai-videos'];
  const { width, height } = localVideoDimensions(options.size);
  const initial = await client.json(path, {
    model, prompt, seconds: String(options.duration), ...(width && { size: width + 'x' + height })
  });
  return finishVideoJob(client, path, initial);
}

async function videoApiJob({ client, providerId, model, prompt, images, options }) {
  const { width, height } = localVideoDimensions(options.size);
  const form = new FormData();
  const fields = {
    model, prompt, num_frames: options.frames, fps: options.fps, seed: options.seed,
    ...(width && { size: `${width}x${height}` })
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) form.set(key, String(value));
  }
  const image = images[0];
  if (image?.buffer) {
    form.set('input_reference', new Blob([image.buffer], { type: image.contentType }), `reference.${image.contentType.split('/')[1]}`);
  }
  const path = GENERATE_PATHS[providerId];
  const initial = await client.json(path, form);
  return finishVideoJob(client, path, initial);
}

// ---- Google Gemini speech / video ----
async function googleSpeech({ client, model, prompt, options }) {
  const content = { type: 'text', text: prompt };
  if (options.style) content.annotations = [{ type: 'speech_metadata', style: options.style }];
  return client.finalRequest(GENERATE_PATHS['google-speech'], {
    model, input: [{ type: 'user_input', content: [content] }],
    response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice: options.voice }] }
  }, (result) => encodedMedia(googleOutput(result, 'audio')?.data, 'base64', 'wav'), undefined, 4 * Math.ceil(AUDIO_LIMIT / 3) + MIB);
}

async function googleVideo({ client, model, prompt, options, images, imageMode, videos = [], referenceFields }) {
  if (imageMode === 'first_last_frames' && options.duration > 10) {
    throw new Error('Gemini Omni 首尾帧生成最长 10 秒，请调整时长后重试。');
  }
  if (options.duration > 10 && videos.length > 1) {
    throw new Error('Gemini Omni 生成超过 10 秒的视频时只支持 1 段参考视频。');
  }
  if (videos.length && inlineReferenceBytes(images, videos) > 70 * MIB) {
    throw new Error('Gemini Omni 内联参考图和视频合计不能超过 70 MiB，请减小文件或改用 HTTPS 视频链接。');
  }
  const input = images.length || videos.length ? [
    ...images.map(({ buffer, contentType }) => setReferenceField({ type: 'image', mime_type: contentType },
      'data', new InlineMedia(buffer), referenceFields.image?.name)),
    ...videos.map(({ url, buffer, contentType }) => url
      ? setReferenceField({ type: 'video' }, 'uri', url, referenceFields.video?.name)
      : setReferenceField({ type: 'video', mime_type: contentType }, 'data', new InlineMedia(buffer), referenceFields.video?.name)),
    { type: 'text', text: prompt }
  ] : prompt;
  const task = videos.length || imageMode === 'reference' ? 'reference_to_video' : imageMode ? 'image_to_video' : undefined;
  return client.finalRequest(GENERATE_PATHS['google-speech'], {
    model, input, background: false, store: false, stream: false,
    ...(task && { generation_config: { video_config: { task } } }),
    response_format: { type: 'video', delivery: 'uri', aspect_ratio: options.ratio, duration: `${options.duration}s` }
  }, (result) => googleVideoResult(result, {
    waitForJob: client.waitForJob, download: client.download, json: client.json
  }), undefined, 4 * Math.ceil(VIDEO_LIMIT / 3) + MIB);
}

// ---- Runway ----
async function runwayVideo({ client, model, prompt, options, images, imageMode, videos = [], referenceFields }) {
  const payload = { model, promptText: prompt, ...options };
  if (videos.length) {
    setReferenceField(payload, 'referenceVideos', videos.map(({ url, buffer, contentType }) => ({
      type: 'video', uri: url || `data:${contentType};base64,${buffer.toString('base64')}`
    })), referenceFields.video?.name);
  }
  let endpoint = GENERATE_PATHS.runway;
  if (imageMode === 'reference') {
    setReferenceField(payload, 'references', images.map((image) => ({ uri: imageDataUri(image) })), referenceFields.image?.name);
  } else if (images.length) {
    endpoint = '/image_to_video';
    setReferenceField(payload, 'promptImage', images.length === 1 ? imageDataUri(images[0])
      : images.map((image, index) => ({ uri: imageDataUri(image), position: index === 0 ? 'first' : 'last' })), referenceFields.image?.name);
  }
  const task = await client.json(endpoint, payload);
  const id = pathId(task.id, 'Runway task ID');
  const result = await client.waitForJob(id, () => client.jobJson(`/tasks/${id}`), {
    state: (value) => value?.status, ready: 'SUCCEEDED', pending: ['PENDING', 'RUNNING', 'THROTTLED']
  });
  return client.finalJob(result, () => client.download(result?.output?.[0], 'mp4', { authenticated: true, detect: true }));
}

// ---- DashScope video ----
async function dashScopeVideo({ client, model, prompt, options, images, imageMode, videos = [], audios = [], referenceFields }) {
  const { negativePrompt, ...parameters } = options;
  const input = { prompt, negative_prompt: negativePrompt };
  if (videos.length && parameters.duration > 30 - videos.length) {
    throw new Error('万相 3.0 的参考视频与输出视频总时长不能超过 30 秒，请缩短生成时长。');
  }
  if (images.length || videos.length || audios.length) {
    input.media = [
      ...images.map((image, index) => setReferenceField({ type: videoImageRole(imageMode, index) }, 'url', imageDataUri(image), referenceFields.image?.name)),
      ...videos.map(({ url }) => setReferenceField({ type: 'reference_video' }, 'url', url, referenceFields.video?.name)),
      ...audios.map((url) => ({ type: 'reference_audio', url }))
    ];
  }
  const task = await client.json(GENERATE_PATHS['dashscope-video'], { model, input, parameters }, { 'X-DashScope-Async': 'enable' });
  const id = pathId(task.output?.task_id, 'DashScope task ID');
  const result = await client.waitForJob(id, () => client.jobJson(`/tasks/${id}`), {
    interval: 15000, state: (value) => value?.output?.task_status,
    ready: 'SUCCEEDED', pending: ['PENDING', 'RUNNING']
  });
  return client.finalJob(result, () => client.download(result?.output?.results?.[0]?.video_url ?? result?.output?.video_url,
    'mp4', { authenticated: true, detect: true }));
}

// ---- Volcengine Ark Seedance ----
async function seedanceVideo({ client, model, canonicalModel, prompt, options, images, imageMode, videos = [], audios = [], referenceFields }) {
  const { audio, ...parameters } = options;
  if (images.length && imageMode !== 'reference') parameters.ratio = 'adaptive';
  if ((videos.length || audios.length) && canonicalModel === 'doubao-seedance-2-5-260628') parameters.omni_reference_task_type = 'reference';
  const content = [
    { type: 'text', text: prompt },
    ...imageUrlContent(images, imageMode, undefined, referenceFields.image?.name),
    ...videos.map(({ url }) => setReferenceField({ type: 'video_url', role: 'reference_video' }, 'video_url', { url }, referenceFields.video?.name)),
    ...audioUrlContent(audios)
  ];
  const task = await client.json(GENERATE_PATHS['seedance-ark'], { model, content, ...parameters, generate_audio: audio });
  const id = pathId(task.id, 'Seedance task ID');
  const result = await client.waitForJob(id, () => client.jobJson(`${GENERATE_PATHS['seedance-ark']}/${id}`), {
    interval: 10000, state: (value) => value?.status, ready: 'succeeded', pending: ['queued', 'running']
  });
  return client.finalJob(result, () => client.download(result?.content?.video_url, 'mp4', { authenticated: true, detect: true }));
}

// ---- Kling ----
async function klingVideo({ client, model, canonicalModel, prompt, options, images, imageMode, videos = [], referenceFields }) {
  const { ratio, ...settings } = options;
  const name = canonicalModel === model ? pathSegment(model, 'Kling model') : encodeURIComponent(model);
  let endpoint = GENERATE_PATHS.kling.replace('{model}', name);
  let payload = { prompt, settings: { aspect_ratio: ratio, ...settings } };
  if (videos.length && canonicalModel === 'kling-2.6') {
    if (images.length !== 1) throw new Error('可灵 2.6 动作控制需要提供 1 张角色参考图和 1 段动作参考视频。');
    endpoint = `/motion-control/${name}`;
    payload = {
      contents: [
        { type: 'prompt', text: prompt },
        setReferenceField({ type: 'image' }, 'url', images[0].buffer.toString('base64'), referenceFields.image?.name),
        setReferenceField({ type: 'video' }, 'url', videos[0].url, referenceFields.video?.name)
      ],
      settings: { character_orientation: 'video', audio: 'off', resolution: settings.resolution }
    };
  } else if (images.length || videos.length) {
    const reference = imageMode === 'reference' || videos.length > 0;
    if (imageMode === 'first_last_frames' && canonicalModel !== 'kling-4.0' && settings.resolution !== '1080p') {
      throw new Error('此可灵模型的首尾帧生成需要 1080p，请调整分辨率后重试。');
    }
    endpoint = `/${reference ? 'omni-video' : 'image-to-video'}/${name}`;
    const contents = images.map((image, index) => setReferenceField({
      type: reference ? 'refer_image' : videoImageRole(imageMode, index),
      ...(canonicalModel === 'kling-4.0' && { id: `Image${index + 1}` })
    }, 'url', image.buffer.toString('base64'), referenceFields.image?.name));
    contents.push(...videos.map(({ url }, index) => setReferenceField({ type: 'feature_video', id: `Video${index + 1}` }, 'url', url, referenceFields.video?.name)));
    payload = {
      contents: [{ type: 'prompt', text: prompt }, ...contents],
      settings: reference ? { aspect_ratio: ratio, ...settings } : settings
    };
  }
  const task = await client.json(endpoint, payload);
  const code = task?.code;
  if (Number.isInteger(code) && code !== 0) throw submissionError(`Kling generation failed (code ${code})`);
  const id = pathId(task?.data?.id, 'Kling task ID');
  const result = await client.waitForJob(id, () => client.jobJson('/tasks?' + new URLSearchParams({ task_ids: id })), {
    interval: 10000, state: (value) => value?.data?.[0]?.status,
    ready: 'succeeded', pending: ['submitted', 'processing']
  });
  return client.finalJob(result, () => client.download(
    result?.data?.[0]?.outputs?.find((item) => item?.type === 'video')?.url, 'mp4', { authenticated: true, detect: true }));
}

// ---- Zhipu video / speech ----
async function zhipuVideo({ client, model, prompt, options, images, referenceFields }) {
  const frames = images.map(imageDataUri);
  const payload = {
    model, prompt, size: options.size, duration: options.duration, fps: options.fps,
    quality: options.quality, with_audio: options.withAudio, watermark_enabled: options.watermark,
    aspect_ratio: options.ratio, style: options.style, movement_amplitude: options.movementAmplitude
  };
  if (frames.length) setReferenceField(payload, 'image_url', frames.length > 1 ? frames : frames[0], referenceFields.image?.name);
  const task = await client.json(GENERATE_PATHS['zhipu-video'], payload);
  const id = pathId(task?.id, 'BigModel task ID');
  const result = await client.waitForJob(id, () => client.jobJson('/async-result/' + id), {
    interval: 10000, state: (value) => value?.task_status, ready: 'SUCCESS', pending: ['PROCESSING']
  });
  return client.finalJob(result, () => client.download(result?.video_result?.[0]?.url, 'mp4', { authenticated: true, detect: true }));
}

async function siliconFlowSpeech({ client, model, prompt, options }) {
  const response = await client.request(GENERATE_PATHS['siliconflow-speech'], {
    model, input: prompt, voice: `${model}:${options.voice}`, response_format: options.format, speed: options.speed
  });
  return client.finalBinary(response, options.format);
}

async function zhipuSpeech({ client, model, prompt, options }) {
  const response = await client.request(GENERATE_PATHS['zhipu-speech'], {
    model, input: prompt, voice: options.voice, response_format: 'wav', speed: options.speed,
    volume: options.volume, stream: false
  });
  return client.finalBinary(response, 'wav');
}

// ---- MiniMax video ----
async function miniMaxVideo({ client, model, canonicalModel, prompt, options, images, imageMode, videos = [], audios = [], referenceFields }) {
  const references = videos.length > 0 || audios.length > 0 || imageMode === 'reference';
  let ratio = options.ratio;
  if (imageMode && !references) ratio = 'adaptive';
  if (references && canonicalModel === 'MiniMax-H3-Lite') ratio ??= '16:9';
  if (videos.length && inlineReferenceBytes(images, videos) > VIDEO_IMAGE_TOTAL_BYTES) {
    throw new Error('MiniMax 内联参考图和视频合计不能超过 45 MiB，请改用公网链接或 mm_file:// 文件地址。');
  }
  const content = [
    { type: 'text', text: prompt },
    ...imageUrlContent(images, imageMode, ({ buffer, contentType }) => new InlineMedia(buffer, `data:${contentType};base64,`), referenceFields.image?.name),
    ...videos.map(({ url, buffer }) => {
      const encoded = url || new InlineMedia(buffer, 'data:video/mp4;base64,');
      return setReferenceField({ type: 'video_url', role: 'reference_video' }, 'video_url', { url: encoded }, referenceFields.video?.name);
    }),
    ...audioUrlContent(audios)
  ];
  const task = await client.json(GENERATE_PATHS['minimax-video'], {
    model, content, resolution: options.resolution, duration: options.duration, ratio, aigc_watermark: false
  });
  const code = task?.base_resp?.status_code;
  if (Number.isInteger(code) && code !== 0) throw submissionError(`MiniMax generation failed (code ${code})`);
  const id = pathId(task?.task_id, 'MiniMax task ID');
  const result = await client.waitForJob(id, () => client.jobJson(`/v2/query/video_generation/${id}`), {
    interval: 10000, state: (value) => value?.task?.status, ready: 'succeeded', pending: ['queued', 'running']
  });
  return client.finalJob(result, () => client.download(result?.task?.content?.url, 'mp4', { authenticated: true, detect: true }));
}

// ---- Bailian (DashScope) speech / music / scene audio ----
async function bailianSpeech({ client, model, prompt, options }) {
  return client.finalRequest(GENERATE_PATHS['bailian-tts'], {
    model, input: { text: prompt, voice: options.voice, language_type: options.language }
  }, (result) => client.download(result?.output?.audio?.url, 'wav'));
}

async function bailianMusic({ client, model, canonicalModel, prompt, options }) {
  const lyrics = options.lyrics?.trim() || undefined;
  if (lyrics && options.instrumental) throw new Error('Lyrics require instrumental to be disabled');
  return client.finalRequest(GENERATE_PATHS['bailian-music'], {
    model,
    input: {
      prompt, lyrics, format: options.format, is_instrumental: options.instrumental,
      gender: !options.instrumental && canonicalModel !== 'fun-music-preview' ? options.gender : undefined
    }
  }, (result) => client.download(result?.output?.audio?.url, options.format));
}

async function bailianSceneAudio({ client, model, prompt, options, sceneReferences }) {
  return client.finalRequest(GENERATE_PATHS['bailian-scene-audio'], {
    model,
    input: {
      text_prompt: prompt, format: options.format, sample_rate: options.sampleRate, channels: options.channels,
      ...(sceneReferences && { references: sceneReferences })
    }
  }, (result) => client.download(result?.output?.audio?.url, options.format));
}

// ---- Kling sound effects ----
async function klingSoundEffects({ client, prompt, options }) {
  if (Math.round(options.duration * 10) / 10 !== options.duration) {
    throw new Error('Kling duration accepts at most one decimal place');
  }
  const path = GENERATE_PATHS['kling-audio'];
  const taskData = (result, submitting = false) => {
    if (result?.code !== 0) {
      throw submissionError(`Kling audio generation failed (code ${result?.code ?? 'unknown'})`,
        submitting && Number.isInteger(result?.code));
    }
    return result.data;
  };
  const task = taskData(await client.json(path, { prompt, duration: options.duration }), true);
  const id = pathId(task?.task_id, 'Kling audio task ID');
  const result = await client.waitForJob(id, () => client.jobJson(`${path}/${id}`), {
    state: (value) => taskData(value)?.task_status, ready: 'succeed', pending: ['submitted', 'processing']
  });
  return client.finalJob(result, () => client.download(result.data?.task_result?.audios?.[0]?.['url_' + options.format], options.format));
}

// ---- Doubao speech / scene audio / music ----
async function doubaoSpeech({ client, model, prompt, options, credentials }) {
  const appId = typeof credentials?.appId === 'string' ? credentials.appId.trim() : '';
  if (!appId) throw new Error('Doubao speech needs the App ID from the Volcengine console');
  return client.finalRequest(GENERATE_PATHS['doubao-tts'], {
    app: { appid: appId, token: 'access_token', cluster: 'volcano_tts' },
    user: { uid: 'dsh-media' },
    audio: {
      voice_type: options.voice, encoding: options.format, rate: options.rate,
      speed_ratio: options.speed, loudness_ratio: options.volume
    },
    request: { reqid: randomUUID(), text: prompt, operation: 'query', model }
  }, (result) => doubaoSpeechResult(result, options.format));
}

async function doubaoSpeechV3({ client, model, prompt, options, signal }) {
  const ogg = options.format === 'ogg_opus';
  const sampleRate = options.sampleRate ?? (ogg ? 48000 : 24000);
  if (ogg && sampleRate !== 48000) throw new Error('Ogg Opus requires a sample rate of 48000 Hz.');
  const response = await client.request(GENERATE_PATHS['doubao-tts-v3'], {
    user: { uid: 'dsh-media' },
    namespace: 'BidirectionalTTS',
    req_params: {
      text: prompt,
      speaker: options.voice,
      ...(options.style?.trim() && { additions: JSON.stringify({ context_texts: [options.style] }) }),
      audio_params: {
        format: options.format, sample_rate: sampleRate,
        speech_rate: options.speed, loudness_rate: options.volume
      }
    }
  }, {
    Accept: 'text/event-stream',
    'X-Api-Resource-Id': model,
    'X-Api-Request-Id': randomUUID()
  });
  return doubaoStreamOutput(response, options, signal);
}

async function doubaoSceneAudio({ client, model, prompt, options, sceneReferences }) {
  return client.finalRequest(GENERATE_PATHS['doubao-scene-audio'], {
    model, text_prompt: prompt, audio_config: { format: options.format },
    ...(sceneReferences && { references: sceneReferences })
  }, (result) => doubaoSceneResult(result, client.download, options.format),
    { 'X-Api-Request-Id': randomUUID() }, 4 * Math.ceil(AUDIO_LIMIT / 3) + MIB);
}

async function doubaoMusic({ client, model, canonicalModel, prompt, options, apiKey, credentials, baseUrl }) {
  const base = new URL(baseUrl);
  const path = GENERATE_PATHS['doubao-music'];
  const send = async (read, action, data) => {
    const query = new URLSearchParams({ Action: action, Version: '2024-08-12' }).toString();
    const body = JSON.stringify(data);
    const headers = volcengineHeaders({
      accessKey: credentials?.accessKeyId, secretKey: apiKey, host: base.host,
      pathname: base.pathname.replace(/\/+$/, '') + path, query, body, service: 'imagination', region: 'cn-beijing'
    });
    const result = await read(path + '?' + query, body, headers);
    if (result?.Code !== 0 || result.ResponseMetadata?.Error) {
      const code = result?.ResponseMetadata?.Error?.Code || result?.Code;
      throw submissionError(`Doubao music request failed (code ${code || 'unknown'})`, action !== 'QuerySong' && Boolean(code));
    }
    return result;
  };
  const bgm = canonicalModel === 'doubao-music-bgm';
  const action = bgm ? (options.prepaid ? 'GenBGM' : 'GenBGMForTime')
    : (options.prepaid ? 'GenSongV4' : 'GenSongForTime');
  const task = await send(client.json, action, bgm
    ? { Text: prompt, Version: 'v5.0', Duration: options.duration }
    : { Prompt: prompt, Lyrics: options.lyrics?.trim() || undefined, ModelVersion: 'v5.0',
      Duration: options.duration, VodFormat: options.format });
  const taskId = pathId(task.Result?.TaskID, 'Doubao music task ID');
  const result = await client.waitForJob(taskId, () => send(client.jobJson, 'QuerySong', { TaskID: taskId }), {
    state: (value) => value?.Result?.Status, ready: 2, pending: [0, 1]
  });
  return client.finalJob(result, () => client.download(result.Result?.SongDetail?.AudioUrl, options.format));
}

// ---- Tencent Cloud ----
function signedTencentRequest(read, connection, { service, version, action }, input) {
  const body = JSON.stringify(input);
  const headers = tc3Headers({
    secretId: connection.credentials?.secretId?.trim(), secretKey: connection.apiKey?.trim(),
    host: service + '.tencentcloudapi.com', body, service, action, version
  });
  return read('/', body, headers);
}

function tencentResponse(result, operation) {
  const response = result?.Response;
  if (response?.Error) {
    throw submissionError(`Tencent Cloud ${operation} failed (${response.Error.Code || 'unknown'})`, operation !== 'DescribeTaskDetail');
  }
  return response;
}

async function tencentSpeech({ client, prompt, options, apiKey, credentials }) {
  const read = (path, body, headers) => client.finalRequest(path, body,
    (result) => encodedMedia(tencentResponse(result, 'speech')?.Audio, 'base64', options.codec), headers,
    4 * Math.ceil(AUDIO_LIMIT / 3) + MIB);
  return signedTencentRequest(read, { apiKey, credentials }, {
    service: 'tts', action: 'TextToVoice', version: '2019-08-23'
  }, {
    Text: prompt, SessionId: randomUUID(), VoiceType: Number(options.voice),
    Codec: options.codec, SampleRate: options.sampleRate, Speed: options.speed, Volume: options.volume,
    EmotionCategory: options.emotion
  });
}

async function tencentMurekaMusic({ client, model, prompt, options }) {
  const lyrics = options.lyrics?.trim() || undefined;
  if (lyrics && options.instrumental) throw new Error('Lyrics require instrumental to be disabled');
  if ((lyrics || options.instrumental) && prompt.length > 1024) {
    throw new Error('Mureka accepts up to 1024 prompt characters for lyrics or instrumental generation');
  }
  const defaultPath = GENERATE_PATHS['tencent-mureka'];
  const path = options.instrumental ? defaultPath.replace('easy-generation', 'instrumental-generation')
    : lyrics ? defaultPath.replace('easy-generation', 'generation') : defaultPath;
  return client.finalRequest(path, { model, prompt, lyrics, n: 1 }, (result) => {
    if (result?.status !== 'succeeded') throw submissionError('Tencent Cloud Mureka generation did not succeed', result?.status === 'failed');
    return client.download(result.choices?.[0]?.url, 'mp3');
  });
}

async function tencentVodAudio(sceneType, { client, model, prompt, options, apiKey, credentials }) {
  const application = credentials?.subAppId;
  const subAppId = application ? Number(application) : undefined;
  if (application && (!/^\d+$/.test(application) || !Number.isSafeInteger(subAppId) || subAppId <= 0)) {
    throw new Error('Tencent Cloud VOD application ID must be a positive integer');
  }
  const send = (read, action, body) => signedTencentRequest(read, { apiKey, credentials },
    { service: 'vod', version: '2018-07-17', action }, { ...body, SubAppId: subAppId });
  const lyrics = options.lyrics?.trim();
  const task = tencentResponse(await send(client.json, 'CreateAigcAudioTask', {
    ModelName: model, SceneType: sceneType, Prompt: prompt,
    OutputConfig: { StorageMode: 'Temporary', OutputAudioFormat: options.format },
    AdditionalParameters: lyrics ? JSON.stringify({ lyrics }) : undefined
  }), 'CreateAigcAudioTask');
  const taskId = pathId(task?.TaskId, 'Tencent Cloud VOD audio task ID');
  const taskOf = (result) => tencentResponse(result, 'DescribeTaskDetail')?.AigcAudioTask;
  const result = await client.waitForJob(taskId, () => send(client.jobJson, 'DescribeTaskDetail', { TaskId: taskId }), {
    state: (value) => taskOf(value)?.Status, ready: 'FINISH', pending: ['WAITING', 'PROCESSING']
  });
  const completed = taskOf(result);
  if (completed.ErrCode || completed.ErrCodeExt) {
    throw taskFailed('Tencent Cloud VOD audio generation failed (' + (completed.ErrCodeExt || completed.ErrCode) + ')');
  }
  return client.finalJob(result, () => client.download(completed.Output?.AudioInfos?.[0]?.FileUrl, options.format));
}

// ---- iFlytek ----
async function iflytekSpeech({ prompt, options, apiKey, credentials, baseUrl, signal, webSocket }) {
  const appId = typeof credentials?.appId === 'string' ? credentials.appId.trim() : '';
  const apiSecret = typeof credentials?.apiSecret === 'string' ? credentials.apiSecret.trim() : '';
  if (!appId) throw new Error('iFlytek speech needs the App ID from the xfyun console');
  const Ws = webSocket || globalThis.WebSocket;
  if (typeof Ws !== 'function') throw new Error('This Node.js runtime provides no WebSocket client');
  const url = xfyunSignedUrl({
    url: webSocketUrl(baseUrl || 'https://tts-api.xfyun.cn', GENERATE_PATHS['iflytek-tts']), apiKey, apiSecret
  });
  const frame = {
    common: { app_id: appId },
    business: {
      aue: options.format === 'mp3' ? 'lame' : 'raw', sfl: options.format === 'mp3' ? 1 : 0,
      ...(options.format === 'pcm' && { auf: 'audio/L16;rate=16000' }),
      vcn: options.voice, speed: options.speed, volume: options.volume, pitch: options.pitch, tte: 'UTF8'
    },
    data: { status: 2, text: Buffer.from(prompt, 'utf8').toString('base64') }
  };
  try {
    return mediaResult(await collectFrames(Ws, url, frame, signal), options.format);
  } catch (error) {
    if (!error.submissionState) error.submissionState = 'unknown';
    throw error;
  }
}

function collectFrames(Ws, url, frame, signal) {
  return new Promise((resolve, reject) => {
    const socket = new Ws(url);
    let settled = false;
    let output = Buffer.alloc(0);
    let length = 0;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener?.('abort', onAbort);
      try { socket.close?.(); } catch { /* already closed */ }
      if (error) reject(error); else resolve(length ? output.subarray(0, length) : Buffer.alloc(0));
    };
    const onAbort = () => finish(signal?.reason || new Error('Media generation aborted'));
    const listen = (event, handler) => socket.addEventListener?.(event, handler);
    listen('open', () => {
      try { socket.send(JSON.stringify(frame)); } catch { finish(new Error('Could not send the iFlytek synthesis request')); }
    });
    listen('message', (event) => {
      if (settled) return;
      const raw = event.data;
      const frameLength = typeof raw === 'string' ? raw.length : raw?.byteLength;
      if (frameLength > 4 * Math.ceil(AUDIO_LIMIT / 3) + 64 * 1024) { finish(oversizedResponse(AUDIO_LIMIT)); return; }
      let payload;
      try { payload = JSON.parse(typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8')); } catch {
        finish(new Error('iFlytek returned an invalid message')); return;
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        finish(new Error('iFlytek returned an invalid message')); return;
      }
      if (payload.code !== undefined && payload.code !== 0) {
        finish(submissionError(`iFlytek synthesis failed (code ${payload.code})`, Number.isInteger(payload.code))); return;
      }
      const audio = payload?.data?.audio;
      if (typeof audio === 'string' && audio) {
        const remaining = AUDIO_LIMIT - length;
        if (audio.length > 4 * Math.ceil(remaining / 3)) { finish(oversizedResponse(AUDIO_LIMIT)); return; }
        const bytes = Buffer.from(audio, 'base64');
        if (bytes.length > remaining) { finish(oversizedResponse(AUDIO_LIMIT)); return; }
        if (!bytes.length) { finish(new Error('iFlytek returned invalid audio data')); return; }
        const total = length + bytes.length;
        if (total > output.length) {
          const expanded = Buffer.allocUnsafe(Math.min(AUDIO_LIMIT, Math.max(total, output.length * 2)));
          output.copy(expanded, 0, 0, length);
          output = expanded;
        }
        bytes.copy(output, length);
        length = total;
      }
      if (payload.data?.status === 2) finish();
    });
    listen('error', () => finish(new Error('The iFlytek connection failed')));
    listen('close', () => finish(new Error('The iFlytek connection closed before synthesis completed')));
    if (signal?.aborted) finish(signal.reason || new Error('Media generation aborted'));
    else signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

async function iflytekLongSpeech({ client, prompt, options, apiKey, credentials, baseUrl }) {
  const appId = typeof credentials?.appId === 'string' ? credentials.appId.trim() : '';
  const apiSecret = typeof credentials?.apiSecret === 'string' ? credentials.apiSecret.trim() : '';
  if (!appId) throw new Error('iFlytek speech needs the App ID from the xfyun console');
  const root = (baseUrl || 'https://api-dx.xf-yun.com').replace(/\/+$/, '');
  const signedPath = (path) => {
    const signed = new URL(xfyunSignedUrl({ url: `${root}${path}`, apiKey, apiSecret, method: 'POST' }));
    return `${path}${signed.search}`;
  };
  const created = await client.json(signedPath(GENERATE_PATHS['iflytek-long-tts']), {
    header: { app_id: appId },
    parameter: {
      dts: {
        vcn: options.voice, language: 'zh',
        speed: options.speed, volume: options.volume, pitch: options.pitch,
        audio: {
          encoding: options.format === 'mp3' ? 'lame' : 'raw',
          sample_rate: options.sampleRate, channels: 1, bit_depth: 16
        },
        pybuf: { encoding: 'utf8', compress: 'raw', format: 'plain' }
      }
    },
    payload: { text: { encoding: 'utf8', compress: 'raw', format: 'plain', text: Buffer.from(prompt, 'utf8').toString('base64') } }
  });
  const code = Number(created?.header?.code);
  if (!Number.isFinite(code) || code !== 0) {
    throw submissionError(`iFlytek speech failed (code ${Number.isFinite(code) ? code : 'unknown'})`, Number.isFinite(code));
  }
  const taskId = created?.header?.task_id;
  if (!taskId) throw new Error('iFlytek speech returned no task ID');
  const result = await client.waitForJob(taskId,
    () => client.jobJson(signedPath(GENERATE_PATHS['iflytek-long-tts-query']), { header: { app_id: appId, task_id: taskId } }),
    {
      state: (value) => String(value?.header?.task_status ?? ''),
      ready: '5', failed: '4', pending: ['1', '3'], interval: 10000
    });
  return client.finalJob(result, () => {
    const encoded = result?.payload?.audio?.audio;
    if (typeof encoded !== 'string' || !encoded) throw new Error('iFlytek speech returned no audio link');
    return client.download(Buffer.from(encoded, 'base64').toString('utf8').trim(), options.format);
  });
}

// ---- ComfyUI and custom request templates ----
async function comfyMedia(kind, { client, model, prompt, workflow, workflowFormat, inputOverrides = [] }) {
  const allowed = kind === 'audio' ? ['mp3', 'wav', 'flac', 'opus', 'ogg', 'aac', 'm4a'] : ['mp4', 'webm', 'mov'];
  if (workflowFormat && !allowed.includes(workflowFormat)) throw new Error('Unsupported ComfyUI output format.');
  const graph = parseMediaWorkflow(workflow);
  const inputs = fillMediaTemplate(graph, { model, prompt });
  for (const { node, key, value } of inputOverrides) {
    if (Object.hasOwn(inputs, node) && Object.hasOwn(inputs[node].inputs || {}, key)) inputs[node].inputs[key] = value;
  }
  const submitted = await client.json(GENERATE_PATHS.comfyui, { prompt: inputs });
  const id = pathId(submitted.prompt_id, 'ComfyUI prompt ID');
  const job = await client.waitForJob(id, async () => {
    const history = await client.jobJson('/history/' + id, undefined, undefined, 4 * MIB);
    return history && Object.hasOwn(history, id) ? history[id] : null;
  }, {
    interval: 1500, ready: 'done', pending: ['queued', 'pending', 'running'],
    state: (entry) => {
      if (!entry) return 'queued';
      const status = String(entry.status?.status_str ?? '').trim().toLowerCase();
      if (status && !['success', 'completed', 'done'].includes(status)) return status;
      return entry.status?.completed === false ? 'queued' : 'done';
    }
  });
  return client.finalJob(job, () => {
    let candidate;
    for (const node of Object.values(job.outputs || {})) {
      for (const files of Object.values(node || {})) {
        if (!Array.isArray(files)) continue;
        for (const file of files) {
          const filename = file?.filename;
          const extension = typeof filename === 'string' ? /\.([a-z0-9]+)$/i.exec(filename)?.[1].toLowerCase() : undefined;
          if (!allowed.includes(extension) || file.type !== 'output') continue;
          const query = new URLSearchParams({ filename, subfolder: file.subfolder || '', type: 'output' });
          const fetchFile = () => client.download('view?' + query, extension, { authenticated: true });
          if (!workflowFormat || extension === workflowFormat) return fetchFile();
          candidate ||= fetchFile;
        }
      }
    }
    if (candidate) return candidate();
    throw new Error('The ComfyUI workflow did not save a supported ' + kind + ' file.');
  });
}

async function customMedia(kind, { client, model, prompt, request, images, imageInput, imageJson, videos, videoInput, videoJson,
  inputOverrides = [], audios, referenceFields }) {
  const { path, body, responseType, responsePath, format } = normalizeMediaRequest(request, kind);
  const imageFormat = kind === 'video' && imageInput !== 'none' && imageInput !== 'json' ? imageInput : undefined;
  const data = customMediaBody({ body, model, prompt, images, imageFormat, imageJson, videos, videoInput, videoJson, inputOverrides,
    audios, referenceFields });
  return client.readOutput(await client.request(path, data), { responseType, responsePath, format });
}

export const GENERATORS = Object.freeze({
  elevenlabs: elevenLabsSpeech,
  'elevenlabs-music': elevenLabsMusic,
  'elevenlabs-sound-effects': elevenLabsSoundEffects,
  'minimax-speech': miniMaxSpeech,
  'minimax-music': miniMaxMusic,
  'google-speech': googleSpeech,
  'openai-compatible-speech': compatibleSpeech,
  'openai-videos': openaiVideos,
  runway: runwayVideo,
  'runway-seedance': runwayVideo,
  'dashscope-video': dashScopeVideo,
  'dashscope-wan3': dashScopeVideo,
  'google-video': googleVideo,
  'seedance-ark': seedanceVideo,
  kling: klingVideo,
  'zhipu-video': zhipuVideo,
  'minimax-video': miniMaxVideo,
  'minimax-video-fast': miniMaxVideo,
  'bailian-tts': bailianSpeech,
  'bailian-music': bailianMusic,
  'bailian-scene-audio': bailianSceneAudio,
  'kling-audio': klingSoundEffects,
  'siliconflow-speech': siliconFlowSpeech,
  'zhipu-speech': zhipuSpeech,
  'doubao-tts': doubaoSpeech,
  'doubao-tts-v3': doubaoSpeechV3,
  'doubao-scene-audio': doubaoSceneAudio,
  'doubao-music': doubaoMusic,
  'tencent-tts': tencentSpeech,
  'tencent-mureka': tencentMurekaMusic,
  'tencent-vod-music': (ctx) => tencentVodAudio('music', ctx),
  'tencent-vod-sfx': (ctx) => tencentVodAudio('sfx', ctx),
  'iflytek-tts': iflytekSpeech,
  'iflytek-long-tts': iflytekLongSpeech,
  'comfyui-audio': (ctx) => comfyMedia('audio', ctx),
  'comfyui-video': (ctx) => comfyMedia('video', ctx),
  'custom-audio': (ctx) => customMedia('audio', ctx),
  'custom-video': (ctx) => customMedia('video', ctx),
  'kokoro-speech': compatibleSpeech,
  'gpt-sovits-speech': gptSoVitsSpeech,
  'cosyvoice-speech': cosyVoiceSpeech,
  'ace-step-music': aceStepMusic,
  'localai-speech': compatibleSpeech,
  'localai-music': localAiSound,
  'localai-sound-effects': localAiSound,
  'vllm-omni-speech': compatibleSpeech,
  'vllm-omni-audio': vllmOmniAudio,
  'mimo-tts': mimoTts,
  'localai-video': localAiVideo,
  'vllm-omni-video': videoApiJob,
  'sglang-video': videoApiJob
});
