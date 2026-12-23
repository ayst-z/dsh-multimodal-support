/**
 * 模型级尺寸 / 质量 / 字段 / 请求常量规则。
 * 这些是按模型名与主机匹配的事实数据，整理自 dsh-mo-anything 参考实现的 lib/model-rules.js；
 * 匹配与落位逻辑为本仓库重写。
 */
import { ASPECT_CHOICES, aspectLabel, nearestAspect } from './http.js';

export const GEMINI_25_IMAGE = /2[._-]5[-_.]flash[-_.]image/i;
export const isGeminiImageModel = (model) => /gemini[^ ]*image|nano[-_.]banana/i.test(String(model || ''));
export const STABILITY_SD3_MODEL = /sd3(?:\.5)?-(?:large(?:-turbo)?|medium|flash)/i;
export const IDEOGRAM_45 = /(?:^|[^a-z0-9])ideogram[-_.]+4[-_.]+5(?=$|[^a-z0-9])/i;
export const IDEOGRAM_46 = /(?:^|[^a-z0-9])ideogram[-_.]+4[-_.]+6(?=$|[^a-z0-9])/i;
export const IDEOGRAM_EDIT = new RegExp(IDEOGRAM_45.source + '|' + IDEOGRAM_46.source, 'i');
export const WAN_26_T2I = /\bwan2\.6-t2i\b/i;
export const WAN_27_IMAGE = /\bwan2\.7-image\b/i;
export const WAN_27_IMAGE_PRO = /\bwan2\.7-image-pro\b/i;
export const TOKENHUB_HY_IMAGE = /hy[-_.]image[-_.]v?3[._-]5[-_.]preview/i;

const GPT_IMAGE = /gpt[-_.]?image/i;
const GLM_IMAGE = /glm-?image/i;
const BIGMODEL_HOST = '^open\\.bigmodel\\.cn$';
const MOSS_IMAGE = /^moss-image-(?:base|sft)-/i;
const MOSS_API_HOST = '^api\\.mosi\\.cn$';
const GEMINI_IMAGE = /gemini[^ ]*image|nano[-_.]banana/i;
const SEEDREAM_5_LITE = /seedream-?5[.-]?0-lite/i;
const SEEDREAM_5 = /seedream-?5[.-]?[05]/i;
const SEEDREAM_45 = /seedream-?4[.-]?5/i;
const SEEDREAM_40 = /seedream-?4[.-]?0/i;

const TIERS_1K_2K_4K = [
  { value: '1K', pixels: 1048576 }, { value: '2K', pixels: 4194304 }, { value: '4K', pixels: 16777216 }
];
const TIERS_1K_15K_2K = [
  { value: '1K', pixels: 1048576 }, { value: '1.5K', pixels: 2359296 }, { value: '2K', pixels: 4194304 }
];
const TIERS_2K_4K = [{ value: '2K', pixels: 4194304 }, { value: '4K', pixels: 16777216 }];
const TIERS_2K_3K_4K = [
  { value: '2K', pixels: 4194304 }, { value: '3K', pixels: 9437184 }, { value: '4K', pixels: 16777216 }
];
const TIERS_512_1K_2K_4K = [
  { value: '512', pixels: 262144 }, { value: '1K', pixels: 1048576 },
  { value: '2K', pixels: 4194304 }, { value: '4K', pixels: 16777216 }
];
const GEMINI_STANDARD_ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
const GEMINI_ASPECTS = [...GEMINI_STANDARD_ASPECTS, '1:4', '4:1', '1:8', '8:1'];
const GEMINI_IMAGE_SIZE = {
  mode: 'aspect',
  field: 'generationConfig.imageConfig.aspectRatio',
  second: { from: 'tier', field: 'generationConfig.imageConfig.imageSize' }
};
const IDEOGRAM_2K_SIZES = [
  '2048x2048', '1440x2880', '2880x1440', '1664x2496', '2496x1664', '1792x2240', '2240x1792',
  '1440x2560', '2560x1440', '1600x2560', '2560x1600', '1728x2304', '2304x1728', '1296x3168',
  '3168x1296', '1152x2944', '2944x1152', '1248x3328', '3328x1248', '1280x3072', '3072x1280',
  '1024x3072', '3072x1024', '1024x1024', '896x1120', '1120x896', '864x1152', '1152x864',
  '832x1248', '1248x832', '800x1280', '1280x800', '720x1280', '1280x720', '720x1440', '1440x720'
];
const IDEOGRAM_LEGACY_QUALITY = { turbo: 'low', default: 'medium', quality: 'high' };

/* ------------------------------------------------------------ 尺寸规则 */

