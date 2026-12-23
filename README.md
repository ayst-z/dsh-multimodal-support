# dsh-multimodal-support

Native video, audio, and PDF input for model routes in [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness), plus an on-demand media generation subsystem and rule-driven per-session request headers. The plugin does not modify DSH core files by default; `kernel-patch/` is an optional, opt-in source alternative that you apply yourself (see [Optional kernel patch](#optional-kernel-patch-kernel-patch-source-only--not-applied-automatically)).

[English](README.md) | [中文](README.zh.md)

GitHub topics: `dsh-plugin` · `deepseek-harness` · `multimodal`

## Version 2.0.0 notes (breaking changes)

`package.json` version moves from `1.3.0` to `2.0.0` (no backward-compatibility guarantee for 1.x fields or tool names):

- **Settings fields:** the old `extra*` fields (`extraVideoModels`, `extraAudioModels`, `extraPdfModels`, …) and the old static model/provider allowlists are removed. Use `modelOverrides` (one `model or provider/model: video,audio,pdf` entry per line), which adds kinds on top of DSH-declared input modalities; `disabledModels` still wins. Admission is now protocol capability matrix ∧ (DSH-declared modalities ∨ modelOverrides) ∧ ¬disabledModels.
- **Tool rename (de-mo-ified):** generation tools use names without a `mo` prefix or suffix — `image_settings`, `image_generate`, `image_edit`, `media_settings`, `video_generate`, `video_edit`, `audio_generate`, `audio_edit`. The old `mo_*` names are no longer registered.
- **mo read tools removed:** dsh-mo-anything's media read tools are no longer provided. Read media with the built-in `read_image` or this plugin's `read_video` / `read_audio` / `read_pdf` / `load_media` (legacy aliases `view_video` / `listen_audio`).
- **Config migration:** generation settings now live in `~/.dsh/dsh-multimodal-support/media.json`. On first run — only while that `media.json` is missing, empty, or `{}` — the old `~/.dsh/mo-image/config.json` and `~/.dsh/mo-anything/config.json` are imported once, read-only, including stored credential fields. Afterwards the mo files are never modified, and a valid plugin `media.json` is never overwritten.
- **Component rows:** the bundle splits from two rows into three, adding `dsh-multimodal-generation` (media generation, new in 2.0.0). The generation tools, config routes, local PDF.js preview assets, and image prompt section all live on that row. The bridge component gains two UI switches, `mediaPreview` and `mediaAutoplay` (18 bridge settings in total).

## What it does

- Converts referenced local media into **protocol-native** content parts at the request boundary (video, audio, and PDF; the exact part shapes and the per-protocol capability matrix are listed under [Built-in protocol & format support](#built-in-protocol--format-support)).
- Registers model-callable **`read_video`**, **`read_audio`**, and **`read_pdf`** tools at the same level and in the same style as the built-in `read_image` (one `file_path` argument, a `<path>/<type>/<content>` envelope, and a capability gate driven by the route/model), plus the generic **`load_media`** tool and the legacy `view_video` / `listen_audio` aliases.
- Composer media uses DSH **native upload**: the `+` menu is the single upload entry and its file pickers are widened to **all files** (`accept="*/*"`). Pending cards show real thumbnails (image thumbnail, video first frame, audio waveform, PDF first-page thumbnail/file card); in main sessions, typing or pasting a local media path in the composer turns it into a real attachment card. The former plugin `▷` media button is removed. On send, the request bridge turns uploaded files into native media parts when the current route and model admit that kind; other models keep an ordinary DSH file attachment. If the upstream rejects native media, the bridge retries once with ordinary file parts (see [Send fallback](#send-fallback-ordinary-file-retry-when-the-upstream-rejects-native-media)).
- **Interaction UI finalized:** a native-style generation model selector sits in the composer (a panel with vertical image/audio/video selectors, each drilling into its own model menu); the Settings sidebar gains a standalone `Generation` section (Image | Audio | Video); 14 native-style tool-call rows (6 read + 8 generation/settings) render media previews inside their expanded bodies. See [Interaction UI](#interaction-ui-final-v3--implemented).
- **Subagent support:** subagent composers get the full UI (generation model selector, attachment cards, all-file picker and drag-and-drop). **Important:** the subagent protocol does not accept file attachments; files are entered as path mentions `@"absolute path"` in the composer and the host inlines the media automatically at send time (cards are labelled "Inlined with the message on send"). Functionality matches main sessions through a different mechanism — see [Subagent sessions](#subagent-sessions-mechanism-path-mention--host-inlined-on-send).
- **Capability-driven model gate**: the old static model/provider allowlists (`VIDEO_MODEL_LIST`, `extraVideoModels`, `extraAudioModels`, …) are gone. Admission is `protocol capability matrix ∧ (DSH model-setting input modalities ∨ modelOverrides) ∧ ¬disabledModels`.
- **Media generation subsystem** (provided by its own component row `dsh-multimodal-generation`; functional rewrite inspired by dsh-mo-anything, MIT, by CM-Silence — see [NOTICE.md](NOTICE.md)): 8 model-callable tools (`image_settings`, `image_generate`, `image_edit`, `media_settings`, `video_generate`, `video_edit`, `audio_generate`, `audio_edit`), 18 image protocol adapters, 50 audio/video generators, and per-active-model prompt guides and presets. Configuration lives in `~/.dsh/dsh-multimodal-support/media.json`.
- Provides **live settings forms on the Plugins page** (no restart needed) plus a rule-driven per-conversation request-header component.

## Components (three, all enabled by default)

The bundle installs three separate plugin rows with matching `dsh-` names, distinct icons and descriptions, and independent settings UIs:

| Row id | Module specifier | Default | Purpose |
| --- | --- | --- | --- |
| `dsh-multimodal` | `dsh-multimodal-support` (package main entry) | **Enabled** | Media bridge, `read_video` / `read_audio` / `read_pdf` / `load_media` tools (plus legacy aliases), composer media attachments, and the 6 media read rows among the 14 tool-call rows |
| `dsh-opencode-session-header` | `dsh-multimodal-support/opencode-session-header` | **Enabled** | Rule-driven per-session request headers (default rule: `x-opencode-session` on OpenCode Go routes) |
| `dsh-multimodal-generation` | `dsh-multimodal-support/generation` (**new in 2.0.0**) | **Enabled** | Media generation subsystem (8 generation/settings tools and 8 tool-call rows), generation config routes, local PDF.js first-page preview assets, image prompt section |

You can toggle each component on/off in **Plugins**, and configure each via its row's `Configure` card; all three are enabled by default.

## Model capability gate

There is no built-in list of video/audio/PDF-capable models or providers any more. A media kind (`video`, `audio`, or `pdf`) is admitted for request-body bridging only when **all** of the following hold:

1. **Protocol capability matrix** — the request's endpoint family can carry that kind:

| Request endpoint (suffix) | Protocol | `video` | `audio` | `pdf` |
| --- | --- | --- | --- | --- |
| `/chat/completions` | OpenAI Chat Completions | yes | yes | yes |
| `/responses` | OpenAI Responses | yes | yes | yes |
| `/messages` | Anthropic Messages | yes | **no** | yes |
| `/models/<id>:generateContent`, `:streamGenerateContent` | Google generateContent | yes | yes | yes |

2. **Model capability** — either the model declares the kind in its DSH model settings (resolved `inputModalities`, the same declaration `read_image` relies on), **or** a matching entry exists in `modelOverrides`.
3. **Not excluded** — the model (or `provider/model`) is not listed in `disabledModels`.

Additional conditions: `enableBridge` must be on, the request must be a main model call (auxiliary calls such as titles or compaction are never rewritten), the URL must be HTTPS `POST` on a host in `targetHosts`, and the file must pass the size, duration, and total-budget limits.

**Media tools** (`read_video` / `read_audio` / `read_pdf` / `load_media`) check `enableBridge` and the model gate (steps 2–3: declared modality or override, and not disabled) when invoked. Whether a successful result is then carried as a native part on the next request still follows the protocol capability matrix (step 1) — for example, an audio read result is not emitted over Anthropic Messages, which does not carry audio.

### `modelOverrides` syntax

One entry per line in the settings form (one array item in YAML), in the form `<target>: <modalities>`:

```text
gemini-4-argon: video,audio,pdf
opencode-go/kimi-k3: video
my-relay/gpt-6-luna: pdf
```

- `target` is either a bare model id or `provider/model` (at most one `/`). A target **with** a slash matches only that provider and model; a bare model id matches that model id across providers. Matching is case-insensitive.
- Modalities are any comma-separated subset of `video`, `audio`, `pdf` (empty lists, unknown kinds, and duplicates are rejected).
- Multiple matching entries are unioned. Invalid entries reject the settings save; the runtime silently ignores invalid entries.
- An override adds a kind on top of the declared modalities (OR); it never removes one.
- `disabledModels` (comma-separated ids or `provider/model`, case-insensitive) always wins over both declared modalities and overrides. It blocks request bridging and the media tools for that model.

When a media tool is called on a model that does not admit the kind, it refuses and tells the caller how to fix it: declare the modality in DSH model settings, or add an entry such as `<model>: <kind>` to `modelOverrides`. A model excluded through `disabledModels` gets its own explicit error.

## Settings (UI + YAML)

The old standalone sidebar tab `Multimodal Support` / `多模态支持` has been removed (bridge and session-header settings belong to the components). Current entry points:

1. **Settings dialog left sidebar → `Generation` / `生成` section:** a dedicated settings page (`settings.section`, ordered right after the native `Models` section) with an `Image | Audio | Video` segmented switcher. Each kind holds Current model, Providers, Model profiles, Prompt (optimization toggle and preset library), and Generation behavior. A `Media generation models →` entry also sits at the bottom of the native `Models` page, with a `← Model settings` back link at the top of the generation page.
2. **Plugins → the `dsh-multimodal-support` bundle detail page:** a two-tab form between the description and the component rows (`plugins.bundle.config`): `Bridge settings (dsh-multimodal)` and `OpenCode session header settings`.
3. **Each component row's `Configure` button** (`plugins.row.config`): the three rows each have their own settings card — `dsh-multimodal` opens the bridge form; `dsh-opencode-session-header` opens the session-header form; `dsh-multimodal-generation` opens a compact generation card (pick the current provider and model per kind — Auto / Fixed — plus quick toggles for `Output limit` and `Auto-attach to context (proactiveRead)`, and an `Open full generation settings →` link to the sidebar `Generation` section).

- Bridge and session-header fields are declared `.volatile()` in their `Config` schema: saving updates live request handling **immediately without remounting or restarting DSH**, and persists through DSH's configuration editor to the profile patch file.
- Leaving a field blank (or using its reset button) reverts it to the composition layer / schema default.
- The media generation subsystem is configured separately in `~/.dsh/dsh-multimodal-support/media.json` (see [Media generation subsystem](#media-generation-subsystem)), read and written by the sidebar `Generation` section and the generation row card through the local `/api/dsh-multimodal-support/config` route (saved changes apply immediately); the 18 bridge fields below do not contain generation providers or keys.
- Equivalent manual YAML override in profile `cordis.patch.yml` (replaces `config` wholesale — restate all fields you override):

```yaml
- id: dsh-multimodal
  config:
    maxVideoDurationSeconds: 120
    maxVideoSizeMiB: 30
    includeHistory: false
    modelOverrides:
      - my-custom-model: video,pdf
- id: dsh-opencode-session-header
  config:
    rules:
      - providers=opencode-go;host=opencode.ai;protocols=openai-chat;header=x-opencode-session;value={prefix}{sessionId}
```

### `dsh-multimodal` — bridge settings (18 options: 16 bridge + 2 preview)

| Key | Default | Range / type | Meaning |
| --- | --- | --- | --- |
| `enableBridge` | `true` | boolean | Master switch for request-body bridging and the media tools. |
| `autoScanUserPaths` | `true` | boolean | Scan local media paths (audio, video, PDF) in user messages and attach them. |
| `attachUserAttachments` | `true` | boolean | Convert DSH `[File ...]` attachment handles in user messages. |
| `attachToolResults` | `true` | boolean | Convert `read_video` / `read_audio` / `read_pdf` / `load_media` (and legacy `view_video` / `listen_audio`) tool results into native parts. |
| `injectGuidance` | `true` | boolean | Append native-perception guidance to the system prompt on converted requests. |
| `includeHistory` | `true` | boolean | Include earlier user turns. When `false`, only the latest user turn's media and current-turn tool results are inlined (less re-uploading). |
| `targetHosts` | `['opencode.ai', 'api.kimi.com', 'api.xiaomimimo.com', 'api.minimax.cn']` | string[] | HTTPS hostnames allowed to receive media bytes. Adding a host authorizes sending local media to it. |
| `maxVideoSizeMiB` | `40` | 0–4096 MiB | Per-video raw size limit. `0` = unlimited. |
| `maxAudioSizeMiB` | `20` | 0–1024 MiB | Per-audio raw size limit. `0` = unlimited. |
| `maxPdfSizeMiB` | `32` | 0–1024 MiB | Per-PDF raw size limit. `0` = unlimited. |
| `maxVideoDurationSeconds` | `600` | 0–86400 s | Per-video duration limit (parsed from container headers). `0` = unlimited. |
| `maxAudioDurationSeconds` | `1800` | 0–86400 s | Per-audio duration limit. `0` = unlimited. |
| `allowUnknownDuration` | `false` | boolean | When a duration limit is active (>0), allow audio/video whose duration header cannot be parsed. |
| `maxTotalMediaSizeMiB` | `80` | 0–1024 MiB | Combined raw media byte budget per request; media beyond the budget is skipped. `0` = unlimited. |
| `modelOverrides` | `[]` | string[] (one entry per line) | Per-model modality grants: `model: video,pdf` or `provider/model: audio`. Added on top of DSH-declared input modalities; `disabledModels` still wins. See [Model capability gate](#model-capability-gate). |
| `disabledModels` | `[]` | string[] | Model ids (or `provider/model`) excluded from media bridging and media tools, even when declared or overridden. |
| `mediaPreview` | `true` | boolean | Client-side: render inline previews for read/generated media in expanded tool rows and at the turn tail (failed loads fall back to a file card, never a blank screen). |
| `mediaAutoplay` | `false` | boolean | Client-side: automatically play generated audio/video previews when they appear (off by default). |

Duration parsing is pure JavaScript (no ffmpeg/ffprobe dependency): MP4/M4A/MOV `mvhd`, AVI `avih`, WAV `fmt`/`data` byte rate, MP3 frame walk, and AAC ADTS frames. The bridge settings gate automatic bridging and the media tools (`read_video`, `read_audio`, `read_pdf`, `load_media`, and legacy aliases).

`mediaPreview` and `mediaAutoplay` are display preferences read live by the client; they do not affect request rewriting or the tool gate. The other 16 fields are read by the host bridge and media tools.

### `dsh-opencode-session-header` — header settings (6 options: `rules` + 5 legacy fields)

| Key | Default | Meaning |
| --- | --- | --- |
| `rules` | `[]` (empty → legacy fields) | Ordered header rules, one compact string per line in the multi-line settings text. When non-empty, these rules **replace** the legacy fields. |
| `providers` | `['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']` | Legacy default rule: route names that receive the per-session header. |
| `matchHost` | `'opencode.ai/inference/go'` | Legacy default rule: also apply when `baseURL` contains this substring (`''` disables host matching). |
| `header` | `'x-opencode-session'` | Legacy default rule: header name. |
| `prefix` | `'ses_dsh_'` | Prefix before the sanitized session id; the `{prefix}` placeholder in rules also expands to it. |
| `traceFile` | `''` (off) | Optional local JSON-lines debug log; one object per finally written header: `provider`, `model`, `baseURL`, `header`, `value`. Misses are not logged. |

#### Rule syntax

Each non-blank line is one rule:

```text
providers=opencode-go,opencode-go-responses;host=opencode.ai;protocols=openai-chat;header=X-Session;value={prefix}{sessionId}
```

- Keys are case-insensitive. Accepted keys: `providers` (alias `provider`), `host` (alias `matchHost`), `protocols` (alias `protocol`), `header`, `value`. `header` and `value` are required; `;`-separated `key=value` pairs; unknown keys, duplicate keys, empty values, and invalid header names are rejected when saving.
- Conditions **within one rule are ANDed**: when `providers`, `host`, and/or `protocols` are present, every present condition must match; omitted conditions do not restrict. A rule with only `header` and `value` matches every request that carries a session id.
- `providers` / `protocols` are comma-separated lists (any match). `host` is a substring match against the request `baseURL` (renamed from the legacy `matchHost`).
- Protocol vocabulary: `openai-chat` (alias `openai-completions`), `openai-responses`, `anthropic-messages`, `google-generative-ai`. The protocol is taken from the request when present, otherwise from the live route's declared API, otherwise inferred from unambiguous `baseURL` features.
- `value` is a template: `{sessionId}` (sanitized: leading `session-` stripped, characters outside `[A-Za-z0-9_-]` replaced with `_`), `{prefix}` (the `prefix` setting), `{provider}`, `{model}`. Unknown placeholders are rejected. `{provider}` and `{model}` have control characters replaced with `_`.
- Multiple matching rules all apply. If several matching rules target the same header name (case-insensitive), the **later** rule wins for that header. Rules are only applied to requests that have a `sessionId`.
- **Legacy compatibility**: when `rules` is empty or contains only blank lines, the five legacy fields keep their original semantics — the header is set when the provider is in `providers` **or** `baseURL` contains `matchHost` (OR matching), with value `prefix + sanitized session id` (equivalent to `{prefix}{sessionId}`). Any explicit valid rule replaces the legacy fields completely. Invalid rules reject the settings save; a non-empty but wholly invalid stored rule list fails closed rather than silently re-enabling the legacy header.
- `traceFile` records one JSON line per header that is finally written: `{ provider, model, baseURL, header, value }`. It is off by default and never contains prompt content or API keys.

For OpenCode Go auxiliary calls without a conversation `sessionId` (e.g. session-title generation), keep a static fallback header on each route so the gateway never rejects them with `MissingSessionID`:

```yaml
headers:
  x-opencode-session: ses_dsh_static_fallback
```

## Requirements

- DSH version satisfying `engines.dsh`: `^0.4.0-alpha.1` (as declared in `package.json`).
- For the bridge: configured provider routes with your own credentials (OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, Google generateContent endpoint families). The bridge part does not create providers and does not read credentials.
- For media generation: at least one provider/model you configure in the generation settings; API keys come from DSH's credential store or the local plugin config (see [Configuration storage and one-time import](#configuration-storage-and-one-time-import)).
- No ffmpeg/ffprobe dependency: duration parsing is built in. A local `ffmpeg` is optional only for users who want frame extraction for a model that lacks native video input.
- The optional kernel patch needs a system Node.js >= 18 and `@electron/asar` (see its section).

## Install

```sh
dsh plugin --profile web add github:ayst-z/dsh-multimodal-support
# or prebuilt release tarball (tag and file version must match the release you install)
dsh plugin --profile web add https://github.com/ayst-z/dsh-multimodal-support/releases/download/v<version>/dsh-multimodal-support-<version>.tgz
```

Use `--profile desktop` for desktop profile users. The published tarball includes `host/`, `prompts/`, `providers/`, `vendor/pdfjs/`, `NOTICE.md`, and `kernel-patch/` in addition to the plugin entries (including `generation.js` and `generation/`), so the generation subsystem (with its local PDF.js preview assets) and the optional kernel patch are present in packaged installs.

## Optional kernel patch (`kernel-patch/`, source-only — not applied automatically)

> **Optional, opt-in, off by default. The plugin never applies it automatically and never modifies DSH core files or `app.asar` on its own.**

`kernel-patch/` is shipped only as a **source alternative inside this repository**. It is a script (`kernel-patch/apply.mjs`) plus unified diffs and a manifest that let the media read tools appear under the DSH client's native `read` row variant with dedicated localized titles (`Read video`, `Read audio`, `Read PDF`, `Read media`). It is not required for the plugin to work: the plugin's own client rendering already provides native-style tool rows and media previews. Only run the script yourself if you explicitly want the kernel-level variant/title mapping.

**Maintenance cost / risk**:

- A kernel patch modifies the local DSH installation's `app.asar`. **Every DSH upgrade overwrites `app.asar`, so the patch must be re-applied after each upgrade.** It targets DSH `0.3.0-rc.4`; if a newer version changes the anchor code, the script aborts safely instead of patching blindly.
- If you do not want to maintain that, do nothing: the default install needs no patch.

If you choose to run it (with a system Node.js >= 18, not inside the Electron process):

```sh
# 0) read-only dry run: build and verify everything without writing app.asar
node kernel-patch/apply.mjs --check --asar-lib <path-to-@electron/asar/lib/asar.js>
# 1) apply: backs up app.asar first, verifies backup hash, rebuilds, checks every archive entry, syntax-checks, writes, re-verifies
node kernel-patch/apply.mjs --asar-lib <path-to-@electron/asar/lib/asar.js>
# 2) roll back from a backup directory
node kernel-patch/apply.mjs --rollback ~/.dsh/backups/tool-read-titles-<timestamp>
```

- `@electron/asar` resolution order: `--asar-lib <path>` or env `DSH_ASAR_LIB`; a locally installed copy in this repository; or a copy under the system temp directory. The script can also take `--asar "<DSH resources>/app.asar"` (or env `DSH_APP_ASAR`) and `--backup-root <dir>`.
- Before writing it creates `~/.dsh/backups/tool-read-titles-<timestamp>/` with the complete original `app.asar`, original copies of the 4 patched files, and hash metadata. Applying again is idempotent when the patch is already present; a half-applied state is reported and must be rolled back first.
- Individual file changes: `dsh-client-ui-tool` runtime `lib/client.js` + source `tool-call-model.ts`; `dsh-client-ui-conversation` runtime `lib/client.js` + source `locales.ts` (8 languages).
- **After applying, fully quit DeepSeek Harness (including tray/background processes — not merely closing the window or refreshing the page) and start it again.** The script never kills or restarts DSH. See [kernel-patch/README.md](kernel-patch/README.md) for the full procedure, known boundaries, and rollback details.

## Built-in protocol & format support

- Bridge dispatch is automatic per request URL: `/chat/completions` → OpenAI Chat Completions; `/responses` → OpenAI Responses; `/messages` → Anthropic Messages; `/models/<id>:generateContent` and `:streamGenerateContent` → Google generateContent (also matching providers such as OpenCode Go Responses/Messages/Google routes when their base URL ends with these paths).
- Native part shapes emitted by the bridge (audio is not carried over Anthropic Messages):

| Endpoint family | `video` | `audio` | `pdf` |
| --- | --- | --- | --- |
| OpenAI Chat Completions | `video_url` with a base64 data URL | `input_audio` | `file` part with `file_data` as a base64 data URL |
| OpenAI Responses | `input_video` | `input_audio` (`audio_url` data URL) | `input_file` (`file_data` data URL) |
| Anthropic Messages | `type: "video"` block with base64 `source` | — (not carried) | `type: "document"` block with `application/pdf` base64 `source` |
| Google generateContent | `inlineData` | `inlineData` | `inlineData` (`application/pdf`) |

- Media bytes are rewritten only for HTTPS `POST` requests on hosts in `targetHosts` (defaults: `opencode.ai`, `api.kimi.com`, `api.xiaomimimo.com`, `api.minimax.cn`) to the endpoint families above, for main calls only, when the protocol matrix and the model gate admit the kind (see [Model capability gate](#model-capability-gate)) and the size/duration/total-budget limits pass. Anything else (non-matching URLs, non-POST requests, auxiliary calls, disallowed models/kinds, unparsable bodies) is forwarded untouched.
- Formats: `.mp4`, `.mov`, `.avi` video; `.mp3`, `.wav`, `.m4a`, `.aac` audio; `.pdf` PDF documents (file content must start with `%PDF-`). The same limits apply to uploaded attachment handles, scanned local paths, and media tool results.
- **Composer intake uses DSH's native upload path.** The composer's `+` menu is the only upload entry; its file pickers are widened to **all files** (`accept="*/*"`), and drag-and-drop/clipboard/pick paths use the same native `conversation.createDrafts` → DSH `fileUpload` pipeline that images and other files use, bypassing the kernel's image-only intake. Pending attachment cards show real thumbnails — image thumbnail, video first frame, audio waveform, PDF first-page thumbnail/file card — with name, size, and upload progress. In main sessions, typing or pasting a local media path in the composer automatically converts it into a real attachment card. Nothing is sent to a plugin-specific upload endpoint or staged in a plugin directory. When the message is sent, DSH stores normal durable `file` blocks; for an admitted route, model, protocol and kind the request bridge verifies the stored attachment (real path inside DSH's attachment store `attachments/v1/files`, byte count and SHA-256 prefix) and attaches it as a protocol-native media part plus perception guidance. Otherwise the file remains an ordinary DSH attachment available to file tools. The old plugin `▷` media button has been removed. Subagent sessions do not accept file attachments and use the [path-mention fallback](#subagent-sessions-mechanism-path-mention--host-inlined-on-send) instead.
- **Native-style media tools (`read_video`, `read_audio`, `read_pdf`, `load_media`).** `read_video`, `read_audio`, and `read_pdf` mirror the built-in `read_image`: one `file_path` argument (absolute or session-working-directory relative), a `<path>…</path><type>video|audio|pdf</type><content>…</content>` envelope, and a capability gate. They require `enableBridge` and that the current model admits the kind via DSH-declared modalities or `modelOverrides` and is not in `disabledModels`; otherwise they reject with a message explaining the remedy. They also enforce the configured size limits, and duration limits (or `allowUnknownDuration`) for audio/video. PDF files are checked for the PDF magic header. On the next request the bridge strips the internal tool marker from the model-visible text and attaches the native media part where the protocol carries that kind. `load_media` is a generic convenience that picks the kind from the file extension and accepts `file_path` (or legacy `path`); `view_video` and `listen_audio` remain legacy kind-specific aliases taking `path`. Files attached from the composer can be read by any of these tools from their saved path.
- **No native video input?** For generated or existing videos when the active model does not admit video, the tools instruct the model to extract frames with a shell `ffmpeg` and read them with the built-in `read_image`. ffmpeg is not bundled and is not required for the plugin to work.

## Send fallback (ordinary-file retry when the upstream rejects native media)

If the upstream rejects a request after the bridge inlined local media as native model input, the bridge automatically retries **once**, inside the same model call, with ordinary-file representations instead of surfacing that error to the conversation:

- **Trigger:**
  - HTTP status `400`, `413`, `415`, or `422`; or
  - a 5xx error response whose body matches a media-type error signal (e.g. `invalid_request_error`, `invalid request`, `file too large`, `payload too large`, `unsupported media/content/file type`, unsupported audio/video/media format, file/media exceeds size limits, and similar).
- **Never retried:** `401`, `403`, `404`, `429`, and any other non-media 4xx error. Those responses are returned verbatim and never cause a second request.
- **Retry shape:** only the native media parts inserted by this bridge are swapped for their closest ordinary-file forms; everything else in the body, the system prompt, and untouched media stay as-is:
  - OpenAI Chat Completions → a generic `file` part (`file.filename` + `file_data` base64 data URL);
  - OpenAI Responses → `input_file` (`filename` + `file_data` base64 data URL);
  - Anthropic Messages → a `type: "document"` block (`source.type: "base64"`, best effort: Anthropic has no generic binary file block and officially supports only PDF/plain text);
  - Google generateContent has no distinct ordinary-file form for `inlineData`, so it does not take part in fallback.
- **Notes rewritten in sync:** the note for each fallback media part changes from “attached directly as native model input …” to a regular-file note (“attached below as a regular file”), so the model does not assume direct perception; notes for media that were not swapped are left untouched.
- **Boundaries:** only media actually inserted by this transform whose ordinary-file form differs from the native part are eligible; if nothing is eligible, there is no retry. If the retry also fails (or cannot be sent), the original first response is returned. Logs contain fixed messages only (model id, HTTP status or error-signal excerpt, number of fallback parts) — never the request body, media bytes, or prompts.

## Media generation subsystem

The media generation subsystem lives on its own component row, `dsh-multimodal-generation` (the package main entry `index.js` no longer registers generation tools). The image generation/editing and audio/video generation/editing tools are a **functional rewrite** that follows the semantics of the original dsh-mo-anything tools with de-mo-ified names. They are implemented inside this repository (not a runtime dependency, and no upstream source is vendored). Upstream attribution: dsh-mo-anything, MIT License, Copyright (c) 2026 CM-Silence — the full notice is kept in [NOTICE.md](NOTICE.md).

**8 tools:**

| Tool | Purpose |
| --- | --- |
| `image_settings` | Read image generation/editing settings (full snapshot, delta, or unchanged) before first use or after `needsSettings`. |
| `image_generate` | Generate a new image from text with the active image model and provider. |
| `image_edit` | Edit or remix existing images from 1–16 reference images. |
| `media_settings` | Read audio/video generation settings (optionally narrowed by kind or candidate model, with that model's prompt guide and Auto options). |
| `audio_generate` | Generate speech/music/sound with the active audio model. |
| `audio_edit` | Edit or remix audio from reference audio URLs. |
| `video_generate` | Generate video from text with the active video model. |
| `video_edit` | Edit or create video from reference images and/or videos. |

- **No dedicated media reading tool.** Generated images are inspected with the built-in `read_image` when the user asks; existing or generated videos are watched with `read_video` (or `ffmpeg` frame extraction + `read_image` when the model lacks native video input); existing audio is heard with `read_audio`.
- **Catalog size:** 18 image protocol adapters (`google-gemini`, `recraft`, `ideogram`, `stability`, `dashscope-qwen-image`, `dashscope-wanx`, `a1111`, `comfyui`, `swarmui`, `bfl`, `fal`, `replicate`, `modelscope`, `openai-responses`, `openrouter-images`, `tokenhub-hy-image`, `openai-chat`, `openai-images`) and 50 audio/video generators (TTS, music, sound effects, video; hosted, OpenAI-compatible, ComfyUI, and local runtimes).
- **Model selection:** the user chooses the active provider/model. In Model Auto the calling model must pass an exact id from `settings.models`; candidate details (`promptGuide`, `audioType`, delegated Auto options, reference capabilities, `candidateRevision`) are read with `image_settings model=…` / `media_settings model=…`. In fixed mode the model is omitted or the exact active id is passed; tools never switch providers to bypass a failure. In Auto, output/settings parameters are passed through `options` only when listed under `settings.options`.
- **Settings handoff:** read the latest `outputLimit` before submitting. Before the first generation in a session, call `image_settings` / `media_settings`; if a generation tool returns `needsSettings`, nothing has been submitted — apply the returned settings (delta/full snapshot) and retry on a later step. `promptGuide` and the preset system follow the active model: the image side injects the current model's prompt dialect/formula and settings state into the system prompt section, the audio/video side returns the model's `promptGuide`, `audioType`, Auto parameters and reference capabilities from `media_settings`; `promptPreset` templates (with or without a `{prompt}` slot) are applied per the returned guide.
- **Outputs:** generated files are saved into the session working directory under `generated-images/`, `generated-audio/`, or `generated-videos/` (falling back to `~/.dsh/dsh-multimodal-support/out/` when there is no session working directory) and delivered as tool results; the local file preview route serves them through per-file HMAC-signed tokens.

### Configuration storage and one-time import

- Plugin config: `~/.dsh/dsh-multimodal-support/media.json` (directory overridable with env `DSH_MULTIMODAL_SUPPORT_HOME`), with the three sections `image`, `audio`, and `video` (each holds `providers`, `active`, and defaults such as `outputLimit`).
- **One-time, read-only import from mo:** on first run — only when the plugin's own `media.json` does not exist, is empty, or is `{}` — it reads the old dsh-mo-anything configs `~/.dsh/mo-image/config.json` and `~/.dsh/mo-anything/config.json` (the mo config directory follows `DSH_HOME`, default `~/.dsh`) **including stored credential fields** and writes its own `media.json` once. After that the two sides never write each other: the mo files are only a read-only import source and are never modified; a valid plugin `media.json` is never overwritten by a later migration.
- The generation model selector, the sidebar `Generation` settings section, and the generation row card all read and write this config directly through the local `/api/dsh-multimodal-support/config` route, with changes applying immediately; `media.json` is the single source of truth for the generation subsystem.
- API keys entered through the settings save are written to DSH's credential store when the provider has a credential reference and the service is available; otherwise the key is kept in the local `media.json`. Keys are used only for requests to the generation provider endpoints that you configured. See [PRIVACY.md](PRIVACY.md).

## Interaction UI (final v3 — implemented)

All of the following is implemented and has been accepted in live use:

- **Composer:**
  - **Generation model selector:** a native-style `Generation models` trigger on the right side of the composer opens a panel with vertical `Image generation` / `Audio generation` / `Video generation` selectors (each showing the active model or Auto, with a warning dot when unconfigured); picking one drills into that kind's model menu (searchable, switch Auto/fixed model, open model management). It renders identically in main and subagent composers.
  - **Upload entry:** the `+` menu is the only upload entry; file inputs are widened to **all files** (`accept="*/*"`, and the kernel `disabled` state on subagent inputs is cleared). Drag-and-drop, paste, and pick all use the same `conversation.createDrafts` → DSH `fileUpload` native pipeline, bypassing the kernel's image-only intake. The old plugin `▷` media button is removed.
  - **Attachment cards:** image thumbnail; video first-frame thumbnail (falls back to a file card); audio waveform (simplified placeholder if decoding fails); PDF first-page thumbnail (lazily rendered by the local vendored PDF.js, with a PDF placeholder until ready and a file-card fallback on failure). Cards carry name, size, upload progress, retry and remove.
  - **Local-path auto-conversion:** in main sessions, typing or pasting a local media file path into the composer converts it into a real attachment card through native upload (no plugin staging directory).
- **Tool-call rows (14 native-style toolviews):**
  - 6 read tools: `read_video`, `read_audio`, `read_pdf`, `load_media`, `view_video`, `listen_audio`. Expanded rows show media previews alongside raw output: video frame strip/player, audio waveform/player, PDF side panel/file card (preview load failures degrade to a file card with a path link — never a blank screen).
  - 8 generation/settings tools: `image_generate`, `image_edit`, `audio_generate`, `audio_edit`, `video_generate`, `video_edit`, `image_settings`, `media_settings`. Generation rows expand into per-kind previews for images/videos/audio (gated by `mediaPreview`, autoplay by `mediaAutoplay`), `needsSettings` results offer an `Open model settings` action, and generation results also get turn-tail previews following the same switches.
- **Settings:**
  - **Standalone sidebar `Generation` section:** ordered after the native `Models` section; switches kinds with an `Image | Audio | Video` segmented control. Each kind holds Current model (Auto/fixed, provider and model dropdowns, health dot), Providers (add/edit/delete, protocol adapter, request URL, model list, write-only API key), Model profiles (model id, prompt settings, and the `Custom format` switch — inherits provider protocol and URL by default, and when enabled **overrides** the protocol adapter, request URL, and headers per model — plus size/quality/duration/voice and other protocol params), Prompt (optimization toggle, preset library), and Generation behavior (output limit, proactiveRead). The native `Models` page has a `Media generation models →` entry at the bottom.
  - **Two groups of plugin cards:** the two-tab form on the bundle detail page (Bridge settings / OpenCode session-header settings) and each of the three component rows' `Configure` cards (see [Settings](#settings-ui--yaml)); the generation row card offers quick per-kind model selection, quick toggles, and `Open full generation settings →`.
- **Implementation notes:** the client takes over only its own entry points (the composer attachment slot at priority −10, the generation selector seat on `conversation.input.right`, the `tool.call.toolview` keys of its own 14 tools, the generation settings section, and turn-tail previews) and never overrides built-in `read_image` or other kernel-owned tool views. The kernel patch is an independent, optional alternative for kernel-level `read` row titles.

## Subagent sessions (mechanism: path mention → host-inlined on send)

Subagent (steering) composers render the full set of plugin UI: the composer's `Generation models` selector with its panel and model menus, the attachment card slot, the all-file picker (`accept="*/*"`, kernel `disabled` state cleared) and drag-and-drop, plus all 14 tool-call rows and turn-tail previews.

> **Important: the subagent protocol does not accept file attachments.** DSH Host rejects file parts on subagent input with `subagent/attachment-invalid`, so subagents have no upload channel. The mechanism therefore differs from main sessions even though the end result is equivalent.

- **Main session:** picking/dropping/pasting a file → `conversation.createDrafts` → DSH `fileUpload` stores it as a native attachment; on send the bridge verifies the attachment and inlines it as a native media part.
- **Subagent session:** when local media files are picked or dropped, the client **does not call upload**. Instead each file becomes a path mention `@"<absolute path>"` (quoted, so paths with spaces stay intact) appended to the subagent composer draft, and a local visual card is shown above the draft (local thumbnail for video/image, file name otherwise; browser-local object URL only — no upload, nothing written to disk). The card is always labelled **`Inlined with the message on send`** (`发送时随消息内联`). On send, the host's `autoScanUserPaths` extracts `@"absolute path"` from the user message (it also recognizes `file://`, quoted, backticked and Markdown-linked paths, and bare path tokens), maps the extension to a media kind, reads the local file, and inlines it as a native media part at the request boundary.
- **Typing/pasting a path in a subagent:** this does not trigger auto-conversion into an attachment card (auto-conversion is disabled in subagents so `@"path"` is never mistaken for an upload); `@"absolute path"` stays verbatim in the draft and is likewise inlined by the host on send. Cards disappear once the draft is cleared by sending.
- **Main-session fallback:** if the native upload fails in a main session (`createDrafts` throws or `addAttachments` returns false), the draft is released and the same `@"absolute path"` mention fallback is used, with the host inlining on send.
- Limits match main sessions: the kind must pass the protocol capability matrix and model gate and stay within size, duration, and total-budget limits; otherwise the path text stays as-is and no media bytes are sent.

## Privacy and security

- No telemetry, analytics, remote configuration, runtime dependencies, or install-time scripts.
- **Bridge:** media bytes leave the machine only in HTTPS `POST` requests to the bridged endpoint families on hosts in `targetHosts` for admitted models, under the configured size, duration, and total-budget limits. Auxiliary-purpose LLM calls (titles, compaction) and HTTP URLs in text are never scanned for local files to upload.
- **Media read tools:** local files are read only when the model invokes a read tool; results expose a clean envelope after the internal marker is stripped.
- **Media generation:** outbound network requests happen only when a generation/editing tool is invoked, against the provider endpoints you configured, using your own credentials. There is no background generation. Generated files are written locally under the session working directory (or the plugin data directory fallback). PDF first-page previews are rendered by the local vendored PDF.js (`vendor/pdfjs/`, pdfjs-dist 6.3.289) loaded lazily from a local static route; no external CDN is contacted.
- **Send fallback:** when the upstream rejects native media, the bridge retries once against the same endpoint with ordinary-file parts only — no new destination is added.
- **Composer and subagents:** in main sessions, picked/dropped/pasted files go through DSH's native upload. The subagent protocol rejects file attachments, so the client only writes `@"absolute path"` mentions into the draft and shows local visual cards without uploading; on send the host reads the local media via `autoScanUserPaths` and inlines it only if the route/model admits it.
- **Credentials:** API keys are stored in DSH's credential store or the local plugin config under `~/.dsh/dsh-multimodal-support/`, used only when calling your configured generation provider endpoints, never written into the repository or logs, and tests use fake credentials. The local `GET /api/dsh-multimodal-support/config` route returns browsers only a sanitized view: `hasKey` / `keySource` for image providers, `keyConfigured` plus a per-credential boolean map for audio/video providers — never plaintext key material. Plaintext keys are removed before the response.
- **Local routes:** the generation subsystem registers only local `webServer` routes under `/api/dsh-multimodal-support` (config read/save, signed preview files, and a static prefix route `…/pdfjs/*` serving PDF.js assets read-only from `vendor/pdfjs/`). All require DSH authentication; config read/save additionally enforces same-origin/local-host checks and rejects cross-site requests. Preview files are served read-only through HMAC-signed per-file tokens, and the PDF.js static route serves only allowlisted vendored assets inside the vendor root (no traversal). The plugin adds no upload endpoint and no separate staging directory for composer media.
- **Logs:** the bridge logs only model id and attached media part count; an ordinary-file fallback logs fixed messages only (model id, HTTP status/error-signal excerpt, number of fallback parts); generation config/tool logs are fixed messages. API keys, headers, media bytes, and prompt text are never logged.
- See [PRIVACY.md](PRIVACY.md) for the full data-flow, credential storage, and pre-publication audit.

## Development

```sh
npm install   # installs devDependencies (only @deepseek-ai/schemastery, for Config schema tests)
npm test      # node --test
```

License: [MIT](LICENSE) © 2026 ayst-z. The media generation subsystem is a functional rewrite inspired by dsh-mo-anything (MIT © 2026 CM-Silence); see [NOTICE.md](NOTICE.md).