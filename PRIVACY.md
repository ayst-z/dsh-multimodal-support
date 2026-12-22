# Privacy and security review

Scope: `dsh-multimodal-support` version `1.2.0` — host entries (`multimodal.js`, `opencode-session-header.js`, `media.js`, `intake.js`, `session.js`, `options.js`, `duration.js`), client (`client.js`), and manifest/patch.

## 1. Data that can leave the machine

| Data | Destination | Trigger | Conditions enforced in code |
| --- | --- | --- | --- |
| Local audio/video bytes | HTTPS hosts in `targetHosts` (defaults `opencode.ai`, `api.kimi.com`, `api.xiaomimimo.com`, `api.minimax.cn`), paths ending `/chat/completions`, `/responses`, `/messages`, or `/models/<id>:generateContent` / `:streamGenerateContent` | Outgoing `POST` request body rewrite by the fetch bridge | `enableBridge` true; model id in enabled video/audio allowlists and not in `disabledModels`; `purpose` undefined; per-file size within `maxVideoSizeMiB` / `maxAudioSizeMiB`; duration within `maxVideoDurationSeconds` / `maxAudioDurationSeconds` (or `allowUnknownDuration`); total raw media bytes within `maxTotalMediaSizeMiB` |
| DSH attachment-store media bytes | Same HTTPS endpoints (protocol chosen from the request URL) | DSH `[File ... sha256:...]` handle in a user message (when `attachUserAttachments` is on) | Real path inside `<dshHome>/attachments/v1/files`, byte count match, SHA-256 prefix match, same size/duration/budget checks |
| Sanitized session identifier | OpenCode Go hosts (or `matchHost` matches) | `llm-pi-ai/request-headers` waterfall | Only when `request.sessionId` exists and route/host matches; value is `<prefix>` + session id with non-`[A-Za-z0-9_-]` characters replaced by `_` |

- Everything else is forwarded unchanged to its original destination. The plugin issues **zero requests to external services**. Its only additional network exchange is browser-to-local-host: the composer client calls the plugin's own same-origin routes under `/api/dsh-multimodal/media` (see below).
- HTTPS is required by the URL matcher: `targetHosts` entries only match hosts over `https://`.
- The bridge only rewrites JSON bodies of the four endpoint families above and never touches embeddings or auxiliary-purpose calls.

## 2. Settings and user data exposure notes

- `targetHosts`, `extraVideoModels`, `extraAudioModels` intentionally expand where or with which model media may be sent. Only the user (or a deliberate config edit) can change them via the settings form or profile patch; changing them is an explicit authorization decision.
- Duration limits and size limits are also enforced inside `load_media`, `view_video`, and `listen_audio` before files are attached, and inside the native composer intake route before it stores an uploaded file.
- Native composer intake (local only): when the user picks an audio/video file in the composer, the browser client sends those bytes to the local DSH web server's same-origin `/api/dsh-multimodal/media` endpoint. DSH's web carrier admits it only under its owner authentication (`auth: 'required'`); the handler additionally accepts only the owner principal. The route checks the session's current agent route/model against the same provider allowlists and enabled model sets, rejects non-media extensions, oversize, overlong, empty or unsupported requests, and writes a byte-for-byte copy to `<DSH_HOME>/dsh-multimodal-uploads/<first 16 hex of sha256>/<sanitized display name>`. It returns the absolute path to the authenticated page, which inserts `@"<path>"` into the composer draft. Staged copies stay on local disk until the user deletes them. The intake route makes no outbound request. No staged bytes reach a model provider until the user sends the message and the normal request bridge inlines that path for an enabled route/model.
- `traceFile` is `''` (off) by default. If enabled, it writes `{ provider, baseURL, value }` JSON lines to the chosen local path only — never prompt content or API keys.

## 3. What is never accessed or collected

- Does not read `.credentials.yaml`, API key environment variables, browser cookies, SSH keys, or token stores. (Only `DSH_HOME` is read from environment to locate the local DSH attachment store and the plugin's own `dsh-multimodal-uploads` staging directory. The browser's same-origin session cookie is attached automatically by the browser; plugin code never reads it.)
- Never constructs or modifies `Authorization` or `Cookie` headers; only removes stale `content-length` when a request body is rewritten.
- No analytics, telemetry, crash reporting, remote configuration fetch, update checks, or external CDN requests in host or client code.
- Client settings forms only call DSH's built-in settings scope (`ctx.configForms` / official `SettingsFormModel`); persistence happens inside DSH's own settings service.
- The composer client calls only the same-origin `/api/dsh-multimodal/media` route with the current `sessionId` and the chosen file; it does not send media or settings to any third-party origin.

## 4. Local safety boundaries

- Tool markers bind `kind` (`video` vs `audio`) and verify model capability; a marker cannot smuggle audio into a request part the protocol does not support.
- Protocol-native parts written by the bridge: Chat Completions `video_url` + `input_audio`; OpenAI Responses `input_video` + `input_audio`; Anthropic Messages `type: "video"` with base64 `source`; Google generateContent `inlineData`. Each is emitted only for the endpoint family detected from the request URL.
- User-message text, Anthropic `tool_result` blocks, Google `functionResponse` parts and Responses `function_call_output` items are scanned for local paths or tool markers only when the corresponding settings (`autoScanUserPaths`, `attachUserAttachments`, `attachToolResults`) are on. HTTP/HTTPS URLs (except `file://`) are rejected as path candidates.
- One local-route safety boundary: `GET /api/dsh-multimodal/media?sessionId=...` only reports booleans for the current route/model; `POST` only stages a media file under the plugin directory. Path traversal in the display name is stripped to its basename and sanitized, and stored files always live under the per-digest directory. The route is disabled when no web server is present.
- No install-time scripts (`preinstall`, `install`, `postinstall`, `prepare` are absent; `scripts` only defines local `npm test`). Runtime dependency list is empty.

## 5. Pre-publication secret and personal-data scan

- Scanned all tracked files for API tokens, GitHub tokens, AWS keys, PEM keys, long Bearer strings, personal Windows usernames/paths, personal account numbers, and hardcoded session tokens.
- Git commits use `ayst-z <ayst-z@users.noreply.github.com>`. Test media is synthesized in OS temporary directories; no user recordings or clips are committed.

## Reporting

Open an issue at <https://github.com/ayst-z/dsh-multimodal-support/issues>. Do not paste API keys or private media in issues.
