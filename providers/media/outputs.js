// Portable output selection: native JSON shapes, URL downloads, and raw binary responses.
import { AUDIO_LIMIT, EXTENSION_MIME, MEDIA_FORMATS, MIB } from './constants.js';
import { decodeMedia, detectedBase64, encodedMedia, mediaExtensionOfFile, mediaResult } from './files.js';
import { pathId, submissionError } from './errors.js';

export const BINARY_OUTPUTS = new Set([
  'elevenlabs', 'elevenlabs-music', 'elevenlabs-sound-effects', 'openai-compatible-speech',
  'siliconflow-speech', 'zhipu-speech', 'kokoro-speech', 'gpt-sovits-speech',
  'localai-speech', 'localai-music', 'localai-sound-effects', 'vllm-omni-speech', 'vllm-omni-audio'
]);

export const OUTPUT_ALIASES = new Map([
  ...[...BINARY_OUTPUTS].map((id) => [id, 'binary']),
  ['minimax-music', 'minimax-speech'],
  ['bailian-music', 'bailian-tts'], ['bailian-scene-audio', 'bailian-tts'],
  ['tencent-vod-sfx', 'tencent-vod-music'],
  ['runway-seedance', 'runway'], ['dashscope-wan3', 'dashscope-video'],
  ['minimax-video-fast', 'minimax-video'],
  ['vllm-omni-video', 'openai-videos'], ['sglang-video', 'openai-videos']
]);

const DEFAULT_EXTENSION = {
  'minimax-speech': 'mp3', 'minimax-music': 'mp3', 'mimo-tts': 'wav',
  'google-speech': 'wav', 'google-video': 'mp4',
  'bailian-tts': 'wav', 'bailian-music': 'mp3', 'bailian-scene-audio': 'wav',
  'tencent-tts': 'mp3', 'tencent-mureka': 'mp3', 'tencent-vod-music': 'mp3', 'tencent-vod-sfx': 'mp3',
  'doubao-tts': 'mp3', 'doubao-scene-audio': 'mp3', 'doubao-music': 'mp3',
  'kling-audio': 'mp3', 'ace-step-music': 'mp3', 'iflytek-tts': 'mp3', 'iflytek-long-tts': 'mp3',
  runway: 'mp4', 'runway-seedance': 'mp4', 'openai-videos': 'mp4',
  'vllm-omni-video': 'mp4', 'sglang-video': 'mp4',
  'dashscope-video': 'mp4', 'dashscope-wan3': 'mp4',
  'seedance-ark': 'mp4', kling: 'mp4', 'zhipu-video': 'mp4',
  'minimax-video': 'mp4', 'minimax-video-fast': 'mp4', 'localai-video': 'mp4'
};

export function googleOutput(result, type) {
  return result?.steps?.filter((step) => step.type === 'model_output')
    .flatMap((step) => step.content ?? []).findLast((entry) => entry.type === type);
}

export function doubaoSceneResult(result, get, format) {
  if (result?.code && result.code !== 20000000) {
    throw submissionError('Doubao audio generation failed (code ' + result.code + ')');
  }
  const extension = format === 'ogg_opus' ? 'ogg' : format;
  return result?.url ? get(result.url, extension) : encodedMedia(result?.audio, 'base64', extension);
}

export function doubaoSpeechResult(result, format) {
  const code = Number(result?.code);
  if (code !== 3000) {
    throw submissionError(`Doubao speech failed (code ${Number.isFinite(code) ? code : 'unknown'})`, Number.isFinite(code));
  }
  return encodedMedia(result?.data, 'base64', format);
}

