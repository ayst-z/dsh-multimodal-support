# dsh-multimodal-support

为 **DeepSeek Harness (DSH)** 的各类模型路由提供原生视频、音频、PDF 输入，另含按需调用的媒体生成子系统与规则驱动的每会话请求头。插件默认**不修改 DSH 内核文件**；`kernel-patch/` 仅作为仓库内的可选源码备选，是否使用由你自己决定（见[可选内核补丁](#可选内核补丁kernel-patch源码备选默认不装不自动应用)）。

[English](README.md) | [中文](README.zh.md)

## 2.0.0 版本说明（Breaking changes）

`package.json` 版本由 `1.3.0` 升至 `2.0.0`（不保证对 1.x 的字段与工具名向后兼容）：

- **设置字段**：旧 `extraVideoModels`、`extraAudioModels`、`extraPdfModels` 等 `extra*` 字段以及旧的静态模型/供应商名单已全部移除，改用 `modelOverrides`（每行 `模型或 provider/模型: video,audio,pdf`）在 DSH 已声明输入模态之上追加；`disabledModels` 优先级最高。准入条件 = 协议能力矩阵 ∧（DSH 声明模态 ∨ modelOverrides）∧ ¬disabledModels。
- **工具改名（去 mo 化）**：生成子系统工具统一使用不带 `mo` 前后缀的名称——`image_settings`、`image_generate`、`image_edit`、`media_settings`、`video_generate`、`video_edit`、`audio_generate`、`audio_edit`；旧 `mo_*` 名称不再注册。
- **mo 读取工具删除**：不再提供 dsh-mo-anything 的媒体读取工具；读取媒体改用内置 `read_image` 与本插件的 `read_video` / `read_audio` / `read_pdf` / `load_media`（兼容别名 `view_video` / `listen_audio`）。
- **配置迁移**：生成子系统配置独立保存到 `~/.dsh/dsh-multimodal-support/media.json`。首次运行且自有 `media.json` 不存在、为空或 `{}` 时，一次性只读导入旧 `~/.dsh/mo-image/config.json` 与 `~/.dsh/mo-anything/config.json`（含已存凭据字段）；此后 mo 文件只读、永不修改，合法自有配置永不被覆盖。
- **组件行**：bundle 由两行拆为三行，新增 `dsh-multimodal-generation`（媒体生成，2.0.0 新增）。生成工具、配置路由、PDF.js 首屏预览静态资源与生成提示词节都挂在该行；桥接组件新增 `mediaPreview` / `mediaAutoplay` 两个界面开关（桥接设置现为 18 项）。

## 功能

- 在请求边界把引用的本地媒体转换为**协议原生**内容块（视频、音频、PDF；具体写法与各协议能力矩阵见[内置协议与格式支持](#内置协议与格式支持)）。
- 为模型注册与内置 **`read_image`** 同级同风格的原生读取工具 **`read_video`**、**`read_audio`**、**`read_pdf`**（统一 `file_path` 参数、`<path>/<type>/<content>` 回执、按路由与模型做能力门禁），另有按扩展名自动判定的通用工具 **`load_media`** 及兼容别名 `view_video` / `listen_audio`。
- 输入框媒体走 DSH **原生上传**：**加号（`+`）菜单是唯一上传入口**，文件选择器统一放宽为**全文件**（`accept="*/*"`）；待发送附件卡显示真缩略图（图片缩略图、视频首帧、音频波形、PDF 首页缩略图/文件卡）；在主会话输入框键入或粘贴本地媒体路径会自动转为真附件卡；原插件 `▷` 媒体按钮已删除。发送时若当前路由与模型允许该类型，请求桥把上传文件转为原生媒体块；不允许时保持普通 DSH 文件附件。若上游拒收原生媒体，自动回退为普通文件重发一次（见[发送容错](#发送容错媒体被上游拒绝时回退普通文件)）。
- **交互 UI 已定稿落地**：输入框内置原生样式的「生成模型」选择器（竖排图像/音频/视频三选择器，点选后进入各自模型菜单）；设置弹窗侧栏新增独立「生成」设置组（图像 | 音频 | 视频）；14 个原生风格工具调用行（6 个读取 + 8 个生成/设置）均可在展开体预览媒体。详见[交互界面](#交互界面定稿-v3已实现)。
- **子代理支持**：子代理（subagent）输入框同样具备全套 UI（生成模型选择器、附件卡、全文件选择与拖放）；但子代理协议不接受文件附件，文件以路径提及 `@"绝对路径"` 写入输入框，发送时由 host 自动内联媒体（卡片标注「发送时随消息内联」）。功能与主会话等价，机制不同，详见[子代理会话](#子代理会话机制路径提及--发送时自动内联)。
- **能力驱动的模型门禁**：旧的静态模型/供应商名单（`VIDEO_MODEL_LIST`、`extraVideoModels`、`extraAudioModels` 等）已全部删除。准入条件 = `协议能力矩阵 ∧（DSH 模型设置声明的输入模态 ∨ modelOverrides 覆盖）∧ ¬disabledModels`。
- **媒体生成子系统**（由独立组件行 `dsh-multimodal-generation` 提供；功能性重写自 dsh-mo-anything，MIT，作者 CM-Silence，归属声明见 [NOTICE.md](NOTICE.md)）：8 个可由模型调用的工具（`image_settings`、`image_generate`、`image_edit`、`media_settings`、`video_generate`、`video_edit`、`audio_generate`、`audio_edit`）、18 个图像协议适配器、50 个音视频生成器，并按当前生效模型注入 promptGuide 与预设体系。配置存放在 `~/.dsh/dsh-multimodal-support/media.json`。
- 插件页内提供**实时设置表单**（保存即生效、无需重启），以及规则驱动的每会话请求头组件。

## 三个组件（默认都开启）

三行拥有各自独立的名称、图标、说明与设置界面：

| 行 id | 模块标识 | 默认 | 作用 |
| --- | --- | --- | --- |
| `dsh-multimodal` | `dsh-multimodal-support`（包主入口） | **开启** | 媒体桥、`read_video` / `read_audio` / `read_pdf` / `load_media` 工具（及兼容别名）、输入框媒体附件、14 个工具调用行中的 6 个媒体读取行 |
| `dsh-opencode-session-header` | `dsh-multimodal-support/opencode-session-header` | **开启** | 规则驱动的每会话请求头（默认规则：OpenCode Go 路由带 `x-opencode-session`） |
| `dsh-multimodal-generation` | `dsh-multimodal-support/generation`（**2.0.0 新增**） | **开启** | 媒体生成子系统（8 个生成/设置工具与 8 个工具调用行）、生成配置路由、本地 PDF.js 首屏预览静态资源、图像提示词节 |

可在「插件」页分别开关三个组件，并通过各自组件行的设置卡（「配置」）配置；三者均默认开启。

## 模型能力门禁

插件不再内置任何“支持视频/音频/PDF 的模型或供应商名单”。一种媒体类型（`video`、`audio`、`pdf`）只有**同时**满足以下条件才会被准入用于请求桥接：

1. **协议能力矩阵**——请求所属端点族能承载该类型：

| 请求端点（后缀） | 协议 | `video` | `audio` | `pdf` |
| --- | --- | --- | --- | --- |
| `/chat/completions` | OpenAI Chat Completions | 支持 | 支持 | 支持 |
| `/responses` | OpenAI Responses | 支持 | 支持 | 支持 |
| `/messages` | Anthropic Messages | 支持 | **不支持** | 支持 |
| `/models/<id>:generateContent`、`:streamGenerateContent` | Google generateContent | 支持 | 支持 | 支持 |

2. **模型能力**——要么该模型在 DSH 模型设置里声明了该输入模态（经 `resolveModelInfo` 解析出的 `inputModalities`，与 `read_image` 同一契约），要么 `modelOverrides` 中有匹配条目。
3. **未被排除**——模型（或 `provider/model`）不在 `disabledModels` 中。

此外：`enableBridge` 必须开启；只改写主模型调用（标题生成、压缩等辅助调用永不改写）；URL 必须是 `targetHosts` 内主机的 HTTPS `POST`；文件必须通过体积、时长与总预算限制。

**媒体工具**（`read_video` / `read_audio` / `read_pdf` / `load_media`）调用时校验 `enableBridge` 与模型门禁（第 2–3 步：声明模态或覆盖，且未被禁用）。工具成功读取后能否在下一次请求转成原生内容块，仍由协议能力矩阵（第 1 步）决定——例如音频读取结果不会发往不承载音频的 Anthropic Messages。

### `modelOverrides` 写法

设置表单里每行一条（YAML 中每个数组元素一条），格式为 `<目标>: <模态>`：

```text
gemini-4-argon: video,audio,pdf
opencode-go/kimi-k3: video
my-relay/gpt-6-luna: pdf
```

- `目标` 可以是不带斜杠的模型 ID，也可以是 `provider/model`（至多一个斜杠）。**带斜杠**的条目只精确匹配该 provider 下的该模型；**不带斜杠**的模型 ID 跨 provider 匹配同名模型。匹配不区分大小写。
- 模态为 `video`、`audio`、`pdf` 的逗号分隔子集（空列表、未知模态、重复模态都会被拒绝保存）。
- 多个匹配条目取并集。非法条目会拒绝设置保存；运行时静默忽略非法条目。
- 覆盖是在 DSH 已声明模态之上的**并集追加**（OR），不会收回已声明的模态。
- `disabledModels`（逗号分隔的模型 ID 或 `provider/model`，不区分大小写）优先级最高，压过声明模态与覆盖，同时阻止该模型的请求桥接与媒体工具。

当模型未声明某模态时，媒体工具会**拒绝调用并提示补救方法**：到 DSH 模型设置中声明该输入模态，或在 `modelOverrides` 中加入形如 `<模型>: <类型>` 的条目；因 `disabledModels` 被排除的模型会得到单独的错误说明。

## 设置入口（界面表单 + 配置文件）

旧的独立侧栏「多模态支持」标签已移除（桥接与会话头属于组件配置）。现有入口：

1. **设置弹窗左侧栏「生成」设置组**：独立设置页（`settings.section`，排在原生「模型」之后），页内以「图像 | 音频 | 视频」分段切换当前生成类型；每类包含当前模型、供应商管理、模型卡配置、提示词（优化开关与预设库）与生成行为。原生「模型」设置页底部另有「媒体生成模型 →」入口，页面顶部「← 模型设置」可返回。
2. **插件页组合包详情**：「插件」→「已安装」→ 点击组合包卡片 `DSH Multimodal Support`，在说明文字下方、组件列表上方显示双标签表单：「桥接设置 (dsh-multimodal)」与「OpenCode 会话头设置」。
3. **各组件行的「配置」按钮**：三个组件行各有自己的设置卡——`dsh-multimodal` 打开桥接表单；`dsh-opencode-session-header` 打开会话头表单；`dsh-multimodal-generation` 打开生成快速设置卡（按 图像/音频/视频 三行分别选择当前供应商与模型（Auto / 固定），快速切换「输出上限」与「自动附加到上下文（proactiveRead）」开关，并有「打开完整生成设置 →」跳转到侧栏「生成」设置组）。

- 桥接组件与会话头组件的字段都在各自 `Config` 中声明为 **`.volatile()`**：保存后**立即对运行中的桥接、工具与会话头生效，不重启也不重挂载插件**，并由官方设置服务持久化到 profile 的补丁配置。
- 留空或点重置按钮会恢复为组合层 / schema 默认值。
- 媒体生成子系统配置在 `~/.dsh/dsh-multimodal-support/media.json`（见[媒体生成子系统](#媒体生成子系统)），由侧栏「生成」设置组与生成组件行卡通过本地 `/api/dsh-multimodal-support/config` 读写，保存即生效；下列 18 项桥接字段不包含生成供应商或密钥。
- 也可手动在 `cordis.patch.yml` 写 `- id: dsh-multimodal` / `- id: dsh-opencode-session-header` 的 `config:` 覆盖（整体替换 `config`，未写的字段需自行补齐）：

```yaml
- id: dsh-multimodal
  config:
    maxVideoDurationSeconds: 120
    maxVideoSizeMiB: 30
    includeHistory: false
    modelOverrides:
      - my-custom-model: video,pdf
- id: dsh-opencode-session-header
  config:
    rules:
      - providers=opencode-go;host=opencode.ai;protocols=openai-chat;header=x-opencode-session;value={prefix}{sessionId}
```

### 桥接组件 `dsh-multimodal` 的 18 项设置（16 项桥接 + 2 项预览）

| 配置键 | 默认值 | 类型 / 范围 | 说明 |
| --- | --- | --- | --- |
| `enableBridge` | `true` | boolean | 媒体桥总开关（关闭时工具也拒绝调用） |
| `autoScanUserPaths` | `true` | boolean | 是否扫描用户消息中的本地媒体路径（音频、视频、PDF）并内联 |
| `attachUserAttachments` | `true` | boolean | 是否把 DSH 上传附件句柄转换为原生媒体 |
| `attachToolResults` | `true` | boolean | 是否把 `read_video` / `read_audio` / `read_pdf` / `load_media`（及兼容别名 `view_video` / `listen_audio`）工具结果转成原生媒体 |
| `injectGuidance` | `true` | boolean | 转换请求时是否在系统提示中追加原生感知提示 |
| `includeHistory` | `true` | boolean | 是否包含历史用户轮次的媒体；关闭后只附最新用户轮次和当前工具结果，减少重复上传 |
| `targetHosts` | `['opencode.ai', 'api.kimi.com', 'api.xiaomimimo.com', 'api.minimax.cn']` | string[] | 允许接收媒体字节的 HTTPS 域名列表（**添加域名即授权向其发送媒体**） |
| `maxVideoSizeMiB` | `40` | 0–4096 MiB | 单个视频最大体积（`0` = 不限） |
| `maxAudioSizeMiB` | `20` | 0–1024 MiB | 单个音频最大体积（`0` = 不限） |
| `maxPdfSizeMiB` | `32` | 0–1024 MiB | 单个 PDF 最大体积（`0` = 不限） |
| `maxVideoDurationSeconds` | `600` | 0–86400 秒 | 单个视频最大时长（`0` = 不限） |
| `maxAudioDurationSeconds` | `1800` | 0–86400 秒 | 单个音频最大时长（`0` = 不限） |
| `allowUnknownDuration` | `false` | boolean | 设置了时长上限（>0）时，是否允许无法解析出时长的音视频文件仍被内联 |
| `maxTotalMediaSizeMiB` | `80` | 0–1024 MiB | 单次请求内联媒体原始字节总预算（超出预算的后续媒体跳过，`0` = 不限） |
| `modelOverrides` | `[]` | string[]（每行一条） | 逐模型模态覆盖：`模型: video,pdf` 或 `provider/模型: audio`，在 DSH 已声明模态之上做并集追加；`disabledModels` 仍然优先。详见[模型能力门禁](#模型能力门禁) |
| `disabledModels` | `[]` | string[] | 强制排除桥接与工具的模型 ID（或 `provider/model`），即使已声明或被覆盖也一律排除 |
| `mediaPreview` | `true` | boolean | 客户端开关：在工具展开体与轮次末尾内联展示读取/生成的媒体预览（加载失败自动回退文件卡，不会白屏） |
| `mediaAutoplay` | `false` | boolean | 客户端开关：生成的音视频预览出现时自动播放（默认关闭） |

时长解析全部在本地内存完成（纯 JS，无需 ffmpeg/ffprobe）：MP4 / M4A / MOV（`mvhd`）、AVI（`avih`）、WAV（`fmt`/`data` 码率与数据长度）、MP3（逐帧遍历）、AAC ADTS（帧遍历）。这些设置同时作用于自动桥接与媒体工具（`read_video`、`read_audio`、`read_pdf`、`load_media` 及兼容别名）。

`mediaPreview` / `mediaAutoplay` 是客户端展示偏好（由客户端实时读取桥接设置），不参与请求改写或工具准入；其余 16 项由宿主桥接与媒体工具共同读取。

### 会话头组件 `dsh-opencode-session-header` 的 6 项设置（`rules` + 5 个兼容旧字段）

| 配置键 | 默认值 | 说明 |
| --- | --- | --- |
| `rules` | `[]`（为空则走旧字段） | 有序请求头规则，多行文本里每行一条紧凑字符串；非空时这些规则**整体替代**旧字段 |
| `providers` | `['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']` | 旧默认规则：接收每会话请求头的路由名 |
| `matchHost` | `'opencode.ai/inference/go'` | 旧默认规则：`baseURL` 包含该子串时也生效（`''` 关闭主机匹配） |
| `header` | `'x-opencode-session'` | 旧默认规则：请求头名 |
| `prefix` | `'ses_dsh_'` | 会话 ID 清洗后的前缀；规则里的 `{prefix}` 也展开为它 |
| `traceFile` | `''`（关闭） | 可选本地 JSON Lines 调试日志；每个最终写入的请求头记一条 `{ provider, model, baseURL, header, value }`，未命中不记 |

#### 规则语法

每个非空行是一条规则：

```text
providers=opencode-go,opencode-go-responses;host=opencode.ai;protocols=openai-chat;header=X-Session;value={prefix}{sessionId}
```

- 键名不区分大小写。可用键：`providers`（别名 `provider`）、`host`（别名 `matchHost`）、`protocols`（别名 `protocol`）、`header`、`value`。`header` 与 `value` 必填；多个字段以 `;` 分隔的 `key=value` 书写；未知键、重复键、空值、非法请求头名都会在保存时被拒绝。
- **同一条规则内的条件取 AND**：写了 `providers`、`host`、`protocols` 中的哪些，就必须同时满足哪些；没写的条件不限制。只写 `header` 与 `value` 的规则匹配所有带会话 ID 的请求。
- `providers` / `protocols` 是逗号分隔列表（任一命中即可）；`host` 是对请求 `baseURL` 的子串匹配（对应旧字段 `matchHost`）。
- 协议词表：`openai-chat`（别名 `openai-completions`）、`openai-responses`、`anthropic-messages`、`google-generative-ai`。协议取值顺序：请求自带字段 → 当前路由声明的 API → 从无歧义的 `baseURL` 特征推断。
- `value` 是模板，可用占位符：`{sessionId}`（清洗规则：去掉开头的 `session-`，`[A-Za-z0-9_-]` 之外的字符替换为 `_`）、`{prefix}`（即 `prefix` 设置）、`{provider}`、`{model}`。未知占位符会被拒绝；`{provider}` 与 `{model}` 中的控制字符替换为 `_`。
- 多条命中规则会全部生效；若多条命中规则写同一个请求头名（不区分大小写），**后者覆盖前者**。规则只对带 `sessionId` 的请求生效。
- **旧字段兼容**：`rules` 为空或只有空行时，五个旧字段保持原有语义——`providers` 命中**或** `baseURL` 包含 `matchHost`（OR 匹配），值为 `prefix` + 清洗后的会话 ID（等价于 `{prefix}{sessionId}`）。一旦写了任意一条合法规则，旧字段就整体不再参与。非法规则会拒绝设置保存；若已存储的规则列表非空但全部非法，则按失败关闭处理，不会悄悄退回旧字段。
- `traceFile` 只为最终写入的每个请求头追加一行 JSON：`{ provider, model, baseURL, header, value }`。默认关闭，绝不记录提示词内容或 API 密钥。

建议在 OpenCode Go 路由配置里保留静态兜底头（供无会话 ID 的标题生成等辅助请求使用）：

```yaml
headers:
  x-opencode-session: ses_dsh_static_fallback
```

## 环境要求

- DSH 版本满足 `engines.dsh`：`^0.4.0-alpha.1`（以 `package.json` 的 `engines.dsh` 为准）。
- 使用桥接：自行配置好路由与密钥（OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Google generateContent 端点族）。桥接部分不创建路由、不读密钥。
- 使用媒体生成：至少配置一个生成供应商/模型；API key 来自 DSH 凭据库或本地插件配置（见[凭据与存储](#配置存储与一次性导入)）。
- 不依赖 ffmpeg/ffprobe：时长解析内置。只有当你希望为不支持原生视频输入的模型自行抽帧时，才需要本机可用的 `ffmpeg`（可选）。
- 可选内核补丁需要系统 Node.js >= 18 与 `@electron/asar`（见对应章节）。

## 安装

```sh
dsh plugin --profile desktop add github:ayst-z/dsh-multimodal-support
# 或预构建包（tag 与文件名版本需对应所安装的 release）
dsh plugin --profile desktop add https://github.com/ayst-z/dsh-multimodal-support/releases/download/v<version>/dsh-multimodal-support-<version>.tgz
```

打包发布的 tgz 除插件入口（含 `generation.js` 与 `generation/`）外还包含 `host/`、`prompts/`、`providers/`、`vendor/pdfjs/`、`NOTICE.md` 与 `kernel-patch/`，因此打包安装也带齐生成子系统（含本地 PDF.js 预览资源）与可选内核补丁。

## 可选内核补丁（`kernel-patch/`，源码备选，默认不装、不自动应用）

> **可选、显式启用、默认关闭。插件绝不会自动应用它，也绝不会自行修改 DSH 内核文件或 `app.asar`。**

`kernel-patch/` 仅作为仓库内的**源码备选**提供：其中是脚本 `kernel-patch/apply.mjs`、unified diff 与 manifest，用于把媒体读取工具接入 DSH 客户端的原生 `read` 行变体并显示专属本地化标题（读取视频、读取音频、读取 PDF、读取媒体）。它**不是插件正常工作的前提**：插件自带的客户端渲染已提供原生风格的工具调用行与媒体预览。只有当你明确想要内核级变体/标题映射时，才自行决定是否运行该脚本。

**维护成本与风险：**

- 内核补丁修改的是本机 DSH 安装目录下的 `app.asar`。**每次升级 DSH 都会覆盖 `app.asar`，升级后需要重新打补丁。** 它面向 DSH `0.3.0-rc.4`；新版本若改动锚点代码，脚本会安全报错退出而不会盲改。
- 不想承担这份维护成本就不要运行：默认安装完全不需要它。

如果你决定运行（使用系统 Node.js >= 18，不要在 Electron 进程内执行）：

```sh
# 0) 只读演练：完整构建与校验，但不写入 app.asar
node kernel-patch/apply.mjs --check --asar-lib <path-to-@electron/asar/lib/asar.js>
# 1) 正式应用：先备份 app.asar 并校验备份 hash，再重建、校验全部归档条目、语法检查、写入并复核
node kernel-patch/apply.mjs --asar-lib <path-to-@electron/asar/lib/asar.js>
# 2) 回滚（从备份目录恢复）
node kernel-patch/apply.mjs --rollback ~/.dsh/backups/tool-read-titles-<timestamp>
```

- `@electron/asar` 解析顺序：`--asar-lib <路径>` 或环境变量 `DSH_ASAR_LIB` → 本仓库本地已安装的副本 → 系统临时目录下已有的副本。也可用 `--asar "<DSH resources>/app.asar"`（或环境变量 `DSH_APP_ASAR`）指定归档位置、用 `--backup-root <目录>` 指定备份根目录。
- 写入前会创建 `~/.dsh/backups/tool-read-titles-<时间戳>/`，内含完整的原始 `app.asar` 备份、4 个被改文件的原始副本与 hash 元数据；补丁已完整存在时重复运行是幂等的，半补丁状态会报错并要求先回滚。
- 修改 4 个文件：`dsh-client-ui-tool` 的运行时 `lib/client.js` 与源码 `tool-call-model.ts`；`dsh-client-ui-conversation` 的运行时 `lib/client.js` 与源码 `locales.ts`（8 种语言文案）。
- **打完补丁后必须完全退出 DeepSeek Harness（包括托盘/后台进程，不是只关窗口或刷新页面）再重新打开**，新映射才生效。脚本不会自行结束或重启 DSH。完整步骤、已知边界与回滚细节见 [kernel-patch/README.md](kernel-patch/README.md)。

## 内置协议与格式支持

- 桥接按请求 URL 自动分派：`/chat/completions` → OpenAI Chat Completions；`/responses` → OpenAI Responses；`/messages` → Anthropic Messages；`/models/<id>:generateContent` 与 `:streamGenerateContent` → Google generateContent（OpenCode Go 的 Responses / Messages / Google 路由只要 base URL 以这些路径结尾同样适用）。
- 桥接输出的原生内容块写法（Anthropic Messages 不承载音频）：

| 端点族 | `video` | `audio` | `pdf` |
| --- | --- | --- | --- |
| OpenAI Chat Completions | `video_url`（base64 data URL） | `input_audio` | `file` 内容块，`file_data` 为 base64 data URL |
| OpenAI Responses | `input_video` | `input_audio`（`audio_url` data URL） | `input_file`（`file_data` data URL） |
| Anthropic Messages | `type: "video"` 块（base64 `source`） | —（不承载） | `type: "document"` 块（`application/pdf` base64 `source`） |
| Google generateContent | `inlineData` | `inlineData` | `inlineData`（`application/pdf`） |

- 只有同时满足以下条件的请求才会被改写媒体字节：`targetHosts` 内主机的 HTTPS `POST`，命中上述端点族，属于主模型调用，协议能力矩阵与模型门禁都准入该类型（见[模型能力门禁](#模型能力门禁)），且通过大小、时长与总预算限制。其他任何情况（URL 不匹配、非 POST、辅助调用、模型/类型不准入、请求体无法解析）一律原样转发。
- 格式：视频 `.mp4`、`.mov`、`.avi`；音频 `.mp3`、`.wav`、`.m4a`、`.aac`；PDF `.pdf`（文件内容必须以 `%PDF-` 开头）。上传附件句柄、用户消息里的本地路径、媒体工具结果走同一套限制。
- **输入框走 DSH 原生上传**：`+` 菜单是唯一上传入口，文件选择器统一放宽为**全文件**（`accept="*/*"`）；拖放/粘贴/选择同样调用与图片一致的 `conversation.createDrafts` → DSH `fileUpload` 原生流程。待发送附件卡显示真缩略图——图片缩略图、视频首帧、音频波形、PDF 首页缩略图/文件卡——并带文件名、大小、上传进度。在主会话输入框键入或粘贴本地媒体路径会自动转成真附件卡。不会发往插件专用上传端点，也不存在插件暂存目录。发送后 DSH 照常保存持久化 `file` 块；若当前路由、模型、协议与类型都准入，请求桥会校验附件（DSH 附件库 `attachments/v1/files` 内真实路径、字节数与 SHA-256 前缀）并转为协议原生媒体块与感知提示；否则该文件保持普通 DSH 附件，可被文件工具读取。原插件 `▷` 媒体按钮已删除。子代理会话不接受文件附件，改走[路径提及回退](#子代理会话机制路径提及--发送时自动内联)。
- **原生风格媒体工具 `read_video` / `read_audio` / `read_pdf` / `load_media`**：三个 `read_*` 对齐内置 `read_image`——单一 `file_path` 参数（绝对路径或相对会话工作目录）、`<path>…</path><type>video|audio|pdf</type><content>…</content>` 回执、能力门禁。它们要求 `enableBridge` 开启，且当前模型经 DSH 声明模态或 `modelOverrides` 准入该类型、不在 `disabledModels` 中，否则拒绝并说明补救方法；同时校验配置的体积上限，音视频还校验时长上限（或 `allowUnknownDuration`），PDF 校验文件头。下一次请求时桥接把内部工具标记从模型可见文本中剥离，并在能承载该类型的协议上附加原生媒体块。`load_media` 是通用便利工具，按扩展名自动选类型，接受 `file_path`（兼容旧 `path`）；`view_video` 与 `listen_audio` 保留为旧别名（参数 `path`）。输入框上传后的文件可直接用这些工具按保存路径读取。
- **模型不支持原生视频输入时**：工具说明会提示用 shell 的 `ffmpeg` 抽帧，再用内置 `read_image` 读帧；ffmpeg 不随插件分发，也不是插件运行的必要条件。

## 发送容错（媒体被上游拒绝时回退普通文件）

请求桥把本地媒体内联为原生媒体块后若上游拒绝，会在**同一次模型调用内**自动改用普通文件形态重发一次（不把该错误直接抛给会话）：

- **触发条件**：
  - HTTP 状态码为 `400`、`413`、`415`、`422`；或
  - 5xx 错误响应体命中媒体类错误信号（如 `invalid_request_error`、`invalid request`、`file too large`、`payload too large`、`unsupported media/content/file type`、不支持的音频/视频/媒体格式、文件/媒体超出大小限制等）。
- **不会重发**：`401`、`403`、`404`、`429` 以及其他与媒体无关的 4xx 错误；这些响应原样返回，不会产生第二次请求。
- **重发形态**：只把本次由桥接插入的原生媒体块换成最接近的“普通文件”表示，其他正文、系统提示与未替换的媒体保持不动：
  - OpenAI Chat Completions → 通用 `file` 内容块（`file.filename` + `file_data` base64 data URL）；
  - OpenAI Responses → `input_file`（`filename` + `file_data` base64 data URL）；
  - Anthropic Messages → `type: "document"` 内容块（`source.type: "base64"`，尽力而为：Anthropic 没有通用二进制文件块，官方仅支持 PDF/纯文本）；
  - Google generateContent 的 `inlineData` 没有独立的普通文件表示，不参与回退。
- **提示语同步**：被回退媒体的说明文本从“作为原生模型输入直接附加……”同步改写为“作为普通文件附加（regular file）”，避免模型误以为仍可直接感知；未回退媒体的说明保持不变。
- **边界**：只有确实由本次桥接转换出来、且普通文件形态与原生块不同的媒体才计入回退；请求中没有可回退媒体时不会重试。若回退请求仍失败（或发送失败），返回第一次的原始错误响应；日志只记录固定文案（模型 ID、HTTP 状态或错误信号摘要、回退条目数），不记录请求体、媒体字节或提示词。

## 媒体生成子系统

媒体生成子系统挂在独立组件行 `dsh-multimodal-generation` 上（包主入口 `index.js` 不再注册生成工具）。图像生成/编辑与音频、视频生成/编辑工具是**功能性重写**：沿用原 dsh-mo-anything 工具语义，工具命名去掉 mo 前后缀，实现全部落在本仓库内（不是运行时依赖，也未 vendor 上游源码）。上游归属：dsh-mo-anything，MIT License，Copyright (c) 2026 CM-Silence；完整声明见 [NOTICE.md](NOTICE.md)。

**8 个工具：**

| 工具 | 作用 |
| --- | --- |
| `image_settings` | 读取图像生成/编辑设置（完整快照、增量或 unchanged），首次使用前或收到 `needsSettings` 后调用 |
| `image_generate` | 用当前生效的图像模型与供应商，按文本提示生成新图 |
| `image_edit` | 用 1–16 张参考图编辑或重混已有图像 |
| `media_settings` | 读取音频/视频生成设置（可按类型或候选模型收窄，返回该模型的 promptGuide、audioType、Auto 参数与参考素材能力） |
| `audio_generate` | 用当前生效的音频模型生成语音、音乐或音效 |
| `audio_edit` | 用参考音频 URL 编辑或重混音频 |
| `video_generate` | 用当前生效的视频模型按文本提示生成视频 |
| `video_edit` | 用参考图像和/或参考视频编辑或生成视频 |

- **不提供单独的媒体读取工具**：生成的图片在用户要求查看时用内置 `read_image`；已有或生成的视频用 `read_video` 观看（模型不支持原生视频输入时用 `ffmpeg` 抽帧 + `read_image`）；已有音频用 `read_audio`。
- **目录规模**：18 个图像协议适配器（`google-gemini`、`recraft`、`ideogram`、`stability`、`dashscope-qwen-image`、`dashscope-wanx`、`a1111`、`comfyui`、`swarmui`、`bfl`、`fal`、`replicate`、`modelscope`、`openai-responses`、`openrouter-images`、`tokenhub-hy-image`、`openai-chat`、`openai-images`）和 50 个音视频生成器（TTS、音乐、音效、视频；覆盖托管服务、OpenAI 兼容、ComfyUI 与本地运行时）。
- **模型选择**：当前供应商/模型由用户选择。Model Auto 下调用方必须传入 `settings.models` 里的精确模型 ID；候选模型的详情（`promptGuide`、`audioType`、委托给模型的 Auto 参数、参考素材能力、`candidateRevision`）用 `image_settings model=…` / `media_settings model=…` 读取。固定模型模式下省略 model 或传当前生效的精确 ID；工具绝不擅自切换供应商来绕过失败。Auto 下只有列在 `settings.options` 中的参数才能经 `options` 传入，固定档位不传。
- **设置握手与提示词体系**：提交前先读最新的 `outputLimit`。每个会话首次生成前先调 `image_settings` / `media_settings`；若生成工具返回 `needsSettings`，说明本次**没有提交任何生成请求**，应用返回的设置（增量或完整快照）后在后续步骤重试。`promptGuide` 与预设体系随当前生效模型注入：图像侧通过系统提示节写入当前模型的提示词方言、生成/编辑公式与设置状态；音视频侧由 `media_settings` 返回该模型的 `promptGuide`、`audioType`、Auto 参数与参考能力；`promptPreset` 模板（带或不带 `{prompt}` 槽位）按返回的指引使用。
- **输出**：生成文件保存在会话工作目录下的 `generated-images/`、`generated-audio/` 或 `generated-videos/`（无会话工作目录时回退到 `~/.dsh/dsh-multimodal-support/out/`），作为工具结果交付；本地文件预览路由通过按文件签发的 HMAC 令牌只读提供预览。

### 配置存储与一次性导入

- 插件配置：`~/.dsh/dsh-multimodal-support/media.json`（目录可用环境变量 `DSH_MULTIMODAL_SUPPORT_HOME` 覆盖），含 `image`、`audio`、`video` 三个节（各自有 `providers`、`active`，以及 `outputLimit` 等默认项）。
- **从 mo 只读导入一次**：仅在首次运行、且插件自己的 `media.json` 不存在、为空内容或 `{}` 时，读取旧 dsh-mo-anything 的配置文件 `~/.dsh/mo-image/config.json` 与 `~/.dsh/mo-anything/config.json`（所在目录跟随 `DSH_HOME`，默认 `~/.dsh`），**连同其中已保存的凭据字段**一并导入，然后写出自己的 `media.json`。此后两边互不写入：mo 的文件只作只读导入源、永不被修改；一旦插件已有合法的 `media.json`，后续迁移绝不会覆盖它。
- 生成模型选择器、侧栏「生成」设置组与生成组件行卡均通过本地 `/api/dsh-multimodal-support/config` 直接读写该配置，保存即生效；`media.json` 是生成子系统的唯一配置来源。
- 通过设置保存的 API key：当供应商带凭据引用且凭据服务可用时写入 DSH 凭据库，否则保存在本地 `media.json`。密钥只在你配置的生成供应商端点请求中使用。详见 [PRIVACY.md](PRIVACY.md)。

## 交互界面（定稿 v3，已实现）

以下 UI 已全部落地并通过实机验收：

- **输入框（composer）**：
  - **生成模型选择器**：输入框右侧的原生样式入口「生成模型」，点击弹出面板，竖排「图像生成 / 音频生成 / 视频生成」三个选择器（每行显示当前模型或 Auto；未配置时显示提示点），点选某类进入该类模型菜单（可搜索、切换 Auto/固定模型、打开模型管理）。主会话与子代理会话渲染一致。
  - **上传入口**：`+` 菜单是唯一上传入口，文件选择器统一放宽为**全文件**（`accept="*/*"`，同时清除内核加在子代理输入上的 `disabled`）；拖放/粘贴/选择走同一条 `conversation.createDrafts` → DSH `fileUpload` 原生流程，绕开内核仅收图片的限制。原插件 `▷` 媒体按钮已删除。
  - **附件卡**：图片缩略图；视频首帧缩略图（失败回退文件卡）；音频波形（解码失败用简化波形占位）；PDF 首页缩略图（由本地 vendored PDF.js 懒加载渲染，未就绪时显示 PDF 占位，失败回退文件卡）。卡片带文件名、大小、上传进度与重试/移除。
  - **本地路径自动转附件卡**：在主会话输入框键入或粘贴本地媒体文件路径，自动转换为真附件卡（走原生上传；不写插件暂存目录）。
- **工具调用行（14 个原生风格 toolview）**：
  - 读取 6 个：`read_video`、`read_audio`、`read_pdf`、`load_media`、`view_video`、`listen_audio`。展开体在原始输出之外提供媒体预览：视频帧表/播放器、音频波形/播放器、PDF 首页/侧栏（预览加载失败自动回退到带路径链接的文件卡，不会白屏）。
  - 生成/设置 8 个：`image_generate`、`image_edit`、`audio_generate`、`audio_edit`、`video_generate`、`video_edit`、`image_settings`、`media_settings`。生成类行展开后按结果类型预览图像/视频/音频（受 `mediaPreview` 控制、`mediaAutoplay` 控制自动播放）；`needsSettings` 结果给出「去模型设置」入口；轮次末尾还提供生成结果预览（跟随同一组预览开关）。
- **设置**：
  - **侧栏独立「生成」设置组**：排在设置弹窗左侧栏「模型」之后，页内以「图像 | 音频 | 视频」分段切换；每类含当前模型（Auto/固定、供应商与模型下拉、状态点）、供应商管理（新增/编辑/删除、协议 Adapter、请求地址、模型列表、API Key 只写不回显）、模型卡（模型 ID、提示词设置，以及「单独设置格式」开关——默认继承供应商协议与地址，开启后可**按模型单独覆盖**协议 Adapter、请求 URL 与请求头 Headers；另有尺寸/质量/时长/音色等协议参数）、提示词（优化开关、预设库）与生成行为（输出上限、proactiveRead）。原生「模型」设置页底部有「媒体生成模型 →」入口。
  - **插件卡两组设置**：组合包详情页双标签（桥接设置 / OpenCode 会话头设置）与三行组件各自的「配置」卡（见[设置入口](#设置入口界面表单--配置文件)）；生成组件卡提供按三类的模型快速选择、快捷开关与「打开完整生成设置 →」。
- **实现说明**：客户端只接管自己的入口（输入框附件槽位 priority −10、`conversation.input.right` 的生成模型选择器座位、`tool.call.toolview` 中自家 14 个工具 key 的行、生成设置 section 与轮次末尾预览），不覆盖内置 `read_image` 或其他内核拥有的工具视图。内核补丁是独立的可选替代方案，仅用于内核级 `read` 行标题映射。

## 子代理会话（机制：路径提及 → 发送时自动内联）

子代理（subagent / 引导输入）会话同样渲染本插件的全套 UI：输入框右侧「生成模型」选择器及其面板/模型菜单、附件卡槽位、全文件选择器（`accept="*/*"`、内核禁用状态被清除）与拖放，以及全部 14 个工具调用行和轮次末尾预览。

> **重要：子代理协议不接受文件附件。** DSH Host 对子代理输入携带文件附件会以 `subagent/attachment-invalid` 拒绝，子代理没有文件上传通道；因此两者机制不同，但最终效果等价。

- **主会话**：选择/拖放/粘贴文件 → `conversation.createDrafts` → DSH `fileUpload` 上传并保存为原生附件；发送后桥接校验附件并内联为原生媒体块。
- **子代理会话**：选择或拖入本地媒体文件时，客户端**不调用上传**，而是把每个文件转为路径提及 `@"<绝对路径>"`（带引号，含空格的路径保持完整）追加到子代理输入框草稿，同时在草稿上方显示本地视觉附件卡（视频/图片显示本地缩略图，其余显示文件名；仅浏览器本地 object URL，不上传、不落盘），卡片固定标注「**发送时随消息内联**」。发送时 host 的 `autoScanUserPaths` 从用户消息中提取 `@"绝对路径"`（也识别 `file://`、引号、反引号、Markdown 链接与裸路径词元），按扩展名识别媒体并读取本地文件，在请求边界内联为原生媒体块。
- **子代理内键入/粘贴路径**：不触发“自动转附件卡”（该自动转卡在子代理内关闭，避免把 `@"路径"` 误当上传）；`@"绝对路径"` 原样保留在草稿里，发送时同样由 host 自动内联。发送后草稿清空，对应的本地视觉卡自动消失。
- **主会话回退**：主会话上传失败（`createDrafts` 抛错或 `addAttachments` 返回 false）时先释放草稿，再回退为同样的 `@"绝对路径"` 提及，由 host 在发送时内联。
- 限制与主会话一致：媒体类型需通过协议能力矩阵与模型门禁，并受大小、时长与总预算限制；不准入时路径文本原样保留，不发送媒体字节。

## 隐私与安全

- 零遥测、零分析上报、零远程配置、无运行时依赖、无安装期脚本（仅一个不会随安装执行的 `test` 脚本）。
- **桥接**：媒体字节只会发往 `targetHosts` 内上述端点族的 HTTPS 接口，且仅限准入模型并受大小、时长与总预算限制。标题生成、压缩等辅助调用以及文本中的 HTTP URL 永远不会被扫描用于上传本地文件。
- **媒体读取工具**：只在模型调用读取工具时才读取本地文件；回执在剥离内部标记后以干净信封呈现给模型。
- **媒体生成**：只有调用生成/编辑工具时才发起对外网络请求，目标是你自行配置的生成供应商端点，使用你自己的凭据；没有后台自动生成。生成文件保存在本地会话工作目录（或插件数据目录回退位置）。PDF 首页预览由本地 vendored PDF.js（`vendor/pdfjs/`，pdfjs-dist 6.3.289）经本地静态路由懒加载，不请求任何外部 CDN。
- **发送容错**：上游拒收原生媒体时，只向同一端点重发一次普通文件形态，不改变目标地址，也不新增任何接收方。
- **输入框与子代理**：主会话选择/拖放/粘贴文件走 DSH 原生上传；子代理协议不接受文件附件，客户端只把 `@"绝对路径"` 写入草稿并在本地显示视觉卡，不上传文件；发送时由 host 按 `autoScanUserPaths` 读取路径指向的本地媒体，仅在路由/模型准入时内联进请求。
- **凭据**：API key 存于 DSH 凭据库或 `~/.dsh/dsh-multimodal-support/` 下的本地配置，仅在调用你自行配置的生成供应商端点时使用，不写入仓库、不进日志，测试只用假凭据。本地 `GET /api/dsh-multimodal-support/config` 对浏览器只返回脱敏视图：图像供应商为 `hasKey` / `keySource`，音视频供应商为 `keyConfigured` 加逐项凭据布尔映射 `credentials`，绝不返回明文密钥；明文 key 在响应前已被移除。
- **本地路由**：生成子系统只注册 `/api/dsh-multimodal-support` 下的本地 `webServer` 路由（配置读写、签名预览文件、以及从 `vendor/pdfjs/` 只读提供 PDF.js 资源的静态前缀路由 `…/pdfjs/*`），全部要求 DSH 认证；配置读写另做同源/本机 Host 校验并拒绝跨站请求，预览文件通过按文件签发的 HMAC 令牌只读提供，PDF.js 静态路由只提供白名单内的 vendored 资源且禁止路径穿越。输入框媒体不新增上传端点、不保留单独暂存目录。
- **日志**：桥接只记录模型 ID 与附加的媒体块数量；上游拒收媒体触发普通文件回退时只记录固定文案（模型 ID、HTTP 状态/错误信号摘要、回退条目数）；生成子系统的配置/工具日志都是固定文案。绝不记录 API key、请求头、媒体字节或提示词文本。
- 完整数据流、凭据存储与发布前审计见 [PRIVACY.md](PRIVACY.md)。

## 开发与测试

```sh
npm install   # 只安装 devDependencies：@deepseek-ai/schemastery（用于 Config schema 测试）
npm test      # node --test
```

MIT License © 2026 ayst-z。媒体生成子系统为功能性重写，参考 dsh-mo-anything（MIT © 2026 CM-Silence），详见 [NOTICE.md](NOTICE.md)。