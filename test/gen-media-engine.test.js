// Functional tests for the media generation engine. No network: fetch is always stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMedia, validateMediaPrompt, mediaGeneratorId, mediaModelIdOf } from '../providers/media.js';

// Real preset snapshots for the protocols exercised below, injected through deps.presets.
const PRESETS = {
 "minimax-speech": {
  "id": "minimax-speech",
  "kind": "audio",
  "label": "MiniMax",
  "labelZh": "MiniMax · 语音",
  "website": "https://platform.minimax.io/user-center/basic-information/interface-key",
  "baseUrl": "https://api.minimax.io/v1",
  "models": [
   "speech-2.8-hd",
   "speech-2.8-turbo"
  ],
  "catalogModels": [
   "speech-2.8-hd",
   "speech-2.8-turbo",
   "music-3.0",
   "music-2.6"
  ],
  "catalogNames": {
   "speech-2.8-hd": "MiniMax Speech 2.8 HD",
   "speech-2.8-turbo": "MiniMax Speech 2.8 Turbo",
   "music-3.0": "MiniMax Music 3.0",
   "music-2.6": "MiniMax Music 2.6"
  },
  "outputId": "minimax-speech",
  "outputLabel": "JSON · data.audio (Hex)",
  "modelMatchers": [
   {
    "model": "speech-2.8-turbo",
    "pattern": "(?:^|[^a-z0-9])speech[-_.]+2[-_.]+8[-_.]+turbo(?=$|[^a-z0-9])",
    "weight": 13,
    "supported": true
   },
   {
    "model": "speech-2.8-hd",
    "pattern": "(?:^|[^a-z0-9])speech[-_.]+2[-_.]+8[-_.]+hd(?=$|[^a-z0-9])",
    "weight": 10,
    "supported": true
   },
   {
    "model": "music-3.0",
    "pattern": "(?:^|[^a-z0-9])music[-_.]+3[-_.]+0(?=$|[^a-z0-9])",
    "weight": 7,
    "supported": true
   },
   {
    "model": "music-2.6",
    "pattern": "(?:^|[^a-z0-9])music[-_.]+2[-_.]+6(?=$|[^a-z0-9])",
    "weight": 7,
    "supported": true
   }
  ],
  "options": {
   "voice": {
    "label": "Voice",
    "labelZh": "音色",
    "type": "string",
    "maxLength": 2048,
    "default": "English_expressive_narrator",
    "voice": true,
    "labels": {
     "English_expressive_narrator": "Expressive Narrator"
    }
   },
   "format": {
    "label": "Format",
    "labelZh": "格式",
    "type": "string",
    "default": "mp3",
    "choices": [
     "mp3",
     "wav",
     "flac"
    ],
    "labels": {
     "mp3": "MP3",
     "wav": "WAV",
     "flac": "FLAC"
    }
   },
   "speed": {
    "label": "Speed",
    "labelZh": "语速",
    "baselineLabel": "media.normalSpeed",
    "type": "number",
    "default": 1,
    "baseline": 1,
    "min": 0.5,
    "max": 2
   }
  },
  "modelOptionOverrides": {
   "speech-2.8-hd": {
    "emotion": {
     "label": "Emotion",
     "labelZh": "情绪",
     "type": "string",
     "choices": [
      "happy",
      "sad",
      "angry",
      "fearful",
      "disgusted",
      "surprised",
      "calm"
     ],
     "picker": false
    }
   },
   "speech-2.8-turbo": {
    "emotion": {
     "label": "Emotion",
     "labelZh": "情绪",
     "type": "string",
     "choices": [
      "happy",
      "sad",
      "angry",
      "fearful",
      "disgusted",
      "surprised",
      "calm"
     ],
     "picker": false
    }
   }
  },
  "source": "catalog",
  "returnFormats": [
   "binary",
   "url",
   "base64",
   "minimax-speech",
   "google-speech",
   "bailian-tts",
   "kling-audio",
   "doubao-tts",
   "doubao-tts-v3",
   "doubao-scene-audio",
   "doubao-music",
   "tencent-tts",
   "tencent-mureka",
   "tencent-vod-music",
   "iflytek-tts",
   "iflytek-long-tts",
   "comfyui-audio",
   "cosyvoice-speech",
   "ace-step-music"
  ],
  "defaultAuth": {
   "mode": "bearer"
  },
  "generatePath": "/t2a_v2",
  "credentials": [],
  "keyRequired": false,
  "defaultAudioType": "speech",
  "audioTypes": {
   "speech": {
    "models": [
     "speech-2.8-hd",
     "speech-2.8-turbo"
    ],
    "options": {
     "voice": {
      "label": "Voice",
      "labelZh": "音色",
      "type": "string",
      "maxLength": 2048,
      "default": "English_expressive_narrator",
      "voice": true,
      "labels": {
       "English_expressive_narrator": "Expressive Narrator"
      }
     },
     "format": {
      "label": "Format",
      "labelZh": "格式",
      "type": "string",
      "default": "mp3",
      "choices": [
       "mp3",
       "wav",
       "flac"
      ],
      "labels": {
       "mp3": "MP3",
       "wav": "WAV",
       "flac": "FLAC"
      }
     },
     "speed": {
      "label": "Speed",
      "labelZh": "语速",
      "baselineLabel": "media.normalSpeed",
      "type": "number",
      "default": 1,
      "baseline": 1,
      "min": 0.5,
      "max": 2
     }
    },
    "audioReferenceField": true,
    "generatePath": "/t2a_v2",
    "outputId": "minimax-speech",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   },
   "music": {
    "models": [
     "music-3.0",
     "music-2.6"
    ],
    "options": {
     "lyrics": {
      "label": "Lyrics",
      "labelZh": "歌词",
      "type": "string",
      "maxLength": 3500
     },
     "instrumental": {
      "label": "Instrumental",
      "labelZh": "纯音乐",
      "type": "boolean",
      "default": false
     },
     "format": {
      "label": "Format",
      "labelZh": "格式",
      "type": "string",
      "default": "mp3",
      "choices": [
       "mp3",
       "wav"
      ],
      "labels": {
       "mp3": "MP3",
       "wav": "WAV"
      }
     }
    },
    "audioReferenceField": true,
    "generatePath": "/music_generation",
    "outputId": "minimax-speech",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   }
  },
  "speechDelivery": {
   "mode": "emotion",
   "models": [
    "speech-2.8-hd",
    "speech-2.8-turbo"
   ],
   "option": "emotion"
  },
  "catalogVisible": true
 },
 "minimax-music": {
  "id": "minimax-music",
  "kind": "audio",
  "label": "MiniMax · Music",
  "labelZh": "MiniMax · 音乐",
  "website": "https://platform.minimax.io/user-center/basic-information/interface-key",
  "baseUrl": "https://api.minimax.io/v1",
  "models": [
   "music-3.0",
   "music-2.6"
  ],
  "catalogModels": [
   "speech-2.8-hd",
   "speech-2.8-turbo",
   "music-3.0",
   "music-2.6"
  ],
  "catalogNames": {
   "speech-2.8-hd": "MiniMax Speech 2.8 HD",
   "speech-2.8-turbo": "MiniMax Speech 2.8 Turbo",
   "music-3.0": "MiniMax Music 3.0",
   "music-2.6": "MiniMax Music 2.6"
  },
  "outputId": "minimax-speech",
  "modelMatchers": [
   {
    "model": "speech-2.8-turbo",
    "pattern": "(?:^|[^a-z0-9])speech[-_.]+2[-_.]+8[-_.]+turbo(?=$|[^a-z0-9])",
    "weight": 13,
    "supported": true
   },
   {
    "model": "speech-2.8-hd",
    "pattern": "(?:^|[^a-z0-9])speech[-_.]+2[-_.]+8[-_.]+hd(?=$|[^a-z0-9])",
    "weight": 10,
    "supported": true
   },
   {
    "model": "music-3.0",
    "pattern": "(?:^|[^a-z0-9])music[-_.]+3[-_.]+0(?=$|[^a-z0-9])",
    "weight": 7,
    "supported": true
   },
   {
    "model": "music-2.6",
    "pattern": "(?:^|[^a-z0-9])music[-_.]+2[-_.]+6(?=$|[^a-z0-9])",
    "weight": 7,
    "supported": true
   }
  ],
  "options": {
   "lyrics": {
    "label": "Lyrics",
    "labelZh": "歌词",
    "type": "string",
    "maxLength": 3500
   },
   "instrumental": {
    "label": "Instrumental",
    "labelZh": "纯音乐",
    "type": "boolean",
    "default": false
   },
   "format": {
    "label": "Format",
    "labelZh": "格式",
    "type": "string",
    "default": "mp3",
    "choices": [
     "mp3",
     "wav"
    ],
    "labels": {
     "mp3": "MP3",
     "wav": "WAV"
    }
   }
  },
  "source": "catalog",
  "returnFormats": [
   "binary",
   "url",
   "base64",
   "minimax-speech",
   "google-speech",
   "bailian-tts",
   "kling-audio",
   "doubao-tts",
   "doubao-tts-v3",
   "doubao-scene-audio",
   "doubao-music",
   "tencent-tts",
   "tencent-mureka",
   "tencent-vod-music",
   "iflytek-tts",
   "iflytek-long-tts",
   "comfyui-audio",
   "cosyvoice-speech",
   "ace-step-music"
  ],
  "defaultAuth": {
   "mode": "bearer"
  },
  "generatePath": "/music_generation",
  "credentials": [],
  "keyRequired": false,
  "defaultAudioType": "music",
  "audioTypes": {
   "speech": {
    "models": [
     "speech-2.8-hd",
     "speech-2.8-turbo"
    ],
    "options": {
     "voice": {
      "label": "Voice",
      "labelZh": "音色",
      "type": "string",
      "maxLength": 2048,
      "default": "English_expressive_narrator",
      "voice": true,
      "labels": {
       "English_expressive_narrator": "Expressive Narrator"
      }
     },
     "format": {
      "label": "Format",
      "labelZh": "格式",
      "type": "string",
      "default": "mp3",
      "choices": [
       "mp3",
       "wav",
       "flac"
      ],
      "labels": {
       "mp3": "MP3",
       "wav": "WAV",
       "flac": "FLAC"
      }
     },
     "speed": {
      "label": "Speed",
      "labelZh": "语速",
      "baselineLabel": "media.normalSpeed",
      "type": "number",
      "default": 1,
      "baseline": 1,
      "min": 0.5,
      "max": 2
     }
    },
    "audioReferenceField": true,
    "generatePath": "/t2a_v2",
    "outputId": "minimax-speech",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   },
   "music": {
    "models": [
     "music-3.0",
     "music-2.6"
    ],
    "options": {
     "lyrics": {
      "label": "Lyrics",
      "labelZh": "歌词",
      "type": "string",
      "maxLength": 3500
     },
     "instrumental": {
      "label": "Instrumental",
      "labelZh": "纯音乐",
      "type": "boolean",
      "default": false
     },
     "format": {
      "label": "Format",
      "labelZh": "格式",
      "type": "string",
      "default": "mp3",
      "choices": [
       "mp3",
       "wav"
      ],
      "labels": {
       "mp3": "MP3",
       "wav": "WAV"
      }
     }
    },
    "audioReferenceField": true,
    "generatePath": "/music_generation",
    "outputId": "minimax-speech",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   }
  },
  "speechDelivery": {
   "mode": "emotion",
   "models": [
    "speech-2.8-hd",
    "speech-2.8-turbo"
   ],
   "option": "emotion"
  },
  "catalogVisible": false
 },
 "minimax-video": {
  "id": "minimax-video",
  "kind": "video",
  "label": "MiniMax · Hailuo",
  "labelZh": "MiniMax · 海螺",
  "website": "https://platform.minimax.cn/user-center/basic-information/interface-key",
  "baseUrl": "https://api.minimax.cn",
  "models": [
   "MiniMax-H3"
  ],
  "catalogModels": [
   "MiniMax-H3"
  ],
  "catalogNames": {
   "MiniMax-H3": "MiniMax H3"
  },
  "protocolId": "minimax-video",
  "protocolLabel": "MiniMax Video",
  "outputId": "minimax-video",
  "modelMatchers": [
   {
    "model": "MiniMax-H3-Highspeed",
    "pattern": "(?:^|[^a-z0-9])MiniMax[-_.]+H3[-_.]+Highspeed(?=$|[^a-z0-9])",
    "weight": 18,
    "supported": false
   },
   {
    "model": "MiniMax-H3-Lite",
    "pattern": "(?:^|[^a-z0-9])MiniMax[-_.]+H3[-_.]+Lite(?=$|[^a-z0-9])",
    "weight": 13,
    "supported": false
   },
   {
    "model": "MiniMax-H3-Max",
    "pattern": "(?:^|[^a-z0-9])MiniMax[-_.]+H3[-_.]+Max(?=$|[^a-z0-9])",
    "weight": 12,
    "supported": false
   },
   {
    "model": "MiniMax-H3",
    "pattern": "(?:^|[^a-z0-9])MiniMax[-_.]+H3(?=$|[^a-z0-9])",
    "weight": 9,
    "supported": true
   }
  ],
  "options": {
   "resolution": {
    "label": "Resolution",
    "labelZh": "分辨率",
    "group": "size",
    "type": "string",
    "default": "768P",
    "choices": [
     "768P",
     "2K"
    ]
   },
   "duration": {
    "label": "Duration (seconds)",
    "labelZh": "时长（秒）",
    "type": "number",
    "default": 6,
    "min": 4,
    "max": 15,
    "integer": true
   },
   "ratio": {
    "label": "Aspect ratio",
    "labelZh": "宽高比",
    "group": "size",
    "type": "string",
    "default": "16:9",
    "choices": [
     "16:9",
     "9:16",
     "1:1",
     "4:3",
     "3:4",
     "21:9"
    ]
   }
  },
  "referenceNames": {
   "image": "image_url",
   "video": "video_url"
  },
  "imageModes": {
   "MiniMax-H3": {
    "first_frame": 1,
    "first_last_frames": 2,
    "reference": 9
   }
  },
  "videoReferences": {
   "MiniMax-H3": {
    "maxCount": 3,
    "imageModes": [
     "reference"
    ],
    "supportsLocal": true,
    "assetScheme": "mm_file",
    "formats": [
     "mp4"
    ],
    "maxLocalBytes": 47185920,
    "minSeconds": 2,
    "maxSeconds": 15,
    "maxTotalSeconds": 15
   }
  },
  "imageInputs": {
   "MiniMax-H3": "data-url"
  },
  "source": "catalog",
  "returnFormats": [
   "url",
   "base64",
   "minimax-video",
   "openai-videos",
   "runway",
   "dashscope-video",
   "google-video",
   "seedance-ark",
   "kling",
   "zhipu-video",
   "comfyui-video",
   "localai-video"
  ],
  "defaultAuth": {
   "mode": "bearer"
  },
  "generatePath": "/v2/video_generation",
  "credentials": [],
  "keyRequired": false
 },
 "minimax-video-fast": {
  "id": "minimax-video-fast",
  "kind": "video",
  "label": "MiniMax · Hailuo Fast",
  "labelZh": "MiniMax · 海螺 极速",
  "website": "https://platform.minimax.cn/user-center/basic-information/interface-key",
  "baseUrl": "https://api.minimax.cn",
  "models": [
   "MiniMax-H3-Highspeed",
   "MiniMax-H3-Lite",
   "MiniMax-H3-Max"
  ],
  "catalogModels": [
   "MiniMax-H3-Highspeed",
   "MiniMax-H3-Lite",
   "MiniMax-H3-Max"
  ],
  "catalogNames": {
   "MiniMax-H3-Highspeed": "MiniMax H3 Highspeed",
   "MiniMax-H3-Lite": "MiniMax H3 Lite",
   "MiniMax-H3-Max": "MiniMax H3 Max"
  },
  "protocolId": "minimax-video",
  "protocolLabel": "MiniMax Video",
  "outputId": "minimax-video",
  "modelMatchers": [
   {
    "model": "MiniMax-H3-Highspeed",
    "pattern": "(?:^|[^a-z0-9])MiniMax[-_.]+H3[-_.]+Highspeed(?=$|[^a-z0-9])",
    "weight": 18,
    "supported": true
   },
   {
    "model": "MiniMax-H3-Lite",
    "pattern": "(?:^|[^a-z0-9])MiniMax[-_.]+H3[-_.]+Lite(?=$|[^a-z0-9])",
    "weight": 13,
    "supported": true
   },
   {
    "model": "MiniMax-H3-Max",
    "pattern": "(?:^|[^a-z0-9])MiniMax[-_.]+H3[-_.]+Max(?=$|[^a-z0-9])",
    "weight": 12,
    "supported": true
   }
  ],
  "options": {
   "resolution": {
    "label": "Resolution",
    "labelZh": "分辨率",
    "group": "size",
    "type": "string",
    "default": "768P",
    "choices": [
     "768P",
     "480P"
    ]
   },
   "duration": {
    "label": "Duration (seconds)",
    "labelZh": "时长（秒）",
    "type": "number",
    "default": 5,
    "min": 5,
    "max": 15,
    "integer": true
   },
   "ratio": {
    "label": "Aspect ratio",
    "labelZh": "宽高比",
    "group": "size",
    "type": "string",
    "default": "16:9",
    "choices": [
     "16:9",
     "9:16",
     "1:1",
     "4:3",
     "3:4",
     "21:9"
    ]
   }
  },
  "referenceNames": {
   "image": "image_url",
   "video": "video_url"
  },
  "imageModes": {
   "MiniMax-H3-Highspeed": {
    "first_frame": 1,
    "first_last_frames": 2,
    "reference": 9
   },
   "MiniMax-H3-Lite": {
    "first_frame": 1,
    "first_last_frames": 2,
    "reference": 9
   },
   "MiniMax-H3-Max": {
    "first_frame": 1,
    "first_last_frames": 2,
    "reference": 9
   }
  },
  "videoReferences": {
   "MiniMax-H3-Highspeed": {
    "maxCount": 3,
    "imageModes": [
     "reference"
    ],
    "supportsLocal": true,
    "assetScheme": "mm_file",
    "formats": [
     "mp4"
    ],
    "maxLocalBytes": 47185920,
    "minSeconds": 2,
    "maxSeconds": 15,
    "maxTotalSeconds": 15
   },
   "MiniMax-H3-Lite": {
    "maxCount": 3,
    "imageModes": [
     "reference"
    ],
    "supportsLocal": true,
    "assetScheme": "mm_file",
    "formats": [
     "mp4"
    ],
    "maxLocalBytes": 47185920,
    "minSeconds": 2,
    "maxSeconds": 15,
    "maxTotalSeconds": 15
   },
   "MiniMax-H3-Max": {
    "maxCount": 3,
    "imageModes": [
     "reference"
    ],
    "supportsLocal": true,
    "assetScheme": "mm_file",
    "formats": [
     "mp4"
    ],
    "maxLocalBytes": 47185920,
    "minSeconds": 2,
    "maxSeconds": 15,
    "maxTotalSeconds": 15
   }
  },
  "imageInputs": {
   "MiniMax-H3-Highspeed": "data-url",
   "MiniMax-H3-Lite": "data-url",
   "MiniMax-H3-Max": "data-url"
  },
  "source": "catalog",
  "returnFormats": [
   "url",
   "base64",
   "minimax-video",
   "openai-videos",
   "runway",
   "dashscope-video",
   "google-video",
   "seedance-ark",
   "kling",
   "zhipu-video",
   "comfyui-video",
   "localai-video"
  ],
  "defaultAuth": {
   "mode": "bearer"
  },
  "generatePath": "/v2/video_generation",
  "credentials": [],
  "keyRequired": false
 },
 "elevenlabs": {
  "id": "elevenlabs",
  "kind": "audio",
  "label": "ElevenLabs",
  "website": "https://elevenlabs.io/app/settings/api-keys",
  "baseUrl": "https://api.elevenlabs.io/v1",
  "models": [
   "eleven_v4",
   "eleven_multilingual_v2",
   "eleven_flash_v2_5",
   "eleven_v3"
  ],
  "catalogModels": [
   "eleven_v4",
   "eleven_multilingual_v2",
   "eleven_flash_v2_5",
   "eleven_v3",
   "music_v2_5",
   "music_v2",
   "eleven_text_to_sound_v3",
   "eleven_text_to_sound_v2"
  ],
  "catalogNames": {
   "eleven_v4": "Eleven v4",
   "eleven_multilingual_v2": "Eleven Multilingual v2",
   "eleven_flash_v2_5": "Eleven Flash v2.5",
   "eleven_v3": "Eleven v3",
   "music_v2_5": "Eleven Music v2.5",
   "music_v2": "Eleven Music v2",
   "eleven_text_to_sound_v3": "Eleven Sound Effects v3",
   "eleven_text_to_sound_v2": "Eleven Sound Effects v2"
  },
  "outputId": "binary",
  "modelMatchers": [
   {
    "model": "eleven_multilingual_v2",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+multilingual[-_.]+v2(?=$|[^a-z0-9])",
    "weight": 20,
    "supported": true
   },
   {
    "model": "eleven_text_to_sound_v3",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+text[-_.]+to[-_.]+sound[-_.]+v3(?=$|[^a-z0-9])",
    "weight": 19,
    "supported": true
   },
   {
    "model": "eleven_text_to_sound_v2",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+text[-_.]+to[-_.]+sound[-_.]+v2(?=$|[^a-z0-9])",
    "weight": 19,
    "supported": true
   },
   {
    "model": "eleven_flash_v2_5",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+flash[-_.]+v2[-_.]+5(?=$|[^a-z0-9])",
    "weight": 14,
    "supported": true
   },
   {
    "model": "eleven_v4",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+v4(?=$|[^a-z0-9])",
    "weight": 8,
    "supported": true
   },
   {
    "model": "eleven_v3",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+v3(?=$|[^a-z0-9])",
    "weight": 8,
    "supported": true
   },
   {
    "model": "music_v2_5",
    "pattern": "(?:^|[^a-z0-9])music[-_.]+v2[-_.]+5(?=$|[^a-z0-9])",
    "weight": 8,
    "supported": true
   },
   {
    "model": "music_v2",
    "pattern": "(?:^|[^a-z0-9])music[-_.]+v2(?=$|[^a-z0-9])",
    "weight": 7,
    "supported": true
   }
  ],
  "options": {
   "voice": {
    "label": "Voice",
    "labelZh": "音色",
    "type": "string",
    "maxLength": 2048,
    "default": "JBFqnCBsd6RMkjVDRZzb",
    "voice": true,
    "labels": {
     "JBFqnCBsd6RMkjVDRZzb": "George"
    }
   },
   "format": {
    "label": "Format",
    "labelZh": "格式",
    "type": "string",
    "default": "mp3_44100_128",
    "choices": [
     "mp3_44100_128",
     "mp3_44100_64"
    ],
    "labels": {
     "mp3_44100_128": "MP3 · 44.1 kHz · 128 kbps",
     "mp3_44100_64": "MP3 · 44.1 kHz · 64 kbps"
    }
   }
  },
  "source": "catalog",
  "returnFormats": [
   "binary",
   "url",
   "base64",
   "minimax-speech",
   "google-speech",
   "bailian-tts",
   "kling-audio",
   "doubao-tts",
   "doubao-tts-v3",
   "doubao-scene-audio",
   "doubao-music",
   "tencent-tts",
   "tencent-mureka",
   "tencent-vod-music",
   "iflytek-tts",
   "iflytek-long-tts",
   "comfyui-audio",
   "cosyvoice-speech",
   "ace-step-music"
  ],
  "defaultAuth": {
   "mode": "custom",
   "header": "xi-api-key"
  },
  "generatePath": "/text-to-speech/{voice}",
  "modelsPath": "/models",
  "credentials": [],
  "keyRequired": false,
  "defaultAudioType": "speech",
  "audioTypes": {
   "speech": {
    "models": [
     "eleven_v4",
     "eleven_multilingual_v2",
     "eleven_flash_v2_5",
     "eleven_v3"
    ],
    "options": {
     "voice": {
      "label": "Voice",
      "labelZh": "音色",
      "type": "string",
      "maxLength": 2048,
      "default": "JBFqnCBsd6RMkjVDRZzb",
      "voice": true,
      "labels": {
       "JBFqnCBsd6RMkjVDRZzb": "George"
      }
     },
     "format": {
      "label": "Format",
      "labelZh": "格式",
      "type": "string",
      "default": "mp3_44100_128",
      "choices": [
       "mp3_44100_128",
       "mp3_44100_64"
      ],
      "labels": {
       "mp3_44100_128": "MP3 · 44.1 kHz · 128 kbps",
       "mp3_44100_64": "MP3 · 44.1 kHz · 64 kbps"
      }
     }
    },
    "audioReferenceField": true,
    "generatePath": "/text-to-speech/{voice}",
    "outputId": "binary",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   },
   "music": {
    "models": [
     "music_v2_5",
     "music_v2"
    ],
    "options": {
     "duration": {
      "label": "Duration (seconds)",
      "labelZh": "时长（秒）",
      "type": "number",
      "min": 3,
      "max": 600,
      "integer": true,
      "defaultLabel": "media.durationFromPrompt"
     },
     "instrumental": {
      "label": "Instrumental",
      "labelZh": "纯音乐",
      "type": "boolean",
      "default": false
     }
    },
    "audioReferenceField": true,
    "generatePath": "/music",
    "outputId": "binary",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   },
   "sound-effects": {
    "models": [
     "eleven_text_to_sound_v3",
     "eleven_text_to_sound_v2"
    ],
    "options": {
     "duration": {
      "label": "Duration (seconds)",
      "labelZh": "时长（秒）",
      "type": "number",
      "min": 0.5,
      "max": 30,
      "integer": false,
      "defaultLabel": "media.durationFromPrompt"
     },
     "loop": {
      "label": "Loop",
      "labelZh": "循环",
      "type": "boolean",
      "default": false
     },
     "promptInfluence": {
      "label": "Prompt influence",
      "labelZh": "提示词影响",
      "type": "number",
      "min": 0,
      "max": 1,
      "default": 0.3
     },
     "format": {
      "label": "Format",
      "labelZh": "格式",
      "type": "string",
      "default": "mp3_44100_128",
      "choices": [
       "mp3_44100_128",
       "mp3_44100_64"
      ],
      "labels": {
       "mp3_44100_128": "MP3 · 44.1 kHz · 128 kbps",
       "mp3_44100_64": "MP3 · 44.1 kHz · 64 kbps"
      }
     }
    },
    "audioReferenceField": true,
    "generatePath": "/sound-generation",
    "outputId": "binary",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   }
  },
  "speechDelivery": {
   "mode": "tags",
   "models": [
    "eleven_v4",
    "eleven_v4_turbo",
    "eleven_v3"
   ]
  },
  "catalogVisible": true
 },
 "elevenlabs-music": {
  "id": "elevenlabs-music",
  "kind": "audio",
  "label": "ElevenLabs · Music",
  "website": "https://elevenlabs.io/app/settings/api-keys",
  "baseUrl": "https://api.elevenlabs.io/v1",
  "models": [
   "music_v2_5",
   "music_v2"
  ],
  "catalogModels": [
   "eleven_v4",
   "eleven_multilingual_v2",
   "eleven_flash_v2_5",
   "eleven_v3",
   "music_v2_5",
   "music_v2",
   "eleven_text_to_sound_v3",
   "eleven_text_to_sound_v2"
  ],
  "catalogNames": {
   "eleven_v4": "Eleven v4",
   "eleven_multilingual_v2": "Eleven Multilingual v2",
   "eleven_flash_v2_5": "Eleven Flash v2.5",
   "eleven_v3": "Eleven v3",
   "music_v2_5": "Eleven Music v2.5",
   "music_v2": "Eleven Music v2",
   "eleven_text_to_sound_v3": "Eleven Sound Effects v3",
   "eleven_text_to_sound_v2": "Eleven Sound Effects v2"
  },
  "outputId": "binary",
  "modelMatchers": [
   {
    "model": "eleven_multilingual_v2",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+multilingual[-_.]+v2(?=$|[^a-z0-9])",
    "weight": 20,
    "supported": true
   },
   {
    "model": "eleven_text_to_sound_v3",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+text[-_.]+to[-_.]+sound[-_.]+v3(?=$|[^a-z0-9])",
    "weight": 19,
    "supported": true
   },
   {
    "model": "eleven_text_to_sound_v2",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+text[-_.]+to[-_.]+sound[-_.]+v2(?=$|[^a-z0-9])",
    "weight": 19,
    "supported": true
   },
   {
    "model": "eleven_flash_v2_5",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+flash[-_.]+v2[-_.]+5(?=$|[^a-z0-9])",
    "weight": 14,
    "supported": true
   },
   {
    "model": "eleven_v4",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+v4(?=$|[^a-z0-9])",
    "weight": 8,
    "supported": true
   },
   {
    "model": "eleven_v3",
    "pattern": "(?:^|[^a-z0-9])eleven[-_.]+v3(?=$|[^a-z0-9])",
    "weight": 8,
    "supported": true
   },
   {
    "model": "music_v2_5",
    "pattern": "(?:^|[^a-z0-9])music[-_.]+v2[-_.]+5(?=$|[^a-z0-9])",
    "weight": 8,
    "supported": true
   },
   {
    "model": "music_v2",
    "pattern": "(?:^|[^a-z0-9])music[-_.]+v2(?=$|[^a-z0-9])",
    "weight": 7,
    "supported": true
   }
  ],
  "options": {
   "duration": {
    "label": "Duration (seconds)",
    "labelZh": "时长（秒）",
    "type": "number",
    "min": 3,
    "max": 600,
    "integer": true,
    "defaultLabel": "media.durationFromPrompt"
   },
   "instrumental": {
    "label": "Instrumental",
    "labelZh": "纯音乐",
    "type": "boolean",
    "default": false
   }
  },
  "source": "catalog",
  "returnFormats": [
   "binary",
   "url",
   "base64",
   "minimax-speech",
   "google-speech",
   "bailian-tts",
   "kling-audio",
   "doubao-tts",
   "doubao-tts-v3",
   "doubao-scene-audio",
   "doubao-music",
   "tencent-tts",
   "tencent-mureka",
   "tencent-vod-music",
   "iflytek-tts",
   "iflytek-long-tts",
   "comfyui-audio",
   "cosyvoice-speech",
   "ace-step-music"
  ],
  "defaultAuth": {
   "mode": "custom",
   "header": "xi-api-key"
  },
  "generatePath": "/music",
  "credentials": [],
  "keyRequired": false,
  "defaultAudioType": "music",
  "audioTypes": {
   "speech": {
    "models": [
     "eleven_v4",
     "eleven_multilingual_v2",
     "eleven_flash_v2_5",
     "eleven_v3"
    ],
    "options": {
     "voice": {
      "label": "Voice",
      "labelZh": "音色",
      "type": "string",
      "maxLength": 2048,
      "default": "JBFqnCBsd6RMkjVDRZzb",
      "voice": true,
      "labels": {
       "JBFqnCBsd6RMkjVDRZzb": "George"
      }
     },
     "format": {
      "label": "Format",
      "labelZh": "格式",
      "type": "string",
      "default": "mp3_44100_128",
      "choices": [
       "mp3_44100_128",
       "mp3_44100_64"
      ],
      "labels": {
       "mp3_44100_128": "MP3 · 44.1 kHz · 128 kbps",
       "mp3_44100_64": "MP3 · 44.1 kHz · 64 kbps"
      }
     }
    },
    "audioReferenceField": true,
    "generatePath": "/text-to-speech/{voice}",
    "outputId": "binary",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   },
   "music": {
    "models": [
     "music_v2_5",
     "music_v2"
    ],
    "options": {
     "duration": {
      "label": "Duration (seconds)",
      "labelZh": "时长（秒）",
      "type": "number",
      "min": 3,
      "max": 600,
      "integer": true,
      "defaultLabel": "media.durationFromPrompt"
     },
     "instrumental": {
      "label": "Instrumental",
      "labelZh": "纯音乐",
      "type": "boolean",
      "default": false
     }
    },
    "audioReferenceField": true,
    "generatePath": "/music",
    "outputId": "binary",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   },
   "sound-effects": {
    "models": [
     "eleven_text_to_sound_v3",
     "eleven_text_to_sound_v2"
    ],
    "options": {
     "duration": {
      "label": "Duration (seconds)",
      "labelZh": "时长（秒）",
      "type": "number",
      "min": 0.5,
      "max": 30,
      "integer": false,
      "defaultLabel": "media.durationFromPrompt"
     },
     "loop": {
      "label": "Loop",
      "labelZh": "循环",
      "type": "boolean",
      "default": false
     },
     "promptInfluence": {
      "label": "Prompt influence",
      "labelZh": "提示词影响",
      "type": "number",
      "min": 0,
      "max": 1,
      "default": 0.3
     },
     "format": {
      "label": "Format",
      "labelZh": "格式",
      "type": "string",
      "default": "mp3_44100_128",
      "choices": [
       "mp3_44100_128",
       "mp3_44100_64"
      ],
      "labels": {
       "mp3_44100_128": "MP3 · 44.1 kHz · 128 kbps",
       "mp3_44100_64": "MP3 · 44.1 kHz · 64 kbps"
      }
     }
    },
    "audioReferenceField": true,
    "generatePath": "/sound-generation",
    "outputId": "binary",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   }
  },
  "speechDelivery": {
   "mode": "tags",
   "models": [
    "eleven_v4",
    "eleven_v4_turbo",
    "eleven_v3"
   ]
  },
  "catalogVisible": false
 },
 "openai-compatible-speech": {
  "id": "openai-compatible-speech",
  "kind": "audio",
  "label": "OpenAI-compatible · Speech",
  "baseUrl": "",
  "models": [],
  "catalogModels": [],
  "catalogNames": {},
  "protocolId": "openai-compatible-speech",
  "protocolLabel": "OpenAI Audio Speech",
  "outputId": "binary",
  "modelMatchers": [],
  "options": {
   "voice": {
    "label": "Voice",
    "labelZh": "音色",
    "type": "string",
    "maxLength": 2048,
    "default": "alloy",
    "voice": true,
    "labels": {
     "alloy": "Alloy"
    }
   },
   "format": {
    "label": "Format",
    "labelZh": "格式",
    "type": "string",
    "default": "mp3",
    "choices": [
     "mp3",
     "wav",
     "flac",
     "opus",
     "aac"
    ],
    "labels": {
     "mp3": "MP3",
     "wav": "WAV",
     "flac": "FLAC",
     "opus": "Opus",
     "aac": "AAC"
    }
   },
   "instructions": {
    "label": "Speech instructions",
    "labelZh": "说话要求",
    "type": "string",
    "maxLength": 4096,
    "picker": false
   },
   "speed": {
    "label": "Speed",
    "labelZh": "语速",
    "baselineLabel": "media.normalSpeed",
    "type": "number",
    "baseline": 1,
    "min": 0.25,
    "max": 4
   }
  },
  "optionalKey": true,
  "source": "custom",
  "returnFormats": [
   "binary",
   "url",
   "base64",
   "minimax-speech",
   "google-speech",
   "bailian-tts",
   "kling-audio",
   "doubao-tts",
   "doubao-tts-v3",
   "doubao-scene-audio",
   "doubao-music",
   "tencent-tts",
   "tencent-mureka",
   "tencent-vod-music",
   "iflytek-tts",
   "iflytek-long-tts",
   "comfyui-audio",
   "cosyvoice-speech",
   "ace-step-music"
  ],
  "defaultAuth": {
   "mode": "bearer"
  },
  "generatePath": "/audio/speech",
  "modelsPath": "/models",
  "credentials": [],
  "keyRequired": false,
  "defaultAudioType": "speech",
  "audioTypes": {
   "speech": {
    "models": [],
    "options": {
     "voice": {
      "label": "Voice",
      "labelZh": "音色",
      "type": "string",
      "maxLength": 2048,
      "default": "alloy",
      "voice": true,
      "labels": {
       "alloy": "Alloy"
      }
     },
     "format": {
      "label": "Format",
      "labelZh": "格式",
      "type": "string",
      "default": "mp3",
      "choices": [
       "mp3",
       "wav",
       "flac",
       "opus",
       "aac"
      ],
      "labels": {
       "mp3": "MP3",
       "wav": "WAV",
       "flac": "FLAC",
       "opus": "Opus",
       "aac": "AAC"
      }
     },
     "instructions": {
      "label": "Speech instructions",
      "labelZh": "说话要求",
      "type": "string",
      "maxLength": 4096,
      "picker": false
     },
     "speed": {
      "label": "Speed",
      "labelZh": "语速",
      "baselineLabel": "media.normalSpeed",
      "type": "number",
      "baseline": 1,
      "min": 0.25,
      "max": 4
     }
    },
    "audioReferenceField": true,
    "generatePath": "/audio/speech",
    "outputId": "binary",
    "returnFormats": [
     "binary",
     "url",
     "base64",
     "minimax-speech",
     "google-speech",
     "bailian-tts",
     "kling-audio",
     "doubao-tts",
     "doubao-tts-v3",
     "doubao-scene-audio",
     "doubao-music",
     "tencent-tts",
     "tencent-mureka",
     "tencent-vod-music",
     "iflytek-tts",
     "iflytek-long-tts",
     "comfyui-audio",
     "cosyvoice-speech",
     "ace-step-music"
    ]
   }
  },
  "speechDelivery": {
   "mode": "instructions",
   "manual": true,
   "pattern": "(?:^|[^a-z\\d])gpt[-_.]4o[-_.]mini[-_.]tts(?=$|[^a-z\\d])",
   "option": "instructions"
  },
  "catalogVisible": true
 }
};

