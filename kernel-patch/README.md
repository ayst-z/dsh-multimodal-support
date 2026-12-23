# DSH 内核补丁（可选备选方案 A）：媒体/PDF 读取工具原生标题

让以下工具在 DSH 客户端工具调用树中走原生 `read` 行（与原生 `read_image` 一致的浏览图标、行样式和可展开文件路径摘要），并显示专属标题而不是通用“工具调用”：

| 工具名 | variant | `TOOL_TITLE_KEYS` | 中文标题 (zh) | 英文标题 (en) |
| --- | --- | --- | --- | --- |
| `read_video` | `read` | `tool.title.readVideo` | 读取视频 | Read video |
| `view_video`（别名） | `read` | `tool.title.readVideo` | 读取视频 | Read video |
| `read_audio` | `read` | `tool.title.readAudio` | 读取音频 | Read audio |
| `listen_audio`（别名） | `read` | `tool.title.readAudio` | 读取音频 | Read audio |
| `read_pdf` | `read` | `tool.title.readPdf` | 读取 PDF | Read PDF |
| `load_media` | `read` | `tool.title.readMedia` | 读取媒体 | Read media |

本目录是插件仓库内置的**可选**内核级方案：默认不需要安装或执行。只有当希望完全复用内核 `TOOL_VARIANTS` / `TOOL_TITLE_KEYS` 机制、并由用户显式运行脚本时，才会修改本机 DSH 安装目录下的 `app.asar`（脚本自身不会改插件主源码，也不做 git 操作）。

## 目标版本与实测环境

- 目标 DSH 版本：`0.3.0-rc.4`
- 相关客户端包版本：`@deepseek-ai/dsh-client-ui-tool@0.3.0-rc.4`、`@deepseek-ai/dsh-client-ui-conversation@0.3.0-rc.4`
- 已在本机 DSH `0.3.0-rc.4` 的 `app.asar` 实际应用并通过脚本自检（重打 hash 见 `manifest.json`）。
- 已知前提：本机 Electron fuse `EmbeddedAsarIntegrityValidation` 为 `Disabled`（官方发行配置未对重建后的 ASAR 做启动阻断；若未来版本开启该校验需重新评估）。
- **升级 DSH 会覆盖 `app.asar`，升级后需要重新打补丁。** 如果新版本修改了锚点代码导致匹配次数不是预期值，脚本会安全报错退出，不会盲改。

## 调查结论：映射表与 locale 文案的真实位置

1. 变体与标题映射位于 `@deepseek-ai/dsh-client-ui-tool`：
   - 运行时产物：`dsh/node_modules/@deepseek-ai/dsh-client-ui-tool/lib/client.js`（压缩单行，`window.__ModuleLoader__.load` 包裹）。
     - `TOOL_VARIANTS`：`const TOOL_VARIANTS={bash:`bash`,...,read:`read`,read_image:`read`,web_fetch:`read`,...}`
     - `TOOL_TITLE_KEYS`：包含 `read_image:`tool.title.readImage`` 的常量表；`toolTitleKey(toolName)` 先查 `TOOL_TITLE_KEYS[toolName]`，再回退 `VARIANT_TITLE_KEYS[classifyTool(toolName)]`。
   - 对应 TS 源文件：`src/client/tool/models/tool-call-model.ts`（本补丁已同步修改以保持源/产物一致）：
     - `TOOL_VARIANTS` 在第 46 行，`read_image: 'read',` 在原第 56 行；
     - `TOOL_TITLE_KEYS` 在第 78 行，`read_image: 'tool.title.readImage',` 在原第 86 行。
     - `ToolTitleKey` 类型为 `Extract<LocaleKeysOf<'conversation'>, ...>`，键集由 `locales.ts` 的 `zh` 字典推导，因此同步补齐 `zh` 后 TS 类型自洽。
   - 补充：`read` 属于 `FILE_PATH_VARIANTS`（`read`/`write`/`edit`），摘要逻辑优先读取参数 `file_path`。`read_video`/`read_audio`/`read_pdf`/`load_media` 都带 `file_path`，因此标题旁还能显示可点击路径；`view_video`/`listen_audio` 参数名是 `path`，标题不受影响（副标题回退到普通摘要）。

2. `tool.title.*` 文案**不在**各包 `locale/*.json` 里（那些文件只有 `meta.title`/`meta.description`），而是使用 **`conversation` 命名空间**内联打包：
   - 运行时位置：`dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js` 中的扁平键字典，如 `"tool.title.readImage":`读取图片`` / `"tool.title.readImage":`Read image``，共 8 种语言：`zh`、`en`、`ja`、`es`、`fr`、`de`、`ru`、`pt`。
   - 源码位置：`dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts`（`'tool.title.readImage': '...'`，`export const zh` 为 key-set source of truth）。
   - 本补丁在 `readImage` 条目后追加 `readVideo` / `readAudio` / `readPdf` / `readMedia` 四个键；其它语言按 `readImage` 风格补齐（ja：動画を読み取り/音声を読み取り/PDFを読み取り/メディアを読み取り；es：Leer video/Leer audio/Leer PDF/Leer medios；fr：Lire la vidéo/Lire l'audio/Lire le PDF/Lire le média；de：Video lesen/Audio lesen/PDF lesen/Medien lesen；ru：Читать видео/Читать аудио/Читать PDF/Читать медиа；pt：Ler vídeo/Ler áudio/Ler PDF/Ler mídia）。

## 修改的文件（共 4 个，前 2 个决定运行时行为）