export const SIZE_RULES = [
  {
    match: TOKENHUB_HY_IMAGE, adapters: ['tokenhub-hy-image'],
    size: { mode: 'wh-string', field: 'size' },
    domain: { minSide: 256, maxSide: 8192, maxPixels: 16777216 }
  },
  {
    match: /flux-?3/i, host: 'bfl\\.ai',
    size: { mode: 'aspect', field: 'aspect_ratio' },
    domain: {
      aspects: ['21:9', '2:1', '16:9', '3:2', '7:5', '4:3', '5:4', '1:1', '4:5', '3:4', '5:7', '2:3', '9:16', '1:2', '9:21', 'auto'],
      tiers: [
        { value: '768sq', pixels: 589824 }, { value: '1k', pixels: 1048576 }, { value: '1.5k', pixels: 2359296 },
        { value: '2k', pixels: 4194304 }, { value: '4k', pixels: 16777216 }
      ],
      minSide: 256, maxSide: 6256, maxPixels: 16822272
    }
  },
  {
    match: /.*/, host: 'bfl\\.ai', size: { mode: 'wh-fields' },
    domain: { minSide: 64, maxPixels: 4194304 }
  },
  {
    match: /gemini/i, host: 'openrouter\\.ai', size: { mode: 'aspect', field: 'aspect_ratio' },
    domain: { tiers: TIERS_512_1K_2K_4K, default: '1024x1024' }
  },
  {
    match: /.*/, host: 'openrouter\\.ai', size: { mode: 'aspect', field: 'aspect_ratio' },
    domain: { default: '1024x1024' }
  },
  {
    match: /.*/, host: 'api\\.together\\.xyz', size: { mode: 'wh-fields' }, domain: { default: '1024x1024' }
  },
  {
    match: /.*/, host: 'stability\\.ai', size: { mode: 'aspect', field: 'aspect_ratio' },
    domain: {
      aspects: ['21:9', '16:9', '3:2', '5:4', '1:1', '4:5', '2:3', '9:16', '9:21'],
      default: '1024x1024', hint: 'fixedPixels'
    }
  },
  {
    match: /.*/, host: 'api\\.x\\.ai',
    size: { mode: 'aspect', field: 'aspect_ratio', second: { from: 'tier', field: 'resolution' } },
    domain: {
      aspects: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '2:1', '1:2', '19.5:9', '9:19.5', '20:9', '9:20', '21:9', '5:2'],
      tiers: [{ value: '1k', pixels: 1048576 }, { value: '2k', pixels: 4194304 }],
      default: '1024x1024'
    }
  },
  {
    match: /mai[-_. ]image[-_. ]2[.-]6/i, host: '(?:^|\\.)services\\.ai\\.azure\\.com$',
    basePath: /^\/mai\/v1(?:\/|$)/i, adapters: ['custom'],
    size: { mode: 'wh-fields', field: 'width' },
    domain: { minSide: 768, maxPixels: 2359296, default: '1024x1024' }
  },
  {
    match: /.*/, host: '(?:^|\\.)services\\.ai\\.azure\\.com$',
    basePath: /^\/mai\/v1(?:\/|$)/i, adapters: ['custom'], generic: true,
    size: { mode: 'wh-fields', field: 'width' },
    domain: { minSide: 768, maxPixels: 1048576, default: '1024x1024' }
  },
  {
    match: /.*/, host: 'openai\\.azure\\.com|services\\.ai\\.azure\\.com', adapters: ['openai-images'],
    size: { mode: 'wh-string', field: 'size' },
    domain: { multiple: 16, minPixels: 655360, maxPixels: 8294400, default: '1024x1024' }
  },
  {
    match: /qwen-image-edit/i, host: 'api\\.siliconflow\\.cn',
    size: { mode: 'none' }, domain: { hint: 'noSizeField' }
  },
  {
    match: /qwen-image/i, host: 'api\\.siliconflow\\.cn',
    size: { mode: 'wh-string', field: 'image_size' },
    domain: {
      allowed: ['1328x1328', '1664x928', '928x1664', '1472x1140', '1140x1472', '1584x1056', '1056x1584'],
      allowCustom: true, custom: true
    }
  },
  {
    match: /.*/, host: 'api\\.siliconflow\\.cn',
    size: { mode: 'wh-string', field: 'image_size' },
    domain: {
      allowed: ['1024x1024', '960x1280', '768x1024', '720x1440', '720x1280'],
      allowCustom: true, custom: true
    }
  },
  {
    match: /qwen-image/i, host: 'dashscope\\.aliyuncs\\.com',
    size: { mode: 'wh-string', field: 'size', separator: '*' },
    domain: { allowCustom: true, minPixels: 262144, maxPixels: 4194304, hint: 'modelDecides' }
  },
  {
    match: /flux/i, host: 'api-inference\\.modelscope\\.(cn|ai)',
    size: { mode: 'wh-string', field: 'size' },
    domain: { multiple: 16, minSide: 64, maxSide: 1024, default: '1024x1024' }
  },
  {
    match: /qwen-image/i, host: 'api-inference\\.modelscope\\.(cn|ai)',
    size: { mode: 'wh-string', field: 'size' },
    domain: { multiple: 16, minSide: 64, maxSide: 1664, default: '1024x1024' }
  },
  {
    match: /z-image/i, host: 'api-inference\\.modelscope\\.(cn|ai)',
    size: { mode: 'wh-string', field: 'size' },
    domain: { multiple: 16, minSide: 512, maxSide: 2048, default: '1024x1024' }
  },
  {
    match: /.*/, host: 'api-inference\\.modelscope\\.(cn|ai)',
    size: { mode: 'wh-string', field: 'size' },
    domain: { multiple: 16, minSide: 64, maxSide: 2048, default: '1024x1024' }
  },
  {
    match: SEEDREAM_5_LITE, host: 'volces\\.com', size: { mode: 'tier', field: 'size' },
    domain: { tiers: TIERS_2K_3K_4K, minPixels: 3686400, maxPixels: 16777216, default: '1024x1024', custom: true }
  },
  {
    match: SEEDREAM_5, host: 'volces\\.com', size: { mode: 'tier', field: 'size' },
    domain: { tiers: TIERS_1K_15K_2K, minPixels: 921600, maxPixels: 4624220, default: '1024x1024', custom: true }
  },
  {
    match: SEEDREAM_45, host: 'volces\\.com', size: { mode: 'tier', field: 'size' },
    domain: { tiers: TIERS_2K_4K, minPixels: 3686400, maxPixels: 16777216, default: '1024x1024', custom: true }
  },
  {
    match: SEEDREAM_40, host: 'volces\\.com', size: { mode: 'tier', field: 'size' },
    domain: { tiers: TIERS_1K_2K_4K, minPixels: 921600, maxPixels: 16777216, default: '1024x1024', custom: true }
  },
  {
    match: /.*/, host: 'volces\\.com', size: { mode: 'tier', field: 'size' },
    domain: { tiers: TIERS_2K_3K_4K, default: '1024x1024', custom: true }
  },
  {
    match: GPT_IMAGE, size: { mode: 'wh-string', field: 'size' },
    domain: { multiple: 16, minPixels: 655360, maxPixels: 8294400, default: '1024x1024' }
  },
  {
    match: /dall-?e-?3/i, size: { mode: 'wh-string', field: 'size' },
    domain: { allowed: ['1024x1024', '1792x1024', '1024x1792'], default: '1024x1024' }
  },
  {
    match: /3[._-]1[-_.]flash[-_.]image/i, adapters: ['google-gemini'],
    size: GEMINI_IMAGE_SIZE,
    domain: { aspects: GEMINI_ASPECTS, tiers: TIERS_512_1K_2K_4K, default: '1024x1024' }
  },
  {
    match: /3[._-]1[-_.]flash[-_.]lite[-_.]image|nano[-_.]banana[-_.]2[-_.]lite/i, adapters: ['google-gemini'],
    size: GEMINI_IMAGE_SIZE,
    domain: { aspects: GEMINI_STANDARD_ASPECTS, tiers: TIERS_1K_2K_4K.slice(0, 1), default: '1024x1024' }
  },
  {
    match: /nano[-_.]banana/i, adapters: ['google-gemini'], size: GEMINI_IMAGE_SIZE,
    domain: { aspects: GEMINI_ASPECTS, tiers: TIERS_1K_2K_4K, default: '1024x1024' }
  },
  {
    match: GEMINI_25_IMAGE, adapters: ['google-gemini'], size: { mode: 'none' }, domain: { hint: 'noSizeField' }
  },
  {
    match: /gemini[^ ]*image|3[-_.]pro[-_.]image/i, adapters: ['google-gemini'], size: GEMINI_IMAGE_SIZE,
    domain: { aspects: GEMINI_STANDARD_ASPECTS, tiers: TIERS_1K_2K_4K, default: '1024x1024' }
  },
  {
    match: SEEDREAM_5_LITE, size: { mode: 'wh-string', field: 'size' },
    domain: { tiers: TIERS_2K_3K_4K, minPixels: 3686400, maxPixels: 16777216, custom: true }
  },
  {
    match: SEEDREAM_5, size: { mode: 'wh-string', field: 'size' },
    domain: { tiers: TIERS_1K_15K_2K, minPixels: 921600, maxPixels: 4624220, custom: true }
  },
  {
    match: SEEDREAM_45, size: { mode: 'wh-string', field: 'size' },
    domain: { tiers: TIERS_2K_4K, minPixels: 3686400, maxPixels: 16777216, custom: true }
  },
  {
    match: SEEDREAM_40, size: { mode: 'wh-string', field: 'size' },
    domain: { tiers: TIERS_1K_2K_4K, minPixels: 921600, maxPixels: 16777216, custom: true }
  },
  {
    match: /ideogram-4-transparent/i, size: { mode: 'aspect', field: 'aspect_ratio' },
    domain: {
      aspects: ['auto', '1x4', '1x3', '1x2', '9x16', '10x16', '2x3', '3x4', '4x5', '1x1', '5x4', '4x3', '3x2', '16x10', '16x9', '2x1', '3x1', '4x1'],
      tiers: [
        { value: '1k', pixels: 1048576 }, { value: '2k', pixels: 4194304 },
        { value: '4k', pixels: 16777216 }, { value: '8k', pixels: 67108864 }
      ],
      default: '1024x1024'
    }
  },
  {
    match: IDEOGRAM_45, adapters: ['ideogram'], size: { mode: 'wh-string', field: 'size' },
    domain: { allowed: IDEOGRAM_2K_SIZES, default: '1024x1024' }
  },
  {
    match: IDEOGRAM_46, adapters: ['ideogram'], size: { mode: 'wh-string', field: 'size' },
    domain: {
      allowCustom: true, multiple: 32, minSide: 256, maxSide: 8192, maxPixels: 4096 ** 2, maxAspect: 6,
      default: '1024x1024'
    }
  },
  {
    match: /ideogram-4/i, size: { mode: 'wh-string', field: 'resolution' },
    domain: {
      aspects: ['auto', '1x3', '3x1', '1x2', '2x1', '9x16', '16x9', '10x16', '16x10', '2x3', '3x2', '3x4', '4x3', '4x5', '5x4', '1x1'],
      default: '1024x1024',
      allowed: [...IDEOGRAM_2K_SIZES, '512x1536', '1536x512'],
      allowCustom: false
    }
  },
  {
    match: /ideogram/i, size: { mode: 'aspect', field: 'aspect_ratio' },
    domain: {
      aspects: ['auto', '1x3', '3x1', '1x2', '2x1', '9x16', '16x9', '10x16', '16x10', '2x3', '3x2', '3x4', '4x3', '4x5', '5x4', '1x1'],
      default: '1024x1024'
    }
  },
  {
    match: /recraft.*_pro(?![a-z0-9])/i, size: { mode: 'wh-string', field: 'size' },
    domain: {
      allowed: [
        '2048x2048', '3072x1536', '1536x3072', '2560x1664', '1664x2560', '2432x1792', '1792x2432',
        '2304x1792', '1792x2304', '1664x2688', '2560x1792', '1792x2560', '2688x1536', '1536x2688'
      ],
      allowCustom: false
    }
  },
  {
    match: /recraftv[23]|v[23]_/i, size: { mode: 'wh-string', field: 'size' },
    domain: {
      allowed: [
        '1024x1024', '2048x1024', '1024x2048', '1536x1024', '1024x1536', '1365x1024', '1024x1365',
        '1280x1024', '1024x1280', '1024x1707', '1434x1024', '1024x1434', '1820x1024', '1024x1820'
      ],
      allowCustom: false
    }
  },
  {
    match: /_vector/i, size: { mode: 'wh-string', field: 'size', control: 'aspect' },
    domain: {
      aspects: ['1:1', '2:1', '1:2', '3:2', '2:3', '4:3', '3:4', '5:4', '4:5', '16:9', '9:16'],
      allowed: [
        '1024x1024', '1536x768', '768x1536', '1280x832', '832x1280', '1216x896', '896x1216',
        '1152x896', '896x1152', '832x1344', '1280x896', '896x1280', '1344x768', '768x1344'
      ],
      allowCustom: false
    }
  },
  {
    match: /recraft/i, size: { mode: 'wh-string', field: 'size' },
    domain: {
      allowed: [
        '1024x1024', '1536x768', '768x1536', '1280x832', '832x1280', '1216x896', '896x1216',
        '1152x896', '896x1152', '832x1344', '1280x896', '896x1280', '1344x768', '768x1344'
      ],
      allowCustom: false
    }
  },
  {
    match: MOSS_IMAGE, host: MOSS_API_HOST, adapters: ['openai-images'],
    size: { mode: 'wh-string', field: 'size' },
    domain: { allowCustom: true, multiple: 16, minSide: 256, maxSide: 2048, maxPixels: 2097152, default: '1024x1024' }
  },
  {
    match: /cogview/i, size: { mode: 'wh-string', field: 'size' },
    domain: { allowCustom: true, multiple: 16, minSide: 512, maxSide: 2048, maxPixels: 2097152 }
  },
  {
    match: GLM_IMAGE, size: { mode: 'wh-string', field: 'size' },
    domain: { allowCustom: true, multiple: 32, minSide: 1024, maxSide: 2048, maxPixels: 4194304 }
  },
  {
    match: WAN_27_IMAGE_PRO, size: { mode: 'tier', field: 'parameters.size', separator: '*' },
    domain: {
      tiers: TIERS_1K_2K_4K, minPixels: 589824, maxPixels: 16777216,
      allowed: ['1280x1280', '1696x960', '960x1696', '1472x1104', '1104x1472'],
      allowCustom: true, custom: true, default: '1280x1280', hint: 'modelDecides'
    }
  },
  {
    match: WAN_27_IMAGE, size: { mode: 'tier', field: 'parameters.size', separator: '*' },
    domain: {
      tiers: TIERS_1K_2K_4K.slice(0, 2), minPixels: 589824, maxPixels: 4194304,
      allowed: ['1280x1280', '1696x960', '960x1696', '1472x1104', '1104x1472'],
      allowCustom: true, custom: true, default: '1280x1280', hint: 'modelDecides'
    }
  },
  {
    match: /wanx|wan[0-9]/i, size: { mode: 'tier', field: 'parameters.size', separator: '*' },
    domain: {
      allowed: ['1280x1280', '1696x960', '960x1696', '1472x1104', '1104x1472'],
      allowCustom: true, custom: true, default: '1280x1280', hint: 'modelDecides'
    }
  },
  {
    match: /h3[-_ ]?image/i,
    size: { mode: 'aspect', field: 'aspect_ratio', second: { from: 'tier', field: 'area' } },
    domain: {
      aspects: ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16', '21:9', '3:1', '1:3'],
      tiers: TIERS_1K_2K_4K, default: '1024x1024'
    }
  },
  {
    match: /flux/i, size: { mode: 'wh-string', field: 'size' }, domain: { multiple: 1 }
  },
  {
    match: /.*/, generic: true, size: { mode: 'wh-string', field: 'size' }, domain: { multiple: 1 }
  }
];

