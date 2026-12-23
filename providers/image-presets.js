/**
 * 内置图像提供商预设数据（整理自 dsh-mo-anything 参考实现 lib/adapters.js 的 PROVIDER_PRESETS，
 * 仅收录事实性元数据：服务地址、协议 id、模型列表、字段模板、操作模板与鉴权默认值）。
 *
 * - PROVIDER_PRESETS：26 个云端预设，顺序与参考清单一致；每个预设的 fields 已合并通用 OpenAI 默认字段。
 * - LOCAL_IMAGE_PRESETS：本地/自建服务预设（不在 26 项云端清单内），供字段模板反查与预设匹配使用。
 * - presetProtocolOf(presetId)：返回 { adapter, protocolOptions }；未知预设返回 null。
 * - presetIdForProvider(adapter, baseUrl, name)：按协议、主机和名称反查最匹配的预设 id，找不到返回 ""。
 */

const PROVIDER_PRESET_DATA = [
  {
    "id": "gemini",
    "name": "Google Gemini / Nano Banana",
    "baseUrl": "https://generativelanguage.googleapis.com/v1beta",
    "adapter": "google-gemini",
    "website": "https://aistudio.google.com/app/apikey",
    "models": [
      "gemini-nano-banana-2.1",
      "gemini-3.1-flash-image",
      "gemini-3-pro-image",
      "gemini-2.5-flash-image"
    ],
    "fields": {
      "prompt": {
        "path": "contents[0].parts[]",
        "wrap": "text"
      },
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": null,
      "n": null,
      "image": null,
      "quality": null
    }
  },
  {
    "id": "openai",
    "name": "OpenAI",
    "baseUrl": "https://api.openai.com/v1",
    "adapter": "",
    "website": "https://platform.openai.com/api-keys",
    "models": [],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": {
        "multipart": "image[]"
      },
      "quality": {
        "path": "quality"
      }
    }
  },
  {
    "id": "xai",
    "name": "xAI Grok Imagine",
    "baseUrl": "https://api.x.ai/v1",
    "adapter": "openai-images",
    "protocolOptions": {
      "edit": "none"
    },
    "website": "https://console.x.ai/",
    "models": [
      "grok-imagine-image-2.0"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": null,
      "quality": null
    }
  },
  {
    "id": "recraft",
    "name": "Recraft",
    "baseUrl": "https://external.api.recraft.ai/v1",
    "adapter": "recraft",
    "website": "https://www.recraft.ai/profile/api",
    "models": [
      "recraftv4_1",
      "recraftv4",
      "recraftv3",
      "recraftv2"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": {
        "multipart": "image"
      },
      "quality": null
    }
  },
  {
    "id": "ideogram",
    "name": "Ideogram",
    "baseUrl": "https://api.ideogram.ai",
    "adapter": "ideogram",
    "website": "https://developer.ideogram.ai/",
    "models": [
      "ideogram-3",
      "ideogram-4",
      "ideogram-4-5",
      "ideogram-4-6",
      "ideogram-4-transparent"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": null,
      "n": {
        "path": "num_images"
      },
      "image": null,
      "quality": {
        "path": "quality"
      }
    }
  },
  {
    "id": "stability",
    "name": "Stability AI",
    "baseUrl": "https://api.stability.ai",
    "adapter": "stability",
    "website": "https://platform.stability.ai/account/keys",
    "models": [
      "core",
      "sd3.5-large"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": null,
      "n": null,
      "image": {
        "multipart": "image"
      },
      "quality": null
    }
  },
  {
    "id": "together",
    "name": "Together AI",
    "baseUrl": "https://api.together.xyz/v1",
    "adapter": "openai-images",
    "protocolOptions": {
      "edit": "none"
    },
    "website": "https://api.together.ai/settings/api-keys",
    "models": [
      "black-forest-labs/FLUX.1-schnell",
      "black-forest-labs/FLUX.1-dev"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": null,
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": null,
      "quality": null
    }
  },
  {
    "id": "fireworks",
    "name": "Fireworks AI",
    "baseUrl": "https://api.fireworks.ai/inference/v1",
    "adapter": "custom",
    "website": "https://fireworks.ai/account/api-keys",
    "models": [
      "flux-1-schnell-fp8"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "inPrompt": true
      },
      "model": null,
      "n": null,
      "image": null,
      "quality": null
    },
    "operations": {
      "version": 1,
      "generate": {
        "path": "workflows/accounts/fireworks/models/flux-1-schnell-fp8/text_to_image",
        "input": "explicit",
        "fields": {
          "prompt": {
            "path": "prompt"
          },
          "negative": {
            "inPrompt": true
          },
          "aspect": {
            "path": "aspect_ratio"
          }
        },
        "headers": {
          "Accept": "image/png"
        },
        "output": "binary"
      }
    }
  },
  {
    "id": "novita",
    "name": "Novita AI",
    "baseUrl": "https://api.novita.ai/v3beta",
    "adapter": "custom",
    "website": "https://novita.ai/settings/key-management",
    "models": [
      "flux-1-schnell"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "inPrompt": true
      },
      "model": null,
      "n": null,
      "image": null,
      "quality": null
    },
    "operations": {
      "version": 1,
      "generate": {
        "path": "flux-1-schnell",
        "input": "explicit",
        "body": {
          "response_image_format": "png"
        },
        "fields": {
          "prompt": {
            "path": "prompt"
          },
          "negative": {
            "inPrompt": true
          },
          "width": {
            "path": "width"
          },
          "height": {
            "path": "height"
          },
          "n": {
            "path": "image_num"
          }
        },
        "output": {
          "kind": "json",
          "pick": [
            {
              "path": "images.0.image_url",
              "as": "url"
            }
          ]
        }
      }
    }
  },
  {
    "id": "minimax",
    "name": "MiniMax",
    "baseUrl": "https://api.minimax.io/v1",
    "adapter": "openai-images",
    "website": "https://platform.minimax.io/user-center/basic-information/interface-key",
    "models": [
      "MiniMax-H3-Image",
      "MiniMax-H3-Image-Highspeed"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": {
        "multipart": "image[]"
      },
      "quality": null
    }
  },
  {
    "id": "minimax-cn",
    "name": "MiniMax 中国",
    "baseUrl": "https://api.minimax.cn/v1",
    "adapter": "openai-images",
    "website": "https://platform.minimax.cn/user-center/basic-information/interface-key",
    "models": [
      "MiniMax-H3-Image",
      "MiniMax-H3-Image-Highspeed"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": {
        "multipart": "image[]"
      },
      "quality": null
    }
  },
  {
    "id": "moss",
    "name": "MOSS",
    "baseUrl": "https://api.mosi.cn/v1",
    "adapter": "openai-images",
    "website": "https://platform.moss.cn/app/api-keys/",
    "models": [
      "moss-image-sft-1.0",
      "moss-image-base-1.0"
    ],
    "protocolOptions": {
      "edit": "none"
    },
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": {
        "path": "model"
      },
      "n": null,
      "image": null,
      "quality": null
    }
  },
  {
    "id": "openrouter",
    "name": "OpenRouter",
    "baseUrl": "https://openrouter.ai/api/v1",
    "adapter": "openrouter-images",
    "website": "https://openrouter.ai/settings/keys",
    "models": [
      "google/gemini-3.1-flash-image",
      "openai/gpt-image-2.5-flare",
      "black-forest-labs/flux.2-pro"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": null,
      "quality": null
    }
  },
  {
    "id": "azure",
    "name": "Azure OpenAI",
    "baseUrl": "https://YOUR-RESOURCE.openai.azure.com/openai/v1",
    "adapter": "openai-images",
    "auth": {
      "mode": "api-key"
    },
    "website": "https://portal.azure.com/",
    "models": [],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": null,
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": {
        "multipart": "image[]"
      },
      "quality": {
        "path": "quality"
      }
    }
  },
  {
    "id": "azure-mai",
    "name": "Microsoft Foundry (MAI-Image)",
    "baseUrl": "https://YOUR-RESOURCE.services.ai.azure.com/mai/v1",
    "adapter": "custom",
    "auth": {
      "mode": "api-key"
    },
    "website": "https://ai.azure.com/",
    "models": [],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "inPrompt": true
      },
      "model": {
        "path": "model"
      },
      "n": null,
      "image": {
        "multipart": "image"
      },
      "quality": null
    },
    "operations": {
      "version": 1,
      "generate": {
        "path": "images/generations",
        "input": "explicit",
        "fields": {
          "prompt": {
            "path": "prompt"
          },
          "negative": {
            "inPrompt": true
          },
          "model": {
            "path": "model"
          },
          "width": {
            "path": "width"
          },
          "height": {
            "path": "height"
          }
        },
        "output": "openai"
      },
      "edit": {
        "path": "images/edits",
        "input": "explicit",
        "transport": "multipart",
        "maxImages": 5,
        "imageTypes": [
          "image/jpeg",
          "image/png"
        ],
        "fields": {
          "prompt": {
            "multipart": "prompt"
          },
          "negative": {
            "inPrompt": true
          },
          "model": {
            "multipart": "model"
          },
          "image": {
            "multipart": "image"
          }
        },
        "output": "openai"
      }
    }
  },
  {
    "id": "bfl",
    "name": "Black Forest Labs (FLUX)",
    "baseUrl": "https://api.bfl.ai/v1",
    "adapter": "bfl",
    "website": "https://dashboard.bfl.ai/",
    "models": [
      "flux-2-pro",
      "flux-2-max",
      "flux-3-image",
      "flux-kontext-pro"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": null,
      "n": null,
      "image": {
        "numbered": "input_image",
        "as": "dataUrl"
      },
      "quality": null
    }
  },
  {
    "id": "fal",
    "name": "fal.ai",
    "baseUrl": "https://queue.fal.run",
    "adapter": "fal",
    "website": "https://fal.ai/dashboard/keys",
    "models": [
      "fal-ai/flux-2-pro",
      "fal-ai/flux-pro/kontext"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": null,
      "n": {
        "path": "num_images"
      },
      "image": null,
      "quality": null
    }
  },
  {
    "id": "replicate",
    "name": "Replicate",
    "baseUrl": "https://api.replicate.com/v1",
    "adapter": "replicate",
    "website": "https://replicate.com/account/api-tokens",
    "models": [
      "black-forest-labs/flux-2-pro"
    ],
    "fields": {
      "prompt": {
        "path": "input.prompt"
      },
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": null,
      "n": null,
      "image": null,
      "quality": null
    }
  },
  {
    "id": "volcengine",
    "name": "火山方舟",
    "baseUrl": "https://ark.cn-beijing.volces.com/api/v3",
    "adapter": "openai-images",
    "website": "https://console.volcengine.com/ark/region:cn-beijing/apiKey",
    "models": [],
    "protocolOptions": {
      "edit": "same"
    },
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": null,
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": {
        "path": "image",
        "as": "dataUrl"
      },
      "quality": null
    }
  },
  {
    "id": "volcengine-plan",
    "name": "火山方舟 Agent Plan",
    "baseUrl": "https://ark.cn-beijing.volces.com/api/plan/v3",
    "adapter": "openai-images",
    "website": "https://console.volcengine.com/ark/region:cn-beijing/subscription/agent-plan",
    "models": [],
    "protocolOptions": {
      "edit": "same"
    },
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": null,
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": {
        "path": "image",
        "as": "dataUrl"
      },
      "quality": null
    }
  },
  {
    "id": "dashscope",
    "name": "阿里云百炼 · Qwen-Image",
    "baseUrl": "https://dashscope.aliyuncs.com/api/v1",
    "adapter": "dashscope-qwen-image",
    "website": "https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key",
    "models": [
      "qwen-image-3.0-pro",
      "qwen-image-3.0"
    ],
    "fields": {
      "prompt": {
        "path": "input.messages[0].content[]",
        "wrap": "text"
      },
      "negative": {
        "path": "parameters.negative_prompt"
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "parameters.n"
      },
      "image": {
        "path": "input.messages[0].content[]",
        "wrap": "image",
        "as": "dataUrl"
      },
      "quality": null
    }
  },
  {
    "id": "dashscope-wanx",
    "name": "阿里云百炼 · 通义万相",
    "baseUrl": "https://dashscope.aliyuncs.com/api/v1",
    "adapter": "dashscope-wanx",
    "website": "https://platform.qianwenai.com/home/api-keys",
    "models": [
      "wan2.6-t2i",
      "wan2.7-image-pro",
      "wan2.7-image",
      "wanx2.1-t2i-turbo"
    ],
    "fields": {
      "prompt": {
        "path": "input.prompt"
      },
      "negative": {
        "path": "input.negative_prompt"
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "parameters.n"
      },
      "image": null,
      "quality": null
    }
  },
  {
    "id": "tencent-tokenhub",
    "name": "腾讯云 TokenHub",
    "baseUrl": "https://tokenhub.tencentmaas.com/v1",
    "adapter": "tokenhub-hy-image",
    "website": "https://console.cloud.tencent.com/tokenhub/apikey",
    "models": [
      "hy-image-v3.5-preview"
    ],
    "fields": {
      "prompt": null,
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": {
        "path": "model"
      },
      "n": null,
      "image": null,
      "quality": null
    }
  },
  {
    "id": "siliconflow",
    "name": "硅基流动",
    "baseUrl": "https://api.siliconflow.cn/v1",
    "adapter": "openai-images",
    "website": "https://cloud.siliconflow.cn/account/ak",
    "models": [],
    "protocolOptions": {
      "edit": "same"
    },
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": {
        "path": "model"
      },
      "n": null,
      "image": {
        "path": "image",
        "as": "dataUrl"
      },
      "quality": null
    }
  },
  {
    "id": "bigmodel",
    "name": "智谱 BigModel",
    "baseUrl": "https://open.bigmodel.cn/api/paas/v4",
    "adapter": "openai-images",
    "website": "https://bigmodel.cn/apikey/platform",
    "models": [],
    "protocolOptions": {
      "edit": "none"
    },
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "appendToPrompt": "\n\nAvoid: "
      },
      "model": {
        "path": "model"
      },
      "n": null,
      "image": null,
      "quality": null
    }
  },
  {
    "id": "modelscope",
    "name": "魔搭 ModelScope",
    "baseUrl": "https://api-inference.modelscope.cn",
    "adapter": "modelscope",
    "website": "https://www.modelscope.cn/my/myaccesstoken",
    "models": [
      "Qwen/Qwen-Image-2.1",
      "Qwen/Qwen-Image-2.1-Turbo",
      "Qwen/Qwen-Image-Edit"
    ],
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": {
        "path": "model"
      },
      "n": null,
      "image": {
        "path": "image_url",
        "as": "dataUrl"
      },
      "quality": null
    }
  }
];