- `dsh/node_modules/@deepseek-ai/dsh-client-ui-tool/lib/client.js`（运行时生效）
- `dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js`（运行时生效）
- `dsh/node_modules/@deepseek-ai/dsh-client-ui-tool/src/client/tool/models/tool-call-model.ts`（源一致性）
- `dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts`（源一致性）

`files/` 下保存了这 4 个文件的 unified diff；`manifest.json` 记录版本、映射、各语言文案以及补丁前后每个文件与 `app.asar` 的 sha256。

## 使用方法（使用系统 Node.js，>= 18）

> 请用独立的 `node` 命令执行（不要在 Electron 进程内执行，避免 Electron 对 `.asar` 的 fs 路径拦截）。

`apply.mjs` 通过 `@electron/asar` 重建归档。解析方式按优先级：
1. `--asar-lib <@electron/asar 包目录或其 lib/asar.js 路径>` 或环境变量 `DSH_ASAR_LIB`；
2. 仓库本地已安装的 `@electron/asar`；
3. 系统临时目录下已有的 `dsh-asar-tool/node_modules/@electron/asar/lib/asar.js`（若存在）。

如果本机还没有 `@electron/asar`，可在任意临时目录执行 `npm install --prefix <dir> @electron/asar` 后传 `--asar-lib <dir>/node_modules/@electron/asar/lib/asar.js`。

```bash
# 1) 只读检查/演练（不写入 app.asar，会做完整构建与全条目校验）
node kernel-patch/apply.mjs --check --asar-lib <path-to-asar-lib/asar.js>

# 2) 正式应用（自动先备份、校验备份 hash、构建、校验 23208 个条目、语法检查、写入、复核安装 hash）
node kernel-patch/apply.mjs --asar-lib <path-to-asar-lib/asar.js>

# 若 app.asar 不在默认位置，可额外指定：
#   --asar "<DSH resources>/app.asar"  或环境变量 DSH_APP_ASAR

# 3) 回滚（从备份目录或备份文件恢复）
node kernel-patch/apply.mjs --rollback ~/.dsh/backups/tool-read-titles-<timestamp>
```

### 默认查找路径（不写死个人目录）
- Windows：`%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app.asar`（或 `%ProgramFiles%\...`）；
- macOS：`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar`；
- Linux：`/opt/DeepSeek Harness/resources/app.asar`、`/usr/lib/deepseek-harness/resources/app.asar`；
- 备份根目录：默认 `~/.dsh/backups`（可用 `--backup-root` 指定）。

## 备份、幂等与回滚细节

- **先备份后写入**：每次应用会创建 `<backupRoot>/tool-read-titles-<ISO时间戳>/`，其中包含：
  - `app.asar.before-tool-read-titles`：完整原始 `app.asar` 备份（复制后立即校验 sha256 与写入前源文件一致，不一致则中止、绝不动 `app.asar`）；
  - `original-files/`：4 个被改文件的原始内容副本；
  - `backup-meta.json`：原始/补丁 sha256 与文件清单。
- **幂等**：如果检测到 4 个标题键映射已完整存在，脚本直接返回 `alreadyApplied: true` 并退出（不写盘、不重复备份）；若检测到半补丁状态则报错并提示先回滚。
- **最小差异校验**：重建时保留原归档每个条目的 `unpacked` / `executable` 标志与插入顺序，复用 `app.asar.unpacked` 中原有解包文件（不会改动 `resources/app.asar.unpacked`）。写入前对比新归档全部 23,208 个文件条目：除预期 4 个文件外其余条目的 size、`unpacked` 标志及 `integrity.hash` 必须完全一致，4 个目标文件的 sha256 必须等于预期补丁内容。
- **语法检查**：对补丁后的两个运行时 `lib/client.js` 执行 `node --check`。
- **原子替换与回退**：优先在同目录写临时文件后 `rename` 原子替换；若运行中的 Electron 占用 `app.asar` 导致 rename 失败（Windows 实测如此），脚本安全清理临时文件后回退为原位覆写（`in-place-overwrite`），写后立即复核 `app.asar` sha256，不一致会自动恢复备份。

## 重启要求（必须）

修改落盘只是文件层面生效：**运行中的 Electron 已缓存旧 ASAR 头与已加载模块，必须完全退出 DeepSeek Harness（包括托盘后台进程，不是仅刷新页面或关窗口）再重新打开**，新的标题映射才会生效。脚本不会自行杀进程或重启 DSH。

## 风险与未验证边界

- 运行中的旧进程缓存了旧偏移表：在原位覆写（非原子 rename）之后、完全重启之前，若旧进程首次懒加载尚未加载过、且偏移位于变更文件之后的模块，理论上可能按旧偏移读到错位字节而报错。建议打完补丁后**尽快正常完全重启 DSH**（本机此前 video-input/all-modality 内核补丁也是原位写入后重启加载成功的）。
- 内核改动会让本方案工具出现在通用 `read` 行族中（浏览图标 + 标题 + `file_path` 摘要），不实现自定义卡片或特殊图标；原生 `read_image` 的卡片详情样式（图片预览卡）不会应用到视频/PDF，仅行标题与变体一致。
- 补丁文件中的源码 `.ts` 仅做一致性同步，DSH 运行时只加载 `lib/client.js`。
- 当前会话内尚未重启 Electron 实测界面渲染；已完成归档级、文件级 sha256/integrity 全量核对、`node --check` 语法校验、从补丁后归档提取代码执行 `classifyTool`/`toolTitleKey` 的探针验证（6 个工具全部返回 `read` 与对应 title key），以及 8 语言 32 条文案存在性验证。