/* ------------------------------------------------------------ 质量规则 */

export const QUALITY_RULES = [
  { match: GLM_IMAGE, host: BIGMODEL_HOST, adapters: ['openai-images'],
    quality: { field: 'quality', options: ['hd'], default: 'hd' } },
  { match: /cogview[-_.]?(?:4(?!\d)|3[-_.]flash)/i, host: BIGMODEL_HOST, adapters: ['openai-images'],
    quality: { field: 'quality', options: ['standard', 'hd'], default: 'standard' } },
  { match: /.*/, host: 'openai\\.azure\\.com|services\\.ai\\.azure\\.com', adapters: ['openai-images'],
    quality: { field: 'quality', options: ['low', 'medium', 'high', 'auto'], default: 'high' } },
  { match: /gpt[-_.]?image[-_.]2[._-][56][-_.](sunburst|flare)/i, adapters: ['openai-images'],
    quality: { field: 'quality', options: ['low', 'medium', 'high', 'xhigh', 'max', 'auto'], default: 'high' } },
  { match: GPT_IMAGE, adapters: ['openai-images'],
    quality: { field: 'quality', options: ['low', 'medium', 'high', 'auto'], default: 'high' } },
  { match: /dall-?e-?3/i, quality: { field: 'quality', options: ['standard', 'hd'], default: 'standard' } },
  { match: IDEOGRAM_45, adapters: ['ideogram'],
    quality: { field: 'quality', options: ['low', 'medium', 'high'], map: IDEOGRAM_LEGACY_QUALITY, default: 'medium' } },
  { match: IDEOGRAM_46, adapters: ['ideogram'],
    quality: { field: 'quality', options: ['very_low', 'low', 'medium', 'high'], map: IDEOGRAM_LEGACY_QUALITY, default: 'medium' } },
  { match: /ideogram/i,
    quality: {
      field: 'rendering_speed', options: ['turbo', 'default', 'quality'],
      map: { turbo: 'TURBO', default: 'DEFAULT', quality: 'QUALITY' }, default: 'default'
    } }
];

