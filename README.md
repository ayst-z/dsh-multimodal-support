# dsh-multimodal-support

Native video and audio input for **OpenCode Go** and **Kimi Code** models in [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness), without modifying DSH core files.

[English](README.md) | [中文](README.zh.md)

GitHub topics: `dsh-plugin` · `deepseek-harness` · `multimodal`

## What it does

- Converts referenced local media into OpenAI-compatible native content parts (`video_url` data URIs and `input_audio` base64) at the request boundary.
- Registers model-callable **`view_video`** and **`listen_audio`** tools so the agent can attach local media itself.
- Adds a composer **media picker button** that uploads through DSH's normal attachment drafts.
- Provides **live settings forms on the Plugins page** (no restart needed) plus a per-conversation `x-opencode-session` header component.

## Components (both enabled by default)

The bundle installs two separate plugin rows with matching `dsh-` names, distinct icons and descriptions, and independent settings:

| Row id | Module specifier | Default | Purpose |
| --- | --- | --- | --- |
| `dsh-multimodal` | `dsh-multimodal-support/multimodal` | **Enabled** | Media bridge, `view_video` / `listen_audio`, composer media button |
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
| `attachToolResults` | `true` | boolean | Convert `view_video` / `listen_audio` markers on tool results into native parts. |
| `injectGuidance` | `true` | boolean | Append native-perception guidance to the system prompt on converted requests. |
| `includeHistory` | `true` | boolean | Include earlier user turns. When `false`, only the latest user turn's media and current-turn tool results are inlined (less re-uploading). |
| `targetHosts` | `['opencode.ai', 'api.kimi.com']` | string[] | HTTPS hostnames allowed to receive media bytes. Adding a host authorizes sending local media to it. |
| `maxVideoSizeMiB` | `40` | 0–4096 MiB | Per-video raw size limit. `0` = unlimited. |
| `maxAudioSizeMiB` | `20` | 0–1024 MiB | Per-audio raw size limit. `0` = unlimited. |
| `maxVideoDurationSeconds` | `600` | 0–86400 s | Per-video duration limit (parsed from container headers). `0` = unlimited. |
| `maxAudioDurationSeconds` | `1800` | 0–86400 s | Per-audio duration limit. `0` = unlimited. |
| `allowUnknownDuration` | `false` | boolean | When a duration limit is active (>0), allow media whose duration header cannot be parsed. |
| `maxTotalMediaSizeMiB` | `80` | 0–1024 MiB | Combined raw media byte budget per request; excess media beyond the budget is skipped. `0` = unlimited. |
| `extraVideoModels` | `[]` | string[] | Extra model ids treated as video-capable in addition to the built-in list. |
| `extraAudioModels` | `[]` | string[] | Extra model ids treated as audio-capable (`input_audio`) in addition to MiMo defaults. |
| `disabledModels` | `[]` | string[] | Model ids excluded from media bridging and media tools even if in allowlists. |

Duration parsing is pure JavaScript (no ffmpeg/ffprobe dependency): MP4/M4A/MOV `mvhd`, AVI `avih`, WAV `fmt`/`data` byte rate, MP3 frame walk, and AAC ADTS frames. All 16 settings apply to both automatic bridging and the `view_video` / `listen_audio` tools.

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
- Configured OpenAI Chat Completions provider routes for `https://opencode.ai/inference/go/openai/v1` (`opencode-go`) or `https://api.kimi.com/coding/v1` (`kimi-coding`) with your own API credentials. The plugin does not create providers or read credentials.

## Install

```sh
dsh plugin --profile web add github:ayst-z/dsh-multimodal-support
# or prebuilt release tarball
dsh plugin --profile web add https://github.com/ayst-z/dsh-multimodal-support/releases/download/v1.0.0/dsh-multimodal-support-1.0.0.tgz
```

Use `--profile desktop` for desktop profile users.

## Built-in model & format support

- Video: OpenCode Go `glm-5.3-flash`, `kimi-k3`, `kimi-k3.1-pro`, `kimi-k3.1-pro-fast`, `kimi-k3.2-flash`, `mimo-v2.6-flash`, `mimo-v2.6-pro`, `minimax-m3.1-flash`, `minimax-m4`, `step-5`; Kimi Code `kimi-for-coding`, `kimi-for-coding-highspeed`, `k3`, `k3.1-pro`, `k3.1-pro-highspeed`, `k3.2-flash` (`k3-256k` not included).
- Audio: OpenCode Go `mimo-v2.6-flash` and `mimo-v2.6-pro` (`input_audio.data` raw base64).
- Formats: `.mp4`, `.mov`, `.avi` video; `.mp3`, `.wav`, `.m4a`, `.aac` audio.
- Media bridge covers `/chat/completions` on configured `targetHosts` only (Responses, Messages, and Google endpoints are not media-rewritten; `opencode-session-header` still applies to them).

## Privacy and security

- No telemetry, analytics, remote config, or runtime dependencies, and no install-time scripts.
- Media bytes leave the machine only in HTTPS `POST .../chat/completions` requests to hosts in `targetHosts` for enabled models, under the configured size, duration, and total-budget limits. Auxiliary-purpose LLM calls (titles, compaction) and HTTP URLs in text are never scanned for local files to upload.
- Bridge logs record only model id and attached media part count — never API keys, headers, prompt text, or file paths.
- See [PRIVACY.md](PRIVACY.md) for the full data-flow and pre-publication audit.

## Development

```sh
npm install   # installs devDependencies (only @deepseek-ai/schemastery, for Config schema tests)
npm test
```

License: [MIT](LICENSE) © 2026 ayst-z. All runtime and client code is original.