export async function googleVideoResult(result, ctx) {
  const output = googleOutput(result, 'video');
  if (output?.data) return encodedMedia(output.data, 'base64', 'mp4');
  const match = output?.uri?.match(/(?:^|\/)files\/([a-zA-Z0-9_-]+)(?=[:?#/]|$)/);
  const id = pathId(match?.[1], 'Google video file ID');
  await ctx.waitForJob(id, () => ctx.json(`/files/${id}`), {
    state: (value) => value?.state, ready: 'ACTIVE', pending: ['PROCESSING', 'STATE_UNSPECIFIED']
  });
  return ctx.download(`files/${id}:download?alt=media`, 'mp4', { authenticated: true });
}

function comfyOutput(job, ctx, kind) {
  let candidate;
  for (const node of Object.values(job?.outputs || {})) {
    for (const files of Object.values(node || {})) {
      if (!Array.isArray(files)) continue;
      for (const file of files) {
        const filename = file?.filename;
        const extension = typeof filename === 'string' ? mediaExtensionOfFile(filename) : undefined;
        if (!MEDIA_FORMATS[kind].includes(extension) || file.type !== 'output') continue;
        const query = new URLSearchParams({ filename, subfolder: file.subfolder || '', type: 'output' });
        const fetchFile = () => ctx.download('view?' + query, extension, { authenticated: true });
        if (!ctx.format || extension === ctx.format) return fetchFile();
        candidate ||= fetchFile;
      }
    }
  }
  if (candidate) return candidate();
  throw new Error('The ComfyUI workflow did not save a supported ' + kind + ' file.');
}

// Called for native JSON outputs (and the portable `url` / `base64` forms).
export async function parseProtocolOutput(responseType, result, ctx) {
  const extension = ctx.format || DEFAULT_EXTENSION[responseType];
  const { get, download } = ctx;
  switch (responseType) {
    case 'minimax-speech':
    case 'minimax-music': {
      const code = result?.base_resp?.status_code;
      if (Number.isInteger(code) && code !== 0) throw submissionError(`MiniMax generation failed (code ${code})`);
      const extra = Number.isFinite(Number(result?.extra_info?.audio_length))
        ? { durationSeconds: Number(result.extra_info.audio_length) / 1000 } : {};
      return encodedMedia(result?.data?.audio, 'hex', extension || 'mp3', extra);
    }
    case 'google-speech':
      return encodedMedia(googleOutput(result, 'audio')?.data, 'base64', 'wav');
    case 'mimo-tts': {
      const data = result?.choices?.[0]?.message?.audio?.data;
      if (typeof data !== 'string' || !data) throw new Error('MiMo TTS 响应中没有音频数据（choices[0].message.audio.data 缺失）。');
      return detectedBase64(data, 'audio', extension || 'wav');
    }
    case 'google-video':
      return googleVideoResult(result, ctx);
    case 'bailian-tts':
    case 'bailian-music':
    case 'bailian-scene-audio':
      return get(result?.output?.audio?.url, extension || (responseType === 'bailian-music' ? 'mp3' : 'wav'));
    case 'tencent-tts':
      return encodedMedia(result?.Response?.Audio, 'base64', extension || 'mp3');
    case 'tencent-mureka':
      return get(result?.choices?.[0]?.url, 'mp3');
    case 'tencent-vod-music':
    case 'tencent-vod-sfx':
      return get(result?.Response?.AigcAudioTask?.Output?.AudioInfos?.[0]?.FileUrl, extension || 'mp3');
    case 'doubao-tts':
      return doubaoSpeechResult(result, extension || 'mp3');
    case 'doubao-scene-audio':
      return doubaoSceneResult(result, get, extension || 'mp3');
    case 'doubao-music':
      return get(result?.Result?.SongDetail?.AudioUrl, extension || 'mp3');
    case 'kling-audio': {
      const audio = result?.data?.task_result?.audios?.[0];
      return get(audio?.['url_' + (extension || 'mp3')] || audio?.url_mp3 || audio?.url_wav, extension || 'mp3');
    }
    case 'ace-step-music': {
      const tracks = typeof result?.result === 'string' ? JSON.parse(result.result) : result?.result;
      return get(tracks?.find((track) => track?.status === 1 && track.file)?.file, extension || 'mp3');
    }
    case 'iflytek-long-tts':
      return get(Buffer.from(result?.payload?.audio?.audio || '', 'base64').toString().trim(), extension || 'mp3');
    case 'iflytek-tts': {
      const frames = Array.isArray(result) ? result : [result];
      const chunks = [];
      let remaining = AUDIO_LIMIT;
      for (const frame of frames) {
        if (frame?.code !== undefined && frame.code !== 0) {
          throw submissionError('iFlytek synthesis failed', Number.isInteger(frame.code));
        }
        if (frame?.data?.audio) {
          const piece = decodeMedia(frame.data.audio, 'base64', remaining);
          chunks.push(piece);
          remaining -= piece.length;
        }
        if (frame?.data?.status === 2) return mediaResult(Buffer.concat(chunks), extension || 'mp3');
      }
      throw new Error('iFlytek returned incomplete audio');
    }
    case 'runway':
    case 'runway-seedance':
      return get(result?.output?.[0], 'mp4');
    case 'openai-videos':
    case 'vllm-omni-video':
    case 'sglang-video':
      return get(result?.video_url || result?.url || 'videos/' + pathId(result?.id, 'video ID') + '/content', 'mp4');
    case 'dashscope-video':
    case 'dashscope-wan3':
      return get(result?.output?.results?.[0]?.video_url ?? result?.output?.video_url, 'mp4');
    case 'seedance-ark':
      return get(result?.content?.video_url, 'mp4');
    case 'kling':
      return get(result?.data?.[0]?.outputs?.find((item) => item?.type === 'video')?.url, 'mp4');
    case 'zhipu-video':
      return get(result?.video_result?.[0]?.url, 'mp4');
    case 'minimax-video':
    case 'minimax-video-fast':
      return get(result?.task?.content?.url, 'mp4');
    case 'localai-video':
      return get(result?.data?.[0]?.url, 'mp4');
    case 'comfyui-audio':
    case 'comfyui-video':
      return comfyOutput(result, ctx, responseType === 'comfyui-audio' ? 'audio' : 'video');
    default:
      if (!ctx.responsePath) throw new Error('Unsupported output format: ' + responseType);
      return undefined;
  }
}
