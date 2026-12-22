# DSH Multimodal Support 说明

为 OpenCode Go 与 Kimi Code 受支持模型提供原生视频、音频输入与每会话 OpenCode 请求头，不改 DSH 内核。

## 组件（默认都开启，名字带 dsh- 对应）

- **`dsh-multimodal`**（模块 `dsh-multimodal-support/multimodal`）：音视频桥接、`view_video` / `listen_audio` 工具与输入框媒体按钮。
- **`dsh-opencode-session-header`**（模块 `dsh-multimodal-support/opencode-session-header`）：OpenCode Go 路由的每会话 `x-opencode-session` 头。

## 设置（插件页两张设置卡片，保存即生效）

在「插件」页展开 `dsh-multimodal` 或 `dsh-opencode-session-header` 设置卡片即可修改：

- 桥接：总开关、路径扫描、附件转换、工具媒体结果、历史轮次是否附带、感知提示、目标域名名单。
- 上限：单视频体积（默认 40 MiB）、单音频体积（默认 20 MiB）、单视频最大时长（默认 600 秒）、单音频最大时长（默认 1800 秒，0 均为不限）、未知时长是否放行、单次请求媒体总体积上限（默认 80 MiB）。
- 模型名单：额外视频模型、额外音频模型、排除模型列表。
- 会话头：作用路由、匹配地址、请求头名、前缀、调试日志路径（默认关闭）。

全部字段均为 `.volatile()` 实时设置，保存立即生效、无需重启。

## 隐私

零遥测、无安装期脚本。媒体只发往 `targetHosts` 的 HTTPS `/chat/completions` 接口；把自定义域名加入 `targetHosts` 会授权向该域名发送本地媒体。完整说明见仓库 `PRIVACY.md`。