const LOCAL_PRESET_DATA = [
  {
    "id": "sd-server",
    "name": "stable-diffusion.cpp (sd-server)",
    "adapter": "openai-images",
    "baseUrl": "http://127.0.0.1:8080/v1",
    "optionalKey": true,
    "supportsModels": true,
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": {
        "multipart": "image[]"
      },
      "quality": null
    }
  },
  {
    "id": "localai",
    "name": "LocalAI",
    "adapter": "openai-images",
    "baseUrl": "http://127.0.0.1:8080/v1",
    "optionalKey": true,
    "supportsModels": true,
    "protocolOptions": {
      "edit": "none"
    },
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": null,
      "quality": null
    }
  },
  {
    "id": "a1111",
    "name": "AUTOMATIC1111 / Forge / SD.Next / Draw Things",
    "adapter": "a1111",
    "baseUrl": "http://127.0.0.1:7860",
    "optionalKey": true,
    "supportsModels": true,
    "auth": {
      "mode": "basic"
    },
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": {
        "path": "override_settings.sd_model_checkpoint"
      },
      "n": null,
      "image": {
        "path": "init_images[]",
        "as": "base64"
      },
      "quality": null
    }
  },
  {
    "id": "comfyui",
    "name": "ComfyUI",
    "adapter": "comfyui",
    "baseUrl": "http://127.0.0.1:8188",
    "optionalKey": true,
    "supportsModels": true,
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": {
        "path": "model"
      },
      "n": null,
      "image": {
        "path": "image"
      },
      "quality": null
    }
  },
  {
    "id": "swarmui",
    "name": "SwarmUI",
    "adapter": "swarmui",
    "baseUrl": "http://127.0.0.1:7801",
    "optionalKey": true,
    "supportsModels": true,
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negativeprompt"
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "images"
      },
      "image": null,
      "quality": null
    }
  },
  {
    "id": "openai-gateway",
    "name": "其他 OpenAI 兼容网关",
    "adapter": "openai-images",
    "baseUrl": "http://127.0.0.1:3000/v1",
    "optionalKey": true,
    "supportsModels": true,
    "fields": {
      "prompt": {
        "path": "prompt"
      },
      "negative": {
        "path": "negative_prompt"
      },
      "model": {
        "path": "model"
      },
      "n": {
        "path": "n"
      },
      "image": {
        "multipart": "image[]"
      },
      "quality": null
    }
  }
];

