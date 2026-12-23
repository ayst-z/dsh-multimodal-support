# DSH Multimodal Support 说明

为 OpenCode Go、Kimi Code、小米 MiMo 与 MiniMax 路由提供原生视频、音频输入与每会话 OpenCode 请求头，不改 DSH 内核。桥接按请求 URL 自动覆盖四种协议写法：OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Google generateContent。

## 组件（默认都开启）

- `dsh-multimodal`（模块 `dsh-multimodal-support`）：音视频桥接、与 `read_image` 同风格的 `read_video` / `read_audio` 工具（另有通用 `load_media` 与兼容别名 `view_video` / `listen_audio`）、输入框音视频走 DSH 原生上传。
- `dsh-opencode-session-header`（模块 `dsh-multimodal-support/opencode-session-header`）：OpenCode Go 路由的每会话 `x-opencode-session` 头。

## 支持范围

- 视频（23 个内置模型 id）：OpenCode 的 `glm-5.3-flash`、`kimi-k3`、`kimi-k3.1-pro`、`kimi-k3.1-pro-fast`、`kimi-k3.2-flash`、`mimo-v2.6-flash`、`mimo-v2.6-pro`、`mimo-v2.6-pro-ultraspeed`、`minimax-m3`、`minimax-m3.1-flash`、`minimax-m4`、`qwen3.8-max`、`qwen3.8-flash`、`qwen3.7-plus`、`qwen4-max`、`gemini-4-argon`、`step-5`；Kimi Code 的 `kimi-for-coding`、`kimi-for-coding-highspeed`、`k3`、`k3.1-pro`、`k3.1-pro-highspeed`、`k3.2-flash`；小米直连与 MiniMax 直连复用同名 id。
- 音频（4 个内置模型 id）：`mimo-v2.6-flash`、`mimo-v2.6-pro`、`mimo-v2.6-pro-ultraspeed`、`gemini-4-argon`。
- PDF 不桥接：pi-ai 不序列化 PDF 内容块，本插件只承载音视频字节；模型设置里的 `pdf` 输入框不勾选。
- 默认 `targetHosts`：`opencode.ai`、`api.kimi.com`、`api.xiaomimimo.com`、`api.minimax.cn`。
- 输入框音视频使用 DSH 原生上传：默认文件选择器追加音视频扩展名；插件媒体按钮与默认选择器都调用与图片一致的 `conversation.createDrafts` → DSH `fileUpload`，由 DSH 原生附件栏显示待发送卡片；发送时若当前路由/模型/类型支持则由请求桥把上传的附件句柄转为原生媒体块，否则保持普通文件。
- `read_video`、`read_audio` 对齐内置 `read_image`：单一 `file_path` 参数、`<path>/<type>/<content>` 回执、按路由声明的模态能力与本插件名单双重校验，并受大小、时长限制；`load_media` 按扩展名通用识别，`view_video`、`listen_audio` 为兼容别名。

## 设置入口

- **设置弹窗左侧栏「多模态支持」**：与 MemOS 记忆同级，含桥接与会话头两个标签页。
- **插件 → dsh-multimodal-support 详情页**：说明下方直接显示双标签表单。
- **组件行的「配置」按钮**：每个组件行可单独打开自己的设置页。

全部 21 项字段均为 `.volatile()` 实时设置，保存立即生效、无需重启。

## 隐私

零遥测、无安装期脚本。媒体只发往 `targetHosts` 内四种受支持端点的 HTTPS 接口；把自定义域名加入 `targetHosts` 会授权向该域名发送本地媒体。详见仓库 `PRIVACY.md`。
