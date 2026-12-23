# DSH Multimodal Support 说明

为 DeepSeek Harness (DSH) 的各类模型路由提供原生视频、音频、PDF 输入，规则驱动的每会话请求头，以及按需调用的媒体生成子系统（2.0.0 起为独立组件行）。插件默认不改 DSH 内核文件；内核补丁仅作为仓库内的可选源码备选提供。桥接按请求 URL 自动分派四种协议写法：OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Google generateContent。

当前版本 **2.0.0**。较 1.3.0 的破坏性变更：旧 `extra*` 设置字段移除改用 `modelOverrides`；生成工具改名去 mo 化；mo 读取工具删除；生成配置迁移到自有 `media.json`（首次一次性只读导入）。

## 三个组件（默认都开启）

| 行 id | 模块标识 | 作用 |
| --- | --- | --- |
| `dsh-multimodal` | `dsh-multimodal-support`（包主入口） | 媒体桥、`read_video` / `read_audio` / `read_pdf` / `load_media` 工具（另有兼容别名 `view_video` / `listen_audio`）、输入框媒体附件、6 个媒体读取工具调用行 |
| `dsh-opencode-session-header` | `dsh-multimodal-support/opencode-session-header` | 规则驱动的每会话请求头（默认 `x-opencode-session`） |
| `dsh-multimodal-generation` | `dsh-multimodal-support/generation`（2.0.0 新增） | 媒体生成子系统：8 个生成/设置工具与 8 个工具调用行、生成配置路由 `/api/dsh-multimodal-support/config` 与签名预览文件、本地 PDF.js 资源路由 `/api/dsh-multimodal-support/pdfjs/*`、图像提示词节 |

包主入口 `index.js` 只挂桥接；生成工具、提示词节与路由全部由第三行 `generation.js` 注册，关闭该行即关闭生成能力。

## 模型能力门禁

旧的静态模型/供应商名单（`VIDEO_MODEL_LIST`、`extraVideoModels`、`extraAudioModels` 等）已全部删除。判断链为：

> **协议能力矩阵 ∧（DSH 模型设置声明的输入模态 ∨ `modelOverrides` 覆盖）∧ ¬`disabledModels`**

| 端点（后缀） | 协议 | video | audio | pdf |
| --- | --- | --- | --- | --- |
| `/chat/completions` | OpenAI Chat Completions | 支持 | 支持 | 支持 |
| `/responses` | OpenAI Responses | 支持 | 支持 | 支持 |
| `/messages` | Anthropic Messages | 支持 | **不承载** | 支持 |
| `/models/<id>:generateContent`、`:streamGenerateContent` | Google generateContent | 支持 | 支持 | 支持 |

- **声明的输入模态**：经 `llm.resolveModelInfo(provider, model)` 得到的 `inputModalities`（与内置 `read_image` 同一契约）。
- **`modelOverrides`**：每行一条（数组一项）`模型或provider/模型: video,audio,pdf`。带斜杠精确匹配 `provider/model`（不区分大小写）；不带斜杠按模型 ID 跨 provider 匹配；多条命中取并集；是在声明模态之上的 OR 追加；空条目、未知模态、重复模态、重复目标在保存时被 schema 拒绝；运行时忽略非法条目。
- **`disabledModels`**：模型 ID 或 `provider/model` 列表，不区分大小写，优先级最高，同时阻止桥接与媒体工具。
- **工具拒绝与补救提示**：`read_video` / `read_audio` / `read_pdf` 遇到未声明该模态的模型会拒绝，并提示到 DSH 模型设置声明该输入模态，或在 `modelOverrides` 中加入形如 `<模型>: <类型>` 的条目；被 `disabledModels` 排除的模型给出单独说明。
- `enableBridge` 关闭时所有媒体工具也拒绝调用；桥接只改写 `targetHosts` 内主机的 HTTPS `POST` 主模型调用，不碰辅助调用。
- 媒体工具调用时校验 `enableBridge` 与模型门禁（声明模态 ∨ 覆盖，且未被禁用）；工具结果最终能否转成原生内容块仍由协议能力矩阵决定（例如 Anthropic Messages 不承载音频）。

## 设置入口

旧的独立侧栏「多模态支持」标签已移除（桥接与会话头属于组件配置）。现有入口：

