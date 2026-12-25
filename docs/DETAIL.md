# DSH Multimodal Support 详细技术说明（2.1.0）

本文面向插件维护者与进阶用户，说明 `dsh-multimodal-support` **2.1.0** 的内部架构、组件入口、配置与数据文件契约、模型门禁与协议转换、生成子系统调用管线、强制确认门禁（确认卡）、后台任务生命周期、计价与用量账本、账户余额轮询、HTTP 路由 API、自带运行时技能与测试覆盖。

- 面向普通用户的功能说明与快速上手见 [README.zh.md](README.zh.md)（英文版 [README.md](README.en.md)）。
- 隐私与数据流专项审查见 [PRIVACY.md](../PRIVACY.md)；第三方归属声明见 [NOTICE.md](../NOTICE.md)；许可证见 [LICENSE](../LICENSE)。
- 可选内核补丁的详细操作与回滚说明见 [kernel-patch/README.md](../kernel-patch/README.md)。

当前基线版本 **2.1.0**，对 2.0.0 向后兼容：2.1.0 新增的后台任务、确认门禁、MiMo TTS、计价/用量、余额轮询与自带技能均为增量能力；组件 bundle 仍为 `dsh-multimodal` / `dsh-opencode-session-header` / `dsh-multimodal-generation` 三行。

## 1. 组件与入口文件

### 1.1 三个组件行与清单声明

`cordis.patch.yml` 用一段 `insert` 插入三行默认配置（均为 `config: {}`）。三行入口与注入关系如下：

| 行 `id` | 行 `name`（包导出标识） | 宿主入口文件与导出 | `Config` schema | 行 `inject` | 主要职责 |
| --- | --- | --- | --- | --- | --- |
| `dsh-multimodal` | `dsh-multimodal-support`（裸包名） | `index.js` → `multimodal.js`（`apply` 调 `applyMultimodalBridge`） | `MultimodalConfig`（`config.js`，18 项 `.volatile()`） | `["attachments", "tools"]` | 媒体请求 fetch 桥、工作目录/`llm/stream` 包装、6 个媒体读取工具；`client.js` 经此行被 `dsh-client-modules` 挂载 |
| `dsh-opencode-session-header` | `dsh-multimodal-support/opencode-session-header` | `opencode-session-header.js` → `session.js`（`applySessionHeader`） | `SessionHeaderConfig`（6 项 `.volatile()`） | `[]` | `llm-pi-ai/request-headers` 钩子，按规则注入会话请求头 |
| `dsh-multimodal-generation` | `dsh-multimodal-support/generation` | `generation.js` → `host/generation.js`（`applyGeneration`） | 无 `configForms` schema（行配置仅传选项） | `["tools"]` | 8 个生成/设置工具、确认门禁与拒绝提示、路由、技能、提示词节 |

包 `exports`（`package.json`）开放 `.`、`./multimodal`、`./opencode-session-header`、`./generation`、`./media`、`./session`、`./client`、`./locale/*.json`、三个组件各自的 `locale/*.json` 与 `icon`。`multimodal.js` 同时导出了 `Config = MultimodalConfig` 与 `inject`；`index.js` 再导出 `applyGeneration`、`applyMultimodal`、`applySessionModule`、`applyGenerationModule`、`createWorkingDirectoryBridge` 以及 `media.js` 的全部导出（供测试与复用，不重复挂行）。

### 1.2 桥接组件（`multimodal.js` 与 `media.js`）

- **工作目录与调用上下文（`createWorkingDirectoryBridge(ctx)`）**：通过 `ctx.on("llm/stream", (options, next) => directories.wrap(options, next))` 跟踪当前 `llm` 调用的工作目录（`cwd`）、用途（`purpose`，区分主模型调用与标题/压缩等辅助调用）、当前模型声明模态与 provider/model 信息，供 fetch 桥做准入判断；若 `workingDirectory` 服务不可用则回退会话 `header.cwd` 或 `process.cwd()`。
- **请求桥挂载**：`mountFetchBridge(baseFetch => createNativeMediaFetch(baseFetch, readAttachment, { logger, readLocalMedia, resolveSettings, resolveCwd, resolvePurpose, resolveModalities, resolveProvider }))`，注册在 `ctx.effect(...)` 内，插件卸载时恢复原 fetch。
- **附件读取校验**：`createVerifiedMediaReader(join(dshHome, "attachments", "v1"))`（`dshHome = process.env.DSH_HOME || ~/.dsh`）负责核对 DSH 附件句柄指向的真实路径位于 `attachments/v1/files` 下、文件大小（字节数）与消息中的 SHA-256 前缀一致。
- **6 个媒体读取工具**：全部用 `ctx.effect(() => ctx.tools.register(tool), ...)` 注册，`timeoutMs: 30000`，`output` 为文本结果契约。`read_video` / `read_audio` / `read_pdf` / `view_video` / `listen_audio` 的参数 schema 为 `additionalProperties: false` 的单一字段（前四个正式名中除 `load_media` 外都是 `file_path`，别名是 `path`）；`load_media` 同时声明可选 `file_path` 与 `path`，`execute` 先按 `file_path || path` 取路径并按扩展名判 `kind` 后转 `runMediaTool`。
- **`runMediaTool` 流程**：检查 `enableBridge` → 解析参数路径 → 若 `routeOf(exec)` 能解析出当前路由则经 `ctx.get("llm").resolveModelInfo(provider, model, exec?.signal)` 取 `inputModalities` 并调用 `isMediaKindAllowed`（区分 `disabledModels` 拒绝与未声明模态拒绝文案）→ 解析绝对路径与扩展名匹配（`read_video` 拒绝非视频扩展名等）→ `readLocalMedia` 带 `maxBytesFor` 上限读取并校验 PDF `%PDF-` 魔数 → `durationVerdict` 检查音视频时长与 `allowUnknownDuration` → 拼装 `<path>` / `<type>` / `<content>` 信封 + 换行 + `[dsh-multimodal-support:media-tool]` 后跟 JSON `{ kind, path, name, bytes }` 的内部标记。

### 1.3 会话头组件（`opencode-session-header.js` 与 `session.js`）

`opencode-session-header.js` 的 `apply` 调用 `applySessionHeader(ctx, () => rawConfig, { resolveProtocol: request => resolvePiAiProtocol(ctx, request) })`。`session.js` 监听 `llm-pi-ai/request-headers`（中间件签名 `(request, headers, next)`）：在无 `sessionId` 时不处理；有 `sessionId` 时按当前生效规则（`rules` 非空用规则，否则用 5 个旧字段的 OR 语义）计算请求头并写入 `headers`，同时触发可选 `traceFile` 追加。协议解析回调 `resolvePiAiProtocol` 通过 Cordis loader / `llm` 路由档案尽力解析目标 pi-ai API 类型，供规则的 `protocols=` 条件匹配。

### 1.4 生成组件（`generation.js` 与 `host/generation.js`）

- **`generation.js` 入口**：`export const inject = ["tools"]`。`resolveGenerationOptions(rawConfig)` 兼容旧布局：若 `rawConfig.generation` 是对象则返回它，否则直接返回 `rawConfig`。`apply` 用 `try { return applyGeneration(...) } catch (error) { ctx.logger?.warn?.("dsh-multimodal-support: generation host disabled: " + 消息); return undefined }` 包裹——即使生成初始化整体异常也只记警告并禁用该行，不拖垮宿主 profile 加载。
- **`applyGeneration(ctx, options = {})` 装配顺序**：
  1. `store = options.store || createMediaConfigStore({ directory: options.directory, moDirectory: options.moDirectory, credentials: () => ctx.get?.("credentials"), log })`，并立即后台预热 `store.read().catch(() => {})`（触发首次 mo 迁移或 v1 升级，让提示词节尽早看到配置）。
  2. 构建 `settingsMemory`（`createSettingsMemory(ctx)`）、`authorizeOutput`（`createOutputAuthorization(ctx)`）、`signer`（`createPreviewSigner(store.directory)`）、`pricing`（`options.pricing || createPricingStore({ directory: store.directory, log })`）——注意 `pricing.json` 与 `usage.json` 默认与 `media.json` 同目录。
  3. `createGenerationTools(ctx, { store, settingsMemory, authorizeOutput, signer, options, pricing })` 返回 8 个工具定义；若 `ctx.tools.register` 存在，逐个注册：有 `ctx.effect` 时用 `ctx.effect(() => ctx.tools.register(tool), ...)`（随插件生命周期释放），否则把 `ctx.tools.register(tool)` 的 disposer 推入 `disposers`；注册成功的工具名记入 `Set` `registered`。单个工具注册失败仅记日志，其余工具继续注册。
  4. 若 `ctx.on` 存在：挂载 `tools/pre-execute` 确认门禁与 `tools/post-execute` 拒绝/超时提示（两者的注销函数都 push 进 `disposers`；挂载异常分别捕获记日志，不影响工具本身）。
  5. 通过 `mountOptionalService` 依次挂载 `skills`（自带技能）、`webServer`（生成路由与余额轮询器）、`systemPrompt`（`image-prompt` 节与 `dsh_multimodal_image_config` 变量）。
  6. 返回 `{ store, settingsMemory, authorizeOutput, signer, pricing, tools, registered, dispose }`。`dispose()` 反序执行 `disposers` 中的所有清理函数（捕获每个 disposer 的异常），最后调用 `pricing.dispose?.()`（当前 `pricing.dispose` 为空操作）。
- **`mountOptionalService(name, mount)` 的两条分支**（`host/generation.js` 327–338 行）：有 `ctx.inject` 时调用 `ctx.inject([name], target => mount(target) || (() => {}))`，挂载与释放都交由 Cordis 的可选依赖注入生命周期托管（`dispose` 不在本地 `disposers` 里重复 push，避免重复释放）；无 `ctx.inject` 时检查 `ctx[name]` 是否直接存在，存在则同步调用 `mount(ctx)` 并把返回的清理函数 push 进 `disposers`。全程 `try/catch` 包裹，失败只记 `<name> mount failed: ...`。

### 1.5 客户端 `client.js` 挂载地图

`client.js` 是单文件客户端插件（无 JSX 构建步骤，使用 `React.createElement` 别名 `h`），导出默认插件对象（外层 `inject: ["slots", "locale", "configForms"]`）并附带测试/复用用的辅助导出（如 `generationPicker` 下的选择器组件、`createStore` 等）。注册的 locale 命名空间有桥接 `MM_NS`、会话头 `SES_NS`、读取工具行 `TOOLVIEW_NS` 与生成 `GEN_NS`。核心槽位挂载：

| 槽位名 | `key` / `id` / 标识 | `order` / `priority` | 渲染组件与说明 |
| --- | --- | --- | --- |
| `conversation.input.attachments` | 组件 `ComposerMediaAttachments`（locale `conversation`） | `priority: -10` | 在官方槽位（`priority: 0`）之前接管附件区渲染图片/视频/音频/PDF 缩略图卡，支持全文件选择与拖放拦截、子代理路径提及视觉卡、主会话路径自动转卡；dispose 后官方槽位恢复 |
| `conversation.input.right` | `id: "mo-anything-model-seat"` | `order: 10`, `priority: -10` | `GenerationSeatGroup`：输入框右侧「生成模型」选择器入口与弹出面板；消费原生 `--dsh-composer-model-text-display` / `--dsh-composer-model-icon-display` 变量，输入框收窄时收缩为生成图标 |
| `plugins.bundle.config` | 组合包配置槽位 | 默认 | 组合包详情页双标签表单（`tabBridge` =「桥接设置 (dsh-multimodal)」、`tabSession` =「OpenCode 会话头设置」），表单模型通过 `ctx.configForms.get(...)` 创建并在组件卸载时 `dispose()` |
| `plugins.row.config` | 经 `configForms.whileServed(["dsh-multimodal"])` / `["dsh-opencode-session-header"]` 与生成行直接注册 | 默认 | 三行组件行各自的「配置」卡：桥接表单、会话头表单、生成快速设置卡 `GenerationRowCard` |
| `tool.call.toolview` | 6 个读取工具 key（locale `TOOLVIEW_NS`） | 默认 | `MediaToolRow`：读取工具调用行与展开媒体预览 |
| `tool.call.toolview` | 8 个生成/设置 key（`GEN_TOOL_KEYS`，locale `GEN_NS`） | 默认 | `GenerateToolRow`：注入 `genStore`、`openSettings`、`previewEnabled: mediaPreview`、`autoplay: mediaAutoplay` |
| `settings.section` 与 `settings.section.icon` | `id: "dsh-multimodal-generation"`（常量 `GEN_SETTINGS_SECTION_ID`） | `order: 30` | `GenerationSettingsPage` 与图标：设置侧栏独立「生成」分组页（位于原生「模型」之后） |
| `settings.models.footer` | `id: "dsh-multimodal-generation-footer"` | `order: 20` | `GenerationModelsFooterLink`：原生「模型」页底部「媒体生成模型 →」入口 |
| `conversation.chat.turnTail` | `id: "mo-anything-media-previews"` | `order: -10`, `priority: -10` | `GenerationTurnTail`：轮次末尾生成结果预览（id/priority 用于覆盖旧版 mo 预览占位），显式受 `mediaPreview` 开关控制 |

### 1.6 生成子系统源文件地图

| 文件 | 职责边界 |
| --- | --- |
| `host/generation.js` | 生成宿主总装配：工具注册、`tools/pre-execute` 确认门禁、`buildGenerationApproval` 双语详情构造、`tools/post-execute` 拒绝/超时提示、`skipModels` 匹配、技能/路由/提示词节挂载与统一 `dispose` |
| `host/tools.js` | 8 个工具实现（schema、description、output schema/render/`presentationMeta`）、settings 握手、模型与凭据预检、`startMediaBackground` 后台任务与同步回退、参考图下载与魔数校验、图像/音视频落盘、用量记录调用 |
| `host/config-store.js` | `media.json` v2 读写（`createMediaConfigStore`）、原子写与 stamp 缓存、v1 升级与 mo 只读导入触发、凭据引用生成与 `storeSecret`/`resolveSecret`/`resolveFullCredentials`、`publicView` 脱敏 |
| `host/v2-schema.js` | v2 常量（`KINDS`）与空配置构造、`normalizeProviderV2` / `normalizeModelEntry` / `normalizeV2Config` 规范化、明文密钥字段剔除表 `PLAIN_SECRET_FIELDS`、`migrateV1ToV2` / `moConfigsToV2`、`outputLimitForKind`、`imageDefaultsOf`、`defaultsForModel`、`buildEngineProvider`、`compatSections` |
| `host/media-state.js` | 音视频选择解析（`mediaSelectionFor` 含 `needsKey` 与必填额外凭据检查）、单模型详情与 Auto 参数计算（`mediaModelDetail`）、Auto 目录视图（`mediaCatalogView`）、`mergeCallOptions` 合并校验、`protocolOf` / `mediaPresetOf` |
| `host/settings-memory.js` | 会话级 settings 记忆：字段签名哈希、增量 delta 计算、turn/步数位置追踪、`unread`/`fresh`/`stale`/`refresh` 状态机与同一步 `stepReads` 防重入 |
| `host/output-auth.js` | 输出数量授权（`createOutputAuthorization`、`outputParameters` 三个参数 JSON Schema、`outputLimitDescription` 文案、批量确认码与重试槽位状态机） |
| `host/routes.js` | `/api/dsh-multimodal-support/*` 全部本地路由注册（`config`、`files`、`balance`、`pricing`、`usage`、`pdfjs`）与释放，创建并销毁余额轮询器 |
| `host/http-util.js` | `sendJson`、`assertLocalRequest`、`registerPrivateRoute`（owner/连接准入与 fail-closed）、`readBody`（8 MiB 上限）、`createPreviewSigner`（HMAC 签发/校验）、`rangeOf`（HTTP Range 解析） |
| `host/bridge-models.js` | 桥接组件私有路由 `GET /api/dsh-multimodal-support/bridge/models`：`normalizeDeclaredModalities`、`collectBridgeModels`（经公开 `llm.listProviders()` / `llm.listModels()` 读取模型与声明的输入模态，缺失时回退 `llm.resolveModelInfo`）、`registerBridgeModelRoutes`（本机请求校验与只读返回；插件处理器不直接调用 fetch，内部仅查询 DSH `llm` 服务，适配器缓存/发现行为同原生模型设置页） |
| `host/pricing.js` | `PRICE_UNITS`、`createPricingStore`（`pricing.json`/`usage.json` 读写、`estimate` 预估、`recordUsage` 记账、`usageSummary` 汇总） |
| `host/balance.js` | `BALANCE_ADAPTERS`、`createBalancePoller`（余额查询、TTL 缓存、定时刷新、并发去重、超时中止与白名单快照）、`formatBalanceMoney` |
| `host/pdfjs-static.js` | `/pdfjs` 前缀只读静态资源路由与 `isAllowedPdfjsAsset` 白名单校验 |
| `host/stable.js` | 稳定键序序列化 `stableStringify`（供 settings 签名与 `candidateRevision` 哈希） |
| `providers/image.js` 及 `providers/image/*` | 18 个图像协议适配器的目录与能力推导（`catalog.js`、`adapters.js`）、字段与尺寸/质量规则（`fields.js`、`rules.js`）、HTTP 传输与执行（`http.js`、`transport.js`、`executeImageApi`）、返回图像解码（`outputs.js`） |
| `providers/media.js` 及 `providers/media/*` | 音视频统一入口 `generateMedia` / `validateMediaPrompt`；`engine.js` 协议流程与音频类型分流、`generators.js` 51 个 `GENERATORS` 请求构造器与 `MIMO_TTS_INSTRUCTIONS`、`registry.js` `GENERATOR_META` 注册表、`constants.js` 路径常量、`transport.js` HTTP 传输与密钥脱敏、`outputs.js` 响应格式解码（base64/hex/url 等）、`template.js` / `files.js` / `signers.js` / `special-outputs.js` / `errors.js` 辅助模块 |
| `providers/media-presets.js` | `MEDIA_PRESETS`（51 个协议条目的事实参数规格、模型目录与匹配权重、`modelOptionOverrides`、`audioTypes`）、`AUDIO_GENERATORS` 映射、`MEDIA_OUTPUT_LIMITS` 与各参考素材上限常量、`mediaOptionSpec` / `mediaOptions` / `validMediaOption` 校验 |
| `prompts/profiles.js` | 图像提示词方言档案（9 个模型族 + `generic` 回退）、生成/编辑公式、系统提示节文本生成、`settingsPayload` / `settingsForModel`；2.1.0 的 `GENERATION_APPROVAL_RULE_TEXT`、`GENERATION_REJECTION_CARD_HINT`、`GENERATION_TIMEOUT_CARD_HINT` 与 `GENERATION_INVOCATION_SKILL` 四个常量 |
| `prompts/media-profiles.js` | 音视频 `promptGuide` 生成（`mediaPromptProfile`）：speech/music/sound-effects/video 基础指引与厂商特注，含 MiMo 专属 `mimoSpeechProfile`（普通/唱歌/克隆/音色设计提示词规则） |
| `prompts/presets.js` | 提示词预设库规范化与内置示例、`promptTemplate` / `selectedPromptPreset` / `renderPresetPrompt` / `promptOptimizationEnabled` |

## 2. 配置与数据文件

### 2.1 目录解析与文件布局

- **插件数据目录 `store.directory`**：构造选项 `options.directory`（`generation.js` 行配置或测试传入）→ 环境变量 `DSH_MULTIMODAL_SUPPORT_HOME` → 默认 `path.join(os.homedir(), ".dsh", "dsh-multimodal-support")`（`defaultOwnDirectory()`）。`media.json` 路径也可由 `options.configFile` 单独覆盖（默认 `path.join(directory, "media.json")`）。
- **旧 mo 导入目录 `moDirectory`**：`options.moDirectory` → 环境变量 `DSH_HOME` → 默认 `os.homedir()/.dsh`（`defaultMoHome()`），旧配置文件为 `mo-image/config.json` 与 `mo-anything/config.json`（在其下拼接子目录名）。
- **文件清单与权限**：`media.json`（JSON UTF-8 带末尾换行，`JSON.stringify(config, null, 2) + "\n"` 格式）、`pricing.json`（`JSON.stringify(..., null, 2)`）、`usage.json`（同左）、`.preview-key`（32 字节原始二进制随机数，创建时 `{ mode: 0o600 }`，已存在则原样读入；若读取或创建失败如权限受限，进程内退化为一次随机生成的密钥，重启后旧签名失效）。

### 2.2 `media.json` v2 契约与迁移

- **空配置（`createEmptyConfig`）**：`{ version: 2, providers: [], active: { image: { providerId: "", modelId: "" }, audio: ..., video: ... }, behavior: { outputLimit: true, proactiveRead: false, promptPresets: { image: [], audio: [], video: [] }, imageDefaults: defaultImageDefaults(promptPresets) } }`。`defaultImageDefaults` 含 `quality: "high"`、`auto: true`、`width: 1024`、`height: 1024`、`promptOptimization: true`、`outputLimit: true`、`proactiveRead: false` 与 `promptPresets`。
- **`normalizeV2Config` 规范化细节**：
  - 先 `normalizeV2Config` 读取 `behavior`（记作 `b`）：若 `b.promptPresets` 是对象则采用，否则回退 `b.imageDefaults?.promptPresets` 或默认空库；合并 `imageDefaults`（并强制其 `promptPresets` 指向统一库）。
  - `outputLimit = b.outputLimit !== false`；`outputLimits` 先全置为该 `outputLimit`，再用 `b.outputLimits` 中各 `kind` 的布尔值逐项覆盖（因此配置可以同时拥有全局默认 `outputLimit` 和每类开关 `outputLimits`）。
  - `proactiveRead = b.proactiveRead === true`；`behaviorClean` 先把 `b` 上所有键浅拷贝进来，再用规范值覆盖上述标准键——**所以 `confirmation` 以及未来未知扩展键都会保留**。`imageDefaultsOf(config)` 返回图像 defaults 时，强制 `outputLimit: b.outputLimit !== false` 与 `proactiveRead: b.proactiveRead === true`（保证全局一致）。
- **`active` 规范化**：`active[kind]` 只保留字符串化的 `providerId` 与 `modelId`（`a.modelId ?? a.model`，兼容模型键名）；规范化输出中不含多余键。
- **v1 识别与自动升级（`config-store.js`）**：`normalizeConfig(raw)` 先判 `isV1Document`（非数组对象、`version !== 2` 且含 `image`/`audio`/`video` 节对象），或者 `version !== 2` 且 `providers` 为数组、`active` 为带 `providerId` 的旧单节结构（视作 v1 image 节）。`readInternal` 读到 `version !== 2` 的磁盘文件时调用 `normalizeConfig` 升级并通过 `writeAtomic` **立即原子写回 v2**，`revision++` 并记日志 `upgraded existing v1 media.json to config contract v2`。`readSync` 同步读取时也走 `normalizeConfig`，但不主动写盘。
- **`migrateV1ToV2` 映射规则**：把 `image` / `audio` / `video` 三节里的供应商按 `id` 合并进统一 `providers` 数组（`byId` Map 去重，首次出现时写入 `keyRef: sp.keyRef || sp.apiKeyEnv`、`apiKeyEnv`、`extraRef` 等到 `credentials`），每个模型 ID 转为带 `kind` 的模型条目（附 `modelOptions[mid]` 中的参数覆盖、`names[mid]` 显示名与 `promptPresetId`/`promptOptimization`），模型条目按 `kind + id` 判重。`active.<kind>` 取各节 `active.providerId` 与 `active.model`；`behavior.outputLimits` 分别取三类原 `outputLimit`，`outputLimit` 取三者与。随后交给 `normalizeV2Config` 规范化。
- **内存兼容视图 `compatSections`**：工具层（`imageView`、`mediaSelectionFor` 等）不直接遍历 v2 `providers`，而是调 `compatSections(config)` 得到 `{ image: { providers: [engineProvider...], active: { providerId, model }, defaults }, audio: {..., outputLimit}, video: ... }` 视图（其中 `engine` provider 由 `buildEngineProvider` 从 v2 供应商过滤出当前 `kind` 的模型并展开 `modelOptions`/`modelProfiles`/`names`）。该视图用 `WeakMap` 按规范化后的 v2 配置对象缓存，**从不写盘**。注意过滤条件：`!eng.models.length && a.providerId !== p.id` 的供应商不会出现在该类型的 `providers` 列表里（即没有此类型模型的供应商只在其恰好是激活供应商时才保留在候选列表）。
- **缓存与并发序列化**：`cache = { stamp, config }`，`stamp` 为 `stat` 的 `dev:ino:size:mtimeNs:ctimeNs` 拼接字符串。`read()` 与 `saveSections` 全部经 `serialize`（链式 Promise `queue`）串行执行；`saveSections` 执行顺序为 `readInternal()`（合并基线）→ 处理 `providers`（逐个 `sanitizeDraftProvider`）/ `active`（按类型浅合并 `{...current, ...patch.active[kind]}`）/ `behavior`（浅合并，特殊处理 `imageDefaults` 与 `outputLimit`→`outputLimits` 联动）→ `normalizeV2Config` → `writeAtomic` → `remember`（刷新缓存 stamp）→ `revision++` → 返回 `publicView(cfg)`。
- **`saveSections` 允许字段**：忽略补丁里的 `version`，非 `version` 键必须全部属于集合 `{"providers", "active", "behavior"}`，否则抛 `status: 400` 的 `Unsupported v2 config field: <key>`；键集为空（例如只传 `{ version: 2 }`）抛 400 `Expected a v2 config patch (providers, active, or behavior).`。`active` 的子对象必须为非数组对象，非 `KINDS` 内的类型键不会写入 `nextActive`（循环只遍历 `KINDS`）。`saveV2(input)` 兼容传入 `{ config: {...} }` 包裹（当 `input.version` 为 `undefined` 且无 `providers`/`active`/`behavior` 时取 `input.config`）以及 `{ section, config }` 形式。

