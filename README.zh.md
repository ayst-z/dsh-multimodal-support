# dsh-multimodal-support

为 **DeepSeek Harness (DSH)** 的 **OpenCode Go**、**Kimi Code**、**小米 MiMo** 与 **MiniMax** 模型路由提供原生视频、音频输入，不改 DSH 内核文件。

[English](README.md) | [中文](README.zh.md)

## 功能

- 在请求边界把本地音视频转换为协议原生内容块：OpenAI Chat Completions 的 `video_url` / `input_audio`、OpenAI Responses 的 `input_video` / `input_audio`、Anthropic Messages 的 `type: "video"` base64 块、Google generateContent 的 `inlineData`。
- 为模型注册统一的原生媒体工具 **`load_media`**（按扩展名自动判定视频或音频，受当前路由与模型能力、大小和时长限制约束），并保留专用别名 **`view_video`** 与 **`listen_audio`**。
- **输入框默认优先走原生桥接**：当前会话路由与模型支持所选音视频类型时，插件媒体按钮和输入框默认文件选择器都会把文件暂存到 `<DSH_HOME>/dsh-multimodal-uploads/` 并插入路径引用，发送时由请求桥转为原生媒体块；不支持的模型自动回退到 DSH 普通文件附件流程。
- 插件页内提供实时设置表单（保存即生效、无需重启）以及每会话 `x-opencode-session` 请求头组件。

## 两个组件（名字已对应，默认都开启）

两行拥有各自独立的名称、图标、说明和设置表单：

| 行 id | 模块标识 | 默认 | 作用 |
| --- | --- | --- | --- |
| `dsh-multimodal` | `dsh-multimodal-support/multimodal` | **开启** | 音视频桥、load_media / view_video / listen_audio 工具、输入框原生媒体接入（显示名：多模态桥接 (multimodal)） |
| `dsh-opencode-session-header` | `dsh-multimodal-support/opencode-session-header` | **开启** | OpenCode Go 每会话稳定的 x-opencode-session 请求头 |

## 设置入口（界面表单 + 配置文件）

有三个入口都能直接打开设置表单（改完点「保存设置」）：

1. **设置弹窗左侧栏「多模态支持」**：点左下角设置打开 `设置` 窗口，左侧导航里与「MemOS 记忆」同级会出现 **`多模态支持`**，内含「桥接设置」和「OpenCode 会话头设置」两个标签页。
2. **插件页组合包详情**：「插件」→「已安装」→ 点击组合包卡片 `DSH Multimodal Support`，在说明文字下方、组件列表上方直接显示双标签设置表单。
3. **单个组件行的「配置」按钮**：在上述组合包详情页的「包含的组件」里，每个组件行右侧（开关旁）有「配置」按钮，点开进入该组件自己的设置页。

模块对应关系：`dsh-multimodal`（桥接，主行 `name` 为裸包名 `dsh-multimodal-support`）和 `dsh-opencode-session-header`（子路径 `dsh-multimodal-support/opencode-session-header`）。

所有设置项都在 `Config` 中声明为 **`.volatile()`**：保存后**立即对运行中的桥接和工具生效，不重启也不重挂载插件**，并由官方设置服务持久化到 profile 的补丁配置。也可手动在 `cordis.patch.yml` 写 `- id: dsh-multimodal` / `config:` 覆盖。

### 桥接组件 `dsh-multimodal` 的 16 项设置

| 配置键 | 默认值 | 说明 |
| --- | --- | --- |
| `enableBridge` | `true` | 媒体桥总开关（关闭时工具也拒绝调用） |
| `autoScanUserPaths` | `true` | 是否扫描用户消息中的本地音视频路径并内联 |
| `attachUserAttachments` | `true` | 是否把 DSH 上传附件句柄转换为原生媒体 |
| `attachToolResults` | `true` | 是否把 load_media / view_video / listen_audio 工具结果转成原生媒体 |
| `injectGuidance` | `true` | 转换请求时是否在系统提示中追加原生感知提示 |
| `includeHistory` | `true` | 是否包含历史用户轮次的媒体；关闭后只附最新用户轮次和当前工具结果，减少重复上传 |
| `maxVideoSizeMiB` | `40` | 单个视频最大体积（MiB，0 = 不限） |
| `maxAudioSizeMiB` | `20` | 单个音频最大体积（MiB，0 = 不限） |
| `maxVideoDurationSeconds` | `600` | 单个视频最大时长（秒，0 = 不限）。纯 JS 解析容器头，无需 ffmpeg |
| `maxAudioDurationSeconds` | `1800` | 单个音频最大时长（秒，0 = 不限） |
| `allowUnknownDuration` | `false` | 设置了时长上限时，是否允许无法解析出时长的文件仍被内联 |
| `maxTotalMediaSizeMiB` | `80` | 单次请求内联媒体原始字节总预算（MiB，超出预算的后续媒体跳过，0 = 不限） |
| `targetHosts` | `['opencode.ai', 'api.kimi.com', 'api.xiaomimimo.com', 'api.minimax.cn']` | 允许接收媒体字节的 HTTPS 域名列表（**添加域名即授权向其发送媒体**） |
| `extraVideoModels` | `[]` | 追加的视频能力模型 ID 列表 |
| `extraAudioModels` | `[]` | 追加的音频能力模型 ID 列表 |
| `disabledModels` | `[]` | 强制排除桥接与工具的模型 ID 列表 |

时长解析支持：MP4 / M4A / MOV（`mvhd`）、AVI（`avih`）、WAV（码率与数据长度）、MP3（逐帧遍历）、AAC ADTS（帧遍历），全部在本地内存中完成。