1. **设置弹窗左侧栏「生成」设置组**（`settings.section`，排在原生「模型」之后）：独立生成设置页，页内「图像 | 音频 | 视频」分段切换；原生「模型」页底部有「媒体生成模型 →」入口，页顶有「← 模型设置」返回。
2. **插件 → `dsh-multimodal-support` 组合包详情页**：说明下方、组件列表上方显示双标签表单（「桥接设置 (dsh-multimodal)」与「OpenCode 会话头设置」）。
3. **各组件行的「配置」按钮**：`dsh-multimodal` 打开桥接表单；`dsh-opencode-session-header` 打开会话头表单；`dsh-multimodal-generation` 打开生成快速设置卡（三类当前模型快速选择（Auto/固定、供应商、模型）、输出上限与 proactiveRead 开关、「打开完整生成设置 →」）。

桥接与会话头字段共 24 项（桥接 18 + 会话头 6），全部在各自 `Config` 中声明为 `.volatile()`，保存立即生效、无需重启，由官方设置服务持久化。桥接 18 项中 16 项为桥接字段，2 项（`mediaPreview`、`mediaAutoplay`）为客户端展示偏好。媒体生成子系统的配置不在这些字段里，而是单独存放在 `~/.dsh/dsh-multimodal-support/media.json`（见下文），由生成设置 UI 经本地 `/api/dsh-multimodal-support/config` 读写。

### `dsh-multimodal` 桥接设置（18 项：16 桥接 + 2 预览）

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `enableBridge` | `true` | 媒体桥总开关（也控制媒体工具） |
| `autoScanUserPaths` | `true` | 扫描用户消息里的本地媒体路径（音频/视频/PDF；也用于子代理路径提及） |
| `attachUserAttachments` | `true` | 转换 DSH 上传附件句柄 |
| `attachToolResults` | `true` | 把 `read_video` / `read_audio` / `read_pdf` / `load_media` 及兼容别名的工具结果转为原生媒体 |
| `injectGuidance` | `true` | 转换请求时追加原生感知提示 |
| `includeHistory` | `true` | 是否包含历史用户轮次的媒体 |
| `targetHosts` | `['opencode.ai', 'api.kimi.com', 'api.xiaomimimo.com', 'api.minimax.cn']` | 允许接收媒体字节的 HTTPS 域名 |
| `maxVideoSizeMiB` | `40` | 单视频体积上限（0 = 不限） |
| `maxAudioSizeMiB` | `20` | 单音频体积上限（0 = 不限） |
| `maxPdfSizeMiB` | `32` | 单 PDF 体积上限（0 = 不限） |
| `maxVideoDurationSeconds` | `600` | 单视频时长上限（0 = 不限） |
| `maxAudioDurationSeconds` | `1800` | 单音频时长上限（0 = 不限） |
| `allowUnknownDuration` | `false` | 有时长上限时允许解析不出时长的音视频 |
| `maxTotalMediaSizeMiB` | `80` | 单次请求内联媒体总字节预算（0 = 不限） |
| `modelOverrides` | `[]` | 逐模型模态覆盖（每行一条） |
| `disabledModels` | `[]` | 强制排除的模型 / `provider/model` |
| `mediaPreview` | `true` | 客户端：在工具展开体与轮次末尾内联展示读取/生成的媒体预览 |
| `mediaAutoplay` | `false` | 客户端：生成的音视频预览出现时自动播放（默认关闭） |

时长解析全部为纯 JS、本地内存完成：MP4/M4A/MOV `mvhd`、AVI `avih`、WAV `fmt`/`data` 码率、MP3 逐帧、AAC ADTS 帧遍历。`mediaPreview` / `mediaAutoplay` 只影响客户端展示，不参与请求改写与工具准入。

### `dsh-opencode-session-header` 会话头设置（6 项：`rules` + 5 个兼容旧字段）

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `rules` | `[]` | 多行文本，一行一条规则；非空时**替代**旧字段 |
| `providers` | 四条 OpenCode Go 路由 | 旧字段：路由名列表 |
| `matchHost` | `opencode.ai/inference/go` | 旧字段：`baseURL` 子串（空串关闭主机匹配） |
| `header` | `x-opencode-session` | 旧字段：请求头名 |
| `prefix` | `ses_dsh_` | 会话 ID 清洗后的前缀；也是规则里的 `{prefix}` |
| `traceFile` | `''`（关闭） | 本地 JSON Lines 调试日志 |