### 2.3 凭据引用与解析细节（`config-store.js`）

- **引用名清洗（`normalizeCredentialsRefs`）**：只接受 `keyRef`、`extraRef`、`secretIdRef`、`secretKeyRef`、`apiKeyEnv` 五个键的非空 trim 字符串。`normalizeProviderV2` 会把供应商顶层的 `keyRef` / `extraRef` / `secretIdRef` / `secretKeyRef` / `apiKeyEnv`（若 `credentials` 中缺省）并入 `credentials` 再规范化，同时从供应商对象删除 `models`、`credentials`（重建后的除外）和明文密钥字段。
- **草稿写入（`sanitizeDraftProvider`）**：对提交的草稿按优先级挑选已有或新的引用名（`credentials[name]` → 顶层兼容键 → 旧配置的引用名）。提取 `incomingKey`（`draft.apiKey` → `credentials.apiKey` → `draft.key`）与 `secretId`、`secretKey`：若提供新明文则确定对应 `ref`（缺省生成 `DSH_MM_<refSlug(id)>_API_KEY`、`..._SECRET_ID`、`..._SECRET_KEY`，`refSlug` 将 id 大写并把非 `A-Z0-9` 段替换为 `_` 去首尾下划线，空则 `PROVIDER`）并调用 `storeSecret`。若提供 `extraCredentials` 或 `credentials.extraFields` 对象，则先读出 `extraRef` 现有 JSON（解析失败按 `{}`），合并非空字符串值（`null` 或空串删除该键）后写回 `extraRef`（缺省分配 `DSH_MM_<ID>_EXTRA`）。最后从草稿删除所有明文字段与顶层 ref 字段，写入规范化 `draft.credentials` 后交 `normalizeProviderV2`。
- **`storeSecret` 与 `resolveSecret`**：`storeSecret` 有 `service.set` 时调用 `await service.set(ref, value)` 并同步更新 `memorySecrets`（进程内 Map）；无 `set` 时仅写 `memorySecrets`（代码注释明确「绝不写入 media.json」）。`resolveSecret` 顺序：`service.resolve(ref)` 的 `hit.value`（非空字符串）→ `memorySecrets.get(ref)` → `process.env[ref]`。`refConfigured` 先查 `service.describe(ref)` 的 `info.configured`，再查内存 Map、`process.env[ref]` 或 `resolveSecret`。
- **`resolveFullCredentials(provider)` 输出**：合成 `apiKey`（`keyRef` → `apiKeyEnv` → 遗留 `provider.key` → `finalSecretKey` 依次回退）、`secretId`（`secretIdRef` → 旧 `provider.secretId` → `extraRef` JSON 里的 `secretId`/`SecretId`）、`secretKey`（`secretKeyRef` → `extraRef` 中 secretKey → `apiKey`），以及供请求头/签名使用的 `credentials` 对象（`extraRef` 键值合并 + 补齐 `secretId`/`SecretId` 与 `secretKey`/`SecretKey` 双写别名）。`resolveImageCredential` 与 `resolveMediaCredential` 都返回 `{ apiKey, credentials }`。
- **`publicView(config)` 输出结构**：返回 `{ version: 2, providers: [...], active: 深拷贝, behavior: 深拷贝 }`。每个 provider 是 `normalizeProviderV2` 结果加：
  - `credentials`: 保留 5 个引用名字符串 + 6 个布尔字段：`hasKey`、`keyConfigured`（等于 `keySet || extraHasKey || skSet` 的布尔结果）、`secretId`（布尔：引用或 `extraRef` JSON 里配置了 secretId）、`secretKey`（布尔）、`hasSecretId`、`hasSecretKey`（与对应布尔同值）。
  - 顶层 `hasKey`、`keyConfigured`、`hasSecretId`、`hasSecretKey` 四个布尔镜像。用于前端 `ProviderCard` 凭证点与状态灯，不含任何密钥值。

### 2.4 从 mo 一次性导入（`tryMigrate`）

仅在 `tryMigrate` 中执行，发生在每次 `readInternal` 开头（文件写入后存在合法 `media.json` 就直接返回 false）：先 `stat` 自有 `media.json`，若大小 `> 0n` 则读文本并用 `isBlankDocument` 判断——文本 trim 后为空返回 `true`，否则 `JSON.parse` 成功且为无键非数组对象返回 `true`，解析异常返回 `false`；文件不存在（`ENOENT`）视为可导入。随后并行 `readJsonIfPresent` 读取 `<moDirectory>/mo-image/config.json` 与 `<moDirectory>/mo-anything/config.json`（`ENOENT` 或 `SyntaxError` 返回 `undefined`，其他 IO 错误抛出）。两个源都为 `undefined` 时不导入。否则 `moConfigsToV2(moImage, moMedia)`（内部构造 v1 三段再 `migrateV1ToV2`，`moMedia.defaults` 若非空合入图像 defaults）得到 v2，`writeAtomic` 落盘并 `remember` 缓存，`revision++` 并记日志 `migrated mo image/audio/video configs directly into v2 media.json (read-only source)`。mo 源文件从头到尾只读。

## 3. 模型门禁与协议矩阵

### 3.1 模型门禁判定链

请求桥在改写前同时满足以下条件（全部不满足则原样转发 `baseFetch`）：

1. `settings.enableBridge === true`；请求方法为 `POST`，URL 协议为 `https:`，主机名在 `settings.targetHosts` 中（字符串精确匹配 hostname）。
2. URL 路径匹配四族后缀之一（OpenCode Go 等网关只要 URL 以这些后缀结尾即可识别）。
3. `purpose` 为空（`resolvePurpose` 判定非主模型用途如标题生成/摘要压缩时直接跳过）；`purpose` 由工作目录桥在 `llm/stream` 调用上下文中跟踪。
4. 媒体类型的三重门禁：协议矩阵支持 `kind` ∧（`inputModalities` 包含该模态 ∨ `modelOverrides` 匹配）∧ 不在 `disabledModels` 中。
5. 媒体来源开关开启：用户文本路径扫描受 `autoScanUserPaths` 控制；DSH 附件句柄转换受 `attachUserAttachments` 控制；工具结果附加受 `attachToolResults` 控制；历史轮次包含受 `includeHistory` 控制。
6. 文件体积（`maxVideoSizeMiB`/`maxAudioSizeMiB`/`maxPdfSizeMiB`）、时长（`maxVideoDurationSeconds`/`maxAudioDurationSeconds` 与 `allowUnknownDuration`）以及单次请求原始媒体总字节预算（`maxTotalMediaSizeMiB`）检查通过。

工具侧调用媒体读取工具时检查 `enableBridge` 与模型门禁（第 4 步的模型部分）及大小/时长限制，但协议矩阵延迟到下一次请求转换时才检查——因此 `read_audio` 的结果在非音频协议上不会变成原生音频块。

### 3.2 `modelOverrides` 与 `disabledModels` 的精确校验

`config.js` 中 `modelOverrides` 用 `z.transform(z.array(z.string()), validateModelOverrides, true)` 实现（自包含函数源码，以便 schemastery 序列化后由设置服务重建）。逐条规则：

- 必须是字符串数组；元素 trim 后非空；第一个 `:` 的位置 `colon > 0`（找不到或开头是冒号报错）。
- `target` trim 后非空，且 `/[\s,;]/` 不匹配（不含空白、逗号、分号）；若含 `/`，斜杠位置起向后不能再有第二个 `/`（最多一个斜杠），且斜杠两侧 trim 后均非空（即严格 `provider/model` 形态）。
- 冒号右侧按 `,` 切分并 trim，得到的列表必须非空且每项都在 `{ video, audio, pdf }` 内；`new Set(kinds).size !== kinds.length`（同一行重复模态，如 `video,video`）拒绝。
- 目标唯一性：`key = target.toLowerCase()` 记入 `seen` Set，重复（忽略大小写）拒绝保存，报错 `duplicate model target "<target>"`。正因如此，同一目标不能写两行不同模态——不同模态的并集由「裸模型目标 + 带 provider 目标」等不同目标命中产生。
- `disabledModels` schema 为 `z.array(z.string()).default([]).volatile()`，判定时不区分大小写匹配 `model` 或 `provider/model`，同时阻断桥接与工具（工具抛 `Model <id> is listed in disabledModels...`）。

### 3.2.1 桥接插件自带的模型行内输入类型复选框

为满足「输入类型界面由桥接插件提供、不改 DSH 内核」的要求，插件客户端在每个模型展开后的原生「输入类型」行内注入 音频 / 视频 / PDF 复选框（不再注册底部面板）：

- **宿主路由（`host/bridge-models.js`）**：`multimodal.js` 的 `apply` 通过可选 `ctx.inject(['webServer'], ...)` 调用 `registerBridgeModelRoutes(target, { getLlm })`；路由为 `kind: "exact"`、`path: "/api/dsh-multimodal-support/bridge/models"`、`auth: "required"`，经 `registerPrivateRoute` 注册；仅接受 `GET`（其余 405），`assertLocalRequest` 用读模式校验。`collectBridgeModels(llm)` 调用 `llm.listProviders()` 后并发 `llm.listModels(providerId)`；某供应商抛错只记 `warnings` 并跳过，不使整表失败。模型行 `{ provider, providerName, id, name, declared }`，`declared` 由 `normalizeDeclaredModalities` 过滤为 `text/image/audio/video/pdf` 的唯一集合；若 `listModels` 条目无非数组 `inputModalities` 则回退 `llm.resolveModelInfo(provider, id)`。响应 `{ ok: true, models, unavailable }`，不含凭据、baseURL 或 headers。
- **行内注入**：`installBridgeInputTypeInjector` 用 `MutationObserver` 与 store/scope 订阅同步；`findBridgeInputFields` 定位原生 `fieldset[class*="modelInputTypes"]`（回退按 legend 文本），`readBridgeInputRowContext` 沿 React fiber 读取 `model.id`、`provider` 与声明模态；克隆原生 `Checkbox` 的 `<label>` 并在 `choices` 容器追加 `音频/视频/PDF`，原生 文本/图片 控件不动。`settings.models.footer` 仅保留生成入口链接（`dsh-multimodal-generation-footer`）。
- **状态与写回**：勾选 = `declared` ∨ `bridgeOverrideKindsFor(...)`；原生声明 / `disabledModels` / 无效草稿禁用。由于客户端 `SettingsFormModel` 对该插件配置的 `decode` 可能失败而长期停在 `loading`（`value` 为 undefined），注入器通过 `ctx.configForms.describe()` 的原始命名空间视图读取 `value/user/revision`，并通过 `scope.mutate` 直接写回 `modelOverrides`（`set` / 清空时 `unset`），无需草稿操作条。`modelOverridesWithToggle` 规则：裸条目展开为各已知 provider、兄弟行保留、其它行原样、kinds 顺序 `video,audio,pdf`。
- **测试导出**：`bridgeInternals` 导出 `parseBridgeOverridesDraft`、`bridgeOverrideKindsFor`、`modelOverridesWithToggle`、`bridgeModelDisabled`、`readBridgeInputRowContext`、`findBridgeInputFields`、`installBridgeInputTypeInjector`。

### 3.2.2 原生上传前视频压缩（仅在显式大小上限时）

- 默认 `maxVideoSizeMiB` / `maxTotalMediaSizeMiB` 均为 `0`（不限），只保留 `maxVideoDurationSeconds=600` 等时长限制；因此 4K 手机视频等大文件默认直接原生上传，桥接按 `[File ... sha256]` 句柄读取并内联。
- 若用户显式设置了有限大小上限，客户端 `prepareBridgeUploadFiles` 在上传前调用宿主私有路由 `GET /api/dsh-multimodal-support/bridge/media-limits` 读取当前上限；对超过上限的视频 `POST /api/dsh-multimodal-support/bridge/compress-video`（JSON `{ path, maxBytes? }`，owner 鉴权 + `assertLocalRequest`），宿主用本机 `ffmpeg`/`ffprobe` 在 `~/.dsh/dsh-multimodal-support/tmp` 临时目录转码为 ≤ 上限的 1080p H.264/AAC MP4（按目标字节与时长计算码率，失败自动降低码率重试），返回压缩后的字节；客户端用压缩后的 `File` 走原有 `conversation.createDrafts` + `inputActions.addAttachments` 原生上传，不再回退路径提及。压缩期间输入框附件区显示「正在压缩视频…」卡片；压缩失败则仍原生上传原文件。
- 宿主纯函数 `bridgeMediaLimits` / `targetVideoBytes` / `planVideoCompression` / `buildVideoCompressArgs` 与路由在 `test/bridge-video.test.js` 覆盖。
- **模型可见的调用标准提示**：当上传句柄或本地路径媒体因文件格式不支持（如 `.webm`）、单文件体积超限、时长超限或单次请求总预算不足、附件读取/内容校验失败而未被内联时，`scanTextMedia` 向该用户消息追加 `[Media attachment "<name>" was not attached as native <kind> input: <reason>. Media call standard for <kind> input — file formats: ...; maximum duration: ...; maximum size: ... per file; combined media budget per request: ...]`，保留原始文件句柄并让模型据此告知用户；`read_video`/`read_audio`/`read_pdf`/`load_media` 工具失败时的错误消息也附带同样的格式/时长/体积标准。

### 3.3 协议分派、内容块与标记剥离

| 协议族（识别后缀） | 准入矩阵（video / audio / pdf） | 原生内容块形状 |
| --- | --- | --- |
| OpenAI Chat Completions（`/chat/completions`） | ✓ / ✓ / ✓ | `video_url`（`data:<mime>;base64,…`）、`input_audio`（`{ input_audio: { data, format } }` 形式）、`file`（`file: { filename, file_data: "data:…" }`） |
| OpenAI Responses（`/responses`） | ✓ / ✓ / ✓ | `input_video`、`input_audio`（`audio_url` data URL）、`input_file`（`file_data` data URL） |
| Anthropic Messages（`/messages`） | ✓ / **✗** / ✓ | `type: "video"`（`source: { type: "base64", media_type, data }`）、音频不发出、`type: "document"`（PDF base64 `source`） |
| Google generateContent（`:generateContent`、`:streamGenerateContent`） | ✓ / ✓ / ✓ | `inlineData`（`mimeType` + `data` base64） |

- **扫描位置与结构保持**：用户消息文本扫描本地路径（`file://` 或绝对路径词元；普通 `http://` / `https://` URL 被路径候选解析拒绝，防止把网页链接当本地文件读）；Anthropic `tool_result` 块、Responses `function_call_output` 项与 Google `functionResponse` part 在 `attachToolResults` 开启时扫描工具标记并抽取对应媒体；找不到对应 kind 或协议不支持时按相邻/后续消息位置放置（例如 Anthropic `tool_result` 中不支持内嵌的媒体块转为紧邻的后续 `user` 消息内容，保证消息交替结构合法）。
- **内部标记处理**：`[dsh-multimodal-support:media-tool]` 标记后随 JSON `{ kind, path, name, bytes }`；桥接在生成请求载荷前遍历消息部件剥离该标记行（`stripToolMarker`），保留干净 `<path>/<type>/<content>` 文本信封；标记绑定的 `kind` 必须与即将生成的媒体块类型一致，并在转换时再次核对协议矩阵，杜绝跨类型注入。
- **`injectGuidance`**：改写成功时在系统提示（各协议对应 system 字段）追加原生感知说明文本（告知模型下方以原生方式附加了哪些媒体文件），回退时改写对应说明句（见下节）。

### 3.4 发送容错（普通文件重发）的精确条件

- **触发码**：`400`、`413`、`415`、`422`；或 `5xx` 且 `response.clone()` 正文（文本转小写）命中固定媒体信号子串/正则集（`invalid_request_error`、`invalid request`、`file too large`、`payload too large`、`entity too large`、`request too large`、`unsupported media type`、`unsupported content type`、`unsupported file type`、音频/视频/媒体格式不支持、文件格式不支持或无效、文件/媒体过大等）。读取 `5xx` 体只读克隆体，原始 `Response` 保持未消费，便于回退失败时原样返回。
- **不重试状态**：`401`、`403`、`404`、`429` 与其他未命中媒体信号的 `4xx` 原样返回。
- **替换范围**：桥接在转换时记录「本次插入的原生媒体块位置与来源」；回退构造新请求体时只替换本次桥接插入且普通文件表示不同的部分（Chat `file` 块、Responses `input_file`、Anthropic `document` base64；Google `inlineData` 与已是普通文件形态的 PDF 块不动）。同步把这些媒体对应的原生感知提示替换为 regular file 表述。
- **单次与原子语义**：只有替换集合非空才重发一次（同一 URL、同一 headers）；若回退 fetch 抛错或回退响应非成功（`ok === false`），取消回退响应体（`cancel().catch`）并返回**第一次的原始响应对象**。日志固定包含模型 ID、状态码/信号摘要与回退条目数，不含正文。

## 4. 生成子系统架构与关键子模块

### 4.1 分层数据流

```text
模型工具调用（ctx.tools）                    浏览器 UI（client.js）
        │                                        │  fetch (同源凭据)
        ▼                                        ▼
tools/pre-execute 中间件（host/generation.js）  webServer 私有路由（host/routes.js）
  ├─ 无 preferences（hasPreferences=false）: 直接 allow（握手不弹卡）
  ├─ 非6工具: next()                            ├─ /config ──► config-store（media.json + credentials）
  ├─ next() 非 allow: 原样返回                  ├─ /pricing ─► pricing store（pricing.json / usage.json）
  ├─ skipModels 命中: allow                     ├─ /usage ───► pricing.usageSummary()
  └─ userQuestions approval 卡 / 回退 ask       ├─ /balance ─► balance poller ─► 3 个固定官方余额 HTTPS API
        │ 允许                                 ├─ /files/<t> ─► HMAC 验证 + 只读流式回传生成文件
        ▼                                      └─ /pdfjs/* ───► vendor/pdfjs 白名单只读静态资源
工具 execute（host/tools.js）
  ├─ settings 握手（settings-memory）──► needsSettings（同步返回，不建 job）
  ├─ output-auth 数量授权 ──► batch_confirmation 警告（同步返回）/ submit 包装
  ├─ 模型/prompt/凭据/options 预检（失败抛错，不建 job）
  └─ startMediaBackground ──► jobs.start(kind="media-generation")
          ├─ 成功受理：立即返回 { status:"running", jobId, ... }
          │        后台 work：参考素材下载 → 上游 API（图像 providers/image.js 18 adapter；音视频 providers/media.js → 51 GENERATORS）
          │                 → 原子落盘 → attach(proactiveRead) → recordUsage 记账 → formatResult 文本完成通知
          └─ 返回 null（无 jobs / 无 owner / start 抛错或无 id）：同步执行同一 work 并返回完整 path 结果
        │（工具错误返回时）
        ▼
tools/post-execute：拒绝/超时错误追加 ask_user_question 选项卡引导文本（受 hintAfterReject 与幂等控制）
```

### 4.2 `host/tools.js` 调用管线与去重

- **工具内调用去重注册表（`createCallRegistry`）**：`calls.run(key, fingerprint, fn)` 用 `invocationKey(exec, toolName)` 作为 `key`——格式为 `<toolName>:<sessionId>:<callId>`（要求 `exec.callId` 非空且存在 `exec.agent.session`，否则 `key` 为空串不去重直接执行）。`fingerprint` 为 `JSON.stringify(args || {})`。若 Map 中已有相同 `key` **且相同 `fingerprint`** 的记录，直接复用其 `promise`（防止宿主对同一 `callId` 重入执行导致上游被调两次）；若 `callId` 相同但参数不同则视为新调用（覆盖 Map 条目）。Map 超过 256 条时按插入顺序淘汰最旧条目。
- **图像模型选择与 `pickImage`**：
  - 从 `compatSections(config).image` 取 `providers` 和 `active`；未配置供应商、无 `active.providerId`、找不到该供应商或无 `active.model` 分别抛对应中文错误。
  - 若传了 `args.provider` 且既不等于 `provider.id` 也不等于 `provider.name`，抛 `image_settings_mismatch`（code 同为 `image_settings_mismatch`）错误提示提供商由用户固定。
  - `active.model === "auto"` 时：若 `requestedModel` 非空必须在 `models` 内；`image_edit` 时模型为 `requestedModel || editCapable[0]`（必须是 `editModels` 之一，否则报「不支持图生图 / 请核对 editModelIndexes」或「当前提供商没有支持图生图的模型」）；`image_generate` 时 `models` 为空报错，未传 `requestedModel` 报 `Auto 模式下必须由你选一个模型`。
  - 固定模型时 `requestedModel` 非空且不等于 `activeModel` 报 `模型只能由用户切换，固定时省略 model`。最终 `model` 必须在 `provider.models` 目录中，且 `image_edit` 额外检查 `caps.canEdit`。经 `resolveModelProfileProvider` 合并模型级覆盖后的 `resolvedProvider` 必须有 `baseUrl` 与有效 `adapter`（非空且非 `"auto"`）。
- **图像参数与预设处理**：先 `imageHandoff`（settings 握手）→ `authorizeOutput("image", args, exec, defaults.outputLimit !== false)`（若返回 `warning` 直接返回警告对象）→ `pickImage` → `defaultsForModel` 合并模型级默认 → `selectedPromptPreset` 与 `renderPresetPrompt` 生成最终 `prompt`（预设含 `{prompt}` 而结果为空抛错；无预设且 `prompt` trim 后为空也抛 `prompt 不能为空`）。预设激活时 `negativePrompt` 强制为 `""`，否则取 `args.negative_prompt`。`quality` 只在非固定（`quality !== "auto"` 为固定）且非 `"auto"` 传入时接受，且须在 `caps.qualityOptions` 内（若有选项表）；`size` 在 `mDefaults.auto === false` 时固定取 `preset` 或 `width + "x" + height`，否则取 `args.size` 或 `undefined`。
- **图像 API Key 预检**：`store.resolveImageCredential(rawProvider)` 解析 `apiKey`；若为空且 `!provider.optionalKey && provider.auth?.mode !== "none"` 则抛错（在 `jobs.start` 之前，因此同步拒绝且不建任务）。
- **音视频选择与 `audioType` / 提示词校验**：`mediaSelectionFor`（`host/media-state.js`）计算 `activeModel`、`provider`（经 `buildEngineProvider` 构造）、`outputLimit`（`outputLimitForKind(config.behavior, kind)`）、`apiKey` 与 `credentials`（`resolveMediaCredential`），并预计算 `issue`（无激活供应商、缺 API Key 且 `needsKey`（`!preset.optionalKey && (provider.auth?.mode !== "none" || preset.keyRequired)`）、或固定模型下缺少预设声明的必填 `credentials` 项）。`detail = mediaModelDetail(selection, model, imageDefaults)` 进一步解析 `audioType`（`mediaAudioType`）、`optionSpec`（`mediaOptionSpec` 叠加 `optionMappings` 映射规格）、`canonicalModel` 与 `generatorId`（`mediaGeneratorId(protocolId, audioType)`），生成 `promptGuide`（有预设时用 `presetPromptGuide`，否则 `mediaPromptProfile`）并做 `validateMediaPrompt(prompt, generatorId, canonicalModel)` 校验。
- **音视频参考参数的工具层拦截**：非编辑工具（`audio_generate`/`video_generate`）若传入 `audios`、`images`/`videos` 或 `image_mode` 立即抛「带参考素材请使用 `audio_edit` / `video_edit`」；`video_edit` 要求 `images` 或 `videos` 至少传一个；`audio_edit` 要求 `audios` 存在且不允许视觉参考参数（`anyOf`/`required` 与手写检查双重保障）。`audio_edit` 的每个 `audios` 元素必须长度 ≤8192 且匹配 `^https?://`；视频 `images` 元素须为本地绝对路径或 HTTP(S) URL（数量 ≤ `maxImg = VIDEO_IMAGE_MAX_COUNT || 16` 即 30，实际加载由 `loadImageReferences` 限 16 张）；`videos` 元素非空且长度 ≤8192。

### 4.3 settings 记忆（`host/settings-memory.js`）

