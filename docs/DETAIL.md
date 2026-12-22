# DSH Multimodal Support 说明

为 OpenCode Go 与 Kimi Code 受支持模型提供原生视频、音频输入与每会话 OpenCode 请求头，不改 DSH 内核。

## 组件（默认都开启）

- **`dsh-multimodal`**（模块 `dsh-multimodal-support`）：音视频桥接、`view_video` / `listen_audio` 工具与输入框媒体按钮。
- **`dsh-opencode-session-header`**（模块 `dsh-multimodal-support/opencode-session-header`）：OpenCode Go 路由的每会话 `x-opencode-session` 头。

## 设置入口

- **设置弹窗左侧栏「多模态支持」**：与 MemOS 记忆同级，含桥接与会话头两个标签页。
- **插件 → dsh-multimodal-support 详情页**：说明下方直接显示双标签表单。
- **组件行的「配置」按钮**：每个组件行可单独打开自己的设置页。

全部 21 项字段均为 `.volatile()` 实时设置，保存立即生效、无需重启。

## 隐私

零遥测、无安装期脚本。媒体只发往 `targetHosts` 的 HTTPS `/chat/completions` 接口；把自定义域名加入 `targetHosts` 会授权向该域名发送本地媒体。详见仓库 `PRIVACY.md`。