const clone = (value) => structuredClone(value);

/** 26 个云端内置图像提供商预设（数组，保持参考清单顺序）。 */
export const PROVIDER_PRESETS = PROVIDER_PRESET_DATA.map(clone);

/** 本地/自建服务预设；结构与云端预设相同，供内部字段模板与预设匹配使用。 */
export const LOCAL_IMAGE_PRESETS = LOCAL_PRESET_DATA.map(clone);

const ALL_PRESETS = [...PROVIDER_PRESET_DATA, ...LOCAL_PRESET_DATA];

/** 预设自己声明的协议与协议级选项；OpenAI 官方预设的 adapter 为空串，按 openai-images 处理。 */
export function presetProtocolOf(presetId) {
  const id = String(presetId || "").trim();
  if (!id) return null;
  const preset = ALL_PRESETS.find((item) => item.id === id);
  if (!preset) return null;
  return {
    adapter: String(preset.adapter || "openai-images").trim().toLowerCase(),
    protocolOptions: { ...(preset.protocolOptions || {}) }
  };
}

function hostOfUrl(baseUrl) {
  const text = String(baseUrl || "").trim();
  if (!text) return "";
  try { return new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : "https://" + text).hostname.toLowerCase(); }
  catch (_error) { return ""; }
}

function pathOfUrl(baseUrl) {
  const text = String(baseUrl || "").trim();
  if (!text) return "";
  try { return new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : "https://" + text).pathname; }
  catch (_error) { return ""; }
}

