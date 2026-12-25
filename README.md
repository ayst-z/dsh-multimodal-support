# dsh-multimodal-support

**为 DeepSeek Harness（DSH）提供多模态输入桥接与媒体生成的一体化插件。** 当前版本 **2.1.0**，适用于 DSH `0.4.0-alpha.1`（`engines.dsh: ^0.4.0-alpha.1`）。

[中文详细文档](docs/README.zh.md) · [English detailed guide](docs/README.en.md) · [技术细节](docs/DETAIL.md) · [隐私与安全](PRIVACY.md) · [Releases](https://github.com/ayst-z/dsh-multimodal-support/releases)

## 中文

### 2.1.0 亮点
- **生成后台化**：6 个生成/编辑工具预检后提交后台任务，立即返回 `jobId`，完成自动通知，`job_kill` 取消。
- **调用前询问握手**：首次调用不带 `preferences` 只返回提问规则（`needs_questions`）；模型自主用 `ask_user_question` 提问（图片 5 问：画幅/分辨率/风格/数量/提示词；视频 5 问：画幅/分辨率/时长/风格/是否含音频），再带 `preferences` 提交。
- **多级确认卡**：一级醒目显示数量/模型/预估费用或未配置价目表警示/超时/用户选择/任务列表；二级展开完整提示词与参数；三级原始 JSON；支持允许/拒绝、失败恢复、Enter/Esc。
- **确认逻辑修复**：走 `userQuestions` 的 approval intent（不受 `approval: never` 影响）；拒绝/取消/超时后强制模型给出三选项卡；超时默认 120 秒，可配置。
- **多张图片 / 多任务同时提交**：`tasks` 与 `output_count` 数量不限（任意正整数，默认 1），一次调用并发提交、单 `jobId`、逐项结果；每次工具调用是一次独立申请、单独确认，所有任务放进同一次申请；用量只记实际成功任务，不多报；旧 `output_index`/`batch_confirmation` 与「成品总数已锁定」规则已移除。
- **小米 MiMo TTS**：`mimo-tts` 免费免确认，支持朗读/唱歌/声音克隆/音色设计。
- **计价器与用量账本**：价目表默认留空，确认卡显示预估费用或「未配置价目表」提示；`usage.json` 记录每次成功生成；账户余额轮询支持 Moonshot/DeepSeek/MiniMax。
- **自带调用技能 `media-generation`**：只含简明申请生成流程规则，详细用法见文档；原生设置 UI 重做（「模型 / 设置」双选项卡 + 六张设置卡）。
- **输入桥接**：视频/音频/PDF 原生输入（OpenAI Chat/Responses、Anthropic Messages、Google generateContent），`read_video`/`read_audio`/`read_pdf`/`load_media`，发送容错与子代理支持；桥接插件自身在每个模型展开后的原生「输入类型」行（文本 / 图片 右侧）注入 音频 / 视频 / PDF 复选框，勾选即写回 `modelOverrides`（无需改 DSH 内核）。输入框内受支持的图片/视频/音频/PDF 直接走原生上传；视频默认**不限大小、只限时长（600 秒）**，时长内的大视频直接原生上传并由桥接内联；若显式设置大小上限则自动压缩到上限内再上传。

三个组件：`dsh-multimodal`（桥接）、`dsh-opencode-session-header`（会话头）、`dsh-multimodal-generation`（生成），默认全部开启。

### 安装与升级
从 [Releases](https://github.com/ayst-z/dsh-multimodal-support/releases) 下载 `dsh-multimodal-support-2.1.0.tgz`，在 DSH 插件管理中从本地包安装/更新，或使用仓库链接安装。升级后请**完全退出 DSH（含托盘）再重新打开**以加载新宿主代码；`client.js` 刷新页面即可。2.1.0 向后兼容 2.0.0，新增本地文件 `pricing.json`（默认空）与 `usage.json`。

### 文档导航
- [中文详细文档](docs/README.zh.md)：全部功能、设置、问题模板、示例与常见错误
- [English detailed guide](docs/README.en.md)
- [技术细节](docs/DETAIL.md)（维护者）· [隐私与安全](PRIVACY.md) · [许可与归属](NOTICE.md)

### 支持作者
如果觉得插件好用，欢迎赞赏作者（图片仅显示在 GitHub 文档，不随 npm 包发布）：

<img src=".github/assets/reward-qrcode.png" alt="赞赏码" width="220">

---

## English

**An all-in-one plugin for DeepSeek Harness (DSH): native video/audio/PDF input bridging plus an on-demand media generation subsystem.** Version **2.1.0**, for DSH `0.4.0-alpha.1`.

### What's new in 2.1.0
- **Background generation**: six generation/edit tools submit a background job after preflight and return a `jobId` immediately; completion is notified automatically and `job_kill` cancels.
- **Pre-call handshake**: the first call without `preferences` submits nothing and returns question rules (`needs_questions`); the model asks via `ask_user_question` (image: aspect/resolution/style/count/prompt; video: aspect/resolution/duration/style/audio), then calls again with `preferences`.
- **Multi-level confirmation card**: level 1 highlights count, model, estimated cost or a missing-price-list warning, timeout, user choices and task list; level 2 expands full prompts and parameters; level 3 shows raw JSON; Allow/Reject, failure recovery, Enter/Esc.
- **Reliable confirmation**: uses the `userQuestions` approval intent (not blocked by `approval: never`); after reject/cancel/timeout the model must present three options; default timeout 120 s, configurable.
- **Multi-image / multi-task submission**: `tasks` and `output_count` have no upper limit (any positive integer, default 1) and run concurrently in one job with per-item results; every tool call is one independent application confirmed once, all tasks go into that single request, and usage records only actually successful tasks; legacy `output_index`/`batch_confirmation` and the old total-lock rule are removed.
- **Xiaomi MiMo TTS**: `mimo-tts`, free and exempt from confirmation — speech, singing, voice clone and voice design.
- **Price list and usage ledger**: empty by default; the card shows an estimate or a missing-price-list notice; `usage.json` records each successful task; account balance polling for Moonshot/DeepSeek/MiniMax.
- **Bundled `media-generation` skill**: concise application-flow rules only, with detailed usage in the docs; redesigned native settings UI (Model/Settings tabs and six settings cards).
- **Input bridge**: native video/audio/PDF input across OpenAI Chat/Responses, Anthropic Messages and Google generateContent; `read_video`/`read_audio`/`read_pdf`/`load_media`; send fallback and subagent support; the bridge plugin itself injects Audio/Video/PDF checkboxes directly into each model row's native Input types line in Settings → Models (next to Text/Image), writing back to `modelOverrides` without modifying DSH core. Supported images/videos/audio/PDFs upload natively from the composer; video size is **unlimited by default with a 600 s duration cap**, so large in-duration videos upload natively and are inlined by the bridge. If an explicit size cap is configured, oversized videos are compressed automatically before native upload.

Three components: `dsh-multimodal` (bridge), `dsh-opencode-session-header` (session header) and `dsh-multimodal-generation` (generation), all enabled by default.

### Install and upgrade
Download `dsh-multimodal-support-2.1.0.tgz` from [Releases](https://github.com/ayst-z/dsh-multimodal-support/releases) and install/update it from the DSH plugin manager, or install from this repository. After upgrading, **fully quit and reopen DSH (including the tray)** so host modules reload; refreshing the page is enough for `client.js`. 2.1.0 is backward compatible with 2.0.0 and adds local `pricing.json` (empty by default) and `usage.json`.

### Documentation
- [Detailed English guide](docs/README.en.md) · [中文详细文档](docs/README.zh.md)
- [Technical reference](docs/DETAIL.md) (maintainers) · [Privacy and security](PRIVACY.md) · [License and attribution](NOTICE.md)

### Support the author
If you find this plugin useful, you are welcome to support the author (the image is shown on GitHub docs only and is not shipped in the npm package):

<img src=".github/assets/reward-qrcode.png" alt="Reward QR code" width="220">
