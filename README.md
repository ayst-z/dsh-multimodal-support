# dsh-multimodal-support

Native video and audio input for **OpenCode Go**, **Kimi Code**, **Xiaomi MiMo**, and **MiniMax** routes in [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness), without modifying DSH core files.

[English](README.md) | [中文](README.zh.md)

GitHub topics: `dsh-plugin` · `deepseek-harness` · `multimodal`

## What it does

- Converts referenced local media into **protocol-native** content parts at the request boundary: `video_url` / `input_audio` for OpenAI Chat Completions, `input_video` / `input_audio` for OpenAI Responses, `type: "video"` base64 blocks for Anthropic Messages, and `inlineData` for Google generateContent.
- Registers model-callable **`read_video`** and **`read_audio`** tools at the same level and in the same style as the built-in `read_image` (one `file_path` argument, a `<path>/<type>/<content>` envelope, and a route-declared modality gate), plus the generic **`load_media`** tool and the legacy `view_video` / `listen_audio` aliases.
- Uses DSH's **native upload interface for composer audio/video**: the composer's built-in file picker is widened with the media extensions, and the plugin media button calls the same `conversation.createDrafts` → DSH `fileUpload` pipeline as images. DSH's own attachment rail renders the pending video/audio card (icon, name, size, upload progress); on send, when the session's current route and model bridge that kind, the request bridge reads the uploaded file and turns it into the protocol-native media part. Models that do not bridge the kind keep the ordinary DSH file attachment.
- Provides **live settings forms on the Plugins page** (no restart needed) plus a per-conversation `x-opencode-session` header component.

## Components (both enabled by default)

The bundle installs two separate plugin rows with matching `dsh-` names, distinct icons and descriptions, and independent settings:

| Row id | Module specifier | Default | Purpose |
| --- | --- | --- | --- |
| `dsh-multimodal` | `dsh-multimodal-support/multimodal` | **Enabled** | Media bridge, `read_video` / `read_audio` / `load_media` tools, composer audio/video intake through DSH native upload |
| `dsh-opencode-session-header` | `dsh-multimodal-support/opencode-session-header` | **Enabled** | Per-session `x-opencode-session` header on OpenCode Go routes |

You can toggle each component on/off in **Plugins**, and configure each via its settings card.

## Settings (UI + YAML)

Settings are available in three places: **Settings dialog left sidebar → `Multimodal Support` / `多模态支持`** (`settings.section`, with Bridge and Session-header tabs), **Plugins → the `dsh-multimodal-support` bundle detail page** (tabbed form between description and rows via `plugins.bundle.config`), and **each component row’s `Configure` button** (`plugins.row.config`). Edit fields and click **Save settings**.

- Every setting below is declared `.volatile()` in its `Config` schema: saving updates live request handling **immediately without remounting or restarting DSH**, and persists through DSH's configuration editor to the profile patch file.
- Leaving a field blank (or using its reset button) reverts it to the composition layer / schema default.
- Equivalent manual YAML override in profile `cordis.patch.yml` (replaces `config` wholesale — restate all fields you override):

```yaml
- id: dsh-multimodal
  config:
    maxVideoDurationSeconds: 120
    maxVideoSizeMiB: 30
    includeHistory: false
- id: dsh-opencode-session-header
  config:
    prefix: ses_dsh_
```

### `dsh-multimodal` — bridge settings (16 options)

