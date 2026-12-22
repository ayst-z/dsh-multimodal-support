# Privacy and security review

Scope: `dsh-multimodal-support` version `1.0.0` — host entries (`multimodal.js`, `opencode-session-header.js`, `media.js`, `session.js`, `options.js`, `duration.js`), client (`client.js`), and manifest/patch.

## 1. Data that can leave the machine

| Data | Destination | Trigger | Conditions enforced in code |
| --- | --- | --- | --- |
| Local audio/video bytes | HTTPS hosts in `targetHosts` (default `opencode.ai` and `api.kimi.com`), path ending `/chat/completions` | Outgoing `POST` request body rewrite by the fetch bridge | `enableBridge` true; model in enabled video/audio allowlists and not in `disabledModels`; `purpose` undefined; per-file size within `maxVideoSizeMiB` / `maxAudioSizeMiB`; duration within `maxVideoDurationSeconds` / `maxAudioDurationSeconds` (or `allowUnknownDuration`); total raw media bytes within `maxTotalMediaSizeMiB` |
| DSH attachment-store media bytes | Same HTTPS chat endpoints | DSH `[File ... sha256:...]` handle in a user message (when `attachUserAttachments` is on) | Real path inside `<dshHome>/attachments/v1/files`, byte count match, SHA-256 prefix match, same size/duration/budget checks |
| Sanitized session identifier | OpenCode Go hosts (or `matchHost` matches) | `llm-pi-ai/request-headers` waterfall | Only when `request.sessionId` exists and route/host matches; value is `<prefix>` + session id with non-`[A-Za-z0-9_-]` characters replaced by `_` |

- Everything else is forwarded unchanged to its original destination. The plugin itself issues **zero** HTTP requests.
- HTTPS is required by the URL matcher: `targetHosts` entries only match hosts over `https://`.

## 2. Settings and user data exposure notes

- `targetHosts`, `extraVideoModels`, `extraAudioModels` intentionally expand where or with which model media may be sent. Only the user (or a deliberate config edit) can change them via the settings form or profile patch; changing them is an explicit authorization decision.
- Duration limits and size limits are also enforced inside `view_video` and `listen_audio` before files are attached, not just in background scanning.
- `traceFile` is `''` (off) by default. If enabled, it writes `{ provider, baseURL, value }` JSON lines to the chosen local path only — never prompt content or API keys.

## 3. What is never accessed or collected

- Does not read `.credentials.yaml`, API key environment variables, browser cookies, SSH keys, or token stores. (Only `DSH_HOME` is read from environment to find the local DSH attachment store.)
- Never constructs or modifies `Authorization` or `Cookie` headers; only removes stale `content-length` when a request body is rewritten.
- No analytics, telemetry, crash reporting, remote configuration fetch, update checks, or external CDN requests in host or client code.
- Client settings forms only call DSH's built-in settings scope (`ctx.configForms` / official `SettingsFormModel`); persistence happens inside DSH's own settings service.

## 4. Local safety boundaries

- Tool markers bind `kind` (`video` vs `audio`) and verify model capability; a marker cannot smuggle audio into a video-only request.
- Only `role: 'user'` message content is scanned for local paths, and only when `autoScanUserPaths` is enabled. HTTP/HTTPS URLs (except `file://`) are rejected as path candidates.
- No install-time scripts (`preinstall`, `install`, `postinstall`, `prepare` are absent; `scripts` only defines local `npm test`). Runtime dependency list is empty.

## 5. Pre-publication secret and personal-data scan

- Scanned all tracked files for API tokens, GitHub tokens, AWS keys, PEM keys, long Bearer strings, personal Windows usernames/paths, personal account numbers, and hardcoded session tokens.
- Git commits use `ayst-z <ayst-z@users.noreply.github.com>`. Test media is synthesized in OS temporary directories; no user recordings or clips are committed.

## Reporting

Open an issue at <https://github.com/ayst-z/dsh-multimodal-support/issues>. Do not paste API keys or private media in issues.
