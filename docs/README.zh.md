# dsh-multimodal-support

为 **DeepSeek Harness (DSH)** 提供跨四种协议的原生视频、音频、PDF 输入桥接、规则驱动的每会话请求头，以及带强制确认卡、后台任务、计价账本与账户余额查询的多模态生成子系统（图像 / 音频 / 视频）。插件默认**不修改 DSH 内核文件**；`kernel-patch/` 仅作为可选源码备选，绝不自动执行（见[可选内核补丁](#可选内核补丁kernel-patch源码备选默认不装不自动应用)）。

[English](README.en.md) | [中文](README.zh.md)

相关文档：[详细技术说明 `docs/DETAIL.md`](DETAIL.md)（维护者与进阶用户向）· [隐私与安全审查 `PRIVACY.md`](../PRIVACY.md) · [第三方声明 `NOTICE.md`](../NOTICE.md) · [可选内核补丁说明](../kernel-patch/README.md)

当前版本 **2.1.0**（对 2.0.0 向后兼容：全部为新增能力与行为增强，无破坏性字段或工具名变更；组件 bundle 仍是三行 `dsh-multimodal` / `dsh-opencode-session-header` / `dsh-multimodal-generation`）。

## 2.1.0 更新亮点

2.1.0 在保留 2.0.0 全部桥接、会话头与生成能力的基础上，重点解决「生成前用户知情确认」「后台长任务不阻塞对话」「费用预估与用量可查」「开箱即用的免费 TTS」四件事：

1. **多级确认卡（6 个生成/编辑工具）**：`image_generate`、`image_edit`、`audio_generate`、`audio_edit`、`video_generate`、`video_edit` 在带 `preferences` 正式提交前经过 `tools/pre-execute` 门禁。确认卡优先走 `userQuestions` 的 approval intent（问题 id 为每次唯一的 `confirm-generation-<uuid>`），由前端 `conversation.composer` 槽位（priority `-20`）接管渲染**三级确认卡**（结构化详情从私有路由 `/api/dsh-multimodal-support/confirmations/<id>` 读取），不受 `danger-full-access` 预设 `approval: never` 自动拒绝影响；详情拉取失败时回退显示原生文本（见[强制确认卡](#强制确认卡生成前确认)）。
2. **信息完整的中英双语确认详情**：确认卡列出动作与工具名、供应商、模型、提示词/台词、数量（本次为第 M/N 条）、关键参数（`size` / `quality` / `options`）、参考素材、预估费用或「未配置价目表」提示、超时说明、后台任务说明与账户额度提醒；中文与英文详情分别生成，单语总长上限 **1100** 字符。
3. **调用前询问握手与一次确认**：完整链路为「工具握手返回提问规则 → 模型自主 `ask_user_question` → 带 `preferences` 再次调用 → 多级确认卡 → 用户点允许执行 → 后台并发任务 → 完成通知」。不带 `preferences` 的首次握手不弹卡、不提交；带非空 `preferences` 后才走确认卡，用户点「允许执行」后直接进入预检与后台任务，无需再等一次文字同意。拒绝或跳过视为拒绝，不建任务、不发上游、不耗额度（见[调用前询问握手](#调用前询问握手preferences-与提问规则)）。
4. **可配置超时与「不超时」**：默认超时 **120 秒**未回复自动取消（`APPROVAL_TIMEOUT`），不提交也不扣额度；可选 `30 / 60 / 120 / 300 / 600` 秒或 `0`（不超时，一直等待用户选择）。会话中断（`ASK_ABORTED`）则直接取消该次工具调用（见[`behavior.confirmation` 设置](#behaviorconfirmation-设置)）。
5. **拒绝 / 取消 / 超时后的「选项卡」引导**：`tools/post-execute` 监听识别 `APPROVAL_REJECTED`、`APPROVAL_CANCELLED`、`APPROVAL_TIMEOUT` 及对应原生错误文本，向工具结果追加引导提示，要求模型立即用 `ask_user_question` 弹出选项卡（「按原参数重新确认 / 修改参数后重试 / 取消本次生成」，可附具体备选参数），**不得自行重试、改参数或换工具绕过**（见[拒绝、取消与超时后的选项卡引导](#拒绝取消与超时后的选项卡引导)）。
6. **免费模型免确认**：`behavior.confirmation.skipModels` 默认 `"mimo-tts, mimo-v2.5-tts"`，命中的供应商或模型直接放行、不弹确认卡、不查预估费用，可连续调用；清空该字段即恢复所有模型均需确认（见[免费模型免确认](#免费模型免确认)）。
7. **新供应商：小米 MiMo TTS（`mimo-tts`）**：内置「小米 · MiMo TTS」协议与预设，支持朗读与唱歌（`mimo-v2.5-tts`）、声音克隆（`mimo-v2.5-tts-voiceclone`）与音色设计（`mimo-v2.5-tts-voicedesign`）三个模型，内置 8 个音色、`wav` / `mp3` 格式与风格指令参数；三个模型当前均免费（见[小米 MiMo TTS 详解](#小米-mimo-ttsmimo-tts详解)）。
8. **6 个生成工具后台化与多任务并发**：预检通过后通过宿主 `ctx.jobs.start` 提交 `kind: "media-generation"` 后台任务（输出上限 64 KiB），立即返回 `{ status: "running", jobId, kind, model, count?, hint }`；完成自动通知（忙碌时下一步注入、空闲时唤醒），`job_kill` 取消。支持 `tasks` 数组（任意数量，至少 1 个独立任务）或 `output_count`（任意正整数，默认 1，同参数多份，无上限）在一次调用里并发执行且**只返回一个 `jobId`**；每次工具调用是一次独立申请、单独确认，所有任务放进同一次申请；用量只记实际成功生成的任务。旧 `output_index` / `batch_confirmation` 已弃用忽略，`authorizeOutput` 简化为直接放行。宿主无 `jobs` 时回退同步（见[后台生成与完成通知](#后台生成与完成通知)）。
9. **插件自带运行时技能 `media-generation`（简明申请生成流程版）**：通过可选 `skills` 服务注册（`source: "bundled"`、`provider: "dsh-multimodal-support"`），正文约 2005 码元（31 行、5 个小节），只写「工具（8 个）、按顺序的 8 步申请生成流程、多张图片与多任务、免费模型、详细用法在哪里」。详细参数、提问模板、`sizeTable`、示例与常见错误统一放在本文与 [docs/DETAIL.md](DETAIL.md)，技能正文明确指引模型去查文档（见[自带运行时技能](#自带运行时技能-media-generation)）。
10. **原生设置 UI 双选项卡**：「设置 → 生成」顶部改为「模型 / 设置」双选项卡。「模型」选项卡采用 kind 分段 + 当前模型行卡 + 原生 `rowCard` 供应商卡（凭证点、编辑/删除、原地编辑器）+ 卡内可展开模型行 +「+ 添加供应商」；「设置」选项卡依次排列提示词、生成行为、确认与询问、账户余额、价目表、用量与费用六张分组卡（见[交互界面](#交互界面定稿-v3已实现)）。
11. **价目表与费用预估（默认全空，不内置参考价）**：新增 `host/pricing.js` 与 `pricing.json`，支持 `张 / 秒 / 千字符 / 首 / 次` 五种计费单位（`image`、`second`、`1k_chars`、`track`、`call`）。确认卡显示「预估费用：¥0.30（1 张 × ¥0.30/张）」；未配置单价或当前为 Auto 时只提示前往「设置 → 生成 → 设置 → 价目表」填写，**不阻止生成**（见[价目表计价与用量账本](#价目表计价与用量账本)）。
12. **用量与费用账本**：每次成功生成（后台与同步路径一致）在 `usage.json` 追加一条用量记录（含时间、工具、模型、数量、单价、费用、`jobId` 等；未配置价格时 `cost` 为 `null`），滚动保留最近 5000 条；设置页「用量与费用」卡展示今日 / 本月 / 累计费用与次数以及按模型分组汇总。失败、拒绝、超时或仅返回 `needsSettings` 不记账。
13. **账户余额轮询**：新增 `host/balance.js`（`createBalancePoller`）与「账户余额」卡，支持 Moonshot / Kimi、DeepSeek、MiniMax 三家官方余额接口；TTL 5 分钟、后台定时 5 分钟、单次 10 秒超时、并发去重，快照字段白名单绝不含密钥。小米 MiMo、OpenCode Go 等无公开余额接口的服务仅显示脚注说明（见[账户余额轮询](#账户余额轮询)）。
14. **配置契约 v2 与向后兼容**：`media.json` 使用 `version: 2` 结构（统一 `providers` 数组 + `active` + `behavior`），凭据只保存引用（`keyRef` 等）不写明文；2.0.0 的 v1 配置文件在读取时自动迁移并原子写回为 v2，原 v1 数据不丢失。

> 历史兼容说明（2.0.0 相对 1.x 的破坏性变更，已在 2.0.0 完成，2.1.0 继续沿用）：旧 `extraVideoModels` / `extraAudioModels` / `extraPdfModels` 等 `extra*` 字段已移除，改用 `modelOverrides`；生成工具统一使用不带 `mo` 的名称（`image_generate` 等），不再注册 `mo_*`；dsh-mo-anything 的媒体读取工具不随本插件提供，改用内置 `read_image` 与本插件的读取工具；生成配置保存在自有 `media.json`，首次运行且自有文件缺失或为空时一次性只读导入旧 `mo-image` / `mo-anything` 配置；bundle 拆分为三行。

## 功能总览

| 子系统 | 提供方 | 核心能力 | 详细章节 |
| --- | --- | --- | --- |
| 原生媒体输入桥接 | `dsh-multimodal` | 在请求边界把本地音视频、PDF 与 DSH 附件转为协议原生内容块；能力驱动模型门禁；上游拒收时自动回退普通文件一次 | [模型能力门禁](#模型能力门禁)、[内置协议与格式支持](#内置协议与格式支持)、[发送容错](#发送容错媒体被上游拒绝时回退普通文件) |
| 媒体读取工具 | `dsh-multimodal` | `read_video` / `read_audio` / `read_pdf`（对齐内置 `read_image` 契约）与 `load_media`（另有兼容别名 `view_video` / `listen_audio`），按路由与模型做能力门禁 | [媒体读取工具](#媒体读取工具6-个) |
| 每会话请求头 | `dsh-opencode-session-header` | 规则驱动的请求头注入（默认给 OpenCode Go 路由带 `x-opencode-session`），支持多条件 AND、模板占位符、旧字段兼容与可选本地 trace | [会话头规则语法](#规则语法)、[会话头 6 项设置](#会话头组件-dsh-opencode-session-header-的-6-项设置rules-5-个兼容旧字段) |
| 媒体生成子系统 | `dsh-multimodal-generation` | 8 个生成/设置工具、18 个图像协议适配器、51 个音视频生成器实现（含 MiMo TTS）、提示词方言与预设库、后台任务与完成通知 | [媒体生成子系统](#媒体生成子系统) |
| 生成确认与费用透明 | `dsh-multimodal-generation` | 强制确认卡（`userQuestions` approval 卡）、超时与拒绝后选项卡引导、免费模型免确认、价目表与用量账本、账户余额轮询 | [强制确认卡](#强制确认卡生成前确认)、[价目表计价与用量账本](#价目表计价与用量账本)、[账户余额轮询](#账户余额轮询) |
| 原生风格交互 UI | 客户端 `client.js` | 输入框生成模型选择器、原生上传附件真缩略图、14 个工具调用行与媒体预览、侧栏「生成」双选项卡设置页、子代理路径提及内联 | [交互界面](#交互界面定稿-v3已实现)、[子代理会话](#子代理会话机制路径提及-发送时自动内联) |

- **零运行时依赖、零安装脚本、零遥测**：`package.json` 无 `dependencies`、无 `preinstall` / `install` / `postinstall` / `prepare` 脚本，唯一脚本是本地 `npm test`（`node --test`）；不请求任何外部 CDN（PDF.js 由本地 `vendor/pdfjs/` 静态路由懒加载提供）。
- **不绑定特定模型名单**：不再内置静态的「支持视频/音频/PDF 模型名单」，准入由协议能力矩阵、DSH 声明模态、`modelOverrides` 与 `disabledModels` 动态决定。 **用户掌控生成模型与费用**：生成供应商与模型由用户选择，工具绝不擅自切换供应商或改用本地脚本绘图替代；2.1.0 起每次可能产生费用的生成前都有显式确认卡。

## 三个组件（默认都开启）

`cordis.patch.yml` 插入三行组件配置，三行拥有各自独立的名称、图标、说明与设置界面：

| 行 id | 模块标识（`name`） | 默认 | 宿主侧职责 | 客户端 / UI 侧职责 |
| --- | --- | --- | --- | --- |
| `dsh-multimodal` | `dsh-multimodal-support`（包主入口 `index.js`） | **开启** | 媒体请求桥接（`multimodal.js`）、`read_video` / `read_audio` / `read_pdf` / `load_media`（及 `view_video` / `listen_audio`）6 个读取工具、桥接设置 schema | `client.js` 通过该行挂载（裸包名使 `dsh-client-modules` 加载客户端入口）；负责输入框附件卡、生成模型选择器、全部 14 个工具调用行、设置页与轮次末尾预览等全部前端槽位 |
| `dsh-opencode-session-header` | `dsh-multimodal-support/opencode-session-header` | **开启** | 规则驱动的每会话请求头（`session.js`，监听 `llm-pi-ai/request-headers`；默认规则为 OpenCode Go 带 `x-opencode-session`） | 会话头表单在组合包详情页与该行「配置」卡中展示 |
| `dsh-multimodal-generation` | `dsh-multimodal-support/generation` | **开启** | 8 个生成/设置工具、强制确认门禁与拒绝提示、`media-generation` 技能、`/api/dsh-multimodal-support/*` 本地路由（配置、签名文件、PDF.js、价目、用量、余额）、图像提示词节 | 侧栏「生成」设置组、「模型」页底部入口、生成组件行快速配置卡、8 个生成/设置工具行与轮次末尾生成预览（由 `client.js` 统一注册） |

- 可在「插件」页分别启用或停用三行组件，并通过各自组件行的「配置」按钮或组合包详情表单配置。 桥接组件（18 项）与会话头组件（6 项）的字段均在各自 `Config` schema 中声明为 **`.volatile()`**：保存后**立即对运行中的桥接、工具与会话头生效，不重启也不重挂载插件**，并由 DSH 官方设置服务持久化到 profile 补丁配置。
- 生成组件不使用 `configForms` 表单，其配置独立保存在 `~/.dsh/dsh-multimodal-support/media.json`（以及同目录的 `pricing.json` / `usage.json`），通过本地私有路由读写，保存即生效。 **注意前端入口绑定**：`client.js` 挂在 `dsh-multimodal` 行上（因此 `cordis.patch.yml` 中该行 `name` 使用裸包名 `dsh-multimodal-support`）。若停用 `dsh-multimodal` 行，前端附件卡、选择器与工具调用行也会一并卸载；生成宿主工具仍由 `dsh-multimodal-generation` 行提供，但完整界面体验需要 `dsh-multimodal` 行开启。

## 环境要求

- **DSH 版本**：满足 `package.json` 的 `engines.dsh: "^0.4.0-alpha.1"`（以 `package.json` 中的声明为准）。
- **桥接使用条件**：自行配置好模型路由与密钥，路由端点属于 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Google generateContent 四个端点族之一。桥接本身不创建路由、不修改 `Authorization` 头，也不读取 `.credentials.yaml`。
- **2.1.0 新特性的宿主服务依赖（均为可选优雅降级）**：

| 宿主服务（Cordis） | 用途 | 服务不存在时的行为 |
| --- | --- | --- |
| `credentials` | 按 `keyRef` 等引用存取生成与余额查询 API Key（通常持久化到 `~/.dsh/.credentials.yaml`） | 本次进程内存兜底保存/读取新写入的密钥，并回退同名环境变量；不写 `media.json` |
| `userQuestions` | 弹出 2.1.0 原生确认卡（approval intent） | 门禁回退返回 `{ kind: "ask" }` 交宿主原生 approval 流程（fail-closed） |
| `jobs` | 6 个生成工具后台任务执行、完成通知与 `job_kill` | 回退同步执行并在当前调用内直接返回结果 |
| `skills` | 注册自带运行时技能 `media-generation` | 不注册技能，8 个生成工具照常工作 |
| `webServer` | 注册 `/api/dsh-multimodal-support/*` 本地路由与余额轮询器 | 不注册路由；设置页与组件快速卡无法通过路由读写配置 |
| `systemPrompt` | 注入图像提示词规范与强制确认规则节 | 不注入提示词节，工具与门禁仍正常工作 |

- **媒体生成使用条件**：至少配置一个生成供应商与模型，并在凭据库或环境变量中提供对应 API Key（本地免密钥运行时的协议可除外）。
- **不依赖 ffmpeg / ffprobe**：音视频时长解析全部在本地内存用纯 JS 完成。只有当你希望给不支持原生视频输入的模型抽帧、或把 MiMo 克隆参考音频转成 WAV/MP3 时，才需要本机自行安装可用的 `ffmpeg`（可选，不随插件分发）。
- **可选内核补丁**：仅当自行选择使用 `kernel-patch/` 时，需要系统 Node.js ≥ 18（不要在 Electron 进程内运行）与 `@electron/asar`。

## 安装、升级与生效方式

### 安装

```sh
dsh plugin --profile desktop add github:ayst-z/dsh-multimodal-support
# 或预构建包（tag 与文件名版本需对应所安装的 release）
dsh plugin --profile desktop add https://github.com/ayst-z/dsh-multimodal-support/releases/download/v<version>/dsh-multimodal-support-<version>.tgz
```

也可以在插件源码目录本地打包后安装：

```sh
npm pack
# 生成 dsh-multimodal-support-<version>.tgz 后：
dsh plugin --profile desktop add ./dsh-multimodal-support-<version>.tgz
```

- **npm 包内容**：由 `package.json` 的 `files` 白名单决定，包含入口（`index.js`、`generation.js`、`multimodal.js`、`opencode-session-header.js` 等）、`client.js`、`host/`、`prompts/`、`providers/`、`vendor/pdfjs/`、`kernel-patch/`、`cordis.patch.yml`、locale 与图标，以及 `README.md`、`README.zh.md`、`PRIVACY.md`、`NOTICE.md`、`LICENSE` 和 `docs/`。
- **不随 npm 包发布的内容**：`.github/` 目录（含赞赏码图片 `.github/assets/reward-qrcode.png`）、测试目录 `test/`、Git 元数据与本地 `.tgz` 均不在 `files` 白名单内。赞赏码仅在 GitHub 在线阅读 `docs/README.zh.md` 时显示（见[支持作者](#支持作者)）。

### 升级与重启说明（重要）

升级插件版本或拉取新代码后，不同类型的改动生效方式不同：

| 改动范围 | 生效方式 | 原因 |
| --- | --- | --- |
| 宿主模块（`index.js`、`generation.js`、`multimodal.js`、`session.js`、`host/*.js`、`providers/**`、`prompts/**`） | **必须重启宿主进程**（桌面版完全退出 DeepSeek Harness 含托盘/后台进程后重新打开，或重启对应 `dsh` 服务进程），或触发 profile 组合包重新组装（recompose / reload profile） | Node 进程已缓存旧 ES 模块；仅刷新浏览器页面不会重新执行宿主模块 |
| 客户端脚本 `client.js` | **刷新页面**（或重启 DSH）；若本机运行着开发 watcher 且 DSH 的 client-plugin HMR 接收器处于活动状态，插件客户端改动也可经 HMR 热替换 | `client.js` 在浏览器侧加载；生产/打包安装以刷新页面为准 |
| 桥接 18 项与会话头 6 项设置 | **保存即生效**，无需重启或刷新 | schema 中声明 `.volatile()`，由设置服务实时推送 |
| 生成配置 `media.json`（供应商、模型、`behavior.confirmation` 等） | **保存即生效**，无需重启 | 门禁每次调用经 `store.readSync()` 读取最新快照；设置读写有队列与文件签名缓存 |
| 价目表 `pricing.json` | **保存即生效**，无需重启 | `writePrices` 更新内存缓存并原子落盘，下一次确认卡估算立即使用 |

- **不要指望只刷新页面来加载新的宿主逻辑**：例如 2.0.0 升到 2.1.0 后，如果只刷新网页而不重启宿主，新的确认门禁、MiMo 生成器、计价/余额路由都不会注册，浏览器请求 `/pricing` 或 `/balance` 会失败。
- **重启对进行中任务的影响**：后台生成任务（`ctx.jobs`）是宿主进程内的活动任务，宿主进程退出会中断尚未完成的生成；已落盘的生成文件、已写入的 `usage.json` 与配置不受影响。
- **预览链接跨重启有效**：签名密钥持久化保存在插件数据目录的 `.preview-key`（32 字节随机密钥，权限 `0600`），因此重启宿主后，之前生成通知或工具预览里的签名文件 URL 仍然有效（前提是对应文件未被移动或删除）。

## 模型能力门禁

插件不内置任何「支持视频/音频/PDF 的模型或供应商静态名单」。一种媒体类型（`video`、`audio`、`pdf`）只有**同时**满足以下条件才会被准入用于请求桥接：

> **准入条件 = 协议能力矩阵 ∧（DSH 模型设置声明的输入模态 ∨ `modelOverrides` 覆盖）∧ ¬`disabledModels`**

1. **协议能力矩阵**——请求所属端点族能承载该类型：

| 请求端点（URL 路径后缀特征） | 协议 | `video` | `audio` | `pdf` |
| --- | --- | --- | --- | --- |
| `/chat/completions` | OpenAI Chat Completions | 支持 | 支持 | 支持 |
| `/responses` | OpenAI Responses | 支持 | 支持 | 支持 |
| `/messages` | Anthropic Messages | 支持 | **不支持（不承载）** | 支持 |
| `/models/<id>:generateContent`、`:streamGenerateContent` | Google generateContent | 支持 | 支持 | 支持 |

2. **模型能力**——该模型在 DSH 模型设置里声明了对应输入模态（经 `llm.resolveModelInfo(provider, model)` 得到的 `inputModalities`，与内置 `read_image` 同一契约），或者 `modelOverrides` 中有匹配条目。
3. **未被排除**——模型（`model` 或 `provider/model`，不区分大小写）不在 `disabledModels` 中。

除上述三项外，请求桥改写媒体字节还必须满足：

- `enableBridge` 开启（总开关，关闭时媒体读取工具也一并拒绝调用）；
- URL 的协议为 **HTTPS**、`POST` 方法，且主机名在 `targetHosts` 白名单内（默认 `opencode.ai`、`api.kimi.com`、`api.xiaomimimo.com`、`api.minimax.cn`）；
- 属于**主模型调用**（`purpose` 未定义；标题生成、上下文压缩等辅助调用永不改写）；
- 请求体为可解析的 JSON，且文件通过体积、时长与单次请求总字节预算限制；
- HTTP/HTTPS 文本 URL（除 `file://` 外）不会被当成本地路径扫描上传。

**媒体读取工具的门槛**：`read_video` / `read_audio` / `read_pdf` / `load_media`（及别名）在调用时校验 `enableBridge` 与模型门禁（第 2–3 步，当前路由经 `llm.resolveModelInfo` 解析声明模态）。工具成功读取后，其媒体块能否在下一次请求中作为原生媒体发出，仍由协议能力矩阵（第 1 步）决定——例如音频即使被工具成功读取，也不会以原生音频块发往不承载音频的 Anthropic Messages。

### `modelOverrides` 写法

在设置表单里每行一条（YAML / `config` 中每个数组元素一条），格式为 `<目标>: <模态列表>`：

```text
gemini-4-argon: video,audio,pdf
opencode-go/kimi-k3: video
my-relay/gpt-6-luna: pdf
```

- `目标` 可以是不带斜杠的模型 ID，也可以是 `provider/model`（至多一个斜杠，斜杠两侧均非空，且不能包含空白、逗号或分号）。
- **带斜杠**的条目只精确匹配该 `provider` 下的该模型；**不带斜杠**的模型 ID 跨 provider 匹配所有同名模型。匹配均**不区分大小写**。
- 模态为 `video`、`audio`、`pdf` 的英文逗号分隔子集（自动 trim 每项）。
- **保存时 schema 严格校验并拒绝非法项**：空字符串、缺少冒号、`target` 为空或含非法字符、多于一个斜杠、空模态列表、未知模态、同一行内重复模态，以及**重复的目标（`target` 忽略大小写后重复）**都会被拒绝保存。运行时若读到非法条目则静默忽略非法项。
- **并集语义**：覆盖是在 DSH 已声明模态之上的 **OR 并集追加**，不会收回模型已声明的模态。由于同一 `target` 不能重复，并集主要来自「裸模型名目标」与「`provider/模型` 目标」等不同条目同时命中同一个模型（例如同时写了 `kimi-k3: video` 与 `opencode-go/kimi-k3: pdf`，则 `opencode-go` 下的 `kimi-k3` 获得 `video + pdf`）。 **`disabledModels` 优先级最高**：在自定义表单中以逗号分隔输入（schema 存储为字符串数组 `string[]`）的模型 ID 或 `provider/model`，不区分大小写；一旦列入，无论 DSH 声明了什么模态、无论 `modelOverrides` 怎么覆盖，请求桥接与媒体读取工具都一律拒绝。工具会给出与「未声明模态」不同的明确错误说明。

当模型未声明某模态时，媒体工具会**拒绝调用并提示补救方法**：到 DSH 模型设置中声明该输入模态，或在 `modelOverrides` 中加入形如 `<模型>: <类型>` 的条目；因 `disabledModels` 被排除的模型会得到「listed in disabledModels」的单独说明。

### 桥接插件自带的输入类型勾选（模型行内注入）

桥接插件不需要修改 DSH 内核或 `app.asar`，也不在模型页底部另起面板，而是把复选框直接放进每个模型展开后的原生「输入类型」行：

- **位置与注入方式**：`client.js` 的 `installBridgeInputTypeInjector` 扫描原生 `fieldset`（`legend` 为「输入类型」/ `Input types` 等），通过 React fiber 读取 `model`、`provider` 与声明模态；克隆原生 `Checkbox` 的 `<label>` DOM，在 `文本`、`图片` 右侧追加 `音频`、`视频`、`PDF` 三个复选框。原生 `文本` / `图片` 复选框完全不受影响；`settings.models.footer` 只保留「媒体生成模型 →」入口。
- **数据来源**：宿主私有只读路由 `GET /api/dsh-multimodal-support/bridge/models`（`host/bridge-models.js`）经公开的 `llm.listProviders()` / `llm.listModels(provider)` 读取模型目录（缺失时回退 `llm.resolveModelInfo`），仅返回白名单模态 `text/image/audio/video/pdf`，不含密钥；该目录用于切换时把裸条目展开为各已知 provider 的 `provider/model` 条目。
- **勾选与禁用**：勾选状态 = DSH 原生声明 ∨ `modelOverrides` 命中。DSH 原生已声明的媒体类型保持勾选并禁用；被 `disabledModels` 排除的模型禁用；`modelOverrides` 存在无效/重复条目时全部禁用并提示先修正。文本 / 图片仍由原生控件管理。
- **写回 `modelOverrides`**：勾选或取消时直接读取配置服务的原始命名空间视图（`value/user` 与 `revision`），并调用 `scope.mutate([{ op: 'set', path: ['modelOverrides'], value: [...] }], revision)`（清空时用 `unset`）写回 `dsh-multimodal` 组件配置，自动保存到 profile，无需另点保存。直接读取原始视图是为了绕开 `SettingsFormModel` 对含自定义校验 schema 的插件配置可能停留在 `loading`（`value` 为空）的问题；写入后配置镜像更新会触发行内状态同步。为支持逐模型取消，裸条目（如 `mimo-v2.6-flash: video,audio`）会在首次切换某行时展开为各当前已知 provider 的 `provider/model: kinds`（兄弟模型保持原状态），其它无关条目原样保留，kinds 固定按 `video,audio,pdf` 排序。
- **回退**：`/bridge/models` 失败不影响勾选状态读取；切换时若目录不可用则至少按当前 `provider/model` 生成条目。原生模型设置与桥接运行不受影响。

## 内置协议与格式支持

- 桥接按请求 URL 自动分派协议：`/chat/completions` → OpenAI Chat Completions；`/responses` → OpenAI Responses；`/messages` → Anthropic Messages；`/models/<id>:generateContent` 与 `:streamGenerateContent` → Google generateContent。OpenCode Go 的 Responses / Messages / Google 路由只要 base URL 以这些路径结尾同样适用。
- 桥接输出的**协议原生内容块**写法如下（Anthropic Messages 不承载音频）：

| 端点族 | `video` | `audio` | `pdf` |
| --- | --- | --- | --- |
| OpenAI Chat Completions | `video_url`（base64 data URL） | `input_audio` | `file` 内容块（`file.filename` + `file_data` base64 data URL） |
| OpenAI Responses | `input_video` | `input_audio`（`audio_url` data URL） | `input_file`（`file_data` data URL） |
| Anthropic Messages | `type: "video"` 块（base64 `source`） | —（协议矩阵不承载） | `type: "document"` 块（`application/pdf` base64 `source`） |
| Google generateContent | `inlineData` | `inlineData` | `inlineData`（`application/pdf`） |

- **支持文件格式与魔数**：视频 `.mp4`、`.mov`、`.avi`；音频 `.mp3`、`.wav`、`.m4a`、`.aac`；PDF `.pdf`（文件字节必须以 `%PDF-` 开头，否则拒绝）。上传附件句柄、用户消息中的本地路径、媒体工具结果共用同一套体积、时长与格式限制。 **时长解析（纯 JS，本地内存完成）**：MP4 / M4A / MOV 读取 `mvhd` box，AVI 读取 `avih` header，WAV 读取 `fmt` / `data` 计算码率与数据时长，MP3 逐帧遍历帧头，AAC ADTS 逐帧遍历。不启动任何外部进程。
- **输入框走 DSH 原生上传**：`+` 菜单是唯一上传入口，文件选择器统一放宽为**全文件**（`accept="*/*"`）；拖放、粘贴、选择均调用与图片一致的 `conversation.createDrafts` → DSH `fileUpload` 原生流程（在捕获阶段处理，绕开内核仅收图片的限制）。待发送附件卡显示真缩略图——图片缩略图、视频首帧、音频波形、PDF 首页缩略图（本地 vendored PDF.js 懒加载渲染）/ 文件卡——并带文件名、大小、上传进度与重试/移除。
- **主会话路径自动转卡**：在主会话输入框键入或粘贴本地媒体路径会自动转为真附件卡。不会发往插件专用上传端点，也不存在插件暂存目录。发送后 DSH 照常保存持久化 `file` 块；若当前路由、模型、协议与类型均准入，请求桥会校验附件（DSH 附件库 `attachments/v1/files` 内真实路径、字节数与 SHA-256 前缀）并转为原生媒体块与感知提示（`injectGuidance`）；否则该文件保持普通 DSH 附件，可被文件工具读取。原插件 `▷` 媒体按钮已删除。
- **不修改请求鉴权**：请求桥从不构造或修改 `Authorization` / `Cookie` 头，只在改写请求体后移除旧的 `content-length`。

### 媒体读取工具（6 个）

| 工具名 | 参数 | 作用与返回 |
| --- | --- | --- |
| `read_video` | `file_path`（必填） | 读取 `.mp4` / `.mov` / `.avi` 视频，作为原生视频输入提供给已声明视频能力的当前模型 |
| `read_audio` | `file_path`（必填） | 读取 `.mp3` / `.wav` / `.m4a` / `.aac` 音频，作为原生音频输入提供给已声明音频能力的当前模型 |
| `read_pdf` | `file_path`（必填） | 读取 `.pdf` 文档（校验 `%PDF-` 头），作为原生文档输入；自带 `presentCall`（`kind: "read"`） |
| `load_media` | `file_path`（推荐）或 `path`（兼容别名） | 按扩展名自动判定 `video` / `audio` / `pdf` 后执行同一套门禁与读取 |
| `view_video` | `path`（必填） | `read_video` 的兼容别名 |
| `listen_audio` | `path`（必填） | `read_audio` 的兼容别名 |

- **契约对齐内置 `read_image`**：三个 `read_*` 使用单一 `file_path`（绝对路径或相对会话工作目录），回执由 `<path>…</path>`、`<type>video|audio|pdf</type>`、`<content>…</content>`（含 MIME、字节数、可解析出的秒级时长）三段标签组成，并附带一行内部标记 `[dsh-multimodal-support:media-tool]` 加 JSON 元数据。工具 `timeoutMs` 均为 `30000`。
- **桥接转换**：下一次请求时，桥接把内部标记从模型可见文本中剥离（只留干净的 `<path>` / `<type>` / `<content>` 信封），并在能承载该类型的协议位置附加原生媒体块（用户消息、工具结果等按协议规则处理，如 Anthropic `tool_result` 中的媒体转为相邻的后续 user 消息）。标记内绑定 `kind`，不能把音频标记走私进不支持音频的协议块。
- **门禁与补救提示**：未声明对应模态且未在 `modelOverrides` 覆盖时，工具抛出带补救指引的错误；被 `disabledModels` 排除时报禁用名单错误；超出体积/时长上限时直接拒绝读取。
- **无原生视频输入时**：`read_video` 的工具描述会提示用 shell 的 `ffmpeg` 抽帧再用内置 `read_image` 读帧；`ffmpeg` 不随插件分发，也不是插件运行的必要条件。内置 `read_image` 始终由 DSH 内核提供，本插件不注册同名工具也不改动其工具视图。
- **mo 读取工具不提供**：原 dsh-mo-anything 的媒体读取工具自 2.0.0 起不再提供。

## 发送容错（媒体被上游拒绝时回退普通文件）

请求桥把本地媒体内联为原生媒体块后若被上游拒收，会在**同一次模型调用内**自动改用「普通文件」形态重发**一次**（不把该错误直接抛给会话）：

- **触发重发的条件**（满足其一）：
  - HTTP 状态码为 `400`、`413`、`415`、`422`；
  - 或 HTTP `5xx` 响应体（只读取 `response.clone()` 的文本，保留原始响应）命中媒体类错误信号，例如 `invalid_request_error`、`invalid request`、`file too large`、`payload too large`、`entity too large`、`request too large`、`unsupported media/content/file type`、不支持的音频/视频/媒体格式、文件/媒体超出大小限制等。
- **绝不重发的响应**：`401`、`403`、`404`、`429` 以及其他非媒体类 `4xx`；这些响应原样返回，不产生第二次请求。
- **重发替换范围**：只把本次由桥接插入、且普通文件形态与原生块不同的媒体块替换为最接近的普通文件表示，其他正文、系统提示与未替换的媒体保持原样：

| 协议 | 回退后的普通文件块形态 |
| --- | --- |
| OpenAI Chat Completions | `{ type: "file", file: { filename, file_data: "data:<mime>;base64,…" } }` |
| OpenAI Responses | `{ type: "input_file", filename, file_data: "data:<mime>;base64,…" }` |
| Anthropic Messages | `{ type: "document", source: { type: "base64", media_type, data } }`（尽力而为：Anthropic 官方仅支持 PDF/纯文本 document，无通用二进制块） |
| Google generateContent | 不参与回退（`inlineData` 没有独立的普通文件表示） |

- 原生形态本身就已经是普通文件形态的块（如部分 PDF `file` / `input_file` 块）不会被重复替换。
- **提示语同步**：被回退媒体的感知说明文本从「… is attached directly below as native model input …」同步替换为「… is attached below as a regular file.」，避免模型误以为仍能直接感知原生媒体；未回退媒体的说明保持不变。
- **失败与边界处理**：只有确实存在可回退块时才发起重发；若回退请求发送异常或返回非 2xx，取消/丢弃回退响应体并**返回第一次的原始错误响应**。日志只写固定文案（模型 ID、HTTP 状态或错误信号摘要、回退条目数），绝不记录请求体、媒体字节、请求头或提示词；回退复用同一 URL 与请求头，不新增任何接收方。

## 子代理会话（机制：路径提及 → 发送时自动内联）

子代理（subagent / 引导输入）会话同样渲染本插件的全套 UI：输入框右侧「生成模型」选择器及其面板/模型菜单、附件卡槽位、全文件选择器（`accept="*/*"`，并清除内核加在子代理输入上的 `disabled`）与拖放，以及全部 14 个工具调用行和轮次末尾预览。

> **重要：子代理协议不接受文件附件。** DSH Host 对子代理输入携带文件附件会以 `subagent/attachment-invalid` 拒绝，子代理没有文件上传通道；因此主会话与子代理机制不同，但最终媒体输入效果等价。

- **主会话**：选择 / 拖放 / 粘贴文件 → `conversation.createDrafts` → DSH `fileUpload` 上传并保存为原生附件；发送后请求桥校验附件并内联为原生媒体块。
- **子代理会话**：选择或拖入本地媒体文件时，客户端**不调用上传**，而是把每个文件转为路径提及 `@"<绝对路径>"`（带双引号，含空格的路径保持完整）追加到子代理输入框草稿，同时在草稿上方显示本地视觉附件卡（图片/视频显示浏览器本地缩略图，其余显示文件名；仅用浏览器 object URL，不上传、不落盘），卡片固定标注「**发送时随消息内联**」。发送时宿主 `autoScanUserPaths` 从用户消息中提取 `@"绝对路径"`（也识别 `file://`、引号、反引号、Markdown 链接与裸路径词元），按扩展名识别媒体并读取本地文件，在请求边界内联为原生媒体块。发送后草稿清空，对应的本地视觉卡自动消失。
- **子代理内键入 / 粘贴路径**：不触发「自动转附件卡」（该功能在子代理会话内关闭，避免把 `@"路径"` 误当上传）；`@"绝对路径"` 原样保留在草稿里，发送时同样由宿主自动内联。
- **主会话上传失败回退**：主会话上传失败（`createDrafts` 抛错或 `addAttachments` 返回 `false`）时，先释放草稿（`releaseDraftAttachments`），再回退为同样的 `@"绝对路径"` 路径提及写入草稿，由宿主在发送时内联。
- **限制不变**：内联媒体类型仍需通过协议能力矩阵与模型门禁，并受体积、时长与总预算限制；不准入时路径文本原样保留在消息里，不发送媒体字节。

## 设置入口（界面表单 + 配置文件）

桥接与会话头属于组件配置，生成配置在独立的「生成」设置页。现有全部入口：

1. **设置弹窗左侧栏「生成」设置组**（`settings.section`，id `dsh-multimodal-generation`，order `30`，排在原生「模型」之后，自带「生成」分组图标）：
   - 页顶有「← 模型设置」返回原生模型页；原生「模型」设置页底部（`settings.models.footer`）有「媒体生成模型 →」入口；每个模型行的「输入类型」行内有桥接插件注入的 音频 / 视频 / PDF 复选框（见上文）。
   - 页内顶部为「**模型 | 设置**」双选项卡（默认「模型」），下方有「图像 / 音频 / 视频」类型分段。详见[交互界面](#交互界面定稿-v3已实现)。
2. **插件页组合包详情表单**：「插件」→「已安装」→ 点击组合包卡片，在说明文字下方、组件列表上方（`plugins.bundle.config` 槽位）显示双标签表单：「桥接设置 (dsh-multimodal)」与「OpenCode 会话头设置」。
3. **各组件行的「配置」按钮**（`plugins.row.config` 槽位）：
   - `dsh-multimodal`：打开桥接 18 项表单。
   - `dsh-opencode-session-header`：打开会话头 6 项表单。
   - `dsh-multimodal-generation`：打开生成快速设置卡（`GenerationRowCard`）——按图像 / 音频 / 视频三行分别选择 Auto 或固定模型（固定模式下可选供应商与模型下拉），切换当前类型的「输出上限」（`outputLimit`）与全局「自动附加到上下文（`proactiveRead`）」开关，底部有「打开完整生成设置 →」跳转到侧栏「生成」设置组。行卡不直接编辑供应商 API Key，完整供应商/模型增删改在侧栏「生成 → 模型」完成。

- **持久化位置**：桥接 18 项与会话头 6 项由官方设置服务保存到 profile 补丁文件；生成配置由上述生成 UI 经本地 `GET` / `PUT` `/api/dsh-multimodal-support/config` 写入 `~/.dsh/dsh-multimodal-support/media.json`（生成子系统的唯一配置来源）。
- 桥接与会话头表单留空或点重置按钮会恢复为组合层 / schema 默认值。完整的 18 + 6 项设置表见[设置项参考](#设置项参考)。
- **手动 YAML 覆盖**：也可在 `cordis.patch.yml`（或 profile 补丁）中给 `- id: dsh-multimodal` / `- id: dsh-opencode-session-header` 写 `config:`（注意组合层 `config` 为**整体替换**语义，未写的字段需自行补齐；`.volatile()` 表单持久化与手动补丁同时存在时以设置服务合并结果为准）：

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

## 媒体生成子系统

媒体生成子系统挂在独立组件行 `dsh-multimodal-generation` 上（包主入口 `index.js` 只挂桥接，不注册生成工具）。图像生成/编辑与音频、视频生成/编辑工具是对 dsh-mo-anything 的**功能性重写**：沿用其工具语义与协议/参数事实目录，工具命名去掉 `mo` 前后缀，实现全部在本仓库内（不是运行时依赖，也未 vendor 上游源码）。上游归属：dsh-mo-anything，MIT License，Copyright (c) 2026 CM-Silence；完整声明见 [NOTICE.md](../NOTICE.md)。

### 工具清单（8 个工具）

| 工具名 | 类别 | 作用与关键参数 | 确认卡 / 后台行为 |
| --- | --- | --- | --- |
| `image_settings` | 设置读取 | 读取图像生成/编辑设置：完整快照（`refresh: true`）、相对上次的增量（`changes` / `removed` + `baseRevision`）或 `{ unchanged: true }`；传 `model`（须在当前可选范围内）读取候选模型的提示词方言、尺寸/质量模式与参数规格；Auto 模式返回 `models`、`editModelIndexes` 与稳定的 `candidateRevision` | **不弹确认卡、不同步建后台任务**，纯本地读取 |
| `media_settings` | 设置读取 | 读取音频或视频生成设置；参数 `kind`（`audio` / `video`，省略读两者；传 `model` 时必填）、`model`（1–256 字符候选或固定模型 ID）、`refresh`；返回该模型的 `promptGuide`、`audioType`、Auto `options`、`promptPreset`、参考素材能力、`outputLimit` 与 `candidateRevision` | **不弹确认卡、不建后台任务**，纯本地读取 |
| `image_generate` | 生成（图像） | 用当前生效的图像模型与供应商按 `prompt` 生成新图；可选 `size`、`quality`（Auto 模式接受）、`params`、`model`（Auto 必填）、`provider`，以及新增的 `preferences` 与 `tasks` | 无 `preferences` 先返回提问规则；带非空 `preferences` 后过确认卡并后台并发 |
| `image_edit` | 生成（图像） | 用 **1–16 张**参考图 `images`（本地路径或 HTTP(S) URL）编辑或重混图像；`images` 顶层不设 schema `required` 而在预检内按单任务/每个 `tasks` 项检查非空；支持 `tasks` / `preferences` | 同上；模型需 `canEdit` |
| `audio_generate` | 生成（音频） | 按当前音频模型与 `audioType` 生成语音（TTS）、唱歌、音乐或音效；`prompt` 在 `speech` 类型下是逐字台词/歌词，在音乐/音效下是风格描述；`options` 传 Auto 参数，`inspect_result` 控制是否只回路径 | 同上；`speech` 时 `prompt` 支持 MiMo 等 TTS 方言 |
| `audio_edit` | 生成（音频） | 用参考音频编辑或重混音频；每个任务须给 `audios`（HTTP(S) URL 数组，顶层 schema 移除 `required` 改由 `execute` 内 `checkMediaRefs` 预检；数组上限 10）；支持 `tasks` / `preferences` | 同上 |
| `video_generate` | 生成（视频） | 按当前视频模型与 `prompt` 文生视频；`options` 传 `duration` / `resolution` / `ratio` 等 Auto 参数（仅限 `settings.options` 列出的键） | 同上；内部超时较长（见[后台生成与完成通知](#后台生成与完成通知)） |
| `video_edit` | 生成（视频） | 用参考图 `images` 或参考视频 `videos` 编辑/生成视频；顶层 schema `anyOf` 已移除，改为每个任务（含 `tasks` 每项）在预检中要求 `images`/`videos` 至少其一；支持 `tasks` / `preferences` 与 `image_mode` | 同上 |

- **没有单独的生成媒体读取工具**：查看生成的图片用内置 `read_image`；观看已有或生成的视频用本插件 `read_video`（模型不支持原生视频时 `ffmpeg` 抽帧 + `read_image`）；收听音频用本插件 `read_audio`。生成工具本身默认只交付图片行或本地路径/链接，除非用户明确要求，不主动读取、评价成品。
- **`inspect_result` 与 `proactiveRead`**：音频/视频工具的 `inspect_result: true`（仅在用户明确要求检查成品时传）使同步结果文本只返回 `{ path }` 便于读取，并跳过自动 `concludeTurn`；`proactiveRead`（默认 `false`）开启时，成功生成会把文件写入 DSH 附件库并在同步工具结果中附带原生 `image`（图像）或 `file`（音视频）块（后台完成通知不附这些块，见下节）。

### 调用契约、settings 握手与输出上限

1. **先读 settings（settings 握手）**：每个会话首次使用 `image_generate` / `image_edit` 前应先调 `image_settings`，首次使用 `audio_*` / `video_*` 前应先调 `media_settings`。若生成工具返回 `{ needsSettings: true, settings?, note }`，表示本次**没有提交任何生成请求**：应用返回的设置（全量快照直接替换；增量在 `baseRevision` 对应状态上应用 `changes` 并删除 `removed` 键）后在**后续步骤**重新调用。配置在两次调用之间被用户改动（`stale`）、距上次完整快照超过刷新窗口或上下文代次变化（`refresh`）时也会触发 handoff。
2. **同一步保护（`readInStep`）**：如果模型在同一个并行工具步（同一个 `exec.toolSet`）里同时调用了 `image_settings` 与 `image_generate`，生成工具检测到该步已读取相同签名配置时会返回 `needsSettings` 提示「在下一步重新调用」，避免模型还来不及看设置内容就已提交生成。
3. **多份与多任务参数（新 `outputLimit` 语义）**：6 个工具的参数 schema 顶层新增了 `tasks` 与 `preferences`，并保留 `outputParameters` 的三个字段（其中 `output_count` 的 schema 为 `{ type: "integer", minimum: 1 }`，无 `maximum`）：
   - `output_count`：**可选，任意正整数（≥ 1），默认 1，无上限**，表示相同参数的并发成品份数；传了 `tasks` 时被忽略。`normalizeBatchArgs` 会拒绝非整数或小于 1 的 `output_count`（例如 `output_count: 0` 报 `output_count 必须是大于等于 1 的整数（默认 1，数量不限）。`）。
   - `tasks`：**可选数组，长度至少 1（`minItems: 1`，无 `maxItems`，数量不限）**，每项是非空普通对象（`additionalProperties: true`），接受该工具的单任务字段（`prompt`、`size`、`quality`、`params`、`negative_prompt`、`images`、`audios`、`videos`、`image_mode`、`options`、`model`、`inspect_result` 等）。`tasks` 数组或元素非法时抛 `tasks 必须是由至少 1 个任务对象组成的数组（数量不限）。` 或 `tasks 的每一项必须是对象（该工具的单任务参数字段）。`；每项内的 `output_count`/`output_index`/`batch_confirmation`/`tasks`/`preferences` 会被剥离，防止单项放大份数或多报用量。
   - `output_index` 与 `batch_confirmation`：**已弃用并被忽略**（仅为兼容旧调用保留在 schema 中）。`createOutputAuthorization` 现在直接返回 `{ submit: work => work() }` 的包装，**不再生成批次确认码、不做两步 `batch_confirmation` 警告、不做总数锁定或重试次数计数**。`outputLimitDescription` 工具说明也已同步改为：可选 `output_count`（任意正整数，默认 1，无上限）在同一后台 job 里并发多份、或传 `tasks`（任意数量，至少 1 个独立任务），`output_index` 与 `batch_confirmation` 弃用忽略。
   - 批量展开由 `normalizeBatchArgs` 负责：传了 `tasks` 返回任务对象浅拷贝数组；未传 `tasks` 且 `output_count` 为 `2`–`8` 的整数时，把去掉 `output_count`/`output_index`/`batch_confirmation`/`tasks` 后的基础参数复制 N 份；`output_count` 缺省或为 `1` 且无 `tasks` 时返回 `null`（单任务路径）。
4. **模型与供应商选择（Auto vs 固定）**：当前供应商/模型由用户通过选择器或设置页决定。固定模型模式下省略 `model`（传了不等于当前模型的值会被拒绝：`模型只能由用户切换`）；Model Auto（`active.model === "auto"`）下，`image_generate` 必须从 `settings.models` 中挑一个精确 ID 经 `model` 传入（`image_edit` 可省略以使用首个 `editModelIndexes` 支持的模型，或显式指定），音视频 Auto 模式同样要求传 `settings.models` 里的精确 ID。`provider` 若传入必须与当前激活供应商的 `id` 或 `name` 匹配。工具**绝不自行切换供应商来绕过失败**。
5. **`options` 严格受 Auto 参数表约束（重要）**：音视频工具只接受 `media_settings` 返回的 `settings.options` 中**列出的参数键**，值需符合类型、`choices` 枚举与长度/范围限制（`mediaOptions` 校验）。传了未列出的键（例如把某参数固定后仍传该键，或模型条目 `options` 为空对象 `{}` 时传任何 `options` 键）会被拒绝并抛错：`Media settings mismatch (not submitted): Unsupported option: <key>`，**不会静默忽略，也不会提交上游**。固定参数直接写在模型条目的 `options` 值里（非 `null`），由插件自动合并，不需要模型传。
6. **参考素材上限与校验**：

| 参考素材参数 | 适用工具 | 来源要求 | 数量与体积限制 |
| --- | --- | --- | --- |
| `images` | `image_edit`、`video_edit` | 本地路径（绝对路径，或 `image_edit` 可相对 cwd）或 `http(s)://` URL；必须嗅探为 PNG / JPEG / WebP / GIF（魔数校验） | `loadImageReferences` 限制 **1–16 张**，单张 ≤ **15 MiB**，合计 ≤ **48 MiB**（注意：`video_edit` 的 JSON Schema `maxItems` 标为 `VIDEO_IMAGE_MAX_COUNT = 30`，但实际加载仍受 `loadImageReferences` 的 16 张 / 48 MiB 硬上限约束） |
| `audios` | `audio_edit` | 工具预检只接受 `http(s)://` 开头的 URL（`audio_edit` 层拒绝本地路径直传；MiMo 适配器内部虽能处理 data URI/路径，但工具层已限制为 HTTP(S)） | Schema 最多 `MAX_AUDIO_REFERENCES = 10` 个；MiMo 克隆仅接受 1 段且要求 WAV/MP3 |
| `videos` | `video_edit` | 非空字符串（URL 或供应商资产 ID），单个 ≤ 8192 字符 | Schema 最多 `MAX_VIDEO_REFERENCES = 10` 个 |

7. **尺寸、质量与预设**：图像 `sizeMode` 为 `fixed`（模型卡把尺寸设为固定）时忽略/不传 `size`；`sizeMode: "auto"` 时按 `sizeOptions` 或宽高比（`control: "aspect"` 时给 `3:4` 这类比例）传 `size`。`qualityMode` 为 `fixed` 或 `unsupported` 时不要传 `quality`，只有 `auto` 时可从 `qualityOptions` 选。
   - **提示词预设（`promptPreset`）**：预设库存储在 `behavior.promptPresets[kind]`（`{ id, name, content }[]`，名称上限 20 码点，客户端在无库数据时提供内置示例：图像 4 条、音频 3 条、视频 3 条）。预设分两类（由 `content` 是否含 `{prompt}` 决定）：
     - **含 `{prompt}` 槽位**：调用方只需在 `prompt` 里传要填入槽位的文本（不要重复预设文字）；未传或只传空白会报错 `当前预设包含 {prompt}，请在 prompt 中传入要填充的内容。`。提交时插件把所有 `{prompt}` 替换为该文本。
     - **不含 `{prompt}` 的固定模板**：预设 `content` 直接完整替换 `prompt` 提交，调用方**省略 `prompt`**；此时 `promptOptimization` 强制视为关闭（没有槽位可优化）。
     - 使用任何预设时图像侧不自动附加 `negative_prompt`（`negative_prompt` 仅在不使用预设且模型支持时生效）。

### 调用前询问握手（`preferences` 与提问规则）

2.1.0 的完整生成调用流程为：**「工具握手返回提问规则 → 模型自主 `ask_user_question` → 带 `preferences` 再次调用 → 多级确认卡 → 用户点允许执行 → 后台并发任务 → 完成通知」**。与 `image_settings` / `media_settings` 的配合：首次调用某类生成前可先读 settings（技能第 1 步也如此建议）；若未读 settings 就先做握手，握手本身仍返回 `needs_questions` 不报错，但带 `preferences` 正式调用时工具内的 settings 握手仍会检查并按需返回 `needsSettings`（此时不建后台 job，应用 settings 后在后续步骤带同一 `preferences` 重调）。

#### 握手触发条件与返回结构

- **`hasPreferences(args)` 判定**（门禁 `host/generation.js` 与工具 `host/tools.js` 中的函数实现一致）：`args.preferences` 必须是非 `null`、非数组的 `object` **且 `Object.keys(preferences).length > 0`**。因此：
  - 省略 `preferences`、传 `{}` 空对象、传数组或原始值 → **判定为握手调用**；
  - 传 `{ skipped: true }`、或 `{ aspect: "3:4", resolution: "2K" }` 等任意非空键值对象 → **判定已带偏好**，进入 `skipModels` 免确认检查与多级确认卡门禁，然后执行工具预检与后台任务。
- **无 `preferences` 时两道防线都不提交**：① `tools/pre-execute` 门禁在 `next()` 为 allow 后立刻检查 `!hasPreferences(args)` → **直接 `{ kind: "allow" }`，不弹确认卡、不查费用**；② 工具 `execute` 第一行调用 `needsQuestionsResult` → 立即返回提问规则，**不读取上游、不做 settings 或凭据预检、不创建后台 job、不记录 usage**（握手检查在 `imageHandoff`/`mediaHandoff` 和 `normalizeBatchArgs` 之前短路返回——所以首次握手即使同时传了非法 `tasks` 或缺参考图也不会在此步报参数错，带 `preferences` 再调时才校验）。
- **握手返回体结构**（工具输出 `render` 在 `status === "needs_questions"` 时序列化为单条 `JSON.stringify` 文本，6 个工具顶层 `parameters` 的 `additionalProperties: false` 中已加入 `preferences` 与 `tasks` 属性）：

```json
{
  "status": "needs_questions", "kind": "image | audio | video", "tool": "image_generate",
  "rules": {
    "kind": "image", "tool": "image_generate",
    "questions": [ { "id": "aspect", "header": "画幅", "question": "请选择画幅", "options": [ { "label": "1:1 方图（推荐）", "description": "1:1 方图（推荐） 选项" } ], "multi_select": false } ],
    "instructions": "（调用指引文案，见下文）",
    "example": { "preferences": { "aspect": "1:1 方图（推荐）", "note": "填写用户回答摘要或传 { skipped: true }" } }
  },
  "note": "请先调用 ask_user_question 向用户提出 rules.questions 中的问题（可依用户需求调整措辞/选项；用户已明确的项目可省略），得到回答后把结果并入参数并带上 preferences 对象重新调用本工具。"
}
```

- **`rules` 公共字段规则**（`buildQuestionRules`）：`kind` 按工具前缀取 `image` / `audio` / `video`；`tool` 为完整工具名。每题 `multi_select: false`；未显式传 `questionText` 的题 `question` 默认为 `"请选择" + header`（如 `请选择画幅`），只有 `prompt` 题显式传入 `"提示词如何处理？"`；每个选项由 `qOption(label)` 生成，未单独指定 description 时 `description = label + " 选项"`。`rules.example.preferences` 用第一题 `options[0].label`（推荐项）加固定提示 `note` 组成示例。
- **`instructions` 文案**：所有工具共享 `instructionsBase`——指导模型先调一次 `ask_user_question`（每题 `multi_select=false`，可调整措辞/选项、省略用户已明确项），把回答并入参数（`aspect`/`resolution` 映射为 `size` 或 `options`，`duration` 映射为 `options.duration`，`style` 写入提示词或 `options`，`count` 决定数量或 `tasks`），携带非空 `preferences` 重新调用同一工具；若用户已明确全部偏好或要求直接生成，传 `preferences: { skipped: true }` 跳过提问。在此基础上：
  - `image_generate` **额外追加** sizeTable 换算说明（如 `2K 3:4 → 1536x2048`、`1K 1:1 → 1024x1024`、`4K 16:9 → 4096x2304`），并附带 `sizeTable`（位于 `rules` 顶层、与 `questions` 平级）；其他 5 个工具**不带** `sizeTable` 字段。
  - `audio_generate` **额外追加** TTS 说明：若当前是 TTS 语音模型，可改问 `voice` 音色（`冰糖（推荐）/茉莉/苏打/白桦/Mia/Chloe/Milo/Dean`）与 `tone` 语气（`自然（推荐）/温柔/活泼/沉稳`），并**省略 `duration`/`vocal` 两问**。

> **关键机制提醒（必看）**：`preferences` 在工具执行中**只用于确认卡的「用户选择」标签展示，宿主不会读取它并自动换算成 `size`、`output_count`、`options` 或 `prompt`**！判断是否过了握手只看它是不是非空对象。因此模型在第二次调用时必须亲自把答案落到实际执行参数里——例如用户选了「2 张」和「3:4 竖图 / 2K」，第二次调用除了带 `preferences: { aspect: "3:4 竖图", resolution: "2K" }`，还必须实际传 `size: "1536x2048"` 和 `output_count: 2`（或 `tasks`），否则尺寸与数量仍按缺省执行。同理，把 `duration` / `ratio` 塞进 `options` 前必须确认该键在当前模型 `media_settings` 返回的 `options` 中是开放的 Auto 键（模型条目 `options` 里值为 `null` 的键），否则会被 `mergeCallOptions` 拒绝为 `Unsupported option`；未开放为 Auto 的参数应写进提示词或事先在模型卡里配置固定值。

#### 六个工具的 `rules.questions` 完整模板（代码原文）

下表选项标签为 `host/tools.js` 中的精确字符串（第一个即推荐项；技能建议模型把推荐项放第一个并保留 `（推荐）` 后缀）：

| 工具 | 题 `id`（`header`） | `options` 的 `label` 列表（按顺序） | 本题 `question` |
| --- | --- | --- | --- |
| `image_generate` | `aspect`（`画幅`） | `1:1 方图（推荐）`、`3:4 竖图`、`4:3 横图`、`16:9 横屏`、`9:16 竖屏` | `请选择画幅` |
| `image_generate` | `resolution`（`分辨率`） | `1K（推荐）`、`2K`、`4K` | `请选择分辨率` |
| `image_generate` | `style`（`风格`） | `写实摄影（推荐）`、`电影感胶片`、`插画 / 动漫`、`3D 渲染`、`极简扁平` | `请选择风格` |
| `image_generate` | `count`（`数量`） | `1 张（推荐）`、`2 张`、`3 张`、`4 张` | `请选择数量` |
| `image_generate` | `prompt`（`提示词`） | `按我的需求自动扩写（推荐）`、`我提供原文（请在自定义回答填写）`、`保留原话不优化` | `提示词如何处理？` |
| `image_edit` | `scope`（`改动幅度`） | `只改指定部分（推荐）`、`中度调整`、`大幅重绘` | `请选择改动幅度` |
| `image_edit` | `count`（`数量`） | `1 张（推荐）`、`2 张` | `请选择数量` |
| `image_edit` | `prompt`（`提示词`） | `按我的需求自动扩写（推荐）`、`我提供原文（请在自定义回答填写）`、`保留原话不优化`（与 `image_generate` 共用长标签版） | `提示词如何处理？` |
| `video_generate` | `aspect`（`画幅`） | `16:9 横屏（推荐）`、`9:16 竖屏`、`1:1 方图`、`4:3`、`3:4` | `请选择画幅` |
| `video_generate` | `resolution`（`分辨率`） | `768P（推荐）`、`2K` | `请选择分辨率` |
| `video_generate` | `duration`（`时长`） | `6 秒（推荐）`、`10 秒`、`15 秒` | `请选择时长` |
| `video_generate` | `style`（`风格`） | `电影感写实（推荐）`、`动画`、`纪录片`、`广告质感` | `请选择风格` |
| `video_generate` | `audio`（`是否含音频`） | `含音频（推荐）`、`静音` | `请选择是否含音频` |
| `video_edit` | `scope`（`改动幅度`） | `只改指定部分（推荐）`、`中度调整`、`大幅重绘` | `请选择改动幅度` |
| `video_edit` | `count`（`数量`） | `1 个（推荐）`、`2 个` | `请选择数量` |
| `video_edit` | `prompt`（`提示词`） | `自动扩写（推荐）`、`我提供原文`、`保留原话`（短标签版） | `提示词如何处理？` |
| `audio_generate` | `style`（`风格/情绪`） | `轻快（推荐）`、`舒缓`、`史诗`、`悬疑`、`温暖治愈` | `请选择风格/情绪` |
| `audio_generate` | `duration`（`时长`） | `30 秒（推荐）`、`15 秒`、`60 秒`（TTS 模型按 `instructions` 改问音色与语气时省略此题） | `请选择时长` |
| `audio_generate` | `vocal`（`人声`） | `纯音乐（推荐）`、`带人声`（TTS 模型改问音色与语气时省略此题） | `请选择人声` |
| `audio_generate` | `count`（`数量`） | `1 个（推荐）`、`2 个` | `请选择数量` |
| `audio_edit` | `scope`（`改动幅度`） | `只改指定部分（推荐）`、`中度调整`、`大幅重绘` | `请选择改动幅度` |
| `audio_edit` | `count`（`数量`） | `1 个（推荐）`、`2 个` | `请选择数量` |
| `audio_edit` | `prompt`（`提示词`） | `自动扩写（推荐）`、`我提供原文`、`保留原话`（短标签版） | `提示词如何处理？` |

模型把回答映射到执行参数的常用方式（模型自主决定，宿主只认最终参数）：图像 `aspect + resolution` 查 `sizeTable` 得 `size`、`count` → `output_count` 或 `tasks` 长度、`style` 追加进提示词（或对应 `options` Auto 键）；视频 `aspect` → `options.ratio`（若开放）、`resolution` → `options.resolution`、`duration` → `options.duration`（数字秒，如 `6`）、`style` 与 `audio`（带环境音描述或静音）并入提示词（若有音频 `options` Auto 键也可映射）；音频 `style` 与 `vocal` 写入提示词，TTS 改用 `voice`（在 `options.voice` 开放时传入，或写进音色偏好）与 `tone`（可写进 `options.instruction`，前提是 `instruction` 对该模型开放为 Auto）；三个编辑工具的 `scope` 写入编辑指令强度描述，`count` → `output_count` 或 `tasks`。

#### 图像 `sizeTable`（代码实测值，仅 `image_generate` 返回）

`sizeTable` 结构为 `{ "<resolution>": { "<aspect>": "<宽x高>" } }`（`IMAGE_SIZE_TABLE` 常量）：

| 分辨率档位 | `1:1` | `3:4` | `4:3` | `16:9` | `9:16` |
| --- | --- | --- | --- | --- | --- |
| `1K` | `1024x1024` | `1024x1365` | `1365x1024` | `1280x720` | `720x1280` |
| `2K` | `2048x2048` | `1536x2048` | `2048x1536` | `2048x1152` | `1152x2048` |
| `4K` | `4096x4096` | `3072x4096` | `4096x3072` | `4096x2304` | `2304x4096` |

> **尺寸传递注意（含 MiniMax 图像模型）**：图像 `sizeMode` 为固定时模型卡尺寸优先，`sizeTable` 不会覆盖固定尺寸。在 Auto 尺寸模式下，像 MiniMax-H3-Image 这类模型的 `size` 接受 `宽x高`（如 `1536x2048`）或模型支持的档位（如 `2K` 方图），若只传 `3:4` 这类纯比例字符串可能不被识别而**回落到默认尺寸 `1024x1024`**。因此模型应优先用 `sizeTable` 换算出的具体 `宽x高`（如 `3:4` + `2K` → `1536x2048`）再传 `size`。系统提示的 `sizeRuleText` 在 `control === "aspect"` 时也已同步改为提示模型「优先传宽x高（如 1536x2048 表示 3:4），仅当模型支持时才传 3:4 这类比例字符串」。

### 供应商与预设目录

- **图像协议适配器（18 个，`ADAPTER_IDS`）**：

```text
google-gemini, recraft, ideogram, stability, dashscope-qwen-image, dashscope-wanx,
a1111, comfyui, swarmui, bfl, fal, replicate, modelscope, openai-responses,
openrouter-images, tokenhub-hy-image, openai-chat, openai-images
```

  图像适配器目录定义在 `providers/image/catalog.js` 与 `providers/image/adapters.js` 等模块中，支持 `openai-images`、`google-gemini` 等预设协议以及 `custom` 自定义适配（ComfyUI 工作流参数 `workflowParams` 可经 `params` 传入）。每个模型的 `canEdit`、`sizeMode` / `control` / `sizeOptions`、`qualityMode` / `qualityOptions`、`supportsNegative` 与 `workflowParams` 由 `imageModelCaps` 推导。

- **音视频预设与生成器（51 个生成器实现）**：`providers/media/generators.js` 导出 **51 个**生成器函数（`GENERATORS` 与 `registry.js` 的 `GENERATOR_META` 均为 51 项），`providers/media-presets.js` 的 `MEDIA_PRESETS` 也收录 **51 个**协议条目——其中 **35 个音频预设 + 16 个视频预设**；按 `catalogVisible` 区分，**45 个在目录选择器中可见**，**6 个为隐藏的同族别名条目**（`elevenlabs-music`、`elevenlabs-sound-effects`、`minimax-music`、`bailian-scene-audio`、`doubao-scene-audio`、`tencent-vod-sfx`）。比 2.0.0 多出的 1 个就是新增的小米 `mimo-tts`。
  - 覆盖范围：语音 TTS（MiniMax、ElevenLabs、OpenAI 兼容、Google Speech、百炼、硅基流动、智谱、豆包、腾讯、Kokoro、CosyVoice、GPT-SoVITS、LocalAI、vLLM-Omni、**小米 MiMo TTS** 等）、音乐（MiniMax Music、ElevenLabs Music、ACE-Step、豆包音乐、腾讯 Mureka / VOD 音乐等）、音效（ElevenLabs SFX、豆包场景音效、百炼场景音效、vLLM-Omni Audio 等）与视频生成（MiniMax Video、可灵 Kling、即梦/Seedance Ark、Vidu、智谱、Runway、Google Veo、OpenAI Videos、ComfyUI Video、LocalAI Video、SGLang Video 等），同时支持托管云服务、OpenAI 兼容端点与本地运行时。
  - **协议 → 音频类型 → 生成器**：`AUDIO_GENERATORS` 映射表按 `audioType`（`speech`、`music`、`sound-effects`）把同一供应商协议路由到具体生成器函数（例如 `minimax-speech` 的 `speech` 走 `minimax-speech` 生成器，`music` 走 `minimax-music` 生成器）。`media_settings` 返回的 `audioType` 与 `promptGuide` 已按当前模型解析好。
- **按模型单独覆盖协议与地址（`customFormat`）**：模型条目默认继承供应商的协议与 `baseUrl`；在模型行设置中开启「**单独设置格式**」（`customFormat: true`）后，可单独为该模型指定协议 Adapter、`baseUrl`（必须是合法的 `http(s)://` URL）与自定义 `headers`，以及独立的模型参数 `options`、`promptPresetId` 和 `promptOptimization`。运行时 `resolveModelProfileProvider` 会把模型级覆盖合并进引擎供应商视图。

### 小米 MiMo TTS（`mimo-tts`）详解

`mimo-tts` 是 2.1.0 新增的内置音频协议与预设（`MEDIA_PRESETS["mimo-tts"]`，`protocolId` 为 `mimo-tts`，默认 `audioType: "speech"`），标签为「小米 · MiMo TTS」（英文 `Xiaomi · MiMo TTS`）。它的三个模型**当前均免费**，且默认落在 `skipModels` 免确认名单内，配置好后调用不弹确认卡、不消耗付费额度。

**协议与接口规格**：

| 项目 | 值 / 说明 |
| --- | --- |
| 预设 / 协议 ID | `mimo-tts`（生成器 ID 同为 `mimo-tts`） |
| 默认 API 地址 | `https://api.xiaomimimo.com/v1`（可在供应商或模型 `baseUrl` 覆盖） |
| 生成请求 | `POST {baseUrl}/chat/completions`（默认完整地址 `https://api.xiaomimimo.com/v1/chat/completions`），`Content-Type: application/json`，`Accept: application/json` |
| 鉴权方式 | `Authorization: Bearer <API Key>`（预设 `defaultAuth.mode: "bearer"`）；密钥经 `keyRef` 从 DSH 凭据库解析，请求错误消息会脱敏不泄露密钥 |
| 响应解析 | 读取 JSON 的 **`choices[0].message.audio.data`**（Base64 字符串），经 `detectedBase64` 解码并嗅探音频格式；若缺失或 `result.error` 非空则抛出带 `finish_reason` / 错误摘要的明确错误（摘要经 `redact` 脱敏） |
| 输出文件 | 写入 `generated-audio/` 目录（`wav` 或 `mp3`，以解码后嗅探到的音频格式为准），默认格式 `wav` |
| 凭据引用 | 用户可在 `provider.credentials.keyRef` 指定引用名，例如 `MIMO_API_KEY`（对应 `~/.dsh/.credentials.yaml` 里的同名键或环境变量 `MIMO_API_KEY`）；若在设置页密码框粘贴 Key，插件会自动生成形如 `DSH_MM_<供应商ID>_API_KEY` 的 `keyRef` 写入 DSH 凭据库 |
| 免费与确认 | 三个模型当前免费；默认 `skipModels: "mimo-tts, mimo-v2.5-tts"` 使其免确认 |
| 余额查询 | 小米 MiMo 未提供公开余额查询接口，「账户余额」卡只显示脚注，不发起余额请求 |

**三个模型对照与请求体构造**：

| 模型 ID | 用途 | 调用工具 | `prompt` 参数 | 上游 `messages` 与 `audio` 构造（`providers/media/generators.js`） | 该模型可选 `options`（`mediaOptionSpec` 层） |
| --- | --- | --- | --- | --- | --- |
| `mimo-v2.5-tts` | 普通 TTS 朗读 / 唱歌 | `audio_generate` | 要朗读的台词；唱歌时放**分行歌词**（保留换行，不要写成散文） | `messages: [{ role: "user", content: 风格指令 }, { role: "assistant", content: prompt }]`；`audio: { format, voice: options.voice 缺省为 "冰糖" }` | `voice`、`format`、`style`、`instruction`（不支持 `voiceDesign`） |
| `mimo-v2.5-tts-voiceclone` | 声音克隆 | `audio_edit` | 要合成的目标台词（不写音色描述） | 先用 `GET` 下载参考音频（**下载请求不携带 API Key**），编码为 `data:<mime>;base64,…` 放进 `audio.voice`；`messages: [{ role: "user", content: "" }, { role: "assistant", content: prompt }]`；`audio: { format, voice: "data:…" }` | 仅 `format` |
| `mimo-v2.5-tts-voicedesign` | 音色设计 | `audio_generate` | 仅放要朗读的台词（不要混入音色描述） | `messages: [{ role: "user", content: options.voiceDesign }, { role: "assistant", content: prompt }]`；`audio: { format }`（**不含 `voice` 字段**） | `format`、`voiceDesign` |

**`options` 参数明细与规则**：

| 参数键 | 类型 / 可选值 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `voice` | 字符串，8 个内置音色之一：`冰糖`、`茉莉`、`苏打`、`白桦`、`Mia`、`Chloe`、`Milo`、`Dean` | `冰糖` | 仅 `mimo-v2.5-tts` 使用；传不在 `choices` 内的音色会被 `validMediaOption` 拒绝（`Invalid value for voice`） |
| `format` | 字符串：`"wav"` 或 `"mp3"` | `"wav"` | 三个模型均支持；其他格式（如 `flac`）被拒绝 |
| `style` | 字符串：`"speak"`（朗读）或 `"sing"`（唱歌） | `"speak"` | 仅 `mimo-v2.5-tts` 使用；`style === "sing"` 时启用唱歌模式 |
| `instruction` | 字符串（≤ 2048 字符） | 内置指令 | 仅 `mimo-v2.5-tts` 使用：非空时**优先作为 `user` 消息的风格指令**（可覆盖默认指令），用来描述语速、语气、情绪或演唱风格 |
| `voiceDesign` | 字符串（≤ 2048 字符，必填非空） | 无 | 仅 `mimo-v2.5-tts-voicedesign` 使用：必填的音色描述（如「中年男性，低沉磁性，纪录片旁白」）；为空或纯空白抛错 |

- **内置默认风格指令（`MIMO_TTS_INSTRUCTIONS`）**：
  - 普通朗读（未传 `instruction` 且非唱歌）：「用清晰、自然、准确的声音表达，语速适中，停顿自然，语气自然得体。」
  - 唱歌（`style: "sing"` 且未传 `instruction`）：「用唱歌的方式演唱下面的歌词，保持清晰的旋律起伏和稳定的节拍，每一句都唱出音高变化，像真正在唱一首歌，不要朗读。」
  - 注意：唱歌模式按歌词生成旋律与唱腔，**不能保证贴合某首原曲的具体曲调**。若需要特定的演绎方式，建议写在 `options.instruction` 中。
- **声音克隆的参考音频约束**：`mimo-v2.5-tts-voiceclone` 必须提供**且只使用 1 段**参考音频（取 `audios[0]`，缺少时报「需要 1 段参考音频」，提供多段也会被预检拒绝）；插件下载后按魔数嗅探 MIME（`RIFF…WAVE` 为 WAV，`ID3` 或 MP3 帧同步头为 MP3），**仅接受 WAV 或 MP3**，m4a 等其他格式报错并提示先转换为 **24 kHz 单声道 WAV 或 MP3**（可用本机 `ffmpeg` 转换后放到可访问的 HTTP(S) URL 上）。非克隆模型传入 `audios` 也会报错提示改用克隆模型。
- **工具层 `audio_edit` 的 URL 限制**：虽然 `mimoTts` 生成器内部支持 `data:` URI 和本地路径，但 `host/tools.js` 在调用 `audio_edit` 前强制校验 `audios` 元素必须匹配 `^https?://`。因此通过模型工具调用克隆时，请传公网或本机可访问的 **HTTP(S) URL**（包括带查询串的签名 URL；确认卡只显示去掉查询串的文件名 basename，不会泄露 URL token 参数）。

#### 通用配置方法（不写明文 Key，不含个人配置）

前置条件：你已经在小米 MiMo 平台获取了 API Key，并已安装/启用本插件的 `dsh-multimodal-generation` 组件（2.1.0）。

**第 1 步：把 API Key 放进 DSH 凭据库**

推荐让 `media.json` 只保存引用名 `keyRef: "MIMO_API_KEY"`，而不保存明文。`MIMO_API_KEY` 对应：

- DSH 凭据库（`~/.dsh/.credentials.yaml`，由 DSH `credentials` 服务读写）中名为 `MIMO_API_KEY` 的条目；或
- 进程环境变量 `MIMO_API_KEY`（凭据服务解析不到时会回退读取 `process.env[ref]`）。

你也可以直接在设置页供应商卡的 API Key 密码框中粘贴密钥（只写不回显）：插件会调用凭据服务的 `set(ref, value)` 写入凭据库，引用名默认为 `DSH_MM_<供应商ID大写规范化>_API_KEY`（若供应商 `id` 为 `mimo-tts`，默认引用名是 `DSH_MM_MIMO_TTS_API_KEY`）。两种方式都不会把明文 Key 写进 `media.json`。

**第 2 步：在 `media.json` 中添加 `mimo-tts` 供应商与三个模型（推荐 Auto 参数配置）**

`mimo-tts` 是代码内置的协议预设。在设置页手动新增供应商时，「协议 Adapter」下拉的静态候选主要是常用托管协议，若下拉列表里暂时没有 `mimo-tts`，最稳妥的做法是直接在 `media.json`（默认 `~/.dsh/dsh-multimodal-support/media.json`）的 `providers` 数组中加入下面这条标准 v2 供应商对象（或以此为准修改对应字段），然后保存并让设置 UI 刷新：

```json
{
  "id": "mimo-tts", "name": "小米 MiMo TTS", "adapter": "mimo-tts", "protocol": "mimo-tts",
  "baseUrl": "https://api.xiaomimimo.com/v1", "defaultHeaders": [], "credentials": { "keyRef": "MIMO_API_KEY" }, "options": {},
  "models": [
    { "id": "mimo-v2.5-tts", "name": "MiMo TTS 2.5（朗读/唱歌）", "kind": "audio", "adapter": "mimo-tts", "protocol": "mimo-tts", "baseUrl": "https://api.xiaomimimo.com/v1", "customFormat": false, "headers": [], "options": { "voice": null, "format": null, "style": null, "instruction": null }, "promptOptimization": true },
    { "id": "mimo-v2.5-tts-voiceclone", "name": "MiMo TTS 2.5 音色克隆", "kind": "audio", "adapter": "mimo-tts", "protocol": "mimo-tts", "baseUrl": "https://api.xiaomimimo.com/v1", "customFormat": false, "headers": [], "options": { "format": null }, "promptOptimization": true },
    { "id": "mimo-v2.5-tts-voicedesign", "name": "MiMo TTS 2.5 音色设计", "kind": "audio", "adapter": "mimo-tts", "protocol": "mimo-tts", "baseUrl": "https://api.xiaomimimo.com/v1", "customFormat": false, "headers": [], "options": { "voiceDesign": null, "format": null }, "promptOptimization": true }
  ]
}
```

> 注意：上面是 `providers` 数组中的**单个供应商元素**，请把它合并进现有 `media.json` 的 `providers: [...]` 数组中（若已有 `id` 相同的供应商则合并替换，勿产生重复 `id`），不要整体覆盖 `media.json` 里的其他供应商。`credentials.keyRef` 也可以改成你在凭据库实际使用的引用名。

**第 3 步：理解并配置「固定值 vs `null`（Auto）」规则**

这是音视频生成参数最容易踩坑的一条规则（来自 `host/media-state.js` 的 `mediaModelDetail` 与 `mergeCallOptions`）：

| 模型条目 `options` 中的写法 | 参数性质 | 是否出现在 `media_settings` 的 `settings.options` | 模型能否在调用时传 `args.options` | 实际发给上游的值 |
| --- | --- | --- | --- | --- |
| `"format": null`（值为 `null`） | **Auto（模型可决定）** | 会列出（附类型、choices、默认值说明等规格） | **可以**，传了经校验后生效 | 模型传的值；不传时用生成器默认值 |
| `"style": "sing"` 或 `"format": "mp3"`（具体非 `null` 值） | **固定参数** | 不列入 `settings.options`（已固定） | **不可以**！传同名键会报 `Unsupported option` | 始终强制使用配置的这个固定值（与 `mergedOptions` 合并） |
| 键不存在（`options` 为 `{}`） | 未开放（既不是固定也不开放 Auto） | 不列入 | **不可以**！传了同样报 `Unsupported option` | 用生成器内置默认值（如默认音色冰糖、`wav`、朗读） |

- 因此，上面推荐的 JSON 把普通 TTS 的 `voice` / `format` / `style` / `instruction` 四个键设为 `null`，模型才能按 `media_settings` 的指引传 `options: { style: "sing", voice: "茉莉" }`；把音色设计的 `voiceDesign` 设为 `null`，模型才能传 `options.voiceDesign`。**如果你把 `options` 留成 `{}`，模型调用时传任何 `options` 都会被拒绝。**
- 反过来，如果你希望某个参数永远固定（例如固定输出 MP3：把 `"format": "mp3"` 写进模型 `options`），就把它的值写成具体值，模型调用时不再传它。
- 在设置页 UI 中修改 `options` 时：模型行的「模型参数」输入框可以填固定值；需要把某参数设为 `null`（Auto）时，可在模型行的「**其他协议参数（JSON 合并）**」输入框填入 JSON 对象，例如 `{"style": null, "voice": null, "format": null}`（UI 会把这个 JSON 对象合并进模型条目的 `options` 保存）。

**第 4 步：选中当前音频模型并调用**

- 在「设置 → 生成 → 模型 → 音频」的「当前模型」行卡中，选择供应商 `mimo-tts` 与具体模型（固定模式），或选 `Auto`（Auto 模式下模型须从 `settings.models` 传入上述三个模型 ID 之一）。也可在 `media.json` 的 `active.audio` 中写 `{ "providerId": "mimo-tts", "modelId": "mimo-v2.5-tts" }`（`auto` 则写 `"auto"`）。
- 典型调用（默认免确认，直接后台执行并自动通知）：

| 场景 | 工具 | 关键参数示例 |
| --- | --- | --- |
| 普通朗读 | `audio_generate` | `{ "prompt": "你好，欢迎收听今天的节目。", "output_count": 1 }`（`options` 可省略，用默认冰糖音色） |
| 唱歌 | `audio_generate` | `{ "prompt": "祝你生日快乐\n祝你生日快乐", "options": { "style": "sing", "voice": "茉莉" }, "output_count": 1 }` |
| 声音克隆 | `audio_edit` | `{ "prompt": "这句话用克隆的声音说出来。", "audios": ["https://example.com/ref-voice.wav"], "output_count": 1 }`（需按上面配置让 `options.format` 为 Auto 或省略 `options`） |
| 音色设计 | `audio_generate` | `{ "model": "mimo-v2.5-tts-voicedesign", "prompt": "欢迎来到本期节目。", "options": { "voiceDesign": "中年男性，低沉磁性，纪录片旁白", "format": "mp3" } }`（固定 `mimo-v2.5-tts-voicedesign` 模型时省略 `model`） |

> 若遇到 `Media settings mismatch (not submitted): Unsupported option: ...`，先调用 `media_settings({ kind: "audio" })` 查看当前模型 `options` 里到底开放了哪些 Auto 参数，只传其中列出的键，或按第 3 步把需要的参数设为 `null`。

### 后台生成与完成通知

2.1.0 起，6 个生成/编辑工具不再在模型的一次工具调用里一直阻塞等待上游生成完成，而是把真正的网络提交与落盘放进宿主后台任务系统。

**提交顺序（先预检，后建任务）**：工具 `execute` 在调用 `jobs.start` 之前会同步完成以下检查（任一未通过都**直接同步返回 handoff/警告或抛错，不创建后台 job、不请求上游**）：

1. `settings` 握手检查（`imageHandoff` / `mediaHandoff`）：未读或配置已变更时返回 `needsSettings: true`。
2. **批量参数与数量合法性检查**（`normalizeBatchArgs` 在图像位于 handoff 之后、音视频在读取 store 之后立即运行；`authorizeOutput` 为直通包装恒返回 `{ submit: work => work() }` 且 `warning` 恒无）：校验 `tasks` 为非空对象数组（数量不限）或 `output_count` 为 ≥ 1 整数（无上限）；单任务音视频还在此检查参考素材字段是否存在（`checkMediaRefs`）。随后的 `prepareOne` 对每个任务统一做完整预检，`Promise.all` 任一失败都整批拒绝，**不创建后台 job、不调用上游**。
3. 供应商、当前模型与 `model` / `provider` 参数一致性、`prompt` 非空与预设槽位渲染、`validateMediaPrompt` 提示词约束校验。
4. 凭据预检：图像通过 `store.resolveImageCredential` 检查 API Key（除非 `provider.optionalKey` 或 `auth.mode === "none"`）；音视频通过 `mediaSelectionFor` 检查 API Key（`needsKey` 逻辑）以及协议预设要求的必填额外凭据（`credentials` 布尔映射）。注意：MiMo TTS 预设的 `optionalKey` 未开启且默认鉴权非 `none`，因此在宿主工具层**必须配置 API Key** 才能通过预检。
5. 参考素材参数形态检查（是否为数组、数量上限、`audio_edit` 的 `audios` 必须 HTTP(S) 等）与 Auto `options` 合并校验（`mergeCallOptions`）。

> **参考文件的实际读取/下载与上游 HTTP 请求发生在 `jobs.start` 之后**：`loadImageReferences`（下载参考图 URL 或读本地文件）位于 `work` 内部。如果参考图本地不存在或 URL 下载失败，任务已经在后台创建，最终会以**后台失败结果**的形式返回（`status: "failed"`），而不是在提交时同步抛错。

**`jobs.start` 提交规格**：`startMediaBackground`（`host/tools.js`）向宿主 `ctx.jobs`（优先 `ctx.get("jobs")`，回退 `ctx.jobs`）调用 `jobs.start(spec)`：

| `spec` 字段 | 值 |
| --- | --- |
| `kind` | **`"media-generation"`**（这是 jobs 注册表的任务种类） |
| `owner` | `exec.agent.id`（会话/代理所有者 id；为空则不建后台任务） |
| `label` | `<动作> · <模型> · <prompt 压缩空白后前 60 字>`（无 prompt 摘要时省略末段；动作为「生成图片 / 编辑图片 / 生成音频 / 编辑音频 / 生成视频 / 编辑视频」） |
| `description` | `<动作>（后台媒体生成任务）` |
| `toolCall` | `{ callId: exec.callId, rootCallId: exec.rootCallId ?? exec.callId }` |
| `outputLimitBytes` | **`65536`（64 KiB）** |
| `run(job)` | 返回 `{ cancel(reason), done }` 控制器；开始执行时调用 `job.updateProgress` 更新进度文案（如 `图像生成中 · <model>`） |

- **信号与超时**：任务内部用 `AbortSignal.any` 合并任务自身的 `AbortController.signal` 与 `AbortSignal.timeout(timeoutMs)`，超时与取消都能中止上游 HTTP 与下载。内部任务超时时长：图像 **`360000` ms（6 分钟）**；音频 **`240000 - 5000 = 235000` ms（约 3 分 55 秒）**；视频 **`900000 - 5000 = 895000` ms（约 14 分 55 秒）**。工具声明给宿主的 `timeoutMs` 分别为图像 `360000`、音频 `240000`、视频 `900000`（同步路径同样使用减去 5 秒后的媒体超时）。
- **返回给模型的立即结果**：`jobs.start` 成功受理并拿到有效 `jobId` 后，工具 `execute` 立即 resolve。单任务与批量的字段如下（批量才有顶层 `count`）：

```json
{ "status": "running", "jobId": "<后台任务 ID>", "kind": "image | audio | video", "model": "<模型 ID>", "count": 3, "hint": "..." }
```

  - 单任务：`model` 为实际模型，`count` 字段省略（不返回），`hint` 为 `BACKGROUND_HINT`（`已提交后台生成，完成后会自动通知；可用 job_output(job_id, wait:true) 等待，job_kill 取消`）。
  - 批量（`tasks` 或 `output_count` ≥ 2）：`count` 为任务数 `N`；`model` 取第一个任务的模型（批量顶层代表模型；若各任务 `model` 不同则各自任务仍按自己的模型执行与记账）；`hint` 为 `已同时提交 N 个任务，完成后自动通知；可用 job_kill 取消整批，或 job_output 查看结果`（N 为具体数字）。
  - 注意区分两个 `kind`：`jobs.start` 的 `spec.kind` 固定 `"media-generation"`，返回值的 `kind` 是媒体大类 `"image"` / `"audio"` / `"video"`。工具 `render` 对 `running` 输出单文本块：单任务为 `已提交后台生成任务（jobId：…，模型：…）。<BACKGROUND_HINT>。`；批量（`value.count > 1`）为 `已提交 <N> 个并发生成任务（jobId：…，模型：…）。<批量 hint>`（末尾不再多加句号）。此时 `presentationMeta` 均为 `null`。

**多任务并发执行与批量结果结算**：

- **统一预检、一个 job、N 路并发**：批量模式先用 `Promise.all(batchTasks.map(prepareOne))` 完成全部 `N` 个任务的预检（模型与参数、预设 prompt 与 `validateMediaPrompt`、凭据、`options` 合并校验、参考参数数组与格式预检）；**任何一个任务预检失败，`Promise.all` 直接拒绝，整批不启动后台任务、不调用任何上游**（参考文件的实际读取/下载仍在各子任务的 `run` 里，因此本地参考图不存在或 URL 下载失败属于运行期单项失败，在批量结果里记为该项失败而不让整批预检失败）。
- **单个后台 job 与共享信号**：通过后 `startMediaBackground` 只调用一次 `jobs.start`。批量 job 的 `label` 覆盖为 `<动作> ×<N> · <首任务模型> · <N> 个任务`，`description` 覆盖为 `<动作>（批量 <N> 个并发任务）`，进度文案为 `<动作>中 · <N> 个任务并发`。`runBatch` 内部用 `Promise.allSettled(prepared.map(p => p.run(signal, job)))` 并发跑全部 N 个子任务；N 个子任务**共享同一个 `signal`**（同一个超时 `AbortSignal.timeout` 与同一个取消 `AbortController`），因此 `job_kill` 取消一次（或整批超时）会同时中止整批所有上游请求，实现「一键取消整批」。
- **批量完成文本（按任务提交顺序输出，非完成先后）**：`Promise.allSettled` 保持输入顺序，逐项映射为 `{ ok: true, payload }` 或 `{ ok: false, error: shortErrorText(reason) }`（失败原因压空白、含 HTTP 状态时加 `HTTP <status>：` 前缀、截到 300 字符）。成功通知文本首行为 `已生成 <succeeded>/<total> 张图片`（音频为 `个音频`、视频为 `个视频`），随后按任务原顺序：成功项输出与单任务相同的文本块（图片为 `![生成图片](<签名URL>)` 换行 `生成图片本地路径：<path>`；音视频为 `<label>本地路径：<path>`、`链接：/api/...` 及可选 `时长：<N> 秒` 三行）；失败项为单行 `任务 <序号> 失败：<错误摘要或「未知错误」>`（序号为从 1 开始的原任务序号）。各项之间以换行分隔。
- **批量 job 状态判定（`batchJobOutcome`，经 `mapOutcome`）**：只要 `succeeded > 0`（至少一项成功，含部分成功和全部成功）→ job `done` 返回 `{ status: "completed", result: <上述批量文本> }`；只有**全部失败**（`succeeded === 0`）才返回 `{ status: "failed", detail: <第一个失败项的 error（截到 200 字）或「批量任务全部失败」>, result: <完整批量逐项文本> }`——所以「部分失败」不会把整个 job 标为 failed，模型仍能在完成通知里看到每张图/每项结果或对应失败原因。
- **批量同步回退（无 `jobs` 或受理失败）**：直接运行同一个 `runBatch`，工具 `execute` **正常 resolve（即使全部失败也不抛错）** 返回对象 `{ items: [{ ok: true, payload } 或 { ok: false, error }], total: N, succeeded: <成功项数> }`。`render` 对该对象返回**多个文本块**（首块 `已生成 X/N 张图片`（或 `个音频`/`个视频`），成功项的图片 Markdown 与路径分块或音视频路径块（`inspect_result: true` 时回 `{ path }` JSON 文本，且若 `item.payload.file` 存在附 `file` 块），失败项 `任务 i 失败：…` 文本块）；`presentationMeta` 在批量对象上因无顶层 `path` 而返回 `null`（工具行不生成批量内联预览卡），`concludeTurn` 也不触发（同样因无顶层 `result.path`）。
- **批量记账规则**：每个子任务的 `work` 内部在成功落盘后各自调用一次 `recordPricingUsage`，传入 `args: taskArgs`（该子任务的参数，而非外层含 `tasks` 的参数）、`modelId` 为该任务实际执行的模型 ID、`jobId` 为该批次的共同 `job.id`（同步回退为 `null`）。因此 **3 个成功任务产生 3 条独立 usage 记录且 `jobId` 完全相同**；失败的子任务不记账。整批预检失败不建 job、不记任何 usage。

- **执行、完成通知与取消**：**完成自动通知**：后台任务由宿主 jobs 管理器跟踪；完成后按宿主规则自动通知模型（当前会话忙碌时在下一步工具/上下文轮次注入通知，空闲时唤醒模型开启新轮次）。模型也可以用 `job_output({ job_id, wait: true })` 主动等待结果，或用 `job_kill({ job_id })` 取消任务。
- **后台任务控制器的 `done` 结算**：`done` Promise 总是 resolve 为一个结果对象（不 reject），有三种形态：
  - **成功（`status: "completed"`）**：`result` 字段是一段**纯文本**（UTF-8 远小于 64 KiB 上限，通常 < 2 KB）：
    - 图像：`![生成图片](<origin>/api/dsh-multimodal-support/files/<HMAC签名token>)` 换行 `生成图片本地路径：<本地绝对路径>`。其中 `<origin>` 来自 `ctx.webServer.getOrigin()`（缺失时尝试 `http://127.0.0.1:<port>`，再缺失为空串），URL 是带 HMAC 令牌的本地签名预览链接。
    - 音频 / 视频：三行文本——`<音频|视频>本地路径：<本地绝对路径>`、`链接：/api/dsh-multimodal-support/files/<encodeURIComponent(token)>`（相对路径链接）、以及当 `durationSeconds > 0` 时的 `时长：<N> 秒`。
  - **失败（`status: "failed"`）**：捕获非取消异常后生成 `{ status: "failed", detail: "<HTTP 状态：>错误消息（空白折叠，总长截断到 300 字符）", result: "<动作>失败：<同 detail>" }`。不会把未处理的 Promise rejection 抛给 jobs 框架。
  - **取消（`status: "killed"`）**：用户调用 `job_kill` 时宿主触发 `hooks.cancel(reason)`，`cancel` 是**幂等**的（重复调用忽略），设置取消标记与原因并调用 `controller.abort()` 中止上游请求；`done` 随后 resolve `{ status: "killed", detail: cancelReason || "生成任务已取消" }`。

#### 后台路径 vs 同步回退路径差异表

宿主**没有 `jobs` 服务**、`jobs.start` 不存在、`exec.agent.id` 为空、`jobs.start` 同步抛错（例如达到任务上限 `JOB_LIMIT_REACHED` 或 `JOB_CONTROLLER_UNAVAILABLE`）或未返回有效 `jobId` 时，`startMediaBackground` 返回 `null`，自动**回退到原同步路径**。因为 `jobs.start` 发生在真正调用上游之前，回退不会导致重复提交上游：

| 行为 | 后台路径（`jobs.start` 成功） | 同步回退路径（无 `jobs` 或受理失败） |
| --- | --- | --- |
| `execute` 返回时机 | 立即返回 `{ status: "running", jobId, kind, model, ...(count>1 时 count), hint }` | 单任务返回 `{ path, model, ... }`；批量返回 `{ items: [...], total, succeeded }`（均带 `status` 以外的完成字段，批量全失败也正常 resolve） |
| 工具行 `presentationMeta` | 提交返回（含单任务与批量 `running`）时为 `null`（无内联预览卡片数据） | 单任务成功且有 `path` 时返回 `dshMultimodalImage` 或 `dshMultimodalMedia`（含签名 URL），前端工具行与轮次末尾可内联预览；**批量同步对象无顶层 `path` 故也返回 `null`** |
| `present` 交付物声明 | **不调用** `presentFile`，不追加 `deliverables/presented` 会话事件 | 在 `turnBoundary` 开放时记录，并在 `tools/result` 非错误时写入 `deliverables/presented`（带 `turn`、`callId`、文件路径与描述） |
| `proactiveRead` 附件块 | 只在 `work` 内保存（图片 `proactiveRead` 仍会尝试 `attachments.saveImage` 但后台 `render` 不走该结果块；音视频同理），完成通知文本不含 `image`/`file` 块 | 返回值携带 `image`（`proactiveRead` 开启时）并直接渲染进 `render` blocks（图像附 `image` attachment；音视频附 `file` attachment 与 `file` 元数据——见代码说明） |
| `concludeTurn`（音视频） | 不触发（返回 `running` 时无 `path`） | 当 `result.path` 存在、`inspect_result !== true`、`outputLimit !== false` 且 `output_count === 1` 时调用 `exec.concludeTurn()` |
| 用量 `recordUsage` 的 `jobId` | 记录后台任务的真实 `job.id` | 记录为 `null` |

> 代码细节补充（同步音视频 `render`）：`host/tools.js` 的音视频 `render` 输出 `文本路径` +（当 `work` 返回的 payload 含 `file` 字段时的）`{ type: "file", attachment: result.file }`。`attachMediaFile` 在 `proactiveRead` 开启时把 `attachments.saveFile` 返回的引用挂到 `payload.file` 上，因此同步回退且 `proactiveRead: true` 时工具结果会带原生文件附件块；后台完成通知是独立文本结果，不经过该 `render`。

- **生成文件保存位置与原子写入**：目录规则：`cwd`（会话工作目录，经 `ctx.get("workingDirectory").get(session)` 或 `session.header.cwd` 解析）存在时，写入 `<cwd>/generated-images/`、`<cwd>/generated-audio/`、`<cwd>/generated-videos/`；无会话工作目录时回退到 `<插件数据目录>/out/generated-images/`（音频、视频对应各自目录名）。
- 文件名与写入安全：图像命名为 `mm-image-<时间戳>-<8位UUID>.<ext>`；音视频命名为 `<audio|video>-<UUID>.<ext>`。均先写入同目录临时文件（图像 `.tmp`、音视频 `.part`，以排他标志 `wx` 创建防止覆盖已有文件）再 `rename` 原子改名；失败时清理临时文件。
- 产物体积上限：音频 `MEDIA_OUTPUT_LIMITS.audio` = **32 MiB**（33,554,432 字节），视频 `MEDIA_OUTPUT_LIMITS.video` = **128 MiB**（134,217,728 字节）。流式响应在写入管道中计数，超出上限即中止并清理 `.part`；若下载失败且资产对象提供 `retryDownload` 且错误码为 `media_network`，会调用一次重下载再保存。音频/视频扩展名必须在对应 `MEDIA_FORMAT` 白名单内。

### 强制确认卡（生成前确认）

确认门禁在 `host/generation.js` 的 `applyGeneration` 中通过 `ctx.on("tools/pre-execute", ...)` 注册。只作用于 6 个生成/编辑工具（`APPROVAL_TOOLS` 表），`image_settings`、`media_settings` 与其他所有工具一律直接放行给后续中间件。

#### 门禁处理顺序与决策分支

```text
调用 6 个生成工具 → tools/pre-execute → await next()
  ├─ 前置结果非 allow（deny/ask）──► 原样返回（不弹卡）
  └─ allow → hasPreferences(args)（非空非数组对象且键数>0）？
       ├─ 否（握手调用）──► 直接 { kind: "allow" }（不弹卡、不查价；工具返回 needs_questions）
       └─ 是 → 读取 behavior.confirmation 与 active 供应商/模型 → 命中 skipModels？
            ├─ 命中免确认 ──► 直接 { kind: "allow" }（免费模型不弹卡）
            └─ 未豁免 → 估价(showCost) + buildGenerationApproval → userQuestions.ask 可用？
                 ├─ 是：confirmId = "confirm-generation-" + uuid，payload 存入 confirmations Map
                 │     发 approval intent 卡（id=confirmId）→ 允许: allow ｜ 拒绝/跳过: deny APPROVAL_REJECTED
                 │     ｜ ASK_ABORTED: cancel ｜ ASK_TIMED_OUT: deny APPROVAL_TIMEOUT
                 │     finally：安排 60 秒后（unref 定时器）从 confirmations 删除该 id
                 └─ 否 / 其他错误码（DELEGATED_CALLER 等）→ { kind: "ask", reason, displayReason } 交原生（fail-closed）
```

**为什么优先走 `userQuestions` 而不是原生 `approval` 服务？**

DSH 的 `danger-full-access` 权限预设会把 `approval` 策略设为 `never`。如果插件直接向原生 approval 服务发起 ask，`approval: never` 会在**不弹任何卡片**的情况下自动拒绝（或按策略静默处理），用户根本看不到参数确认界面。`userQuestions` 的 approval-intent 问题卡是同一套原生「允许 / 拒绝」交互界面，但走的是用户提问通道（`ctx.get("userQuestions")` 或 `ctx.userQuestions`），不受会话 `approval` 策略的拦截，因此在 `danger-full-access` 下也能正常弹卡。对于回退 `{ kind: "ask" }` 的情况则由宿主原生策略决定，不会静默放行（fail-closed：例如子代理 `DELEGATED_CALLER` 回退后若宿主策略为 `never` 会被拒绝，而不是直接执行）。

#### 发给 `userQuestions.ask` 的请求结构

```js
{
  agent: exec.agent,            // 当前代理上下文（必填）
  signal: exec.signal,          // 会话中止信号
  timeoutMs: timeoutSeconds * 1000, // 仅 timeoutSeconds > 0 时带上；0（不超时）时省略 timeoutMs 键
  questions: [{
    id: "confirm-generation-<uuid>", header: "生成确认", question: "是否执行本次生成？", detail: approval.zh,
    options: [ { label: "允许执行", description: "确认后提交生成请求，可能消耗账户额度。" },
                { label: "拒绝", description: "不提交请求，不消耗额度。" } ],
    intent: { kind: "approval", approve: "允许执行", reject: "拒绝",
      display: { question: { en: "Confirm generation", zh: "确认生成" }, detail: { en: approval.en, zh: approval.zh }, approve: { en: "Allow", zh: "允许执行" } }
  }]
}
```

插件读取 `answer.answers[0].selected`：只有数组里**包含精确字符串 `"允许执行"`** 才返回 `{ kind: "allow" }`；其他任何情况（选「拒绝」、跳过空数组 `[]`、未返回对应项）一律返回 `{ kind: "deny", reason: "the user rejected tool \"<name>\"", info: { name: "ApprovalError", code: "APPROVAL_REJECTED" } }`（此处内层双引号为工具名两侧的正常引号）。

#### 确认卡详情字段与截断规则（`buildGenerationApproval`）

中英文各生成一份多行文本（`
` 分行），末尾统一经 `capLines(lines, 1100)` 限制总长不超过 **1100 字符**（超长截断并加 `…`）。中文各行的顺序与规则如下：

| 顺序 | 行 / 字段 | 内容与格式规则 |
| --- | --- | --- |
| 1 | 标题行 | `【<中文动作>】请确认是否执行（<toolName>）`；动作映射：`图像生成` / `图像编辑` / `音频生成` / `音频编辑` / `视频生成` / `视频编辑` |
| 2 | `供应商：` | 优先显示供应商显示名 `name`，否则 `id`；连续空白折叠，最长 60 字符；为空则省略此行 |
| 3 | `模型：` | 优先级：显式 `args.model`（trim 非空）→ 当前激活固定模型加后缀「（当前选择 / active model）」→ 无固定模型时「当前选择（Auto）/ active model」；最长 90 字符 |
| 4 | `提示词/台词：` | 单任务：折叠空白后按 `showFullPrompt` 截到 600（`true`）或 160（`false`）字符并加 `…`，空时「（未提供 prompt）」。多任务（`taskListOf` 非 null）：取前 **3 个任务**的截断提示词按 `任务 1：…；任务 2：…` 拼接，超过 3 个追加 `；…等 <N> 个任务`（英文 `Task i:` 与 `; … <N> tasks in total`） |
| 5 | `数量：` | 多任务（含显式 `tasks` 以及 `taskListOf` 把 `output_count > 1` 展开为 N 份的情形）：`数量：<N> 个任务（一次同时提交，并发执行）`（英文 `<N> tasks (submitted together, run concurrently)`）。单任务保持旧行：`数量：output_count=<N>，output_index=<M>（本次为第 M/N 条）`（`index` 仅取 `args.output_index` 正整数默认 1 做显示，执行时忽略）。`buildGenerationApproval` 代码里还备有一个无 taskList 且 `count > 1` 时显示 `数量：<N> 份（一次同时提交，并发执行）` 的防御分支 |
| 6 | `关键参数：` | 单任务：`size`（≤32）、`quality`（≤32）、`options`（≤140）、参考素材（≤150）、`inspect_result=true` 依次拼接，缺省显示「默认参数」。多任务：只列前 3 个任务，每项为 `任务 i：<该任务参数串（各项用「，」连接，默认参数兜底）>`，第 3 个之后追加 `…等 N 个任务`，整体用 `；` 连接并截到 **320 字符**（英文参数用 `; ` 连接，总长同截 320） |
| 6a | 其中 `options` 摘要 | 键排序优先把 `voice`、`style`、`format`、`voiceDesign`、`instruction`、`duration`、`resolution`、`ratio`、`lyrics` 排在前面，其余按键名字典序；每项 `键=值`（标量或 JSON 值折叠空白并截到 32 字符），整段 options 摘要截断到 **140 字符** |
| 6b | 其中参考素材摘要 | 分别统计 `images`（参考图）、`audios`（参考音频）、`videos`（参考视频）数组：`showRefs: true`（默认）显示 `参考图 N 项：<basename1>、<basename2>…`（最多列前 **4 个** basename——去掉 URL 查询串与 hash 后的末段路径名，单个截到 40 字符，超出加「等」）；`showRefs: false` 只显示 `参考图 N 项`（不显示文件名）。中英文各自三类拼接后再整体截到 **150 字符** |
| 7 | 费用 / 价目提示行 | 仅当 `showCost: true`（默认）且 `pricing.estimate` 返回了文本时插入：`预估费用：…` 或「未配置价目表…」/「已配置单价…无法估算…」文案，单行截到 **260 字符**；`showCost: false` 时门禁根本不调用 `pricing.estimate`，此行完全省略 |
| 8 | 超时说明行 | `timeoutSeconds > 0`：`超时：若 <N> 秒内未回复，将自动取消本次生成（不提交、不扣额度）。`；`timeoutSeconds === 0`：`超时：不超时，将一直等待你的选择。` |
| 9 | 后台说明行 | 单任务：`允许后将提交后台生成任务，完成后自动通知；可用 job_kill 取消。`。多任务：`允许后将同时提交 <N> 个后台生成任务（并发执行），完成后自动通知；可用 job_kill 取消。`（英文对应多任务并发说明） |
| 10 | 额度提醒行 | 中文：`确认后才提交生成请求，可能消耗账户额度。请核对模型与参数后选择允许或拒绝。`（英文对应：`The generation request is submitted only after confirmation and may consume account credits.`） |

另外门禁生成的英文详情（供 `intent.display.detail.en` 与回退 `displayReason.en` 使用）包含对应英文行（`[Image generation] Confirm execution (…)`、`Provider:`、`Model:`、`Prompt:`、`Quantity:`、`Parameters:`、`Estimated cost:` / `No price list configured` 等），同样受 1100 字符上限约束。审计 `reason`：单任务为 `Confirm <tool> with model <model> (output_count=<N>, output_index=<M>) before submitting a billable generation request.`，多任务时括号部分变为 `(tasks=<N>)`。注意传给 `uq.ask` 的 `questions[0].id` 是每次新生成的 `confirm-generation-<uuid>`（`randomUUID()`），不再固定写死 `"confirm-generation"`；`detail` 顶层传中文文本（供回退和未接管渲染器展示），`intent.display` 带中英双语字段。

**费用估算时使用的 providerId / modelId**：门禁在估算与匹配前读取 `store.readSync()` 中的当前激活选择：

- `providerId` 取当前该媒体类型的激活供应商 ID（`active.<kind>.providerId`）。
- `modelId` 取显式 `args.model`（非空字符串优先），否则取当前激活模型 ID（若激活为 `auto` 且未传 `model` 则为 `"auto"`，估算器会返回 `auto_model` 提示）。
- 注意：门禁发生在工具 `execute` 内部严格校验 `model` 是否属于当前目录**之前**，因此确认卡展示的是「本次请求意图的模型」，最终实际生成模型仍以预检解析后的模型为准（一致或 Auto 选中的合法候选）。
#### 结构化确认载荷（`buildConfirmationPayload` 与内存 `confirmations` Map）

为了让前端三级确认卡渲染富结构信息，门禁在调用 `uq.ask` 前生成每次请求唯一的 `confirmId = "confirm-generation-" + randomUUID()`，调用导出函数 `buildConfirmationPayload(toolName, args, activeSelWithModel, pricingInfo, conf)` 并把返回对象的 `id` 设为 `confirmId` 后存入 `applyGeneration` 内的内存 Map **`confirmations`**（在 `applyGeneration` 初始化，第 294 行创建，传给 `registerGenerationRoutes` 并在返回句柄上暴露 `confirmations` 字段）：

- **`payload` 字段**（全部不含凭据）：`id`、`toolName`、`actionZh`、`actionEn`、`providerName`（激活供应商显示名，无则 `""`）、`providerId`、`model`（`explicitModel || fixedActive || "auto"`，为纯模型 ID 或 `"auto"`）、`modelZh`、`modelEn`、`count`（`tasks.length`）、`tasks`、`pricing`（`pricingInfo` 存在时 `{ configured: pricingInfo.configured !== false, textZh, textEn }`，否则 `null`）、`timeoutSeconds`、`showFullPrompt`、`showRefs`、`preferences`（非数组对象原样引用，否则 `null`）、`createdAt`（`Date.now()`）。
- **`tasks[]` 子对象**（`taskList = taskListOf(args) || [args]`，因此单任务也包装成长度 1 的 `tasks` 数组）：每项 `{ index: i+1, prompt: clipText(task.prompt ?? "", showFullPrompt ? 600 : 160), size: task.size ? String(task.size) : "", quality: ..., options: 非数组对象或 null, params: 非数组对象或 null, refs: [{ kind（"images"/"audios"/"videos"）, labelZh, labelEn, count, names }], rawArgs: task }`。注意 `refs[].names` 在 `showRefs: true` 时最多给 **8 个** basename（比纯文本里的前 4 个多，单名仍 ≤40 字符），`showRefs: false` 时为 `[]`；`task.prompt` 经 `clipText` 处理会把连续空白（含换行）压成单个空格并截到 600/160。`rawArgs` 是该任务的原始参数对象引用（保留未折叠的原始字段），供三级 JSON 面板展示。
- **生命周期（60 秒清理语义）**：`confirmations.set(confirmId, payload)` 后进入 `uq.ask`。`finally` 块里执行 `dropConfirmation()`：启动一个 `60000` ms 的 `setTimeout` 删除 `confirmations.delete(confirmId)`，并对 timer 调 `unref?.()`（不阻碍进程退出）。也就是说，条目在确认进行期间一直可读，**在用户回答/拒绝/超时或 ask 抛错结束后继续保留 60 秒宽限期再清除**（若 `timeoutSeconds: 0` 且用户永不回答，该条目随挂起的 ask 一直留在内存直到 settle 或插件卸载，体量极小）。该路由在 `dsh-multimodal-generation` 行卸载时随组件停止服务。

#### 前端三级确认卡（`GenerationConfirmCard` 与 `conversation.composer` 槽位）

- **接管方式与优先级**：`client.js` 在 `apply(ctx)` 中通过 `ctx.slots.inject("conversation.composer", ...)` 注册组件 `GenerationConfirmCard`，`priority: -20`（链式槽位按 priority 升序接管，`-20` 先于官方 user-questions 的 `0` 和 client-ui-approval 的 `1`）。`select({ pendingInteraction })` **只在** `pendingInteraction.questions[0]` 存在、`q.id` 为字符串且 `q.id.startsWith("confirm-generation")`、`q.intent?.kind === "approval"` 四个条件同时满足时返回 `pendingInteraction`（即只接管本插件的确认卡）；其他任何提问返回 `null` 交回官方渲染器。组件通过 props 收到接管目标（`props.matched`，代码也兼容读 `props.pendingInteraction`）。
- **数据加载与回退**：组件以 `q.id` 为依赖，挂载（或 `qId` 变化）时重置折叠/提交状态并发起 `GET /api/dsh-multimodal-support/confirmations/<encodeURIComponent(qId)>`（`credentials: "same-origin"`、`cache: "no-store"`，`alive` 标记防卸载后 setState）。响应要求 `res.ok !== false` 且 JSON `body.ok === true` 且 `body.confirmation` 为对象才 `setInfo`。**若请求抛错、HTTP 404（例如确认早已结束超过 60 秒被清理、或跨重启 Map 为空）或返回非预期 JSON**：`info` 保持 `null`，加载结束后卡片仍显示顶部状态条、标题（回退取 `q.question || q.header`）与**回退文本框 `mmconfirm-fallbackDetail`（`data-confirm-detail-fallback="1"`，显示 `q.detail` 纯文本）**，且底部「允许执行」「拒绝」按钮照常可用；此时二/三级折叠区不渲染（因为折叠区只依赖 `info` 存在）。加载期间显示 `正在加载确认详情…` 提示行。

| 层级 | 内容与代码细节（`info` 加载成功后） |
| --- | --- |
| 一级（始终可见） | ① 顶部状态条（`mmconfirm-topbar`）：`StateDot`（`state: "warning"` 警告色圆点）+ `等待确认`（英文 `Waiting for confirmation`）+ 动作徽标 `mmconfirm-actionBadge`（`data-confirm-action`，文本取 `actionZh`/`actionEn` 按语言，兜底 `q.header` 或「图像生成」）；② 大标题 `<h3 class="mmconfirm-title" data-confirm-title="1">`：按媒体类型与数量格式化——图像 `生成 <N> 张图片`、视频 `生成 <N> 个视频`、音频 `生成 <N> 段音频`（英文 `Generate <n> images` / `<n> videos` / `<n> audio clips`），类型从 `info.toolName` 正则判定（含 `video` → video，含 `audio`/`tts`/`speech` → audio，否则 image）；③ 关键信息网格（`mmconfirm-grid`，4 格）：模型格（`providerName  或  providerId` 加 ` / ` 加 `modelZh`/`modelEn`，`data-confirm-model`）、数量格（中文 `N 张` / `N 个` / `N 段`，英文只显示数字 `N`，`data-confirm-count`）、费用格或警示框、超时格（`timeoutSeconds > 0` → `<n> 秒内未回复将自动取消（不提交、不扣额度）`，否则 `不超时，将一直等待`；英文对应文案，`data-confirm-timeout`）；④ 用户选择 chips（`data-confirm-preferences`）：仅当 `preferences` 是非空对象且 `preferences.skipped` 不为真时显示，过滤掉 `skipped` 键与 `undefined`/`null`/空串值，取**最多前 5 个键**渲染 `键: 值` 小标签（非原始值 JSON.stringify）；⑤ 任务列表（`data-confirm-tasks`）：每行 `mmconfirm-taskRow`（`data-confirm-task="<i>"`）在 `tasks.length > 1` 时显示序号 `#<i+1>` 前缀，以及 prompt 摘要（`confirmPromptSummary`）与 `size` / `quality` 小标签（`data-task-size` / `data-task-quality`） |
| 一级中的费用格 vs 琥珀警示框 | 仅当 `info.pricing` 非空且 `pricing.configured` 为 `true`（有价可估，或 `no_quantity` 已配置单价但时长缺失的情况，因 `pricingInfo.configured !== false` 为 true）时显示正常费用格（`预估费用` 标签 + `pricing.textZh`/`textEn`，`data-confirm-cost`）。当 `info.showCost === false`（`showCost: false`）时费用格与警示框都不渲染（`showCost = !info || info.showCost !== false`）；其余情况——未配置单价（`no_price`）、Auto 无法匹配（`auto_model`）或 `pricing: null` 且未关闭费用显示——渲染琥珀色警示框 `mmconfirm-warnBox`（`data-confirm-pricing-warning="1"`）：标题「未配置价目表」（英文 `Price list not configured`）+ 提示「请前往 设置 → 生成 → 设置 → 价目表 填写单价，或向供应商获取官方价格」（样式变量 `--dsw-alias-state-warn-label`）。 |
| 二级（默认收起） | 折叠按钮「**查看完整提示词与参数**」（`data-confirm-toggle-detail="1"`，`aria-expanded` 跟随，收起时连带把三级 `showRaw` 复位为 `false`）。展开面板 `data-confirm-detail-panel="1"` 内对每个任务渲染：`#序号` 小标题（多任务时）+ 完整提示词块 `mmconfirm-fullPrompt`（`data-confirm-full-prompt="<i>"`，样式 `max-height: 220px; overflow: auto; white-space: pre-wrap`；显示的文本是 `task.prompt`——已在后端按 `showFullPrompt` 截到 600/160 并折叠过空白，若 `showFullPrompt === false` 且长度仍超 160 前端再截一次补 `…`）+ 参数行（`尺寸: …`、`质量: …`、`调用参数 (options): <JSON>`、`调用参数: <params JSON>`，各自只在非空时显示）+ 参考素材行（`参考素材: 标签 (name1, name2)`，仅当 `info.showRefs !== false` 时显示，`data-confirm-refs="1"`；names 来自 payload 的最多 8 个 basename）+ 底部后台说明（`允许后提交后台任务，完成后自动通知，可用 job_kill 取消`，`data-confirm-bg-note="1"`）+ 三级按钮 |
| 三级（在二级内再折叠，默认收起） | 按钮「**原始调用参数 (JSON)**」（`data-confirm-toggle-raw="1"`，`aria-expanded`）展开 `<pre class="mmconfirm-pre" data-confirm-raw-json="1">`：把 `tasks.map(t => t.rawArgs ?? null)` 以 `JSON.stringify(..., null, 2)` 美化输出，面板 `max-height: 260px` 可滚动——`rawArgs` 是后端未折叠空白的原始任务参数对象，因此在这里能看到原始 `prompt` 换行与完整参数 |

- **操作区、键盘与提交状态**：操作区右对齐两个按钮——描边次级按钮「**拒绝**」（`mmconfirm-btnSecondary`，`data-confirm-reject="1"`）与高亮主按钮「**允许执行**」（`mmconfirm-btnPrimary`，`data-confirm-allow="1"`）。点击任一按钮调用 `decide(allow)`：若已有 `submitting` 则直接忽略防重复点击；调用目标优先 `props.matched.answer`（回退 `pi.answer`），参数固定为 `{ answers: [{ id: qId, selected: [allow ? "允许执行" : "拒绝"] }] }`（`qId` 是完整的 `confirm-generation-<uuid>`）。点击后 `submitting` 置为 `"allow"` 或 `"reject"`，两个按钮同时 `disabled`，被点击的按钮文字变为 `提交中…`；若 `answer` 同步抛异常、返回 Promise reject、或 resolve 值严格为 `false`，则把 `submitting` 恢复为 `null`（按钮恢复可点）并用 `<p class="mmconfirm-errTxt" role="alert">` 显示「提交失败，请重试」（英文对应文案）。正常成功时由宿主关闭该 `pendingInteraction` 使卡片卸载。
- **键盘规则（`onRootKeyDown` 绑定在根 `div` 上，根节点 `tabIndex: 0`）**：根节点忽略 `submitting` 期间的按键；`Enter` 在 `input` / `textarea` / `select` / `button` 元素上直接放行不处理（避免在折叠/按钮焦点上误触重复提交），其余位置 `preventDefault` 后触发 `decide(true)`（允许）；`Escape` 只在 `input` / `textarea` / `select` 上忽略，其余位置（含按钮焦点上）`preventDefault` 后触发 `decide(false)`（拒绝）。
- **样式与无障碍**：所有 CSS 类名前缀为 `mmconfirm-*`（`CONFIRM_CARD_CSS` 内联注入），颜色、圆角、间距、边框与阴影全部使用 `var(--dsw-*, 兜底值)`（如 `--dsw-alias-bg-layer-1`、`--dsw-alias-border-l3`、`--dsw-alias-button-primary-fill`、`--dsw-alias-state-warn-label` 等，兼容亮/暗主题 token 与缺失兜底），`:focus-visible` 有高亮轮廓环；`@media (max-width: 520px)` 窄屏下四格网格降为单列、根内边距收紧。文案根据 `mmLocaleTag !== "en"` 判断中/英文切换（中文默认）。

### 拒绝、取消与超时后的选项卡引导

当确认被拒绝、取消或超时后，门禁本身返回 `deny` / `cancel` 会让工具以错误结果结束（`result.isError === true`）。为了阻止模型「自作主张换个参数再试一次」，插件同时挂载了 `ctx.on("tools/post-execute", ...)` 监听器（`host/generation.js`）：

- **生效前提（全部满足才追加提示）**：
  1. 工具属于 6 个生成/编辑工具；
  2. 工具结果为错误（`result.isError === true`）；
  3. 后续中间件链 `next()` 返回的决定不是 `block`（前置拦截 `block` 优先，原样保留）；
  4. `behavior.confirmation.hintAfterReject !== false`（默认 `true`）。
- **错误识别规则**：读取 `result.error.info.code` 与 `result.error.message`：
  - **超时**：`code === "APPROVAL_TIMEOUT"` 或消息匹配 `/did not respond to the confirmation/i` → 追加 `GENERATION_TIMEOUT_CARD_HINT`。
  - **拒绝 / 取消**：`code === "APPROVAL_REJECTED"` 或 `"APPROVAL_CANCELLED"`，或消息匹配 `the user rejected tool` / `approval for tool ... was cancelled`（正则 `/the user rejected tool|approval for tool .* was cancelled/i`）→ 追加 `GENERATION_REJECTION_CARD_HINT`。
  - 其他错误（上游 HTTP 500、参数错误等）**不追加**该提示。

两条提示常量定义在 `prompts/profiles.js`（中英双语，均包含 `ask_user_question` 指引与三个标准选项）：

- **拒绝/取消提示（`GENERATION_REJECTION_CARD_HINT`）**开头为 `【审批被拒绝 / Approval rejected】用户拒绝或取消了本次生成（未提交生成请求、未消耗额度）。不要自行重试、改参数或换工具绕过。`，要求立即调用 `ask_user_question` 给出选项卡。
- **超时提示（`GENERATION_TIMEOUT_CARD_HINT`）**开头为 `【确认超时 / Confirmation timed out】用户未在限定时间内回复，本次生成已自动取消（未提交生成请求、未消耗额度）。`，额外要求模型**先告知用户确认已超时**，再调用 `ask_user_question` 给出选项卡。

**模型被要求的行为（与系统提示 `GENERATION_APPROVAL_RULE_TEXT` 一致）**：

1. 立即调用 `ask_user_question` 工具给出选项卡，选项至少包含：「**按原参数重新确认**」「**修改参数后重试**」「**取消本次生成**」；如果能推断出具体的备选参数/模型/风格（如换一个尺寸、换一个音色），直接把它们列为额外选项。
2. 用户选择后的行动：

| 用户在选项卡中的选择 | 模型下一步行为 |
| --- | --- |
| 按原参数重新确认 | 保持参数完全不变，重新调用同一个生成工具（会再次弹出确认卡让用户确认） |
| 修改参数后重试（或选了具体备选参数项） | 按用户的修改意见调整参数后重新调用生成工具（再次走确认卡） |
| 取消本次生成 | 结束本次任务，不再生成 |

3. 若当前环境**没有 `ask_user_question` 工具**：用简短的编号文本选项向用户提问并**停下等待用户回复**；在未获得用户选择前，不得再次调用任何生成工具。

**合并保留与幂等**：返回 `{ kind: "accept", content: [...priorContent, { type: "text", text: hint }], additionalContexts? }`。其中 `priorContent` 优先取后续中间件 `decision.kind === "accept"` 时的 `decision.content`，否则用 `result.content`；若 `decision.additionalContexts` 存在则一并保留。若 `priorContent` 中已经有某个 text block 包含子串 `ask_user_question`（例如前置监听器或本监听器已加过提示），直接原样返回 `decision` 不重复追加（幂等保护）。

### `behavior.confirmation` 设置

确认行为配置存放在 `media.json` 的 `behavior.confirmation` 对象中（`version: 2` 根对象的 `behavior` 字段下），由门禁每次调用时通过 `store.readSync()` 实时读取，**修改保存后立即生效，无需重启宿主**。

| 字段 | 类型 | 默认值 | 取值范围 / 校验 | 作用 |
| --- | --- | --- | --- | --- |
| `timeoutSeconds` | number | `120` | 有限且 `>= 0` 时向下取整并夹紧到 `0`–`3600` 秒；非数字或负数回退 `120`。设置页下拉提供 `30 / 60 / 120 / 300 / 600 / 0` | 确认卡最长等待秒数；`0` 表示不超时（`uq.ask` 不传 `timeoutMs`） |
| `showCost` | boolean | `true` | 仅显式 `false` 为关闭（缺省或 `undefined` 视为 `true`） | 是否在确认卡显示「预估费用」或「未配置价目表 / 无法估算」行；关闭时不查询价目表 |
| `showFullPrompt` | boolean | `true` | 仅显式 `false` 为关闭 | 提示词/台词显示上限：`true` 为 600 字符，`false` 截断为 160 字符 |
| `showRefs` | boolean | `true` | 仅显式 `false` 为关闭 | 参考素材显示文件名列表（前 4 个 basename）还是只显示「N 项」数量 |
| `hintAfterReject` | boolean | `true` | 仅显式 `false` 为关闭 | 拒绝/取消/超时后是否由 `tools/post-execute` 追加 `ask_user_question` 选项卡引导提示（注意：系统提示常驻规则仍受本开关以外的逻辑控制——只要 6 个工具注册了，`GENERATION_APPROVAL_RULE_TEXT` 就仍在系统提示节中；本开关只关闭工具错误结果里追加的那条文本） |
| `skipModels` | string | `"mimo-tts, mimo-v2.5-tts"` | 字符串（非字符串时回退默认值） | 免确认模型/供应商 token 列表；分隔符支持英文逗号 `,`、中文逗号 `，`、英文分号 `;`、中文分号 `；` 与换行 |

设置页 UI 位置：**设置 → 生成 → 设置选项卡 → 第三张卡「确认与询问」**（`data-gen-settings-group="confirmation"`，`ConfirmationSettingsCard`）：

- **确认超时时间**：原生下拉框（`data-confirm-timeout="1"`），选项为 `30 秒`、`60 秒`、`120 秒`、`300 秒`、`600 秒`、`不超时`（值为 `0`），切换即保存。
- **四个开关**（即改即存）：确认卡显示预估费用与价目表提示（`showCost`）、确认卡显示完整提示词（`showFullPrompt`）、确认卡显示参考素材文件名（`showRefs`）、拒绝/超时后提示模型给出选项卡（`hintAfterReject`）。
- **免确认模型（免费模型）输入框**（`data-confirm-skipModels="1"`）：草稿编辑后，在**输入框失焦（blur）、按回车（Enter）或点击右侧「保存」按钮**（`data-confirm-skipSave`）任一触发时保存（若值未变化则不重复请求）。下方提示文案说明逗号或换行分隔、可填供应商 ID 或模型 ID 前缀。
- **保存通道**：前端统一调用 `store.putSections({ behavior: { confirmation: next } })`，对 v2 配置生成包含完整 `behavior` 的 PUT 请求发送到 `/api/dsh-multimodal-support/config`；宿主 `saveSections` 对 `behavior` 做浅合并（保留 `outputLimit` 等其他键）后规范化写盘，并以 toast 提示「已保存」或「保存失败」。

### 免费模型免确认

「免费模型免确认」就是 `skipModels` 匹配机制（`isExemptModel`，`host/generation.js`），不是单独硬编码的小米判断：

- **解析规则**：把 `skipModels` 按 `/[\n,，;；]+/` 分割（换行、中英文逗号、中英文分号均可），每段 trim 并转为小写，丢弃空段。若结果没有任何 token（例如用户把输入框清空为 `""`），则**不豁免任何模型**（所有 6 个生成工具恢复确认）。
- **匹配规则**（`pid`、`mid`、`tok` 均已转小写）：只要任一 token 满足下列任一条件即命中：
  - **供应商精确匹配**：`tok === pid`（token 等于当前激活供应商 `providerId`，完全相等而非前缀）；
  - **模型精确或前缀匹配**：`tok === mid` 或 `mid.startsWith(tok)`（token 等于模型 ID，或是模型 ID 的**前缀**）。
- **参与匹配的 `pid` 和 `mid`**：`pid` 是当前激活供应商 ID；`mid` 优先取显式 `args.model`，否则取当前激活模型 ID。因此：
  - 默认 `"mimo-tts, mimo-v2.5-tts"` 中，`mimo-tts` 作为 `providerId` 精确命中，豁免小米 MiMo TTS 供应商下的**全部三个模型**（即使克隆模型 ID 不以 `mimo-v2.5-tts` 短前缀之外命名也覆盖）；
  - 同时 `mimo-v2.5-tts` 也是 `mimo-v2.5-tts` 前缀，所以如果你把同一模型挂在另一个代理供应商下（`providerId` 不是 `mimo-tts`），只要模型 ID 以 `mimo-v2.5-tts` 开头（含 `-voiceclone`、`-voicedesign`）也会命中豁免。
- **命中后的效果**：门禁直接 `return { kind: "allow" }`——**不弹确认卡、不调用 `pricing.estimate` 查费用、不消耗 `userQuestions` 交互**，可以连续多次调用。
- **重要边界（「免确认」不等于「无限制绕过工具约束」）**：免确认只跳过确认卡这一步；工具自身的 `settings` 握手、`outputLimit` 数量授权、必填凭据检查、参数与 `options` 校验、参考素材限制依然照常生效。「可无限调用」指的是不限制弹卡确认次数（并且三个 MiMo 模型本身免费）。
- **安全提醒**：因为模型 ID 是**前缀匹配**，如果把 `skipModels` 写成过短的词（如 `gpt` 或 `mimo`），所有以它开头的模型都会免确认（包括其他供应商下同前缀的付费模型）。建议写完整供应商 ID 或足够具体的模型 ID 前缀。清空 `skipModels` 可恢复全部模型弹卡确认。

### 价目表、计价与用量账本

计价与用量模块位于 `host/pricing.js`（`createPricingStore({ directory, log })`，`PRICE_UNITS` 常量定义计费单位）。由 `host/generation.js` 创建实例，目录与 `media.json` 相同（默认 `~/.dsh/dsh-multimodal-support/`，随 `DSH_MULTIMODAL_SUPPORT_HOME` 或行配置 `directory` 改变）。

- **存储文件与默认状态**：**`pricing.json`**：结构为 `{ "version": 1, "prices": [...] }`。**全新安装默认完全为空（`prices: []`），插件不内置任何参考价格**——避免错误参考价误导用户对费用的判断。启动时若文件不存在按 `[]` 处理；若 JSON 损坏或 `prices` 不是数组，按空表处理并在日志输出固定文案 `pricing.json 损坏或格式无效，已按空价目表处理`（不抛异常导致宿主崩溃）；加载时会过滤掉结构不合法的条目。
- **`usage.json`**：结构为 `{ "version": 1, "entries": [...] }`。首次读写时懒加载；文件损坏或 `entries` 非数组时按空数组处理并记固定日志 `usage.json 损坏或格式无效，已按空用量记录处理`。

**单价条目字段与校验（`writePrices`）**：

| 字段 | 必填 | 规则 |
| --- | --- | --- |
| `providerId` | 是 | 字符串，trim 后非空 |
| `modelId` | 是 | 字符串，trim 后非空（不含 `auto` 通配语义——必须写具体模型 ID） |
| `unit` | 是 | 必须是 `PRICE_UNITS` 的键之一：`image`（张）、`second`（秒）、`1k_chars`（千字符）、`track`（首）、`call`（次） |
| `price` | 是 | 有限数字且 `>= 0`（可以为 `0`，例如免费模型显式记为 0） |
| `currency` | 否 | 默认 `"CNY"`；非空时必须匹配正则 `/^[A-Z]{3,8}$/`（如 `CNY`、`USD`、`HKD`），小写或特殊字符会拒绝保存 |

- **整表替换与去重**：`writePrices(prices)` 接收数组（非数组抛错），逐条按上述规则规范化，然后按 `providerId + modelId` 精确键（区分大小写）去重——**同一 `(providerId, modelId)` 出现多次时保留最后一条的值**，随后原子写入 `pricing.json`（写同目录临时文件后 `rename`）并更新内存缓存。

**计价估算规则（`estimate`）**：`estimate({ toolName, args, providerId, modelId })` 的输入来自确认门禁：其中 `providerId` 为当前激活供应商 ID，`modelId` 为显式 `args.model` 或当前激活模型。查找方式是 `p.providerId === providerId && p.modelId === modelKey` **精确相等匹配（区分大小写）**。

| 情形 | 条件 | 返回 `reason` / `configured` | 展示文本（中文 `textZh`） |
| --- | --- | --- | --- |
| Auto 或未指定模型 | `modelKey` 为空或等于 `"auto"` | `configured: false`，`reason: "auto_model"` | `未配置价目表：当前模型为 Auto，无法匹配单价；请前往「设置 → 生成 → 设置 → 价目表」填写该模型单价，或向供应商获取官方价格。` |
| 未配置该模型单价 | 在 `prices` 中找不到精确匹配的 `providerId + modelId` | `configured: false`，`reason: "no_price"` | `未配置价目表：请前往「设置 → 生成 → 设置 → 价目表」填写该模型单价，或向供应商获取官方价格。` |
| 单任务数量因子 `perTaskQty` | ① `unit === "1k_chars"` 且工具为 `audio_generate`/`audio_edit`：`max(0.01, round2(该项 prompt.length/1000))`；② `unit === "second"` 且工具属于 6 个生成工具：`durationOf(该项)`（读 `该项.options.duration` 正有限数，无效返回 `null`）；③ 其余返回 `1` | 因子本身不含份数 | 每份再乘该任务的 `countOf` |
| 数量聚合规则（`quantity`） | 无 `tasks`（或 `tasks` 为空数组）：`quantity = perTaskQty(args) * countOf(args)`；有非空 `tasks`：逐任务算 `q = perTaskQty(one)` 并累加 `sum += q * countOf(one)`（`countOf(one)` 为该任务对象里的正整数 `output_count`，缺省 1） | `q` 为 `null`（如按秒任务未传 `options.duration`）时 `sum = NaN` 令整体 `quantity = null`；否则为有限和 | `quantity` 为 `null`/非正时走 `no_quantity`（文案为「本次未指定时长，无法估算费用」） |
| 展示文案格式 | `taskList`（非空 `tasks`）存在且长度 `> 1` 时使用多任务模板，其余（含无 `tasks` 的 `output_count > 1`、以及 `tasks` 只有 1 项时）使用普通模板 | 多任务模板：`预估费用：<符号><cost>（共 <N> 个任务，合计 <Q> <单位> × <符号><单价>/<单位>）`；普通模板：`预估费用：<符号><cost>（<Q> <单位> × <符号><单价>/<单位>）` | 英文多任务用 `(<N> tasks, total <Q> ...)`。注意无 `tasks` 的 `output_count: 2` 文案写数量 `<Q>` 但不带「共 N 个任务」字样 |

- **千字符数量细节**：`prompt.length` 按 JS 字符串 UTF-16 码元长度计算；`len / 1000` 四舍五入到 2 位小数（`round` 到百分位），最低保底 `0.01` 千字符（例如 `prompt` 只有 1 个字符或空串时，数量也记为 `0.01` 千字符）。注意千字符公式只在工具名为 `audio_generate` / `audio_edit` 时启用（例如给音频工具配 `1k_chars` 单位才生效）；如果你给图像工具错误地配了 `1k_chars` 单位，会走「默认分支」按 `output_count` 计算数量。
- **按秒数量细节**：`duration` 读取 `args.options.duration`（`Number` 转换后须有限且 `> 0`）。未传 `options.duration`（包括由模型在固定模式下无法传 duration 的情况）时，`quantity` 为 `null`，走 `no_quantity` 文案，**不会把时长当作 0 算成 0 元，也不会阻止生成**。同样，若给 `image_generate` 配了 `second` 单位，因不在秒计费工具名单内会走默认分支按 `count` 计。
- **金额与格式**：
  - 总费用 `cost = round2(quantity * unitPrice)`，即四舍五入到小数点后 2 位，显示为 `cost.toFixed(2)`。
  - 货币符号：`CNY` → `¥`；`USD` → `$`；其他币种代码显示为 `<代码> `（例如 `HKD `，带一个空格）。英文文案同理使用 `PRICE_UNITS[unit].en`（`image` / `second` / `1k chars` / `track` / `call`）。
  - 单价 `fmtPrice`：小数位不足 2 位时补到 2 位（`0.3` → `0.30`），原本超过 2 位小数时保留原字符串（如 `0.125` 显示 `0.125`）。数量 `fmtQty`：整数直接显示，非整数显示保留 2 位小数后的值。

**计价示例**：

| 场景 | 价目表条目 | 调用参数 | 显示结果（中文） |
| --- | --- | --- | --- |
| 生成 1 张图 | `providerId: "img"`, `modelId: "m1"`, `unit: "image"`, `price: 0.3` | `output_count` 未传（按 1） | `预估费用：¥0.30（1 张 × ¥0.30/张）` |
| 一次要 3 张图 | 同上 | `output_count: 3` | `预估费用：¥0.90（3 张 × ¥0.30/张）` |
| 生成 2 条 4 秒视频 | `unit: "second"`, `price: 0.5` | `output_count: 2, options: { duration: 4 }` | `预估费用：¥4.00（8 秒 × ¥0.50/秒）` |
| 视频按秒但未指定时长 | `unit: "second"`, `price: 0.5` | `output_count: 1`（无 `options.duration`） | `已配置单价（¥0.50/秒），但本次未指定时长，无法估算费用。` |
| TTS 朗读 1230 字 | `unit: "1k_chars"`, `price: 2`, `providerId: "aud"`, `modelId: "tts"` | `prompt` 长 1230 字符 | 数量 `1.23` 千字符 → `预估费用：¥2.46（1.23 千字符 × ¥2.00/千字符）` |
| 音乐按首 | `unit: "track"`, `price: 1.2` | `audio_generate`, `output_count: 2` | 走默认按数量分支：`quantity = 2`（`2 首 × 单价`），不按字符数 |
| 2 个独立任务并发 | 同图像 `image` 单价 `0.3` | `tasks: [{prompt:"猫"}, {prompt:"狗"}]` | 多任务模板：`预估费用：¥0.60（共 2 个任务，合计 2 张 × ¥0.30/张）` |
| 同参数 3 份（`output_count: 3`） | 同图像 `image` 单价 `0.3` | 无 `tasks`，`output_count: 3` | 普通模板但数量翻倍：`预估费用：¥0.90（3 张 × ¥0.30/张）` |

- **用量记录（`recordUsage`）与汇总（`usageSummary`）**：**何时记账**：在 `host/tools.js` 的 `work` 内、上游返回成功且文件已原子落盘之后调用一次 `pricing.recordUsage(...)`，并用 `try/catch` 隔离（记账本身失败只记日志 `pricing recordUsage failed: …`，不影响已成功的生成结果）。**后台任务与同步回退都会在成功时各记一次**。
- **不记账的情况**：未带 `preferences` 的握手返回 `needs_questions`、被确认卡拒绝/超时/取消、返回 `needsSettings`、整批预检失败未提交、上游请求全部失败或任务被取消——这些都没有到达成功落盘的 `recordUsage` 调用点（批量中部分成功的失败子项也不记账，只有成功子项各记一条）。
- **每条记录字段**（`usage.json` 的 `entries[]` 元素）：

| 字段 | 类型 / 说明 |
| --- | --- |
| `id` | UUID 字符串 |
| `ts` | 记录时间（Unix 毫秒时间戳） |
| `tool` | 工具名（`image_generate` / `image_edit` / `audio_generate` / …） |
| `kind` | 媒体大类（工具名 `audio_` 开头为 `"audio"`，`video_` 开头为 `"video"`，其余为 `"image"`） |
| `providerId` / `modelId` | 实际使用的供应商 ID 与解析后的真实模型 ID（字符串） |
| `quantity` | `est.quantity ?? countOf(args)`：若估算器算出了数量（如 `1.23` 千字符或 `8` 秒）就用它；估算器数量为 `null`（未指定时长）时回退为 `output_count`（默认 1） |
| `unit` | `est.unit`（有价目表条目时的单位）；无价目表时回退为 `kind === "image" ? "image" : "call"` |
| `unitPrice` | 匹配到有效 `unitPrice` 时为该数值；未配置单价/Auto 时为 `null` |
| `currency` | 单价条目币种，默认 `"CNY"` |
| `cost` | 成功估算出费用时为数值（保留 2 位小数）；未配置单价、Auto 或缺少时长无法估算时为 **`null`** |
| `jobId` | 后台生成时的真实任务 ID；同步路径为 `null` |
| `status` | `"completed"`（只记录成功生成） |

- **容量与并发**：所有 `usage.json` 写入与读取（`recordUsage` / `readUsage` / `usageSummary`）经过同一个内存 Promise 队列串行执行并原子写文件，并发多任务同时完成也不会互相覆盖丢记录。条目总数最多保留 **5000 条**（`MAX_USAGE_ENTRIES`），超出时丢弃最旧的记录只保留最新 5000 条。
- **汇总输出（`usageSummary(now)`）**：返回 `{ currency: "CNY", today, month, total, byModel }`：
  - `today`（本地时区当天 0 点至次日 0 点）、`month`（本地当月 1 日 0 点至下月 1 日 0 点）、`total`（所有保留记录）：每项为 `{ cost, count }`。其中 `count` 是该时间窗口内**全部记录条数**（包含 `cost` 为 `null` 的无价记录），`cost` 只累加 `cost` 为有限数字的条目并四舍五入到 2 位小数。
  - `byModel`：按 `providerId + modelId` 分组汇总为 `{ providerId, modelId, count, cost, quantity, unit }`（`unit` 取该组第一条记录的 `unit`），按 `cost` 降序、再按 `count` 降序、最后按 `modelId` 字典序排列。

- **设置页「价目表」与「用量与费用」两张卡**：**价目表卡**（`PricingGroupCard`，`data-gen-settings-group="pricing"`）：
  - 挂载时 `GET /api/dsh-multimodal-support/pricing` 拉取 `prices` 与 `units`（计费单位名称表）。空列表且未展开编辑表单时显示空态提示：「尚未配置价目表。添加模型单价后，生成确认卡会显示预估费用；未配置时确认卡会提示你前往供应商获取官方价格后填写。」
  - 每条单价行显示「供应商显示名 · modelId」、单价金额与单位（如 `¥0.30/张`），右侧有「编辑」与「删除」按钮。
  - 点击「添加单价」或「编辑」打开原地表单（`PriceEntryForm`）：供应商下拉（合并图像/音频/视频三类供应商并按 `id` 去重，编辑时若原 `providerId` 不在列表中也保留为可选项）、模型 ID 输入框（带 `datalist` 候选联想该供应商的模型 ID）、计费单位下拉（`张 / 秒 / 千字符 / 首 / 次`）、单价数字输入框（`min: 0`、`step: 0.0001`）、币种输入框（默认 `CNY`）。供应商、模型非空且单价为非负数字时「保存」按钮才可点击。
  - 新增、编辑、删除都先在本地算出**新的完整数组**，然后整体 `PUT /api/dsh-multimodal-support/pricing`（请求体 `{ prices: nextRows }`）。成功显示「价目表已保存」并关闭编辑表单；失败（含宿主 400 校验拒绝）显示「价目表保存失败，请检查条目后重试」且保留原列表状态。
- **用量与费用卡**（`UsageGroupCard`，`data-gen-settings-group="usage"`）：
  - 挂载时 `GET /api/dsh-multimodal-support/usage`，右上角「刷新」按钮手动重新拉取（`data-usage-refresh="1"`）。
  - 顶部三格统计框：**今日 / 本月 / 累计**，每格大字号显示费用（格式化为 `¥0.00`；若为 `null` 显示 `—`），下方小字显示 `<count> 次`（`data-usage-stat="today|month|total"`）。
  - 下方按模型分组逐行列出 `providerId/modelId`、左侧「次数 N」与右侧费用金额；无数据时显示「暂无用量记录」，加载失败显示「用量数据加载失败，请稍后重试」。

### 账户余额轮询

账户余额功能由 `host/balance.js` 提供，宿主部分为 `createBalancePoller(options)`（导出常量 `BALANCE_ADAPTERS`、`BALANCE_DEFAULT_INTERVAL_MS`、`BALANCE_DEFAULT_TTL_MS`、`BALANCE_DEFAULT_TIMEOUT_MS`、`BALANCE_FOOTNOTE` 与辅助函数 `formatBalanceMoney`），前端部分为设置页「设置」选项卡中的「账户余额」卡（`BalanceGroupCard`）。

- **创建与销毁位置**：余额轮询器在 `registerGenerationRoutes`（`host/routes.js`）内创建，因此只在 `dsh-multimodal-generation` 组件激活且 `webServer` 服务可用时运行；路由释放时调用 `poller.dispose()`，清除定时器并中止所有在途的 fetch（`AbortController`）。
- **密钥读取与安全边界**：密钥按适配器固定的引用名 `ref` 读取：优先经 `ctx.get("credentials").resolve(ref)` 解析（或测试注入的 `options.resolveSecret`），凭据服务无值时回退 `process.env[ref]` 环境变量。**不直接读取 `.credentials.yaml` 文件，不把密钥放进 URL**，只把密钥作为 `Authorization: Bearer <key>` 请求头（附 `Accept: application/json`）发往固定的官方 HTTPS 域名。返回快照与日志**绝不包含密钥、请求头或上游原始响应体**（快照经 `cleanItem` 白名单字段过滤，测试用金丝雀密钥断言快照序列化不含密钥和 `Authorization` 字符串）。

**内置余额适配器（`BALANCE_ADAPTERS`）**：

| 适配器 `id` / 名称 | 凭据引用 `ref` | 请求端点（GET） | 200 响应解析与显示 |
| --- | --- | --- | --- |
| `moonshot`（`Moonshot / Kimi API`） | `KIMIAPI_API_KEY` | `https://api.moonshot.cn/v1/users/me/balance` | 若返回 JSON 带 `code` 且 `Number(code) !== 0` → 业务错误；否则读 `data`（无 `data` 读根对象）的 `available_balance`（数值字符串也可转数字），明细读 `voucher_balance`（赠送）与 `cash_balance`（现金），币种固定 `CNY`；`detail` 形如 `赠送 ¥3.69 · 现金 ¥0.00`（有哪个字段拼哪个，用 ` · ` 连接） |
| `deepseek`（`DeepSeek`） | `DEEPSEEK_API_KEY` | `https://api.deepseek.com/user/balance` | 读 `balance_infos` 数组，优先选 `currency === "CNY"` 项，否则第一项；`total` 取 `total_balance`（为 `null` 时回退 `granted_balance`），币种取该项 `currency`（默认 `CNY`）；明细拼接 `granted_balance`（赠送）与 `topped_up_balance`（充值） |
| `minimax`（`MiniMax`） | `MINIMAX_API_KEY` | `https://api.minimaxi.com/v1/account/balance` | 管理员密钥 200 时：合并 `json.data` 与根字段，尽力取 `balance` ?? `available_balance` ?? `total_balance`（可为 `null` 也算 `ok`），币种取 `currency` 或默认 `CNY`；若响应 JSON 解析失败/不是对象也返回 `status: "ok"`、`amount: null`、`display: ""` |

- `formatBalanceMoney(value, currency)`：有限数字格式化为 `<货币符号><toFixed(2)>`（`CNY` 或空 → `¥`，`USD` → `$`，其他代码 → `<代码> `），非数字返回空串。金额保留原始精度在 `amount` 字段（例如 `3.68683`），展示用两位小数 `display`（`¥3.69`）。

**余额项状态语义表**：

| `status` | 触发条件 | 返回字段（经 `cleanItem` 白名单） |
| --- | --- | --- |
| `ok` | 请求 2xx 且按适配器规则解析出有效余额（MiniMax 放宽字段缺失） | `{ id, name, status: "ok", currency, amount, display, detail, fetchedAt }` |
| `unsupported` | ① 未解析到密钥（不发起网络请求）：`error: "未配置密钥"`；② MiniMax 普通 key 被拒（判定见下）：`error: "需管理员密钥（当前密钥不支持查询余额）"`；③ 轮询器已释放：`error: "已停止查询"` | `{ id, name, status: "unsupported", error, fetchedAt }` |
| `error` | HTTP `401`（非 MiniMax 管理员错误）：`"凭据无效（HTTP 401）"`；HTTP `403`（非 MiniMax 管理员错误）：`"无访问权限（HTTP 403）"`；其他非 2xx：`"查询失败（HTTP <status>）"`（`status` 为 0 时 `"网络请求失败"`）；`AbortController` 超时或取消：`"查询超时或已取消"`；其他网络异常：`"网络请求异常"`；Moonshot/DeepSeek 业务码非 0、非对象响应或缺余额字段：对应 `"接口返回业务错误"` / `"返回数据格式异常"` / `"返回数据缺少余额字段"` / `"返回数据缺少余额信息"` | `{ id, name, status: "error", error, fetchedAt }` |

**MiniMax「需管理员密钥」判定（`isMiniMaxAdminError`，仅对 `kind === "minimax"` 在非 2xx 时优先检查）**：满足任一即返回 `unsupported` 的「需管理员密钥」而非普通 `error`：

- HTTP 状态码为 `403`（MiniMax 所有 403 都归入此项，因此 MiniMax 的 403 不会显示通用「无访问权限（HTTP 403）」）；
- 响应体 `error.code` 或 `code` / `status_code` 为字符串 `"token_type_mismatch"`；
- 错误 `message` 转小写后包含 `"admin key"`（覆盖 `"not an admin key"` 等说法）；
- HTTP 状态码为 `401` 且 `type === "permission_error"` 或 `code === 2049`。

**快照（`snapshot()`）结构**：

```json
{
  "ok": true,
  "updatedAt": 1766500000000,
  "intervalMs": 300000,
  "items": [ ... ],
  "unsupported": [ { "id": "minimax", "name": "MiniMax", "reason": "..." } ],
  "footnote": "仅显示提供官方余额查询接口的供应商；小米 MiMo TTS、OpenCode Go 等未提供公开余额接口的暂不查询。"
}
```

（`updatedAt` 在尚未完成任何刷新时为 `null`；`unsupported` 数组是从 `items` 里筛出的 `unsupported` 项的 `{ id, name, reason }` 摘要；前端底部脚注显示的是客户端 locale 文案「仅显示提供官方余额查询接口的供应商；小米 MiMo TTS、OpenCode Go 等未提供接口的暂不显示。」）

- **缓存、定时与前端轮询节奏**：**宿主端参数**：默认 TTL **`ttlMs = 5 分钟`**（300,000 ms）、后台定时 **`intervalMs = 5 分钟`**、单次请求超时 **`timeoutMs = 10 秒`**（10,000 ms，每个适配器可用自己的 `timeoutMs` 覆盖）。
  - 定时器用 `setInterval` 创建并立即 `unref()`（不阻止 Node 进程退出），每次 tick 调用 `refreshAll({ force: true })` 强制刷新。
  - `refreshAll({ force })`：已释放时立即返回当前快照；**并发去重**——若上一轮刷新仍在进行（`inFlight` 非空），无论是否 `force` 都复用同一个 Promise，不发起第二批网络请求；非 `force` 且上次成功完成时间距现在 `< ttlMs` 且 `updatedAt > 0` 时直接返回缓存快照（零网络请求）；首次从未刷新过（`updatedAt === 0`）时即使非 `force` 也会发起一次查询。
  - 一轮内三个适配器并行 `Promise.all` 查询，单个适配器失败只会得到自己的 `error` / `unsupported` 项，不影响其他供应商正常显示余额。
- **前端「账户余额」卡（`data-gen-settings-group="balance"`）**：
  - 卡片挂载时立即 `GET /api/dsh-multimodal-support/balance`（不带 `refresh=1`，走宿主 TTL 缓存），此后**每 60 秒**由浏览器 `setInterval` 自动请求一次（组件卸载时清除定时器，并用 `busyRef` 防止前端重叠请求）。
  - 点击右上角「**刷新**」按钮：发起 `GET /api/dsh-multimodal-support/balance?refresh=1`（`force: true` 绕过宿主 5 分钟 TTL 立即重查上游），请求期间按钮禁用并显示「刷新中…」。
  - 显示样式：`ok` 行左侧绿点 + 供应商名称（下方显示 `detail` 赠送/现金/充值明细），右侧金额 `display` 与「更新于 HH:MM:SS」（本地时间）；`unsupported` 或 `error` 行以灰色小字显示 `<名称>：<error 原因>`（例如 `DeepSeek：凭据无效（HTTP 401）`、`MiniMax：需管理员密钥（当前密钥不支持查询余额）`）。顶部加载中显示「正在查询余额…」；请求失败时若已有旧数据保留旧数据继续显示，否则显示「余额查询暂不可用，请稍后重试」。
- **为什么有的供应商不显示余额数字**：只有代码内置的上述三个固定端点支持余额查询。小米 MiMo / MiMo TTS、OpenCode Go 以及其他未内置适配器的供应商**没有公开标准余额接口**，插件不会尝试猜测端点或用生成请求去试探余额，只通过底部脚注说明。

### 自带运行时技能 `media-generation`

2.1.0 起插件自带一条运行时技能（bundled skill），不需要用户在 `~/.dsh/skills` 或项目目录里手动放 SKILL.md 文件。原先个人环境的 `mimotts` 个人技能已删除（它不属于插件包，插件也不会去管理用户个人技能目录）。

- **正文常量**：定义在 `prompts/profiles.js` 的 `GENERATION_INVOCATION_SKILL`：
  - `name`: `"media-generation"`（符合 kebab-case 命名）
  - `description`：`"本机已启用多模态生成能力（生图/改图、音乐与音效、TTS 语音/唱歌/声音克隆、视频生成/编辑）。当用户要求画图、改图、生成音频、配音、唱歌、作曲或生成/编辑视频时，加载本技能了解调用规则：先由工具返回提问规则、模型自主提问、带 preferences 提交、多级确认卡允许、后台并发任务与多任务同时提交。"`（明确指向「调用规则」而非参数大全）
  - `whenToUse`: `"用户要求生成或编辑图片、音频、音乐、语音、视频，或询问能否生成时。"`
  - `content`：Markdown 正文（从 `# 多模态生成（media generation）申请生成流程` 标题起），实测 **2005 个 UTF-16 码元、31 行、UTF-8 3878 字节**（中文按 3 字节计，所以体积约 3.9 KB，按字符数算约 2.0 千字符）。
- **注册与释放机制（`host/generation.js` 的 `mountOptionalService("skills", ...)`）**：
  - 若宿主有 `ctx.inject`，通过 `ctx.inject(["skills"], target => ...)` 订阅可选依赖——当 `skills` 服务挂载时出现注册，`skills` 服务卸载/替换时 Cordis 自动调用返回的清理函数释放旧注册；无 `ctx.inject` 时回退检查 `ctx.skills`。
  - 实际调用 `target.skills.register({ name, description, whenToUse, content, source: "bundled", provider: "dsh-multimodal-support" })`。返回值中的清理函数 `dispose` 被保存，在依赖释放或 `applyGeneration.dispose()` 时调用（测试中验证 `gen.dispose()` 后技能被注销且只注销一次）。
  - **失败容错**：宿主没有 `skills` 服务、`registry.register` 不存在、或 `register()` 抛异常（如技能表不可用），都会被捕获并记日志（`skills mount failed: ...`），**不影响 8 个生成工具的注册与使用**。`systemPrompt` 和 `webServer` 同样通过 `mountOptionalService` 挂载，具备相同的隔离容错。
- **模型如何发现与加载**：
  - 注册成功后，`media-generation` 出现在模型的可用技能目录（目录里列出 `name`、描述和 `whenToUse`），插件重载/宿主重启挂载生成行后即可在技能列表看到。
  - 模型在需要画图、改图、生成音频/音乐/语音/唱歌/配音、生成/编辑视频时，通过内置 **`skill` 工具**按需加载 `media-generation` 正文——不必把参数表和示例全塞进系统提示（系统提示常驻的是图像方言节与 `GENERATION_APPROVAL_RULE_TEXT` 询问与确认规则）。
- **`content` 正文大纲（简明「申请生成流程」版，5 个二级小节，不再放详细参数/示例/对照表）**：
  1. **工具（8 个）**：按图片（`image_generate`/`image_edit`）、音频（`audio_generate`/`audio_edit`）、视频（`video_generate`/`video_edit`）三行列出 6 个生成工具，外加第 4 行列出设置工具 `image_settings` 与 `media_settings`（共 8 个工具名）；标题下的引导段强调本机生成工具是首选、禁止用本地脚本/ffmpeg 合成替代、看不到工具时引导用户去「设置 → 生成」检查且不要假装调用。
  2. **申请生成流程（按顺序）**：严格编号的 **8 步**——① 先读设置（首次用某类生成前调 `image_settings` 或 `media_settings`，`needsSettings` 应用后下一步重试）；② 握手拿提问规则（**不带 `preferences`** 调目标生成工具，工具不提交而返回 `needs_questions` 与 `rules`）；③ 模型自主提问（按 `rules.questions` 调一次 `ask_user_question`，可调措辞/省略用户已明确项，用户说「直接生成/不用问」跳过；推荐项放第一并带 `（推荐）`）；④ 带 `preferences` 提交申请（整理成对象如 `{ aspect, resolution, style, count, prompt }`，已明确或要求直接生成传 `{ skipped: true }`，连同最终参数重调同一工具）；⑤ 多级确认卡（每次申请单独确认；一级显示数量/模型/费用或未配置提示/超时，二级展开完整提示词与参数，点「允许执行」后直接提交无需再等文字同意）；⑥ 后台任务（立即返回 `{ status: "running", jobId, count, hint }` 并自动通知，可做别的事，`job_kill` 取消、批量取消整批）；⑦ 拒绝/取消/超时（禁止自行重试/改参/换工具绕过，立即 `ask_user_question` 给三选项卡）；⑧ 申请规则（每次工具调用都是一次独立申请、单独确认、不跨调用复用；所有任务放进同一次申请；用量只记实际成功生成的任务，失败/取消/未提交不计）。
  3. **多张图片与多任务同时提交**：多任务用 `tasks: [{ prompt, size?, quality?, params?, ... }]`（任意数量并发、一个 `jobId`、完成通知逐项列结果）；同提示词多张用 `output_count: N`（任意正整数，默认 1，无上限）；音视频同样支持 `tasks`；明确写出 `output_index` / `batch_confirmation` 已弃用、不要传。每次工具调用是一次独立申请、单独确认；所有任务放进同一次申请；用量只记实际成功生成的任务。
  4. **免费模型**：列出小米 MiMo TTS 供应商 `mimo-tts` 与三个模型免费免确认、可直接调用不限次数；同时说明**仍按规则先问偏好**，用户已明确时可传 `preferences: { skipped: true }`（即免费只免确认卡，不免提问规则本身）。
  5. **详细用法在哪里**：明确指引——各工具参数、供应商/模型选项、MiMo TTS 音色与 Auto 键、画幅×分辨率→`size` 对照表、完整示例与常见错误，见文档 **`docs/README.zh.md`「媒体生成子系统」与 `docs/DETAIL.md`**，以及工具 description 与 settings 返回的 `hint`；并补充「当次调用的提问模板与 `sizeTable` 以工具返回的 `rules` 为准」。

> **文档与技能的分工约定**：`media-generation` 技能是模型随手加载的「简明规则卡」，负责让它把调用顺序走对；而**所有详细用法、参数边界、提问模板、`sizeTable` 数值、多任务示例与常见错误排查以本 README「媒体生成子系统」和 `docs/DETAIL.md` 为准**。工具 `description` 负责给模型每次会话必见的硬约束（settings 握手、`outputLimit` 新说明、后台返回说明与审批提示）。注意当前 6 个生成工具 `description` 末尾的 `APPROVAL_DESCRIPTION` 仍写「每次执行前会请求用户审批（…免确认的免费模型除外）」——结合系统提示 `GENERATION_APPROVAL_RULE_TEXT`（新版标题为 `【生成前询问与强制确认规则 / Pre-call questions & mandatory confirmation】`，内含 4 步流程①裸调握手→②`ask_user_question`→③带 preferences→④多级确认卡，且明确「不要用旧的两步 batch_confirmation 流程」）一起理解：这里的「每次执行前审批」指真正提交（带 `preferences`）前的确认卡，不含无 `preferences` 的提问握手调用。

### 配置存储与一次性导入

- **数据目录与文件**：**目录优先级**：`options.directory`（组件行配置或测试注入）> 环境变量 `DSH_MULTIMODAL_SUPPORT_HOME` > 默认 `~/.dsh/dsh-multimodal-support`（`os.homedir()` 下的 `.dsh/dsh-multimodal-support`）。`moDirectory`（旧 mo 配置导入源目录）默认取环境变量 `DSH_HOME` 或 `~/.dsh`。
- **目录内文件清单**：

| 文件 / 目录 | 用途 | 写入者 |
| --- | --- | --- |
| `media.json` | 生成子系统唯一主配置（`version: 2`：供应商、激活模型、`behavior` 行为参数含 `confirmation`） | `host/config-store.js`（`saveSections` 原子写） |
| `pricing.json` | 用户自填单价表（`{ version: 1, prices: [] }`） | `host/pricing.js`（`writePrices` 原子写） |
| `usage.json` | 成功生成的用量账本（`{ version: 1, entries: [...] }`，上限 5000 条） | `host/pricing.js`（`recordUsage` 串行队列原子写） |
| `.preview-key` | 预览文件签名 HMAC 密钥：首次自动生成 `randomBytes(32)` 写入，文件模式 `0o600`；写入失败时进程内使用临时随机密钥兜底 | `host/http-util.js`（`createPreviewSigner`） |
| `out/generated-images/`、`out/generated-audio/`、`out/generated-videos/` | 无会话工作目录（cwd）时的生成文件回退保存位置（有 cwd 时优先写 `<cwd>/generated-*`） | `host/tools.js` |

- **profile 补丁文件中的配置**：桥接 18 项（`MultimodalConfig`）与会话头 6 项（`SessionHeaderConfig`）不写入 `media.json`，由 DSH 官方设置服务写入当前 profile 的补丁配置。

**`media.json` v2 结构详解**：2.0.0 早期文档描述的是 v1 分节结构（`{ version: 1, image: {...}, audio: {...}, video: {...} }`）。当前代码（`host/v2-schema.js` 与 `host/config-store.js`）在磁盘上统一存储 **v2 结构**（v1 文档在读取时自动升级）：

```json
{
  "version": 2,
  "providers": [{
    "id": "example-image", "name": "示例图像供应商", "adapter": "openai-images", "protocol": "openai-images",
    "baseUrl": "https://api.example.com/v1", "defaultHeaders": [], "credentials": { "keyRef": "DSH_MM_EXAMPLE_IMAGE_API_KEY" },
    "models": [{ "id": "example-image-model", "name": "Example Image", "kind": "image", "customFormat": false, "adapter": "", "baseUrl": "", "headers": [], "options": {}, "promptOptimization": true }]
  }],
  "active": { "image": { "providerId": "example-image", "modelId": "example-image-model" }, "audio": { "providerId": "", "modelId": "" }, "video": { "providerId": "", "modelId": "" } },
  "behavior": {
    "outputLimit": true, "outputLimits": { "image": true, "audio": true, "video": true }, "proactiveRead": false,
    "promptPresets": { "image": [], "audio": [], "video": [] },
    "imageDefaults": { "quality": "high", "auto": true, "width": 1024, "height": 1024, "promptOptimization": true, "outputLimit": true, "proactiveRead": false, "promptPresets": { "image": [], "audio": [], "video": [] } },
    "confirmation": { "timeoutSeconds": 120, "showCost": true, "showFullPrompt": true, "showRefs": true, "hintAfterReject": true, "skipModels": "mimo-tts, mimo-v2.5-tts" }
  }
}
```

- **`providers[]` 规范化（`normalizeProviderV2` / `normalizeModelEntry`）**：
  - 供应商字段：`id`（缺省补 `provider-<序号>`）、`name`、`adapter` / `protocol`（互相回退）、`baseUrl`、`defaultHeaders`（兼容 `headers` 输入）、`credentials`（只保留 `keyRef`、`extraRef`、`secretIdRef`、`secretKeyRef`、`apiKeyEnv` 五个引用名）、`models`、`options` 以及透传的预设/鉴权配置（`presetId`、`auth`、`optionalKey`、`protocolOptions`、`operations`、`customEndpoints`、`fields` 等）。
  - 模型条目字段：`id`（兼容 `modelId` / `model`）、`name`、`kind`（`image` / `audio` / `video`，取模型值或所属类）、`customFormat`（boolean）、`adapter`、`baseUrl`、`headers`（列表形式）、`options`（对象）等；同一供应商内按 `kind + " " + id` 去重（保留第一个出现的条目）。
  - **明文密钥字段清洗**：`key`、`apiKey`、`secretId`、`SecretId`、`secretKey`、`SecretKey`、`token`、`secret` 被列入 `PLAIN_SECRET_FIELDS`，在 `normalizeModelEntry` 与 `normalizeProviderV2` 中一律被剔除；模型条目里也不保留 `credentials` 容器或 `defaultHeaders`（模型头放 `headers`）。
- **`active` 结构**：`active.image` / `active.audio` / `active.video` 各为 `{ providerId, modelId }`（兼容输入 `model` 键归一到 `modelId`）。固定模型时 `modelId` 是模型 ID；Model Auto 时 `modelId` 存 `"auto"`（运行时 `compatSections` 派生 v1 视图里的 `active.model`）。
- **`behavior` 字段**：`normalizeV2Config` 先保留 `behavior` 上已有的自定义键（因此 `confirmation` 会原样保留透传），再规范化 `outputLimit`（默认 `true`）、`outputLimits`（按类型覆盖；若只传了 `outputLimit` 而未传 `outputLimits`，`saveSections` 会把三个类型同步成该值）、`proactiveRead`（默认 `false`，全局生效）、`promptPresets`（默认 `{ image: [], audio: [], video: [] }`）和 `imageDefaults`（默认 `quality: "high"`、`auto: true`、`width: 1024`、`height: 1024`、`promptOptimization: true` 等）。`imageDefaults.promptPresets` 与顶层 `behavior.promptPresets` 保持同步引用。
- **v1 → v2 自动迁移**：当磁盘上的 `media.json` 存在且 `version !== 2`（或带 v1 特征结构）时，`readInternal` 通过 `migrateV1ToV2` 合并三类供应商与模型目录（按供应商 `id` 归并，模型按 `kind + id` 区分）并**一次性原子写回 v2 文件**，日志输出 `upgraded existing v1 media.json to config contract v2`；此后 `version === 2` 不再触发迁移。运行期间 `compatSections(config)` 从 v2 即时派生 `image` / `audio` / `video` 三节视图供内部工具读取，派生结果用 `WeakMap` 缓存且**不持久化**。若用户已有合法的 v2 `media.json`，任何迁移逻辑都不会覆盖它。
- **读写一致性与缓存**：`media.json` 写入使用同目录随机临时文件 + `wx` 排他创建 + `rename` 原子替换；读取缓存键为文件的 `dev:ino:size:mtimeNs:ctimeNs` 签名（外部修改 `media.json` 后下一次读取会自动感知重读）。异步写与读通过 `serialize` 队列串行化，`revision` 每次成功写入自增。`readSync()` 供确认门禁同步快速读取（解析失败或文件缺失时返回空的默认配置，不抛崩门禁）。

- **凭据存储与解析（v2 行为）**：**保存时不写明文进 `media.json`**：`sanitizeDraftProvider` 处理通过路由提交的供应商草稿时，把传入的 `apiKey` / `key` / `secretId` / `secretKey` 提取出来调用 `storeSecret(ref, value)`，然后从写盘对象中删除这些明文字段，只保留 `credentials` 里的引用名。未提供 `keyRef` 时自动分配 `DSH_MM_<ID_SLUG>_API_KEY`（`extraRef`、`secretIdRef`、`secretKeyRef` 同理分别是 `..._EXTRA`、`..._SECRET_ID`、`..._SECRET_KEY`）。额外多字段凭据（`extraCredentials` / `extraFields` JSON 补丁）会合并进 `extraRef` 指向的一段 JSON 字符串里。
- **`storeSecret` 落点**：若 DSH `credentials` 服务提供 `set` 方法，调用 `await service.set(ref, value)` 持久化到 DSH 凭据库（通常为 `~/.dsh/.credentials.yaml`），同时写入进程内 `memorySecrets` Map；若凭据服务不可用（没有 `set` 方法），**只写入 `memorySecrets`（进程内存，重启失效），绝不退而写进 `media.json`**。
- **解析顺序（`resolveSecret`）**：DSH `credentials.resolve(ref)` 返回的非空 `value` → `memorySecrets.get(ref)` → `process.env[ref]` 环境变量。`resolveFullCredentials` 合成 `{ apiKey, secretId, secretKey, credentials }`（`extraRef` 解析出的 JSON 字段一并放入 `credentials` 映射，补齐 `SecretId`/`SecretKey` 大小写别名与 `secretKey`/`apiKey` 相互回退），供图像与音视频生成请求使用。
- **浏览器脱敏视图（`publicView`）**：`GET /config` 返回的 `config` 是 `publicView()` 的结果——`version: 2`，`providers` 经 `normalizeProviderV2` 清洗（不含 `apiKey`/`key` 等明文字段），每个供应商的 `credentials` 对象里保留引用名 `keyRef` / `extraRef` 等，并附带布尔配置状态：`hasKey`、`keyConfigured`、`secretId`、`secretKey`、`hasSecretId`、`hasSecretKey`（顶层也镜像了 `hasKey`、`keyConfigured`、`hasSecretId`、`hasSecretKey` 四个布尔值）；`active` 与 `behavior` 深拷贝返回（`behavior.confirmation` 不含密钥，原样可见）。**浏览器永远拿不到明文密钥**。

#### 从旧 mo-image / mo-anything 一次性只读导入

- **触发条件（同时满足）**：
  1. 插件自己的 `media.json` **不存在**，或文件大小为 0、内容为纯空白，或 JSON 解析后为无键空对象 `{}`（`isBlankDocument`）；
  2. 导入源目录（`moDirectory`，默认 `DSH_HOME || ~/.dsh`）下存在至少一个旧配置文件：`mo-image/config.json` 或 `mo-anything/config.json`（路径为 `<moDirectory>/mo-image/config.json` 与 `<moDirectory>/mo-anything/config.json`）。
- **导入行为**：读取这两个文件（读取失败或 JSON 语法错误视为不存在），若两者都不存在则直接返回空默认配置且不创建文件；任一存在则调用 `moConfigsToV2(moImage, moMedia)`：把 `mo-image` 作为 `image` 节、`mo-anything.audio` 作为 `audio` 节、`mo-anything.video` 作为 `video` 节（以及 `mo-anything.defaults` 补充图像 defaults）转换为 **v2 结构**（供应商与模型的凭据引用 `keyRef`/`apiKeyEnv`/`extraRef` 等一并映射进 `credentials`），原子写出新的 `media.json` 并记日志 `migrated mo image/audio/video configs directly into v2 media.json (read-only source)`。同时立即预热读取（`applyGeneration` 启动时 `store.read().catch(...)`），保证提示词节在首次工具调用前就能看到配置。
- **只读与不可覆盖保证**：导入后 mo 的旧配置文件**永远不被修改、也不再被读取作为运行时配置源**；两边互不写入。只要自有 `media.json` 已经包含非空且非 `{}` 的内容，后续启动永远不会再触发 mo 导入覆盖它。

### HTTP 路由表

生成子系统只在 `/api/dsh-multimodal-support` 前缀下注册本地 `webServer` 路由（`host/routes.js` 的 `API_PREFIX`），全部由 `dsh-multimodal-generation` 行挂载与释放。路由的鉴权与本地安全边界分三层：

1. **私有路由鉴权（所有路由都有）**：`registerPrivateRoute`（`host/http-util.js`）统一以 `auth: "required"` 注册，并在业务 handler 前检查连接准入——优先使用 `peer`（owner 委托身份：`peer.principal?.kind === "owner"` 才放行，否则 401/403），无 `peer` 时调用 `ctx.get("connection").admit(req)` 或 `requestRejection(req)` 检查；检查不通过返回 `401 {"ok":false,"error":"unauthorized"}` 或 `403 {"ok":false,"error":"forbidden"}`；宿主连接/认证能力不可用时 **fail-closed 返回 503**（`"DSH authentication unavailable"`）。
2. **本机/同源请求校验（`assertLocalRequest`，仅 `/config`、`/balance`、`/pricing`、`/usage`、`/confirmations` 五个业务路由调用）**：
   - `Host` 头必须存在，且主机名属于白名单 `{ "127.0.0.1", "localhost", "::1" }` ∪ `DSH_WEB_URL` 的主机名 ∪ `webServer.getOrigin()` 的主机名，或者属于任意 IP 字面量（`isIP(hostName) !== 0` 的 IP 主机放行）；不满足返回 403。
   - 若请求带 `Origin` 头，其 `originUrl.host` 必须与请求 `Host` 头完全一致（忽略大小写），否则 403；
   - 若带 `Sec-Fetch-Site` 头，其值只能是 `"same-origin"` 或 `"none"`，否则 403（拒绝跨站请求伪造 CSRF）；
   - 写请求（PUT）的 `Content-Type` 必须以 `application/json` 开头，否则 **415**。
3. **资源级校验与请求体限制**：JSON 请求体读取上限 `readBody` 默认 **8 MiB**（超出返回 **413** `request body too large`，JSON 解析失败返回 **400** `invalid JSON body`）。文件预览与 PDF.js 静态路由不调用 `assertLocalRequest`，但分别由不可猜测的 HMAC 签名令牌 + MIME 扩展名白名单、以及严格静态资源路径白名单 + `realpath` 防逃逸保护。所有 JSON 响应带 `Cache-Control: no-store`。

| 方法 | 路径（前缀均为 `/api/dsh-multimodal-support`） | 注册类型 / 本地校验 | 请求与成功响应 | 主要错误状态码 |
| --- | --- | --- | --- | --- |
| `GET` | `/config` | `exact`；`assertLocalRequest(false)` | 200 `{ ok: true, config: <publicView() 脱敏视图> }` | 405（非 GET/PUT 方法） |
| `PUT` | `/config` | `exact`；`assertLocalRequest(true)` | 请求体为 JSON。若 `body.section` 是非空字符串：调用 `store.save(body.section, body.config)`（内部转 `saveSections({ [section]: config })`，v2 允许的节名为 `"providers"`、`"active"`、`"behavior"`）。否则调用 `store.saveV2(body)`（接受 `{ providers?, active?, behavior? }` 补丁对象，或当仅含 `config` 包裹字段时取 `body.config`）。成功原子写盘并返回 200 `{ ok: true, config: <脱敏视图> }` | 400（空补丁、非法节名如 `Unsupported v2 config field: …`、`providers` 非数组、`active`/`behavior` 非对象、供应商草稿非法等，`error.message` 返回原因）、403、413、415；未知 5xx 返回 500 并记固定日志 `config route error` |
| `GET` / `HEAD` | `/files/<token>` | `prefix`（`/files`）；`registerPrivateRoute` 鉴权，无 `assertLocalRequest` | `token` 为 `signer.verify` 验证通过的 HMAC 令牌（验证用 `timingSafeEqual` 常量时间比较，负载 `{ p: 绝对路径 }`）；目标扩展名（小写）必须在 `FILE_MIME` 表中：图像 `.png` `.jpg` `.jpeg` `.webp` `.gif`，音频 `.mp3` `.wav` `.pcm` `.ogg` `.opus` `.flac` `.m4a` `.aac` `.webm`，视频 `.mp4` `.mov` `.m4v`。只允许普通文件（`stat().isFile()`），支持单段 `Range: bytes=…`（含后缀范围与开放区间），带 `Accept-Ranges: bytes`、`Content-Type`、`Content-Disposition: inline; filename="<清洗后的basename>"`、`X-Content-Type-Options: nosniff`、`Cache-Control: private, max-age=3600`。无 Range 返回 `200`，有合法 Range 返回 `206`（带 `Content-Range`），`HEAD` 只回头部 | 400 无；无效/伪造 token、扩展名不在白名单、文件不存在或非普通文件均统一返回 **404** `File not found.`（不泄露路径细节）；非法 Range 返回 **416**；其他非 GET/HEAD 方法 **405**；读取 IO 异常 **500** |
| `GET` | `/confirmations/<id>` | `prefix`（`/confirmations`）；`assertLocalRequest(false)` | URL 路径去掉 `API_PREFIX + "/confirmations/"` 后 `decodeURIComponent`（异常用原串）得到 `id`，查询内存 Map `confirmations.get(id)`（忽略查询串 `?...`；裸 `/confirmations` 时 `id` 为空串） ；响应：找到时 200 `{ ok: true, confirmation: <结构化确认 payload> }`；`confirmations` Map 未注入时同样安全按 404 处理 | 找不到 `id`（含已被 60 秒清理或裸前缀空 id）→ **404** `{ ok: false, error: "Confirmation not found." }`；非 GET → **405**（在 `assertLocalRequest` 之后判方法）；本地校验失败 403（`Forbidden.`）/其他 4xx（`Request rejected.`）；内部异常记 `confirmation route error` 返回 **500** `"Confirmation request failed."` |
| `GET` | `/balance`（支持查询参数 `?refresh=1`） | `exact`；`assertLocalRequest(false)` | 查询参数 `refresh === "1"` 时 `poller.refreshAll({ force: true })`，否则 `poller.refreshAll({ force: false })`（走 5 分钟 TTL）。返回 200 余额快照 JSON（结构见[账户余额轮询](#账户余额轮询)） | 403（本地校验失败，`error` 为通用 `"Forbidden."` 或 `"Request rejected."`）、405（非 GET）、500（`"Balance query failed."`，内部细节只进宿主日志不进响应） |
| `GET` | `/pricing` | `exact`；`assertLocalRequest(false)` | 200 `{ ok: true, prices: [...], units: PRICE_UNITS }`。若 `pricing` store 缺失或 `readPrices` 不可用，容错返回 `prices: []`（仍 200） | 403、405 |
| `PUT` | `/pricing` | `exact`；`assertLocalRequest(true)` | 请求体必须是 `{ prices: [...] }` 且 `prices` 为数组；调用 `pricing.writePrices(body.prices)` 校验、去重、原子落盘后返回 200 `{ ok: true, prices: <规范化后的完整数组> }` | 400（body 无 `prices` 数组时 `Invalid prices payload.`；条目字段校验失败时返回具体中文原因，不含堆栈）、403、405、413、415；`pricing` store 不可用时返回 **503** `Pricing store unavailable.` |
| `GET` | `/usage` | `exact`；`assertLocalRequest(false)` | 200 `{ ok: true, summary }`，`summary` 为 `usageSummary()` 结果（含 `currency`、`today`、`month`、`total`、`byModel`）。当 `pricing` store 或其 `usageSummary` 缺失时，返回空汇总 `EMPTY_USAGE_SUMMARY`（全部计数与费用为 0，`byModel: []`，仍 200） | 403、405 |
| `GET` / `HEAD` | `/pdfjs/<asset>` | `prefix`（`/api/dsh-multimodal-support/pdfjs`）；`registerPrivateRoute` 鉴权，无 `assertLocalRequest` | 从 `vendor/pdfjs/` 只读提供白名单静态文件（用于客户端 PDF 首页缩略图渲染，pdfjs-dist 6.3.289）：精确白名单 `pdf.min.mjs`、`pdf.worker.min.mjs`、`image_decoders/pdf.image_decoders.min.mjs`，模式白名单 `cmaps/*.bcmap`、`standard_fonts/*.pfb` 或 `*.ttf`、`wasm/*.wasm` 或 `*.js`。拒绝长度 >200、前导 `/`、反斜杠、NUL 字节、空段、`.` 或 `..` 段，并用 `realpath` 复核真实路径仍在 vendor 根目录内（防符号链接逃逸）。响应头带 `Cache-Control: private, max-age=86400, immutable` 与 `X-Content-Type-Options: nosniff` | 404（路径越界或非白名单资源）、405（非 GET/HEAD，带 `Allow: GET, HEAD` 头） |

**无单独上传路由**：输入框媒体走 DSH 原生上传通道，本插件不注册任何文件上传接口，也没有媒体暂存目录；`/files` 和 `/pdfjs` 均为只读。若 `dsh-multimodal-generation` 行被禁用，以上全部路由（含 PDF.js 静态资源）均不注册，客户端 PDF 首页缩略图自动回退为文件卡显示。

### 限制与已知边界

以下边界均由当前 2.1.0 代码实现决定，使用前请了解：

1. **后台完成通知是纯文本，不自动 `present` 也不产生工具预览卡片**：
   - 后台成功结果 `result` 是字符串（图像为 Markdown 图片签名链接 + 本地路径，音视频为本地路径 + 相对链接 + 可选时长），**不是**带 `image` / `file` attachment 的原生多模态块。聊天界面能直接把图片的 Markdown 签名链接渲染成图（或点击音视频链接打开/下载），但它不会像同步工具结果那样进入 `dshMultimodalImage` / `dshMultimodalMedia` 预览元数据。
   - 后台提交那一轮的工具调用返回 `status: "running"` 且 `presentationMeta` 为 `null`，所以该工具行展开体与轮次末尾 `GenerationTurnTail` 预览区**都不会**显示这张图的预览组件（`GenerationTurnTail` 只收集本轮工具结果块上的预览元数据，完成通知作为后续消息文本到达）。
   - 后台路径明确跳过 `presentFile`，不会向会话追加 `deliverables/presented` 交付物记录——交付物完全由完成通知消息本身承载。
   - 若模型需要在后续推理中「亲眼看到」成品，应在用户明确要求时用内置 `read_image`（图片）或本插件 `read_video` / `read_audio` 读取本地路径（后两者仍受桥接 `enableBridge` 与模型输入模态门禁约束）。
   - 图像完成文本里的签名链接使用 `webServer.getOrigin()` 拼成的绝对 URL（音视频文本里用的是相对路径 `/api/...`）。只要签名密钥 `.preview-key` 未变且端口未变链接长期有效；若 DSH Web 端口改变，图片完成文本里的旧绝对 URL 主机端口会过时，但文本中的本地文件路径始终可用。
2. **确认门禁在 `execute` 之前，但裸调握手不弹卡**：现在 `tools/pre-execute` 先用 `hasPreferences` 把不带 `preferences`（或空 `{}`）的首次调用直接放行给工具返回 `needs_questions`（不弹卡、不预检），所以正常流程里「提问偏好」发生在确认卡之前。但带非空 `preferences` 再次调用时，门禁确认卡仍早于 `execute` 内部的 settings 握手与参数/凭据预检：若此时模型尚未读过 `image_settings`（工具内返回 `needsSettings`）、或参数/凭据预检失败抛错，非免确认用户会先点一次「允许执行」才看到未提交结果，后续重试还会再弹一次确认卡。因此仍建议模型按技能第 1 步**先读 `image_settings` / `media_settings`**（或在握手后先读 settings）再带 `preferences` 正式提交。
3. **子代理与回退原生 approval 的 fail-closed 行为**：子代理（delegated caller）或 `userQuestions` 拒绝服务调用时抛 `DELEGATED_CALLER`、`NO_PROVIDER` 等错误，门禁回退返回 `{ kind: "ask" }` 交给宿主原生 approval 流程。若当前 profile 的 `approval` 策略是 `never`（例如 `danger-full-access`），原生流程会直接拒绝该次调用（不执行、不扣费），而不是绕过确认。
4. **后台任务不跨宿主进程重启存活**：后台生成任务依赖宿主内存中的 jobs 运行时，宿主进程崩溃、退出或重启会中断正在生成的上游请求。已经落盘的文件不会丢失，已写盘的用量记录保留，但中断且尚未落盘的这一次生成不会补写 `usage.json`（因为没走到成功回调）。
5. **同步回退的阻塞时间**：宿主缺少 `jobs` 服务时生成会同步阻塞当前工具调用直到完成或超时（工具 `timeoutMs` 最长 360 秒图 / 240 秒音频 / 900 秒视频），对话当前轮需等待该工具返回。
6. **`options` 的 Auto 白名单约束**：模型只能传 `settings.options` 中列出的 `options` 键（模型条目 `options` 中值为 `null` 的参数）。未在模型卡开放的 `options`（包括厂商支持但未在 `MEDIA_PRESETS` 规格中定义的新参数）无法由模型通过 `options` 传入——要么在模型卡 `options` 中配置固定值，要么把对应已支持参数设为 `null`。
7. **价目表匹配的精度与覆盖范围**：单价按 `providerId + modelId` 精确匹配（区分大小写），不支持通配符；模型为 `auto` 且未传具体 `model` 时确认卡无法匹配单价（显示 `auto_model` 提示），生成成功后记账的 `modelId` 是实际执行的具体模型 ID，若该具体模型有价目表记录，`recordUsage` 里会按具体模型估算费用（因为 `recordUsage` 传入的是 `work` 内解析后的真实 `model`——这与确认卡阶段用 `args.model`/激活模型预估略有差异：Auto 模式下确认卡阶段无法预估，但成功后账本按实际模型计价）。
8. **估算是预估，不等于上游最终账单**：图片按 `output_count` 估算（部分模型一次请求返回多张或按像素档位计费差异不展开）；视频/音频按秒只在显式传了 `options.duration` 时可估（若上游按服务端实际时长计费且与 `options.duration` 不同，账本记录的是预估值）；TTS 千字符按 `prompt` 字符数估算（含标点、按 UTF-16 长度，未扣除预设模板差异——`recordUsage` 的 `args` 是模型原始入参，不含预设模板替换后的字符数变化），也不计参考音频时长费用。实际扣费以各供应商账单为准。
9. **用量汇总的多币种与 5000 条窗口**：`usageSummary` 返回的 `currency` 固定为 `"CNY"`，统计费用时把所有条目的数值 `cost` 直接相加（不做 USD/HKD 到 CNY 的汇率换算），因此混填多币种单价时汇总数只是数值合计，建议价目表统一使用同一币种（如 CNY）。「累计」统计基于 `usage.json` 当前保留的最多 5000 条记录，超出 5000 条被淘汰的早期记录不再计入汇总；`byModel` 的 `quantity` 累加也不区分同组内是否混有不同 `unit`。设置页的「用量与费用」卡不会随时间自动定时刷新，切回该卡（重新挂载）或点「刷新」按钮才会拉最新数据。
10. **余额查询的覆盖与延迟**：余额只覆盖 Moonshot/Kimi、DeepSeek、MiniMax 三个固定官方端点，且需要凭据库或环境变量中存在 `KIMIAPI_API_KEY` / `DEEPSEEK_API_KEY` / `MINIMAX_API_KEY`（如果你生成用的 keyRef 叫别的名字，只要同名标准引用没配置，余额项也会显示「未配置密钥」——余额适配器的 `ref` 是固定常量，不读 `media.json` 里供应商自定义的 `keyRef`！）。MiniMax 普通生成用 key 通常没有管理员权限，会显示「需管理员密钥」。非强制刷新受 5 分钟 TTL 缓存影响，页面上显示的是最近一次成功轮询时点的快照余额而非分秒级实时余额；「赠送/现金/充值」等明细依赖上游返回对应字段。
11. **MiMo TTS 的参考音频与免费政策**：克隆参考音频必须能通过 HTTP(S) 被宿主访问（本地文件路径不能传给 `audio_edit` 的 `audios`），格式限 WAV / MP3；上传或公网 URL 的可用性由调用方保证。MiMo TTS 三个模型「免费」与「免确认」分别对应平台计费政策与本地默认 `skipModels` 设置：如果小米未来调整平台计费政策，或用户把模型挂到付费中转上，记得同步调整 `skipModels` 与价目表。

12. **`preferences` 只透传展示、不参与参数推导**：宿主只用 `Object.keys(preferences).length > 0` 判断是否进入正式提交流程，随后把 `preferences` 原样放进确认卡 `payload.preferences` 显示为用户选择小标签；工具执行参数（`size`、`output_count`、`tasks`、`options`、`prompt`）完全由第二次调用的参数本身决定。模型若只写了 `preferences` 而忘了把 `count`/`aspect` 写进 `output_count`/`size`，就会按 1 张默认尺寸生成——这是模型侧最容易遗漏的一点（文档与技能均强调「把回答并入参数」）。
13. **确认详情 60 秒清理与卡片回退**：`/confirmations/<id>` 的 payload 在 `uq.ask` settle（回答/超时/拒绝）**之后 60 秒**被删除（未 settle 前一直保留）。正常情况下用户点按钮时 payload 一定还在（按钮作答不依赖该 Map）；只有确认已结束很久（例如超时后超过 60 秒页面才重新渲染出该历史 pending 状态，或宿主重启导致内存 Map 丢失）客户端 GET 才拿到 404，此时卡片自动回退显示 `q.detail` 纯文本、按钮依然可点。payload 只在宿主进程内存 Map 中，不落盘。另注意 `showCost: false` 时纯文本详情省略费用行，但前端三级卡因为 `pricing` 为 `null` 会在一级网格显示琥珀色「未配置价目表」警示框（代码按 `pricingOk = Boolean(info.pricing && info.pricing.configured)` 判定）。
14. **批量部分成功算 `completed` 且批量同步不 `present`/无预览**：批量后台 job 只要至少 1 个子任务成功（`succeeded > 0`）job 状态就是 `"completed"`（全部失败才 `"failed"`，且失败 job 的 `result` 字段仍带完整逐项结果文本）。后台通知文本包含多张图的 Markdown 签名链接（聊天 Markdown 可逐张渲染），但仍没有 `image` 原生附件块、不自动 `present` 交付物，也不进入工具行 `presentationMeta` 预览；同步回退的批量对象返回 `{ items, total, succeeded }`（全失败也不作为工具错误抛出），其 `presentationMeta` 恒为 `null`、图像同步批量的 `render` 只输出文本块不附 `image` 块。批量各任务若在 `tasks` 项内各自指定了不同 `model`（Auto 模式下允许传目录内不同模型），计费估算确认卡只按门禁解析的外层 `modelId` 匹配一条单价汇总，而实际记账按每个子任务各自真实 `modelId` 的单价估算。
15. **数量与用量口径**：`normalizeBatchArgs` 不再限制 `tasks`/`output_count` 上限（任意正整数；`tasks` 至少 1 个），`taskListOf` 也不再夹紧展示数量。每次工具调用是一次独立申请，单独弹确认卡；所有任务放进同一次申请。用量只记实际成功生成的任务（失败/取消/未提交不计），任务项内的 `output_count` 等字段会被剥离，避免单项放大份数或多报用量。音视频单任务 `concludeTurn` 仍以显式 `args.output_count === 1` 触发（省略默认 1 不触发）。

### 常见错误与排查

| 报错 / 现象 | 触发原因（代码位置） | 解决办法 |
| --- | --- | --- |
| 调工具返回 `status: "needs_questions"` 而不是图片/任务 ID | 正常握手行为：未传 `preferences` 或传了 `{}` 空对象（`hasPreferences` 为 false） | 按 `rules.questions` 用一次 `ask_user_question` 提问（或用户已明确时直接整理偏好），带上非空 `preferences`（如 `{ skipped: true }` 或具体答案对象）连同实际参数重新调用同一工具 |
| `Media settings mismatch (not submitted): Unsupported option: <key>` | 模型传的 `options.<key>` 不在 `media_settings` 返回的 `settings.options` 中（例如模型卡把该参数固定了、或 `options` 为空 `{}` 未设 `null` Auto 键） | 先调 `media_settings` 查 `settings.options` 只传列出的键；或按 MiMo 一节把需要的参数在模型卡 `options` 里设为 `null`（Auto）或配置固定值（固定后不要再传该键） |
| `tasks 必须是由至少 1 个任务对象组成的数组（数量不限）` / `output_count 必须是大于等于 1 的整数（默认 1，数量不限）` | `tasks` 为空或含非对象元素；`output_count` 写成 0 / 负数 / 非整数 | 修正参数；数量不设上限，所有任务放进同一次申请，由确认卡一次确认 |
| `该模型不支持图生图` / 编辑缺参考图/音频/视频素材报错 | 预检（`pickImage` 或 `checkMediaRefs`）发现编辑模型 `canEdit` 为 false，或某个单任务/`tasks` 项缺参考素材 | 换支持编辑的模型或改用 `*_generate`；`image_edit` 每项给 1–16 张参考图，`audio_edit` 给 HTTP(S) `audios`，`video_edit` 给 `images` 或 `videos`。整批任务里只要有一项缺参考，整批都不会提交 |
| 预检报缺少 API Key（如 MiMo `Add an API key...`） | 凭据引用解析不到密钥且 `auth.mode !== "none"`（生成器预设 `keyRequired: false` 也会因 `optionalKey` 未开启而要求 key） | 在设置页供应商卡密码框填入 Key 存入凭据库，或在 `credentials.keyRef` 指定凭据库/环境变量引用（如 `MIMO_API_KEY`）；确为免密本地端点才设 `auth: { mode: "none" }` |
| MiMo 克隆报 `仅支持 WAV 或 MP3` / `需要 1 段参考音频` / `请提供 HTTP(S) URL` | 参考音频格式非 WAV/MP3、传了 0 段或多段、或传了本地文件路径给 `audio_edit` | 用 `ffmpeg` 把参考音频转为 24 kHz 单声道 WAV/MP3 并放到可访问的 HTTP(S) URL，`audios` 只传 1 个 URL |
| 确认卡变成纯文本参数块（未显示三级网格） | `/confirmations/<id>` 请求失败或 404（确认已结束超过 60 秒被清理，或宿主模块未重启加载新路由） | 这是设计好的安全回退：核对展示的 `q.detail` 文本参数后仍可点「允许执行」或「拒绝」。若所有新生成确认都加载不出三级卡，确认宿主进程已重启并刷新浏览器页面加载新 `client.js` |
| 点击允许后没有生成，工具结果返回 `needsSettings` 或 `image_settings_mismatch` | 带 `preferences` 后虽然过了确认卡，但工具内部 settings 记忆未读/配置被改动/模型或 provider 与选择器不一致 | 按返回的 `settings`（全量或 `changes` 增量）更新上下文，保持 `preferences` 在下一步重调；若是模型/提供商固定冲突，去掉模型自己传的冲突 `model` / `provider` 参数，改让用户在设置选择器里切换 |

## 交互界面（定稿 v3，已实现）

以下 UI 已全部落地。客户端入口为 `client.js`（外层插件对象 `inject: ["slots", "locale", "configForms"]`，`package.json` 的 `dsh.client` 声明了 web 平台、立即加载以及 locale / conversation / settings / plugin-manager / settings-general 五个客户端服务注入）。客户端只接管自己的入口槽位，**不覆盖内置 `read_image` 或内核拥有的其他工具视图**。桥接预览偏好通过 `ctx.configForms.get("dsh-multimodal")` 实时读取（`bridgePrefsRef`），所以 `mediaPreview` / `mediaAutoplay` 保存后客户端立即生效。

- **输入框（composer）**：
  - **生成模型选择器**：注册在 `conversation.input.right` 槽位（组件 `GenerationSeatGroup`，id `"mo-anything-model-seat"`，`order: 10`、`priority: -10`）。输入框右侧原生样式入口「生成模型」，点击弹出面板，竖排「图像生成 / 音频生成 / 视频生成」三个选择器（每行显示当前模型或 Auto，未配置显示提示点），点选进入该类模型菜单（可搜索、切换 Auto / 固定模型、跳模型管理）。主会话与子代理会话渲染一致。输入框收窄时与原生语言模型选择器同步收缩：消费输入框设置的 `--dsh-composer-model-text-display` / `--dsh-composer-model-icon-display` 变量，隐藏文字与摘要、只保留生成图标与箭头。
  - **原生上传与附件卡**：接管 `conversation.input.attachments` 槽位（`ComposerMediaAttachments`，`priority: -10`；官方默认 `priority: 0`，升序渲染时本插件行渲染并可在 dispose 时恢复官方视图）。`+` 菜单是唯一上传入口，文件选择器为全文件（`accept="*/*"`，清除子代理输入的 `disabled`）。附件卡显示图片缩略图、视频首帧（失败回退文件卡）、音频波形（解码失败用简化波形占位）、PDF 首页缩略图（本地 vendored PDF.js 懒加载，未就绪显示 PDF 占位）及文件名、大小、进度与重试/移除。主会话内键入/粘贴本地路径自动转真附件卡；旧 `▷` 按钮已删除。
- **三级生成确认卡槽位**：客户端在 `conversation.composer` 注册 `priority: -20` 的 `GenerationConfirmCard`（位于输入框交互区链），只拦截本插件 `confirm-generation*` + `intent.kind === "approval"` 的待回答交互；其他用户提问与官方审批弹窗不受影响（完整三级结构与回退见[前端三级确认卡](#前端三级确认卡generationconfirmcard-与-conversationcomposer-槽位)）。
- **14 个原生风格工具调用行**（全部通过 `tool.call.toolview` 槽位注册，支持展开/折叠）：

| 分组 | 工具 key | 折叠摘要 | 展开体内容 |
| --- | --- | --- | --- |
| 媒体读取（6 个，`TOOLVIEW_NS` 命名空间） | `read_video`、`read_audio`、`read_pdf`、`load_media`、`view_video`、`listen_audio` | 文件路径 / 文件名摘要 | 原始输出 + 媒体预览（视频帧表/播放器、音频波形/播放器、PDF 首页/侧栏；预览加载失败回退带路径的文件卡，不白屏） |
| 生成 / 设置（8 个，`GEN_NS` 命名空间，组件 `GenerateToolRow`） | `image_generate`、`image_edit`、`audio_generate`、`audio_edit`、`video_generate`、`video_edit`、`image_settings`、`media_settings` | 提示词前 40 字 + 模型名（运行中带微光动画；出错时显示错误首行） | 见下方细则 |

  - **生成工具行展开细则**：`needsSettings` 结果渲染一张提示卡与「**去模型设置**」按钮（`data-gen-go-model-settings`，自动把生成 store 的 `activeKind` 切到对应类型后跳转到对应设置 section，图片/音视频落到各自分组或总生成设置）。当结果带 `presentationMeta`（`dshMultimodalImage` 或 `dshMultimodalMedia`）且成功时显示图片 `<img>`、视频 `<video controls>`（`autoplay` 取 `mediaAutoplay`）或音频 `<audio controls>`（不自动播放）预览；同时展示原始输出文本块。`status: "running"` 的后台提交结果没有 `presentationMeta`，因此展开体只显示「已提交后台生成任务（jobId…）」文本。设置类工具（`image_settings` / `media_settings`）不显示生成预览，展示返回的设置 JSON 文本。
  - **轮次末尾生成结果预览（`conversation.chat.turnTail`）**：组件 `GenerationTurnTail`（id `"mo-anything-media-previews"`，`order: -10`、`priority: -10`）收集本轮工具调用结果块中的 `dshMultimodalImage` / `dshMultimodalMedia` 预览并按 URL 去重渲染图片/视频/音频预览。它受 `mediaPreview`（默认 `true`）开关显式控制（`mediaPreview: false` 时整个轮次末尾预览区不渲染）；`mediaAutoplay`（默认 `false`）传给视频预览的 `autoPlay`。当 `proactiveRead` 未开启时底部还提供「附加到输入框」操作（把预览文件经 `conversation.createDrafts` → `inputActions.addAttachments` 添加为原生草稿附件；失败回退把本地路径/URL 追加到输入框草稿文本）。**后台完成通知**是独立的文本/Markdown 消息，不属于带预览元数据的工具结果块，因此直接以聊天 Markdown 形式呈现（图片显示 Markdown 图，音视频显示路径和链接），不进入这个轮次末尾预览区。

- **侧栏「生成」设置页（`GenerationSettingsPage`）**：页标题「媒体生成」，副标题说明管理图像、音频与视频生成的供应商、模型与偏好；左上「← 模型设置」返回原生「模型」页。顶部「模型 | 设置」双选项卡（`role="tablist"`，`data-gen-tab="models"` / `"settings"`）。类型选择 `activeKind` 记忆在浏览器 `localStorage`（键 `dsh-multimodal-support:gen-kind`）。所有配置改动经 `PUT /api/dsh-multimodal-support/config`（客户端 `genStore` 乐观更新 UI，请求失败回滚到旧快照并 toast 报错；成功以后端返回的 `publicView` 刷新视图）。

  **「模型」选项卡（默认，`data-tab-panel="models"`，`GenerationSettingsBody`）**按顺序包含：

  1. **类型分段条（`kindSeg`）**：「图像 / 音频 / 视频」分段按钮（`data-kind-segment="image|audio|video"`），切换当前编辑的媒体类型。
  2. **当前模型行卡（`CurrentModelBlock`，`data-gen-block="current-model"`）**：顶部显示「当前模型」标题、健康状态点（`data-gen-health`，就绪绿点/未就绪提示）与 **Auto / 固定** 分段按钮；下方并排「供应商」下拉与（非 Auto 时）「模型」下拉，Auto 模式下显示一行模型池说明提示。切换后立即写入 `active.<kind>`。
  3. **供应商管理（`ProviderManagerBlock`，`data-gen-block="providers"`）**：每张供应商卡是原生风格 `rowCard`（`ProviderCard`，`data-provider-card="<id>"`）：
     - **卡片头部行**：显示供应商名称、`id` 路由标签、模型总数标签、各类型分布标签（如「图像2/音频1」，只列非零类型）；右侧**凭证状态点**（`data-key-dot="configured"` 绿点，或 `"missing"` 红点加「未配置密钥」红字——注意此处只表示密钥是否配置，不代表上游连通性测试通过）。非编辑状态显示「编辑」「删除」按钮，点删除弹出原地确认条（`data-provider-delete-confirm`，需再点「确认删除」才真正删除，防止误删）。
     - **原地编辑器（`ProviderForm`，点「编辑」展开或点「+ 添加供应商」新增）**：包含供应商 ID 输入框（新增时可填，正则 `/^[A-Za-z0-9._-]+$/` 且不可与同类型已有 id 重复；编辑已有供应商时只读禁用）、显示名称、API Key 密码框（`type="password"`、`autocomplete="new-password"`、**只写不回显**，已配置时占位提示已配置，下方同步显示凭证点状态）、协议为 `tencent-tts` 时额外显示 `secretId` 输入框、默认请求头 `defaultHeaders` 键值对编辑器（可增删行）。底部左侧「删除」、右侧「取消」与「应用」（保存时若填了新 Key 则连同自动生成的 `keyRef`/`apiKeyEnv` 一起提交；新增第一个供应商或当前无激活供应商时自动把它设为该类型的激活供应商）。**注意 `ProviderForm` 只编辑身份、名称、密钥与默认头，不在此表单里改协议或 baseUrl**——协议与请求地址在模型行的「单独设置格式」里按模型覆盖。
     - **卡内模型列表（`mmgen-nat-cardModels`）**：供应商卡下方固定列出属于当前类型（`kind`）的模型行（`ModelCard`），每行可点击展开各自的 `ModelCardForm` 单独设置（同一时间展开一个模型行；底部有「+ 新增模型」按钮打开空白 `ModelCardForm`）。模型表单包含：模型 ID（非空必填）、显示名称、提示词预设下拉（从预设库选 `promptPresetId`）与模型级提示词优化开关、「**单独设置格式**」（`customFormat`）开关——默认显示「继承供应商格式」摘要（继承的 adapter 与 host），开启后可修改协议 Adapter 下拉（候选为该类型常用列表加上当前值：图像如 `openai-images`、`google-gemini`、`recraft` 等，音频如 `minimax-speech`、`elevenlabs`、`openai-compatible-speech` 等，视频如 `minimax-video`、`openai-videos` 等及 `custom`）、请求 URL（校验必须是合法 `http(s)://` 地址）与请求头键值编辑器；下方是「模型参数」分组（按类型与 adapter 动态出字段：图像有尺寸模式/尺寸/质量/输出数量/参考图上限/编辑强度，Gemini 加宽高比，a1111/ComfyUI/custom 加 steps/CFG；音频有 `audioType`、音色、情绪、语速、音量、歌词、时长，elevenlabs 加稳定性；视频有时长、分辨率、比例、首帧模式、参考视频开关，部分协议加生成音效）以及「**其他协议参数（JSON 合并）**」文本框（保存时解析为 JSON 对象并合并进 `options`——上文 MiMo 的 `"style": null` Auto 设置就可在这里填，非法 JSON 会提示且不保存）。保存后若改的是当前激活模型 ID 会同步更新 `active`；编辑表单底部也有删除该模型按钮。
  4. **「+ 添加供应商」按钮**（`data-add-provider="1"`）：在列表上方展开一个空白 `ProviderForm`（`isNew: true`），保存成功后自动关闭新增卡并选中该新供应商；添加时未填激活供应商会自动补为当前类型激活项。

  **「设置」选项卡（`data-tab-panel="settings"`）**：顶部同样先显示一行当前类型分段（提示当前作用于哪个 `kind` 的类型分段条），随后**严格按以下顺序**排列六张分组卡（`data-gen-settings-group` 属性可作为定位依据）：

| 顺序 | 卡片标题 | `data-gen-settings-group` | 内容与作用范围 |
| --- | --- | --- | --- |
| 1 | 提示词 | `prompt` | 提示词优化开关（`PromptOptBlock`）+ 可折叠预设库（`PresetLibraryBlock`）。图像侧写 `behavior.imageDefaults.promptOptimization`；音视频侧写模型条目的 `promptOptimization`（若当前为 Auto 则批量应用到该供应商全部模型，`applyModelOptionsOverride`）。预设库为 `NatFold` 折叠面板（默认展开，标题右侧显示条数徽标），每条预设可编辑名称、`content` 文本（显示是否含 `{prompt}` 槽位的徽标）与删除；底部「+ 添加预设」和「保存预设」（名称和内容均非空才能保存；保存时若删除了当前选中的预设会清空对应 `promptPresetId`）。作用范围按当前类型 `kind` 区分预设数组 |
| 2 | 生成行为 | `behavior` | 两个开关：「输出上限」（`outputLimit`，按当前类型写 `behavior.outputLimits[kind]`，并同步 `outputLimit`）与「自动附加到上下文（`proactiveRead`）」（**全局开关**，写 `behavior.proactiveRead`，不随类型分段变化） |
| 3 | 确认与询问 | `confirmation` | 超时下拉（30/60/120/300/600 秒或不超时）、四个开关（显示费用、完整提示词、参考素材文件名、拒绝后提示选项卡）、`skipModels` 免确认输入框与保存按钮。详见[`behavior.confirmation` 设置](#behaviorconfirmation-设置) |
| 4 | 账户余额 | `balance` | 余额列表、60 秒自动轮询与「刷新」强制查询按钮、底部说明脚注。详见[账户余额轮询](#账户余额轮询) |
| 5 | 价目表 | `pricing` | 空态提示、添加/编辑/删除单价、整表 PUT 保存。详见[价目表计价与用量账本](#价目表计价与用量账本) |
| 6 | 用量与费用 | `usage` | 今日/本月/累计费用与次数三格统计、按模型分组列表、「刷新」按钮。详见[价目表计价与用量账本](#价目表计价与用量账本) |

  - 上述后四张卡（确认与询问、账户余额、价目表、用量与费用）的数据都是全局或独立存储，不随顶部的「图像 / 音频 / 视频」分段切换而变化；分段主要影响「提示词」和「生成行为」两张卡作用的媒体类型。
- **实现归属**：14 个工具行中，6 个读取行由桥接逻辑注册（代码位置在 `client.js` 前半段），8 个生成/设置行、生成设置 section 与轮次末尾预览在 `client.js` 的生成模块挂载函数中统一注册（均用 `ctx.effect` 包裹，插件卸载时自动释放）。工具行的 `presentationMeta` 由宿主工具输出对象在结果产生时计算，签名 URL 指向本地 `/files` 私有路由，浏览器携带同源凭据读取。

## 设置项参考

### 桥接组件 `dsh-multimodal` 的 18 项设置（16 项桥接 + 2 项预览）

全部由 `config.js` 的 `MultimodalConfig` 声明（schema 校验 + `.volatile()`）。表单在组合包详情页「桥接设置 (dsh-multimodal)」与组件行「配置」卡中展示：

| 配置键 | 默认值 | 类型 / 范围 | 说明 |
| --- | --- | --- | --- |
| `enableBridge` | `true` | boolean | 媒体桥总开关（关闭时桥接不改写请求，6 个媒体读取工具也拒绝调用） |
| `autoScanUserPaths` | `true` | boolean | 是否扫描用户消息文本中的本地媒体路径（音频、视频、PDF，含子代理的 `@"路径"` 提及）并在请求边界内联 |
| `attachUserAttachments` | `true` | boolean | 是否把用户消息里的 DSH 上传附件句柄（`[File ... sha256:...]`）转换校验后作为原生媒体附加 |
| `attachToolResults` | `true` | boolean | 是否把 `read_video` / `read_audio` / `read_pdf` / `load_media`（及 `view_video` / `listen_audio`）工具结果转换成原生媒体块附加到下一次请求 |
| `injectGuidance` | `true` | boolean | 转换请求时是否在系统提示中追加原生感知提示（告知模型下方附加了原生音视频/文档输入） |
| `includeHistory` | `true` | boolean | 是否包含历史用户轮次的媒体；关闭后只处理最新用户轮次和当前工具结果，减少重复上传字节 |
| `targetHosts` | `["opencode.ai", "api.kimi.com", "api.xiaomimimo.com", "api.minimax.cn"]` | string[] | 允许接收媒体字节的 HTTPS 域名列表（仅匹配 HTTPS；**把自定义域名加入即授权向其发送本地媒体**） |
| `maxVideoSizeMiB` | `0`（默认不限） | number，0–4096 MiB | 单个视频最大体积 MiB；默认不限，仅当时长超过上限才拒绝。显式设有限值后，超限视频会在上传前自动压缩到上限内 |
| `maxAudioSizeMiB` | `0`（默认不限） | number，0–1024 MiB | 单个音频最大体积 MiB（`0` = 不限，默认） |
| `maxPdfSizeMiB` | `0`（默认不限） | number，0–1024 MiB | 单个 PDF 最大体积 MiB（`0` = 不限，默认） |
| `maxVideoDurationSeconds` | `600` | number，0–86400 秒 | 单个视频最大时长秒数（`0` = 不限时长） |
| `maxAudioDurationSeconds` | `1800` | number，0–86400 秒 | 单个音频最大时长秒数（`0` = 不限时长） |
| `allowUnknownDuration` | `false` | boolean | 在设置了时长上限（>0）时，是否仍允许解析不出时长的音视频文件被内联（false 则拦截） |
| `maxTotalMediaSizeMiB` | `0`（默认不限） | number，0–1024 MiB | 单次请求内联媒体**原始字节总预算** MiB（超出预算的后续媒体跳过，`0` = 不限，默认） |
| `modelOverrides` | `[]` | string[]（表单每行一条） | 逐模型模态覆盖：`<模型>: video,pdf` 或 `<provider>/<模型>: audio`，在 DSH 已声明模态之上 OR 并集追加；保存校验非法/重复目标；`disabledModels` 仍优先。详见[`modelOverrides` 写法](#modeloverrides-写法) |
| `disabledModels` | `[]` | string[]（表单逗号分隔） | 强制排除桥接与媒体读取工具的模型 ID（或 `provider/model`），不区分大小写，优先级最高 |
| `mediaPreview` | `true` | boolean | 客户端展示偏好：控制轮次末尾生成结果预览区（`GenerationTurnTail`）是否显示媒体预览，并作为预览开关注入媒体/生成工具行（预览加载失败回退文件卡，不影响请求桥接与工具准入） |
| `mediaAutoplay` | `false` | boolean | 客户端展示偏好：控制生成媒体预览出现时是否自动播放（传给 `<video>` 预览的 `autoPlay`，默认关闭） |

- **生效与持久化**：18 项全部 `.volatile()`，保存即生效并持久化到 profile 补丁文件；16 项宿主字段由桥接与媒体工具共同读取，`mediaPreview` / `mediaAutoplay` 只影响浏览器端展示，不改变任何出网数据。
- **默认只限制时长、不限制大小**：`maxVideoSizeMiB` / `maxAudioSizeMiB` / `maxPdfSizeMiB` / `maxTotalMediaSizeMiB` 默认均为 `0`（不限），默认只保留 `maxVideoDurationSeconds=600` / `maxAudioDurationSeconds=1800` 时长上限。大视频（如 69MB/207MB 手机 4K 视频）在时长内会直接原生上传并由桥接内联，不再只给模型文件元数据（当前个人 profile 已把 `maxVideoSizeMiB` 设为 `50`，超限视频会先自动压缩到 50MiB 内再上传）。当媒体因格式不支持、体积超限、时长超限、总体积预算不足或附件校验失败而未被内联时，桥接会向模型追加失败原因并附上该类型的调用标准（文件格式/最大时长/单文件最大体积/单次请求总预算）；媒体工具调用失败的错误消息也附带同样的标准。
- **显式大小上限下的自动压缩**：如果手动把大小上限设为有限值，超过上限的视频会在原生上传前通过本机 `ffmpeg` 自动压缩到上限内（1080p H.264/AAC MP4，按目标大小与时长计算码率），再走原生上传；输入框显示「正在压缩视频…」。
- **媒体体积上限同时作用于工具**：`maxVideoSizeMiB` 等限制不仅在后台路径扫描/附件转换时生效，`read_video` 等工具读取本地文件时也按 `maxBytesFor` 检查；时长与 `allowUnknownDuration` 同样在工具读取阶段就裁决。

### 会话头组件 `dsh-opencode-session-header` 的 6 项设置（`rules` + 5 个兼容旧字段）

由 `config.js` 的 `SessionHeaderConfig` 声明（全部 `.volatile()`），实现在 `session.js`（监听 `llm-pi-ai/request-headers`，并通过 `llm` / Cordis loader 查询路由声明的 pi-ai API 协议以解析 `protocols` 匹配）。

| 配置键 | 默认值 | 说明 |
| --- | --- | --- |
| `rules` | `[]`（为空则走旧字段） | 有序请求头规则数组（表单为多行文本，每行一条紧凑字符串）；非空时这些规则**整体替代**下面 5 个旧字段中的匹配规则（`prefix` 仍作为 `{prefix}` 占位符值；`traceFile` 仍独立用于调试日志） |
| `providers` | `["opencode-go", "opencode-go-responses", "opencode-go-messages", "opencode-go-google"]` | 旧默认规则：接收每会话请求头的路由/provider 名列表 |
| `matchHost` | `"opencode.ai/inference/go"` | 旧默认规则：`baseURL` 包含该子串时也命中（设为空字符串 `""` 关闭主机子串匹配） |
| `header` | `"x-opencode-session"` | 旧默认规则：写入的请求头名称 |
| `prefix` | `"ses_dsh_"` | 会话 ID 清洗后的前缀；旧规则的值与显式规则里的 `{prefix}` 占位符都展开为它 |
| `traceFile` | `""`（关闭） | 可选本地 JSON Lines 调试日志文件路径；开启后每有一个**最终实际写入**的请求头就追加一行 JSON，未命中不写 |

#### 规则语法

每个非空行是一条紧凑规则（建议直接在表单的 `rules` 文本域一行写一条）：

```text
providers=opencode-go,opencode-go-responses;host=opencode.ai;protocols=openai-chat;header=X-Session;value={prefix}{sessionId}
```

- **键与别名**：键名不区分大小写。支持 `providers`（别名 `provider`）、`host`（别名 `matchHost`）、`protocols`（别名 `protocol`）、`header`、`value` 五种键；多个字段用英文分号 `;` 分隔。`header` 和 `value` 必填。
- **严格校验（保存时拒绝，运行时忽略非法规则行）**：未知键、重复键、空值（如 `host=`）、非法 HTTP 请求头名、未知协议词、模板里的未知占位符都会在保存校验时抛错拒绝保存。
- **同一条规则内的条件取 AND**：一条规则里写了 `providers`、`host`、`protocols` 中的哪几项，请求就必须**同时满足**这几项；没写的键不限制。只写 `header` 与 `value` 的规则匹配所有携带 `sessionId` 的请求。
- **匹配方式细节**：`providers` 与 `protocols` 是英文逗号分隔列表（任一元素命中即算该条件命中，不区分大小写）；`host` 是对请求 `baseURL` 的子串包含匹配（对应旧字段 `matchHost`）。协议解析优先级：请求自带协议字段 → 当前路由声明的 API 类型 → 从无歧义的 `baseURL` 特征推断（`resolvePiAiProtocol`）。
- **协议词表**：`openai-chat`（别名 `openai-completions`）、`openai-responses`、`anthropic-messages`、`google-generative-ai`。
- **`value` 模板占位符**：支持 `{sessionId}`、`{prefix}`（取 `prefix` 配置值）、`{provider}`、`{model}` 四种；其他 `{...}` 未知占位符会被拒绝。其中 `{sessionId}` 的清洗规则是：去掉开头的 `session-`，再把 `[A-Za-z0-9_-]` 之外的字符全部替换为 `_`；`{provider}` 与 `{model}` 中的控制字符替换为 `_`。
- **多规则合并与覆盖**：多条规则同时命中时**全部生效**；若多条命中规则写入同一个请求头名（不区分大小写），**排后面的规则覆盖前面的**（last writer wins）。规则只对携带非空 `sessionId` 的请求生效（无会话 ID 的标题生成等辅助请求不注入）。 **旧字段兼容（`rules` 为空或只有空行时）**：按原有语义执行——`providers` 命中（OR）`baseURL` 包含 `matchHost` 子串，写入头 `header`，值为 `prefix + 清洗后的 sessionId`（等价于 `{prefix}{sessionId}`）。一旦 `rules` 里写了任意一条合法非空规则，5 个旧匹配字段（`providers` / `matchHost` / `header`）就整体不再参与匹配（`prefix` 作为 `{prefix}` 值仍可用）。若已存储的 `rules` 数组非空但**全部条目都非法**（例如绕过表单直接手改配置写坏），按**失败关闭**处理：不发送规则头，也不会悄悄回退到旧字段默认规则去发请求。
- **`traceFile` 调试日志**：默认关闭（空串）。开启后只对最终真正写入的请求头各追加一行 JSON Lines：`{ "provider": ..., "model": ..., "baseURL": ..., "header": ..., "value": ... }`；未命中规则的请求完全不记录。日志里可能有会话标识、供应商与模型名，但**绝不包含提示词内容或 API 密钥**；本插件的桥接也不会去改写 `traceFile` 以外的任何文件。

建议在 OpenCode Go 的路由配置里同时保留一个静态兜底头（供没有 `sessionId` 的标题生成等辅助请求使用，避免上游报缺 session 头）：

```yaml
headers:
  x-opencode-session: ses_dsh_static_fallback
```

### 生成组件的配置项与 `behavior` 参考

- **行配置（`generation.js` 的可选 `config`）**：`dsh-multimodal-generation` 行没有 `configForms` 表单 schema，但支持通过行配置（或嵌套在旧版 `generation` 子对象中的写法，由 `resolveGenerationOptions` 兼容）传入运行参数：`directory`（覆盖插件数据目录，优先级高于环境变量 `DSH_MULTIMODAL_SUPPORT_HOME`）、`moDirectory`（覆盖 mo 导入源根目录），以及高级/测试依赖注入项 `store`、`settingsMemory`、`authorizeOutput`、`signer`、`pricing` 等。常规使用无需在行配置里写这些字段，直接管理 `media.json` 即可。
- **`media.json` 顶层三键**：`providers`（供应商与模型目录）、`active`（三类各自的 `{ providerId, modelId }` 当前选择，模型 ID 为 `"auto"` 时表示 Model Auto）、`behavior`（生成行为）。`saveSections` 只接受这三个顶层补丁键（忽略 `version`），传其他顶层键（例如 v1 的 `image`/`audio`/`video` 键直接 PUT）会返回 400 `Unsupported v2 config field: ...`——旧前端或脚本如需按 v1 视图 `putSection("image", ...)`，客户端 `genStore` 会先通过 `buildV2PutBody` 把视图转换回 v2 的 `{ providers, active, behavior }` 再 PUT（这是 `client.js` 自动完成的兼容转换）。
- **`behavior` 字段速查**（默认值见[配置存储与一次性导入](#配置存储与一次性导入)中的 v2 骨架）：

| `behavior` 子键 | 默认值 | 说明 |
| --- | --- | --- |
| `outputLimit` | `true` | 输出数量授权总开关（默认）；PATCH 时若只传 `outputLimit` 会同步覆盖 `outputLimits` 的三类值 |
| `outputLimits` | `{ image: true, audio: true, video: true }` | 按媒体类型细分的输出数量授权开关；`outputLimitForKind` 优先读 `outputLimits[kind]`（布尔值），缺省回退 `outputLimit` |
| `proactiveRead` | `false` | 全局「自动附加到上下文」开关：成功生成后尝试把产物保存进 DSH 附件库并在同步结果中附带 `image` / `file` 附件块（后台完成通知为文本，不附块） |
| `promptPresets` | `{ image: [], audio: [], video: [] }` | 三类提示词预设库 `{ id, name, content }`（客户端无库数据时填充内置示例模板） |
| `imageDefaults` | `quality: "high"`、`auto: true`、`width: 1024`、`height: 1024`、`promptOptimization: true` 等 | 图像默认尺寸/质量/提示词优化参数；模型条目可通过 `modelOptions`（`options.quality`、`options.size`、`promptPresetId`、`promptOptimization`）做逐模型覆盖（`defaultsForModel`） |
| `confirmation` | 见下方链接 | 2.1.0 新增确认卡与免确认配置对象；完整 6 字段表见[`behavior.confirmation` 设置](#behaviorconfirmation-设置) |

## 可选内核补丁（`kernel-patch/`，源码备选，默认不装、不自动应用）

> **可选、显式启用、默认关闭。插件绝不会自动应用它，也绝不会自行修改 DSH 内核文件或 `app.asar`。**

`kernel-patch/` 仅作为仓库内（也包含在 npm tarball 中）的**源码备选**提供：包含脚本 `kernel-patch/apply.mjs`、4 个文件的 unified diff（`kernel-patch/files/`）与记录 sha256 的 `manifest.json`，用于把媒体读取工具接入 DSH 客户端内核的 `TOOL_VARIANTS` 原生 `read` 行变体与 `TOOL_TITLE_KEYS` 专属本地化标题（读取视频、读取音频、读取 PDF、读取媒体）。

**它不是插件正常工作的前提**：插件自带的 `client.js` 渲染器已经提供了原生风格的工具调用行、标题与展开媒体预览。只有当你明确想让这些工具走内核 `read` 变体（浏览图标 + `TOOL_TITLE_KEYS` 标题映射）时，才自行决定是否运行该脚本。

- **映射关系**：`read_video` 与 `view_video` → 标题键 `tool.title.readVideo`（中文「读取视频」/ 英文 `Read video`）；`read_audio` 与 `listen_audio` → `tool.title.readAudio`（「读取音频」/ `Read audio`）；`read_pdf` → `tool.title.readPdf`（「读取 PDF」/ `Read PDF`）；`load_media` → `tool.title.readMedia`（「读取媒体」/ `Read media`）。`read` 属于内核文件路径变体族，副标题优先读取参数 `file_path`（因此别名 `view_video`/`listen_audio` 参数名是 `path`，标题正常但副标题回退普通摘要）。
- **维护成本与风险**：
  - 内核补丁修改的是本机 DSH 安装目录下的 `app.asar`（共 **4 个文件**：`dsh-client-ui-tool` 的 `lib/client.js` 与 `src/client/tool/models/tool-call-model.ts`，`dsh-client-ui-conversation` 的 `lib/client.js` 与 `src/client/locales.ts`，补齐 `zh` 之外的 `en`、`ja`、`es`、`fr`、`de`、`ru`、`pt` 共 **8 种语言** 32 条文案）。`locales.ts` 内联在 `conversation` 命名空间里，不在 `locale/*.json`。
  - **每次升级 DSH 都会覆盖 `app.asar`，升级后需要重新打补丁。** 脚本面向 DSH **`0.3.0-rc.4`**（对应客户端包版本），锚点匹配次数不符合预期时会安全报错退出而不盲改；要求本机 Electron fuse `EmbeddedAsarIntegrityValidation` 为 `Disabled`（官方发行默认配置），未来若开启该校验需重新评估。不想承担维护成本就不要运行——默认安装完全不需要它。

如果你决定运行（使用**系统 Node.js ≥ 18**，不要在 Electron 进程内执行）：

```sh
# 0) 只读演练：完整构建与校验，但不写入 app.asar
node kernel-patch/apply.mjs --check --asar-lib <path-to-@electron/asar/lib/asar.js>
# 1) 正式应用：先备份 app.asar 并校验备份 hash，再重建、校验全部归档条目、语法检查、写入并复核
node kernel-patch/apply.mjs --asar-lib <path-to-@electron/asar/lib/asar.js>
# 2) 回滚（从备份目录恢复）
node kernel-patch/apply.mjs --rollback ~/.dsh/backups/tool-read-titles-<timestamp>
```

- **`@electron/asar` 解析顺序**：`--asar-lib <路径>`（可传包目录或 `lib/asar.js` 路径）或环境变量 `DSH_ASAR_LIB` → 本仓库本地已安装的副本 → 系统临时目录下 `dsh-asar-tool` 已有的副本。若本机没有，可在任意临时目录用 `npm install --prefix <dir> @electron/asar` 安装后把 `--asar-lib` 指向 `<dir>/node_modules/@electron/asar/lib/asar.js`。默认 `app.asar` 路径按平台查找（Windows 为 `%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app.asar` 等），也可用 `--asar "<DSH resources>/app.asar"`（或环境变量 `DSH_APP_ASAR`）指定，`--backup-root <目录>` 指定备份根目录。
- **备份、幂等与最小差异校验**：写入前创建 `<backupRoot>/tool-read-titles-<ISO时间戳>/`（默认 `~/.dsh/backups/`），内含完整原始 `app.asar` 备份（`app.asar.before-tool-read-titles`，写后立即复核 sha256）、4 个被改文件原始副本与 `backup-meta.json`。已完整打补丁时重复运行幂等返回 `alreadyApplied: true` 不写盘；检测到「半补丁」状态则报错要求先回滚。重建时保留所有条目的 `unpacked` / `executable` 标志与顺序（不动 `app.asar.unpacked`），对比除目标 4 文件外其余全部条目（脚本记录基线约 23,208 个条目）的 size、`unpacked` 与 integrity hash 完全一致，并对两个运行时 `lib/client.js` 跑 `node --check`。
- **原子替换与运行中回退**：优先同目录临时文件 `rename` 原子替换；若 Windows 上运行中的 Electron 锁住 `app.asar` 导致 rename 失败，脚本清理临时文件后回退为原位覆写并立即复核 sha256（不一致自动恢复备份）。因此打完补丁后**应尽快完全重启 DSH**，避免旧进程在重启前按旧偏移表懒加载到错位字节。
- **打完补丁后必须完全退出 DeepSeek Harness（包括托盘/后台进程，不是只关窗口或刷新页面）再重新打开**，新映射才生效。脚本不会自行结束或重启 DSH，也不执行任何 git 操作或网络请求。完整步骤、已知边界与回滚细节见 [kernel-patch/README.md](../kernel-patch/README.md)。

## 隐私与安全

- **零遥测、零分析上报、零远程配置、零更新检查**：插件没有统计上报、崩溃上报或外部 CDN 请求；运行时依赖列表为空，无安装期脚本。详细数据流与发布前密钥扫描说明见 [PRIVACY.md](../PRIVACY.md)。
- **桥接媒体字节出网边界**：本地音视频/PDF 字节只会发往 `targetHosts` 白名单内主机（必须 HTTPS）且路径匹配四种受支持端点的请求，并同时满足主模型调用、`enableBridge`、协议矩阵与模型门禁（声明模态或 `modelOverrides`、非 `disabledModels`）、单文件体积/时长与总预算限制。标题生成、压缩等辅助请求（有 `purpose`）以及消息文本里的普通 `http(s)://` URL 永不触发本地文件读取上传。把自定义域名加进 `targetHosts` 或给某模型加 `modelOverrides` 是你显式扩大授权的决定。
- **发送容错不新增接收方**：上游拒收原生媒体时的普通文件回退只向**同一个上游 URL**、用原请求头重发最多一次，目标地址和凭据都不变。
- **媒体读取工具按需读取**：只有模型显式调用 `read_video` / `read_audio` / `read_pdf` / `load_media`（及别名）时才读取对应本地文件，并在工具内执行体积、时长与 PDF 魔数校验；下一次请求桥接时从模型可见文本里剥离 `[dsh-multimodal-support:media-tool]` 内部标记。
- **输入框与子代理上传路径**：主会话文件通过 DSH 自带 `fileUpload` 存入 DSH 附件库（生命周期由 DSH 管理），本插件不建上传端点、不建暂存副本；子代理会话客户端不发起上传，只把 `@"绝对路径"` 写进草稿并在本地浏览器画视觉卡，发送时由宿主按 `autoScanUserPaths` 读本地文件且仅在模型/路由准入时内联。
- **媒体生成出网与凭据**：只有调用生成/编辑工具（且非返回 `needsSettings` 或参数预检失败）并经确认卡放行（或命中免确认名单）后，才会向你自行配置的当前激活生成供应商端点（及其任务提交/轮询/上传/参考图下载地址）发送请求；`image_settings` / `media_settings` 不发任何上游请求。参考图或参考音频 URL 下载使用普通 GET（不带供应商 API Key），随后字节在生成请求里发给该供应商。生成 `baseUrl` 由你决定（可为远程 HTTPS 或本机 `http://127.0.0.1` 服务），请只配置可信端点。
- **确认卡本身的隐私收益**：2.1.0 的确认卡列出目标模型与参数，未经你点「允许执行」（或未命中你配置的 `skipModels`）不会提交计费生成请求；拒绝、跳过、超时都不会向上游发出请求，不扣额度。回退原生 approval 也是 fail-closed。
- **API Key 存储与回显**：生成 API Key 写入 DSH `credentials` 服务管理的凭据库（通常 `~/.dsh/.credentials.yaml`），不写入 `media.json`（仅当宿主无凭据服务时用进程内存兜底，也不落盘）；`media.json` 规范化时主动剥离所有明文密钥字段。`GET /api/dsh-multimodal-support/config` 只返回引用名与 `hasKey` 等布尔状态，明文 key 绝不发给浏览器。桥接本身从不直接读 `.credentials.yaml` 或 API Key 环境变量，也不改 `Authorization` 头。`traceFile` 只记录最终请求头的 `{ provider, model, baseURL, header, value }`，不含密钥与提示词。
- **账户余额安全**：余额密钥按固定引用名从 `credentials` 服务或环境变量解析，仅以 Bearer 头发往 Moonshot、DeepSeek、MiniMax 三个固定官方 HTTPS 地址；快照经字段白名单过滤（只有余额数值、格式化金额、明细文案、状态、错误短文案与时间戳），绝不包含密钥、Authorization 头或上游原始响应。
- **本地路由防线**：所有 `/api/dsh-multimodal-support/*` 路由都是 `auth: "required"` 私有路由并要求 owner / 连接准入；`/config`、`/balance`、`/pricing`、`/usage`、`/confirmations` 额外做本机 Host 白名单、同源 `Origin` 与 `Sec-Fetch-Site` 检查以及写请求 JSON Content-Type 检查，请求体限 8 MiB。预览文件需持有用 `.preview-key`（256 位 HMAC 密钥，权限 0600）签发的令牌且通过常量时间比对、扩展名白名单与普通文件检查，只读且支持 Range，无目录浏览；PDF.js 静态路由只服务 `vendor/pdfjs/` 严格白名单文件并防路径/符号链接逃逸，全程本地加载（`Cache-Control: private, max-age=86400, immutable` + `nosniff`）。
- **日志最小化**：桥接只记模型 ID 与媒体块数量；发送回退日志只记固定文案（模型 ID、HTTP 状态/错误信号摘要、回退条数）；生成配置与后台失败日志为固定短文案（失败 `detail` 对上游消息做空白折叠与 300 字符截断，MiMo 等适配器错误消息经过密钥脱敏）。绝不主动打印 API Key 或 `.credentials.yaml` 内容。

## 开发与测试

本仓库使用 Node.js 原生 ESM（`"type": "module"`）与内置测试运行器 `node:test`，无外部测试框架、无运行时依赖。

```sh
npm install   # 只安装 devDependencies：@deepseek-ai/schemastery（用于 Config schema 校验测试）
npm test      # 等价于 node --test
# 或直接运行：
node --test
# 检查 npm 打包清单（不生成 tarball）：
npm pack --dry-run
# 正式在本地生成安装包：
npm pack
```

- **测试规模与实测结果**：当前全量测试为 **346 项**，`node --test` 实测 **pass 346 / fail 0** 通过（退出码 0）。构成：2.0.0 基线 305 项 + 自带技能测试 3 项 + 2.1.0 生成/确认/计价/余额等 17 项（共 325）+ 2026-12-24 桥接插件模型行内输入类型复选框新增 `bridge-models` 4 项、`client-bridge-input-types` 5 项；视频压缩上传与停止信号新增 `bridge-video` 5 项、`client-native` 3 项、`media` 1 项，合计 346。测试全部在临时目录运行，使用源码中硬编码的假凭据与 mock `fetch` / 假 jobs 注册表，不访问真实外部服务也不读真实凭据文件。
- **2.1.0 新增/重点测试文件**：基础批 `test/gen-approval.test.js`（现 **10 项**）、`test/gen-background.test.js`、`test/gen-mimo-tts.test.js`、`test/gen-invocation-skill.test.js`（3 项，验证新简明技能常量与释放）、`test/pricing-meter.test.js`、`test/pricing-routes.test.js`、`test/balance-polling.test.js`、`test/client-confirm-settings.test.js`、`test/client-pricing.test.js`、`test/client-balance.test.js`；本轮增量新增 **`test/gen-batch.test.js`（10 项**：6 工具无 preferences 返回 `needs_questions` 及 question id 序列/`sizeTable` 值/TTS instructions 文案与握手无副作用，`preferences` 放行单任务，image 3 个 `tasks` 并发共 1 个 `jobId` 落 3 文件记 3 条同 `jobId` usage 与多条 Markdown 渲染，混合成败部分成功 `completed` 与全失败 `failed`，`image_edit`/`audio_generate`/`video_generate` tasks，整批预检失败不建 job 不调上游与 无数量上限（`tasks` 10 个与 `output_count` 9 均接受）、任务项 `output_count` 被忽略且不多报用量、空 `tasks` / `output_count: 0` 拒绝，`output_count: 3` 无两步确认码展开，以及无 jobs 同步回退批量对象与 `render` 多块/`presentationMeta` 为 `null`）、**`test/confirmations-route.test.js`（1 项**：`/confirmations` 前缀路由 `auth: "required"`，owner 200 读到 `confirmation` 且序列化不含 `apiKey`、未知 id 404、POST 405、非 owner 401/403）、**`test/client-confirm-card.test.js`（5 项**：`conversation.composer` 槽位 `priority: -20` 与 `select` 只接管 `confirm-generation*` + approval intent；一级摘要/费用/超时/chips ≤5/任务列表与二三级折叠；琥珀警示、超时 0、`preferences.skipped` 无 chips 与英文文案；`matched.answer` 载荷、提交中禁用、失败恢复可点与 Enter/Esc；详情 404 或网络失败回退 `question.detail` 且按钮可用）。更新适配的测试还包括 `test/gen-host-tools.test.js`、`test/gen-background.test.js`、`test/pricing-meter.test.js`、`test/gen-host-v2.test.js`、`test/gen-integration.test.js`、`test/gen-prompts.test.js`（`sizeRuleText` 新提示断言）。测试目录现有 **40 个** `*.test.js` 文件（基线 37 个 + 新增 3 个；`docs/DETAIL.md` 有全量清单）。
- **打包发布检查（与「小图片不随包附带」相关）**：
  - `package.json` 的 `files` 数组采用白名单制（不含 `"."` 或通配根目录），npm 默认也不会把未列入白名单的 `.github/`、`test/` 打进包（`.gitignore` 仅忽略 `node_modules/`、`*.log`、`*.tgz` 等）。
  - 赞赏码图片位于 `.github/assets/reward-qrcode.png`（1171×1171 PNG，约 208 KiB）。它**不在 `files` 白名单内**，因此 `npm pack` 不会把它打进 tgz，随包发布的文档里也不会多出这张图片文件；只有从 GitHub 仓库在线查看 `docs/README.zh.md` 时，浏览器才能通过仓库相对路径加载这张图。
  - `docs/README.zh.md`、`docs/README.en.md` 与 `docs/DETAIL.md`（`docs` 目录）都在白名单内会随 npm 包分发，所以**正文里不要写只有仓库里才存在的绝对路径**；`docs/README.zh.md` 中的赞赏码图片特意用相对 HTML `<img>` 并注明「仅显示在 GitHub 文档，不随 npm 包发布」。发布前可运行 `npm pack --dry-run` 核对 tarball 文件清单。
- **开发改动的生效提醒**：修改 `host/` 或 `providers/` 后跑完测试，本机 DSH 里要看到效果必须重启宿主进程（或 profile 重组）；修改 `client.js` 刷新页面即可（或依赖开发 watcher 配合下的 client HMR）。详见[升级与重启说明](#升级与重启说明重要)。

## 支持作者

支持作者 / Support the author

如果觉得插件好用，欢迎赞赏作者（图片仅显示在 GitHub 文档，不随 npm 包发布）：

<img src="../.github/assets/reward-qrcode.png" alt="赞赏码" width="220">

> 说明：赞赏码原图随 GitHub 仓库保存在 `.github/assets/reward-qrcode.png`，不在 `package.json` 的 `files` 发布白名单中，因此不会打进 npm 包；npm 包内离线查看本文档时图片路径不存在属正常现象。

## 许可证与归属

- 本插件许可证：**MIT License © 2026 ayst-z**，全文见 [LICENSE](../LICENSE)。
- **媒体生成子系统归属**：图像生成/编辑与音频、视频生成/编辑能力为功能性重写，参考了 dsh-mo-anything 0.5.4 系列的协议行为、参数边界与提示词设计——原项目 dsh-mo-anything，作者 CM-Silence，MIT License（Copyright (c) 2026 CM-Silence）。本项目独立实现配置存储、工具契约、供应商适配与提示词代码，未将 dsh-mo-anything 作为运行时依赖，也未 vendor 其源码；按 MIT 要求保留的版权声明全文见 [NOTICE.md](../NOTICE.md)。
- **PDF.js 归属**：PDF 首页缩略图预览在本地使用随包分发的 `vendor/pdfjs/`（pdfjs-dist **6.3.289**），项目 PDF.js，Copyright 2024 Mozilla Foundation（及 PDF.js 贡献者），许可证 **Apache License 2.0**，原样分发未修改其源码；许可原文随包保留在 [vendor/pdfjs/LICENSE](../vendor/pdfjs/LICENSE)，归属说明亦见 [NOTICE.md](../NOTICE.md)。
- 欢迎通过 GitHub Issues 反馈问题：<https://github.com/ayst-z/dsh-multimodal-support/issues>（提交 issue 时请勿粘贴真实 API Key 或私人媒体文件）。