/* ------------------------------------------------------------ 字段规则 */

export const FIELD_RULES = [
  { match: STABILITY_SD3_MODEL, adapters: ['stability'], fields: { model: { path: 'model' } } },
  {
    match: /flux-?3/i, host: 'bfl\\.ai',
    fields: {
      prompt: { path: 'prompt' }, negative: { appendToPrompt: '\n\nAvoid: ' }, model: null, n: null,
      image: { path: 'images[]', as: 'dataUrl' }
    }
  },
  {
    match: /.*/, host: 'bfl\\.ai',
    fields: {
      prompt: { path: 'prompt' }, negative: { appendToPrompt: '\n\nAvoid: ' }, model: null, n: null,
      image: { numbered: 'input_image', as: 'dataUrl' }
    }
  },
  {
    match: /.*/, host: 'openrouter\\.ai',
    fields: {
      prompt: { path: 'prompt' }, negative: { appendToPrompt: '\n\nAvoid: ' },
      model: { path: 'model' }, n: { path: 'n' }, image: null
    }
  },
  {
    match: GEMINI_IMAGE, adapters: ['google-gemini'],
    fields: {
      prompt: { path: 'contents[0].parts[]', wrap: 'text' }, negative: { appendToPrompt: '\n\nAvoid: ' },
      model: null, n: null, image: null
    }
  },
  {
    match: /.*/, host: 'api\\.x\\.ai',
    fields: {
      prompt: { path: 'prompt' }, negative: { appendToPrompt: '\n\nAvoid: ' },
      model: { path: 'model' }, n: { path: 'n' }, image: null
    }
  },
  {
    match: /.*/, host: 'bigmodel\\.cn',
    fields: {
      prompt: { path: 'prompt' }, negative: { appendToPrompt: '\n\nAvoid: ' }, model: { path: 'model' },
      n: null, image: null, quality: { path: 'quality' }
    }
  },
  {
    match: /.*/, host: 'api\\.siliconflow\\.cn',
    fields: {
      prompt: { path: 'prompt' }, negative: { path: 'negative_prompt' }, model: { path: 'model' },
      n: null, image: { path: 'image', as: 'dataUrl' }
    }
  },
  {
    match: /qwen-image/i, host: 'dashscope\\.aliyuncs\\.com',
    fields: {
      prompt: { path: 'input.messages[0].content[]', wrap: 'text' },
      negative: { path: 'parameters.negative_prompt' }, model: { path: 'model' }, n: { path: 'parameters.n' },
      image: { path: 'input.messages[0].content[]', wrap: 'image', as: 'dataUrl' }
    }
  },
  {
    match: /wanx|wan[0-9](?!\.6-t2i\b|\.7-image\b)/i, host: 'dashscope\\.aliyuncs\\.com',
    fields: {
      prompt: { path: 'input.prompt' }, negative: { path: 'input.negative_prompt' },
      model: { path: 'model' }, n: { path: 'parameters.n' }, image: null
    }
  },
  {
    match: WAN_26_T2I, adapters: ['dashscope-wanx'],
    fields: {
      prompt: { path: 'input.messages[0].content[]', wrap: 'text' },
      negative: { path: 'parameters.negative_prompt' }, model: { path: 'model' },
      n: { path: 'parameters.n' }, image: null
    }
  },
  {
    match: WAN_27_IMAGE, adapters: ['dashscope-wanx'],
    fields: {
      prompt: { path: 'input.messages[0].content[]', wrap: 'text' },
      negative: { appendToPrompt: '\n\nAvoid: ' }, model: { path: 'model' },
      n: { path: 'parameters.n' }, image: { path: 'input.messages[0].content[]', wrap: 'image', as: 'dataUrl' }
    }
  },
  {
    match: /.*/, host: 'volces\\.com',
    fields: {
      prompt: { path: 'prompt' }, negative: null, model: { path: 'model' }, n: { path: 'n' },
      image: { path: 'image', as: 'dataUrl' }
    }
  },
  {
    match: IDEOGRAM_EDIT, adapters: ['ideogram'],
    fields: {
      prompt: { path: 'prompt' }, negative: { appendToPrompt: '\n\nAvoid: ' }, model: null, n: { path: 'num_images' },
      image: { multipart: 'images' }, quality: { path: 'quality' }
    }
  },
  {
    match: /ideogram-4(?![.\d]|-(?:\d|transparent))/i,
    fields: {
      prompt: { path: 'prompt' }, negative: null, model: null, n: { path: 'num_images' }, image: null
    }
  },
  {
    match: /ideogram/i,
    fields: {
      prompt: { path: 'prompt' }, negative: { path: 'negative_prompt' }, model: null, n: { path: 'num_images' }, image: null
    }
  },
  {
    match: GPT_IMAGE, adapters: ['openai-images'], host: 'api\\.openai\\.com|openai\\.azure\\.com',
    fields: {
      prompt: { path: 'prompt' }, negative: null, model: { path: 'model' }, n: { path: 'n' },
      image: { multipart: 'image[]' }
    }
  },
  {
    match: GPT_IMAGE, adapters: ['openai-images'],
    fields: {
      prompt: { path: 'prompt' }, negative: { path: 'negative_prompt' }, model: { path: 'model' },
      n: { path: 'n' }, image: { multipart: 'image[]' }
    }
  },
  {
    match: /dall-?e-?3/i, host: 'api\\.openai\\.com|openai\\.azure\\.com',
    fields: {
      prompt: { path: 'prompt' }, negative: null, model: { path: 'model' }, n: { path: 'n' },
      image: { multipart: 'image[]' }
    }
  },
  {
    match: /dall-?e-?3/i,
    fields: {
      prompt: { path: 'prompt' }, negative: { path: 'negative_prompt' }, model: { path: 'model' },
      n: { path: 'n' }, image: { multipart: 'image[]' }
    }
  }
];