**规则格式**：一行一条 `providers=…;host=…;protocols=…;header=…;value={prefix}{sessionId}`。

- 键名不区分大小写：`providers`（`provider`）、`host`（`matchHost`）、`protocols`（`protocol`）、`header`、`value`；`header` 与 `value` 必填，未知键/重复键/空值/非法头名/未知占位符/未知协议都会拒绝保存。
- 同一规则内条件取 **AND**（写了的条件都要满足，没写的不限制）；`providers`/`protocols` 为逗号列表任一命中，`host` 为 `baseURL` 子串。
- 协议：`openai-chat`（别名 `openai-completions`）、`openai-responses`、`anthropic-messages`、`google-generative-ai`；由请求字段 → 当前路由声明的 API → `baseURL` 无歧义特征依次解析。
- 模板占位符：`{sessionId}`（去 `session-` 前缀、非法字符换 `_`）、`{prefix}`、`{provider}`、`{model}`。
- 多条命中规则全部生效；**同一 header（不区分大小写）后者覆盖前者**。仅对带 `sessionId` 的请求生效。
- **旧字段兼容**：`rules` 为空（或只有空行）时按旧语义执行——`providers` 命中 **或** `matchHost` 子串命中，值为 `prefix + 清洗后的 sessionId`。写了任意合法规则后旧字段整体不参与。非空但全部非法的已存规则会失败关闭，不会悄然回退旧字段。
- `traceFile` 每个最终写入的请求头记一行 JSON：`{ provider, model, baseURL, header, value }`；未命中不记，绝不记提示词或 API 密钥。

### `dsh-multimodal-generation` 生成组件

- 无 `configForms` 表单；生成设置由侧栏「生成」设置组与组件行卡经本地 `/api/dsh-multimodal-support/config` 读写 `media.json`（`image` / `audio` / `video` 三节），保存立即生效。
- 行配置（可选，`generation.js` 的 `resolveGenerationOptions`，兼容旧嵌套 `generation` 对象）可传 `directory`（配置目录覆盖）、`moDirectory`（导入源目录）、`store` / `settingsMemory` / `authorizeOutput` / `signer` 等依赖注入项。
- 该行同时注册 PDF.js 静态资源路由（`vendor/pdfjs/` 白名单只读），客户端 PDF 首页缩略图依赖它；该行被禁用时 PDF 预览回退文件卡。

## 协议、格式与媒体工具

| 端点族 | video | audio | pdf |
| --- | --- | --- | --- |
| OpenAI Chat Completions | `video_url`（data URL） | `input_audio` | `file`（`file_data` data URL） |
| OpenAI Responses | `input_video` | `input_audio`（`audio_url`） | `input_file`（`file_data`） |
| Anthropic Messages | `type: "video"` base64 | —（不承载） | `type: "document"` base64 |
| Google generateContent | `inlineData` | `inlineData` | `inlineData`（`application/pdf`） |

