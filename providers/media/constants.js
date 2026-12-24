// Shared protocol constants. Protocol field names follow the upstream APIs;
// the engine itself is an independent implementation.
export const MIB = 1024 * 1024;
export const AUDIO_LIMIT = 32 * MIB;
export const VIDEO_LIMIT = 128 * MIB;
export const MEDIA_OUTPUT_LIMITS = Object.freeze({ audio: AUDIO_LIMIT, video: VIDEO_LIMIT });
export const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
export const DEFAULT_PROMPT_LIMIT = 32000;
export const VIDEO_IMAGE_TOTAL_BYTES = 45 * MIB;
export const VIDEO_IMAGE_MAX_COUNT = 30;
export const VIDEO_IMAGE_INPUTS = Object.freeze(['none', 'url', 'base64', 'data-url', 'json']);
export const VIDEO_IMAGE_MODES = Object.freeze(['first_frame', 'first_last_frames', 'reference']);
export const HTTP_RETURN_FORMATS = Object.freeze(['binary', 'url', 'base64']);
export const JOB_RETURN_FORMATS = Object.freeze(['url', 'base64']);
export const MAX_AUDIO_REFERENCES = 10;
export const RUNWAY_BASE_URL = 'https://api.dev.runwayml.com/v1';
export const RUNWAY_HEADERS = Object.freeze({ 'X-Runway-Version': '2024-11-06' });

export const EXTENSION_MIME = Object.freeze({
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', pcm: 'audio/pcm',
  opus: 'audio/ogg', ogg: 'audio/ogg', aac: 'audio/aac', m4a: 'audio/mp4',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime'
});
export const MEDIA_FORMATS = Object.freeze({
  audio: Object.freeze(['mp3', 'wav', 'flac', 'opus', 'ogg', 'aac', 'm4a']),
  video: Object.freeze(['mp4', 'webm', 'mov'])
});

// Protocol routes relative to each preset's base URL prefix.
export const GENERATE_PATHS = Object.freeze({
  elevenlabs: '/text-to-speech/{voice}',
  'elevenlabs-music': '/music',
  'elevenlabs-sound-effects': '/sound-generation',
  'minimax-speech': '/t2a_v2',
  'minimax-music': '/music_generation',
  'mimo-tts': '/chat/completions',
  'google-speech': '/interactions',
  'openai-compatible-speech': '/audio/speech',
  'kokoro-speech': '/audio/speech',
  'localai-speech': '/audio/speech',
  'localai-music': '/sound-generation',
  'localai-sound-effects': '/sound-generation',
  'vllm-omni-speech': '/audio/speech',
  'vllm-omni-audio': '/audio/generate',
  'gpt-sovits-speech': '/tts',
  'cosyvoice-speech': '/inference_sft',
  'ace-step-music': '/release_task',
  'localai-video': '/video',
  'vllm-omni-video': '/videos',
  'sglang-video': '/videos',
  'openai-videos': '/videos',
  runway: '/text_to_video',
  'dashscope-video': '/services/aigc/video-generation/video-synthesis',
  'seedance-ark': '/contents/generations/tasks',
  kling: '/text-to-video/{model}',
  'zhipu-video': '/videos/generations',
  'minimax-video': '/v2/video_generation',
  'bailian-tts': '/api/v1/services/aigc/multimodal-generation/generation',
  'bailian-music': '/services/audio/music/generation',
  'bailian-scene-audio': '/services/audio/tts/SpeechSynthesizer',
  'siliconflow-speech': '/v1/audio/speech',
  'zhipu-speech': '/audio/speech',
  'doubao-tts': '/api/v1/tts',
  'doubao-tts-v3': '/api/v3/tts/unidirectional/sse',
  'doubao-scene-audio': '/api/v3/tts/create',
  'doubao-music': '/',
  'kling-audio': '/v1/audio/text-to-audio',
  'tencent-tts': '/',
  'tencent-mureka': '/wand/mureka-music/easy-generation',
  'tencent-vod-music': '/',
  'tencent-vod-sfx': '/',
  'iflytek-tts': '/v2/tts',
  'iflytek-long-tts': '/v1/private/dts_create',
  'iflytek-long-tts-query': '/v1/private/dts_query',
  comfyui: '/prompt'
});

// Audio protocols can switch generators for the music / sound-effects modes.
const ELEVENLABS_AUDIO = { speech: 'elevenlabs', music: 'elevenlabs-music', 'sound-effects': 'elevenlabs-sound-effects' };
const MINIMAX_AUDIO = { speech: 'minimax-speech', music: 'minimax-music' };
const LOCALAI_SOUND = { music: 'localai-music', 'sound-effects': 'localai-sound-effects' };
export const AUDIO_GENERATORS = Object.freeze({
  'kokoro-speech': { speech: 'kokoro-speech' },
  'localai-speech': { speech: 'localai-speech' },
  'localai-music': LOCALAI_SOUND,
  'localai-sound-effects': LOCALAI_SOUND,
  'vllm-omni-speech': { speech: 'vllm-omni-speech' },
  'vllm-omni-audio': { 'sound-effects': 'vllm-omni-audio', music: 'vllm-omni-audio' },
  'gpt-sovits-speech': { speech: 'gpt-sovits-speech' },
  'cosyvoice-speech': { speech: 'cosyvoice-speech' },
  'ace-step-music': { music: 'ace-step-music' },
  elevenlabs: ELEVENLABS_AUDIO,
  'elevenlabs-music': ELEVENLABS_AUDIO,
  'elevenlabs-sound-effects': ELEVENLABS_AUDIO,
  'minimax-speech': MINIMAX_AUDIO,
  'minimax-music': MINIMAX_AUDIO,
  'mimo-tts': { speech: 'mimo-tts' },
  'google-speech': { speech: 'google-speech' },
  'bailian-tts': { speech: 'bailian-tts' },
  'siliconflow-speech': { speech: 'siliconflow-speech' },
  'zhipu-speech': { speech: 'zhipu-speech' },
  'doubao-tts': { speech: 'doubao-tts' },
  'doubao-tts-v3': { speech: 'doubao-tts-v3', 'sound-effects': 'doubao-scene-audio' },
  'doubao-scene-audio': { 'sound-effects': 'doubao-scene-audio' },
  'doubao-music': { music: 'doubao-music' },
  'bailian-music': { music: 'bailian-music', 'sound-effects': 'bailian-scene-audio' },
  'bailian-scene-audio': { 'sound-effects': 'bailian-scene-audio' },
  'kling-audio': { 'sound-effects': 'kling-audio' },
  'tencent-tts': { speech: 'tencent-tts' },
  'tencent-mureka': { music: 'tencent-mureka' },
  'tencent-vod-music': { music: 'tencent-vod-music', 'sound-effects': 'tencent-vod-sfx' },
  'tencent-vod-sfx': { 'sound-effects': 'tencent-vod-sfx' },
  'iflytek-tts': { speech: 'iflytek-tts' },
  'iflytek-long-tts': { speech: 'iflytek-long-tts' },
  'openai-compatible-speech': { speech: 'openai-compatible-speech' },
  'comfyui-audio': { speech: 'comfyui-audio', music: 'comfyui-audio', 'sound-effects': 'comfyui-audio' },
  'custom-audio': { speech: 'custom-audio', music: 'custom-audio', 'sound-effects': 'custom-audio' }
});
