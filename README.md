# dsh-multimodal-support

Native video and audio input for **OpenCode Go** and **Kimi Code** models in [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness), without patching DSH core files.

[English](README.md) | [中文](README.zh.md)

## What it does

- Converts referenced local media into OpenAI-compatible native content parts (`video_url` data URIs and `input_audio` base64) right before the request leaves DSH.
- Registers two model-callable tools — **`view_video`** and **`listen_audio`** — so the agent can attach a local video or audio file itself and perceive it directly on the next model step.
- Adds a composer **media picker button** next to the input box for uploading media through DSH's normal attachment drafts.
- Injects a stable **per-conversation `x-opencode-session` header** for OpenCode Go routes that were configured with a manual `api` block (where pi-ai's built-in session header wrapper is bypassed).

The plugin does **not** transcribe audio, extract video frames, or run a local proxy server. It rewrites only matching `/chat/completions` request bodies in place at the HTTP fetch boundary.

## Components (both enabled by default)

One bundle package installs two independently switchable rows in **Plugins**:

| Row id | Default | Function |
| --- | --- | --- |
| `multimodal` | **Enabled** | Native media request bridge, `view_video` / `listen_audio` tools, composer media button |
| `opencode-session-header` | **Enabled** | Per-session `x-opencode-session` header on OpenCode Go chat, Responses, Messages, and Google routes |

Disable either row in **Plugins** (or with `plugin_manager`) if you only need the other. They do not depend on each other.

## Requirements

- DSH version satisfying `engines.dsh`: `^0.3.0-rc.4` (verified on `0.3.0-rc.4`).
- An OpenAI Chat Completions route pointing to `https://opencode.ai/inference/go/openai/v1` (provider id `opencode-go` for the tools) or `https://api.kimi.com/coding/v1` (provider id `kimi-coding` for `view_video`).
- A model from the supported lists below. This plugin does not create providers, routes, or API credentials.

For OpenCode Go auxiliary requests that have no conversation session id (for example session-title generation), keep a static fallback header on each OpenCode Go route so the gateway never rejects them with `MissingSessionID`:

```yaml
# In your llm-pi-ai provider configuration (e.g. profile cordis.patch.yml)
headers:
  x-opencode-session: ses_dsh_static_fallback
```

When `opencode-session-header` is enabled, requests that carry a conversation `sessionId` get that header replaced with a stable per-conversation value (`ses_dsh_<session-id>`). Auxiliary requests without a `sessionId` keep the static route header.

## Install

From GitHub:

```sh
dsh plugin --profile web add github:ayst-z/dsh-multimodal-support
```

(Use `--profile desktop` if your profile is `desktop`.)

From a prebuilt release tarball:

```sh
dsh plugin --profile web add https://github.com/ayst-z/dsh-multimodal-support/releases/download/v1.0.0/dsh-multimodal-support-1.0.0.tgz
```

Or in DSH open **Plugins → Add plugin** and install the repository or local directory. Both components activate by default without a restart when HMR is enabled.

## Supported models

**Video (`video_url`):**

- OpenCode Go `/chat/completions` (`opencode-go` route): `glm-5.3-flash`, `kimi-k3`, `kimi-k3.1-pro`, `kimi-k3.1-pro-fast`, `mimo-v2.6-flash`, `mimo-v2.6-pro`, `minimax-m3.1-flash`, `minimax-m4`, `step-5`.
- Kimi Code `/chat/completions` (`kimi-coding` route): `kimi-for-coding`, `kimi-for-coding-highspeed`, `k3`, `k3.1-pro`, `k3.1-pro-highspeed`, `k3.2-flash` (`k3-256k` is not included).

**Audio (`input_audio`):**

- OpenCode Go `mimo-v2.6-flash` and `mimo-v2.6-pro` only. Audio `input_audio.data` is sent as raw base64.

Formats: `.mp4`, `.mov`, `.avi` for video; `.mp3`, `.wav`, `.m4a`, `.aac` for audio. Inline limits are **40 MiB per video** and **20 MiB per audio** file. Files that exceed the limits or fail verification are left untouched (not sent natively).

## Usage

1. **Mention a local path in chat.** Write a local media path in your message — `@path/to/clip.mp4`, a quoted `@"path/to/voice note.mp3"` path with spaces, a Markdown link, or an absolute path. When the current model is in the allowlist, the bridge attaches the file natively to the request. The path text stays in your message.
2. **Let the agent inspect media itself.** Ask the agent to use `view_video({ path })` or `listen_audio({ path })`. The tool result carries a `[dsh-multimodal-support:media-tool]` marker that the bridge turns into a native media part on that `tool` message. Model and extension checks run before the file is read.
3. **Use the composer button.** Click the media button to the left of the composer input and pick media files. They go through DSH's standard upload pipeline; DSH file handles in the resulting message are verified against the attachment store (path containment, byte count, and SHA-256 prefix) before being inlined.

Session titles, compaction summaries, and other auxiliary LLM calls (calls carrying an LLM `purpose`) are never scanned for local media paths. HTTP/HTTPS URLs inside prose are never treated as local files to upload.

## Configuration

Both rows accept `config` in `cordis.patch.yml` overrides. Patch overrides replace `config` wholesale, so restate all fields you want.

**`multimodal`**: no required options. `mode` is `multimodal`.

**`opencode-session-header`**:

| Field | Default | Meaning |
| --- | --- | --- |
| `providers` | `['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']` | Route names whose requests receive the header |
| `matchHost` | `'opencode.ai/inference/go'` | Also apply when `baseURL` contains this substring (empty string disables host matching) |
| `header` | `'x-opencode-session'` | Header name |
| `prefix` | `'ses_dsh_'` | Prefix before the sanitized session id |
| `traceFile` | `''` (off) | Optional local log file path for header debugging; writes one JSON line per rewritten header (`provider`, `baseURL`, header `value`) |

## Privacy and security

- No telemetry, analytics, remote config, or third-party endpoints. Zero runtime npm dependencies and no install scripts.
- Media bytes leave the machine **only** inside an HTTPS `POST .../chat/completions` request to `opencode.ai` or `api.kimi.com` for an allowlisted model, and only when the user message referenced a readable local media path, a DSH attachment handle matched a media file, or a tool marker from this plugin was present.
- Bridge logs record only the model id and number of attached media parts. They never log API keys, headers, prompt text, or local file paths.
- `x-opencode-session` header values contain only a sanitized session identifier, never prompt content.
- See [PRIVACY.md](PRIVACY.md) for the full data-flow and privacy review.

## Development

No build step is required; plain ES modules run directly.

```sh
node --check index.js && node --check media.js && node --check session.js && node --check client.js
node --test
npm pack --dry-run
```

Main files:

- `index.js` — plugin entry, fetch bridge mounting, working-directory context, `view_video` and `listen_audio` tool definitions.
- `media.js` — allowlists, media readers and integrity checks, request body transformation, fetch wrapper.
- `session.js` — `llm-pi-ai/request-headers` waterfall listener for per-session OpenCode session headers.
- `client.js` — composer media picker button.

## License

[MIT](LICENSE) © 2026 ayst-z. All runtime and client code in this repository is original.