- 格式：视频 `.mp4/.mov/.avi`；音频 `.mp3/.wav/.m4a/.aac`；PDF `.pdf`（校验 `%PDF-` 魔数）。
- **输入框媒体附件**：`+` 菜单是唯一上传入口，文件选择器统一放宽为全文件（`accept="*/*"`，并清除内核为子代理输入加的 `disabled`）；拖放/粘贴/选择走同一 DSH 原生 `conversation.createDrafts` → `fileUpload` 流程（捕获阶段拦截 drop/change，绕开内核仅图片收件限制）；待发送卡片显示真缩略图（图片缩略图、视频首帧、音频波形、PDF 首页缩略图/文件卡）；主会话内键入或粘贴本地媒体路径会自动转成真附件卡；旧插件 `▷` 媒体按钮已删除。发送后 DSH 保存持久化 `file` 块，准入的路由/模型/协议/类型由请求桥校验附件后内联为原生媒体块，否则保持普通文件附件。主会话上传失败（`createDrafts` 抛错或 `addAttachments` 返回 false）会释放草稿并回退为 `@"绝对路径"` 路径提及，由 host 发送时内联。
- **子代理会话**：子代理协议不接受文件附件（Host 以 `subagent/attachment-invalid` 拒绝）。子代理输入框仍渲染全套 UI（生成模型选择器、附件卡槽位、全文件选择/拖放、工具调用行）。选择/拖入文件时不调用上传，而是把文件插入为路径提及 `@"<绝对路径>"`（含空格路径带引号），并显示本地视觉卡（视频/图片本地缩略图，其余文件名；仅本地 object URL），卡片标注「发送时随消息内联」；发送时 host 的 `autoScanUserPaths` 提取 `@"绝对路径"` 并按扩展名识别、读取、内联媒体——机制与主会话不同，最终效果等价。子代理内键入/粘贴路径不触发自动转附件卡，`@"路径"` 原样保留并在发送时内联。
- **读取工具**：`read_video`、`read_audio`、`read_pdf` 对齐内置 `read_image`——单一 `file_path` 参数（绝对路径或相对会话工作目录）、`<path>…</path><type>video|audio|pdf</type><content>…</content>` 回执、能力门禁与大小/时长限制；PDF 校验魔数。下一次请求时桥接从模型可见文本剥离内部工具标记，并在能承载该类型的协议上附加原生媒体块。`load_media` 按扩展名通用识别，接受 `file_path`（兼容 `path`）；`view_video`、`listen_audio` 为旧别名（参数 `path`）。
- **无原生视频输入时**：工具说明提示用 shell 的 `ffmpeg` 抽帧 + 内置 `read_image`；ffmpeg 不随插件分发、非必需依赖。

### 发送容错：媒体被上游拒绝时回退普通文件

请求桥内联原生媒体后若上游拒收，会在同一次模型调用内自动回退重发一次：

- **重试触发**：HTTP `400` / `413` / `415` / `422`；或 5xx 错误响应体命中媒体类错误信号（`invalid_request_error`、`invalid request`、`file too large`、`payload too large`、`entity too large`、`request too large`、`unsupported media/content/file type`、不支持的音频/视频/媒体格式、文件格式不支持/无效、文件或媒体超出大小限制等）。5xx 仅读取 `clone()` 的错误体文本，原响应保持完整以便回退失败时原样返回。
- **不重试**：`401` / `403` / `404` / `429` 及其他非媒体 4xx；原响应原样返回，不产生第二次请求。
- **替换范围**：只替换本次桥接插入、且普通文件形态与原生块不同的媒体块，其他正文、系统提示与未替换媒体不动：
  - Chat Completions → `{ type: 'file', file: { filename, file_data: 'data:<mime>;base64,...' } }`；
  - Responses → `{ type: 'input_file', filename, file_data: 'data:<mime>;base64,...' }`；
  - Anthropic Messages → `{ type: 'document', source: { type: 'base64', media_type, data } }`（尽力而为，Anthropic 无通用二进制文件块）；
  - Google generateContent 的 `inlineData` 没有独立普通文件形态，不参与回退；PDF 原生块本身就是普通文件时也不重复替换。
- **提示语同步**：被回退媒体的说明文本由「… is attached directly below as native model input …」同步替换为「… is attached below as a regular file.」，其余媒体的原生说明保持不变。
- **失败处理**：回退请求发送失败或仍非成功响应时取消回退响应体并返回第一次的原始响应；日志只写固定文案（模型 ID、HTTP 状态或错误信号摘要、回退条目数），不写请求体/媒体/提示词。

## 媒体生成子系统

挂在独立组件行 `dsh-multimodal-generation`。功能性重写自 dsh-mo-anything（MIT，作者 CM-Silence；归属声明见 NOTICE.md）：沿用原 mo 工具语义，命名去掉 mo 前后缀，代码全部在本仓库内实现，不是运行时依赖，也未 vendor 上游源码。

**8 个工具**：`image_settings`、`image_generate`、`image_edit`、`media_settings`、`video_generate`、`video_edit`、`audio_generate`、`audio_edit`。没有单独的媒体读取工具：查看生成图片用内置 `read_image`，查看视频用 `read_video`（无原生视频时 `ffmpeg` 抽帧 + `read_image`），听已有音频用 `read_audio`。

