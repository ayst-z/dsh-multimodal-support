# dsh-multimodal-support

为 **DeepSeek Harness (DSH)** 的 **OpenCode Go** 与 **Kimi Code** 模型提供原生视频、音频输入，无需修改 DSH 内核文件。

[English](README.md) | [中文](README.zh.md)

## 功能

一个插件包包含两个可在「插件」页独立开关的组件，**两者默认都开启**：

| 组件 id | 默认 | 功能 |
| --- | --- | --- |
| `multimodal` | **开启** | 请求出口原生音视频桥接（转成 `video_url` / `input_audio`）、模型可自行调用的 `view_video` / `listen_audio` 工具、输入框媒体选择按钮 |
| `opencode-session-header` | **开启** | 给 OpenCode Go 四条路由（Chat / Responses / Messages / Google）的请求补「每会话稳定」的 `x-opencode-session` 请求头 |

插件不做语音转写、不抽帧、不起本地代理服务，只在发往目标 Chat Completions 接口的请求出口改写匹配的请求体。

## 使用前提

- DSH 版本满足 `^0.3.0-rc.4`（已在 `0.3.0-rc.4` 实测）。
- 已在 DSH 配好指向 `https://opencode.ai/inference/go/openai/v1` 的 OpenAI Chat Completions 路由（工具判断要求 provider id 为 `opencode-go`）或指向 `https://api.kimi.com/coding/v1` 的 `kimi-coding` 路由，并自行配置好 API 密钥。插件不创建供应商、不读取或生成密钥。
- 建议给 OpenCode Go 各路由保留一个静态兜底请求头，防止无会话 ID 的辅助请求（如生成会话标题）缺少该头：

```yaml
headers:
  x-opencode-session: ses_dsh_static_fallback
```

`opencode-session-header` 默认开启后，带会话 ID 的对话请求会被改写成该对话固定的 `ses_dsh_<session-id>`；无会话 ID 的辅助请求保留上面的静态头。

## 安装

```sh
# 从 GitHub 安装（desktop 用户可换成 --profile desktop）
dsh plugin --profile web add github:ayst-z/dsh-multimodal-support

# 或从 v1.0.0 Release 预打包文件安装
dsh plugin --profile web add https://github.com/ayst-z/dsh-multimodal-support/releases/download/v1.0.0/dsh-multimodal-support-1.0.0.tgz
```

也可以在 DSH 的「插件 → 添加插件」里直接填仓库地址安装。开启 HMR 时无需重启。

## 支持模型与格式

- 视频（`video_url` data URI）：
  - OpenCode Go `opencode-go` 路由：`glm-5.3-flash`、`kimi-k3`、`kimi-k3.1-pro`、`kimi-k3.1-pro-fast`、`mimo-v2.6-flash`、`mimo-v2.6-pro`、`minimax-m3.1-flash`、`minimax-m4`、`step-5`。
  - Kimi Code `kimi-coding` 路由：`kimi-for-coding`、`kimi-for-coding-highspeed`、`k3`、`k3.1-pro`、`k3.1-pro-highspeed`、`k3.2-flash`（不含 `k3-256k`）。
- 音频（`input_audio` 原始 Base64）：仅 OpenCode Go `mimo-v2.6-flash` 与 `mimo-v2.6-pro`。
- 格式与上限：视频 `.mp4/.mov/.avi` 单个最大 40 MiB；音频 `.mp3/.wav/.m4a/.aac` 单个最大 20 MiB。超限或校验失败的文件不会内联发送。
- 媒体桥只拦截 `https://opencode.ai` 和 `https://api.kimi.com` 的 `/chat/completions` HTTPS 请求；Responses、Messages、Google 协议的接口不做媒体改写（会话头组件仍覆盖它们）。

## 三种用法

1. 消息里直接写本地音视频路径（`@路径`、带空格的引号路径、Markdown 链接、绝对路径均可），模型在白名单内时自动以原生媒体附上。
2. 让模型自己调用 `view_video({ path })` 或 `listen_audio({ path })`，工具结果里的标记会被桥接转成该 `tool` 消息上的原生媒体内容。
3. 点输入框左侧媒体按钮选择文件，走 DSH 正常上传附件流程；DSH 文件句柄在转成原生媒体前会校验附件库路径范围、字节数和 SHA-256 前缀。

带 `purpose` 的辅助调用（会话标题、上下文压缩等）不扫描路径；正文里的 `http(s)://` 链接不会被当成本地文件上传。

## 隐私

- 零遥测、零第三方端点、零运行时依赖、无安装脚本。
- 媒体字节只会发往 `opencode.ai` 或 `api.kimi.com` 的 HTTPS Chat Completions 请求，且必须是白名单模型、确实引用到了可读本地媒体文件。
- 常规日志只记录模型 id 和附加媒体数量，不记录 API Key、请求头、提示词或本地文件路径。
- 完整审查见 [PRIVACY.md](PRIVACY.md)。

## 测试与许可

```sh
node --test
```

MIT License，代码为本仓库原创实现。