const API_KEY = 'test-fake-key';
const CREDENTIAL_SECRET = 'cred-secret-value-123';

function jsonReply(value, status = 200, headers = {}) {
  return { status, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(value) };
}

function binaryReply(bytes, contentType, status = 200) {
  return { status, headers: contentType ? { 'content-type': contentType } : {}, body: bytes };
}

function makeFetch(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? init.body : undefined;
    let json;
    if (body) { try { json = JSON.parse(body); } catch { json = undefined; } }
    const call = { url: String(url), method, headers: init.headers || {}, body, json, rawBody: init.body };
    calls.push(call);
    const route = routes.find((candidate) => (candidate.match
      ? candidate.match(call, calls)
      : (candidate.method || 'GET') === method && candidate.url === call.url));
    if (!route) throw new Error(`Unexpected fetch: ${method} ${call.url}`);
    const reply = typeof route.reply === 'function' ? await route.reply(call, calls) : route.reply;
    if (reply.throws) throw reply.throws;
    return new Response(reply.body ?? null, { status: reply.status ?? 200, headers: reply.headers || {} });
  };
  return { fetch, calls };
}

const MP3_BYTES = Buffer.concat([Buffer.from('ID3', 'ascii'), Buffer.from([4, 0, 0, 0, 0, 0, 0]), Buffer.from('fake-mp3-audio-payload')]);
const WAV_BYTES = Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVEfmt ', 'ascii'), Buffer.from('fake-wav-audio')]);
const PNG_BYTES = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake-png-image')]);
const MP4_BYTES = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom', 'ascii'), Buffer.from([0, 0, 0, 0]),
  Buffer.from('isommp42', 'ascii'), Buffer.from('fake-mp4-video')
]);