/* ------------------------------------------------------- 请求常量规则 */

export const CONSTANT_RULES = [
  { match: MOSS_IMAGE, host: MOSS_API_HOST, adapters: ['openai-images'], constants: { response_format: 'url' } },
  { match: GLM_IMAGE, host: BIGMODEL_HOST, adapters: ['openai-images'], constants: { watermark_enabled: false } },
  { match: /.*/, host: 'volces\\.com', constants: { response_format: 'url', watermark: false } },
  { match: /.*/, host: 'api\\.together\\.xyz', constants: { response_format: 'url' } },
  { match: /.*/, host: 'api\\.x\\.ai', constants: { response_format: 'url' } },
  { match: /.*/, host: 'openai\\.azure\\.com|services\\.ai\\.azure\\.com', constants: { output_format: 'png' } },
  { match: /dall-?e-?3/i, constants: { response_format: 'b64_json' } }
];

/* ------------------------------------------------------------- 检测逻辑 */

function endpointOf(baseUrl) {
  const text = String(baseUrl || '').trim();
  if (!text) return null;
  try { return new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : 'https://' + text); }
  catch (_error) { return null; }
}
const hostCache = new Map();
function hostMatches(pattern, host) {
  if (!host) return false;
  let compiled = hostCache.get(pattern);
  if (!compiled) {
    try { compiled = new RegExp(pattern, 'i'); } catch (_error) { return false; }
    hostCache.set(pattern, compiled);
  }
  compiled.lastIndex = 0;
  return compiled.test(host);
}
function modelMatches(pattern, model) {
  if (!(pattern instanceof RegExp)) return false;
  pattern.lastIndex = 0;
  return pattern.test(model);
}
function detect(rules, model, baseUrl, adapterId) {
  const id = String(model || '').trim();
  if (!id) return null;
  const endpoint = endpointOf(baseUrl);
  const matches = (rule) => {
    if (adapterId !== undefined && rule.adapters && !rule.adapters.includes(adapterId)) return false;
    if (rule.basePath && (!endpoint || !rule.basePath.test(endpoint.pathname))) return false;
    return modelMatches(rule.match, id);
  };
  for (const rule of rules) {
    if (!rule.host || !hostMatches(rule.host, endpoint?.hostname)) continue;
    if (!matches(rule)) continue;
    return rule;
  }
  for (const rule of rules) {
    if (rule.host || !matches(rule)) continue;
    return rule;
  }
  return null;
}
export function detectSizeRule(model, baseUrl, adapterId) { return detect(SIZE_RULES, model, baseUrl, adapterId); }
export function detectQualityRule(model, baseUrl, adapterId) { return detect(QUALITY_RULES, model, baseUrl, adapterId); }
export function detectFieldRule(model, baseUrl, adapterId) { return detect(FIELD_RULES, model, baseUrl, adapterId); }
export function detectConstantRule(model, baseUrl, adapterId) { return detect(CONSTANT_RULES, model, baseUrl, adapterId); }

/* ------------------------------------------------------- 尺寸策略计算 */

const NEUTRAL = { control: 'none', wire: [] };
const DEFAULT_SIZE = '1024x1024';
const DEFAULT_ASPECTS = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'];
const DEFAULT_TIERS = [
  { value: '1K', pixels: 1048576 }, { value: '2K', pixels: 4194304 }, { value: '4K', pixels: 16777216 }
];
const SIZE_MODES = ['wh-string', 'wh-fields', 'aspect', 'tier', 'prompt', 'none'];
const SIZE_CONTROLS = ['wh', 'aspect', 'preset', 'prompt'];

function protocolSizeOverride(adapter) {
  const size = adapter && adapter.size;
  if (!size || typeof size !== 'object') return null;
  if (String(size.control || '') !== 'prompt' && size.stitch !== true) return null;
  return { mode: 'prompt', field: typeof size.field === 'string' ? size.field : '' };
}

function policyFromRule(rule) {
  if (!rule) return { ...NEUTRAL };
  const domain = rule.domain && typeof rule.domain === 'object' ? rule.domain : {};
  return applySizeOverride({ ...NEUTRAL, ...domain }, rule.size || null, true);
}

function sizeRuleFor(provider, model, adapter) {
  const rule = detectSizeRule(model, provider && provider.baseUrl, adapter?.id);
  const protocol = protocolSizeOverride(adapter);
  return protocol ? { ...rule, size: protocol, generic: !rule || rule.generic === true } : rule;
}