- **哈希与签名**：`digest(v)` 为 `sha256(stableStringify(v))` 的完整十六进制（64 字符）。`settingsSnapshot(payload, transform)` 对 `visible = transform(payload)` 的每个非 `undefined` 字段计算 `digest(value)` 存入 `fields` Map，再对按字段名排序后的 `[ [key, digest], ... ]` 列表计算 `digest` 作为整体 `signature`（因此字段顺序不影响 `signature`，单字段变化只影响对应 `fields` 项）。
- **会话记忆结构（`WeakMap` 键为 `session`）**：每个会话存 `{ uses, preservedEdits, settings: Map(scope → 快照), candidates: Map(candidateKey → 快照) }`。主配置作用域键为 `scope`（图像为 `""`，音视频为 `"audio"` 或 `"video"`）；候选模型快照（传 `model` 查询）另存于 `candidates`（键 `JSON.stringify([scope, provider, model])`），容量上限 `MAX_CANDIDATES = 512`（超出按插入顺序删最旧），不占用主配置槽位。
- **位置与刷新窗口**：`position` 优先取 `ctx.get("agents")?.turnBoundaryOf?.(session)`（或 `sessionProjections.stateOf(session, "turnBoundary")`）的整数 `lastTurn` 作为 `count`（`fallback: false`）；取不到时回退以 `memory.uses` 计数（每次推进 `position` 的读取若 `step` 对象尚未在 `countedSteps` WeakSet 中出现则 `uses++`）。`contextPosition` 还计算 `generation`（`session.surface.contentGeneration` 或 `replaceGeneration` 减去 `preservedEdits`）；`preservedEdits` 在监听 `session/event` 遇到 `image/offload` 或指定的 system message 原位 `replace`（`startSeq === endSeq`）时递增，避免压缩/换图类 surface 变动被误判为上下文重置。
- **状态机 `stateOf`**：无上次记录 → `"unread"`；`generation` 变化、`fallback` 标记变化、`count < checkpoint.count` 或 `count - checkpoint.count >= REFRESH_INTERVAL`（常量 **8**）→ `"refresh"`；否则签名相同为 `"fresh"`，不同为 `"stale"`。注意 `checkpoint` 只在返回**完整快照**（`full`）时更新为当前位置，增量/未变回复沿用旧 `checkpoint`。
- **返回三种形态**：`refresh: true`、`unread` 或 `refresh` → 返回全量 `{ ...transform(payload), revision }`；`stale` → 对比逐字段哈希计算 `changes`（新哈希 ≠ 旧哈希的键值）与 `removed`（旧有今无的键数组），返回 `{ baseRevision: previous.revision, revision, changes, ...(removed.length ? { removed } : {}), ...(candidate 时 model) }`（`revision` 仅在 `previous.signature !== current.signature` 时 +1，否则沿用旧 `revision` 数字）；`fresh` → 若 `onlyIfNeeded`（生成工具 handoff 内部调用）直接返回 `{ state: "fresh", reply: null }`（表示可正常继续生成），否则返回 `{ ...(candidate ? { model } : {}), unchanged: true, hint: "配置没变。" }`。
- **同一步防并发提交（`stepReads` 与 `readInStep`）**：每次非 candidate 的完整或增量读取后，把 `stepReads.get(step).set(scope, current.signature)` 记下（`step` 为 `exec.toolSet` 对象引用，`WeakMap`）。生成工具 `imageHandoff` / `mediaHandoff` 首先检查 `settingsMemory.readInStep(exec.toolSet, signature, scope)`：若同一步里刚读过同一签名配置，直接返回 `{ path: "", needsSettings: true, note: "这次没有生成。使用同一步返回的配置结果，在下一步重新调用。" }`。随后调用 `read(..., { onlyIfNeeded: true })`：`fresh` 时 `reply === null` 放行生成；`unread` / `stale` / `refresh` 时返回对应提示文案与 `settings`（供下一步重试）。若 `session` 缺失（非会话上下文直接调用），`read` 返回 `revision: 1` 全量视图但 handoff 函数 `if (!session) return null` 直接跳过握手放行。

### 4.4 输出数量授权与批量参数展开（`host/output-auth.js`）

- **`host/output-auth.js` 现状**：仅导出 `MAX_OUTPUT_RETRIES = 3`（保留兼容常量）、`outputLimitDescription`、`outputParameters` 与 `createOutputAuthorization()`。`createOutputAuthorization()` 不依赖 ctx，返回的 `authorizeOutput(...)` 任何入参下都返回 `{ submit: work => work() }`（`work` 原样执行，无 `warning` 字段）。因此 `host/tools.js` 里的 `if (authorization.warning) return authorization.warning` 与 `authorization.submit(...)` 包装只是兼容壳，不再有授权锁。
- **`outputLimitDescription` 精确新文案**：`Optional output_count (any positive integer, default 1) generates multiple deliverables concurrently in one background job; or pass tasks (an array of independent task objects, any length >= 1) to submit several tasks together. output_index and batch_confirmation are deprecated and ignored.`（拼在 6 个生成工具 description 里）。`outputParameters`：`output_count` 为 `{ type: "integer", minimum: 1 }`（无 `maximum`，描述为任意正整数默认 1、无上限，`tasks` 存在时忽略）；`output_index` 为 integer `minimum: 1`（描述标明 deprecated and ignored）；`batch_confirmation` 为 string（deprecated and ignored，不再要求两步确认）。
- **新参数 `tasks`（数量不限，至少 1 个）**：schema `{ type: "array", minItems: 1, items: { type: "object", additionalProperties: true } }`（无 `maxItems`），description 说明每项接受单任务字段、`tasks` 提供时忽略 `output_count`/`output_index`/`batch_confirmation`、所有任务并发返回一个 jobId。`preferences` 参数 schema 为 `{ type: "object", additionalProperties: true }`，描述说明首次省略拿提问规则、用户已明确或要求直接生成时传 `{ skipped: true }`。
- **`normalizeBatchArgs(args)` 精确逻辑**：① 若 `args.tasks !== undefined`：必须是非空数组（长度 ≥ 1，无上限）且每项非空非数组对象，否则抛 `tasks 必须是由至少 1 个任务对象组成的数组（数量不限）。` / `tasks 的每一项必须是对象（该工具的单任务参数字段）。`；通过则返回每项浅拷贝并剥离 `output_count`/`output_index`/`batch_confirmation`/`tasks`/`preferences`（防止单项放大份数或多报用量；**不检查也不理会顶层 `output_count`**）。② 未传 `tasks` 时若 `output_count !== undefined` 且非 ≥ 1 的安全整数 → 抛 `output_count 必须是大于等于 1 的整数（默认 1，数量不限）。`。③ 当 `output_count` 为 ≥ 2 的整数时，取 `base = { ...args }` 删除 `output_count`/`output_index`/`batch_confirmation`/`tasks` 后复制 N 份 `{ ...base }`。④ `output_count` 为 1 或 undefined 且无 `tasks` → 返回 `null` 走单任务路径。

## 5. 强制确认门禁详解

### 5.1 监听点与前置条件

确认门禁通过 `ctx.on("tools/pre-execute", async (exec, next) => { ... })` 挂载（`host/generation.js` 第 220 行起），`dispose` 时注销监听器。`APPROVAL_TOOLS` 常量表定义了受门控的 6 个工具及其元数据（中文动作名、英文动作名与媒体类别 `media: "image" | "audio" | "video"`）：

| 工具名 | 中文动作 | 英文动作 | `media`（读取 `active` 哪一类） |
| --- | --- | --- | --- |
| `image_generate` / `image_edit` | 图像生成 / 图像编辑 | Image generation / Image editing | `image` |
| `audio_generate` / `audio_edit` | 音频生成 / 音频编辑 | Audio generation / Audio editing | `audio` |
| `video_generate` / `video_edit` | 视频生成 / 视频编辑 | Video generation / Video editing | `video` |

执行时**先调用 `const prior = await next()`**：非 6 个门控工具在 `next()` 后直接原样返回其结果（按引用相等返回，测试断言 `got1 === allowPrior`）；门控工具若 `prior` 存在且 `prior.kind !== "allow"`（如沙箱 `deny`、上游策略 `ask`），也原样返回 `prior` 而不弹卡。只有 `prior` 为空或 `prior.kind === "allow"` 才进入插件自身的确认逻辑。宿主没有 `ctx.on` 时 `applyGeneration` 完全跳过挂载且不抛错。

- **握手豁免分支（2.1.0 增量）**：门禁在 `prior.kind === "allow"` 之后立即构造 `args`，调用本地 `hasPreferences(args)`（`args.preferences` 为非 null 非数组 object 且 `Object.keys(preferences).length > 0`）。为 false 时直接返回 `{ kind: "allow" }`——不读 `behavior.confirmation`、不查价目、不弹卡；随后工具 `execute` 第一行的 `needsQuestionsResult` 直接返回 `{ status: "needs_questions", kind, tool, rules: buildQuestionRules(toolName), note }`（工具侧 `hasPreferences` 同名同逻辑，且在 `executeImage` 的 `imageHandoff` 与媒体 `store.read()`/`normalizeBatchArgs` 之前执行，故零预检、零副作用）。

### 5.2 `userQuestions` 确认卡与 `approval: never` 背景

- **原生 approval 通道的问题**：DSH 的 `approval` 服务在会话权限预设 `danger-full-access` 下处于 `approval: never` 策略。向原生 approval 通道发 `ask` 会被该策略**自动拒绝且不展示卡片**（结果等同于未经用户同意直接拒绝）。为避免把「用户根本看不到卡」误当成「用户拒绝了」，2.1.0 优先调用用户提问服务。
- **服务解析（`resolveUserQuestions`）**：先尝试 `ctx.get("userQuestions")`，再尝试直接读属性 `ctx.userQuestions`（均包 `try/catch` 容错）。必须同时满足 `uq && typeof uq.ask === "function" && exec.agent` 才走 `uq.ask` 分支，否则直接进入原生 `ask` 回退。
- **请求参数**：`{ agent: exec.agent, signal: exec.signal, questions: [单问题对象], ...(conf.timeoutSeconds > 0 ? { timeoutMs: conf.timeoutSeconds * 1000 } : {}) }`。其中问题对象 `id: "confirm-generation-<uuid>"`、`header: "生成确认"`、`question: "是否执行本次生成？"`、`detail: approval.zh`、`options: [{ label: "允许执行", description: ... }, { label: "拒绝", description: ... }]`，并携带 `intent: { kind: "approval", approve: "允许执行", reject: "拒绝", display: { question: { en: "Confirm generation", zh: "确认生成" }, detail: { en: approval.en, zh: approval.zh }, approve: { en: "Allow", zh: "允许执行" } } }`。`intent.kind: "approval"` 使前端把它渲染为原生批准/拒绝样式的确认卡而非普通多选表单，界面语言可按 `display` 中英映射切换显示文本（`detail` 顶层默认传中文）。

### 5.3 返回值与异常到门禁决定的映射

| 触发情况 | 门禁返回值 | 后续影响 |
| --- | --- | --- |
| 非 6 工具，或前置 `next()` 结果 `kind` 不是 `"allow"` | 原样返回 `prior`（或 `next()` 结果） | 不弹确认卡 |
| `isExemptModel` 命中 `skipModels` | `{ kind: "allow" }` | 直接执行工具 `execute`；不查费用、不调 `uq.ask` |
| `uq.ask` resolve 且 `answer.answers[0].selected` 数组包含精确字符串 `"允许执行"` | `{ kind: "allow" }` | 只放行**这一次**工具执行；进入 `execute` 内的预检与后台提交，不再二次确认 |
| `uq.ask` resolve，但用户点「拒绝」、`selected` 为空数组或跳过未选允许项 | `{ kind: "deny", reason: "the user rejected tool \"<name>\"", info: { name: "ApprovalError", code: "APPROVAL_REJECTED" } }` | 不调用 `execute`、不建 job、不发上游请求、不扣额度；随后 `tools/post-execute` 识别该 `info.code` 追加选项卡提示 |
| `uq.ask` reject，`error.code === "ASK_ABORTED"` | `{ kind: "cancel" }` | 会话中止取消本次工具调用，不当作用户拒绝（不触发拒绝选项卡提示） |
| `uq.ask` reject，`error.code === "ASK_TIMED_OUT"` | `{ kind: "deny", reason: "the user did not respond to the confirmation within <N>s; the generation was not submitted", info: { name: "ApprovalError", code: "APPROVAL_TIMEOUT" } }` | 未提交、不扣费；`post-execute` 识别 `APPROVAL_TIMEOUT` 追加**超时版**提示 |
| 无 `uq` 或无 `uq.ask`、缺 `exec.agent`；或 `uq.ask` 抛出其他错误码（`DELEGATED_CALLER` 子代理委托调用、`NO_PROVIDER` 无提问 provider、`BAD_INTENT` 等） | 记日志 `generation confirmation card unavailable (<code>): <message>; falling back to the native approval service`（仅此处日志可能带上错误 message——为 DSH 内部异常消息，不含密钥），返回 `{ kind: "ask", reason: approval.reason, displayReason: { en: approval.en, zh: approval.zh } }` | 交宿主原生 approval 管线裁决（fail-closed：若宿主 `approval: never` 则原生拒绝；若为交互式策略则走原生确认 UI），绝不直接返回 `allow` 放行 |

- **审计 `reason`**：`Confirm <toolName> with model <model> (output_count=<N>, output_index=<M>) before submitting a billable generation request.`，其中 `<model>` 为 `explicitModel || fixedActive || "Auto"`。
- **子代理场景**：子代理调 `userQuestions.ask` 时宿主通常抛 `DELEGATED_CALLER`（提问只能指向直接人类用户），因此走原生 `{ kind: "ask" }` 回退。若 profile 采用 `danger-full-access`（`approval: never`），子代理的非免确认生成会被原生策略自动拒绝（fail-closed 保护额度），错误结果同样会被 `post-execute` 匹配并提示模型向用户询问。

### 5.4 确认卡详情构造（`buildGenerationApproval`）

导出函数签名：`buildGenerationApproval(toolName, rawArgs = {}, activeModel = "", pricingInfo, options = {})` → 返回 `{ reason, zh, en }`。`options` 接收 `providerName` / `providerId`、`showFullPrompt`、`showRefs`、`timeoutSeconds`（缺省或非法按 120 处理，负数取 `Math.max(0, ...)` 归 0）。

- **文本清洗**：`cleanInline` 用 `/\s+/g` 把任意连续空白（含换行）压成单个空格再 trim；`clipText` 在超过 `max` 时截取前 `max - 1` 字符加 `"…"`（保证结果长度 ≤ `max`）。`baseNameOf` 先截掉 `?` 或 `#` 之后的 URL 查询/hash，再按 `/` 或 `\` 分段取最后一段（文件名），截到 40 字符——因此确认卡只显示参考文件名，不显示目录或 URL 参数，但输入提示词本身按原样折叠显示。
- **关键参数优先级**：`compactOptions` 按固定优先级数组 `["voice", "style", "format", "voiceDesign", "instruction", "duration", "resolution", "ratio", "lyrics"]` 排序（数组内键在前，未列出的键按 `localeCompare` 排在后）；非对象或数组 `options` 返回空串。
- **中英文行结构对照**：中文与英文分别组装数组后 `.filter(Boolean).join("\n")` 再 `capLines(lines, 1100)`。英文行顺序与中文一一对应（`[Action] Confirm execution (tool)` / `Provider:` / `Model:` / `Prompt:` / `Quantity:` / `Parameters:` / 费用 `textEn`（截 260）/ `Timeout:` / `After you allow, a background generation job starts and notifies you on completion; use job_kill to cancel.` / 末尾额度句）。中文模型后缀为 `（当前选择 / active model）` 或 `当前选择（Auto）/ active model`，英文后缀为 ` (active model)` 或 `current selection (Auto / active model)`。
- **参考素材截断**：`images` / `audios` / `videos` 三类各自统计（非数组或空数组跳过）；`showRefs: false` 时显示 `参考图 <N> 项`（英文 `ref images <N>` 等）；`showRefs: true` 时取 `list.slice(0, 4)` 的 basename 用 `、`（英文 `, `）连接，超过 4 项追加 ` 等`（英文 `, …`），三类合并后用 `；`（英文 `; `）连接并整体 `clipText(..., 150)`。
- **参数行总装**：`paramsZh` 按 `size`（≤32）→ `quality`（≤32）→ `options: <optsText>`（≤140）→ 参考素材合并串（≤150）→ `inspect_result=true` 顺序 push；非空用 `；` 连接，空则显示「默认参数」（英文 `defaults`）。`size` 与 `quality` 各自的值 `clipText(..., 32)`。
- **费用行**：`pricingInfo` 由门禁在 `conf.showCost` 为真时经 `safeEstimate` 计算（`safeEstimate` 包了 `try/catch`，pricing 缺失或无 `estimate` 或抛异常时返回 `undefined`，对应确认卡不含费用行、不阻断弹卡）；`pricingInfo.textZh` / `textEn` 各自 `clipText(..., 260)` 放入第 7 行。`pricing.estimate` 抛错时也静默省略该行。

- **问题 id、内存 `confirmations` 与 60 秒清理（本轮增量）**：进入 `uq.ask` 分支后生成 `confirmId = "confirm-generation-" + randomUUID()`，`payload = buildConfirmationPayload(...)` 并令 `payload.id = confirmId`，存入 `applyGeneration` 闭包内的 `confirmations` Map（第 294 行 `new Map()`，通过 `registerGenerationRoutes` 的 `confirmations` 参数共享给路由，并挂在 `applyGeneration` 返回句柄上）。`uq.ask` 的 `questions[0].id` 改为该 `confirmId`，`finally` 调用 `dropConfirmation()`：设 `setTimeout(() => confirmations.delete(confirmId), 60000)` 并 `timer.unref?.()`（确认进行中可读，settle 后保留 60 秒宽限期；未 settle 不清理）。
- **`buildConfirmationPayload` 结构**（导出函数，供测试直接调用）：返回 `{ id: ""（调用方填 confirmId）, toolName, actionZh, actionEn, providerName, providerId, model: explicitModel || fixedActive || "auto", modelZh, modelEn, count: tasks.length, tasks, pricing: pricingInfo ? { configured: pricingInfo.configured !== false, textZh, textEn } : null, timeoutSeconds, showFullPrompt, showRefs, preferences: 非数组对象或 null, createdAt: Date.now() }`。每个 `tasks[i]` 为 `{ index: i+1, prompt: clipText(task.prompt ?? "", showFullPrompt ? 600 : 160), size: String 或 "", quality: String 或 "", options: 非数组对象或 null, params: 非数组对象或 null, refs, rawArgs: task }`；其中 `refs` 由 `refsOf(task, showRefs).refs` 产生 `{ kind（images/audios/videos）, labelZh, labelEn, count, names }`，`names` 在 `showRefs` 时取最多 **8 个** basename（`showRefs: false` 为 `[]`），`rawArgs` 保留原始未折叠参数引用。不含凭据字段。
- **`taskListOf` 与多任务文本差异（`buildGenerationApproval`）**：模块私有 `taskListOf(args)` 先取 `args.tasks` 中合法对象数组（非空即返回 `raw`）；否则当 `output_count` 为 >1 安全整数时返回 `Array.from({ length: Math.min(output_count, 16) }, () => ({ ...args, output_count: 1, output_index: 1, batch_confirmation: undefined, tasks: undefined }))`；否则 `null`（合法 `output_count` 上限由 `normalizeBatchArgs` 限 8，这里的 16 只是展示夹紧）。`taskList` 非空时：数量行 `数量：<N> 个任务（一次同时提交，并发执行）`（英文 `<N> tasks (submitted together, run concurrently)`）；提示词取前 3 个任务的 `任务 i：…`（中文 `；` 分隔，超 3 个追加 `；…等 N 个任务`）；参数逐任务列前 3 项（每项内部 `zh` 参数用 `，` 连接而非单任务的 `；`），整体截到 **320 字符**；后台说明行变为 `允许后将同时提交 <N> 个后台生成任务（并发执行），完成后自动通知；可用 job_kill 取消。`；审计 `reason` 括号部分为 `(tasks=<N>)`（单任务保持 `(output_count=N, output_index=M)`）。无 `taskList` 时走原单任务行格式（含防御性 `N 份` 分支代码）。

**前端三级确认卡（`client.js` 的 `GenerationConfirmCard`）**：

- **槽位与 select 过滤**：在 `client.js` 生成挂载段注册 `ctx.slots.inject("conversation.composer", () => ctx.slots.register({ name: "conversation.composer", priority: -20, locale: GEN_NS, select: ({ pendingInteraction }) => ... }, GenerationConfirmCard))`。升序下 `-20` 先于 user-questions（`0`）与 approval（`1`）。`select` 仅当 `pendingInteraction.questions[0]` 的 `id` 是字符串且 `startsWith("confirm-generation")` 且 `intent.kind === "approval"` 时返回 `pendingInteraction`，否则返回 `null` 交回官方。组件 props 主用 `props.matched`（回退 `props.pendingInteraction`），语言由 `makeGenT(props.t, GEN_ZH)("mmLocaleTag") !== "en"` 判定 `isZh`。
- **拉取详情与 404/失败回退**：`useEffect` 依赖 `[qId, props.fetchImpl]`，请求 `GET /api/dsh-multimodal-support/confirmations/<encodeURIComponent(qId)>`（`credentials: "same-origin"`、`cache: "no-store"`，带 `alive` 清理标记）。仅当 `res.ok !== false` 且 JSON `b.ok === true` 且 `b.confirmation` 为对象时设置 `info`。失败/404/异常时 `info` 为 `null`、loading 结束：渲染顶部条、回退标题（`q.question || q.header`）和 `mmconfirm-fallbackDetail` 框（`data-confirm-detail-fallback="1"`，显示 `q.detail`），不渲染 `foldSection`（折叠区要求 `info` 非空），底部两个按钮照常可用。
- **一级界面**：根 `<div className="mmconfirm-root" data-gen-confirm-card="1" tabIndex={0}>`：顶部条 `mmconfirm-topbar`（`StateDotNode state="warning"` + 文案「等待确认」/ `Waiting for confirmation` + `mmconfirm-actionBadge` 徽标，文案为 `actionZh`/`actionEn` 或兜底 `q.header`/`图像生成`）；`<h3 className="mmconfirm-title" data-confirm-title="1">` 大标题按 kind 与 count 取值：`cfTitleImage: "生成 {n} 张图片"`、`cfTitleVideo: "生成 {n} 个视频"`、`cfTitleAudio: "生成 {n} 段音频"`（英文 `Generate {n} images` / `{n} videos` / `{n} audio clips`；kind 从 `info.toolName` 正则 `/video/i` → video、`/audio|tts|speech/i` → audio，兜底 image；无 info 时从 `q.detail+q.question` 粗判 video 否则 image）。四格 `mmconfirm-grid`：模型格（`(providerName||providerId) + " / " + (isZh ? modelZh : modelEn)`）、数量格（中文 `count` 加 `cfUnitImage "张"` / `cfUnitVideo "个"` / `cfUnitAudio "段"`，英文只显示数字）、费用或警示格、超时格（`timeoutSeconds > 0` 显示 `"{n} 秒内未回复将自动取消（不提交、不扣额度）"`，否则 `"不超时，将一直等待"`）。费用判定 `showCost = !info || info.showCost !== false`、`pricingOk = Boolean(info && info.pricing && info.pricing.configured)`：`showCost` 为 false 时费用格与警示框都不渲染；否则 `pricingOk` 为真显示 `cfCostLabel`「预估费用」与 `priceText`（`data-confirm-cost`），其余（`pricing: null`、`no_price`、`auto_model`）显示琥珀警示框 `mmconfirm-warnBox`（`data-confirm-pricing-warning="1"`，`cfNoPriceTitle`「未配置价目表」+ `cfNoPriceHint`「请前往 设置 → 生成 → 设置 → 价目表 填写单价，或向供应商获取官方价格」）；`no_quantity` 因 `configured !== false` 为 true 而显示 `priceText` 无法估算文本。下方 chips（`data-confirm-preferences`）：`preferences` 对象且 `!preferences.skipped` 时，过滤 `skipped` 键及 `undefined`/`null`/`""` 值取前 **5** 项输出 `k + ": " + v` 小标签（对象值 JSON.stringify）；`tasks` 列表行显示 `#序号`（仅 `tasks.length > 1`）、`confirmPromptSummary(task.prompt)` 摘要与 `size`/`quality` miniTag。
- **二级与三级折叠**：`showDetail` 默认 `false`，按钮「查看完整提示词与参数」（`data-confirm-toggle-detail="1"`）切换；收起时同时 `setShowRaw(false)`。`detailPanel`（`data-confirm-detail-panel="1"`）内对每个 task 渲染：多任务 `#<i+1>` 标题 + `mmconfirm-fullPrompt` 块（`data-confirm-full-prompt="<i>"`，CSS `max-height:220px; overflow:auto; white-space:pre-wrap`；文本取 `task.prompt`，若 `info.showFullPrompt === false && rawPrompt.length > 160` 再截前 160 + `…`）+ 非空行的 `尺寸:` / `质量:` / `调用参数 (options): <JSON>` / `调用参数: <JSON>` + 参考素材行（仅 `info.showRefs !== false` 时显示，`data-confirm-refs="1"`，格式 `<label> (name1, name2)`，无 names 只显 label）+ 后台说明 `cfBgNote`（`允许后提交后台任务，完成后自动通知，可用 job_kill 取消`）+ 三级按钮。三级按钮「原始调用参数 (JSON)」（`data-confirm-toggle-raw="1"`）控制 `<pre className="mmconfirm-pre" data-confirm-raw-json="1">` 显示 `JSON.stringify(tasks.map(t => t?.rawArgs ?? null), null, 2)`（`max-height:260px` 滚动，含原始 prompt 换行）。
- **作答、键盘与样式**：`decide(allow)` 在 `submitting` 非空时直接 return；取 `target = props.matched?.answer` 函数否则 `pi.answer`，缺失或无 `qId` 则设 `submitErr`；`setSubmitting(allow ? "allow" : "reject")` 并调用 `target.answer({ answers: [{ id: qId, selected: [allow ? "允许执行" : "拒绝"] }] })`（try/catch 同步异常恢复）；Promise `res === false` 或 reject 时 `setSubmitting(null)` 并设 `submitErr`（渲染 `<p className="mmconfirm-errTxt" role="alert">`），提交中两按钮 `disabled` 且被点按钮显示 `提交中…`（`cfSubmitting`），另一按钮显示「允许执行」/「拒绝」。键盘在根节点：`submitting` 中忽略；`Escape` 仅当目标 tag 不是 `input`/`textarea`/`select` 时 `preventDefault` 并 `decide(false)`（按钮焦点也会拒绝）；`Enter` 当目标 tag 属于 `input`/`textarea`/`select`/`button` 时不处理，其余 `preventDefault` 并 `decide(true)`。样式 `CONFIRM_CARD_CSS` 全部类名 `mmconfirm-*`、颜色/圆角/背景均用 `var(--dsw-*, fallback)`，`:focus-visible` 环与 `@media(max-width:520px)` 单列网格适配窄屏，中英 locale 键 `cf*` 全量配对。

### 5.5 超时语义与 `readConfirmationSettings` 归一化

门禁每次执行都调用 `readConfirmationSettings(store)`（内部 `store.readSync()` 读取 `cfg.behavior.confirmation`，读取异常或配置缺失回退默认常量 `DEFAULT_CONFIRMATION`）：

