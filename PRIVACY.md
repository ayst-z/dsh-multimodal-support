# Privacy and security review

Scope: `dsh-multimodal-support` version `1.3.0` — host entries (`multimodal.js`, `opencode-session-header.js`, `media.js`, `session.js`, `options.js`, `duration.js`), client (`client.js`), and manifest/patch.

## 1. Data that can leave the machine

| Data | Destination | Trigger | Conditions enforced in code |
| --- | --- | --- | --- |
| Local audio/video bytes | HTTPS hosts in `targetHosts` (defaults `opencode.ai`, `api.kimi.com`, `api.xiaomimimo.com`, `api.minimax.cn`), paths ending `/chat/completions`, `/responses`, `/messages`, or `/models/<id>:generateContent` / `:streamGenerateContent` | Outgoing `POST` request body rewrite by the fetch bridge | `enableBridge` true; model id in enabled video/audio allowlists and not in `disabledModels`; `purpose` undefined; per-file size within `maxVideoSizeMiB` / `maxAudioSizeMiB`; duration within `maxVideoDurationSeconds` / `maxAudioDurationSeconds` (or `allowUnknownDuration`); total raw media bytes within `maxTotalMediaSizeMiB` |
| DSH attachment-store media bytes | Same HTTPS endpoints (protocol chosen from the request URL) | DSH `[File ... sha256:...]` handle in a user message (when `attachUserAttachments` is on) | Real path inside `<dshHome>/attachments/v1/files`, byte count match, SHA-256 prefix match, same size/duration/budget checks |
| Sanitized session identifier | OpenCode Go hosts (or `matchHost` matches) | `llm-pi-ai/request-headers` waterfall | Only when `request.sessionId` exists and route/host matches; value is `<prefix>` + session id with non-`[A-Za-z0-9_-]` characters replaced by `_` |

- Everything else is forwarded unchanged to its original destination. The plugin issues **zero HTTP requests of its own**, registers no web routes, and adds no upload endpoint or staging directory. Composer audio/video files are uploaded by DSH's own client `fileUpload` service into DSH's attachment store, exactly like image and generic-file uploads.
- HTTPS is required by the URL matcher: `targetHosts` entries only match hosts over `https://`.
- The bridge only rewrites JSON bodies of the four endpoint families above and never touches embeddings or auxiliary-purpose calls.

## 2. Settings and user data exposure notes

- `targetHosts`, `extraVideoModels`, `extraAudioModels` intentionally expand where or with which model media may be sent. Only the user (or a deliberate config edit) can change them via the settings form or profile patch; changing them is an explicit authorization decision.
- Duration limits and size limits are also enforced inside `read_video`, `read_audio`, `load_media`, and the legacy `view_video`/`listen_audio` aliases before files are attached, not just in background scanning.
- Composer upload, retention, and deletion are DSH's own attachment lifecycle: the plugin's client media button and the widened default picker call the existing `conversation.createDrafts` → DSH `fileUpload` pipeline; the pending card is rendered by DSH's attachment rail. The plugin adds no upload route, no duplicate copy, and no separate staging directory. Only when the user sends the message and the route/model/kind is enabled, the request bridge reads the bytes from DSH's attachment store and inlines them into the outgoing model request.
- `traceFile` is `''` (off) by default. If enabled, it writes `{ provider, baseURL, value }` JSON lines to the chosen local path only — never prompt content or API keys.

## 3. What is never accessed or collected

- Does not read `.credentials.yaml`, API key environment variables, browser cookies, SSH keys, or token stores. (Only `DSH_HOME` is read from environment to find the local DSH attachment store.)
- Never constructs or modifies `Authorization` or `Cookie` headers; only removes stale `content-length` when a request body is rewritten.
- No analytics, telemetry, crash reporting, remote configuration fetch, update checks, or external CDN requests in host or client code.
- Client settings forms only call DSH's built-in settings scope (`ctx.configForms` / official `SettingsFormModel`); persistence happens inside DSH's own settings service.

## 4. Local safety boundaries

- Tool results from `read_video`, `read_audio`, `load_media` (and legacy aliases) mirror `read_image`: one `file_path` argument and a `<path><type><content>` envelope. A tool first checks the plugin's route/model allowlists and bridge switch, then that the route's resolved `inputModalities` includes the kind (the same declaration `read_image` relies on), then reads the local file under the configured byte cap. The internal tool marker is stripped from the model-visible tool-result text when the bridge appends the native part on the next request.
- Tool markers bind `kind` (`video` vs `audio`) and protocol support; a marker cannot smuggle audio into a request part the protocol does not support.
- Protocol-native parts written by the bridge: Chat Completions `video_url` + `input_audio`; OpenAI Responses `input_video` + `input_audio`; Anthropic Messages `type: "video"` with base64 `source`; Google generateContent `inlineData`. Each is emitted only for the endpoint family detected from the request URL.
- User-message text, Anthropic `tool_result` blocks, Google `functionResponse` parts and Responses `function_call_output` items are scanned for local paths or tool markers only when the corresponding settings (`autoScanUserPaths`, `attachUserAttachments`, `attachToolResults`) are on. HTTP/HTTPS URLs (except `file://`) are rejected as path candidates.
- No install-time scripts (`preinstall`, `install`, `postinstall`, `prepare` are absent; `scripts` only defines local `npm test`). Runtime dependency list is empty.

## 5. Pre-publication secret and personal-data scan

- Scanned all tracked files for API tokens, GitHub tokens, AWS keys, PEM keys, long Bearer strings, personal Windows usernames/paths, personal account numbers, and hardcoded session tokens.
- Git commits use `ayst-z <ayst-z@users.noreply.github.com>`. Test media is synthesized in OS temporary directories; no user recordings or clips are committed.

## Reporting

Open an issue at <https://github.com/ayst-z/dsh-multimodal-support/issues>. Do not paste API keys or private media in issues.