export function sizeOverrideOf(provider, model) {
  const options = provider && typeof provider === 'object' ? provider.modelOptions : null;
  const entry = options && typeof options === 'object' ? options[String(model || '')] : null;
  const size = entry && entry.size;
  if (!size || typeof size !== 'object' || Array.isArray(size)) return null;
  const mode = SIZE_MODES.includes(String(size.mode)) ? String(size.mode) : '';
  const field = typeof size.field === 'string' ? size.field.trim().slice(0, 120) : '';
  const separator = typeof size.separator === 'string' ? size.separator.trim().slice(0, 4) : '';
  const control = SIZE_CONTROLS.includes(String(size.control)) ? String(size.control) : '';
  const rawSecond = size.second;
  let second = null;
  if (rawSecond && typeof rawSecond === 'object' && !Array.isArray(rawSecond)) {
    const secondField = typeof rawSecond.field === 'string' ? rawSecond.field.trim().slice(0, 120) : '';
    if (secondField) second = { from: rawSecond.from === 'tier' ? 'tier' : 'aspect', field: secondField };
  }
  if (!mode && !field && !separator && !second && !control) return null;
  return { mode, field, separator, second, control };
}

function derivedControl(policy) {
  return Array.isArray(policy.allowed) && policy.allowed.length ? 'preset' : 'wh';
}

function applySizeOverride(policy, override, fromRule) {
  const out = { ...policy };
  if (!override || typeof override !== 'object') return out;
  if (override.second) out.second = override.second;
  const mode = override.mode;
  if (mode === 'prompt') {
    out.control = 'prompt';
    out.stitch = true;
    out.style = 'string';
    out.wire = [];
    if (override.field) out.field = override.field;
    return out;
  }
  if (mode === 'aspect') {
    const previousStyle = out.style;
    out.control = 'aspect';
    out.style = 'aspect';
    out.stitch = false;
    out.tierLabels = false;
    out.field = override.field || (previousStyle === 'aspect' ? out.field : '') || 'aspect_ratio';
    if (!fromRule && (!Array.isArray(out.aspects) || !out.aspects.length)) out.aspects = DEFAULT_ASPECTS.slice();
    if (!fromRule && (!Array.isArray(out.tiers) || !out.tiers.length)) out.tiers = DEFAULT_TIERS.slice();
    return out;
  }
  if (mode === 'tier') {
    out.control = 'preset';
    out.style = 'string';
    out.stitch = false;
    out.tierLabels = true;
    out.field = override.field || 'size';
    if (override.separator) out.separator = override.separator;
    const hasAllowed = Array.isArray(out.allowed) && out.allowed.length > 0;
    if (!fromRule && !hasAllowed && (!Array.isArray(out.tiers) || !out.tiers.length)) out.tiers = DEFAULT_TIERS.slice();
    return out;
  }
  if (mode === 'wh-fields') {
    out.control = 'wh';
    out.style = 'width-height';
    out.stitch = false;
    out.tierLabels = false;
    out.field = override.field || 'width';
    return out;
  }
  if (mode === 'wh-string') {
    out.control = String(override.control || '') || (fromRule ? derivedControl(out) : 'wh');
    out.style = 'string';
    out.stitch = false;
    out.tierLabels = false;
    out.field = override.field || out.field || 'size';
    if (override.separator) out.separator = override.separator;
    return out;
  }
  if (mode === 'none') {
    out.control = 'none';
    out.style = 'none';
    out.stitch = false;
    out.tierLabels = false;
    out.wire = [];
    if (override.field) out.field = override.field;
    return out;
  }
  if (override.field) out.field = override.field;
  if (override.separator) out.separator = override.separator;
  return out;
}

export function sizePolicyFor(provider, model, adapter) {
  return applySizeOverride(policyFromRule(sizeRuleFor(provider, model, adapter)), sizeOverrideOf(provider, model), false);
}

export function parseSize(raw) {
  const text = String(raw || '').trim().toLowerCase().replace(/[×*]/g, 'x').replace(/\s+/g, '');
  if (!text || text === 'auto') return null;
  const match = /^(\d{2,5})x(\d{2,5})$/.exec(text);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!width || !height) return null;
  return { width, height, text: width + 'x' + height };
}

function parseTierForPolicy(policy, raw) {
  const tiers = Array.isArray(policy.tiers) ? policy.tiers : [];
  const text = String(raw || '').trim();
  if (text) {
    const wanted = text.toLowerCase();
    const hit = tiers.find((item) => item && String(item.value || '').toLowerCase() === wanted);
    const pixels = hit ? Number(hit.pixels) : 0;
    if (hit && pixels > 0) return { value: String(hit.value), pixels };
  }
  const parsed = parseSize(text);
  return parsed ? { value: parsed.text, pixels: parsed.width * parsed.height, width: parsed.width, height: parsed.height } : null;
}

export function nearestTier(tiers, pixels) {
  const list = Array.isArray(tiers) ? tiers : [];
  const target = Math.log(Math.max(1, Number(pixels) || 0));
  let best = null;
  let bestScore = Infinity;
  for (const item of list) {
    const value = Number(item && item.pixels);
    if (!(value > 0)) continue;
    const score = Math.abs(Math.log(value) - target);
    if (score < bestScore) { bestScore = score; best = item; }
  }
  return best;
}

export function sizeForAspect(aspect, budget) {
  const round8 = (value) => Math.max(8, Math.round(Number(value) / 8) * 8);
  const parts = String(aspect || '1:1').split(':');
  const a = Number(parts[0]) || 1;
  const b = Number(parts[1]) || 2;
  const total = Number(budget) > 0 ? Number(budget) : 1024 * 1024;
  return { width: round8(Math.sqrt((total * a) / b)), height: round8(Math.sqrt((total * b) / a)) };
}

function settle(size, adjusted, reason, requested, extra) {
  const text = size && size.text ? size.text : (size && size.size ? size.size : String(size || DEFAULT_SIZE));
  const width = size && Number(size.width) ? Math.round(Number(size.width)) : 0;
  const height = size && Number(size.height) ? Math.round(Number(size.height)) : 0;
  const parsed = width && height ? { width, height } : parseSize(text);
  return {
    size: text,
    width: parsed ? parsed.width : 0,
    height: parsed ? parsed.height : 0,
    adjusted: !!adjusted,
    reason: reason || '',
    requested: requested || null,
    aspect: '', tier: '', stitch: false,
    ...(extra || {})
  };
}