- `timeoutSeconds`：`Number(raw.timeoutSeconds)` 有限且 `>= 0` 时取 `Math.min(3600, Math.floor(t))`（即最大 3600 秒），否则回退 `120`。注意 UI 下拉虽只提供 `30/60/120/300/600/0`，手写 `media.json` 时任何 0–3600 的整数都合法。
- 四个布尔开关（`showCost`、`showFullPrompt`、`showRefs`、`hintAfterReject`）均为 `raw.<key> !== false`（未设置默认 `true`）。
- `skipModels` 为字符串时原样采用（空串 `""` 也是合法字符串，表示无豁免），非字符串回退默认 `"mimo-tts, mimo-v2.5-tts"`。
- 超时实现完全依赖把 `timeoutMs` 传给 `uq.ask`，由宿主 `userQuestions` 负责计时并在超时时 reject `ASK_TIMED_OUT`；插件自身不另设 setTimeout 计时器。因此 `timeoutSeconds: 0` 时不传 `timeoutMs` 键，`uq.ask` 无限期挂起直到用户回答或 `exec.signal` 触发 `ASK_ABORTED`。卡上的超时文案与该行为一致（`> 0` 显示秒数，`0` 显示「不超时，将一直等待你的选择」）。

### 5.6 免费模型匹配规则（`isExemptModel`）

代码精确逻辑等价于：

```js
const tokens = String(skipModels || "").split(/[\n,，;；]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
// tokens 为空 → false；否则任一 tok 满足 (pid && tok === pid) || (mid && (mid === tok || mid.startsWith(tok)))
```

- `pid = String(providerId || "").toLowerCase()`（当前激活供应商 ID）；`mid = String(modelId || "").toLowerCase()`。门禁里的 `resolvedModel = explicitModel || activeSel.modelId`：只要模型在参数里显式传了 `args.model` 就用它，否则用当前激活模型（激活为 `auto` 时 `activeSel.modelId` 是 `"auto"`）。
- 因 `providerId` 匹配用的是**精确相等**（`tok === pid`），而模型匹配的是**相等或前缀**（`mid.startsWith(tok)`），默认 `"mimo-tts, mimo-v2.5-tts"` 下：供应商 `mimo-tts` 的全部模型豁免（`tok1 === pid`）；其他供应商下任何以 `mimo-v2.5-tts` 开头的模型也豁免（`mid.startsWith(tok2)`）。
- 下表给出默认与自定义示例的命中情况：

| `skipModels` 值 | 当前 `pid` / 调用模型 `mid` | 是否豁免 | 原因 |
| --- | --- | --- | --- |
| `"mimo-tts, mimo-v2.5-tts"`（默认） | `mimo-tts` / `mimo-v2.5-tts-voiceclone` | 是 | `mimo-tts` 命中 `pid` 精确匹配 |
| 同上 | `my-relay` / `mimo-v2.5-tts` | 是 | `mimo-v2.5-tts` 等于 `mid`（也是前缀） |
| 同上 | `mimo-tts-cn`（注意 `pid` 多了 `-cn`） / `other-model` | 否 | `pid` 只精确匹配，`mimo-tts-cn` 不等于 `mimo-tts`；`mid` 也不以 token 开头 |
| `"gpt-image"` | `openai` / `gpt-image-1.5` | 是 | token 是 `mid` 的前缀（注意这也会豁免 `gpt-image` 系其他付费衍生模型） |
| `""`（空串）或 `", ; "` | 任意 | 否 | 切分后 `tokens` 为空，函数直接 `return false` |
| `"MIMO-TTS"` | `mimo-tts` / `mimo-v2.5-tts` | 是 | 切分后统一转小写，不区分大小写 |

### 5.7 `tools/post-execute` 选项卡提示算法

监听签名 `async (exec, result, next) => { const decision = await next(); ... }`（`next()` 返回其他后置中间件合并后的决定）：

1. 若工具不在 `APPROVAL_TOOLS`、`!result` 或 `result.isError !== true` → 直接返回 `decision`。
2. 若 `decision && decision.kind === "block"` → 原样返回 `block`（前置 block 优先）。
3. `readConfirmationSettings(store).hintAfterReject` 为假 → 返回 `decision`。
4. 取 `info = result.error?.info`（对象时）的 `info.code` 字符串与 `message = String(result.error?.message || "")`：
   - `timedOut = code === "APPROVAL_TIMEOUT" || /did not respond to the confirmation/i.test(message)`；
   - `deniedByUser = code === "APPROVAL_REJECTED" || code === "APPROVAL_CANCELLED" || /the user rejected tool|approval for tool .* was cancelled/i.test(message)`；
   - `!timedOut && !deniedByUser` → 返回 `decision`（普通上游 500、参数报错不会触发选项卡引导）。
5. 取已有内容块：`priorContent = (decision && decision.kind === "accept" && Array.isArray(decision.content)) ? decision.content : (Array.isArray(result.content) ? result.content : [])`。
6. **幂等判断**：若 `priorContent` 中存在某个元素 `block.type === "text"` 且 `block.text` 包含子串 `"ask_user_question"` → 直接返回原 `decision`（不再追加）。
7. 否则返回 `{ kind: "accept", content: [...priorContent, { type: "text", text: timedOut ? GENERATION_TIMEOUT_CARD_HINT : GENERATION_REJECTION_CARD_HINT }], ...(decision && decision.additionalContexts ? { additionalContexts: decision.additionalContexts } : {}) }`。保留原有 `content` 块顺序并在末尾追加单个文本块，保留 `additionalContexts`（注意 `decision` 上其他非 `content`/`additionalContexts` 字段不在该返回对象里展开——维持最小契约）。

### 5.8 系统提示规则与工具 description 同步

- 系统提示节注册在 `systemPrompt` 上：`{ name: "dsh-multimodal-support:image-prompt", order: 2950, text: (context) => ... }`（全插件只注册这一个提示词节，测试断言 `sections.length === 1`，不重复挂节）。同时若 `systemPrompt.variable` 存在则注册变量 `dsh_multimodal_image_config`（`CONFIG_STATE_VARIABLE`），使提示词文本中的 `{{dsh_multimodal_image_config}}` 占位符填入实时 `configStateText`。
- 节文本逻辑：计算 `base = promptSectionText(state, effectiveMarker)`（仅当已配置图像模型 `state.model` 非空时非空，用 `<dsh-image-prompt>` 标签包裹图像方言/预设/尺寸质量指引）。`hasGateTool = Object.keys(APPROVAL_TOOLS).some(t => registered.has(t))`（6 个门控工具只要任一注册成功即为 `true`）。若 `hasGateTool` 为真，返回 `[base, GENERATION_APPROVAL_RULE_TEXT].filter(Boolean).join("\n")`——即**即使没有配置图像模型、只有音视频生成工具注册，`GENERATION_APPROVAL_RULE_TEXT` 也会单独出现在系统提示中**；若 6 个工具全部不在 `registered` 中（例如全部注册失败或被测试手动删除），则不注入审批规则文本。
- `GENERATION_APPROVAL_RULE_TEXT` 新版标题为 `【生成前询问与强制确认规则 / Pre-call questions & mandatory confirmation】`（后接英文段落，中英两段 join `\n` 文本以代码实际换行为准）：明确 4 步标准流程——① 不带 `preferences` 直接调工具拿 `status:"needs_questions"` 与 `rules.questions`（图片问画幅/分辨率/风格/数量/提示词，视频问画幅/分辨率/时长/风格/音频，音频与编辑按返回规则）；② 模型自主 `ask_user_question`（可调整、省略已明确项，用户说「直接生成/不用问」跳过）；③ 合并答案带 `preferences` 再调同一工具；④ 多级确认卡（一级数量/模型/费用或未配置提示/超时，二级完整提示词参数）点「允许执行」后提交后台任务、无需再等文字同意。另说明免费模型（`mimo-tts` / `mimo-v2.5-tts*`）免确认仍先按规则问或传 `preferences:{skipped:true}`；多图/多任务用 `tasks`（任意数量并发一个 jobId）或 `output_count`（同参数多份，任意正整数，无上限）；每次工具调用是一次独立申请、单独确认，所有任务放进同一次申请，用量只记实际成功任务，**不要用旧两步 `batch_confirmation` 流程**；拒绝/超时规则与 `ask_user_question` 三选项同前。工具 description 末尾仍保留 `APPROVAL_DESCRIPTION` 审批提示句（指正式提交前的确认，不含无 preferences 握手）。
- **工具 description**：6 个生成工具的 description 末尾由 `host/tools.js` 拼接 `BACKGROUND_DESCRIPTION`（英文后台说明：`Runs in background: returns status "running" and jobId immediately...`）和 `APPROVAL_DESCRIPTION`（中文一句：`每次执行前会请求用户审批（列出模型与具体参数；免确认的免费模型除外，如小米 MiMo TTS）。`）。`image_settings` 与 `media_settings` 的 description 均**不含**这句审批说明（测试有专门断言）。

## 6. 后台任务生命周期与完成通知

### 6.1 `startMediaBackground` 准入与提交细节

`startMediaBackground({ ctx, log, exec, mediaKind, action, model, prompt, timeoutMs, progress, submitWork, formatResult })`（模块私有函数）返回运行句柄对象或 `null`：

- **解析 jobs 服务（`resolveJobsService`）**：先 `ctx.get("jobs")`（捕获异常），无值再试 `ctx.jobs`。返回 `null` 的条件：`!jobs || typeof jobs.start !== "function"`、`owner = exec?.agent?.id` 为空（falsy）、`jobs.start` 调用同步抛异常（此时 `controller.abort()` 并记日志 `media background job unavailable, running synchronously: <err>`），或 `jobs.start` 返回值解析不出非空 `jobId`（兼容返回字符串 id 或带 `.id` 字段的对象；若返回空 id 不抛错也返回 `null`）。
- **控制器闭包**：创建独立的 `const controller = new AbortController()` 与 `cancelled = false`、`cancelReason = ""` 闭包变量，供 `run(job)` 返回的 `cancel` 与 `done` 共享。
- **`jobs.start(spec)` 的 `spec` 完整字段**：`{ kind: "media-generation", label, description, owner, toolCall: { callId: exec.callId, rootCallId: exec.rootCallId ?? exec.callId }, outputLimitBytes: 65536, run(job) { ... } }`（测试逐项断言这些字段的值，含 prompt 摘要 60 字截断）。`label` 由 `action + " · " + String(model || "") + (summary ? " · " + summary : "")` 组成，`summary` 为 `String(prompt || "")` 压缩空白 trim 后的前 60 字符。
- **`run(job)` 契约**：调用时立即尝试 `job.updateProgress?.(progress)`（包 `try/catch` 忽略异常），随后构造 `signal = makeSignal({ signal: controller.signal }, timeoutMs)`（`AbortSignal.timeout(timeoutMs)` 与 `controller.signal` 经 `AbortSignal.any` 合并；若环境无 `AbortSignal.any` 则只用超时 signal）。`done` 是一个立即启动的 IIFE Promise（不阻塞 `run` 返回），返回控制器 `{ cancel(reason), done }`。
- **`cancel(reason)` 语义**：若 `cancelled` 已为真直接返回（幂等）；否则置 `cancelled = true`、`cancelReason = (typeof reason === "string" && reason.trim()) ? reason.trim() : "生成任务已取消"`，并 `try { controller.abort() } catch {}`。上游请求与参考素材下载收到 abort 信号后中止。
- **`done` 结算逻辑**：`await submitWork(signal, job)` 成功时返回 `{ status: "completed", result: formatResult(value) }`；抛错时若 `cancelled || controller.signal.aborted` 为真返回 `{ status: "killed", detail: cancelReason || "生成任务已取消" }`（因此即便底层超时 AbortError 在 controller 未 abort 的情况下发生，也会走 `failureOutcome` 而非 `killed`）；其余错误返回 `failureOutcome(error, action)` = `{ status: "failed", detail: short, result: action + "失败：" + short }`，其中 `short` 为 `(status ? "HTTP " + status + "：" : "") + 折叠空白后的 message` 截断到 **300** 字符（`status` 取自 `error.status || error.statusCode`）。`done` 从不 reject。

### 6.2 立即返回、通知文本与消费方式

- **提交后返回模型可见对象**：`{ status: "running", jobId, kind: mediaKind, model: String(model || ""), hint: BACKGROUND_HINT }`。`mediaKind` 是 `"image"` / `"audio"` / `"video"`；`BACKGROUND_HINT` 为 `"已提交后台生成，完成后会自动通知；可用 job_output(job_id, wait:true) 等待，job_kill 取消"`。
- **工具 `output.render` 对 `running` 的处理**：图像与音视频 `render` 第一行都是 `if (result?.status === "running") return [{ type: "text", text: runningRenderText(result) }]`，即单文本块 `已提交后台生成任务（jobId：<jobId>，模型：<model>）。<BACKGROUND_HINT>。`。两种工具的 `presentationMeta` 第一行判断均排除 `result.status === "running"`，返回 `null`。
- **宿主的后续通知**：DSH jobs 管理器接管 `done` Promise 的结算结果，在任务结束时把完成结果作为通知投递给所有者（owner）代理会话——会话正忙时在下一个步骤/轮次注入，空闲时唤醒模型继续处理；模型也可主动调 `job_output`（`wait: true` 阻塞到完成）或 `job_kill` 取消。`outputLimitBytes: 65536` 是 jobs 输出缓冲区上限，而插件格式化后的完成文本实测都远小于 2 KB（测试断言 `Buffer.byteLength(outcome.result) < 2048`），不会撑爆上限。
- **完成文本模板精确格式**（供写脚本或解析时参考，但建议模型直接把链接/路径交付给用户而不是依赖脆弱解析）：
  - 图像（`imageResultText`）：`![生成图片](` + `fileUrl(ctx, signer, value.path)` + `)\n生成图片本地路径：` + `value.path`。`fileUrl` = `originOf(ctx)` + `/api/dsh-multimodal-support/files/` + `encodeURIComponent(signer.sign(value.path))`；`originOf` 优先 `ctx.webServer.getOrigin()`（去末尾斜杠），回退 `http://127.0.0.1:` + `ctx.webServer.port`，再回退 `""`。因此返回完整 http(s) URL 形式链接。
  - 音视频（`mediaResultText`）：数组三行用 `\n` 连接——第 1 行 `<label>本地路径：<value.path>`（`label` 为 `音频` 或 `视频`），第 2 行 `链接：` + `/api/dsh-multimodal-support/files/` + `encodeURIComponent(signer.sign(value.path))`（**相对路径**，不带 origin），第 3 行仅当 `value.durationSeconds > 0` 时为 `时长：<durationSeconds> 秒`（不存在则省略该行）。

- **多任务后台运行返回与批量格式（本轮增量补充）**：批量 `startMediaBackground` 额外传 `count: n` 和 `hintText`，因此立即返回对象在单任务 `{ status: "running", jobId, kind, model, hint }` 基础上**多一个 `count: n`**（单任务不带 `count` 键），`model` 为 `prepared[0].model`（首任务模型），`hint` 为 `已同时提交 <N> 个任务，完成后自动通知；可用 job_kill 取消整批，或 job_output 查看结果`。批量 `spec.label` 用 `labelText`（`<动作> ×<N> · <首模型> · <N> 个任务`）、`spec.description` 用 `<动作>（批量 <N> 个并发任务）`、进度为 `<动作>中 · <N> 个任务并发`。`runningRenderText` 在 `value?.count > 1` 时渲染 `已提交 <N> 个并发生成任务（jobId：…，模型：…）。<hint>`（末尾不补句号），单任务仍为原格式补句号。
- **批量 `runBatch` 与 `mapOutcome`**：批量子任务预检 `Promise.all(batchTasks.map(prepareOne))` 全部成功后才建 job（任一失败整批拒绝不建 job 不调上游；注意 `loadImageReferences` 在各 `run` 内，故参考图读取/下载失败属于后台子项失败）。`runBatch` 用 `Promise.allSettled` 并发执行并**共享同一个 `signal`**（整批同一个 `controller` 和超时计时器，`job_kill` 一次取消整批）；结果 items 按原任务顺序为 `{ ok: true, payload }` 或 `{ ok: false, error: shortErrorText(r.reason) }`，再经 `summarizeBatch` 得 `{ items, total: n, succeeded }`。`mapOutcome = value => batchJobOutcome(value, batchText(value))`：`succeeded > 0` 返回 `{ status: "completed", result: text }`（部分成功也算 completed）；`succeeded === 0` 返回 `{ status: "failed", detail: String(firstErr || "批量任务全部失败").slice(0, 200), result: text }`（失败 job 仍带完整逐项 result）。
- **批量文本与同步对象格式**：`batchImageResultText` 首行 `已生成 <succeeded>/<total> 张图片`，`batchMediaResultText` 首行 `已生成 <succeeded>/<total> <个音频|个视频>`（函数第三个参数传的是 `isVideo ? "个视频" : "个音频"` 带量词字符串）；随后逐项成功输出单任务格式文本（图片 `![生成图片](<URL>)` + 换行 + `生成图片本地路径：…`，音视频三行路径/链接/可选时长），失败输出 `任务 <i+1> 失败：<item.error || "未知错误">`，行间 `\n` 连接。同步回退直接 `return runBatch(makeSignal(exec, timeoutMs), undefined)`（`job` 为 `undefined`），resolve `{ items, total, succeeded }`（**全失败也 resolve 不抛错**），且 `items` 子任务在 `work` 内同样会按 `proactiveRead` 调 `attachMediaFile` 与在 `job` undefined 时调 `presentFile`——同步批量成功项也会触发 `presentFile` 写 `deliverables/presented`（每条成功子任务各自记录，`presentFile` 以 `exec` 为 Map 键，同一次工具调用的多个子任务会复用同一 `exec` 键后写覆盖前者，测试与代码可见仅最后一个 `pendingPresentations` 键有效，这是同步批量 `present` 的实际边界）！

- **同步批量 `render` 与 `presentationMeta`**：图像 `render` 检测 `Array.isArray(value?.items)` 输出多个 text blocks（首块标题 + 每个成功项的 Markdown 图与路径两个 text block + 失败项文本，**不 push `image` 块**）；音视频 `render` 同样输出首块 `已生成 X/Y 个音频|个视频` + 成功项路径文本（`inspect_result === true` 时 `{ path }` JSON 文本；若有 `item.payload.file` 附 `file` attachment 块）+ 失败文本。两种工具的 `presentationMeta` 因要求 `result?.path` 非空而批量返回 `null`。另外工具 `output.schema` 新增可选属性 `rules`、`tool`、`count`、`total`、`succeeded`、`items` 以及保留的 `batch_confirmation`。
### 6.3 同步回退路径的附加行为

同步回退直接 `await authorization.submit(() => work(makeSignal(exec, timeoutMs), undefined), submitMeta)`（`work` 的 `job` 形参传 `undefined`）：

- **返回值**：图像 `payload` 含 `{ path, model, workspaceFile?（当 cwd 存在且 saved.file 在 path.resolve(cwd) 目录内时置 true）, size?/generated?/original?/note?/jobId?（仅当上游 result 对应字段 truthy 时带上）, image? }`；音视频 `payload` 为 `{ path, contentType, model, durationSeconds?（仅当 asset.durationSeconds > 0）, file? }`（`file` 由 `attachMediaFile` 写入 `attachments.saveFile` 返回的 `{ attachmentId, name, bytes }`）。
- **`presentFile` 与 `deliverables/presented`**：仅当 `!job`（同步路径）时调用 `presentFile(exec, saved.path, description)`。它读取 `ctx.get("sessionProjections")?.stateOf(exec.agent.session, "turnBoundary")`，当 `boundary` 存在且 `openTurnStartSeq !== null` 且 `lastTurn !== undefined` 时，把 `{ session, turn: boundary.lastTurn, callId: exec.callId, file, description }` 存入 `pendingPresentations`（以 `exec` 为键的 Map）。工具结果产生时 `ctx.on("tools/result", ...)` 回调取出并删除该键，若 `!result?.isError` 则执行 `item.session.append("deliverables/presented", { turn: item.turn, callId: item.callId, files: [{ path: item.file, description: item.description }] })`（包 `try/catch`）。后台路径 `job` 为真值不调用 `presentFile`，所以后台完成不写交付物事件。
- **`proactiveRead` 差异细节**：在 `work` 内部：图像若 `defaults.proactiveRead === true` 会调 `attachments.saveImage` 并把引用放进 `payload.image`；音视频若 `selection.proactiveRead` 会调 `attachMediaFile` 把 `attachments.saveFile` 引用放进 `payload.file`。这两项在后台 `work` 里也会执行（即后台生成时 `proactiveRead: true` 也会把成品存一份进 DSH 附件库），只是后台的 `formatResult` 文本忽略了 `image`/`file` 字段。同步 `render` 中：图像 blocks 为 Markdown 文本块 + 本地路径文本块 +（若有 `note`）note 文本块 +（若有 `jobId`）`任务 ID ...` 文本块 +（若有 `value.image`）`{ type: "image", attachment: value.image }`；音视频 blocks 为（`args.inspect_result === true` 时 `{ path: result.path }` JSON 文本，否则 `<label>本地路径：<path>` 文本）+（若 `result.file` 存在）`{ type: "file", attachment: result.file }`。另外图像结果若存在 `batch_confirmation` 或 `needsSettings`，`render` 直接输出 `JSON.stringify(value)` 单文本块。
- **`concludeTurn` 条件**：仅音视频 `execute` 末尾（且 `calls.run` 拿到非 running 的同步 `result` 时）：`result?.path && args?.inspect_result !== true && selection.outputLimit !== false && args?.output_count === 1` → `exec?.concludeTurn?.()`（包 `try/catch`）。后台提交返回 `running` 无 `path`，不会结束当前轮次，让模型继续干活，等通知到达再处理成品。
- **模型不应重复调用的设计配合**：工具 description 中已写明后台返回 `running` 后由宿主在 done 时自动投递结果（`use job_output with wait:true to wait, or job_kill to cancel`），并且 `settings.outputLimit` 下同一 `output_index` 成功后槽位进入 `done`，模型若试图再次提交同一序号会被 `authorizeOutput` 拦截（「该序号已经尝试过并成功完成，不能重复生成或编辑」）。

### 6.4 生成产物保存与大小上限

- **图像保存（`saveImageBytes`）**：MIME 仅支持 `image/png`、`image/jpeg`、`image/webp`、`image/gif` 映射到 `.png` / `.jpg` / `.webp` / `.gif`（上游返回其他 contentType 时回退 `.png`），目录 `<cwd 或 store.directory + "/out">/generated-images`，文件名 `mm-image-<Date.now()>-<uuid前8位>.<ext>`，先写 `<file>.tmp`（`flag: "wx"`）后 `rename` 成正式文件，异常时清理临时文件。
- **音视频保存（`saveMediaAsset`）**：扩展名来自 `String(asset.extension).toLowerCase()`，必须在 `MEDIA_FORMAT[kind]` 白名单内（audio 支持 `mp3/wav/pcm/ogg/opus/flac/m4a/aac/webm`；video 支持 `mp4/webm/mov/m4v`，映射到标准 MIME），否则抛不支持格式错误。大小上限 `MEDIA_OUTPUT_LIMITS[kind]`（audio 32 MiB，video 128 MiB）。写入 `kind-UUID.ext` 对应的 `.part` 文件（`flags: "wx"`）：流式响应通过 async generator 边统计累计字节边 `pipeline`（超上限抛错中止管道），字节数组要求长度在 `(0, limit]` 之间。出错清理 `.part` 后，若 `typeof asset.retryDownload === "function"` 且错误 `code === "media_network"` 则调用 `await asset.retryDownload(error)` 拿到新 asset 递归重存一次，其他错误直接抛出。
- **参考图下载与读取（`loadImageReferences`，在 `work` 内执行）**：数组空抛错、长度 > `MAX_REF_COUNT = 16` 抛错；逐项 trim 非空：HTTP(S) URL 走 `fetchImpl`（携带任务 `signal`），非 2xx 抛带序号的下载失败错，数组 buffer 超 `MAX_REF_BYTES = 15 MiB` 抛错，MIME 先嗅探字节（PNG `89504e47` / JPEG `ffd8` / `GIF8` / RIFF `WEBP`）再回退响应 `content-type` 去参数，不在四种支持 MIME 内报错；本地路径用 `path.isAbsolute(raw) ? raw : path.resolve(cwd || process.cwd(), raw)`，`stat` 必须为普通文件、大小 ≤15 MiB、扩展名 `.png/.jpg/.jpeg/.webp/.gif` 且 `sniffImageType(buffer)` 通过；累计总字节超过 `MAX_REF_TOTAL = 48 MiB` 抛错。

## 7. 计价公式、单位换算与用量账本

### 7.1 存储初始化与损坏降级（`createPricingStore`）

- 构造参数 `{ directory, log = () => {} }`：`dir = directory || ~/.dsh/dsh-multimodal-support`，文件路径 `pricesFile = dir/pricing.json`、`usageFile = dir/usage.json`。`safeLog` 包裹 `log` 防止 logger 抛错反向影响存储。
- **价格缓存初始化（同步）**：构造时若 `pricing.json` 存在则 `readFileSync` + `JSON.parse`，要求 `parsed.prices` 为数组；用过滤函数筛出同时满足 `row && typeof row === "object"（隐式属性访问）` 且 `typeof row.providerId === "string"`、`typeof row.modelId === "string"`、`row.unit` 属于 `PRICE_UNITS`、`typeof row.price === "number"` 且 `Number.isFinite(row.price)` 与 `row.price >= 0` 的条目存入 `pricesCache`（注意启动加载过滤**不校验 `currency` 格式**，`estimate` 用 `found.currency || "CNY"` 兜底显示）。若解析失败或 `prices` 非数组，整个 `try` 落入 `catch`：`pricesCache = []` 并 `safeLog("pricing.json 损坏或格式无效，已按空价目表处理")`（此后即便磁盘文件仍损坏，新 `writePrices` 成功会覆盖为合法文件并更新缓存）。
- **用量懒加载与队列**：`usageCache` 初始为 `null`；`ensureUsageLoaded` 首次调用时若文件存在则解析并要求 `Array.isArray(parsed.entries)`，否则抛错走 `catch` 置 `usageCache = []` 并 `safeLog("usage.json 损坏或格式无效，已按空用量记录处理")`；文件不存在置 `[]`。`usageQueue` 初始 `Promise.resolve()`，`enqueueUsage(task)` 把任务串到 `usageQueue.then(task, task)` 并让 `usageQueue = run.catch(() => {})`——即使上一次任务抛错也不阻塞后续任务，且所有读/写操作严格串行。