test('minimax-speech sends the documented request and decodes hex audio', async () => {
  const { fetch, calls } = makeFetch([{
    method: 'POST', url: 'https://api.minimax.cn/v1/t2a_v2',
    reply: jsonReply({
      data: { audio: MP3_BYTES.toString('hex'), status: 2 },
      extra_info: { audio_length: 1500, audio_sample_rate: 32000, audio_size: MP3_BYTES.length },
      base_resp: { status_code: 0, status_msg: 'success' }, trace_id: 'trace-1'
    })
  }]);
  const result = await generateMedia({
    providerId: 'minimax-speech', model: 'speech-2.8-hd', prompt: 'Hello from the test suite.',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY,
    options: { voice: 'English_expressive_narrator', speed: 1.1, emotion: 'happy', format: 'mp3' }
  }, { presets: PRESETS, fetch });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.minimax.cn/v1/t2a_v2');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + API_KEY);
  assert.equal(calls[0].headers['Content-Type'], 'application/json');
  assert.deepEqual(calls[0].json, {
    model: 'speech-2.8-hd', text: 'Hello from the test suite.', stream: false,
    output_format: 'hex', language_boost: 'auto',
    voice_setting: { voice_id: 'English_expressive_narrator', speed: 1.1, emotion: 'happy' },
    audio_setting: { format: 'mp3' }
  });
  assert.deepEqual(result.bytes, MP3_BYTES);
  assert.equal(result.extension, 'mp3');
  assert.equal(result.contentType, 'audio/mpeg');
  assert.equal(result.durationSeconds, 1.5);
});