### 会话头组件 `dsh-opencode-session-header` 的 5 项设置

`providers`（默认四条 OpenCode Go 路由）、`matchHost`（默认 `opencode.ai/inference/go`，空字符串只按 provider 匹配）、`header`（默认 `x-opencode-session`）、`prefix`（默认 `ses_dsh_`）、`traceFile`（默认空字符串关闭日志）。

建议在 OpenCode Go 路由配置里保留静态兜底头（供无会话 ID 的标题生成等辅助请求使用）：

```yaml
headers:
  x-opencode-session: ses_dsh_static_fallback
```

## 安装与支持范围

```sh
dsh plugin --profile desktop add github:ayst-z/dsh-multimodal-support
# 或预构建包
dsh plugin --profile desktop add https://github.com/ayst-z/dsh-multimodal-support/releases/download/v1.0.0/dsh-multimodal-support-1.2.0.tgz
```

- DSH 版本要求 `^0.3.0-rc.4`（在 `0.3.0-rc.4` 实测）；需自行配好路由与密钥：OpenAI Chat Completions（`opencode-go`、`kimi-coding`）、OpenAI Responses（`xiaomi`）、Anthropic Messages（`opencode-go-messages`、`minimax`）、Google generateContent（`opencode-go-google`）。插件不创建路由也不读密钥。
- 按请求 URL 自动选择协议写法：`/chat/completions` → `video_url` / `input_audio`；`/responses` → `input_video` / `input_audio`；`/messages` → Anthropic `type: "video"`（base64 source）；`/models/<id>:generateContent` 或 `:streamGenerateContent` → Google `inlineData`。
- 只改写 `targetHosts` 内 HTTPS `POST` 的上述端点，且模型 id 必须在视频/音频名单中（不区分大小写）。
- 视频名单（23 个 id）：OpenCode 路由 `glm-5.3-flash`、`kimi-k3`、`kimi-k3.1-pro`、`kimi-k3.1-pro-fast`、`kimi-k3.2-flash`、`mimo-v2.6-flash`、`mimo-v2.6-pro`、`mimo-v2.6-pro-ultraspeed`、`minimax-m3`、`minimax-m3.1-flash`、`minimax-m4`、`qwen3.8-max`、`qwen3.8-flash`、`qwen3.7-plus`、`qwen4-max`、`gemini-4-argon`、`step-5`；Kimi Code `kimi-for-coding`、`kimi-for-coding-highspeed`、`k3`、`k3.1-pro`、`k3.1-pro-highspeed`、`k3.2-flash`。小米 MiMo 与直连 MiniMax 路由复用同名 id。
- 音频名单（4 个 id）：`mimo-v2.6-flash`、`mimo-v2.6-pro`、`mimo-v2.6-pro-ultraspeed`（Chat Completions `input_audio` / Responses `input_audio`）与 `gemini-4-argon`（Google `inlineData`）。可用 `extraVideoModels` / `extraAudioModels` 扩展。
- 格式：视频 `.mp4/.mov/.avi`，音频 `.mp3/.wav/.m4a/.aac`。上传附件句柄、用户消息里的本地路径、输入框原生暂存、`load_media` / `view_video` / `listen_audio` 工具结果走同一套大小、时长与预算限制。
- **输入框原生优先接入**：输入框里隐藏的默认文件选择器会追加上述音视频扩展名，因此可以直接从默认输入框选择支持的音视频，而不必只用插件自己的媒体按钮。默认选择器与插件按钮都会把所选文件 POST 到插件自己的同源接口 `/api/dsh-multimodal/media`（仅 owner 可访问；`GET ?sessionId=...` 返回当前会话路由/模型支持哪些原生类型）。接口按同一份路由/模型名单与大小、时长限制校验后，把原始字节保存到 `<DSH_HOME>/dsh-multimodal-uploads/<sha256 前 16 位>/<清理后的文件名>`，返回绝对路径；客户端以带引号的路径引用 `@"<路径>"` 插入输入框，发送时由 `autoScanUserPaths` 转为协议原生媒体块并附感知提示。接口返回 `unsupported`（当前模型或路由不支持该类型）时，选择器回退到 DSH 普通文件附件流程；图片及其他非媒体文件仍走 DSH 原生处理。
- **统一的模型原生接口 `load_media`**：一个工具覆盖全部可桥接类型。接受 MP4/MOV/AVI 视频或 MP3/WAV/M4A/AAC 音频路径（绝对路径、相对会话工作目录的路径，以及输入框暂存后的文件），按扩展名自动判定视频或音频，校验当前路由/模型名单以及大小、时长限制，返回工具标记；下一次请求时桥接把它转为原生媒体块。`view_video` 与 `listen_audio` 继续作为按类型区分的快捷别名。
- PDF 有意不桥接：DSH/pi-ai 不序列化 PDF 内容块，本插件只承载音视频字节；因此模型设置里的 `pdf` 输入框保持不勾选，等有真正的 PDF 传输实现后再启用。

## 隐私

零遥测、零第三方端点、无安装期脚本（仅一个不会随安装执行的 `test` 脚本）。媒体字节只会发往 `targetHosts` 内上述端点的 HTTPS 接口，且受大小、时长与总预算限制。输入框原生接入只会把所选音视频发到本机 DSH 的同源接口并在 `<DSH_HOME>/dsh-multimodal-uploads/` 保存副本（副本由你自行删除）。常规日志不记录密钥、提示词或文件路径。详见 [PRIVACY.md](PRIVACY.md)。

## 开发与测试

```sh
npm install
npm test
```

MIT License © 2026 ayst-z，代码为本仓库原创实现。