### 7.2 单价写入规范化与估算算法

- **`normalizePriceRow`（写时严格校验）**：`providerId` / `modelId` trim 后非空字符串；`unit` 必须是 `Object.keys(PRICE_UNITS)` 之一（`image`/`second`/`1k_chars`/`track`/`call`），否则报错并列出可选单位；`price` 必须是 `typeof === "number"` 的有限数且 `>= 0`；`currency` 缺省/空串设 `"CNY"`，否则转字符串 trim 后必须匹配 `/^[A-Z]{3,8}$/`。返回严格五键对象 `{ providerId, modelId, unit, price, currency }`（丢弃输入里的多余字段）。`writePrices` 用 Map（key 为 `providerId + "\u0000" + modelId`，以 NUL 字符分隔防拼接歧义）去重：`dedup.set(key, row)` 后写覆盖先写值，Map 键位置保持第一次插入顺序；原子写 `{ version: 1, prices: next }` 后替换 `pricesCache`。写入用 `writeJsonAtomicSync`（`.pid.<uuid8>.tmp` 临时文件 `writeFileSync` + `renameSync`）。
- **`estimate` 完整伪代码**：

```js
modelKey = typeof modelId === "string" ? modelId.trim() : ""
if (!modelKey || modelKey === "auto") return { configured: false, reason: "auto_model", ... } // textZh AUTO_MODEL_ZH
found = pricesCache.find(p => p.providerId === providerId && p.modelId === modelKey) // 按单一 (providerId, modelId) 精确匹配一次
if (!found) return { configured: false, reason: "no_price", textZh: NO_PRICE_ZH, ... }
countOf = (a) => Number.isSafeInteger(a?.output_count) && a.output_count > 0 ? a.output_count : 1
perTaskQty(one) =
  unit === "1k_chars" 且 (toolName 为 audio_generate/audio_edit) ? max(0.01, round2(String(one?.prompt||"").length/1000))
  : unit === "second" 且 (6 个生成工具之一) ? (durationOf(one) > 0 ? durationOf(one) : null)  // durationOf 读 one.options.duration
  : 1
taskList = Array.isArray(args?.tasks) && args.tasks.length ? args.tasks : null
if (taskList) { sum = 0; for (one of taskList) { q = perTaskQty(one); if (q === null) { sum = NaN; break } sum += q * countOf(one) } quantity = Number.isFinite(sum) ? sum : null }
else { q = perTaskQty(args); quantity = q === null ? null : q * countOf(args) }
// quantity 为 null / 非有限 / <= 0 → { configured: true, reason: "no_quantity", currency, unit, unitPrice, textZh: "已配置单价（…），但本次未指定时长，无法估算费用。", ... }（无 quantity/cost）
// 否则 cost = round2(quantity * unitPrice)，多任务文案条件为 taskList && taskList.length > 1
//   多任务: "预估费用：" + sym + cost + "（共 " + taskList.length + " 个任务，合计 " + qty + " " + 单位 + " × " + sym + 单价 + "/" + 单位 + "）"
//   普通（含无 tasks 的 output_count>1）: "预估费用：" + sym + cost + "（" + qty + " " + 单位 + " × " + sym + 单价 + "/" + 单位 + "）"
```

- **多任务计价与 `output_count` 变化要点**：新版 `estimate` 用 `perTaskQty(one) × countOf(one)` 对每个任务算数量后求和。`perTaskQty` 里 `1k_chars` 仍只对 `audio_generate`/`audio_edit` 生效，`second` 对四个 `*_generate`/`audio_edit`/`video_edit`（共 4 个音视频生成编辑工具，6 个里的全部音视频工具）生效（其余回 1）。`durationOf` 只读该项的 `options.duration`；只要**任一任务**缺有效 `duration`，`sum = NaN` 整批转 `no_quantity`。有非空 `tasks` 且 `taskList.length > 1` 时文案为 `预估费用：¥0.60（共 2 个任务，合计 2 张 × ¥0.30/张）`（英文 `(<N> tasks, total <Q> ...)`）；无 `tasks` 的 `output_count > 1` 只把 `quantity` 乘以 `count` 但文案仍是普通的 `<Q> 单位 × 单价`（`tasks` 只 1 项也用普通文案）。`found` 仍只在估算入口按传入的外层 `providerId` 与 `modelId` 匹配一条单价（tasks 每项不同 `model` 不会逐一换单价查，见已知限制）。
- 注意 `durationOf` 只取 `args.options.duration`（`options` 必须在参数顶层），不读取供应商固定 `duration`——如果模型因为参数固定而不传 `options.duration`，即使模型卡里固定了 5 秒，确认卡也会显示 `no_quantity`（无法估算时长），这是维护者排查「配了时长单价却显示无法估算」时的首要检查点。
- **金额文本精确拼接**：
  - `currencySymbol(currency)`：`"CNY"` → `"¥"`，`"USD"` → `"$"`，其余 `String(currency || "CNY") + " "`（带尾随空格）。
  - `fmtPrice(n)`：转字符串看小数点位置，无小数点或小数位 `< 2` 时 `n.toFixed(2)`，否则原样返回 `String(n)`（如 `0.125` 保留三位，`1.2345` 保留四位）。
  - 正常文案：`textZh = "预估费用：" + sym + cost.toFixed(2) + "（" + fmtQty(quantity) + " " + zhUnit + " × " + sym + fmtPrice(unitPrice) + "/" + zhUnit + "）"`；`textEn` 对应英文单位与括号。`fmtQty` 对整数返回整数字符串，非整数 `String(round2(n))`（所以 `1.20` 千字符显示为 `1.2`）。
  - 无法估算时长文案：`textZh = "已配置单价（" + sym + fmtPrice(unitPrice) + "/" + zhUnit + "），但本次未指定时长，无法估算费用。"`。确认门禁 `buildGenerationApproval` 会把整段费用 `textZh` 截到 260 字符，正常长度远低于该上限。

### 7.3 单位换算与完整算例表

| 场景输入 | 单价配置（默认 CNY） | `quantity` 计算 | `cost` | 输出 `textZh` |
| --- | --- | --- | --- | --- |
| `image_generate`，`output_count: 1` | `unit: "image"`, `price: 0.3` | `1` | `0.3` | `预估费用：¥0.30（1 张 × ¥0.30/张）` |
| `image_edit`，`output_count: 3` | 同上 | `3` | `0.9` | `预估费用：¥0.90（3 张 × ¥0.30/张）` |
| `video_generate`，`output_count: 2`, `options.duration: 4` | `unit: "second"`, `price: 0.5` | `2 × 4 = 8` 秒 | `4` | `预估费用：¥4.00（8 秒 × ¥0.50/秒）` |
| `audio_generate`，`options.duration: 10` | `unit: "second"`, `price: 0.2` | `1 × 10 = 10` 秒（`second` 分支同样覆盖 `audio_*` 工具） | `2` | `预估费用：¥2.00（10 秒 × ¥0.20/秒）` |
| `video_edit`，无 `options.duration` | `unit: "second"`, `price: 0.5` | `null`（`reason: "no_quantity"`） | 无（字段缺席） | `已配置单价（¥0.50/秒），但本次未指定时长，无法估算费用。` |
| `audio_generate`，`prompt` 1230 字符 | `unit: "1k_chars"`, `price: 2` | `1230/1000 = 1.23` 千字符 | `2.46` | `预估费用：¥2.46（1.23 千字符 × ¥2.00/千字符）` |
| `audio_generate`，`prompt: "a"`（1 字符） | `unit: "1k_chars"`, `price: 2` | `max(0.01, round2(0.001)) = 0.01` 千字符 | `0.02` | `预估费用：¥0.02（0.01 千字符 × ¥2.00/千字符）` |
| `audio_edit`，`output_count: 2` | `unit: "track"`, `price: 3` | 非 `1k_chars` 分支，按 `count`：`2` 首 | `6` | `预估费用：¥6.00（2 首 × ¥3.00/首）` |
| `image_generate`，`output_count` 缺省 | `unit: "call"`, `price: 0.15`, `currency: "USD"` | `1` | `0.15` | `预估费用：$0.15（1 次 × $0.15/次）`（币种 CNY 默认以外的符号示例） |
| 显式 `model` 未传且当前激活为 `auto` | 任意价目 | 不匹配单价（`auto_model`） | 不计算 | 提示 Auto 无法匹配单价并指引到「设置 → 生成 → 设置 → 价目表」 |

- 注意确认卡阶段 `count` 默认取 `output_count`（`outputLimit: true` 时模型必填），而音视频按秒分支是 `count * duration`（多份视频按份数乘每份时长）。若 `unit: "1k_chars"` 但工具是 `video_generate`（配置单位与工具类型不匹配），落入 `else` 分支按 `count`（张/份数当量）计算数量，`textZh` 单位文字仍写配置的 `千字符`——因此设置页给模型选单位时应选对类型。

### 7.4 用量入账（`recordUsage`）与汇总算法

- **调用点**：`host/tools.js` 中图像 `work`（图像返回后）与音视频 `work`（音视频落盘后）末尾各调用一次 `recordPricingUsage`，传入 `{ toolName: 具体工具名, args, providerId: (picked.rawProvider || provider)?.id || provider?.id || "", modelId: model（已解析的真实模型 ID）, result: payload, jobId: job?.id, status: "completed" }`。外层 `recordPricingUsage` 包装函数检查 `pricing?.recordUsage` 是否为函数并 `try { await pricing.recordUsage(payload) } catch (e) { log("pricing recordUsage failed: " + 消息) }`——所以缺 `pricing` 或记账抛错都不影响生成返回。
- **入账字段构造（`recordUsage` 内部）**：重新调一次 `estimate({ toolName, args, providerId, modelId })` 得到 `est`（注意这里 `modelId` 是后台 `work` 内的真实模型，所以 Auto 模式实际模型若有单价就能算出钱；而确认卡阶段若传 `auto` 显示 `auto_model`），然后组装：
  - `id: randomUUID()`，`ts: Date.now()`，`tool: String(toolName || "")`，`kind`（`toolName` 前缀 `audio_` → `"audio"`，`video_` → `"video"`，否则 `"image"`）。
  - `providerId: String(providerId || "")`、`modelId: String(modelId || "")`。
  - `quantity: est.quantity ?? countOf(args)`（`est.quantity` 为 `undefined` 如 `no_quantity` 分支时用 `output_count` 或 1 兜底——`est.quantity` 为 `null` 时 `??` 也会触发回退）。
  - `unit: est.unit || (kind === "image" ? "image" : "call")`（无价目表时图像默认单位 `image`、音视频默认 `call`）。
  - `unitPrice: (est.configured && est.unitPrice !== undefined) ? est.unitPrice : null`（`no_quantity` 也属于 `est.configured === true` 且 `unitPrice` 存在，因此未指定时长时 `unitPrice` 仍记数值，但下面 `cost` 为 `null`）。
  - `currency: est.currency || "CNY"`（`est.currency` 在 `configured: false` 的 `no_price`/`auto_model` 分支不存在，回退 `"CNY"`）。
  - `cost: (est.configured && typeof est.cost === "number") ? est.cost : null`、`jobId: jobId || null`、`status: status || "completed"`。
- **持久化与截断**：`enqueueUsage` 内把 `entry` 追加到 `[...ensureUsageLoaded(), entry]`，若长度 `> MAX_USAGE_ENTRIES`（常量 **5000**）则 `slice(list.length - MAX_USAGE_ENTRIES)` 只保留末尾最新 5000 条，原子异步写 `{ version: 1, entries: trimmed }` 后更新 `usageCache`。`readUsage()` 同样经 `enqueueUsage` 返回浅拷贝数组（避免外部直接改缓存）。
- **`usageSummary(now = Date.now())`**：在队列内计算。本地时区起止边界：`dayStart` 为 `new Date(y, m, day).getTime()`、`dayEnd` 为次日 0 点，`monthStart` 为当月 1 日 0 点、`monthEnd` 为下月 1 日 0 点。`bucket(lo, hi)` 遍历所有保留条目，`ts >= lo && ts < hi` 时 `count += 1`（不论 `cost` 是否为 `null`），且仅当 `typeof e.cost === "number" && Number.isFinite(e.cost)` 时累加 `cost`，最终 `cost = round2(cost)`。`byModel` 用 `Map(providerId + "\u0000" + modelId → { providerId, modelId, count, cost, quantity, unit })` 汇总（`unit` 取该键首次遇到条目的 `e.unit || "call"`），把 `cost` 与 `quantity` 各自 `round2` 后按 `b.cost - a.cost || b.count - a.count || a.modelId.localeCompare(b.modelId)` 排序。返回值固定为 `{ currency: "CNY", today, month, total, byModel }`。

## 8. 账户余额适配器与轮询语义

### 8.1 常量、端点与密钥读取

- **默认常量**：`BALANCE_DEFAULT_INTERVAL_MS = 5 * 60 * 1000`（5 分钟）、`BALANCE_DEFAULT_TTL_MS = 5 * 60 * 1000`、`BALANCE_DEFAULT_TIMEOUT_MS = 10000`（10 秒）。`BALANCE_FOOTNOTE` 为 `"仅显示提供官方余额查询接口的供应商；小米 MiMo TTS、OpenCode Go 等未提供公开余额接口的暂不查询。"`。
- **`BALANCE_ADAPTERS`（`Object.freeze` 冻结数组与元素）**：三个适配器对象分别含 `id` / `name` / `ref` / `url` / `kind`：
  - `{ id: "moonshot", name: "Moonshot / Kimi API", ref: "KIMIAPI_API_KEY", url: "https://api.moonshot.cn/v1/users/me/balance", kind: "moonshot" }`
  - `{ id: "deepseek", name: "DeepSeek", ref: "DEEPSEEK_API_KEY", url: "https://api.deepseek.com/user/balance", kind: "deepseek" }`
  - `{ id: "minimax", name: "MiniMax", ref: "MINIMAX_API_KEY", url: "https://api.minimaxi.com/v1/account/balance", kind: "minimax" }`
- **`resolveKey(ref)` 顺序**：若 `options.resolveSecret` 是函数则优先调用它（支持返回字符串或 `{ value }`，测试注入用）；否则 `ctx.get("credentials")?.resolve(ref)` 取 `.value`（兼容字符串返回）；`try/catch` 后回退 `process.env[ref]`（包 `try/catch` 读取）。最终 `String(... || "").trim()` 为空则判定未配置密钥（不发起 fetch）。**注意 poller 的 options 里虽然从路由传入了 `store`（`createBalancePoller({ ctx, store, log, ... })`），但 `balance.js` 源码中没有任何地方读取 `options.store`**——余额密钥引用完全由 `adapter.ref` 固定决定，与生成供应商在 `media.json` 里配置的自定义 `keyRef` 相互独立。

### 8.2 HTTP 请求与响应解析细节

- 每次查询创建一个独立的 `AbortController` 加入 `activeControllers` Set，设置 `setTimeout(() => controller.abort(), timeoutMsLocal)`（`timeoutMsLocal` 取 `adapter.timeoutMs`（有限数值时）否则全局 `timeoutMs`，`> 0` 才设定时器）；fetch 参数为 `{ method: "GET", headers: { Authorization: "Bearer " + key, Accept: "application/json" }, signal: controller.signal }`。`finally` 里清理 timer 并从 `activeControllers` 删除 controller。
- `okHttp` 判定：`res.ok === true` 或 `status` 在 `[200, 300)` 内。非 `okHttp` 时若 `adapter.kind === "minimax"` 先 `await readJsonSafe(res)`（`res.json` 失败返回 `null`）并调 `isMiniMaxAdminError(status, body)`；随后依次判断通用 `status === 401`、`status === 403` 和其他非 2xx。
- **`isMiniMaxAdminError(status, body)` 精确返回条件**（`||` 短路）：`status === 403`；或从 `body.error`（非对象则 `body`）取 `code ?? status_code` 严格等于字符串 `"token_type_mismatch"`；或 `message`（字符串）转小写包含 `"not an admin key"` 或 `"admin key"`（前者已被后者覆盖，代码两行都写）；或 `status === 401 && (type === "permission_error" || code === 2049)`（此处 `code` 可能是数字 `2049` 或字符串，注意代码用严格相等 `code === 2049`，仅数字 2049 命中）。因此 MiniMax 普通 key 常见的 HTTP 403 `token_type_mismatch` 稳定落入 `unsupported`（「需管理员密钥」）。
- **`numOrNull` 解析**：有限数字直接返回；非空 trim 字符串 `Number(value)` 有限时转成数字（DeepSeek 官方 `total_balance` 返回字符串 `"12.34"` 因此能被正确解析），其余返回 `null`。
- **三个 kind 的字段读取细节**：
  - `moonshot`：`json.code !== undefined && Number(json.code) !== 0` 报业务错误；`d = (json.data 且为对象) ? json.data : json`；`avail = numOrNull(d.available_balance)`、`voucher = numOrNull(d.voucher_balance)`、`cash = numOrNull(d.cash_balance)`；`parts` 依序 push `"赠送 " + formatBalanceMoney(voucher, "CNY")` 与 `"现金 " + ...`（仅非 null 字段）；`avail === null && parts.length === 0` 报缺少余额字段，否则 `okItem(adapter, "CNY", avail, parts.join(" · "), fetchedAt)`。若 `avail` 为 null 但有 voucher/cash 明细，`amount` 记 `null`、`display` 为 `""`，仍有 `detail`。
  - `deepseek`：`infos` 非数组按 `[]`；`entry = infos.find(x => x && x.currency === "CNY") || infos[0]`；空或非对象报缺少余额信息；`currency = String(entry.currency || "CNY")`；`total = numOrNull(entry.total_balance)`、`granted`、`topped`（`topped_up_balance`）；三者全为 `null` 报错；`parts` 为 `"赠送 ..."` 与 `"充值 ..."`（用对应 `currency` 格式化）；`okItem` 的 `amount` 取 `total !== null ? total : granted`。
  - `minimax`（2xx 且 `readJsonSafe` 返回对象）：`mbody = (json.data 为对象) ? { ...json.data, ...json } : json`（根字段覆盖 data 同名字段）；`bal = numOrNull(mbody.balance) ?? numOrNull(mbody.available_balance) ?? numOrNull(mbody.total_balance)`；`currency = typeof mbody.currency === "string" && mbody.currency ? mbody.currency : "CNY"`；直接 `okItem(adapter, currency, bal, "", fetchedAt)`（`bal` 为 null 也返回 `ok`）。若 2xx 但 `readJsonSafe` 非对象：MiniMax 特判 `return okItem(adapter, "CNY", null, "", fetchedAt)`，其他两家返回 `error`「返回数据格式异常」。
- **`okItem` / `failItem` 与 `cleanItem` 字段白名单**：`okItem` 内部生成 `{ id, name, status: "ok", currency, amount: amount === null ? null : amount, display: amount === null ? "" : formatBalanceMoney(amount, currency), detail: detail || "", fetchedAt }`；`failItem` 为 `{ id, name, status, error: String(message || ""), fetchedAt }`。快照生成前 `cleanItem` 对 `ok` 项只挑上述 9 个字段（`id, name, status, currency, amount, display, detail, fetchedAt`），非 `ok` 项强制 `status` 归一为 `"unsupported"` 或 `"error"` 并只保留 `{ id, name, status, error: String(...), fetchedAt }`。`fetch` 的 catch 捕获 abort 时返回 `failItem(adapter, "error", aborted ? "查询超时或已取消" : "网络请求异常", now())`（此时 `fetchedAt` 用捕获时刻 `now()` 而非发起时刻）。

### 8.3 轮询调度、快照与前端协作

- **定时器**：构造时若 `intervalMs > 0` 且 `setIv` 可用则 `setIv(() => { refreshAll({ force: true }).catch(() => safeLog("balance: timer refresh failed")) }, intervalMs)`，并对 timer 调 `unref?.()`；创建 timer 本身包 `try/catch`，失败置 `timer = null` 不抛崩。
- **`refreshAll(opts)`**：已 `disposed` 返回 `Promise.resolve(snapshot())`；`inFlight` 非空直接返回同一 Promise 对象（测试断言 `pA === pB` 严格相等）；`force = Boolean(opts?.force)`；非 force 且 `updatedAt > 0 && (now() - lastCompletedAt) < ttlMs` 返回当前缓存快照。否则 `task = runRefresh()` 赋给 `inFlight`，并在 `task.then(clearTask, clearTask)` 中当 `inFlight === task` 时清空。`runRefresh` 内 `Promise.all(adapters.map(a => queryAdapter(a).catch(() => failItem(a, "error", "查询异常", now()))))`——每个适配器即便抛未捕获异常也被单独兜底为 `error`，若整体意外抛错则外层 catch 记固定日志 `balance: refresh failed` 并返回旧 `snapshot()`。成功完成后更新 `items`、令 `updatedAt = now()` 与 `lastCompletedAt = now()`。
- **`snapshot()` 顶层字段**：`{ ok: true, updatedAt: updatedAt || null, intervalMs, items: safeItems, unsupported: safeItems.filter(i => i.status === "unsupported").map(i => ({ id: i.id, name: i.name, reason: i.error || "" })), footnote: BALANCE_FOOTNOTE }`（全部为新构造对象/数组，外部无法直接修改 poller 内部 `items`）。
- **`dispose()`**：幂等置 `disposed = true`，`clearIv(timer)` 清定时器置 `null`，遍历 `activeControllers` 调用 `abort()` 并清空 Set；此后 `refreshAll` 立即返回当前快照不再发请求（在途查询若已 resolve 也会在 `runRefresh` 里检查 `if (disposed) return snapshot()` 而不覆盖缓存）。
- **前端轮询器参数配合**：前端 `BalanceGroupCard` 首次挂载与每 60 秒定时器都调 `loadRef.current(false)`（请求 `/balance` 无 `?refresh=1`）——在非 force 情况下由宿主 5 分钟 TTL 挡住不必要的上游请求，所以前端 60 秒打一次本地路由大多直接命中缓存、几乎零上游流量；只有用户点「刷新」按钮传 `force = true` 时才请求 `/balance?refresh=1` 绕过宿主 TTL 强制查询官方接口。前端 `loadRef` 用 `busyRef.current` 防止上一次请求未返回时并发重入，`aliveRef.current` 保证卸载后不再 `setState`。

## 9. HTTP 路由 API 参考

### 9.1 路由注册与安全包装（`host/http-util.js`）

所有生成路由通过 `registerPrivateRoute(ctx, routeSpec)` 注册：`ctx.webServer.register({ ...routeSpec, auth: "required", async handler(req, res, peer) { ... } })`。包装层在调用业务 handler 前执行 `routeAccessRejection(ctx, req, peer)`：

- 若 `peer !== undefined`（宿主传入对端主体对象）：检查 `peer.signal?.aborted`（已中止按未认证返回 401）及 `peer.principal?.kind === "owner"`（非 owner 返回 403，通过返回 `undefined` 表示放行）。
- 若 `peer === undefined`：尝试 `ctx.get("connection")`：若有 `admit` 方法则调用 `admission = connection.admit(req)`，若返回 `admission.rejection` 为 401/403 直接返回该状态，若 `admission.peer` 存在则对该 peer 跑 `peerRejection`；否则若有 `requestRejection` 方法则调用并允许其结果为 `undefined`/401/403。任何 `try` 内异常被吞掉并继续向下返回 **503**（fail-closed）。
- 拒绝时统一返回 `sendJson(res, status, { ok: false, error: status === 401 ? "unauthorized" : status === 403 ? "forbidden" : "DSH authentication unavailable" })`。因此调用方必须携带 DSH 同源会话认证凭据（浏览器 `fetch` 传 `credentials: "same-origin"`）。

`assertLocalRequest(storeLike, req, write)` 的精确规则（用于 `/config`、`/balance`、`/pricing`、`/usage`、`/confirmations`）：

1. `Host` 头缺失（trim 后空串）：抛 `status: 403`（`missing Host header`）。解析 `requestHostName` 取小写并去 IPv6 方括号。`allowed` Set 初始 `{ "127.0.0.1", "localhost", "::1" }`，再加入 `process.env.DSH_WEB_URL` 与 `storeLike.webOriginHost` 各自 `new URL(...).hostname.toLowerCase()`（解析失败忽略；`webOriginHost` 在 `registerGenerationRoutes` 初始化时从 `new URL(ctx.webServer.getOrigin()).hostname` 取得，失败为 `""`）。
2. 放行条件：`allowed.has(hostName) || isIP(hostName) !== 0`——即除了白名单主机名外，**任何 IPv4/IPv6 字面量 Host 都放行**；既不是白名单主机名又不是 IP 字面量时抛 403 `unexpected Host header`。
3. `req.headers.origin !== undefined` 时：`new URL(String(origin))` 解析失败抛 403 `invalid Origin`；`originUrl.host.toLowerCase() !== String(req.headers.host || "").toLowerCase()`（要求含端口部分与 Host 完全一致）抛 403 `cross-origin request rejected`。
4. `sec-fetch-site` 存在且既不是 `"same-origin"` 也不是 `"none"` → 抛 403 `cross-site request rejected`（因此跨站 fetch/form 提交被拦截）。
5. `write === true`（PUT）时：`content-type` 转小写不以 `"application/json"` 开头 → 抛 **415** `content-type must be application/json`。