function nearestAllowed(allowed, width, height) {
  const targetAspect = Math.log(width / height);
  const targetPixels = Math.log(width * height);
  let best = null;
  let bestScore = Infinity;
  for (const item of allowed) {
    if (item === 'auto') continue;
    const parsed = parseSize(item);
    if (!parsed) continue;
    const score = Math.abs(Math.log(parsed.width / parsed.height) - targetAspect) * 6
      + Math.abs(Math.log(parsed.width * parsed.height) - targetPixels) * 0.4;
    if (score < bestScore) { bestScore = score; best = parsed; }
  }
  return best;
}

export function clampPixels(width, height, minPixels, maxPixels, multiple, minSide, maxSide, maxAspect) {
  let w = width;
  let h = height;
  if (minPixels && w * h < minPixels) {
    const k = Math.sqrt(minPixels / (w * h));
    w = Math.ceil(w * k); h = Math.ceil(h * k);
  }
  if (maxPixels && w * h > maxPixels) {
    const k = Math.sqrt(maxPixels / (w * h));
    w = Math.floor(w * k); h = Math.floor(h * k);
  }
  if (minSide && Math.min(w, h) < minSide) {
    const k = minSide / Math.min(w, h);
    w = Math.ceil(w * k); h = Math.ceil(h * k);
  }
  if (maxSide && Math.max(w, h) > maxSide) {
    const k = maxSide / Math.max(w, h);
    w = Math.floor(w * k); h = Math.floor(h * k);
  }
  const alignDown = (value) => Math.floor(value / multiple) * multiple;
  const minAligned = Math.max(multiple, Math.ceil(minSide / multiple) * multiple);
  const maxAligned = maxSide ? Math.max(minAligned, alignDown(maxSide)) : Infinity;
  const align = (value) => Math.min(maxAligned, Math.max(minAligned, Math.round(value / multiple) * multiple));
  w = align(w); h = align(h);
  if (maxAspect) {
    w = Math.min(w, alignDown(h * maxAspect));
    h = Math.min(h, alignDown(w * maxAspect));
  }
  if (maxPixels && w * h > maxPixels) {
    if (w >= h) w = Math.max(minAligned, alignDown(maxPixels / h));
    else h = Math.max(minAligned, alignDown(maxPixels / w));
  }
  return { width: w, height: h };
}

function withTierAspect(policy, fitted) {
  if (!fitted || fitted.omit || !fitted.width || !fitted.height) return fitted;
  if (!fitted.tier) {
    const tiers = Array.isArray(policy.tiers) ? policy.tiers : [];
    if (tiers.length) {
      const tier = nearestTier(tiers, fitted.width * fitted.height);
      if (tier) fitted.tier = String(tier.value);
    }
  }
  if (!fitted.aspect) {
    const aspects = Array.isArray(policy.aspects) ? policy.aspects : null;
    if (aspects && aspects.length && String(aspects[0]).includes(':')) {
      fitted.aspect = nearestAspect(fitted.width, fitted.height, aspects);
    }
  }
  fitted.stitch = policy.stitch === true;
  return fitted;
}

/** 把请求尺寸落成模型接受的实际尺寸；返回 { size,width,height,adjusted,reason,requested,aspect,tier,stitch,omit? }。 */
export function fitSize(provider, request, model, adapter) {
  const policy = sizePolicyFor(provider, model, adapter);
  const allowed = Array.isArray(policy.allowed) ? policy.allowed : null;
  const allowCustom = policy.allowCustom === true;
  const fallback = parseSize(policy.default || DEFAULT_SIZE) || parseSize(DEFAULT_SIZE);
  const objectRequest = request && typeof request === 'object' ? request : null;
  const requestedRaw = String(objectRequest ? (objectRequest.text || '') : (request === undefined || request === null ? '' : request)).trim();
  const requestedText = requestedRaw.toLowerCase().replace(/[×*]/g, 'x').replace(/\s+/g, '');
  const requested = parseSize(requestedText);
  const done = (value) => withTierAspect(policy, value);

  if (policy.control === 'none' || policy.style === 'none') {
    return { ...settle('none', false, '', null), size: 'none', width: 0, height: 0, omit: true, stitch: false };
  }
  if (!requestedText || requestedText === 'none' || requestedText === 'auto') {
    return { ...settle('none', false, '', null), size: 'none', width: 0, height: 0, omit: true, stitch: false };
  }
  const tier = requested ? null : parseTierForPolicy(policy, requestedText);
  if (tier && !requested && tier.value) {
    const side = Math.round(Math.sqrt(tier.pixels)) || 0;
    return done(settle({ text: tier.value, width: side, height: side }, false, '', null, { tier: tier.value }));
  }
  if (!requested) {
    return done(settle(fallback, !!requestedRaw, requestedRaw ? '尺寸无法识别，改用 ' + fallback.text : '', null));
  }
  if (allowed && allowed.length && !allowCustom) {
    if (allowed.includes(requested.text)) return done(settle(requested, false, '', requested));
    const chosen = nearestAllowed(allowed, requested.width, requested.height) || fallback;
    return done(settle(chosen, true, requested.text + ' → ' + chosen.text, requested));
  }
  const multiple = Number(policy.multiple) || 1;
  const clamped = clampPixels(requested.width, requested.height,
    Number(policy.minPixels) || 0, Number(policy.maxPixels) || 0, multiple,
    Number(policy.minSide) || 0, Number(policy.maxSide) || 0, policy.maxAspect);
  const text = clamped.width + 'x' + clamped.height;
  return done(settle({ width: clamped.width, height: clamped.height, text },
    text !== requested.text, text !== requested.text ? requested.text + ' → ' + text : '', requested));
}

export function parseTier(provider, raw, model) {
  return parseTierForPolicy(sizePolicyFor(provider, model), raw);
}

export function sizeSpecFor(provider, model, adapter) {
  const policy = sizePolicyFor(provider, model, adapter);
  const allowed = Array.isArray(policy.allowed) ? policy.allowed.filter(Boolean).map(String) : [];
  const control = String(policy.control || (allowed.length ? 'preset' : (policy.style === 'aspect' ? 'aspect' : 'wh')));
  const tiers = (Array.isArray(policy.tiers) ? policy.tiers : [])
    .filter((item) => item && item.value)
    .map((item) => ({ value: String(item.value), pixels: Number(item.pixels) || 0 }));
  const override = sizeOverrideOf(provider, model);
  return {
    control,
    aspects: Array.isArray(policy.aspects) ? policy.aspects.map(String) : [],
    tiers: tiers.length ? tiers : allowed.map((value) => ({ value, pixels: 0 })),
    custom: policy.custom === true,
    wire: Array.isArray(policy.wire) ? policy.wire.map(String) : [],
    stitch: policy.stitch === true,
    field: String(policy.field || ''),
    separator: String(policy.separator || ''),
    style: String(policy.style || ''),
    mode: (override && override.mode) || '',
    second: (policy.second && policy.second.field) ? { from: policy.second.from === 'tier' ? 'tier' : 'aspect', field: String(policy.second.field) } : null,
    hint: String(policy.hint || '')
  };
}

