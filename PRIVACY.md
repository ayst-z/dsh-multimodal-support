# Privacy and security review

Scope: `dsh-multimodal-support` version `1.0.0` (`index.js`, `media.js`, `session.js`, `client.js`, `cordis.patch.yml`, `locale/*`, `icon.svg`, `package.json`).

## 1. Data that can leave the machine

| Data | Destination | Trigger | Conditions enforced in code |
| --- | --- | --- | --- |
| Local audio/video bytes | `https://opencode.ai` or `https://api.kimi.com` at paths ending in `/chat/completions` | Outgoing `POST` request body rewrite by the fetch bridge | Model id is in the 15-model video allowlist (audio additionally requires `mimo-v2.6-flash` or `mimo-v2.6-pro`); HTTPS only; `purpose` is undefined (normal conversation call, not auxiliary purpose calls); file exists, is a regular file, and is within 20 MiB (audio) / 40 MiB (video) |
| DSH attachment-store media bytes | Same two HTTPS chat endpoints | DSH `[File ... sha256:...]` handle in a user message | Real path is inside `<dshHome>/attachments/v1/files`, size matches, SHA-256 starts with the 8-hex handle prefix, media kind allowed for model |
| Sanitized session identifier | OpenCode Go hosts (or configured `matchHost`) | `llm-pi-ai/request-headers` waterfall in `opencode-session-header` | Only when `request.sessionId` exists and route/host matches; value is `<prefix>` + session id with non-`[A-Za-z0-9_-]` characters replaced by `_`; contains no prompt text |

Everything else is sent byte-for-byte unchanged to its original destination. The plugin never issues its own HTTP requests.

## 2. What is never accessed or collected

- The plugin does **not** read `.credentials.yaml`, environment variables containing API keys, browser cookies, SSH keys, or token stores. (Only `DSH_HOME` is read from environment to locate the public DSH attachment folder.)
- The fetch bridge never constructs or modifies `Authorization` or `Cookie` headers. It copies the outgoing request headers unchanged, removes only the stale `content-length` after body conversion, and forwards the body.
- No analytics, telemetry, crash reporting, remote configuration fetch, update check, or external CDN request exists in host or client code.
- No files are written during normal operation. The optional `traceFile` setting defaults to `''` (off); if a user explicitly sets a path, it appends only `{ provider, baseURL, value }` for debugging and never logs raw prompts or API keys.

## 3. Local attack surface and mitigations

- **Global fetch wrapper scope:** installed as a Cordis effect and uninstalled on plugin dispose. Requests to non-OpenCode/non-Kimi hosts, non-HTTPS URLs, non-POST methods, non-Chat-Completions paths, non-allowlisted models, and auxiliary-purpose calls bypass parsing or conversion.
- **Tool markers are bound to kind and model:** `view_video` markers are accepted only with video files on video-allowlisted models, and `listen_audio` markers only with audio files on audio-allowlisted models. A marker cannot smuggle an audio file into a video-only request.
- **Tool path checks:** `view_video` and `listen_audio` accept local paths supplied by the model (the normal trust boundary of local file tools in DSH). They restrict extensions to known audio/video formats and enforce the 20/40 MiB read caps via `stat` + bounded read. They reject unsupported current models before reading the file.
- **Path text in user messages:** only `role: 'user'` content arrays are scanned for paths; `system` and `assistant` messages are never scanned for local paths. URLs with schemes other than `file://` are rejected as path candidates.
- **No build/install hooks:** `package.json` has no `preinstall`, `install`, `postinstall`, or `prepare` scripts and no runtime dependencies. All shipped JavaScript is plain, unminified source.

## 4. Secret and personal-data audit results (pre-publication)

- Scanned all tracked files for common token patterns (`sk-...`, GitHub tokens, AWS keys, PEM private keys, long Bearer tokens), hardcoded user directory paths (`C:\\Users\\...`), personal account numbers, static session tokens, and email addresses.
- Test fixtures use OS temporary directories (`node:os` `tmpdir()`) with synthetic byte buffers; no real user files or recordings are included in the repository.
- Git commits use GitHub's noreply email (`ayst-z@users.noreply.github.com`), not a personal email address.

## 5. Reporting a privacy issue

Open an issue at <https://github.com/ayst-z/dsh-multimodal-support/issues>. Do not paste real API keys or private media into issues.