| Key | Default | Range / type | Meaning |
| --- | --- | --- | --- |
| `enableBridge` | `true` | boolean | Master switch for request-body bridging (also gates the media tools). |
| `autoScanUserPaths` | `true` | boolean | Scan local media paths in user messages and attach them. |
| `attachUserAttachments` | `true` | boolean | Convert DSH `[File ...]` attachment handles in user messages. |
| `attachToolResults` | `true` | boolean | Convert `read_video` / `read_audio` / `load_media` (and legacy `view_video` / `listen_audio`) tool results into native parts. |
| `injectGuidance` | `true` | boolean | Append native-perception guidance to the system prompt on converted requests. |
| `includeHistory` | `true` | boolean | Include earlier user turns. When `false`, only the latest user turn's media and current-turn tool results are inlined (less re-uploading). |
| `targetHosts` | `['opencode.ai', 'api.kimi.com', 'api.xiaomimimo.com', 'api.minimax.cn']` | string[] | HTTPS hostnames allowed to receive media bytes. Adding a host authorizes sending local media to it. |
| `maxVideoSizeMiB` | `40` | 0–4096 MiB | Per-video raw size limit. `0` = unlimited. |
| `maxAudioSizeMiB` | `20` | 0–1024 MiB | Per-audio raw size limit. `0` = unlimited. |
| `maxVideoDurationSeconds` | `600` | 0–86400 s | Per-video duration limit (parsed from container headers). `0` = unlimited. |
| `maxAudioDurationSeconds` | `1800` | 0–86400 s | Per-audio duration limit. `0` = unlimited. |
| `allowUnknownDuration` | `false` | boolean | When a duration limit is active (>0), allow media whose duration header cannot be parsed. |
| `maxTotalMediaSizeMiB` | `80` | 0–1024 MiB | Combined raw media byte budget per request; excess media beyond the budget is skipped. `0` = unlimited. |
| `extraVideoModels` | `[]` | string[] | Extra model ids treated as video-capable in addition to the built-in list. |
| `extraAudioModels` | `[]` | string[] | Extra model ids treated as audio-capable (`input_audio`) in addition to MiMo defaults. |
| `disabledModels` | `[]` | string[] | Model ids excluded from media bridging and media tools even if in allowlists. |

Duration parsing is pure JavaScript (no ffmpeg/ffprobe dependency): MP4/M4A/MOV `mvhd`, AVI `avih`, WAV `fmt`/`data` byte rate, MP3 frame walk, and AAC ADTS frames. All 16 settings apply to automatic bridging and the media tools (`read_video`, `read_audio`, `load_media`, and legacy aliases).

### `dsh-opencode-session-header` — header settings (5 options)

| Key | Default | Meaning |
| --- | --- | --- |
| `providers` | `['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']` | Route names that receive the per-session header. |
| `matchHost` | `'opencode.ai/inference/go'` | Also apply when `baseURL` contains this substring (`''` disables host matching). |
| `header` | `'x-opencode-session'` | Header name. |
| `prefix` | `'ses_dsh_'` | Prefix before the sanitized session id. |
| `traceFile` | `''` (off) | Optional local JSON-lines debug log (`provider`, `baseURL`, header `value` only). |

For OpenCode Go auxiliary calls without a conversation `sessionId` (e.g. session-title generation), keep a static fallback header on each route so the gateway never rejects them with `MissingSessionID`:

```yaml
headers:
  x-opencode-session: ses_dsh_static_fallback
```

## Requirements

- DSH version satisfying `engines.dsh`: `^0.3.0-rc.4` (verified on `0.3.0-rc.4`).
- Configured provider routes with your own credentials: OpenAI Chat Completions (`opencode-go`, `kimi-coding`), OpenAI Responses (`xiaomi`), Anthropic Messages (`opencode-go-messages`, `minimax`), Google generateContent (`opencode-go-google`). The plugin does not create providers or read credentials.

## Install

```sh
dsh plugin --profile web add github:ayst-z/dsh-multimodal-support
# or prebuilt release tarball
dsh plugin --profile web add https://github.com/ayst-z/dsh-multimodal-support/releases/download/v1.0.0/dsh-multimodal-support-1.3.0.tgz
```

Use `--profile desktop` for desktop profile users.

## Built-in model & format support