`readBody(req, maxBytes = 8 * 1024 * 1024)`：支持 async iterable 流或事件式 request，累计字节超过 8 MiB 立即抛 `{ status: 413 }`（`request body too large`）；空体或纯空白返回 `{}`；`JSON.parse` 失败抛 `{ status: 400 }`（`invalid JSON body`）。`sendJson` 写 `Content-Type: application/json; charset=utf-8` 与 `Cache-Control: no-store`。

### 9.2 端点总表与行为契约

以下路径均省略前缀 `/api/dsh-multimodal-support`（导出常量 `API_PREFIX`）。所有路由都是 `auth: "required"` 私有路由；`kind` 为 `ctx.webServer.register` 的匹配模式。

| 方法与路径 | `kind`（path） | `assertLocalRequest` | 请求参数 / Body | 200 响应 Body | 业务/方法错误码 |
| --- | --- | --- | --- | --- | --- |
| `GET /config` | `exact`（`/config`） | `false`（read） | 无 | `{ ok: true, config: await store.publicView() }` | 非 GET/PUT → **405** `{ ok: false, error: "Method not allowed." }` |
| `PUT /config` | `exact`（`/config`） | `true`（write） | JSON body；若 `typeof body.section === "string" && body.section` 非空 → `store.save(body.section, body.config)`，否则 → `store.saveV2(body)` | `{ ok: true, config: <保存后返回的脱敏视图> }`（注意 `store.save`/`saveV2` 内部最终返回的都是 `publicView`） | 非 GET/PUT → 405；`store.save`/`saveV2` 抛错按其 `error.status`（无则默认 **400**）返回 `{ ok: false, error: error?.message  或  "Configuration request failed." }`（5xx 额外 `log("config route error")`）；`assertLocalRequest` 抛错同样走该 catch 按其 `status`（如 403/415）返回 |
| `GET` 或 `HEAD /files/<token>` | `prefix`（`/files`） | 不调用 | URL 路径末段 `token`（`decodeURIComponent` 尝试解码，异常用原串）交 `signer.verify`；请求头可带 `Range` | 200 全量流或 206 区间流（`HEAD` 只发头不发体）；响应头 `Content-Type`（`FILE_MIME` 表）、`Accept-Ranges: bytes`、`Content-Length`、`Content-Disposition: inline; filename="<安全文件名>"`、`Cache-Control: private, max-age=3600`、`X-Content-Type-Options: nosniff`（206 加 `Content-Range`） | 非 GET/HEAD → 405；token 验签失败、MIME 扩展名不在 `FILE_MIME`、文件打开失败（`ENOENT`/`ENOTDIR`/`EISDIR`）或非普通文件 → **404** `File not found.`；`rangeOf` 返回 `null`（非法 range 语法） → **416** 带 `Content-Range: bytes */<size>`；流已发送头部后的错误销毁连接，否则 500 `Could not read file.` |
| `GET /confirmations/<id>` | `prefix`（`/confirmations`） | `false` | `pathname`（去查询串）去掉 `API_PREFIX + "/confirmations/"` 得 `id` 并 `decodeURIComponent`（catch 忽略）；查 `confirmations` Map 的 `.get(id)` | `{ ok: true, confirmation: <payload> }` | 非 GET → **405** `Method not allowed.`（在 `assertLocalRequest` 之后判 method；裸 `/confirmations` 或空 `id` → 404）；`id` 未找到或 `confirmations` Map 未传 → **404** `{ ok: false, error: "Confirmation not found." }`；本地校验失败按其 403（`Forbidden.`）/4xx（`Request rejected.`）脱敏返回；其他异常 `log("confirmation route error")` 返回 **500** `"Confirmation request failed."` |
| `GET /balance` | `exact`（`/balance`） | `false` | 查询串解析 `new URLSearchParams(query).get("refresh") === "1"` 决定 `force` | `poller.refreshAll({ force })` 返回的快照（直接作为响应体，顶层带 `ok: true`） | 非 GET → 405（返回 `{ ok: false, error: "Method not allowed." }`）；catch 到 `error.status` 为 4xx → 返回该状态，`error` 文案脱敏为 403 时 `"Forbidden."`、其他 4xx `"Request rejected."`；5xx 记 `balance route error` 返回 500 `"Balance query failed."` |
| `GET /pricing` | `exact`（`/pricing`） | `false` | 无 | `{ ok: true, prices: Array.isArray(prices) ? prices : [], units: await resolvePriceUnits() }`（`resolvePriceUnits` 动态 `import("./pricing.js")` 取 `PRICE_UNITS`，失败用内置同结构默认表并缓存结果） | 非 GET/PUT → 405；`pricing` store 缺失时 GET 容错 `prices: []`；本地校验或内部异常按其 `status` 处理（4xx 错误文案脱敏，5xx 记 `pricing route error` 返回 500 `"Pricing request failed."`） |
| `PUT /pricing` | `exact`（`/pricing`） | `true` | `{ prices: [...] }` | `{ ok: true, prices: nextPrices }`（规范化去重后的数组） | `!pricing 或 typeof pricing.writePrices !== "function"` → **503** `"Pricing store unavailable."`（在 try 内直接返回，不走 catch）；`!body  或  !Array.isArray(body.prices)` → **400** `Invalid prices payload.`；`writePrices` 抛错单独 `try/catch` 返回 **400** `{ ok: false, error: String(err?.message  或  "Invalid prices.") }`（保证无堆栈）；非 GET/PUT → 405 |
| `GET /usage` | `exact`（`/usage`） | `false` | 无 | `{ ok: true, summary: 非空 summary 或 EMPTY_USAGE_SUMMARY }`，其中 `summary = 有 usageSummary 则 await pricing.usageSummary() 否则取 EMPTY_USAGE_SUMMARY` | 非 GET → 405；异常按 4xx/500 同上处理（记 `usage route error`）；`pricing` store 缺失时返回 200 + `EMPTY_USAGE_SUMMARY`（`Object.freeze` 常量：`{ currency: "CNY", today: {cost:0,count:0}, month: {...}, total: {...}, byModel: Object.freeze([]) }`，各子对象也冻结） |
| `GET /bridge/models` | `exact`（`/bridge/models`，`host/bridge-models.js` 由**桥接组件** `dsh-multimodal` 注册，而非生成组件） | `false` | 无 | `{ ok: true, models: [{ provider, providerName, id, name, declared }], unavailable }`（`declared ⊆ text/image/audio/video/pdf`；无模型/无 llm 服务时 `models: []` 且 `unavailable: true`） | 非 GET → **405**；内部异常 → 500；鉴权失败按 `registerPrivateRoute` 401/403/503 |
| `GET` 或 `HEAD /pdfjs/<asset>` | `prefix`（`/api/dsh-multimodal-support/pdfjs`，常量 `PDFJS_BASE_PATH`） | 不调用 | 路径后缀去掉前缀 `/pdfjs/` 后作为相对路径（先尝试 decode） | 200/206 或对应静态流（`pdfjs-static.js` 内实现）带 MIME（`.mjs` → `text/javascript; charset=utf-8`、`.wasm` → `application/wasm`、`.bcmap` 等 → `application/octet-stream`）、`Cache-Control: private, max-age=86400, immutable`、`X-Content-Type-Options: nosniff` | 非 GET/HEAD → 405（`Allow: GET, HEAD`，空体 `res.end()`）；不含 `/pdfjs/` 前缀或 `isAllowedPdfjsAsset` 不通过或 `realpath` 越界 → 404 `Not found.`；文件读取失败 → 404 |

### 9.3 预览签名令牌（`createPreviewSigner`）细节

- **令牌格式**：`payload = Buffer.from(JSON.stringify({ p: path.resolve(file) }), "utf8").toString("base64url")`；签名 `sig = createHmac("sha256", key).update(payload).digest("base64url")`；最终 token 为 `payload + "." + sig`（两段用英文句点连接，均不含需 URL 转义的字符，但生成 URL 时插件仍调用 `encodeURIComponent`）。
- **校验（`verify(token)`）**：必须恰有 2 段；对第 1 段算 HMAC-SHA256 摘要 `expected`，把第 2 段按 base64url 解码为 `actual`；先比长度（不等直接返回 `""` 防止 timingSafeEqual 抛错）再用 `timingSafeEqual(actual, expected)` 常量时间比较；通过后解析第 1 段 JSON 并只接受 `typeof parsed.p === "string" && path.isAbsolute(parsed.p)` 的路径，否则返回 `""`。token 本身**无过期时间**（有效期取决于密钥文件是否更换与目标文件是否存在），权限完全由路由层认证与文件存在性保证。注意 `signer.verify` 返回的是磁盘绝对路径，`/files` 路由没有再限制该路径必须位于生成目录内——但因为攻击者无法在不掌握 `.preview-key` 的前提下伪造合法签名，只有持有有效 token 的客户端能读到对应文件（且扩展名与 MIME 在 `FILE_MIME` 白名单内）。
- **Range 解析（`rangeOf`）**：支持单段 `bytes=start-end` 或后缀 `bytes=-suffix`；`start >= size`、`end < start`、语法不匹配或后缀 `<= 0` 返回 `null`（416）；合法 `start` 非负整数且 `< size`，`end` 缺省取 `size - 1`，超出则夹紧到 `size - 1`。文件大小为 0（`size < 1`）时返回 `{ start: 0, end: -1 }`（空文件处理）。

### 9.4 PDF.js 静态白名单（`host/pdfjs-static.js`）

`isAllowedPdfjsAsset(relPath)` 要求：字符串、非空、长度 `<= 200`、不以 `/` 开头、不含反斜杠与 NUL（`\u0000`）；按 `/` 分段后每段都不能是 `""`、`"."`、`".."`。随后必须命中 `ALLOWED_EXACT`（`pdf.min.mjs`、`pdf.worker.min.mjs`、`image_decoders/pdf.image_decoders.min.mjs`）或三个正则之一：`/^cmaps\/[A-Za-z0-9._-]+\.bcmap$/`、`/^standard_fonts\/[A-Za-z0-9._-]+\.(?:pfb|ttf)$/`、`/^wasm\/[A-Za-z0-9._-]+\.(?:wasm|js)$/`。路由在 `isAllowedPdfjsAsset` 之外还用 `realpath` 解析文件与 vendorRoot 复核路径前缀包含关系，防止符号链接指向 vendor 目录外的文件。路由与默认 vendor 根目录（`new URL("../vendor/pdfjs/", import.meta.url)`）的 `options.vendorRoot` 覆盖都只在 `registerGenerationRoutes` 内挂载一次。

### 9.5 调用示例（浏览器同源）

```js
// 添加一条单价（整表替换：先 GET 再拼新数组 PUT）
const cur = await (await fetch("/api/dsh-multimodal-support/pricing", { credentials: "same-origin" })).json()
const next = [...cur.prices, { providerId: "mimo-tts", modelId: "mimo-v2.5-tts", unit: "call", price: 0, currency: "CNY" }]
const saved = await (await fetch("/api/dsh-multimodal-support/pricing", {
  method: "PUT", credentials: "same-origin",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ prices: next })
})).json()

// 修改确认超时为 60 秒（v2 部分补丁；saveSections 保留其他 behavior 键）
await fetch("/api/dsh-multimodal-support/config", {
  method: "PUT", credentials: "same-origin",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ behavior: { confirmation: { timeoutSeconds: 60 } } })
})
```

注意上面确认补丁只传 `confirmation: { timeoutSeconds: 60 }` 时，`saveSections` 的 `behavior` 合并是**浅合并**（`nextBehavior = { ...current.behavior, ...patch.behavior }`）：`confirmation` 整个子对象会被替换成 `{ timeoutSeconds: 60 }`，而门禁读取器对缺失的布尔字段有 `!== false` 默认 `true` 兜底，`skipModels` 非字符串时回退默认 `"mimo-tts, mimo-v2.5-tts"`。因此若你只想改 `timeoutSeconds` 但希望保留自定义过的 `skipModels`，应先把 `media.json` 里已有的 `confirmation` 对象展开一起带上（前端 `ConfirmationSettingsCard` 的 `save` 就是这么做的：`const next = { ...current, ...patch }` 后提交完整 `confirmation`）。

## 10. 自带运行时技能注册与释放

### 10.1 注册参数与调用路径

- **挂载调用**：`mountOptionalService("skills", (target) => { const registry = target.skills; if (!registry || typeof registry.register !== "function") return () => {}; const dispose = registry.register({ name: GENERATION_INVOCATION_SKILL.name, description: GENERATION_INVOCATION_SKILL.description, whenToUse: GENERATION_INVOCATION_SKILL.whenToUse, content: GENERATION_INVOCATION_SKILL.content, source: "bundled", provider: "dsh-multimodal-support" }); return () => { try { dispose?.() } catch {} } })`（`host/generation.js` 342–354 行）。`GENERATION_INVOCATION_SKILL` 从 `prompts/profiles.js` 导入，是单一对象常量（不是动态拼接，内容与测试断言严格 `===` 相等）。
- **参数含义**：`source: "bundled"` 告知技能目录这是一条随插件/包捆绑的内置来源技能（区别于用户目录技能）；`provider: "dsh-multimodal-support"` 标记来源插件包 id（用于归属与冲突区分）；`name` 为 kebab-case `"media-generation"`；`whenToUse` 补充何时加载的简短中文条件，供目录路由参考。注册返回的 disposer 由外层返回的箭头函数包裹并在调用时容错执行。
- **两条挂载通道与释放时机**（见 1.4 节 `mountOptionalService`）：
  - 宿主支持 `ctx.inject`：走 `ctx.inject(["skills"], cb)`。Cordis 保证 `skills` 服务就绪后调用 `cb`，服务重新加载/插件卸载时调用 `cb` 返回的清理函数（即释放该技能）。因此插件 `applyGeneration.dispose()` 本身不再重复调用该技能 disposer（因为它没 push 到 `disposers`），依赖 Cordis inject 上下文销毁来触发。
  - 宿主无 `ctx.inject` 但有 `ctx.skills`：同步调用 `mount(ctx)` 并把其返回的清理函数 push 进 `disposers`，在 `gen.dispose()` 时执行（`gen-invocation-skill.test.js` 第 1 个用例即此路径，断言 `disposed === 1`）。第 2 个用例模拟 `ctx.inject` 调用 `cb(ctx)` 验证 inject 通道也能正确注册 1 条并在销毁后正常清理。

### 10.2 正文内容与加载契约

- **常量与实测规模**：`GENERATION_INVOCATION_SKILL` 的 `description` 更新为含调用规则说明的长描述（结尾明确「加载本技能了解调用规则：先由工具返回提问规则、模型自主提问、带 preferences 提交、多级确认卡允许、后台并发任务与多任务同时提交」），`whenToUse` 不变。`content` 首行标题 `# 多模态生成（media generation）申请生成流程`，实测 **`length = 2005` 个 UTF-16 码元、`split("\n")` 为 31 行、UTF-8 3878 字节**，包含 **5 个二级小节**。注册参数仍是 `{ name, description, whenToUse, content, source: "bundled", provider: "dsh-multimodal-support" }`，测试断言常量全等。
- **5 个二级小节内容要点**：① `## 工具（8 个）`：图像 2 + 音频 2 + 视频 2 个生成工具加设置工具 `image_settings`、`media_settings`（共 8 个名字），引导段说明工具是首选生成方式、禁止本地脚本/ffmpeg 替代、工具不可见时让用户去「设置 → 生成」检查且不要假装调用。② `## 申请生成流程（按顺序）`：编号 1–8 步——1 先读设置（`image_settings`/`media_settings`，`needsSettings` 应用后下一步重试）；2 握手拿提问规则（不带 `preferences` 直调，返回 `needs_questions` 与 `rules`）；3 模型自主提问（按 `rules.questions` 调一次 `ask_user_question`，可调措辞/省略已明确项，用户说直接生成则跳过；推荐项放第一并保留 `（推荐）`）；4 带 `preferences` 提交申请（答案整理成对象连同最终参数重调；已明确或要求直接生成传 `{ skipped: true }`）；5 多级确认卡（每次申请单独确认；一级数量/模型/费用或未配置提示/超时，二级展开完整提示词与参数；点「允许执行」后直接提交，无需再等文字同意）；6 后台任务（立即返回 `{ status: "running", jobId, count, hint }`，自动通知，可继续做事，`job_kill` 取消/批量取消整批）；7 拒绝/取消/超时（不得自行重试绕过，立即 `ask_user_question` 三选项卡并按选择行动）；8 申请规则（每次工具调用都是一次独立申请、单独确认、不跨调用复用；所有任务放进同一次申请；用量只记实际成功生成的任务，失败/取消/未提交不计）。③ `## 多张图片与多任务同时提交`：`tasks` 任意数量（至少 1 个）并发一个 jobId 逐项列结果、`output_count` 任意正整数（默认 1，无上限）同提示词多张、音视频也支持 `tasks`、`output_index`/`batch_confirmation` 已弃用不要传。④ `## 免费模型`：小米 MiMo TTS 三模型免费免确认可不限次数直接调用，但**仍按规则先问偏好**，用户已明确可传 `{ skipped: true }`。⑤ `## 详细用法在哪里`：明确写明各工具参数、供应商/模型选项、MiMo TTS 音色与 Auto 键、画幅×分辨率→size 对照表、完整示例与常见错误见文档 **`docs/README.zh.md`「媒体生成子系统」与 `docs/DETAIL.md`**，以及工具 description 与 settings 的 `hint`；并注明「当次调用的提问模板与 `sizeTable` 以工具返回的 `rules` 为准」。
- **分工边界**：技能只承载**简明调用规则**，详细参数表、提问模板、`sizeTable` 数值、示例与常见错误以本文件（`docs/DETAIL.md`）和 `docs/README.zh.md` 媒体生成章节为准。技能不在磁盘写任何 SKILL.md 文件，宿主无 `skills` 服务或 `register` 抛错时 8 个工具照常挂载（`gen-invocation-skill.test.js` 3 项断言验证新常量、无 `vocallback` 拼写、dispose 注销与无服务容错）。

## 11. 工具清单与参数参考

插件在宿主侧共注册 **14 个**工具：桥接组件行注册 6 个媒体读取工具，生成组件行注册 8 个生成/设置工具。`package.json` 描述中的「8 tools」专指生成子系统的 8 个工具；媒体读取工具不算在内。

### 11.1 工具总表（参数、超时与返回契约）

| 工具名 | 所属行 | `timeoutMs` | 主要参数（schema 约束） | 成功输出（`render` / `presentationMeta`） |
| --- | --- | --- | --- | --- |
| `read_video` | `dsh-multimodal` | 30000 | `file_path`（string 必填，`additionalProperties: false`） | `TEXT_RESULT`：`<path>/<type>/<content>` 信封 + 内部标记文本；预览元数据由客户端读取工具视图处理 |
| `read_audio` | `dsh-multimodal` | 30000 | 同 `read_video`（扩展名限 `.mp3/.wav/.m4a/.aac`） | 同上 |
| `read_pdf` | `dsh-multimodal` | 30000 | `file_path`（string 必填） | 同上；另声明 `presentCall` 返回 `{ card: "generic", title: "Read PDF " + file_path, kind: "read", rawInput }` |
| `view_video`（兼容别名） | `dsh-multimodal` | 30000 | `path`（string 必填） | 同 `read_video` |
| `listen_audio`（兼容别名） | `dsh-multimodal` | 30000 | `path`（string 必填） | 同 `read_audio` |
| `load_media` | `dsh-multimodal` | 30000 | `file_path` 与 `path` 均为可选 string（`additionalProperties: false`，运行时至少传其一，否则抛 `file_path is required`） | 按扩展名分发 `runMediaTool(info.kind, ...)` |
| `image_settings` | `dsh-multimodal-generation` | 15000 | `refresh`（boolean，强制全量快照）、`model`（string，查询候选模型详情；须在允许范围内） | `output` object（`additionalProperties: true`），`render` 输出 `JSON.stringify(value)` 单文本块；`presentationMeta` 无（对象未定义） |
| `media_settings` | `dsh-multimodal-generation` | 15000 | `kind`（enum `audio` / `video`）、`model`（string，`minLength: 1`、`maxLength: 256`；传 `model` 时必填 `kind`）、`refresh`（boolean） | `{ audio?: {...}, video?: {...} }` JSON 文本；无媒体预览 |
| `image_generate` | `dsh-multimodal-generation` | 360000 | `commonImageProps`（`additionalProperties: false`，见 11.2） | `status: "running"` → 后台提交文本；`needsSettings` / `batch_confirmation` → JSON 文本；成功 → Markdown 图片签名 URL 文本 + 本地路径文本 +（可选 note / `任务 ID`）+（若有 `image`）`image` 块；`presentationMeta` 在 `path` 存在且非 `needsSettings` 且非 `running` 时返回 `{ dshMultimodalImage: { path, url } }` |
| `image_edit` | `dsh-multimodal-generation` | 360000 | `commonImageProps`（含 `output_count` 任意正整数、`tasks` 任意数量 ≥ 1、`preferences`）+ `images`（array `minItems: 1` `maxItems: 16`；顶层 `required` 为空，预检 `prepareOne` 强制非空） | 同 `image_generate`；握手返回 `needs_questions` JSON 文本（见下） |
| `audio_generate` | `dsh-multimodal-generation` | 240000 | `outputParameters` + `prompt` + `model` + `options` + `inspect_result`（`additionalProperties: false`，见 11.3） | `running` → 后台文本；`needsSettings` / `batch_confirmation` → JSON；`inspect_result: true` → `{ path }` JSON 文本，否则 `<label>本地路径：<path>`；若有 `file` 附 `{ type: "file", attachment }`。`presentationMeta` 非 running 且无 `path`/`needsSettings`/`batch_confirmation` 时返回 null，否则返回 `{ dshMultimodalMedia: { kind, token, url, contentType?, durationSeconds? } }` |
| `audio_edit` | `dsh-multimodal-generation` | 240000 | 同 `audio_generate`（含 `tasks`/`preferences`）；顶层 `required: ["audios"]` **已移除**，由 `checkMediaRefs` 在预检中要求每项 `audios`；`audios` 数组 `maxItems` 10 | 同 `audio_generate` |
| `video_generate` | `dsh-multimodal-generation` | 900000 | 同 `audio_generate`（无 `audios`） | 同 `audio_generate`（`kind: "video"`） |
| `video_edit` | `dsh-multimodal-generation` | 900000 | 顶层 `anyOf` **已移除**（全部参数只在 `properties` 且 `additionalProperties: false`）；改由 `checkMediaRefs` 在单任务/每个 `tasks` 项检查 `images` 或 `videos` 至少其一；`image_mode` enum 三值；`tasks`/`preferences` | 同 `video_generate` |

### 11.2 图像生成工具参数（`commonImageProps` 与 `outputParameters`）

- **`outputParameters` 与新增参数**：`output_count`（integer，`minimum: 1`，无 `maximum`，可选默认 1）、`output_index`（integer，`minimum: 1`，**deprecated and ignored**）、`batch_confirmation`（string，**deprecated and ignored，不再有两步确认**）。新增 `tasks`（array，`minItems: 1`，无 `maxItems`，`items.additionalProperties: true`）与 `preferences`（object，`additionalProperties: true`），三者均在 6 个生成工具的 `properties` 中（顶层 `additionalProperties: false` 下也能合法传入）。图像与音视频 `output` schema 新增 `rules`、`tool`、`count`、`total`、`succeeded`、`items` 属性，`render` 遇到 `status === "needs_questions"` 直接返回 `JSON.stringify(value)` 单文本块（批量 `items` 走多块渲染，见第 6 章）。6 个音视频工具参数中 `required` 键已全部省略（支持无 prompt/无参考参数的首次握手调用）。
- **`commonImageProps`**：`prompt`（string，预设含槽位时只传槽位文本，固定模板省略；保留图中逐字文本引号与限制）、`negative_prompt`（string，仅不支持预设且模型支持 negative prompt 时生效）、`size`（string，如 `"1024x1536"` 或宽高比/档位，仅 `sizeMode === "auto"` 接受）、`quality`（string，来自 `settings.qualityOptions`，仅 `qualityMode === "auto"` 接受）、`model`（string，Model Auto 的 `image_generate` 必填；固定模式省略或传精确激活 ID）、`provider`（string，与激活供应商 id 或 name 的一致性校验）、`params`（object，`additionalProperties: true`，用于 `settings.params` 里的工作流参数）。
- **图像工作流参数过滤**：`settingsPayload` 中 `workflowParams` 会过滤掉 `param.expose === false` 的参数，输出为 `{ name, type（INT 或原 type）, options?, description?, default?（候选详情时才带） }` 列表；`NUMERIC_ROLES`（`width`、`height`、`seed`、`steps`、`batch_size`）即便 schema 标 `STRING` 也映射成 `INT` 提示给模型。

### 11.3 音视频生成工具参数与 description 契约

- **参数细节**：`prompt`（string，语音时是台词或预设槽位，音乐/音效是风格描述）、`model`（string，`minLength: 1`、`maxLength: 256`；Auto 必填精确 ID，固定模式省略）、`options`（object，`additionalProperties: true`——允许任意键过 schema，但 `mergeCallOptions` 运行时只放行 `settings.options` 里列出的 Auto 键并校验值）、`inspect_result`（boolean，仅用户明确要求检查成品时传 `true`）。
- **工具 description 中的重要模型约束**（维护者改 description 时不要删掉，行为测试会抽查）：明确「For text-only creation use ... / For reference-guided creation or editing use ...」分工；先 `media_settings` 且 `needsSettings` 未提交；`outputLimitDescription`；Model Auto 精确 ID、禁止自行换供应商；遵循 `settings.promptGuide`、`promptOptimization: false` 保留用户原话；`video_generate` 额外提示「看已有视频用 `read_video`、模型无原生视频时用 `ffmpeg` 抽帧 + `read_image`、简单标题/图表/页面动画更适合确定性代码生成」；结尾统一要求「除非用户明确要求分析结果（此时传 `inspect_result: true` 获取路径再读取），不要主动打开、转写或评价结果」加上后台与审批后缀。
- **`mergeCallOptions` 报错转换**：`mergeCallOptions` 内部调用 `mediaOptions(rawOptions, detail.resolved.autoSpec, false)`，捕获到 `optionError`（`status: 400` 的 `Unsupported option` / `Invalid value`）后转换成普通 Error：`Media settings mismatch (not submitted): <原错误消息>`。这意味着这些参数错误在消息开头就标明「未提交」，配合工具 description 不会触发盲目扣费重试（但在 `output-auth` 的 `isRetryable` 中，由于这类普通 Error 没有 `submissionState`，会被判为可重试 `failed` 而非 `blocked`——不过模型 description 已明确 `Media settings mismatch` 应修正参数，而不是原样重试）。