test('minimax-speech reports base_resp failures and validates options', async () => {
  const failure = makeFetch([{
    method: 'POST', url: 'https://api.minimax.cn/v1/t2a_v2',
    reply: jsonReply({ data: null, base_resp: { status_code: 1004, status_msg: 'authorization failed' } })
  }]);
  await assert.rejects(() => generateMedia({
    providerId: 'minimax-speech', model: 'speech-2.8-turbo', prompt: 'Test',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY, options: { format: 'mp3' }
  }, { presets: PRESETS, fetch: failure.fetch }), /MiniMax generation failed \(code 1004\)/);

  const noCalls = makeFetch([]);
  await assert.rejects(() => generateMedia({
    providerId: 'minimax-speech', model: 'speech-2.8-hd', prompt: 'Test',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY, options: { speed: 9 }
  }, { presets: PRESETS, fetch: noCalls.fetch }), /Invalid media option: speed/);
  assert.equal(noCalls.calls.length, 0);
});

test('minimax-music builds lyrics/instrumental fields, and rejects conflicting lyrics', async () => {
  const audio = Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVEfmt ', 'ascii'), Buffer.from('song')]);
  const { fetch, calls } = makeFetch([{
    method: 'POST', url: 'https://api.minimax.cn/v1/music_generation',
    reply: jsonReply({ data: { audio: audio.toString('hex') }, extra_info: { audio_length: 30000 }, base_resp: { status_code: 0 } })
  }]);
  const result = await generateMedia({
    providerId: 'minimax-music', model: 'music-3.0', prompt: 'Warm acoustic ballad.',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY,
    options: { lyrics: '[Verse]\nHello world', instrumental: false, format: 'wav' }
  }, { presets: PRESETS, fetch });
  assert.equal(calls[0].url, 'https://api.minimax.cn/v1/music_generation');
  assert.deepEqual(calls[0].json, {
    model: 'music-3.0', prompt: 'Warm acoustic ballad.', lyrics: '[Verse]\nHello world',
    stream: false, output_format: 'hex', is_instrumental: false, lyrics_optimizer: false,
    audio_setting: { format: 'wav' }
  });
  assert.deepEqual(result.bytes, audio);
  assert.equal(result.extension, 'wav');
  assert.equal(result.contentType, 'audio/wav');
  assert.equal(result.durationSeconds, 30);

  // The same music generator is reachable through minimax-speech with audioType=music.
  const viaType = await generateMedia({
    providerId: 'minimax-speech', audioType: 'music', model: 'music-2.6', prompt: 'Piano only.',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY,
    options: { instrumental: true, format: 'mp3' }
  }, { presets: PRESETS, fetch });
  assert.equal(calls[1].url, 'https://api.minimax.cn/v1/music_generation');
  assert.equal(calls[1].json.model, 'music-2.6');
  assert.equal(calls[1].json.is_instrumental, true);
  assert.equal(calls[1].json.lyrics_optimizer, false);
  assert.equal(Object.hasOwn(calls[1].json, 'lyrics'), false);
  assert.equal(viaType.extension, 'mp3');

  await assert.rejects(() => generateMedia({
    providerId: 'minimax-music', model: 'music-3.0', prompt: 'Conflict.',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY,
    options: { lyrics: 'some words', instrumental: true, format: 'mp3' }
  }, { presets: PRESETS, fetch }), /Lyrics require instrumental to be disabled/);
  assert.equal(calls.length, 2);
});

test('minimax-video submits, polls queued/running/succeeded, and downloads the mp4', async () => {
  let polls = 0;
  const { fetch, calls } = makeFetch([
    {
      method: 'POST', url: 'https://api.minimax.cn/v2/video_generation',
      reply: jsonReply({ task_id: 'task_abc123', base_resp: { status_code: 0, status_msg: 'success' } })
    },
    {
      method: 'GET', url: 'https://api.minimax.cn/v2/query/video_generation/task_abc123',
      reply: () => {
        polls += 1;
        if (polls === 1) return jsonReply({ task: { id: 'task_abc123', status: 'queued' } });
        if (polls === 2) return jsonReply({ task: { id: 'task_abc123', status: 'running' } });
        return jsonReply({
          task: { id: 'task_abc123', status: 'succeeded', content: { url: 'https://cdn.example.net/videos/out.mp4?token=temp' } },
          base_resp: { status_code: 0 }
        });
      }
    },
    {
      method: 'GET', url: 'https://cdn.example.net/videos/out.mp4?token=temp',
      reply: binaryReply(MP4_BYTES, 'video/mp4')
    }
  ]);
  const events = [];
  const result = await generateMedia({
    providerId: 'minimax-video', model: 'MiniMax-H3', prompt: 'A red fox runs through snow.',
    baseUrl: 'https://api.minimax.cn', apiKey: API_KEY, pollIntervalMs: 1, onJob: (event) => events.push(event)
  }, { presets: PRESETS, fetch });

  assert.equal(calls.length, 5);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, 'https://api.minimax.cn/v2/video_generation');
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + API_KEY);
  assert.deepEqual(calls[0].json, {
    model: 'MiniMax-H3', content: [{ type: 'text', text: 'A red fox runs through snow.' }],
    resolution: '768P', duration: 6, ratio: '16:9', aigc_watermark: false
  });
  assert.equal(calls[1].url, 'https://api.minimax.cn/v2/query/video_generation/task_abc123');
  assert.equal(calls[1].method, 'GET');
  assert.equal(calls[1].headers.Authorization, 'Bearer ' + API_KEY);
  assert.equal(calls[2].url, calls[1].url);
  assert.equal(calls[3].url, calls[1].url);
  assert.equal(calls[4].url, 'https://cdn.example.net/videos/out.mp4?token=temp');
  assert.equal(calls[4].headers.Authorization, undefined, 'cross-origin download must not receive the API key');
  assert.equal(polls, 3);
  assert.deepEqual(result.bytes, MP4_BYTES);
  assert.equal(result.extension, 'mp4');
  assert.equal(result.contentType, 'video/mp4');

  assert.deepEqual(events[0], { phase: 'submit' });
  assert.ok(events.some((event) => event.phase === 'poll' && event.taskId === 'task_abc123'));
  assert.ok(events.some((event) => event.phase === 'download' && event.taskId === 'task_abc123'));
  assert.equal(events.at(-1).phase, 'download');
});

test('minimax-video-fast forwards Highspeed, Lite and Max models verbatim', async () => {
  for (const model of ['MiniMax-H3-Highspeed', 'MiniMax-H3-Lite', 'MiniMax-H3-Max']) {
    const taskId = 'fast_' + model.slice(-4).toLowerCase();
    const downloadUrl = `https://cdn.example.net/fast/${model}.mp4`;
    const { fetch, calls } = makeFetch([
      { method: 'POST', url: 'https://api.minimax.cn/v2/video_generation', reply: jsonReply({ task_id: taskId, base_resp: { status_code: 0 } }) },
      {
        method: 'GET', url: `https://api.minimax.cn/v2/query/video_generation/${taskId}`,
        reply: jsonReply({ task: { status: 'succeeded', content: { url: downloadUrl } } })
      },
      { method: 'GET', url: downloadUrl, reply: binaryReply(MP4_BYTES, 'video/mp4') }
    ]);
    const result = await generateMedia({
      providerId: 'minimax-video-fast', model, prompt: 'Waves at sunset.',
      baseUrl: 'https://api.minimax.cn', apiKey: API_KEY, pollIntervalMs: 1
    }, { presets: PRESETS, fetch });
    assert.equal(calls[0].url, 'https://api.minimax.cn/v2/video_generation');
    assert.equal(calls[0].json.model, model);
    assert.equal(calls[0].json.resolution, '768P');
    assert.equal(calls[0].json.duration, 5);
    assert.equal(calls[0].json.ratio, '16:9');
    assert.deepEqual(calls[0].json.content, [{ type: 'text', text: 'Waves at sunset.' }]);
    assert.equal(result.extension, 'mp4');
    assert.deepEqual(result.bytes, MP4_BYTES);
  }
});