- Bridge dispatch is automatic per request URL: `/chat/completions` → Chat Completions parts; `/responses` → Responses parts; `/messages` → Anthropic `type: "video"` blocks; `/models/<id>:generateContent` and `:streamGenerateContent` → Google `inlineData`.
- Media bytes are rewritten only for HTTPS `POST` requests on hosts in `targetHosts` (defaults: `opencode.ai`, `api.kimi.com`, `api.xiaomimimo.com`, `api.minimax.cn`) to the four endpoint families above, and only when the model id is in the video/audio allowlist.
- Video allowlist (23 ids): OpenCode routes `glm-5.3-flash`, `kimi-k3`, `kimi-k3.1-pro`, `kimi-k3.1-pro-fast`, `kimi-k3.2-flash`, `mimo-v2.6-flash`, `mimo-v2.6-pro`, `mimo-v2.6-pro-ultraspeed`, `minimax-m3`, `minimax-m3.1-flash`, `minimax-m4`, `qwen3.8-max`, `qwen3.8-flash`, `qwen3.7-plus`, `qwen4-max`, `gemini-4-argon`, `step-5`; Kimi Code `kimi-for-coding`, `kimi-for-coding-highspeed`, `k3`, `k3.1-pro`, `k3.1-pro-highspeed`, `k3.2-flash`. Xiaomi MiMo and direct MiniMax routes reuse the same ids (case-insensitive).
- Audio allowlist (4 ids): `mimo-v2.6-flash`, `mimo-v2.6-pro`, `mimo-v2.6-pro-ultraspeed` (Chat Completions `input_audio` / Responses `input_audio`), and `gemini-4-argon` (Google `inlineData`). Extend both lists with `extraVideoModels` / `extraAudioModels`.
- Formats: `.mp4`, `.mov`, `.avi` video; `.mp3`, `.wav`, `.m4a`, `.aac` audio. The same limits apply to uploaded attachment handles, scanned local paths, and the media tool results.
- **Audio/video uploads use DSH's native upload interface:** the composer's hidden default file input is widened with the media extensions above, so audio/video can be chosen from the default composer as well as from the plugin's own media button. Both paths call the same `conversation.createDrafts` → DSH `fileUpload` pipeline that images and other files use. The pending attachment is displayed by DSH's own attachment rail (video/audio type icon, name, size, upload progress), and nothing is sent to a plugin-specific endpoint or staged in a plugin directory. When the message is sent, DSH stores normal durable `file` blocks; for an enabled route, model, and kind the request bridge verifies the stored attachment (path inside DSH's attachment store, byte count and SHA-256 prefix) and attaches it as a protocol-native media part plus perception guidance. When the route or model does not bridge that kind, the file remains an ordinary DSH attachment available to file tools.
- **Native-style media tools (`read_video`, `read_audio`, `load_media`):** `read_video` and `read_audio` mirror the built-in `read_image` — one `file_path` argument (absolute or session-working-directory relative), a `<path>…</path><type>video|audio</type><content>…</content>` envelope, and a capability gate. They require the route/model to be enabled for the media kind in this plugin **and** to declare that kind in its resolved `inputModalities` (the same contract `read_image` uses), plus the configured size and duration limits. On the next request the bridge replaces the internal tool marker with the native media part (the marker is stripped from the model-visible envelope). `load_media` is a generic convenience that picks the kind from the file extension and accepts `file_path` (or legacy `path`); `view_video` and `listen_audio` remain legacy kind-specific aliases. Files attached from the composer can be read by any of these tools from their saved path.
- PDF is intentionally not bridged: DSH/pi-ai does not serialize PDF content parts and this plugin only carries audio/video bytes. Model settings therefore leave the `pdf` input checkbox unchecked; enable it only after adding real PDF transport.

## Privacy and security

- No telemetry, analytics, remote config, or runtime dependencies, and no install-time scripts.
- Media bytes leave the machine only in HTTPS `POST` requests to the bridged endpoint families on hosts in `targetHosts` for enabled models, under the configured size, duration, and total-budget limits. Auxiliary-purpose LLM calls (titles, compaction) and HTTP URLs in text are never scanned for local files to upload.
- Bridge logs record only model id and attached media part count — never API keys, headers, prompt text, or file paths.
- Composer audio/video is uploaded through DSH's own native file-upload service into DSH's attachment store; the plugin adds no upload endpoint, no extra copy, and no separate staging directory. Media tool results expose a clean `<path>/<type>/<content>` envelope to the model after the internal tool marker is stripped.
- See [PRIVACY.md](PRIVACY.md) for the full data-flow and pre-publication audit.

## Development

```sh
npm install   # installs devDependencies (only @deepseek-ai/schemastery, for Config schema tests)
npm test
```

License: [MIT](LICENSE) © 2026 ayst-z. All runtime and client code is original.
