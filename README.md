# dsh-multimodal-support

Native video and audio input for **OpenCode Go**, **Kimi Code**, **Xiaomi MiMo**, and **MiniMax** routes in [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness), without modifying DSH core files.

[English](README.md) | [中文](README.zh.md)

GitHub topics: `dsh-plugin` · `deepseek-harness` · `multimodal`

## What it does

- Converts referenced local media into **protocol-native** content parts at the request boundary: `video_url` / `input_audio` for OpenAI Chat Completions, `input_video` / `input_audio` for OpenAI Responses, `type: "video"` base64 blocks for Anthropic Messages, and `inlineData` for Google generateContent.
- Registers model-callable **`load_media`** (one unified interface; the kind is chosen from the extension) plus the specialized **`view_video`** and **`listen_audio`** tools so the agent can pull supported local media into the model natively.
- Makes the **composer native-first**: when the session's current route and model bridge the chosen audio/video kind, the plugin's media button and the composer's default file picker stage the file under `<DSH_HOME>/dsh-multimodal-uploads/` and insert a native path mention instead of a generic file draft. The request bridge turns that mention into the native media part on send. For models that do not bridge the kind, the picker falls back to DSH's normal file-draft flow.
- Provides **live settings forms on the Plugins page** (no restart needed) plus a per-conversation `x-opencode-session` header component.

## Components (both enabled by default)

The bundle installs two separate plugin rows with matching `dsh-` names, distinct icons and descriptions, and independent settings:

| Row id | Module specifier | Default | Purpose |
| --- | --- | --- | --- |
| `dsh-multimodal` | `dsh-multimodal-support/multimodal` | **Enabled** | Media bridge, `load_media` / `view_video` / `listen_audio`, native-first composer intake |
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
| `attachToolResults` | `true` | boolean | Convert `load_media` / `view_video` / `listen_audio` markers on tool results into native parts. |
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

Duration parsing is pure JavaScript (no ffmpeg/ffprobe dependency): MP4/M4A/MOV `mvhd`, AVI `avih`, WAV `fmt`/`data` byte rate, MP3 frame walk, and AAC ADTS frames. All 16 settings apply to automatic bridging, native composer intake, and the `load_media` / `view_video` / `listen_audio` tools.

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
dsh plugin --profile web add https://github.com/ayst-z/dsh-multimodal-support/releases/download/v1.0.0/dsh-multimodal-support-1.2.0.tgz
```

Use `--profile desktop` for desktop profile users.

## Built-in model & format support

- Bridge dispatch is automatic per request URL: `/chat/completions` → Chat Completions parts; `/responses` → Responses parts; `/messages` → Anthropic `type: "video"` blocks; `/models/<id>:generateContent` and `:streamGenerateContent` → Google `inlineData`.
- Media bytes are rewritten only for HTTPS `POST` requests on hosts in `targetHosts` (defaults: `opencode.ai`, `api.kimi.com`, `api.xiaomimimo.com`, `api.minimax.cn`) to the four endpoint families above, and only when the model id is in the video/audio allowlist.
- Video allowlist (23 ids): OpenCode routes `glm-5.3-flash`, `kimi-k3`, `kimi-k3.1-pro`, `kimi-k3.1-pro-fast`, `kimi-k3.2-flash`, `mimo-v2.6-flash`, `mimo-v2.6-pro`, `mimo-v2.6-pro-ultraspeed`, `minimax-m3`, `minimax-m3.1-flash`, `minimax-m4`, `qwen3.8-max`, `qwen3.8-flash`, `qwen3.7-plus`, `qwen4-max`, `gemini-4-argon`, `step-5`; Kimi Code `kimi-for-coding`, `kimi-for-coding-highspeed`, `k3`, `k3.1-pro`, `k3.1-pro-highspeed`, `k3.2-flash`. Xiaomi MiMo and direct MiniMax routes reuse the same ids (case-insensitive).
- Audio allowlist (4 ids): `mimo-v2.6-flash`, `mimo-v2.6-pro`, `mimo-v2.6-pro-ultraspeed` (Chat Completions `input_audio` / Responses `input_audio`), and `gemini-4-argon` (Google `inlineData`). Extend both lists with `extraVideoModels` / `extraAudioModels`.
- Formats: `.mp4`, `.mov`, `.avi` video; `.mp3`, `.wav`, `.m4a`, `.aac` audio. The same limits apply to uploaded attachment handles, scanned local paths, native composer intake, and `load_media` / `view_video` / `listen_audio` tool results.
- **Native-first composer intake:** the composer's hidden default file input is widened with the media extensions above, so supported audio/video can be chosen from the default composer instead of only through the plugin's own button. Both the default picker and the plugin button POST the chosen bytes to the plugin's owner-authenticated same-origin route `/api/dsh-multimodal/media` (`GET ?sessionId=...` reports which kinds the session's current route/model can bridge). The route applies the same allowlists and size/duration limits, stores a byte-for-byte copy under `<DSH_HOME>/dsh-multimodal-uploads/<first-16-hex-of-sha256>/<sanitized-name>`, and returns the absolute path. The client inserts it as a quoted path mention (`@"<path>"`); on send, `autoScanUserPaths` turns it into the protocol-native part and guidance. When the route reports `unsupported` (model or route does not bridge that kind), the picker falls back to DSH's normal file-draft flow. Images and other non-media files still use DSH's normal handling.
- **Unified model interface `load_media`:** one tool for every bridged kind. It accepts MP4/MOV/AVI video or MP3/WAV/M4A/AAC audio paths (absolute or session-working-directory relative, including composer-staged files), detects the kind from the extension, enforces the same route/model allowlists plus size and duration limits, and returns a tool marker that the request bridge converts into a native part on the next request. `view_video` and `listen_audio` remain available as kind-specific shortcuts.
- PDF is intentionally not bridged: DSH/pi-ai does not serialize PDF content parts and this plugin only carries audio/video bytes. Model settings therefore leave the `pdf` input checkbox unchecked; enable it only after adding real PDF transport.

## Privacy and security

- No telemetry, analytics, remote config, or runtime dependencies, and no install-time scripts.
- Media bytes leave the machine only in HTTPS `POST` requests to the bridged endpoint families on hosts in `targetHosts` for enabled models, under the configured size, duration, and total-budget limits. Auxiliary-purpose LLM calls (titles, compaction) and HTTP URLs in text are never scanned for local files to upload.
- Bridge logs record only model id and attached media part count — never API keys, headers, prompt text, or file paths.
- Native composer staging writes a plugin-owned copy under `<DSH_HOME>/dsh-multimodal-uploads/` only after the owner-authenticated same-origin intake route accepts the kind for the session's current route/model. Staged copies are local files kept until you delete them; the bridge then handles the returned path like any other local media path.
- See [PRIVACY.md](PRIVACY.md) for the full data-flow and pre-publication audit.

## Development

```sh
npm install   # installs devDependencies (only @deepseek-ai/schemastery, for Config schema tests)
npm test
```

License: [MIT](LICENSE) © 2026 ayst-z. All runtime and client code is original.