### 11.4 参考素材与协议参数边界速查

| 常量（定义位置） | 值 | 作用位置 |
| --- | --- | --- |
| `MAX_REF_COUNT`（`host/tools.js`） | `16` | `loadImageReferences` 参考图实际张数上限（本地+URL 合计） |
| `MAX_REF_BYTES`（`host/tools.js`） | `15 * 1024 * 1024`（15 MiB） | 单张参考图下载/读取字节上限 |
| `MAX_REF_TOTAL`（`host/tools.js`） | `48 * 1024 * 1024`（48 MiB） | 单次工具调用全部参考图累计字节上限 |
| `VIDEO_IMAGE_MAX_COUNT`（`providers/media-presets.js`） | `30` | 视频工具 `images` JSON Schema `maxItems` 与预检数组上限（注意比实际加载 16 大，超过 16 会在后台下载阶段失败） |
| `MAX_AUDIO_REFERENCES`（`providers/media-presets.js`） | `10` | `audio_edit` 的 `audios` Schema 数量上限（MiMo 克隆生成器进一步只用 1 段） |
| `MAX_VIDEO_REFERENCES`（`providers/media-presets.js`） | `10` | `video_edit` 的 `videos` Schema 数量上限 |
| `VIDEO_IMAGE_MODES`（`providers/media-presets.js`） | `["first_frame", "first_last_frames", "reference"]` | 视频 `image_mode` 枚举与 `videoImageModes` 能力表返回值 |
| `VIDEO_IMAGE_TOTAL_BYTES`（`providers/media-presets.js`） | `45 * 1024 * 1024`（45 MiB） | 协议参考层声明的总字节参考常量（工具下载层使用上面 48 MiB 的 `MAX_REF_TOTAL`） |
| `OPTION_TEXT_LIMIT`（`providers/media-presets.js`） | `2048` | 字符串 `fieldSpec` 未声明 `maxLength` 时的默认最大长度 |

- **`validMediaOption` 校验**：先要求 `typeof value === field.type` 且不在 `field.excludedChoices` 中、若 `field.choices` 存在则 `value` 必须在 `choices` 内；`string` 还要求 `value.length <= (field.maxLength ?? 2048)`；`number` 要求有限且在 `[field.min, field.max]` 内（并尊重 `field.integer` 整数要求）；`boolean` 只检查类型。`mediaOptions(value, spec, allowAuto)` 的第三个参数在工具调用里传 `false`，因此模型传 `options: { key: null }` 也不被允许（`null` 只能写在模型配置里标记 Auto，不能作为调用值传给上游）。

## 12. 设置字段完整参考

### 12.1 桥接组件 18 项（`MultimodalConfig`，全部 `.volatile()`）

默认值的 schema 定义在 `config.js` 第 5–51 行；`z.number()` 上下限由 `.min()` / `.max()` 给出：

| 键 | 默认值 | Schema 类型与范围 | 读取方与生效效果 |
| --- | --- | --- | --- |
| `enableBridge` | `true` | boolean | 总开关（`true` 为开）：同时门控请求桥改写与 6 个媒体读取工具调用 |
| `autoScanUserPaths` | `true` | boolean | 扫描用户消息文本中的本地媒体路径（含子代理 `@"绝对路径"`、`file://` 等）并在请求边界内联 |
| `attachUserAttachments` | `true` | boolean | 转换用户消息中的 DSH 附件句柄为原生媒体（需校验 `attachments/v1` 路径、大小与 SHA-256 前缀） |
| `attachToolResults` | `true` | boolean | 把媒体读取工具结果（含 `view_video`/`listen_audio`）转成后续请求原生媒体块 |
| `injectGuidance` | `true` | boolean | 桥接转换成功时在系统提示追加原生感知提示文本 |
| `includeHistory` | `true` | boolean | `true` 包含历史用户轮次媒体；`false` 只处理最新用户轮次与当前工具结果，减少重复内联 |
| `targetHosts` | `["opencode.ai", "api.kimi.com", "api.xiaomimimo.com", "api.minimax.cn"]` | `z.array(z.string())` | 允许接收桥接媒体字节的 HTTPS hostname 列表（只匹配 `https://`） |
| `maxVideoSizeMiB` | `0`（默认不限） | number，`0`–`4096` | 单个视频体积上限 MiB，`0` = 不限单文件体积（工具与桥接共用） |
| `maxAudioSizeMiB` | `0`（默认不限） | number，`0`–`1024` | 单个音频体积上限 MiB，`0` = 不限 |
| `maxPdfSizeMiB` | `0`（默认不限） | number，`0`–`1024` | 单个 PDF 体积上限 MiB，`0` = 不限 |
| `maxVideoDurationSeconds` | `600` | number，`0`–`86400` | 单个视频时长上限秒数，`0` = 不限 |
| `maxAudioDurationSeconds` | `1800` | number，`0`–`86400` | 单个音频时长上限秒数，`0` = 不限 |
| `allowUnknownDuration` | `false` | boolean | 时长上限非零时，无法解析出时长的音视频是否仍允许内联/读取 |
| `maxTotalMediaSizeMiB` | `0`（默认不限） | number，`0`–`1024` | 单次请求桥接内联媒体原始字节总预算 MiB，超出预算的后续媒体跳过，`0` = 不限。默认只限制时长，大小不限；仅在显式设置有限大小上限时，客户端才会在原生上传前压缩超限视频 |
| `modelOverrides` | `[]` | `z.transform(z.array(z.string()), ...)` | 逐行 `目标: video,audio,pdf`；保存强校验非空、无重复模态、最多一个斜杠、模态合法、`target` 不重复；与声明模态 OR 并集 |
| `disabledModels` | `[]` | `z.array(z.string())` | 黑名单模型 ID 或 `provider/model`（不区分大小写），优先于一切声明与覆盖，阻断桥接与工具 |
| `mediaPreview` | `true` | boolean | 纯客户端展示开关：控制 `GenerationTurnTail` 轮次末尾预览显隐，并作为 `previewEnabled` 注入读取/生成工具行；不改写出网行为 |
| `mediaAutoplay` | `false` | boolean | 纯客户端展示开关：作为 `autoplay` 传给工具行与轮次末尾视频预览的 `autoPlay`（音频标签不自动播放） |

- **schema 默认值测试与序列化说明**：`modelOverrides` 的 transform 回调与 `headerRules` 的 transform 回调都是独立函数表达式（不闭包引用模块外部变量），因为 DSH 设置服务用 `Function.prototype.toString()` 重建 schema。给这两项加校验逻辑时不能把正则常量或外部 Map 定义在函数外面。纯 JS 时长解析（`duration.js`）支持 MP4/M4A/MOV（`mvhd`）、AVI（`avih`）、WAV（`fmt`/`data` 码率）、MP3（逐帧同步字遍历）与 AAC ADTS（帧遍历），无需原生二进制依赖。

### 12.2 会话头组件 6 项（`SessionHeaderConfig`，全部 `.volatile()`）

| 键 | 默认值 | Schema / 校验 | 说明 |
| --- | --- | --- | --- |
| `rules` | `[]` | `z.transform(z.array(z.string()), validateSessionHeaderRules, true)` | 非空有序规则整体替代旧匹配规则（`prefix` 仍供 `{prefix}` 展开，`traceFile` 独立生效）；非空但全部非法时已存配置按失败关闭处理（不发规则头、不回退旧字段） |
| `providers` | `["opencode-go", "opencode-go-responses", "opencode-go-messages", "opencode-go-google"]` | `z.array(z.string())` | 旧规则路由列表（`rules` 为空时与 `matchHost` 取 OR） |
| `matchHost` | `"opencode.ai/inference/go"` | `z.string()` | 旧规则 `baseURL` 子串；空串关闭主机子串匹配 |
| `header` | `"x-opencode-session"` | `z.string()` | 旧规则写入的请求头名 |
| `prefix` | `"ses_dsh_"` | `z.string()` | 会话 ID 清洗后前缀；旧规则值为 `prefix + sanitizedSessionId`，规则模板里也可写 `{prefix}` |
| `traceFile` | `""`（关闭） | `z.string()` | 非空路径时每条最终写入的头追加一行 JSON `{ provider, model, baseURL, header, value }`；不含提示词与密钥 |

- **规则解析细节（`session.js` 的 `validateSessionHeaderRules` 与测试契约）**：每行按 `;` 切分为 `key=value` 段（`value` 模板本身可含 `=` 字符——解析时按第一个 `=` 分键名与值，其余保留在值里；维护者改解析器时需保留这一点）。键名小写化后别名映射：`provider` → `providers`、`matchHost` → `host`、`protocol` → `protocols`。协议词表精确为 `openai-chat`（别名 `openai-completions`）、`openai-responses`、`anthropic-messages`、`google-generative-ai`。未知占位符（非 `{sessionId}`、`{prefix}`、`{provider}`、`{model}` 形态）报错；非法 header 名按 HTTP token 字符集校验。命中多条规则同 header（忽略大小写）时后规则覆盖前规则。

### 12.3 生成配置 `behavior` 与 `confirmation` 完整字段

存储于 `~/.dsh/dsh-multimodal-support/media.json` 的 `behavior`（`version: 2`），无 `configForms` schema（所以字段校验由 `host/generation.js` 的读取器与 `config-store.js` 的 `saveSections` 负责，非法 `confirmation` 类型不会导致 400 拒绝，而是在读取门禁时回退默认）：

| 路径（`behavior` 下） | 类型 | 默认值 | 读取/校验逻辑与作用 |
| --- | --- | --- | --- |
| `outputLimit` | boolean | `true` | 仍保存在 `behavior` 并传入 `authorizeOutput` 参数，但新版 `authorizeOutput` 忽略该参数直接直通；仍用于音视频 `concludeTurn` 条件（要求 `selection.outputLimit !== false` 且显式 `args.output_count === 1`） |
| `outputLimits` | `{ image?: boolean, audio?: boolean, video?: boolean }` | 各等于 `outputLimit` | `outputLimitForKind` 优先取 `outputLimits[kind]` 布尔值，缺省回退 `outputLimit !== false`；音视频工具据此启用/关闭 `authorizeOutput` 计数 |
| `proactiveRead` | boolean | `false` | 仅 `=== true` 开启（默认关）；开启时生成成功后尝试写入 DSH 附件库并在同步结果附带原生块 |
| `promptPresets` | `{ image: [], audio: [], video: [] }` | 三个空数组（UI 规范化时提供内置示例） | 每项 `{ id, name（≤20码点）, content }`；模型条目 `promptPresetId` 指定当前选用模板 |
| `imageDefaults` | object | `quality: "high"`、`auto: true`、`width: 1024`、`height: 1024`、`promptOptimization: true`、`outputLimit: true`、`proactiveRead: false`、`promptPresets` | 与 `defaultImageDefaults` 合并；`defaultsForModel` 再叠 `modelOptions` 中的 `promptPresetId`、`promptOptimization` 与 `options.quality` / `options.size` |
| `confirmation.timeoutSeconds` | number | `120` | 有限且 `>= 0` → `Math.min(3600, Math.floor(t))`，否则 `120`；`> 0` 传 `timeoutMs` 给 `uq.ask`，`0` 省略 `timeoutMs` |
| `confirmation.showCost` | boolean | `true` | `!== false`；控制门禁是否调 `pricing.estimate` 及确认卡是否含费用/价目提示行 |
| `confirmation.showFullPrompt` | boolean | `true` | `!== false`；`true` 提示词截 600，`false` 截 160 |
| `confirmation.showRefs` | boolean | `true` | `!== false`；`false` 时参考素材只显示「N 项」数量 |
| `confirmation.hintAfterReject` | boolean | `true` | `!== false`；只控制 `tools/post-execute` 拒绝/超时提示文本追加，不影响系统提示中的 `GENERATION_APPROVAL_RULE_TEXT` |
| `confirmation.skipModels` | string | `"mimo-tts, mimo-v2.5-tts"` | 非字符串回退默认值；按换行/中英文逗号/分号切分、trim、小写、滤空；token 命中 `pid` 精确或 `mid` 精确/前缀则免确认；空列表不豁免任何模型 |

### 12.4 生成行配置选项（`generation.js` 行 `config`）

`resolveGenerationOptions(rawConfig)` 支持嵌套 `config.generation` 对象（存在则优先取它），因此同一套字段可写在行 `config` 顶层或旧 `config.generation` 下。`applyGeneration` 消费的可选键：`directory`（数据目录覆盖）、`moDirectory`（mo 导入源目录覆盖）、`store`（自定义配置 store 实例，注入后跳过默认 `createMediaConfigStore`）、`settingsMemory`、`authorizeOutput`、`signer`、`pricing`（注入替代实现，测试与第三方扩展用）。其余 `options` 透传给 `createGenerationTools(ctx, { ..., options })`，内部使用 `options.fetch`（自定义 fetch 实现，默认 `globalThis.fetch`）、`options.executeImageApi` 与 `options.generateMedia`（测试替换上游调用）、`options.onProgress`（进度回调包装）、`options.log`。常规部署只需默认配置。

## 13. 测试覆盖清单

### 13.1 运行方式与实测结果

- 运行命令：`npm test` 或直接 `node --test`（`package.json` 的 `scripts` 只有 `{"test": "node --test"}`）。无 `preinstall` / `install` / `postinstall` / `prepare` 脚本，无 `dependencies`，唯一 `devDependencies` 是 `@deepseek-ai/schemastery`（用于验证 `Config` schema 序列化与设置表单转换）。
- **本次文档编写时实测（增量合并后）**：在本工作区执行完整 `node --test`，退出码 **0**，汇总 `tests 346`、`pass 346`、`fail 0`、`cancelled 0`、`skipped 0`、`todo 0`。构成：2.0.0 基线 305 项 + 技能测试 3 项 + 2.1.0 生成/确认/计价/余额等 17 项（共 325）+ 2026-12-24 桥接插件模型行内输入类型复选框：`bridge-models.test.js` 4 项与 `client-bridge-input-types.test.js` 5 项 + 2026-12-25 视频压缩上传与停止信号：`bridge-video.test.js` 5 项、`client-native.test.js` 新增 3 项、`media.test.js` 新增 1 项 + 生成选择器紧凑模式 1 项（共 346 项）。
- **测试隔离原则**：网络全部用注入的 stub `fetch` 或假 jobs/凭据服务 mock；文件写入一律在 `os.tmpdir()` 下用 `mkdtemp` 创建的临时目录（用 `t` 或测试结束清理）；测试里硬编码的密钥（如 `test-mimo-secret-key`、`sk-leak-canary-...`）是用于验证脱敏断言的假金丝雀字符串，不读取开发者真实 `.credentials.yaml`，也不向真实外网发请求。

### 13.2 全部 37 个测试文件清单

`test/` 目录当前共有 **37 个** `*.test.js` 文件（均已核对文件名真实存在）。按职责分组如下：

| 分组 | 测试文件（均在 `test/` 下） | 覆盖内容要点 |
| --- | --- | --- |
| **2.1.0 新增：确认、后台与技能（5 个）** | `gen-approval.test.js` | `tools/pre-execute` 监听与非门控放行、6 工具双语详情与 1100 字上限、prompt 600/160 截断与 options/refs 截断、系统提示审批规则与工具 description 同步及 dispose 注销、拒绝/取消后 `post-execute` 追加提示与 block 优先/保留上下文/幂等、回退原生 `ask` 与 `userQuestions` 卡片路径、`allow`/`deny APPROVAL_REJECTED`/空选拒绝/`ASK_ABORTED`/`ASK_TIMED_OUT`、价格行有无与顺序、`timeoutSeconds`（0 无 `timeoutMs`、自定义秒数转 ms）、`showCost`/`showRefs` 关闭效果、`hintAfterReject: false`、默认 `skipModels` 命中三模型与清空恢复确认 |
| 同上（批量与提问规则新增） | `gen-batch.test.js` | 10 项：6 工具无 `preferences` 返回 `needs_questions` 且 question id 精确序列、`sizeTable` 抽样值（2K 3:4 1536x2048 等）与 TTS instructions 文案、在 settings handoff 与预检前无副作用；`preferences: {skipped:true}` 或非空对象进入单后台任务流程；`image_generate` 3 个 `tasks` 并发在 1 个 job 内落 3 文件并记 3 条共享同一 `jobId` 的 usage 且 render 多 Markdown；混合成败（部分成功 job completed、全失败 failed 带首错 detail）；`image_edit`/`audio_generate`/`video_generate` 的 tasks 并发；整批预检失败不建 job 不调上游；无数量上限（`tasks` 10 个与 `output_count` 9 均接受）；任务项 `output_count` 被忽略且不多报用量；空 `tasks` / `output_count: 0` 拒绝；`output_count: 3` 不带 `batch_confirmation` 展开 3 并发；无 jobs 同步回退返回批量对象且 `render` 多项、`presentationMeta` 为 null |
| 同上 | `gen-background.test.js` | 6 工具后台立即返回 `{status:"running", jobId, kind, model, hint}` 与 `jobs.start` spec（kind `media-generation`、owner、`toolCall`、`outputLimitBytes: 65536`、60 字 label 摘要）、`render` 与 `presentationMeta` 在 running 时的形态、完成文本（图片 Markdown 链接+路径、音视频路径+链接+时长）与长度 <2KB、失败结算 `status: "failed"` 不 reject、取消幂等 abort 与 `killed`、无 jobs 或 `jobs.start` 抛错（含 `JOB_LIMIT_REACHED` / `JOB_CONTROLLER_UNAVAILABLE`）回退同步且上游只调一次、`batch_confirmation` 警告与预检失败不建 job、settings handoff 不建 job |
| 同上 | `gen-mimo-tts.test.js` | 预设/生成器/协议常量注册与按模型 `mediaOptionSpec` 键集合、三种模式的 `promptGuide` 差异、普通 TTS 默认指令与冰糖音色/WAV base64 解析、自定义 baseUrl/instruction/voice/mp3、唱歌 `MIMO_TTS_INSTRUCTIONS.sing` 与多行歌词保留、音色设计 `voiceDesign` 进 user 消息且不传 `audio.voice` 与空描述拒绝、克隆下载 HTTP 参考音频（GET 不带 Authorization）转 data URI、支持 data URI、缺/多参考与非 WAV/MP3 拒绝、未知 voice/style/format 选项拒绝、HTTP 错误与业务 error/缺 audio 字段时不泄露 key、v2 `null` Auto options 在 `mediaModelDetail` 与 `mergeCallOptions` 中的暴露与非法键拒绝 |
| 同上 | `gen-invocation-skill.test.js` | `media-generation` 技能注册参数（kebab-case、`source: bundled`、`provider`、与常量全等）与正文关键词覆盖（确认卡/允许执行/job_kill/ask_user_question/三模型/唱歌写法/免确认）与无 `vocallback` 拼写错误、8 工具同时注册与 `gen.dispose()` 释放技能、`ctx.inject` 通道注册、无技能服务或 `register` 抛错时 8 工具仍正常挂载（共 3 项顶层测试） |
| **2.1.0 新增：计价与余额（4 个）** | `pricing-meter.test.js` | `PRICE_UNITS` 形状、默认空价目 `no_price` 与 Auto `auto_model`、`writePrices` 校验/去重保留最后/原子持久化/默认 CNY 与 USD 符号、`estimate` 图/视频/秒/千字符/`no_quantity` 精确文案与示例数值、`recordUsage` 有价与无价落盘、本地日/月/累计与 `byModel` 汇总（只累加有价 cost）、5000 条上限淘汰最旧与并发写入不丢、损坏 `pricing.json`/`usage.json` 降级与固定日志、工具成功时后台与同步各记一次而失败不记与 pricing 异常隔离 |
| 同上（确认详情路由新增） | `confirmations-route.test.js` | 1 项：`registerGenerationRoutes` 传入 `confirmations` Map 后注册 `/confirmations` `prefix` 路由且 `auth: "required"`；owner 请求 `GET /confirmations/<id>` 得 200 `{ok:true, confirmation}`（核对 count/tasks/preferences 字段且 JSON 不含 `apiKey`）、未知 id 返回 404、POST 返回 405、非 owner principal 返回 401 或 403 |
| 同上 | `pricing-routes.test.js` | `/pricing` 与 `/usage` 真实 store 集成：默认空列表与 `PRICE_UNITS`、PUT 去重与默认币种落盘、非法单位/负数/坏 body 返回 400 且不含堆栈、`usage` 汇总与 `byModel`、非 GET/PUT 方法 405、无 peer/无认证返回 401/403/503、跨站/异常 Host 返回 403、`pricing` store 缺失时 GET `/pricing` 返回空表、`PUT` 容错（503 或 400）与 `GET /usage` 返回空汇总 |
| 同上 | `balance-polling.test.js` | 三个适配器 200 解析（Moonshot `¥3.69` 赠送/现金明细、DeepSeek `balance_infos`、MiniMax 管理员 200 解析与字段缺失仍 ok）、DeepSeek 401 显示 401 错误且隔离不影响 Moonshot、MiniMax 403 `token_type_mismatch` → `unsupported` 且快照不含密钥与 `Authorization`、缺密钥不 fetch、TTL 缓存命中零请求与 force 绕过、`inFlight` 并发 Promise 去重、超时 abort、定时器 `unref` 与 tick 触发及 `dispose` 清 timer/拒后续刷新、路由层鉴权/refresh=1/释放 |
| **2.1.0 新增：客户端三卡与设置（4 个）** | `client-confirm-settings.test.js` | 「确认与询问」卡渲染与默认值、超时下拉切换 PUT `behavior.confirmation`、四个开关保存与读取归一化、`skipModels` 输入草稿在失焦/回车/保存按钮触发保存且未改不重复请求 |
| 同上（多级确认卡新增） | `client-confirm-card.test.js` | 5 项：① `conversation.composer` 槽位 `priority: -20` 注册且 `select` 只接管 `confirm-generation*` + `approval` intent，effect dispose 可注销；② 一级大标题含数量、模型、费用、超时、preferences chips ≤5、任务列表与标签，二/三级逐层展开；③ 未配置价目琥珀警示、`timeoutSeconds: 0` 不超时文案、`preferences.skipped` 不显示 chips 与英文文案；④ 允许/拒绝调用 `matched.answer` 指定载荷、提交中禁用、失败恢复可点、非输入/按钮焦点下 Enter/Esc 触发；⑤ 详情 GET 404 或网络失败回退显示 `question.detail` 且允许/拒绝按钮仍可用 |
| 同上 | `client-pricing.test.js` | 「价目表」卡空态提示、从路由读取 `units` 与 `prices`、添加/编辑/删除时 PUT 整表与失败提示保留原列表、单位标签本地化与币种金额显示 |
| 同上 | `client-balance.test.js` | 「账户余额」卡加载与渲染 ok/error/unsupported 三种行与脚注、「刷新」按钮请求带 `?refresh=1`、60 秒轮询间隔挂载与卸载清理、失败保留已有数据 |
| **生成宿主与引擎（10 个）** | `gen-host-config.test.js` | `config-store` v2 规范化、保存脱敏 `publicView`、凭据 `keyRef` 写入凭据服务不落盘与回退解析、v1 自动升级写回 v2、mo 配置一次性只读导入条件与旧文件不被修改 |
| 同上 | `gen-host-routes.test.js` | 生成路由 `/config` 读写与脱敏、`/files` 签名预览与 Range/405/404、Host/Origin/Sec-Fetch-Site 拒绝、PDF.js 静态白名单与防路径穿越、全部路由 `auth: "required"` |
| 同上 | `gen-host-tools.test.js` | `image_settings`/`media_settings` 快照与增量与 `unchanged`、候选 `model` 详情、生成工具 settings handoff 与模型/provider 固定校验、`outputLimit` 参数与重试规则、落盘路径与 `proactiveRead`、`inspect_result` 与 `presentationMeta` |
| 同上 | `gen-host-v2.test.js` | `v2-schema` 各规范化函数、v1 → v2 迁移、`compatSections` 兼容视图与缓存、模型级 `customFormat` 格式覆盖、`outputLimitForKind` 与 `defaultsForModel` |
| 同上 | `gen-image-providers.test.js` | 18 个图像适配器的请求构造、尺寸/质量映射、返回格式解析与错误脱敏 |
| 同上 | `gen-integration.test.js` | 生成子系统从配置保存 → 工具选择 → 执行落盘 → 提示词注入的跨模块集成流程 |
| 同上 | `gen-media-engine.test.js` | 音视频引擎任务提交/轮询/下载/重试、协议返回解码、参考素材编码与错误分类 |
| 同上 | `gen-media-presets.test.js` | `MEDIA_PRESETS` 目录、`mediaAudioType` / `mediaGeneratorId` 映射、`mediaOptionSpec` 覆盖合并、`mediaOptions` 校验边界与模型匹配器 |
| 同上 | `gen-prompts.test.js` | `prompts/profiles.js` 的 9 个图像方言档案与回退、`promptSectionText` 各分支（Auto/固定/优化开关/预设）、公式与规则、`prompts/presets.js` 模板渲染与内置库规范化 |
| 同上 | `plugin.test.js` | 插件包入口导出（`index.js`/`generation.js` 等）、`cordis.patch.yml` 三行 insert 组件配置与包导出清单匹配 |
| **桥接、协议与读取（7 个）** | `protocols.test.js` | 四种协议原生块构造、协议分类器只认四种端点、模型能力来自声明或 `modelOverrides` 而非静态名单、Anthropic 音频门禁与工具结果相邻 user 消息转换、Google `functionResponse` 与 Responses `function_call_output` 处理、fetch 桥 URL/设置过滤 |
| 同上 | `fallback.test.js` | 上游拒收媒体后的普通文件回退：400/413/415/422 与 5xx 媒体信号触发、401/403/404/429 不重试、各协议块替换与提示语改写、只回退一次与失败返回原始响应、日志不含请求体 |
| 同上 | `media.test.js` | `media.js` 原生媒体转换、路径提取与 `file://`/引号识别、内部工具标记绑定与剥离、体积/时长/总预算检查 |
| 同上 | `duration.test.js` | MP4/M4A/MOV `mvhd`、AVI `avih`、WAV、MP3 逐帧、AAC ADTS 纯 JS 时长解析边界与损坏头部容错 |
| 同上 | `pdf.test.js` | PDF `%PDF-` 魔数校验、PDF 附件与 `read_pdf` 协议内联、PDF.js 静态白名单匹配函数与静态资源 MIME |
| 同上 | `tools.test.js` | 6 个媒体读取工具的 schema、`read_*` 对齐 `read_image` 参数与信封、能力门禁拒绝与 `modelOverrides`/`disabledModels` 补救提示、`load_media` 自动类型与别名 `path` |
| 同上 | `model-overrides.test.js` | `modelOverrides` schema 严格校验（非法格式、重复模态、重复 target、多斜杠拒绝）与大小写/provider 匹配规则、`disabledModels` 最高优先级 |
| **会话头与客户端 UI（10 个）** | `session-header.test.js` | 会话头规则解析（别名、全部协议、非法键/占位符拒绝）、空 `rules` 旧字段 OR 兼容与非空规则替代、AND 多条件匹配、占位符模板与 sessionId 清洗、同名 header 后写覆盖、`traceFile` 写入字段与不含敏感内容、schema volatile 与客户端文本域编辑 |
| 同上 | `client.test.js` | 客户端基础导出、桥接设置表单渲染与保存校验（`vf` 错误提示）、双标签插件卡与组件行卡挂载 |
| 同上 | `client-native.test.js` | 客户端原生组件结构（选择器、输入框附件槽位接管、子代理路径提及卡与回退逻辑） |
| 同上 | `client-native-ui.test.js` | 原生设置页布局、组合包详情双标签与组件配置卡注册优先级、输入框附件槽位 priority `-10` 行为 |
| 同上 | `client-generation.test.js` | 生成模型选择器面板与模型菜单、`GenerationRowCard` 快速切换、生成快速设置与设置跳转 |
| 同上 | `client-gen-settings.test.js` | 「生成」侧栏设置组基本区块：当前模型 Auto/固定切换、供应商与模型列表管理、模型卡「单独设置格式」覆盖与参数表单 |
| 同上 | `client-gen-host-e2e.test.js` | 客户端 `genStore` 对宿主 `/api/dsh-multimodal-support/config` 的端到端读写流程（v2 与 v1 视图互转、乐观更新与失败回滚、脱敏 Key 状态灯） |
| 同上 | `client-media-preview.test.js` | 6 个读取工具行展开预览、生成工具行预览提取（`dshMultimodalImage` / `dshMultimodalMedia`）、`needsSettings` 「去模型设置」跳转、`GenerationTurnTail` 预览与「附加到输入框」回退路径、`mediaPreview` 开关 |
| 同上 | `client-toolview.test.js` | 6 个读取工具 `tool.call.toolview` 键注册、行标题/摘要/展开预览与文件卡回退 |
| 同上 | `client-pdf-thumb.test.js` | PDF 首页缩略图懒加载本地 `vendor/pdfjs` 模块、占位与失败回退文件卡、无外部 CDN 加载 |