- **能力目录**：18 个图像协议适配器（`google-gemini`、`recraft`、`ideogram`、`stability`、`dashscope-qwen-image`、`dashscope-wanx`、`a1111`、`comfyui`、`swarmui`、`bfl`、`fal`、`replicate`、`modelscope`、`openai-responses`、`openrouter-images`、`tokenhub-hy-image`、`openai-chat`、`openai-images`）；50 个音视频生成器（TTS、音乐、音效、视频；托管、OpenAI 兼容、ComfyUI、本地运行时）。
- **使用契约**：首次使用先调 `image_settings` / `media_settings`；返回 `needsSettings` 表示本次没有提交，应用返回的设置后在后续步骤重试；提交前先读 `outputLimit`。Model Auto 传 `settings.models` 中的精确 ID；固定模式省略 model 或传当前生效 ID；工具不擅自切换供应商。Auto 参数只经 `settings.options` 列出的名称通过 `options` 传入。
- **提示词体系随当前生效模型注入**：图像侧通过系统提示节写入当前模型的提示词方言、生成/编辑公式与设置状态；音视频侧由 `media_settings` 返回该模型的 `promptGuide`、`audioType`、Auto 参数与参考能力；`promptPreset` 模板（带/不带 `{prompt}` 槽位）按返回指引使用。
- **配置**：`~/.dsh/dsh-multimodal-support/media.json`（`DSH_MULTIMODAL_SUPPORT_HOME` 可覆盖目录），含 `image` / `audio` / `video` 三节；由设置 UI 经 `/api/dsh-multimodal-support/config` 实时读写，是唯一配置来源。
- **一次性只读导入**：仅当自有 `media.json` 不存在、为空或 `{}` 时，只读导入 `~/.dsh/mo-image/config.json` 与 `~/.dsh/mo-anything/config.json`（含已存凭据字段），写出一次自有配置；此后互不写，mo 文件永不修改，合法自有配置永不被覆盖。
- **凭据**：API key 存于 DSH 凭据库（存在引用且服务可写时）或本地 `media.json`；仅用于调用用户自行配置的生成供应商端点；不写入仓库、不进日志，测试只用假凭据。`GET /api/dsh-multimodal-support/config` 对浏览器仅暴露布尔状态：图像为 `hasKey` / `keySource`，音视频为 `keyConfigured` 与逐项 `credentials` 布尔映射，明文 key 在响应前已剥离。
- **输出**：保存在会话工作目录 `generated-images/`、`generated-audio/`、`generated-videos/`（无会话工作目录时回退到 `~/.dsh/dsh-multimodal-support/out/`）；本地预览通过 HMAC 签名令牌的只读路由提供。

## 交互界面（定稿 v3，已实现）

全部已落地并通过实机验收：

- **输入框（composer）**：
  - **生成模型选择器**：输入框右侧原生样式触发条「生成模型」，弹出面板竖排「图像生成 / 音频生成 / 视频生成」三个选择器（显示当前模型或 Auto，未配置显示提示点），点选进入该类模型菜单（可搜索、切换 Auto/固定模型、打开模型管理）；主会话与子代理会话渲染一致。
  - **上传入口**：`+` 菜单是唯一上传入口，文件选择器统一放宽为全文件（`accept="*/*"`，清除子代理输入的 `disabled`）；拖放/粘贴/选择走原生 `conversation.createDrafts` → `fileUpload` 流程（捕获阶段处理，内核只收图片的限制不再触发）；旧 `▷` 插件按钮已删除。
  - **附件卡**：图片缩略图；视频首帧缩略图（失败回退文件卡）；音频波形（解码失败用简化波形占位）；PDF 首页缩略图（本地 vendored PDF.js 懒加载渲染；未就绪为 PDF 占位，失败回退文件卡）。
  - **本地路径自动转附件卡**：主会话输入框键入/粘贴本地媒体路径自动转真附件卡。
