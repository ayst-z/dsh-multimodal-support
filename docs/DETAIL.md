# Multimodal Support 说明

为 OpenCode Go 与 Kimi Code 的受支持模型提供原生视频、音频输入，不改 DSH 内核文件。

## 两个组件（默认都开启）

- **`multimodal`**：在发往 `opencode.ai` 或 `api.kimi.com` 的 HTTPS `/chat/completions` 请求出口，把本地引用的媒体或工具标记转成原生 `video_url` / `input_audio`。同时注册 `view_video`、`listen_audio` 工具和输入框媒体按钮。
- **`opencode-session-header`**：在 `llm-pi-ai/request-headers` 阶段为 OpenCode Go 四条路由补上每个对话固定的 `x-opencode-session` 请求头；无会话 ID 的辅助请求保留路由静态兜底头。

两个组件互不依赖，可在「插件」页单独关闭其中一个。

## 支持范围与限制

- 视频模型：OpenCode Go 9 个（`glm-5.3-flash`、`kimi-k3`、`kimi-k3.1-pro`、`kimi-k3.1-pro-fast`、`mimo-v2.6-flash`、`mimo-v2.6-pro`、`minimax-m3.1-flash`、`minimax-m4`、`step-5`）和 Kimi Code 6 个（`kimi-for-coding`、`kimi-for-coding-highspeed`、`k3`、`k3.1-pro`、`k3.1-pro-highspeed`、`k3.2-flash`）。
- 音频模型：仅 OpenCode Go `mimo-v2.6-flash`、`mimo-v2.6-pro`。
- 上限：视频 40 MiB、音频 20 MiB。仅处理本地文件，不拉取外部 URL 媒体，不做转写或抽帧。
- 不覆盖 OpenCode Go 的 Responses、Messages、Google 接口的媒体改写，也不覆盖未列出的模型。

## 隐私

零遥测、零运行时依赖、无安装脚本。媒体字节只会随白名单模型的对话请求发往上述两个 HTTPS 端点；日志不记录密钥、请求头、提示词或文件路径。详见仓库 `PRIVACY.md`。