test('minimax-video sends first_frame images as data URLs and switches ratio to adaptive', async () => {
  const { fetch, calls } = makeFetch([
    { method: 'POST', url: 'https://api.minimax.cn/v2/video_generation', reply: jsonReply({ task_id: 'task_img', base_resp: { status_code: 0 } }) },
    { method: 'GET', url: 'https://api.minimax.cn/v2/query/video_generation/task_img', reply: jsonReply({ task: { status: 'succeeded', content: { url: 'https://cdn.example.net/img.mp4' } } }) },
    { method: 'GET', url: 'https://cdn.example.net/img.mp4', reply: binaryReply(MP4_BYTES, 'video/mp4') }
  ]);
  await generateMedia({
    providerId: 'minimax-video', model: 'MiniMax-H3', prompt: 'The image starts to move.',
    baseUrl: 'https://api.minimax.cn', apiKey: API_KEY, pollIntervalMs: 1,
    images: [{ buffer: PNG_BYTES, contentType: 'image/png', filename: 'frame.png' }]
  }, { presets: PRESETS, fetch });
  assert.equal(calls[0].json.ratio, 'adaptive');
  assert.deepEqual(calls[0].json.content, [
    { type: 'text', text: 'The image starts to move.' },
    { type: 'image_url', role: 'first_frame', image_url: { url: 'data:image/png;base64,' + PNG_BYTES.toString('base64') } }
  ]);
});

test('openai-compatible-speech posts JSON and returns binary audio', async () => {
  const { fetch, calls } = makeFetch([{
    method: 'POST', url: 'https://speech.example.invalid/v1/audio/speech',
    reply: binaryReply(MP3_BYTES, 'audio/mpeg')
  }]);
  const result = await generateMedia({
    providerId: 'openai-compatible-speech', model: 'tts-1', prompt: 'Read this aloud.',
    baseUrl: 'https://speech.example.invalid/v1', apiKey: API_KEY,
    options: { voice: 'alloy', format: 'mp3', instructions: 'Speak warmly.', speed: 1.25 }
  }, { presets: PRESETS, fetch });
  assert.equal(calls[0].url, 'https://speech.example.invalid/v1/audio/speech');
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + API_KEY);
  assert.deepEqual(calls[0].json, {
    model: 'tts-1', input: 'Read this aloud.', voice: 'alloy', response_format: 'mp3',
    instructions: 'Speak warmly.', speed: 1.25
  });
  assert.deepEqual(result.bytes, MP3_BYTES);
  assert.equal(result.extension, 'mp3');
  assert.equal(result.contentType, 'audio/mpeg');
});

test('elevenlabs uses the voice path, query format and xi-api-key header', async () => {
  const { fetch, calls } = makeFetch([{
    method: 'POST', url: 'https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb?output_format=mp3_44100_128',
    reply: binaryReply(MP3_BYTES, 'audio/mpeg')
  }]);
  const result = await generateMedia({
    providerId: 'elevenlabs', model: 'eleven_multilingual_v2', prompt: 'A calm narration.',
    apiKey: API_KEY, options: { voice: 'JBFqnCBsd6RMkjVDRZzb', format: 'mp3_44100_128' }
  }, { presets: PRESETS, fetch });
  assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb?output_format=mp3_44100_128');
  assert.equal(calls[0].headers['xi-api-key'], API_KEY);
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.deepEqual(calls[0].json, { text: 'A calm narration.', model_id: 'eleven_multilingual_v2' });
  assert.equal(result.extension, 'mp3');
  assert.deepEqual(result.bytes, MP3_BYTES);
});

test('HTTP 401 and 400 errors keep status and redact API key and credentials', async () => {
  const unauthorized = makeFetch([{
    method: 'POST', url: 'https://api.minimax.cn/v1/t2a_v2',
    reply: jsonReply({ error: { message: `Incorrect API key provided: ${API_KEY} and ${CREDENTIAL_SECRET}`, code: 'invalid_api_key', param: 'api_key' } }, 401)
  }]);
  await assert.rejects(() => generateMedia({
    providerId: 'minimax-speech', model: 'speech-2.8-hd', prompt: 'Test',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY, credentials: { appId: CREDENTIAL_SECRET }
  }, { presets: PRESETS, fetch: unauthorized.fetch }), (error) => {
    assert.ok(error instanceof Error);
    assert.equal(error.status, 401);
    assert.match(error.message, /HTTP 401/);
    assert.equal(error.upstreamCode, 'invalid_api_key');
    assert.ok(!error.message.includes(API_KEY), 'message must redact the API key');
    assert.ok(!error.message.includes(CREDENTIAL_SECRET), 'message must redact credential values');
    assert.match(error.message, /\[redacted\]/);
    return true;
  });

  const badRequest = makeFetch([{
    method: 'POST', url: 'https://api.minimax.cn/v1/t2a_v2',
    reply: { status: 400, headers: { 'content-type': 'text/plain' }, body: `Bad Request: prompt rejected for ${API_KEY}` }
  }]);
  await assert.rejects(() => generateMedia({
    providerId: 'minimax-speech', model: 'speech-2.8-hd', prompt: 'Test',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY
  }, { presets: PRESETS, fetch: badRequest.fetch }), (error) => {
    assert.equal(error.status, 400);
    assert.match(error.message, /HTTP 400/);
    assert.match(error.message, /Bad Request: prompt rejected/);
    assert.ok(!error.message.includes(API_KEY));
    return true;
  });
});

test('prompt validation enforces nonempty strings and per-generator length limits', async () => {
  assert.throws(() => validateMediaPrompt('', 'minimax-speech', 'speech-2.8-hd'), /nonempty prompt/);
  assert.throws(() => validateMediaPrompt('   \n\t', 'minimax-speech', 'speech-2.8-hd'), /nonempty prompt/);
  assert.throws(() => validateMediaPrompt(42, 'minimax-speech', 'speech-2.8-hd'), /nonempty prompt/);
  assert.throws(() => validateMediaPrompt('a'.repeat(10000), 'minimax-speech', 'speech-2.8-hd'), /up to 9999 characters/);
  assert.doesNotThrow(() => validateMediaPrompt('a'.repeat(9999), 'minimax-speech', 'speech-2.8-hd'));
  assert.throws(() => validateMediaPrompt('a'.repeat(2001), 'minimax-music', 'music-3.0'), /up to 2000 characters/);
  assert.throws(() => validateMediaPrompt('a'.repeat(7001), 'minimax-video', 'MiniMax-H3'), /up to 7000 characters/);
  assert.throws(() => validateMediaPrompt('a'.repeat(5001), 'elevenlabs', 'eleven_v3', PRESETS.elevenlabs), /up to 5000 characters/);
  assert.doesNotThrow(() => validateMediaPrompt('a'.repeat(100000), 'elevenlabs', 'eleven_v4', PRESETS.elevenlabs));
  assert.throws(() => validateMediaPrompt('a'.repeat(32001), 'google-speech', 'gemini-3.8-flash-tts'), /up to 32000 characters/);

  const { fetch, calls } = makeFetch([]);
  await assert.rejects(() => generateMedia({ providerId: 'minimax-speech', model: 'speech-2.8-hd', prompt: '  ',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY }, { presets: PRESETS, fetch }), /nonempty prompt/);
  await assert.rejects(() => generateMedia({ providerId: 'minimax-speech', model: 'speech-2.8-hd', prompt: 'a'.repeat(10000),
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY }, { presets: PRESETS, fetch }), /up to 9999 characters/);
  assert.equal(calls.length, 0);
});

test('unknown and not-yet-implemented protocols raise explicit errors', async () => {
  const { fetch, calls } = makeFetch([]);
  const presets = {
    ...PRESETS,
    'mystery-audio': {
      id: 'mystery-audio', kind: 'audio', baseUrl: 'https://mystery.invalid', models: ['mystery-1'],
      defaultAudioType: 'speech', options: {},
      audioTypes: { speech: { models: ['mystery-1'], options: {} } },
      defaultAuth: { mode: 'bearer' }
    }
  };
  await assert.rejects(() => generateMedia({
    providerId: 'mystery-audio', model: 'mystery-1', prompt: 'hello', apiKey: API_KEY
  }, { presets, fetch }), /Media protocol not implemented yet: mystery-audio/);
  await assert.rejects(() => generateMedia({
    providerId: 'no-such-prior', model: 'x', prompt: 'hello', apiKey: API_KEY
  }, { presets, fetch }), /Unknown media provider preset/);
  assert.equal(calls.length, 0);
});

test('generator and canonical-model mappings follow the preset contract', () => {
  assert.equal(mediaGeneratorId('minimax-speech', 'music'), 'minimax-music');
  assert.equal(mediaGeneratorId('minimax-music', 'speech'), 'minimax-speech');
  assert.equal(mediaGeneratorId('elevenlabs-music', 'sound-effects'), 'elevenlabs-sound-effects');
  assert.equal(mediaGeneratorId('doubao-tts-v3', 'sound-effects'), 'doubao-scene-audio');
  assert.equal(mediaGeneratorId('minimax-video', undefined), 'minimax-video');

  assert.equal(mediaModelIdOf(PRESETS['minimax-speech'], 'speech-2.8-hd'), 'speech-2.8-hd');
  assert.equal(mediaModelIdOf(PRESETS['minimax-speech'], 'minimax-speech-2.8-hd'), 'speech-2.8-hd');
  assert.equal(mediaModelIdOf(PRESETS['minimax-speech'], 'music-3.0'), 'music-3.0');
  assert.equal(mediaModelIdOf(PRESETS['minimax-video-fast'], 'MiniMax-H3-Max'), 'MiniMax-H3-Max');
  assert.equal(mediaModelIdOf(PRESETS['minimax-video'], 'MiniMax-H3-Max'), undefined);
  assert.equal(mediaModelIdOf(PRESETS['minimax-speech'], 'random-model'), undefined);
});

async function loadRealPresets(t) {
  try {
    const module = await import('../providers/media-presets.js');
    return module.MEDIA_PRESETS;
  } catch (error) {
    t.skip('providers/media-presets.js is not available: ' + error.message);
    return undefined;
  }
}

test('real preset module: minimax-speech and music routing work without injected presets', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const { fetch, calls } = makeFetch([
    { method: 'POST', url: 'https://api.minimax.cn/v1/t2a_v2', reply: jsonReply({ data: { audio: MP3_BYTES.toString('hex') }, base_resp: { status_code: 0 } }) },
    { method: 'POST', url: 'https://api.minimax.cn/v1/music_generation', reply: jsonReply({ data: { audio: MP3_BYTES.toString('hex') }, base_resp: { status_code: 0 } }) }
  ]);
  const speech = await generateMedia({
    providerId: 'minimax-speech', model: 'speech-2.8-turbo', prompt: 'Real presets check.',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY, options: { format: 'mp3' }
  }, { fetch });
  assert.equal(speech.extension, 'mp3');
  assert.deepEqual(speech.bytes, MP3_BYTES);
  assert.deepEqual(calls[0].json.voice_setting, { voice_id: 'English_expressive_narrator', speed: 1 });
  assert.equal(calls[0].json.voice_setting.emotion, undefined);

  const music = await generateMedia({
    providerId: 'minimax-speech', audioType: 'music', model: 'music-3.0', prompt: 'Real presets music.',
    baseUrl: 'https://api.minimax.cn/v1', apiKey: API_KEY, options: { instrumental: true, format: 'wav' }
  }, { fetch });
  assert.equal(calls[1].json.model, 'music-3.0');
  assert.equal(calls[1].json.is_instrumental, true);
  assert.equal(music.extension, 'wav');
});