- **工具调用行（14 个原生风格 toolview）**：
  - 读取 6 个：`read_video`、`read_audio`、`read_pdf`、`load_media`、`view_video`、`listen_audio`；展开体带媒体预览：视频帧表/播放器、音频波形/播放器、PDF 首页/侧栏；加载失败回退文件卡（不会白屏）。
  - 生成/设置 8 个：`image_generate`、`image_edit`、`audio_generate`、`audio_edit`、`video_generate`、`video_edit`、`image_settings`、`media_settings`；展开后按结果预览图像/视频/音频（受 `mediaPreview` 控制、`mediaAutoplay` 控制自动播放）；`needsSettings` 给出「去模型设置」入口；轮次末尾有生成结果预览。
- **设置**：
  - **侧栏独立「生成」设置组**：图像 | 音频 | 视频 分段切换；每类包含当前模型（Auto/固定、供应商/模型下拉、状态点）、供应商管理（协议 Adapter、请求地址、模型列表、API Key 只写不回显）、模型卡（模型 ID、提示词设置、「单独设置格式」开关——默认继承供应商协议与地址，开启后按模型单独覆盖协议 Adapter、请求 URL 与请求头 Headers，以及尺寸/质量/时长/音色等参数）、提示词（优化开关与预设库）、生成行为（输出上限、proactiveRead）。
  - **插件卡两组设置**：组合包详情页双标签（桥接 / 会话头），以及三行组件各自的「配置」卡；生成组件卡为三类模型快速选择 + 快捷开关 + 「打开完整生成设置 →」。
- **子代理会话**：同套 UI（选择器、附件卡、全文件选择与拖放、工具调用行）；因协议不接受文件附件，客户端插入 `@"绝对路径"` 路径提及并显示标注「发送时随消息内联」的本地视觉卡；发送时 host 自动内联。详见上文「协议、格式与媒体工具」中的子代理条目。

## 可选内核补丁（`kernel-patch/`，默认不装）

- `kernel-patch/` 仅是仓库内的**源码备选**：插件不自动应用、不改内核，用户自行决定是否用系统 Node.js 运行 `kernel-patch/apply.mjs`。
- 作用：把媒体读取工具接入内核 `read` 行变体与专属标题；修改本机 DSH 安装目录的 `app.asar`（4 个文件）。
- **维护成本**：每次升级 DSH 都会覆盖 `app.asar`，升级后需重打；脚本面向 `0.3.0-rc.4`，锚点变化会安全退出。不想维护就不装，默认安装完全不需要它。
- 脚本自带备份、hash/全条目校验、语法检查与 `--rollback <备份目录>`；`--check` 为只读演练；需要 `@electron/asar`（`--asar-lib` 或 `DSH_ASAR_LIB`）。
- **应用后必须完全退出并重新打开 DSH（含托盘/后台进程，不是刷新页面）**；脚本不会自行重启。

## 隐私

- 零遥测、零分析、零远程配置、无运行时依赖、无安装期脚本。
- 桥接：媒体字节只发往 `targetHosts` 内四种受支持端点的 HTTPS 接口；把自定义域名加入 `targetHosts` 或修改 `modelOverrides` 即授权向该域名/该模型发送本地媒体。上游拒收原生媒体时只向同一端点重发一次普通文件形态，不新增接收方。
- 媒体生成：仅在你调用生成/编辑工具时，向你在设置里配置的生成供应商端点发送提示词、参数与参考素材；无后台自动生成。
- 输入框与子代理：主会话经 DSH 原生上传；子代理不上传文件，只把 `@"绝对路径"` 写入草稿并显示本地视觉卡，发送时由 host 按 `autoScanUserPaths` 读取本地媒体。
- 本地路由仅 `/api/dsh-multimodal-support` 下的配置读写、签名预览文件与只读 PDF.js 静态资源，全部要求 DSH 认证，配置读写还要求同源/本机 Host 校验；PDF.js 仅提供 `vendor/pdfjs/` 白名单资源。
- API key 不写入仓库、不进日志；`/config` 不向浏览器返回明文；回退日志只记固定文案（模型 ID、状态/错误信号摘要、回退条目数）。详见仓库 PRIVACY.md。

## 许可证与归属

MIT License © 2026 ayst-z。媒体生成子系统为功能性重写，参考 dsh-mo-anything（MIT © 2026 CM-Silence），完整声明见 NOTICE.md。PDF 首页预览使用 vendored 的 pdfjs-dist（见 `vendor/pdfjs/LICENSE`）。