/* ---------------------------------------------------------- 质量策略 */

const QUALITY_LABELS = {
  off: 'Off', very_low: 'Very Low', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max', auto: 'Auto',
  standard: 'Standard', hd: 'HD', turbo: 'Turbo', default: 'Default', quality: 'Quality'
};
function qualityLabelOf(value) {
  const key = String(value || '').trim().toLowerCase();
  if (!key) return '';
  if (QUALITY_LABELS[key]) return QUALITY_LABELS[key];
  return key.charAt(0).toUpperCase() + key.slice(1);
}

export function qualityOverrideOf(provider, model) {
  const options = provider && typeof provider === 'object' ? provider.modelOptions : null;
  const entry = options && typeof options === 'object' ? options[String(model || '')] : null;
  const quality = entry && entry.quality;
  if (!quality || typeof quality !== 'object' || Array.isArray(quality)) return null;
  const supported = quality.supported !== false;
  const field = typeof quality.field === 'string' ? quality.field.trim().slice(0, 120) : '';
  const raw = Array.isArray(quality.options) ? quality.options : [];
  const list = [];
  const labels = {};
  let flagged = '';
  for (const item of raw) {
    const object = Boolean(item) && typeof item === 'object' && !Array.isArray(item);
    const value = String(object ? (item.value ?? '') : (item ?? '')).trim().toLowerCase();
    if (!value || value === 'off' || list.includes(value)) continue;
    list.push(value);
    if (object && typeof item.label === 'string' && item.label.trim()) labels[value] = item.label.trim();
    if (object && item.default === true && !flagged) flagged = value;
  }
  const map = quality.map && typeof quality.map === 'object' && !Array.isArray(quality.map) ? quality.map : null;
  if (!field && !list.length && !map && supported) return null;
  const wanted = flagged || String(quality.default || '').trim().toLowerCase();
  return {
    supported,
    field,
    options: list,
    labels: Object.keys(labels).length ? labels : null,
    map,
    default: wanted && wanted !== 'off' ? wanted : ''
  };
}

/**
 * 合并质量规则与用户覆盖；qualityField 是当前协议/模型实际可写的字段模板（null 表示不发质量）。
 * 返回 { field, options, labels, map, default } 或 null。
 */
export function qualitySpecFor(provider, model, adapter, qualityField, { comfyCustom = false } = {}) {
  if (adapter?.id === 'comfyui') {
    const target = provider?.modelOptions?.[model]?.mapping?.quality;
    const saved = comfyCustom ? qualityOverrideOf(provider, model) : null;
    if (!saved?.supported || !saved.options.length) return null;
    return { ...saved, field: target.input, default: saved.options.includes(saved.default) ? saved.default : saved.options[0] };
  }
  if (!qualityField) return null;
  const rule = detectQualityRule(model, provider && provider.baseUrl, adapter?.id);
  const saved = qualityOverrideOf(provider, model);
  if (saved && saved.supported === false) return null;
  const override = adapter?.id === 'ideogram' && IDEOGRAM_EDIT.test(String(model || '')) && saved?.field === 'rendering_speed' ? null : saved;
  const base = rule && rule.quality && typeof rule.quality === 'object' ? rule.quality : null;
  if (!base && !override) return null;
  const options = (override && override.options && override.options.length
    ? override.options : (base && Array.isArray(base.options) ? base.options : []))
    .map((item) => String(item || '').trim().toLowerCase())
    .filter((item) => item && item !== 'off');
  if (!options.length) return null;
  const map = { ...(base && base.map ? base.map : {}), ...(override && override.map ? override.map : {}) };
  const labels = {};
  if (override && override.labels) {
    for (const value of options) if (override.labels[value]) labels[value] = override.labels[value];
  }
  const wanted = String((override && override.default) || (base && base.default) || '').trim().toLowerCase();
  const fallback = options.includes(wanted) ? wanted : options[0];
  return {
    field: String((override && override.field) || (base && base.field) || qualityField.path || qualityField.multipart || 'quality'),
    options, labels: Object.keys(labels).length ? labels : null,
    map: Object.keys(map).length ? map : null, default: fallback
  };
}

export function qualityChoice(spec) {
  if (!spec) return { mode: 'unsupported', options: undefined };
  const options = ['off', ...spec.options];
  return { mode: spec.options.length > 1 ? 'auto' : 'fixed', options };
}

export function qualityOptionsFor(provider, model, adapter, qualityField) {
  const spec = qualitySpecFor(provider, model, adapter, qualityField);
  if (!spec) return null;
  const options = [{ value: 'off', label: qualityLabelOf('off') }]
    .concat(spec.options.map((value) => ({ value, label: (spec.labels && spec.labels[value]) || qualityLabelOf(value) })));
  const aliases = Object.fromEntries(Object.entries(spec.map || {}).filter(([value, target]) =>
    !spec.options.includes(value) && spec.options.includes(target)));
  return {
    label: '质量', options, default: spec.options.includes(spec.default) ? spec.default : 'off',
    ...(Object.keys(aliases).length ? { aliases } : {})
  };
}

/** 规范质量档 → 实际发送值；off / auto / 未声明都返回 undefined（表示不发该参数）。 */
export function mapQuality(provider, model, quality, adapter, qualityField) {
  const value = String(quality || '').trim().toLowerCase();
  if (!value || value === 'off' || value === 'auto') return undefined;
  const spec = qualitySpecFor(provider, model, adapter, qualityField);
  if (!spec) return undefined;
  if (spec.map && spec.map[value]) return spec.map[value];
  if (spec.options.includes(value)) return value;
  if (spec.default) return spec.default;
  return undefined;
}

/** 给 sizeSpec 的 sizeOptions 生成值列表（档位优先，其次白名单，最后比例）。 */
export function sizeOptionsOf(spec) {
  if (!spec) return undefined;
  if (Array.isArray(spec.tiers) && spec.tiers.length) return spec.tiers.map((tier) => String(tier.value));
  if (Array.isArray(spec.aspects) && spec.aspects.length && (spec.control === 'aspect' || spec.control === 'preset')) return spec.aspects.map(String);
  return undefined;
}

export { ASPECT_CHOICES, aspectLabel, nearestAspect };