test('google-speech posts the Gemini interaction body and decodes base64 wav', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const wavBase64 = WAV_BYTES.toString('base64');
  const { fetch, calls } = makeFetch([{
    method: 'POST', url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
    reply: jsonReply({ steps: [
      { type: 'model_output', content: [{ type: 'thought' }, { type: 'audio', data: wavBase64 }] }
    ] })
  }]);
  const result = await generateMedia({
    providerId: 'google-speech', model: 'gemini-3.8-flash-tts', prompt: 'Say hello.', apiKey: API_KEY,
    options: { voice: 'Kore', style: 'warm and slow' }
  }, { presets, fetch });
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(calls[0].headers['x-goog-api-key'], API_KEY);
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.deepEqual(calls[0].json, {
    model: 'gemini-3.8-flash-tts',
    input: [{ type: 'user_input', content: [{ type: 'text', text: 'Say hello.', annotations: [{ type: 'speech_metadata', style: 'warm and slow' }] }] }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice: 'Kore' }] }
  });
  assert.deepEqual(result.bytes, WAV_BYTES);
  assert.equal(result.extension, 'wav');
  assert.equal(result.contentType, 'audio/wav');
});

test('runway sends the version header, polls to SUCCEEDED and downloads the output url', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  let polls = 0;
  const { fetch, calls } = makeFetch([
    { method: 'POST', url: 'https://api.dev.runwayml.com/v1/text_to_video', reply: jsonReply({ id: 'rw-task-1' }) },
    { method: 'GET', url: 'https://api.dev.runwayml.com/v1/tasks/rw-task-1', reply: () => {
      polls += 1;
      return polls === 1 ? jsonReply({ id: 'rw-task-1', status: 'RUNNING' })
        : jsonReply({ id: 'rw-task-1', status: 'SUCCEEDED', output: ['https://cdn.example.net/runway.mp4'] });
    } },
    { method: 'GET', url: 'https://cdn.example.net/runway.mp4', reply: binaryReply(MP4_BYTES, 'video/mp4') }
  ]);
  const result = await generateMedia({
    providerId: 'runway', model: 'gen4.5', prompt: 'A boat crosses a lake.', apiKey: API_KEY, pollIntervalMs: 1
  }, { presets, fetch });
  assert.equal(calls[0].headers['X-Runway-Version'], '2024-11-06');
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + API_KEY);
  assert.deepEqual(calls[0].json, { model: 'gen4.5', promptText: 'A boat crosses a lake.', ratio: '1280:720', duration: 5 });
  assert.deepEqual(result.bytes, MP4_BYTES);
  assert.equal(result.extension, 'mp4');
});

async function runVideoJob(t, spec) {
  const presets = await loadRealPresets(t);
  if (!presets) return undefined;
  let index = 0;
  const fileUrl = 'https://cdn.example.net/out.mp4';
  const routes = [
    { method: 'POST', url: spec.submitUrl, reply: jsonReply(spec.submitReply) },
    { method: 'GET', url: spec.pollUrl, reply: () => {
      const reply = spec.pollReplies[Math.min(index, spec.pollReplies.length - 1)];
      index += 1;
      return jsonReply(reply);
    } },
    { method: 'GET', url: fileUrl, reply: binaryReply(MP4_BYTES, 'video/mp4') }
  ];
  const { fetch, calls } = makeFetch(routes);
  const result = await generateMedia({
    providerId: spec.providerId, model: spec.model, prompt: 'Protocol smoke prompt.',
    apiKey: API_KEY, options: spec.options || {}, pollIntervalMs: 1
  }, { presets, fetch });
  assert.equal(calls[0].url, spec.submitUrl);
  assert.equal(calls[0].method, 'POST');
  spec.check(calls[0], calls);
  assert.ok(calls.some((call) => call.method === 'GET' && call.url === spec.pollUrl));
  assert.deepEqual(result.bytes, MP4_BYTES);
  assert.equal(result.extension, 'mp4');
  return calls;
}

test('dashscope, seedance, kling and zhipu video job chains', async (t) => {
  await runVideoJob(t, {
    providerId: 'dashscope-video', model: 'wan2.7-t2v',
    submitUrl: 'https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis',
    submitReply: { output: { task_id: 'ds-task-1', task_status: 'PENDING' } },
    pollUrl: 'https://dashscope.aliyuncs.com/api/v1/tasks/ds-task-1',
    pollReplies: [{ output: { task_status: 'PENDING' } }, { output: { task_status: 'SUCCEEDED', results: [{ video_url: 'https://cdn.example.net/out.mp4' }] } }],
    check: (call) => {
      assert.equal(call.headers['X-DashScope-Async'], 'enable');
      assert.equal(call.headers.Authorization, 'Bearer ' + API_KEY);
      assert.equal(call.json.model, 'wan2.7-t2v');
      assert.deepEqual(call.json.input, { prompt: 'Protocol smoke prompt.' });
      assert.equal(call.json.parameters.ratio, '16:9');
      assert.equal(call.json.parameters.resolution, '720P');
      assert.equal(call.json.parameters.duration, 5);
    }
  });
  await runVideoJob(t, {
    providerId: 'seedance-ark', model: 'doubao-seedance-2-5-260628',
    submitUrl: 'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks',
    submitReply: { id: 'cgt-task-1' },
    pollUrl: 'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks/cgt-task-1',
    pollReplies: [{ status: 'queued' }, { status: 'succeeded', content: { video_url: 'https://cdn.example.net/out.mp4' } }],
    check: (call) => {
      assert.equal(call.json.model, 'doubao-seedance-2-5-260628');
      assert.deepEqual(call.json.content, [{ type: 'text', text: 'Protocol smoke prompt.' }]);
      assert.equal(call.json.resolution, '720p');
      assert.equal(call.json.ratio, 'adaptive');
      assert.equal(call.json.duration, 5);
      assert.equal(call.json.generate_audio, true);
    }
  });
  await runVideoJob(t, {
    providerId: 'kling', model: 'kling-4.0',
    submitUrl: 'https://api-beijing.klingai.com/text-to-video/kling-4.0',
    submitReply: { code: 0, data: { id: 'kling-task-1' } },
    pollUrl: 'https://api-beijing.klingai.com/tasks?task_ids=kling-task-1',
    pollReplies: [
      { data: [{ status: 'submitted' }] },
      { data: [{ status: 'succeeded', outputs: [{ type: 'video', url: 'https://cdn.example.net/out.mp4' }] }] }
    ],
    check: (call) => {
      assert.deepEqual(call.json, { prompt: 'Protocol smoke prompt.', settings: { aspect_ratio: '16:9', resolution: '720p', duration: 5 } });
    }
  });
  await runVideoJob(t, {
    providerId: 'zhipu-video', model: 'cogvideox-3',
    submitUrl: 'https://open.bigmodel.cn/api/paas/v4/videos/generations',
    submitReply: { id: 'zhipu-task-1' },
    pollUrl: 'https://open.bigmodel.cn/api/paas/v4/async-result/zhipu-task-1',
    pollReplies: [{ task_status: 'PROCESSING' }, { task_status: 'SUCCESS', video_result: [{ url: 'https://cdn.example.net/out.mp4' }] }],
    check: (call) => {
      assert.equal(call.json.model, 'cogvideox-3');
      assert.equal(call.json.size, '1280x720');
      assert.equal(call.json.fps, 30);
      assert.equal(call.json.duration, 5);
      assert.equal(call.json.quality, 'speed');
      assert.equal(call.json.with_audio, false);
      assert.equal(call.json.watermark_enabled, true);
    }
  });
});

test('dashscope-wan3 attaches image data URLs and seedance-ark keeps the model canonical', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const { fetch, calls } = makeFetch([
    { method: 'POST', url: 'https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis', reply: jsonReply({ output: { task_id: 'ds-img-1' } }) },
    { method: 'GET', url: 'https://dashscope.aliyuncs.com/api/v1/tasks/ds-img-1', reply: jsonReply({ output: { task_status: 'SUCCEEDED', results: [{ video_url: 'https://cdn.example.net/ds.mp4' }] } }) },
    { method: 'GET', url: 'https://cdn.example.net/ds.mp4', reply: binaryReply(MP4_BYTES, 'video/mp4') }
  ]);
  const result = await generateMedia({
    providerId: 'dashscope-wan3', model: 'wan3.0-video', prompt: 'Animate the still.', apiKey: API_KEY,
    baseUrl: 'https://dashscope.aliyuncs.com/api/v1', pollIntervalMs: 1,
    images: [{ buffer: PNG_BYTES, contentType: 'image/png' }], optionMappings: { ratio: [{ value: 'adaptive', hidden: true }] }
  }, { presets, fetch });
  assert.equal(calls[0].json.input.media[0].type, 'first_frame');
  assert.equal(calls[0].json.input.media[0].url, 'data:image/png;base64,' + PNG_BYTES.toString('base64'));
  assert.equal(result.extension, 'mp4');
});

test('bailian-tts, doubao-tts, doubao scene audio and kling sound effects parse their native responses', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const binaryUrl = 'https://cdn.example.net/audio.wav';
  const { fetch, calls } = makeFetch([
    { method: 'POST', url: 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation', reply: jsonReply({ output: { audio: { url: binaryUrl } } }) },
    { method: 'GET', url: binaryUrl, reply: binaryReply(WAV_BYTES, 'audio/wav') },
    { method: 'POST', url: 'https://openspeech.bytedance.com/api/v1/tts', reply: jsonReply({ code: 3000, message: 'Success', data: WAV_BYTES.toString('base64') }) },
    { method: 'POST', url: 'https://openspeech.bytedance.com/api/v3/tts/create', reply: jsonReply({ code: 20000000, url: binaryUrl }) }
  ]);
  const bailian = await generateMedia({
    providerId: 'bailian-tts', model: 'qwen3-tts-flash', prompt: '你好', apiKey: API_KEY,
    options: { voice: 'Cherry', language: 'Chinese' }
  }, { presets, fetch });
  assert.deepEqual(calls[0].json, { model: 'qwen3-tts-flash', input: { text: '你好', voice: 'Cherry', language_type: 'Chinese' } });
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + API_KEY);
  assert.equal(bailian.extension, 'wav');
  assert.deepEqual(bailian.bytes, WAV_BYTES);

  const doubao = await generateMedia({
    providerId: 'doubao-tts', model: 'seed-tts-1.1', prompt: '你好', apiKey: API_KEY, credentials: { appId: 'app-id-123' },
    options: { format: 'wav' }
  }, { presets, fetch });
  assert.equal(calls[2].headers.Authorization, 'Bearer;' + API_KEY);
  assert.equal(calls[2].json.app.appid, 'app-id-123');
  assert.equal(calls[2].json.audio.encoding, 'wav');
  assert.equal(calls[2].json.request.text, '你好');
  assert.equal(calls[2].json.request.operation, 'query');
  assert.deepEqual(doubao.bytes, WAV_BYTES);
  assert.equal(doubao.extension, 'wav');

  const scene = await generateMedia({
    providerId: 'doubao-tts-v3', audioType: 'sound-effects', model: 'seed-tts-2.0', prompt: '雨声', apiKey: API_KEY,
    options: { format: 'wav' }
  }, { presets, fetch });
  assert.equal(calls[3].url, 'https://openspeech.bytedance.com/api/v3/tts/create');
  assert.equal(calls[3].headers['X-Api-Key'], API_KEY);
  assert.equal(calls[3].json.model, 'seed-tts-2.0');
  assert.equal(calls[3].json.audio_config.format, 'wav');
  assert.deepEqual(scene.bytes, WAV_BYTES);
  assert.equal(scene.extension, 'wav');
});