function familyMatches(presetId, host, pathname) {
  if (!host) return false;
  if (presetId === "azure") return /(^|\.)openai\.azure\.com$/.test(host) || /(^|\.)services\.ai\.azure\.com$/.test(host) && !/^\/mai\/v1(?:\/|$)/i.test(pathname);
  if (presetId === "azure-mai") return /(^|\.)services\.ai\.azure\.com$/.test(host) && /^\/mai\/v1(?:\/|$)/i.test(pathname);
  return false;
}

function hostMatchesPreset(preset, host, pathname) {
  if (familyMatches(preset.id, host, pathname)) return true;
  return hostOfUrl(preset.baseUrl) === host;
}

/** 按 (adapter, baseUrl, name) 反查内置预设 id；baseUrl 支持带/不带协议，名称可省略。 */
export function presetIdForProvider(adapter, baseUrl, name) {
  const wantedAdapter = String(adapter || "").trim().toLowerCase();
  const host = hostOfUrl(baseUrl);
  const pathname = pathOfUrl(baseUrl);
  let candidates = ALL_PRESETS;
  if (wantedAdapter) {
    candidates = candidates.filter((preset) => String(preset.adapter || "openai-images").trim().toLowerCase() === wantedAdapter);
  }
  if (!candidates.length) return "";
  const byHost = host ? candidates.filter((preset) => hostMatchesPreset(preset, host, pathname)) : [];
  let shortlist = byHost;
  const wantedName = String(name || "").trim().toLowerCase();
  if (wantedName) {
    const pool = shortlist.length ? shortlist : candidates;
    const exact = pool.find((preset) => String(preset.name || "").trim().toLowerCase() === wantedName);
    if (exact) return exact.id;
    const fuzzy = pool.find((preset) => {
      const presetName = String(preset.name || "").trim().toLowerCase();
      return presetName && (presetName.includes(wantedName) || wantedName.includes(presetName));
    });
    if (fuzzy && (shortlist.length || !host)) return fuzzy.id;
  }
  if (shortlist.length) return shortlist[0].id;
  if (wantedName) {
    const fuzzy = candidates.find((preset) => {
      const presetName = String(preset.name || "").trim().toLowerCase();
      return presetName && (presetName.includes(wantedName) || wantedName.includes(presetName));
    });
    if (fuzzy) return fuzzy.id;
  }
  return shortlist.length ? shortlist[0].id : "";
}