> 核对：上表分组标签数字已更新为 5、4、4、10、7、10，合计 **40**，与 `test/` 目录下当前 40 个 `*.test.js` 文件一一对应（新增 3 个文件分别插入对应分组表行内，原有 37 个文件名不变；`gen-approval.test.js` 现 10 项、`gen-invocation-skill.test.js` 3 项，以及 `gen-host-tools` / `gen-background` / `pricing-meter` / `gen-host-v2` / `gen-integration` / `gen-prompts` 均按新握手、批量与 `sizeRuleText` 文案更新）。

## 14. 隐私边界

完整的隐私专项审计（含逐项数据流表与发布前密钥扫描结果）见 [PRIVACY.md](../PRIVACY.md)；本节从维护者实现角度总结 2.1.0 代码强制的边界。修改下列模块时不得破坏这些约束：

### 14.1 可能离开本机的数据

| 数据类别 | 去向 | 触发条件与代码强制限制 |
| --- | --- | --- |
| 本地音视频/PDF 原始字节（base64） | `targetHosts` 内主机（必须 `https://`）的四种端点后缀之一 | fetch 桥改写请求 JSON 时；必须 `enableBridge`、主模型调用（无 `purpose`）、协议矩阵承载该 kind、模型声明模态或 `modelOverrides` 命中且不在 `disabledModels`、通过单文件大小/时长与 `maxTotalMediaSizeMiB` 总预算 |
| DSH 附件库媒体字节 | 同上 | 用户消息含附件句柄且 `attachUserAttachments` 开启；`createVerifiedMediaReader` 核实真实路径在 `<dshHome>/attachments/v1/files` 内、字节数与 SHA-256 前缀匹配、PDF 魔数正确 |
| 清洗后的会话 ID 等请求头值 | 原请求自身目的地（`llm-pi-ai/request-headers` 钩子） | 请求携带 `sessionId` 且命中当前生效规则（或旧字段规则）；值只由模板展开（`sessionId` 非 `[A-Za-z0-9_-]` 字符替换 `_` 并去 `session-` 前缀） |
| 生成 `prompt`、参数 `options`、参考图/音频/视频素材 | 仅当前激活的用户自配置生成供应商端点（含其任务提交/轮询/下载 URL；自定义 `baseUrl` 或 `customFormat` 模型 `baseUrl`） | 仅 6 个生成/编辑工具通过 settings 握手、`outputLimit`、凭据/参数预检，并经确认卡允许（或命中 `skipModels`）后，由 `providers/image.js` 或 `providers/media.js` 发出。`image_settings`/`media_settings` 纯本地读配置不发请求 |
| 参考图/参考音频 URL 下载请求 | 调用方 `images` / `audios` 中传入的 HTTP(S) URL 主机 | 在后台 `work`（或同步 `work`）里用普通 GET 下载（不带供应商 `Authorization` 头——`gen-mimo-tts.test.js` 明确断言克隆下载的 GET 请求头无 `authorization`），下载字节随后作为生成素材发给供应商 |
| 账户余额查询请求 | 仅 Moonshot（`api.moonshot.cn`）、DeepSeek（`api.deepseek.com`）、MiniMax（`api.minimaxi.com`）三个写死的官方 HTTPS URL | 路由 `/balance` 被访问或 5 分钟定时器触发时；仅当对应固定 `ref` 解析到非空密钥才发 GET（Bearer 头），不读取用户配置的其他 `keyRef` |
| 普通文件回退重发 | 原被拒请求**完全相同**的 URL 与请求头 | 仅因媒体拒绝信号触发一次；只换桥接插入的原生媒体块为普通文件表示，不新增接收方 |

### 14.2 凭据与敏感信息保护边界

- **桥接不碰凭据**：桥接代码从不读取 `.credentials.yaml`、API Key 环境变量、浏览器 Cookie、SSH 密钥或 token 存储，也从不构造/修改 `Authorization` 或 `Cookie` 头（只在改写 body 时删旧 `content-length`）。请求头鉴权由原 DSH 模型路由配置自己携带。
- **生成与余额读取范围**：生成 `config-store` 只读 DSH `credentials` 服务中其供应商条目 `credentials` 里声明的引用（或测试/回退的同名 `process.env`）与自身 `media.json`，外加首次运行的两个 mo 只读配置；余额 poller 只读固定的三个 `ref` 对应的 `credentials` 服务和环境变量。二者均不直接 `readFile` `.credentials.yaml`。
- **密钥落盘与脱敏**：`media.json` 保存走 `sanitizeDraftProvider` + `normalizeProviderV2` + `PLAIN_SECRET_FIELDS` 多重剔除，明文 `key`/`apiKey`/`secretId`/`secretKey`/`token` 不会写进 `media.json`；凭据服务不可用时只在 `memorySecrets` 内存里，重启即清。`publicView` 对浏览器只返回 `keyRef` 等引用名和 `hasKey` 等布尔值。`pricing.json`/`usage.json` 只含价格、模型 ID、数量与费用，不含 key。
- **传输错误与日志脱敏**：音视频传输层（`providers/media/transport.js` / `generators.js`）在把上游错误响应体转成 Error message 前用 `redact` 把当前密钥字符串替换掉（MiMo 测试断言 HTTP 401 错误体含金丝雀 key 时 `err.message` 不包含该 key），生成器对 `choices[0].message.audio.data` 缺失等错误也只附带 `finish_reason` 片段。后台 `failureOutcome` 把错误消息压平并截到 300 字符。余额快照用 `cleanItem` 白名单字段过滤，测试断言序列化结果不含任何测试密钥与 `Authorization` 字符串。
- **路由与预览安全**：本地路由三层防线（私有鉴权 owner/connection → `assertLocalRequest` Host/同源/CSRF/Content-Type → HMAC 签名 token 与 PDF.js `realpath` 白名单）见第 9 章。请求体统一 8 MiB 上限防内存放大，JSON 错误响应不返回 stack trace。
- **前端与第三方脚本**：客户端 PDF.js 从本地 `/pdfjs` 路由懒加载 `pdfjs-dist` 6.3.289（不请求任何外网 CDN），只接管自家槽位；无遥测、无分析、无远程配置、无更新检查、无安装脚本、无运行时依赖。注意 `PRIVACY.md` 中部分路由清单段落描述的是 2.0.0 基线（如只列 config/files/pdfjs），2.1.0 新增的 `balance` / `pricing` / `usage` 路由安全边界以本文第 9 章为准（后续同步 `PRIVACY.md` 时可参照本文第 9 章补上这三条路由）。

## 15. 已知限制与设计取舍

以下条目是 2.1.0 实现中明确存在、维护者需要知悉或排障时常遇到的边界（按子系统归类）：

1. **后台完成通知无 `image` / `file` 原生块且不自动 `present`**：后台 `done` 的 `result` 是字符串（图片 Markdown 签名 URL + 本地路径；音视频路径 + 相对链接 + 可选时长），宿主以消息通知投递文本，不产生 `type: "image"` / `type: "file"` 块，也不走 `presentFile`（不追加 `deliverables/presented` 会话事件），所以不会在聊天流末尾自动生成 DSH 交付物卡片。是否查看成品由用户决定（模型在用户要求时用 `read_image`/`read_video`/`read_audio` 读取本地路径）。
2. **后台运行返回 `running` 时无工具行/轮次末尾预览**：`presentationMeta` 对 `status: "running"` 显式返回 `null`，`GenerateToolRow` 与 `GenerationTurnTail` 都依赖工具结果块上的 `presentationMeta`（`extractGenPreviewFromBlock`）提取预览，而后台完成通知是后续文本消息而非带 `meta` 的工具结果块。因此 2.1.0 里「后台生成的图片在轮次末尾预览栏展示」不会发生，展示形式是完成通知消息本身的 Markdown 图/链接。若未来要支持完成预览，需要宿主或客户端把完成通知中的签名 URL/路径渲染为预览组件，而不是改 `running` 返回值。
3. **图像完成通知链接为绝对 origin、音视频为相对路径**：`imageResultText` 用 `fileUrl`（带 `webServer.getOrigin()` 绝对地址）拼 Markdown 图链接，以便 Markdown 渲染器直接加载；`mediaResultText` 第 2 行写的是相对路径 `/api/...`（适合文本里点击相对跳转）。若 DSH Web 监听端口或域名在生成后改变，历史消息里的图片绝对 URL 会指向旧地址（音视频相对链接不受端口变化影响），但两者文本里都有本地绝对路径兜底。
4. **确认卡发生在 settings/参数预检之前，但无 `preferences` 握手不弹卡**：门禁现在先放行无 `preferences` 握手（直接返回 `needs_questions`），因此偏好提问天然在确认卡之前。但用户确认后（带非空 `preferences`）门禁仍在 `execute` 前运行：若此时未读 settings（返回 `needsSettings`）或参数/凭据预检失败，非免确认用户点「允许执行」后才看到未提交结果，下一步带 preferences 重调会再弹一次确认卡。缓解：模型按技能第 1 步先读 `image_settings`/`media_settings` 再正式带 `preferences` 提交。另外免确认模型（如默认 MiMo）在带 preferences 后仍直接 allow 不弹卡，但无 preferences 首次调用一样返回 `needs_questions`。
5. **确认卡展示的模型与费用是预检前意图值**：门禁取 `args.model || activeSel.modelId` 与 `activeSel.providerId`。多任务 `tasks` 内若每项传不同 `model`（音视频 Auto 下各 task 可用各自合法 `taskModel` 执行与记账），门禁估算与 payload 只按外层模型取一个值，与实际各子任务模型可能不同；合法 `output_count` 上限 8（`taskListOf` 的 16 为展示夹紧防御值）。
6. **回退原生 approval 在 `approval: never` 下拒绝子代理/无 provider 场景**：当 `uq.ask` 抛 `DELEGATED_CALLER`（子代理）或 `NO_PROVIDER` 时返回 `{ kind: "ask" }` 交宿主原生 approval；宿主若配 `approval: never` 会 fail-closed 拒绝（不弹卡也不执行）。这样设计是为了保证「任何未豁免的计费生成绝不静默执行」，代价是该 profile 下子代理直接调付费生成模型无法自动完成（需主会话用户确认流程或明确配置允许）。
7. **免费豁免匹配规则宽松性**：`skipModels` 对 `modelId` 是前缀匹配（`startsWith`），且 `mid` 取显式 `args.model` 而 `pid` 固定取激活 `providerId`——若模型卡在 `active.providerId = mimo-tts` 下但 `args.model` 是别的供应商目录外模型，预检仍会拦下；但若激活供应商本身是免确认 `pid`，该供应商下任意模型都免确认。过短前缀（如 `gpt`）会豁免所有同前缀付费模型，文档与 UI 提示已强调写精确。
8. **后台任务的生命周期边界**：`jobs.start` 受宿主任务配额/控制器限制（如 `JOB_LIMIT_REACHED`、`JOB_CONTROLLER_UNAVAILABLE`），被拒时自动回退同步执行（可能长时间占用当前工具调用）。宿主进程退出/重启不保证未完成后台任务续跑，未落盘的成功结果不会写 `usage.json`；后台 `done` 内部超时比工具 `timeoutMs` 短 5 秒（音视频）或等于工具 `timeoutMs`（图像 360 秒），超时若由内部 `AbortSignal.timeout` 触发（非用户取消）会归类为 `status: "failed"` 而非 `killed`（只有 `controller.abort()` 置过 `cancelled` 或 abort 时才归 `killed`——因此用户主动 `job_kill` 稳定归 `killed`）。
9. **参考图上限与 schema required 差异**：`video_edit` 的 `images.maxItems` 在 schema 为 30，而实际下载 `loadImageReferences` 限 `MAX_REF_COUNT = 16`（17–30 张会建 job 后在运行期失败项报错，整批其余成功项仍 completed）。`image_edit`/`audio_edit`/`video_edit` 顶层 `required`/`anyOf` 移除后，schema 层不再提前拦缺 `audios`/`images`，改由 `execute` 的 `checkMediaRefs`/`prepareOne` 抛错（无 preferences 握手阶段完全不检查参考参数，只有带 preferences 后才检查）。
10. **`options` 只允许 `null`（Auto）声明的参数**：`mergeCallOptions` 的 spec 是 `detail.resolved.autoSpec`（只含模型条目 `options` 中值为 `null` 且在协议 `mediaOptionSpec` 内的键），因此新加厂商参数如果不在 `MEDIA_PRESETS.options` / `audioTypes.*.options` 中，即便设 `null` 也不会进入 Auto 表；而模型配置里写固定值（非 `null`）时，`mediaModelDetail` 的 `merged` 对模型 `options` 中非空非隐藏键直接收集（`mergeCallOptions` 最后以 `{ ...mergedOptions, ...validated }` 合并返回），不经过 `autoSpec` 白名单过滤——因此用户在模型卡中固定的协议参数键可以直达生成器 `options`；但**模型调用时**传 `args.options` 的键仍必须落在 `autoSpec` 内（只能来自协议 `optionSpec` 规格表）。这是「用户配置固定参数」与「模型动态传参」不对称的设计，文档已分别说明。
11. **计价默认值、匹配与时长限制**：价目表初始完全为空，未配价只提示不拦截；`estimate` 按 `providerId + modelId` 区分大小写精确匹配，激活 `auto` 且未传具体 `model` 时确认卡无法估价（显示 Auto 提示），但成功后台/同步完成后 `recordUsage` 用真实 `modelId` 重新 `estimate`，若该具体模型有单价则账本里能算出 `cost`——所以会出现「确认卡显示无法估价，但用量里记到了费用」的正常现象。按秒单价但未传 `options.duration`（即使模型卡固定了时长，估算器只读 `args.options.duration`）显示 `no_quantity`，而 `recordUsage` 此时 `quantity` 回退 `output_count`、`unitPrice` 记数值、`cost` 为 `null`。TTS `1k_chars` 按 `prompt` 原始入参字符长度估算（未计预设模板填充带来的字符变化、不计参考音频时长）。
12. **账本汇总窗口与币种**：`usage.json` 只保留最近 5000 条，`usageSummary.total`（「累计」）是这 5000 条窗口内的累计而非自安装以来的永久全量；超 5000 条后早期记录被淘汰，费用合计会相应回落。汇总固定 `currency: "CNY"` 且不区分单价条目币种做汇率换算（多币种混配时 cost 数值直接相加）。`byModel` 的 `quantity` 对同模型不同 `unit` 的记录直接相加，所以 UI 只展示 `count`（次数）与 `cost` 而不展示按模型汇总的 `quantity`。
13. **余额查询受限项与固定引用名**：只支持 Moonshot/Kimi、DeepSeek、MiniMax 三家，密钥引用名写死为 `KIMIAPI_API_KEY` / `DEEPSEEK_API_KEY` / `MINIMAX_API_KEY`，与生成供应商自定义 `keyRef` 无关（例如用户在设置页粘贴 MiMo 或 Kimi 生成 key 时若 `keyRef` 被自动命名为 `DSH_MM_..._API_KEY` 而非 `KIMIAPI_API_KEY`，余额卡仍显示「未配置密钥」，需在凭据库中配置对应的 `KIMIAPI_API_KEY` 引用或同名环境变量才会查询）。MiniMax 普通 API key 返回 403 `token_type_mismatch` 时显示「需管理员密钥」（`status: "unsupported"`）；小米 MiMo TTS 与 OpenCode Go 无公开余额接口，只显示底部脚注。余额是带 5 分钟 TTL 与前端 60 秒缓存节奏的时点快照，非实时对账单；MiniMax 响应字段名若与常见字段不同可能 `amount` 为 `null`（`status: "ok"`、金额显示 `—` 或空）。
14. **MiMo TTS 的输入限制与 `keyRequired` 配置差异**：MiMo 预设 `keyRequired: false` 但 `optionalKey` 未开启且 `defaultAuth.mode` 为 `bearer`，`mediaSelectionFor` 计算 `needsKey = !preset?.optionalKey && (provider.auth?.mode !== "none" || preset?.keyRequired)` 时，只要 `provider.auth.mode` 不是显式 `"none"`（未配 `auth` 时为 `undefined !== "none"` 即 true），宿主工具层就要求 API Key 非空——所以接本地免鉴权代理时需在供应商上显式设 `auth: { mode: "none" }` 才能免 key。克隆只支持 1 段 WAV/MP3（魔数判定），工具层 `audios` 只接受 HTTP(S) URL，本地文件需先提供可访问 URL；唱歌生成旋律唱腔不保证贴合原曲曲调；模型选项严格受第 10 条的 Auto 规则约束（推荐用 `test/gen-mimo-tts.test.js` 里的 `autoOptions` 配置）。
15. **原生设置 UI `ProviderForm` 的能力边界**：2.1.0「模型」选项卡的供应商原地编辑器只编辑 `id` / `name` / `apiKey`（只写）/ 腾讯 `secretId` / `defaultHeaders` 与删除，**不在该表单里编辑供应商级 `adapter` / `protocol` / `baseUrl`**；协议与地址通过模型行「单独设置格式」（`customFormat: true`）按模型覆盖。因此新增一个全新自定义协议供应商时，如果只靠点「+ 添加供应商」填名称和 Key 而不给模型开启「单独设置格式」指定 adapter 与请求 URL，`baseUrl` 会为空并在预检时报缺少 `baseUrl` 或适配器无效。内置协议预设（如 `mimo-tts`）最稳妥的配置方式如 README 所示写入标准 v2 `provider` 条目（`adapter`/`protocol`/`baseUrl` 填齐），再让 UI 读取显示。
16. **设置保存的浅合并与多卡独立状态**：`saveSections` 对 `behavior` 只浅合并一层（`confirmation` 子对象整体替换），调用方 PATCH `confirmation` 时必须带完整子对象（前端 `ConfirmationSettingsCard` 已正确展开合并）。前端「价目表」「用量与费用」卡各自持有组件内 state（不随 `genStore` 的 `media.json` 自动刷新）：在别的客户端标签页改了价目表后，已挂载的价目卡不会自动重拉（需重新进入设置页或重开卡触发挂载 GET）；用量卡需点「刷新」手动拉最新。另外 `GenerateToolRow` 当前渲染展开预览时不额外用 `previewEnabled` 隐藏 `model.preview`（`previewEnabled` 显式控制的是 `GenerationTurnTail`），`mediaPreview` 关闭主要隐藏轮次末尾预览区（桥接读取工具行内部也读取该偏好）。

17. **`preferences` 不自动映射执行参数**：`hasPreferences` 只看非空键数（`{}` 会回握手而 `{ note: "x" }` 会放行），工具从不解析 `preferences.aspect`/`count` 去改 `size` 或 `output_count`——模型必须把答案同步写进第二次调用的 `size`/`options`/`output_count`/`tasks`/`prompt`，否则按默认 1 份/默认尺寸执行。把 `ratio`/`duration`/`instruction` 写进 `options` 仍受 `autoSpec` 白名单限制（未开放为 Auto 报 `Unsupported option`）。`sizeTable` 只是给模型参考的静态映射表（1K 3:4 为 `1024x1365` 等代码实测值），不会替模型填 `size`；MiniMax-H3-Image 等模型若收到纯比例 `3:4` 可能回落 `1024x1024`，故应传换算后的 `宽x高`。
18. **确认详情路由与前端卡边界**：`/confirmations/<id>` 读内存 Map，不落盘；`uq.ask` settle 后 60 秒即删除，因此确认完成后很久才重新挂载的卡片、或宿主重启后的旧 pending 交互，GET 会 404 并回退 `q.detail` 纯文本（按钮仍可作答）。payload 中 `task.prompt` 已被 `clipText` 压成单行并截到 600/160，虽然前端 `.mmconfirm-fullPrompt` 设了 `white-space: pre-wrap`，二级文本里也不会还原原始换行（原始换行在三级 `rawArgs` JSON 里可见）。`showCost: false` 时 payload 带 `showCost: false`，前端费用格与琥珀警示框均不渲染（纯文本 `q.detail` 也无费用行）。
19. **多任务执行与 `present` 细节**：批量各子任务共享同一个取消/超时 signal，`job_kill` 取消整批；部分成功 job 为 `completed` 且全失败 job 的 `result` 也含逐项文本。同步批量正常 resolve 不抛错且 `presentationMeta` 为 `null`；同步批量每个成功子任务都调 `presentFile`，但 `pendingPresentations` 以 `exec` 为键互相覆盖，同一工具调用的同步批量通常只有最后写入的一条 `deliverables/presented` 记录会实际发出（异步通知本身不含 present）。后台仍均无原生 `image` 块、不自动 present。

## 16. 许可证与归属

- 本项目：**MIT License © 2026 ayst-z**（全文见 [LICENSE](../LICENSE)，仓库主页 <https://github.com/ayst-z/dsh-multimodal-support>）。
- **生成子系统参考归属**：功能性重写自 dsh-mo-anything（参考版本 0.5.4 系列的协议/参数/提示词行为快照），原作者 **CM-Silence**，许可证 **MIT License（Copyright (c) 2026 CM-Silence）**。完整保留的 MIT 许可原文见 [NOTICE.md](../NOTICE.md)；代码未把 dsh-mo-anything 作为运行时依赖，也未 vendor 其源码。
- **PDF.js 第三方归属**：`vendor/pdfjs/` 下原样分发 **pdfjs-dist 6.3.289**（`pdf.min.mjs`、`pdf.worker.min.mjs`、`cmaps/`、`standard_fonts/`、`wasm/`、`image_decoders/`），用于 PDF 首页本地缩略图渲染。PDF.js 版权归 Mozilla Foundation（Copyright 2024）及贡献者，许可证 **Apache License 2.0**，随包许可文件见 [vendor/pdfjs/LICENSE](../vendor/pdfjs/LICENSE)。

---

返回 [中文 README](README.zh.md) · [English README](README.en.md)