test('doubao-tts-v3 assembles an SSE stream of base64 audio chunks', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const first = MP3_BYTES.subarray(0, 10);
  const second = MP3_BYTES.subarray(10);
  const sse = [
    'data: ' + JSON.stringify({ code: 0, data: first.toString('base64') }),
    '',
    'data: ' + JSON.stringify({ code: 0, data: second.toString('base64') }),
    '',
    'data: ' + JSON.stringify({ code: 20000000, message: 'ok' }),
    ''
  ].join('\n');
  const { fetch, calls } = makeFetch([{
    method: 'POST', url: 'https://openspeech.bytedance.com/api/v3/tts/unidirectional/sse',
    reply: { status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse }
  }]);
  const result = await generateMedia({
    providerId: 'doubao-tts-v3', model: 'seed-tts-2.0', prompt: '你好', apiKey: API_KEY,
    options: { voice: 'zh_female_vv_uranus_bigtts', format: 'mp3', style: '轻声细语' }
  }, { presets, fetch });
  assert.equal(calls[0].headers['X-Api-Key'], API_KEY);
  assert.equal(calls[0].headers['X-Api-Resource-Id'], 'seed-tts-2.0');
  assert.equal(calls[0].headers.Accept, 'text/event-stream');
  assert.ok(calls[0].headers['X-Api-Request-Id']);
  assert.equal(calls[0].json.namespace, 'BidirectionalTTS');
  assert.equal(calls[0].json.req_params.text, '你好');
  assert.equal(calls[0].json.req_params.speaker, 'zh_female_vv_uranus_bigtts');
  assert.equal(calls[0].json.req_params.audio_params.format, 'mp3');
  assert.equal(calls[0].json.req_params.audio_params.sample_rate, 24000);
  assert.equal(calls[0].json.req_params.additions, JSON.stringify({ context_texts: ['轻声细语'] }));
  assert.deepEqual(result.bytes, MP3_BYTES);
  assert.equal(result.extension, 'mp3');
});

test('tencent-tts and doubao-music attach computed signatures', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const songUrl = 'https://cdn.example.net/song.wav';
  const { fetch, calls } = makeFetch([
    { method: 'POST', url: 'https://tts.tencentcloudapi.com/', reply: jsonReply({ Response: { Audio: WAV_BYTES.toString('base64'), RequestId: 'req-1' } }) },
    { match: (call) => call.url.startsWith('https://open.volcengineapi.com/') && call.url.includes('Action=GenSongForTime'),
      reply: jsonReply({ ResponseMetadata: {}, Code: 0, Result: { TaskID: 'dm-task-1' } }) },
    { match: (call) => call.url.startsWith('https://open.volcengineapi.com/') && call.url.includes('Action=QuerySong'),
      reply: jsonReply({ Code: 0, Result: { Status: 2, SongDetail: { AudioUrl: songUrl } } }) },
    { method: 'GET', url: songUrl, reply: binaryReply(WAV_BYTES, 'audio/wav') }
  ]);
  const speech = await generateMedia({
    providerId: 'tencent-tts', model: 'TextToVoice', prompt: '你好', apiKey: 'tencent-secret-key', credentials: { secretId: 'AKIDtestsecretid' }
  }, { presets, fetch });
  assert.equal(calls[0].url, 'https://tts.tencentcloudapi.com/');
  assert.match(calls[0].headers.Authorization, /^TC3-HMAC-SHA256 Credential=AKIDtestsecretid\//);
  assert.equal(calls[0].headers['X-TC-Action'], 'TextToVoice');
  assert.equal(calls[0].headers['X-TC-Version'], '2019-08-23');
  assert.equal(calls[0].json.Text, '你好');
  assert.equal(calls[0].json.VoiceType, 101001);
  assert.equal(calls[0].json.Codec, 'wav');
  assert.deepEqual(speech.bytes, WAV_BYTES);
  assert.equal(speech.extension, 'wav');

  const music = await generateMedia({
    providerId: 'doubao-music', model: 'doubao-music-song', prompt: '轻快的民谣', apiKey: 'volc-secret-key',
    credentials: { accessKeyId: 'AKIDtestaccesskey' }
  }, { presets, fetch });
  assert.equal(calls[1].url, 'https://open.volcengineapi.com/?Action=GenSongForTime&Version=2024-08-12');
  assert.match(calls[1].headers.Authorization, /^HMAC-SHA256 Credential=AKIDtestaccesskey\//);
  assert.equal(calls[1].json.Prompt, '轻快的民谣');
  assert.equal(calls[1].json.ModelVersion, 'v5.0');
  assert.equal(calls[2].url, 'https://open.volcengineapi.com/?Action=QuerySong&Version=2024-08-12');
  assert.deepEqual(calls[2].json, { TaskID: 'dm-task-1' });
  assert.deepEqual(music.bytes, WAV_BYTES);
  assert.equal(music.extension, 'wav');
});

test('custom-audio request template and comfyui workflow polling', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const comfyHistoryUrl = 'http://127.0.0.1:8188/history/pid-1';
  const comfyViewUrl = 'http://127.0.0.1:8188/view?filename=take.wav&subfolder=&type=output';
  let historyCalls = 0;
  const { fetch, calls } = makeFetch([
    { method: 'POST', url: 'https://custom.example.invalid/v1/custom/audio', reply: binaryReply(MP3_BYTES, 'audio/mpeg') },
    { method: 'POST', url: 'http://127.0.0.1:8188/prompt', reply: jsonReply({ prompt_id: 'pid-1' }) },
    { method: 'GET', url: comfyHistoryUrl, reply: () => {
      historyCalls += 1;
      if (historyCalls === 1) return jsonReply({});
      return jsonReply({ 'pid-1': {
        outputs: { '9': { audio: [{ filename: 'take.wav', subfolder: '', type: 'output' }] } },
        status: { status_str: 'success', completed: true }
      } });
    } },
    { method: 'GET', url: comfyViewUrl, reply: binaryReply(WAV_BYTES, 'audio/wav') }
  ]);
  const custom = await generateMedia({
    providerId: 'custom-audio', model: 'my-model', prompt: 'make a sound', baseUrl: 'https://custom.example.invalid/v1', apiKey: API_KEY,
    request: {
      path: '/custom/audio', responseType: 'binary', format: 'mp3',
      body: JSON.stringify({ model: '{{model}}', prompt: '{{prompt}}', meta: { style: 'lo-fi' } })
    }
  }, { presets, fetch });
  assert.equal(calls[0].url, 'https://custom.example.invalid/v1/custom/audio');
  assert.deepEqual(calls[0].json, { model: 'my-model', prompt: 'make a sound', meta: { style: 'lo-fi' } });
  assert.equal(custom.extension, 'mp3');
  assert.deepEqual(custom.bytes, MP3_BYTES);

  const workflow = JSON.stringify({
    '3': { class_type: 'KSampler', inputs: { text: '{{prompt}}', model: '{{model}}', steps: 20 } },
    '4': { class_type: 'SaveAudio', inputs: { filename_prefix: 'take' } }
  });
  const comfy = await generateMedia({
    providerId: 'comfyui-audio', model: 'any-model', prompt: 'gentle rain', apiKey: API_KEY,
    workflow, workflowFormat: 'wav', inputOverrides: [{ node: '3', key: 'steps', value: 30 }], pollIntervalMs: 1
  }, { presets, fetch });
  assert.equal(calls[1].url, 'http://127.0.0.1:8188/prompt');
  assert.deepEqual(calls[1].json, { prompt: {
    '3': { class_type: 'KSampler', inputs: { text: 'gentle rain', model: 'any-model', steps: 30 } },
    '4': { class_type: 'SaveAudio', inputs: { filename_prefix: 'take' } }
  } });
  assert.equal(historyCalls, 2);
  assert.equal(calls.at(-1).url, comfyViewUrl);
  assert.ok(!calls.at(-1).url.includes(API_KEY));
  assert.equal(comfy.extension, 'wav');
  assert.deepEqual(comfy.bytes, WAV_BYTES);
});

test('elevenlabs music/sfx, siliconflow, zhipu speech, localai sound and vllm-omni audio', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const { fetch, calls } = makeFetch([
    { method: 'POST', url: 'https://api.elevenlabs.io/v1/music', reply: binaryReply(MP3_BYTES, 'audio/mpeg') },
    { method: 'POST', url: 'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', reply: binaryReply(MP3_BYTES, 'audio/mpeg') },
    { method: 'POST', url: 'https://api.siliconflow.cn/v1/audio/speech', reply: binaryReply(MP3_BYTES, 'audio/mpeg') },
    { method: 'POST', url: 'https://open.bigmodel.cn/api/paas/v4/audio/speech', reply: binaryReply(WAV_BYTES, 'audio/wav') },
    { method: 'POST', url: 'http://localai.example:8080/v1/sound-generation', reply: binaryReply(MP3_BYTES, 'audio/mpeg') },
    { method: 'POST', url: 'http://127.0.0.1:8091/v1/audio/generate', reply: binaryReply(WAV_BYTES, 'audio/wav') }
  ]);
  const music = await generateMedia({
    providerId: 'elevenlabs-music', model: 'music_v2_5', prompt: 'A sunny acoustic tune.', apiKey: API_KEY,
    options: { duration: 12, instrumental: false }
  }, { presets, fetch });
  assert.equal(calls[0].headers['xi-api-key'], API_KEY);
  assert.deepEqual(calls[0].json, { model_id: 'music_v2_5', prompt: 'A sunny acoustic tune.', force_instrumental: false, music_length_ms: 12000 });
  assert.equal(music.extension, 'mp3');

  const sfx = await generateMedia({
    providerId: 'elevenlabs-sound-effects', model: 'eleven_text_to_sound_v3', prompt: 'A door slams.', apiKey: API_KEY,
    options: { format: 'mp3_44100_128', loop: true, promptInfluence: 0.5 }
  }, { presets, fetch });
  assert.deepEqual(calls[1].json, { text: 'A door slams.', model_id: 'eleven_text_to_sound_v3', loop: true, prompt_influence: 0.5 });
  assert.equal(sfx.extension, 'mp3');

  const silicon = await generateMedia({
    providerId: 'siliconflow-speech', model: 'FunAudioLLM/CosyVoice2-0.5B', prompt: '你好', apiKey: API_KEY,
    options: { voice: 'alex', format: 'mp3' }
  }, { presets, fetch });
  assert.equal(calls[2].headers.Authorization, 'Bearer ' + API_KEY);
  assert.deepEqual(calls[2].json, {
    model: 'FunAudioLLM/CosyVoice2-0.5B', input: '你好', voice: 'FunAudioLLM/CosyVoice2-0.5B:alex', response_format: 'mp3', speed: 1
  });
  assert.equal(silicon.extension, 'mp3');

  const zhipu = await generateMedia({
    providerId: 'zhipu-speech', model: 'glm-tts', prompt: '你好', apiKey: API_KEY
  }, { presets, fetch });
  assert.equal(calls[3].json.model, 'glm-tts');
  assert.equal(calls[3].json.voice, 'tongtong');
  assert.equal(calls[3].json.response_format, 'wav');
  assert.equal(calls[3].json.stream, false);
  assert.equal(zhipu.extension, 'wav');

  const localSound = await generateMedia({
    providerId: 'localai-music', model: 'ace-step', prompt: 'A calm piano piece.', baseUrl: 'http://localai.example:8080/v1',
    options: { lyrics: 'la la la', duration: 10, instrumental: false }
  }, { presets, fetch });
  assert.deepEqual(calls[4].json, {
    model_id: 'ace-step', text: 'A calm piano piece.', caption: 'A calm piano piece.',
    duration_seconds: 10, lyrics: 'la la la', instrumental: false
  });
  assert.equal(localSound.extension, 'mp3');

  const omniAudio = await generateMedia({
    providerId: 'vllm-omni-audio', model: 'Qwen2.5-Omni', prompt: 'Distant thunder.', apiKey: API_KEY,
    options: { duration: 5, format: 'wav' }
  }, { presets, fetch });
  assert.deepEqual(calls[5].json, { model: 'Qwen2.5-Omni', input: 'Distant thunder.', audio_length: 5, response_format: 'wav' });
  assert.equal(omniAudio.extension, 'wav');
});

test('kling-audio, ace-step and openai-videos job chains', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const audioUrl = 'https://cdn.example.net/ka.mp3';
  const aceUrl = 'https://cdn.example.net/ace.mp3';
  let acePolls = 0;
  const { fetch, calls } = makeFetch([
    { method: 'POST', url: 'https://api-singapore.klingai.com/v1/audio/text-to-audio', reply: jsonReply({ code: 0, data: { task_id: 'ka-task-1' } }) },
    { method: 'GET', url: 'https://api-singapore.klingai.com/v1/audio/text-to-audio/ka-task-1', reply: (call, all) => {
      const queryCount = all.filter((entry) => entry.url.endsWith('/ka-task-1')).length;
      return jsonReply(queryCount === 1 ? { code: 0, data: { task_status: 'submitted' } }
        : { code: 0, data: { task_status: 'succeed', task_result: { audios: [{ url_mp3: audioUrl }] } } });
    } },
    { method: 'GET', url: audioUrl, reply: binaryReply(MP3_BYTES, 'audio/mpeg') },
    { method: 'POST', url: 'http://127.0.0.1:8001/release_task', reply: jsonReply({ code: 200, data: { task_id: 'ace-task-1' } }) },
    { method: 'POST', url: 'http://127.0.0.1:8001/query_result', reply: () => {
      acePolls += 1;
      return jsonReply({ code: 200, data: [{ task_id: 'ace-task-1', status: 1, result: JSON.stringify([{ file: aceUrl, status: 1 }]) }] });
    } },
    { method: 'GET', url: aceUrl, reply: binaryReply(MP3_BYTES, 'audio/mpeg') }
  ]);
  const kling = await generateMedia({
    providerId: 'kling-audio', model: 'kling-text-to-audio', prompt: 'A phone rings twice.', apiKey: API_KEY,
    options: { duration: 5.5, format: 'mp3' }, pollIntervalMs: 1
  }, { presets, fetch });
  assert.deepEqual(calls[0].json, { prompt: 'A phone rings twice.', duration: 5.5 });
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + API_KEY);
  assert.equal(calls[2].url, 'https://api-singapore.klingai.com/v1/audio/text-to-audio/ka-task-1');
  assert.equal(calls[3].url, audioUrl);
  assert.deepEqual(kling.bytes, MP3_BYTES);
  assert.equal(kling.extension, 'mp3');

  const ace = await generateMedia({
    providerId: 'ace-step-music', model: 'ace-step', prompt: 'Upbeat synthwave.', apiKey: API_KEY,
    options: { format: 'mp3' }, pollIntervalMs: 1
  }, { presets, fetch });
  assert.equal(calls[4].url, 'http://127.0.0.1:8001/release_task');
  assert.deepEqual(calls[4].json, { model: 'ace-step', prompt: 'Upbeat synthwave.', audio_format: 'mp3', batch_size: 1 });
  assert.deepEqual(calls[5].json, { task_id_list: ['ace-task-1'] });
  assert.equal(calls[6].url, aceUrl);
  assert.ok(acePolls >= 1);
  assert.deepEqual(ace.bytes, MP3_BYTES);
  assert.equal(ace.extension, 'mp3');

  const contentUrl = 'https://videos.example.invalid/v1/videos/video_1/content';
  const videoFetch = makeFetch([
    { method: 'POST', url: 'https://videos.example.invalid/v1/videos', reply: jsonReply({ id: 'video_1', status: 'queued' }) },
    { method: 'GET', url: 'https://videos.example.invalid/v1/videos/video_1', reply: (call, all) => {
      const queryCount = all.filter((entry) => entry.url === call.url).length;
      return jsonReply(queryCount === 1 ? { id: 'video_1', status: 'in_progress' } : { id: 'video_1', status: 'completed' });
    } },
    { method: 'GET', url: contentUrl, reply: binaryReply(MP4_BYTES, 'video/mp4') }
  ]);
  const video = await generateMedia({
    providerId: 'openai-videos', model: 'sora-2', prompt: 'A paper plane glides.', baseUrl: 'https://videos.example.invalid/v1',
    apiKey: API_KEY, options: { duration: 6, size: '1280x720' }, pollIntervalMs: 1
  }, { presets, fetch: videoFetch.fetch });
  assert.deepEqual(videoFetch.calls[0].json, { model: 'sora-2', prompt: 'A paper plane glides.', seconds: '6', size: '1280x720' });
  assert.equal(videoFetch.calls.at(-1).url, contentUrl);
  assert.equal(videoFetch.calls.at(-1).headers.Authorization, 'Bearer ' + API_KEY);
  assert.deepEqual(video.bytes, MP4_BYTES);
  assert.equal(video.extension, 'mp4');
});

test('google-video returns base64 video data and sends the Gemini response_format', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const { fetch, calls } = makeFetch([{
    method: 'POST', url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
    reply: jsonReply({ steps: [{ type: 'model_output', content: [{ type: 'video', data: MP4_BYTES.toString('base64') }] }] })
  }]);
  const result = await generateMedia({
    providerId: 'google-video', model: 'gemini-omni-1.2-flash', prompt: 'A sunrise over hills.', apiKey: API_KEY
  }, { presets, fetch });
  assert.equal(calls[0].headers['x-goog-api-key'], API_KEY);
  assert.deepEqual(calls[0].json, {
    model: 'gemini-omni-1.2-flash', input: 'A sunrise over hills.', background: false, store: false, stream: false,
    response_format: { type: 'video', delivery: 'uri', aspect_ratio: '16:9', duration: '5s' }
  });
  assert.deepEqual(result.bytes, MP4_BYTES);
  assert.equal(result.extension, 'mp4');
});

test('bailian music/scene, Mureka, GPT-SoVITS, CosyVoice, LocalAI video and vllm-omni multipart videos', async (t) => {
  const presets = await loadRealPresets(t);
  if (!presets) return;
  const workspace = 'https://workspace.cn-beijing.maas.aliyuncs.com/api/v1';
  const { fetch, calls } = makeFetch([
    { method: 'POST', url: workspace + '/services/audio/music/generation', reply: jsonReply({ output: { audio: { url: 'https://cdn.example.net/bm.mp3' } } }) },
    { method: 'POST', url: workspace + '/services/audio/tts/SpeechSynthesizer', reply: jsonReply({ output: { audio: { url: 'https://cdn.example.net/bs.wav' } } }) },
    { method: 'POST', url: 'https://tokenhub.tencentmaas.com/v1/wand/mureka-music/generation', reply: jsonReply({ status: 'succeeded', choices: [{ url: 'https://cdn.example.net/mureka.mp3' }] }) },
    { method: 'POST', url: 'http://127.0.0.1:9880/tts', reply: binaryReply(WAV_BYTES, 'audio/wav') },
    { method: 'POST', url: 'http://127.0.0.1:50000/inference_sft', reply: { status: 200, headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from([1, 0, 2, 0, 3, 0, 4, 0]) } },
    { method: 'POST', url: 'http://127.0.0.1:8080/video', reply: jsonReply({ data: [{ url: 'https://cdn.example.net/la.mp4' }] }) },
    { method: 'POST', url: 'http://127.0.0.1:8091/v1/videos', reply: jsonReply({ id: 'video_api_1', status: 'queued' }) },
    { method: 'GET', url: 'http://127.0.0.1:8091/v1/videos/video_api_1', reply: jsonReply({ id: 'video_api_1', status: 'completed', video_url: 'https://cdn.example.net/omni.mp4' }) },
    { match: (call) => call.method === 'GET' && call.url.startsWith('https://cdn.example.net/'), reply: (call) => {
      const isVideo = call.url.endsWith('.mp4');
      const bytes = isVideo ? MP4_BYTES : call.url.endsWith('.wav') ? WAV_BYTES : MP3_BYTES;
      return binaryReply(bytes, isVideo ? 'video/mp4' : call.url.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg');
    } }
  ]);
  const music = await generateMedia({
    providerId: 'bailian-music', model: 'fun-music-v1', prompt: 'A summer pop song.', baseUrl: workspace, apiKey: API_KEY,
    options: { lyrics: 'la la', instrumental: false, gender: 'female', format: 'mp3' }
  }, { presets, fetch });
  assert.deepEqual(calls[0].json, { model: 'fun-music-v1', input: { prompt: 'A summer pop song.', lyrics: 'la la', format: 'mp3', is_instrumental: false, gender: 'female' } });
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + API_KEY);
  assert.deepEqual(music.bytes, MP3_BYTES);
  assert.equal(music.extension, 'mp3');

  const scene = await generateMedia({
    providerId: 'bailian-scene-audio', model: 'qwen-audio-3.1-tts-next', prompt: 'Restaurant ambience.', baseUrl: workspace, apiKey: API_KEY,
    options: { format: 'wav', sampleRate: 24000, channels: 1 }
  }, { presets, fetch });
  assert.deepEqual(calls[2].json, { model: 'qwen-audio-3.1-tts-next', input: { text_prompt: 'Restaurant ambience.', format: 'wav', sample_rate: 24000, channels: 1 } });
  assert.equal(scene.extension, 'wav');
  assert.deepEqual(scene.bytes, WAV_BYTES);

  const mureka = await generateMedia({
    providerId: 'tencent-mureka', model: 'mureka-music-v9', prompt: 'Dreamy synth pop.', apiKey: API_KEY,
    options: { lyrics: 'la la', instrumental: false }
  }, { presets, fetch });
  assert.equal(calls[4].url, 'https://tokenhub.tencentmaas.com/v1/wand/mureka-music/generation');
  assert.equal(calls[4].headers.Authorization, 'Bearer ' + API_KEY);
  assert.deepEqual(calls[4].json, { model: 'mureka-music-v9', prompt: 'Dreamy synth pop.', lyrics: 'la la', n: 1 });
  assert.equal(mureka.extension, 'mp3');
  assert.deepEqual(mureka.bytes, MP3_BYTES);

  const sovits = await generateMedia({
    providerId: 'gpt-sovits-speech', model: 'GPT-SoVITS', prompt: '你好世界', apiKey: API_KEY,
    options: { referencePath: '/data/ref.wav', referenceText: 'hello', referenceLanguage: 'zh', language: 'zh', speed: 1 }
  }, { presets, fetch });
  assert.deepEqual(calls[6].json, {
    text: '你好世界', text_lang: 'zh', ref_audio_path: '/data/ref.wav', prompt_lang: 'zh', prompt_text: 'hello',
    speed_factor: 1, media_type: 'wav', streaming_mode: false
  });
  assert.equal(sovits.extension, 'wav');
  assert.deepEqual(sovits.bytes, WAV_BYTES);

  const cosy = await generateMedia({
    providerId: 'cosyvoice-speech', model: 'CosyVoice-300M-SFT', prompt: '你好', apiKey: API_KEY,
    options: { voice: '中文女', sampleRate: 22050 }
  }, { presets, fetch });
  assert.ok(calls[7].rawBody instanceof FormData);
  assert.equal(calls[7].rawBody.get('tts_text'), '你好');
  assert.equal(calls[7].rawBody.get('spk_id'), '中文女');
  assert.equal(cosy.extension, 'wav');
  assert.equal(cosy.contentType, 'audio/wav');
  assert.equal(cosy.bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(cosy.bytes.readUInt32LE(24), 22050);
  assert.equal(cosy.bytes.length, 44 + 8);

  const localVideo = await generateMedia({
    providerId: 'localai-video', model: 'longcat-video', prompt: 'A leaf falls.', apiKey: API_KEY,
    options: { size: '640x480', frames: 16, fps: 8, seed: 7 }
  }, { presets, fetch });
  assert.deepEqual(calls[8].json, { model: 'longcat-video', prompt: 'A leaf falls.', width: 640, height: 480, num_frames: 16, fps: 8, seed: 7 });
  assert.equal(localVideo.extension, 'mp4');
  assert.deepEqual(localVideo.bytes, MP4_BYTES);

  const omniVideo = await generateMedia({
    providerId: 'vllm-omni-video', model: 'Wan-AI/Wan2.2-I2V-A14B-Diffusers', prompt: 'Ocean waves.', apiKey: API_KEY,
    options: { size: '832x480', frames: 33, fps: 16, seed: 1 }, pollIntervalMs: 1
  }, { presets, fetch });
  assert.ok(calls[10].rawBody instanceof FormData);
  assert.equal(calls[10].rawBody.get('model'), 'Wan-AI/Wan2.2-I2V-A14B-Diffusers');
  assert.equal(calls[10].rawBody.get('prompt'), 'Ocean waves.');
  assert.equal(calls[10].rawBody.get('num_frames'), '33');
  assert.equal(calls[10].rawBody.get('fps'), '16');
  assert.equal(calls[10].rawBody.get('seed'), '1');
  assert.equal(calls[10].rawBody.get('size'), '832x480');
  assert.equal(calls[11].url, 'http://127.0.0.1:8091/v1/videos/video_api_1');
  assert.equal(omniVideo.extension, 'mp4');
  assert.deepEqual(omniVideo.bytes, MP4_BYTES);
});

