# dsh-multimodal-support
Native video, audio, and PDF input bridge for model routes in [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness), plus an on-demand media generation subsystem with background jobs, mandatory confirmation cards, pricing and balance insights, and rule-driven per-session request headers. The plugin does not modify DSH core files or `app.asar` by default; `kernel-patch/` is an optional, opt-in source alternative that you apply yourself (see [Optional kernel patch](#optional-kernel-patch)).

[English](README.en.md) | [中文](README.zh.md)

GitHub topics: `dsh-plugin` · `deepseek-harness` · `multimodal`

## What's new in 2.1.0
Version **2.1.0** is **backward compatible with 2.0.0**: it adds tools metadata, hooks, local routes, configuration fields, and UI cards without removing 2.0.0 fields or renaming 2.0.0 tools. The bundle still installs the same three component rows (`dsh-multimodal`, `dsh-opencode-session-header`, `dsh-multimodal-generation`), all enabled by default.

- **Background generation jobs for all six tools — with pre-call handshake and concurrent batches.** After non-empty `preferences` is supplied (and confirmation passes or is exempt), tools preflight all tasks and submit **one** `ctx.jobs.start` job (`kind: 'media-generation'`, 64 KiB output limit), returning immediately `{ status: 'running', jobId, kind, model, hint }` (batch adds `count: N`). Inside the job, up to **8** tasks run concurrently via `Promise.allSettled` on one shared abort signal; DSH notifies the owner agent on completion (next step while busy, waking when idle), and `job_kill` cancels the whole batch. Missing `jobs` or failed `jobs.start` falls back to synchronous execution (batch sync returns `{ items, total, succeeded }`).
- **Background completion notices are plain text — no automatic file presentation.** Job completion delivers text (for images, a Markdown link to the signed local preview URL plus the local file path; for audio/video, local path, link, and duration). Background jobs do **not** emit `deliverables/presented` cards or turn-tail media previews, and never claim to have inspected the output.
- **Pre-call question handshake + multi-level confirmation card.** Optional `preferences` on all six generation/edit tools: first call without non-empty `preferences` (or with `{}`) returns `{ status: 'needs_questions', kind, tool, rules, note }` (question templates, `instructions`, optional `sizeTable`, `example`) — **no submit, no preflight, no job, no usage, no confirmation card**. Model asks via `ask_user_question` once (adjusting/omitting known items, or skipping with `{ skipped: true }`), maps answers into real arguments, and re-calls the same tool with `preferences`. A `tools/pre-execute` gate then shows a confirmation card via `userQuestions` with unique id `confirm-generation-<uuid>`, rendered by the plugin's three-level client card (summary grid, foldable prompts/params, nested raw JSON fold) using an in-memory payload map served by a private local route. **Allow** (`允许执行`) proceeds; **Reject** (`拒绝`)/skip/timeout never creates a job or calls upstream.
- **Works even under `danger-full-access` (`approval: never`).** DSH presets that set `approval: never` auto-reject native `approval` asks without showing a card. Routing the confirmation card through `userQuestions.ask({ intent: { kind: 'approval', ... } })` shows the card regardless of that approval policy. When `userQuestions` is unavailable or inapplicable (for example delegated callers), the gate falls back to the native approval service (fail-closed by policy).
- **Rejection / cancellation / timeout follow-up with an options card.** When a user rejects or cancels (`APPROVAL_REJECTED`, `APPROVAL_CANCELLED`) or the card times out (`APPROVAL_TIMEOUT`), a `tools/post-execute` hook appends a bilingual hint telling the model **not** to retry, alter parameters to bypass, or switch tools. Instead the model must call `ask_user_question` with an options card offering at least **Retry with the same parameters**, **Change parameters and retry**, and **Cancel this generation** (or short numbered options if `ask_user_question` is unavailable).
- **Multi-image and multi-task batches (`tasks` and `output_count`, no quantity cap).** All six tools accept `tasks` (any number of task objects, at least 1) or `output_count` (any positive integer, default 1 → N concurrent copies): unified all-or-nothing preflight, then one background job running them concurrently. Every tool call is one independent application confirmed once; all tasks must be included in that single request. Partial success settles job status `completed` and all-failed `failed`, with per-item result/failure lines; usage records only actually successful tasks (failed/cancelled/unsubmitted tasks are never counted, and per-task `output_count` is stripped so a task item cannot inflate usage). `output_index` and `batch_confirmation` are **deprecated and ignored**, and `authorizeOutput` is a direct pass-through (no two-step batch warning or slot locks).
- **Free-model exemption via `skipModels` (on submission calls with preferences).** Default `skipModels` is `mimo-tts, mimo-v2.5-tts`: with non-empty `preferences`, matching calls skip card and cost lookup and run without limit. Without `preferences` the handshake still returns question rules first (never a card); pass `preferences: { skipped: true }` to go straight to generation. Clear `skipModels` to empty to restore confirmation for all.
- **Xiaomi MiMo TTS (`mimo-tts`) added.** New audio provider preset `mimo-tts` (label `Xiaomi · MiMo TTS` / `小米 · MiMo TTS`) using `POST https://api.xiaomimimo.com/v1/chat/completions` and returning base64 audio in `choices[0].message.audio.data`. Three free models: `mimo-v2.5-tts` (speech and singing with `options.style: "sing"`, 8 built-in voices), `mimo-v2.5-tts-voiceclone` (voice cloning via `audio_edit` and an HTTP(S) reference-audio URL), and `mimo-v2.5-tts-voicedesign` (voice design via `options.voiceDesign`). Audio/video presets and generators total **51** (**35 audio + 16 video**); image adapters are **18**.
- **Price list and estimated cost on confirmation cards.** A local `pricing.json` store (empty by default — no built-in reference prices) prices models by `image`, `second`, `1k_chars` (1k chars), `track`, or `call`. When no price is configured, the card shows a clear hint pointing to **Settings → Generation → Settings → Price list** (or `price: 0` to mark a model explicitly free). Missing prices never block generation.
- **Local usage ledger and usage card.** Every successful generation — background or synchronous — appends a record to local `usage.json` (provider/model, quantity, unit, unit price, currency, cost or `null`, jobId, status, timestamp; **never prompts or keys**), capped at 5,000 entries. The **Usage & cost** card summarizes today / this month / all time and groups by model.
- **Account balance polling.** A host balance poller (5-minute TTL and 5-minute timer cadence, 10-second timeout, concurrent request deduplication, clean disposal) queries official balance endpoints for Moonshot/Kimi, DeepSeek, and MiniMax, and exposes only whitelisted snapshot fields through a private local route. The **Account balances** card refreshes every 60 s and on demand. Xiaomi MiMo TTS and OpenCode Go have no public balance API and are explained in the card footnote.
- **Bundled runtime skill `media-generation` (concise application-flow version).** Static bundled skill on optional `skills` service (disposed on teardown), now a compact rules-only guide (**2,005 characters / 3,878 UTF-8 bytes, 31 lines, 5 H2 sections**): 8 tools, 8 ordered steps (settings → handshake → ask_user_question → preferences re-call → multi-level card Allow → background job → rejection options card → application rules), multi-task `tasks`/`output_count` summary, free-model rule, and pointers to docs (`docs/README.zh.md`「媒体生成子系统」and `docs/DETAIL.md` — plus this README) for detailed parameters. Hosts without a skill service are unaffected.
- **Native Settings UI reorganized into Models / Settings tabs.** **Settings → Generation** now opens with **Models** and **Settings** tabs. Models has kind segments (Image / Audio / Video), a Current model row card, native-style `rowCard` provider cards with credential dots and in-place editors, expandable single-model settings rows, and **+ Add provider**. Settings has six cards in fixed order: **Prompt**, **Generation behavior**, **Confirmation**, **Account balances**, **Price list**, and **Usage & cost**.
- **Expanded local routes and test suite.** Private routes now also include `GET …/confirmations/<id>` (structured confirmation payload for the custom card) alongside `GET/PUT …/pricing`, `GET …/usage`, and `GET …/balance?refresh=1`. Also includes the bridge plugin's private `GET …/bridge/models` catalog route used by the inline input-type checkboxes injected into each native model row. Full `node --test` passes **346 tests, 0 failures** (verified locally).

## What it does
- Converts referenced local video, audio, and PDF media into **protocol-native** content parts at the request boundary for OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, and Google generateContent routes (see [Protocol and format matrix](#protocol-and-format-matrix)).
- Registers model-callable **`read_video`**, **`read_audio`**, and **`read_pdf`** tools in the same style as DSH's built-in `read_image` (one `file_path` argument, a `<path><type><content>` envelope, and a route/model capability gate), plus generic **`load_media`** and legacy aliases **`view_video`** / **`listen_audio`**.
- Uses **DSH native upload** for composer media: the **`+` menu** is the only upload entry, file pickers are widened to all files (`accept="*/*"`), pending cards render real thumbnails (image thumbnail, video first frame, audio waveform, PDF first page), and typing or pasting a local media path in a main-session composer converts it to a real attachment card.
- **Retries once with ordinary-file parts** when an upstream rejects bridged native media with media-rejection statuses or 5xx media error signals — same endpoint, same credentials, no new destination (see [Send fallback](#send-fallback-ordinary-file-retry)).
- **Subagent-aware composer and host intake:** subagent composers get the same selector, cards, and 14 tool-call rows; because the subagent protocol rejects file attachments, files enter drafts as `@"absolute path"` mentions and are inlined by the host on send when admitted (see [Subagent sessions](#subagent-sessions)).
- **Capability-driven model gate:** no hard-coded model or provider allowlists. Admission is `protocol capability matrix ∧ (DSH inputModalities ∨ modelOverrides) ∧ ¬disabledModels`.
- **Full media generation subsystem** on row `dsh-multimodal-generation` (functional rewrite inspired by dsh-mo-anything, MIT, by CM-Silence — see [NOTICE.md](../NOTICE.md)): 8 model-callable tools, 18 image protocol adapters, 51 audio/video protocol presets (35 audio + 16 video), per-model prompt guides and presets, background jobs, confirmation cards, price list, usage ledger, balance polling, and the bundled `media-generation` skill.
- **Rule-driven per-session request headers** via `dsh-opencode-session-header` (default: `x-opencode-session` on OpenCode Go routes) and **live `.volatile()` settings forms** for bridge and session-header settings (save applies immediately without remounting plugins or restarting DSH).

## Components (three, all enabled by default)
`cordis.patch.yml` inserts three rows; each has its own name, icon, description, and settings UI:

| Row id | Module specifier | Default | Responsibility |
| --- | --- | --- | --- |
| `dsh-multimodal` | `dsh-multimodal-support` (package main entry, `index.js` → `multimodal.js`) | **Enabled** | Media request bridge, `read_video` / `read_audio` / `read_pdf` / `load_media` (+ aliases), composer media UI, 18 bridge settings, and the 6 media read tool-call rows. Uses the bare package name so DSH's client-module loader also mounts `client.js`. |
| `dsh-opencode-session-header` | `dsh-multimodal-support/opencode-session-header` (`opencode-session-header.js` → `session.js`) | **Enabled** | Rule-driven per-session request headers (default `x-opencode-session` on OpenCode Go routes) and the 6 header settings. |
| `dsh-multimodal-generation` | `dsh-multimodal-support/generation` (`generation.js` → `host/generation.js`) | **Enabled** | Media generation subsystem: 8 generation/settings tools, confirmation & rejection hooks, background jobs, pricing/balance stores, 7 local route registrations (incl. confirmations payload route), bundled `media-generation` skill, image prompt section + confirmation rule, and the 8 generation/settings tool-call rows. |

Notes on component boundaries:

- Package main entry `index.js` applies only the bridge on the host (and re-exports module helpers); generation tools, hooks, routes, skill, and generation prompt sections attach only from the `dsh-multimodal-generation` row.
- Toggling rows in **Plugins** is independent. Disabling `dsh-multimodal-generation` removes the generation tools, its routes (including the local PDF.js asset route and signed preview route), its prompt sections, and its skill registration; PDF first-page thumbnails then fall back to file cards.
- Bridge and header settings are persisted by DSH's settings service into the profile patch; generation settings live in `~/.dsh/dsh-multimodal-support/media.json`.

## Requirements, installation, and upgrade
### Requirements
- DSH version satisfying `engines.dsh` in `package.json`: **`^0.4.0-alpha.1`**.
- For the bridge: your own configured provider routes and credentials on OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, or Google generateContent endpoints. The bridge does not create routes and does not read API keys.
- For media generation: at least one provider and model configured in **Settings → Generation** (or `media.json`), with API keys in DSH's credential store (referenced by `keyRef` / `apiKeyEnv`) or environment variables. For Xiaomi MiMo TTS, a Xiaomi MiMo platform API key referenced by your configured credential ref (commonly `MIMO_API_KEY`).
- For account balance polling: credentials named `KIMIAPI_API_KEY`, `DEEPSEEK_API_KEY`, or `MINIMAX_API_KEY` in DSH's credential store or environment (only adapters with a configured key make network requests).
- **No ffmpeg/ffprobe dependency.** Duration parsing is pure JavaScript in memory. A local `ffmpeg` is optional only when you want frame extraction for models without native video input (or video checking by frame).
- Optional kernel patch only: system **Node.js >= 18** (not Electron's embedded runtime) and `@electron/asar`.

### Install

~~~sh
dsh plugin --profile web add github:ayst-z/dsh-multimodal-support
# or a prebuilt release tarball (tag and file version must match the release you install)
dsh plugin --profile web add https://github.com/ayst-z/dsh-multimodal-support/releases/download/v<version>/dsh-multimodal-support-<version>.tgz
~~~

Use `--profile desktop` for the desktop profile. The published npm/release tarball ships the plugin entries, `cordis.patch.yml`, `client.js`, `host/`, `prompts/`, `providers/`, `vendor/pdfjs/`, `kernel-patch/` (source only), icons/locales, `NOTICE.md`, `README.md`, `README.zh.md`, `PRIVACY.md`, `docs/`, and `LICENSE`. **`.github/` is not in `package.json` `files` and is not shipped in the npm package**, so the GitHub reward QR image is never part of an installed package.

### Upgrade and reload rules
Upgrading from **2.0.0 to 2.1.0** is non-breaking: existing providers, model lists, active selections, prompt presets, and bridge/header settings keep working. Still, 2.1.0 changes host modules, mounts new hooks and routes, and registers a skill at startup — follow the reload rules below.

| What changed | How to make it take effect | Restart needed? |
| --- | --- | --- |
| Host JS modules (`multimodal.js`, `session.js`, `generation.js`, `host/*`, `providers/*`, `prompts/*`, `config.js`, `options.js`, `media.js`, `duration.js`) | **Restart the DSH host process** (fully quit DSH including tray/background processes and start it again) **or recompose the profile** (disable/re-enable or reload the plugin rows so Cordis re-imports the modules) | **Yes** — hot module code is not re-imported by saving settings forms |
| Confirmation hooks, background jobs, balance/pricing stores, new routes, bundled skill | Same as host modules (mounted inside `applyGeneration` / route registration) | **Yes** — restart host or recompose profile; `media-generation` then appears in the skill catalog after reload |
| `client.js` (composer, tool rows, Settings tabs/cards) | **Refresh the DSH page / webview** after the host serves the updated bundle (hard refresh or reload window) | Page refresh only (do it after host restart when upgrading both) |
| Bridge / session-header settings (24 fields) | Save in the form — declared `.volatile()` | No — live immediately |
| Generation config (`media.json`: providers, models, active, `behavior.confirmation`, etc.) | Save in **Settings → Generation** (via local config route), or edit `media.json` on disk | No — file-stamp check reloads external edits on the next read; UI saves apply immediately |
| `pricing.json` | Edit via **Price list** card or `PUT …/pricing` | No — in-memory cache updates atomically |

- **HMR note:** DSH's client-plugin HMR receiver only hot-reloads client plugins without a browser refresh when a development watcher is actively rebuilding bundles (for a DSH source checkout, `pnpm run dev:web` running against that checkout). For a normal installed release/npm plugin there is no client HMR build watcher: **refresh the existing DSH page** to load new `client.js`. Never start a second replacement `dsh web` server on another port expecting it to update an already-open GUI — verify the existing GUI URL after refreshing.
- **Bridge/header settings forms** save through DSH's official settings service; leaving a field blank or resetting it reverts to composition/schema defaults.

**Upgrading from 1.x (historical 2.0.0 breaking changes still apply):**

- Old `extra*` fields (`extraVideoModels`, `extraAudioModels`, `extraPdfModels`, …) and static allowlists were removed in 2.0.0; use `modelOverrides` instead. Admission is the model gate above.
- Generation tool names dropped the `mo` prefix/suffix (`mo_*` tools are no longer registered); dsh-mo-anything's separate media read tools are not provided — use `read_image`, `read_video`, `read_audio`, `read_pdf`, or `load_media`.
- Generation configuration lives in `~/.dsh/dsh-multimodal-support/media.json` (now schema **v2**). Older v1 sectioned `media.json` files are upgraded once in place to v2 on first read. One-time read-only import from mo is described in [Configuration storage and one-time import](#configuration-storage-and-one-time-import). **Credential note:** v2 stores only credential references and strips plaintext secret fields; if a legacy file held only a plaintext key with no `keyRef`/`apiKeyEnv` reference, re-enter the key in the provider form after upgrading (or set the referenced environment variable). See [Privacy and security](#privacy-and-security).

## Input bridge and read tools
### Model capability gate
There is no built-in allowlist of video/audio/PDF-capable models or providers. A media kind (`video`, `audio`, or `pdf`) is admitted for request-body bridging only when **all** of these hold:

1. **Protocol capability matrix** — the request's endpoint family carries that kind:

   | Request endpoint suffix | Protocol | `video` | `audio` | `pdf` |
   | --- | --- | --- | --- | --- |
   | `/chat/completions` | OpenAI Chat Completions | yes | yes | yes |
   | `/responses` | OpenAI Responses | yes | yes | yes |
   | `/messages` | Anthropic Messages | yes | **no** | yes |
   | `/models/<id>:generateContent`, `:streamGenerateContent` | Google generateContent | yes | yes | yes |

2. **Model capability** — either the model declares the kind in DSH's resolved model info (`inputModalities` from `llm.resolveModelInfo(provider, model)` — the same contract `read_image` uses), **or** a matching `modelOverrides` entry grants it.
3. **Not excluded** — neither the bare model id nor its `provider/model` id is listed in `disabledModels`.

Additional request conditions: `enableBridge` is `true`, the call is a **main model call** (`purpose` undefined — titles, compaction, and other auxiliary calls are never rewritten), the request is an **HTTPS `POST`** whose host is in `targetHosts`, and every attached file passes size, duration, and total-budget checks.

**Media read tools** (`read_video` / `read_audio` / `read_pdf` / `load_media`) check `enableBridge` and the model gate (steps 2–3) when invoked, plus file size/duration/magic checks. Whether a tool result is then inlined as a native media part on the next request still depends on step 1 (protocol matrix): an audio read result is never emitted over Anthropic Messages, which does not carry audio.

#### modelOverrides syntax
One entry per line in the settings form (one array item in YAML), formatted as `<target>: <modalities>`:

~~~text
gemini-4-argon: video,audio,pdf
opencode-go/kimi-k3: video
my-relay/gpt-6-luna: pdf
~~~

- `target` is a bare model id or `provider/model` (at most one `/`, non-empty parts, no whitespace/commas/semicolons). A target **with** a slash matches only that provider and model; a bare model id matches that model across providers. Matching is case-insensitive.
- `modalities` is a comma-separated non-empty subset of `video`, `audio`, `pdf`.
- Multiple matching entries are unioned. Overrides are an **OR addition** on top of DSH-declared modalities — they never remove a declared modality.
- **Rejected on save:** empty entries, malformed targets (bad slash count, empty target/provider/model, embedded spaces or separators), unknown modalities, duplicate modalities in one entry, and **duplicate targets** (case-insensitive). At runtime, invalid entries in a stored list are ignored.
- `disabledModels` (model ids or `provider/model`, case-insensitive) **always wins** over both declared modalities and overrides, blocking both request bridging and the media read tools.
- Refusal messages tell the model how to fix a non-admitted model: declare the modality in DSH model settings or add `<model>: <kind>` to `modelOverrides`; models excluded via `disabledModels` get a distinct exclusion message.

#### Input-type checkboxes rendered by the bridge plugin

No DSH kernel or `app.asar` modification is needed for the input-type UI. Instead of a separate panel at the bottom of the Models page, the plugin injects checkboxes directly into every expanded model row's native input-type line:

- **Where and how:** `installBridgeInputTypeInjector` in `client.js` scans native `fieldset`s (legend `Input types` / `输入类型` etc.), reads `model`, `provider` and declared modalities from the React fiber, clones the native `Checkbox` `<label>` DOM and appends **Audio / Video / PDF** checkboxes to the right of **Text / Image**. Native Text/Image controls are untouched. `settings.models.footer` keeps only the generation entry link.
- **Data source:** the bridge host mounts a private, authenticated, read-only route `GET /api/dsh-multimodal-support/bridge/models` (`host/bridge-models.js`). It reads model ids, display names and `inputModalities` through DSH's public `llm.listProviders()` / `llm.listModels(provider)` (falling back to `llm.resolveModelInfo`), and returns only the allowlisted modalities `text/image/audio/video/pdf` — never credentials. The catalog is used when a toggle expands a bare entry into `provider/model` entries for every known provider.
- **Checked and disabled states:** checked = declared natively by DSH OR covered by `modelOverrides`. A natively declared media kind stays checked and disabled; models excluded by `disabledModels` are disabled; an invalid/duplicate `modelOverrides` draft disables all injected checkboxes with a hint to fix it. Text/Image remain driven by the native controls.
- **Write-back to `modelOverrides`:** toggling reads the config service's raw namespace view (`value/user` and `revision`) and calls `scope.mutate([{ op: 'set', path: ['modelOverrides'], value: [...] }], revision)` (or `unset` when clearing), saving the `dsh-multimodal` component config to the profile automatically — no separate save bar. Reading the raw view works around `SettingsFormModel` staying in `loading` (with an empty `value`) when the plugin config uses a custom validation schema; the mirror update triggers the inline state sync. To make per-model unticking possible, a bare entry such as `mimo-v2.6-flash: video,audio` is expanded on the first toggle into `provider/model: kinds` entries for every currently known provider advertising that model id (sibling rows keep their checked state); unrelated entries are preserved; kinds are emitted in `video,audio,pdf` order.
- **Fallback:** a failing `/bridge/models` route does not affect reading checked state; if the catalog is unavailable during a toggle, entries are generated for the current `provider/model` at minimum. Native model settings and bridging keep working.

### Protocol and format matrix
Bridge dispatch is automatic from the request URL (including OpenCode Go Responses/Messages/Google routes whose base URL ends with these suffixes):

| Endpoint family | `video` native part | `audio` native part | `pdf` native part |
| --- | --- | --- | --- |
| OpenAI Chat Completions (`/chat/completions`) | `video_url` with base64 data URL | `input_audio` | `file` part with `file_data` base64 data URL |
| OpenAI Responses (`/responses`) | `input_video` | `input_audio` (`audio_url` data URL) | `input_file` (`file_data`) |
| Anthropic Messages (`/messages`) | `type: "video"` block with base64 `source` | — (not carried) | `type: "document"` block with `application/pdf` base64 `source` |
| Google generateContent (`…:generateContent` / `…:streamGenerateContent`) | `inlineData` | `inlineData` | `inlineData` (`application/pdf`) |

- Formats: video `.mp4` / `.mov` / `.avi`; audio `.mp3` / `.wav` / `.m4a` / `.aac`; PDF `.pdf` (bytes must start with `%PDF-`). The same size, duration, total-budget, and model gates apply to uploaded attachments, scanned user paths, and read-tool results.
- Anything outside the conditions (non-HTTPS URL, non-POST, host outside `targetHosts`, auxiliary `purpose`, unparsable JSON body, unadmitted model/kind) is forwarded **untouched**.

### Composer intake and native uploads
- The composer's **`+` menu is the single upload entry**. The plugin widens composer file inputs to `accept="*/*"` (clearing the kernel's `disabled` state on subagent inputs) and handles pick / drag-and-drop / paste in the capture phase so non-image files reach DSH's own `conversation.createDrafts` → `fileUpload` pipeline rather than being dropped by an image-only intake.
- Pending attachment cards show real thumbnails: image thumbnail, video first frame (file-card fallback on decode failure), audio waveform (simplified placeholder on decode failure), or PDF first page rendered lazily by local vendored PDF.js (PDF placeholder until ready, file-card fallback on error), plus name, size, upload progress, retry, and remove.
- In **main sessions**, typing or pasting a local media path in the composer auto-converts it into a real uploaded attachment card.
- Nothing is sent to a plugin upload endpoint and nothing is staged in a plugin directory. On send, DSH stores durable `file` blocks; the bridge verifies stored handles (real path inside DSH's `attachments/v1/files` store, byte count, and SHA-256 prefix) and converts admitted ones into native media parts with perception guidance (`injectGuidance`). Non-admitted files stay ordinary DSH file attachments.
- If native upload fails in a main session (`createDrafts` throws or `addAttachments` returns false), the draft is released and replaced with an `@"absolute path"` mention, which the host inlines on send via `autoScanUserPaths`.
- The old plugin `▷` upload button has been removed.

### Media read tools

| Tool | Arguments | Kind behavior |
| --- | --- | --- |
| `read_video` | `file_path` (required) | Video (`.mp4/.mov/.avi`), mirrors `read_image` style |
| `read_audio` | `file_path` (required) | Audio (`.mp3/.wav/.m4a/.aac`) |
| `read_pdf` | `file_path` (required) | PDF (`.pdf`, `%PDF-` header verified) |
| `load_media` | `file_path` (or legacy `path`) | Picks video / audio / PDF from file extension |
| `view_video` | `path` | Legacy alias of video reading |
| `listen_audio` | `path` | Legacy alias of audio reading |

- Paths may be absolute or relative to the session working directory. Results use the `read_image` envelope: `<path>…</path><type>video|audio|pdf</type><content>…</content>`.
- Each call enforces `enableBridge`, the model gate (declared modality or `modelOverrides`, not `disabledModels`), per-file size caps, duration caps for audio/video (respecting `allowUnknownDuration`), and PDF magic bytes.
- On the next request, `attachToolResults` lets the bridge strip the internal marker from model-visible text and attach the native media part on protocols that carry that kind. Uploaded composer files can be re-read with these tools from their saved path.
- **No native video input on the model?** Tool guidance instructs using shell `ffmpeg` to extract frames and reading them with the built-in `read_image`. `ffmpeg` is neither bundled nor required by the plugin.

### Send fallback (ordinary-file retry)
If upstream rejects a bridged request, the bridge retries **at most once**, inside the same model call, with ordinary-file forms:

- **Retry triggers:** HTTP `400`, `413`, `415`, or `422`; or a **5xx** response whose body matches a media error signal (such as `invalid_request_error`, `invalid request`, `file too large`, `payload too large`, `entity too large`, `request too large`, `unsupported media/content/file type`, unsupported audio/video/media format, file/media format unsupported or invalid, or size-limit messages). 5xx bodies are read from a `clone()` so the original response stays intact.
- **Never retried:** `401`, `403`, `404`, `429`, and other non-media 4xx responses — returned verbatim with no second request.
- **What is swapped:** only parts inserted by this bridge whose ordinary-file form differs from the native part; system prompt, other content, and unswapped parts stay verbatim:

  | Protocol | Fallback part shape |
  | --- | --- |
  | OpenAI Chat Completions | `{ type: 'file', file: { filename, file_data: 'data:<mime>;base64,…' } }` |
  | OpenAI Responses | `{ type: 'input_file', filename, file_data: 'data:<mime>;base64,…' }` |
  | Anthropic Messages | `{ type: 'document', source: { type: 'base64', media_type, data } }` (best effort — Anthropic has no generic binary file block and officially supports PDF/plain text) |
  | Google generateContent | Not eligible — `inlineData` has no distinct ordinary-file form |

PDF parts that were already ordinary file parts are not swapped again. If nothing is eligible, no retry happens.
- **Notes rewritten in sync:** guidance for swapped parts changes from "attached … as native model input" to "attached below as a regular file" so the model does not assume direct perception; notes for unswapped parts are unchanged.
- **Failure handling:** if the retry cannot be sent or still returns non-success, its body is cancelled and the **original first response** is returned. Logs record fixed text only (model id, HTTP status or short error-signal excerpt, number of swapped parts).

### Subagent sessions
Subagent (steering) composers render the full plugin UI: the `Generation model` selector and its menus, attachment card slot, all-file picker and drag-and-drop, and all 14 tool-call rows.

> **Why subagents differ:** DSH Host rejects file attachments on subagent input with `subagent/attachment-invalid`. Subagents
> therefore have no upload channel; the end result matches main sessions through path mentions and host inlining.

- **Main session:** pick/drop/paste → `conversation.createDrafts` → DSH `fileUpload` stores an attachment → on send the bridge verifies and inlines it as native media.
- **Subagent session:** picking or dropping local media does **not** call upload. Each file becomes a quoted path mention `@"<absolute path>"` appended to the draft (so spaces survive), plus a browser-local visual card above the draft (video/image object-URL thumbnail or file name — no network upload, no disk write) labelled **Inlined with the message on send** (`发送时随消息内联`).
- **On send:** the host's `autoScanUserPaths` extracts path mentions — `@"…"`, `file://` URLs, quoted paths, backticked paths, Markdown links, and bare path tokens — maps extensions to media kinds, reads local files under size/duration/total-budget limits, and inlines native parts only if protocol matrix and model gate admit them. Non-admitted paths stay plain text and no media bytes are sent. HTTP/HTTPS URLs in text are never treated as local file paths.
- **Typed/pasted paths in subagents:** auto-conversion to an upload card is disabled in subagents so `@"path"` is never mistaken for an upload; `@"absolute path"` stays verbatim in the draft and is inlined by the host on send. Local cards clear when the draft is sent.

## Media generation subsystem
The generation subsystem runs on component row `dsh-multimodal-generation`. It is an independent **functional rewrite** that follows the semantics of dsh-mo-anything's generation tools with de-mo-ified names — implemented entirely inside this repository (no runtime dependency on dsh-mo-anything and no vendored upstream source). Upstream attribution: dsh-mo-anything, MIT License, Copyright (c) 2026 CM-Silence — see [NOTICE.md](../NOTICE.md).

In 2.1.0 the flow around the six generation/editing tools is:

~~~text
model calls tool (or image_settings / media_settings first — settings tools never handshake or start jobs)
  → tools/pre-execute gate: missing/empty preferences? -> allow without card (handshake call)
      non-empty preferences & skipModels match? -> allow without card (free-model exemption)
      non-empty preferences & non-exempt? -> confirmation card via userQuestions (rendered by client multi-level card UI)
          · Allow (`允许执行`) → proceed into tool execute
          · Reject / skip / timeout / abort → deny/cancel: no preflight, no job, no upstream call, no usage
            → tools/post-execute appends options-card hint (when hintAfterReject is true)
  → execute step A — pre-call preferences handshake (first statement inside execute):
      preferences missing / {} / array / non-object → return { status: 'needs_questions', kind, tool, rules, note }
      (no settings handoff, no parameter precheck, no job, no usage row, no upstream request)
  → model autonomously calls ask_user_question once using rules.questions (adapts wording/options, omits items user already gave; skips when clear or user says generate directly)
  → model re-calls SAME tool with non-empty preferences (or { skipped: true }) + mapped final parameters (size / options / prompt / tasks / output_count…)
  → execute step B (non-empty preferences; card already allowed if non-exempt):
      settings handoff (needsSettings — nothing submitted, no job; apply settings and retry on later step)
      → unified preflight for single task / every tasks[] item / output_count copies (any failure aborts whole batch — no job, no upstream call)
      → ctx.jobs.start({ kind: 'media-generation', … }) — ONE job for single, tasks[], or output_count>1 → immediate { status: 'running', jobId, … }
      → inside job: tasks run concurrently via Promise.allSettled on one shared abort signal → per-successful-task usage rows → plain-text completion notification
~~~

### The 8 generation and settings tools

All six generation/editing tools add optional `preferences` and `tasks` parameters and reuse `outputParameters` from `host/output-auth.js` (`output_count` any positive integer, default 1, no upper limit; `output_index` and `batch_confirmation` kept in schema for compatibility only — **deprecated and ignored**). `audio_edit` and `video_edit` no longer declare top-level `required` / `anyOf` in JSON schema: reference presence is checked inside `execute` for the single task or for **each** `tasks[]` entry (`checkMediaRefs`). Settings tools `image_settings` and `media_settings` remain synchronous and never run the preference handshake, confirmation card, or jobs.

| Tool | Purpose | Key arguments | Execution pipeline |
| --- | --- | --- | --- |
| `image_settings` | Read image generation/editing settings (snapshot, delta, or `unchanged`); candidate capabilities & modes | `refresh?`, `model?` | Synchronous; local read only |
| `image_generate` | Text-to-image generation | `preferences?`, `prompt` (on real run), `size?`, `quality?`, `params?`, `negative_prompt?`, `model?`, `tasks?` (any length ≥ 1), `output_count?` (any positive integer) | Gate (handshake allow / card / exempt) → `preferences` handshake if missing → settings handoff → unified preflight → 1 background job (or sync fallback) |
| `image_edit` | Reference-guided image editing | `preferences?`, `prompt`, `images?` (1–16 local paths or HTTP(S) URLs; required per task), `size?`, `quality?`, `params?`, `model?`, `tasks?`, `output_count?` | Same as above; `images` presence checked per single task or per `tasks[]` item |
| `media_settings` | Read audio/video settings (`kind`, `model`): `promptGuide`, `audioType`, Auto options, reference capabilities | `kind?` (`'audio'` / `'video'`; required with `model`), `model?`, `refresh?` | Synchronous; local read only |
| `audio_generate` | Speech, singing, music, or sound effects | `preferences?`, `prompt`, `model?`, `options?`, `tasks?`, `output_count?`, `inspect_result?` | Gate → handshake → settings handoff → unified preflight → 1 job (or sync batch object) |
| `audio_edit` | Reference-audio editing or voice cloning | `preferences?`, `audios?` (HTTP(S) URL array; required per task via `checkMediaRefs`), `prompt`, `model?`, `options?`, `tasks?`, `output_count?` | Same as above (top-level `required` removed from schema; checked per task in code) |
| `video_generate` | Text-to-video generation | `preferences?`, `prompt`, `model?`, `options?` (`ratio`, `resolution`, `duration`, audio options when Auto-listed), `tasks?`, `output_count?` | Same as above |
| `video_edit` | Reference image/video editing or generation | `preferences?`, `images?` and/or `videos?` (at least one per task via `checkMediaRefs`), `image_mode?` (`first_frame` / `first_last_frames` / `reference`), `prompt`, `model?`, `options?`, `tasks?`, `output_count?` | Same as above (top-level `anyOf` removed from schema; checked per task in code) |

There is no separate generation-media reader tool: inspect images the user asks you to check with built-in `read_image`, watch videos with `read_video` (or `ffmpeg` frames + `read_image` when the model lacks native video input), and listen to audio with `read_audio`. Tool `output.render` returns JSON text blocks for `needs_questions` and `needsSettings` results, plain running text for `running` results, and multi-item text blocks for batch results (see [Multi-image and multi-task submission](#multi-image-and-multi-task-submission-tasks-and-output_count)).

### Pre-call handshake (preferences and needs_questions)

The six generation/editing tools run a **pre-call question handshake** controlled by `preferences` (JSON schema `{ type: 'object', additionalProperties: true }`; parameter description explains it is the summary of user's answers to pre-generation questions such as aspect/resolution/style/count/prompt, omitted on first call, or `{ skipped: true }` when the user has made everything explicit or asked to generate directly).

**When `preferences` counts as present (`hasPreferences`, same logic in `host/generation.js` gate and `host/tools.js`):** `preferences` must be a non-null `object`, **not an array**, with `Object.keys(preferences).length > 0`.
- **Handshake runs (missing):** omitted `preferences`, `{}`, `null`, arrays, or non-objects all count as missing.
- **Handshake skipped:** any non-empty plain object — including `{ skipped: true }` (it has one key!) or partial summary `{ aspect: '3:4' }` — skips the handshake and enters the submission flow.

**What happens on a handshake call (no non-empty `preferences`):**
- **Gate (`tools/pre-execute`):** after prior-gate passthrough (non-`allow` results from `await next()` still win), the gate sees `!hasPreferences(args)` and immediately returns `{ kind: 'allow' }` — **no confirmation card** (neither `skipModels` nor pricing is even evaluated on this branch).
- **Tool `execute`:** `needsQuestionsResult(...)` is the **first statement** of `execute` — before `store.read()`, before `imageHandoff`/`mediaHandoff` (so it runs **before** `needsSettings` handoff), before `normalizeBatchArgs` (so even `output_count: 9` or missing `images` does not throw on a handshake call), and before every credential/model/reference check.
- **Zero side effects:** returns directly — **no submission, no preflight, no background job, no usage ledger row, no confirmation card, no upstream network request**.

Return shape on handshake (questions list abbreviated to one item for display; live calls return the full template tables below):

~~~json
{
  "status": "needs_questions",
  "kind": "image",
  "tool": "image_generate",
  "rules": {
    "kind": "image",
    "tool": "image_generate",
    "questions": [
      { "id": "aspect", "header": "画幅", "question": "请选择画幅", "options": [{ "label": "1:1 方图（推荐）", "description": "1:1 方图（推荐） 选项" }], "multi_select": false }
    ],
    "instructions": "请先调用 ask_user_question 工具向用户提出 questions 中的问题…",
    "sizeTable": { "1K": { "1:1": "1024x1024", "3:4": "1024x1365" } },
    "example": { "preferences": { "aspect": "1:1 方图（推荐）", "note": "填写用户回答摘要或传 { skipped: true }" } }
  },
  "note": "请先调用 ask_user_question 向用户提出 rules.questions 中的问题（可依用户需求调整措辞/选项；用户已明确的项目可省略），得到回答后把结果并入参数并带上 preferences 对象重新调用本工具。"
}
~~~

- **`rules` fields:** `{ kind, tool, questions, instructions, sizeTable?, example }` — `kind` is `'image'` / `'audio'` / `'video'` and `tool` is the tool name. Each question is `{ id, header, question, options: [{ label, description }], multi_select: false }`: default `question` is `'请选择' + header` (prompt questions use `'提示词如何处理？'`) and default option `description` is `label + ' 选项'`. `sizeTable` is included **only for `image_generate`**; `example` is always included as `{ preferences: { <firstQuestionId>: <firstOptionLabel>, note: '填写用户回答摘要或传 { skipped: true }' } }`.

**How the model completes the handshake (`rules.instructions` contract):**
1. **Ask once via `ask_user_question`** with `rules.questions` — model may adjust wording/options to the user's request, omit items the user already explicitly stated, and skip asking when the user gave all preferences already or says "generate directly / no need to ask". Recommended options are first and carry `（推荐）` at the end of the label.
2. Build a non-empty `preferences` summary such as `{ aspect: '3:4', resolution: '2K', style: '写实摄影', count: 2, prompt: '自动扩写' }` — or `{ skipped: true }` to skip when preferences are already clear.
3. **Map answers into real parameters yourself:** host code **never translates `preferences` keys into `size`/`options`/`prompt`** — in `host/tools.js` `preferences` is only tested for non-emptiness and copied into the confirmation payload for display. Per `rules.instructions`, the model merges answers into the second call's arguments:
   - Image `aspect` + `resolution` → `size` using `sizeTable` (concrete `WxH` like `2K 3:4 → 1536x2048` when `settings.sizeMode` is auto).
   - Video `aspect` → `options.ratio`, `resolution` → `options.resolution`, numeric seconds → `options.duration` — but only pass keys listed in `settings.options` (they must be `null`-delegated Auto options in model config, else `Unsupported option`). `style` and `audio` go into `prompt` unless an audio Auto option is exposed; otherwise write `带环境音` or `静音` into the prompt wording.
   - `style` / `scope` / `tone` → fold into `prompt` (or `options.instruction` / `options.style` for MiMo when Auto-exposed); voice-clone reference URLs always go in `audios`, never in `options`.
   - `count` → `output_count: N` (identical parameters N times) or a `tasks` array of N task objects — there is no upper limit; every submission goes through one confirmation card.
4. Re-call the **same tool** with those mapped parameters and non-empty `preferences` → multi-level confirmation card (unless `skipModels`-exempt) → Allow → settings handoff & unified preflight → background job.

#### Question templates (exact rules.questions labels and ids)

All questions have `multi_select: false`, generated by `buildQuestionRules(toolName)` in `host/tools.js`. **The `rules` object returned by the live tool call is always authoritative** (the bundled skill and documentation point models back to it).

| Tool (questions) | Question ids, headers, and exact option labels in order |
| --- | --- |
| `image_generate` (**5**) | `aspect` (`画幅`): `1:1 方图（推荐）` / `3:4 竖图` / `4:3 横图` / `16:9 横屏` / `9:16 竖屏` · `resolution` (`分辨率`): `1K（推荐）` / `2K` / `4K` · `style` (`风格`): `写实摄影（推荐）` / `电影感胶片` / `插画 / 动漫` / `3D 渲染` / `极简扁平` · `count` (`数量`): `1 张（推荐）` / `2 张` / `3 张` / `4 张` · `prompt` (`提示词`, question text `提示词如何处理？`): `按我的需求自动扩写（推荐）` / `我提供原文（请在自定义回答填写）` / `保留原话不优化` |
| `image_edit` (**3**) | `scope` (`改动幅度`): `只改指定部分（推荐）` / `中度调整` / `大幅重绘` · `count` (`数量`): `1 张（推荐）` / `2 张` · `prompt` (`提示词`, `提示词如何处理？`): `按我的需求自动扩写（推荐）` / `我提供原文（请在自定义回答填写）` / `保留原话不优化` |
| `video_generate` (**5**) | `aspect` (`画幅`): `16:9 横屏（推荐）` / `9:16 竖屏` / `1:1 方图` / `4:3` / `3:4` (last two exact code labels omit 横图/竖图 suffixes) · `resolution` (`分辨率`): `768P（推荐）` / `2K` · `duration` (`时长`): `6 秒（推荐）` / `10 秒` / `15 秒` · `style` (`风格`): `电影感写实（推荐）` / `动画` / `纪录片` / `广告质感` · `audio` (`是否含音频`): `含音频（推荐）` / `静音` |
| `video_edit` (**3**) | `scope` (`改动幅度`): `只改指定部分（推荐）` / `中度调整` / `大幅重绘` · `count` (`数量`): `1 个（推荐）` / `2 个` · `prompt` (`提示词`, `提示词如何处理？`): `自动扩写（推荐）` / `我提供原文` / `保留原话` |
| `audio_generate` (**4**) | `style` (`风格/情绪`): `轻快（推荐）` / `舒缓` / `史诗` / `悬疑` / `温暖治愈` · `duration` (`时长`): `30 秒（推荐）` / `15 秒` / `60 秒` · `vocal` (`人声`): `纯音乐（推荐）` / `带人声` · `count` (`数量`): `1 个（推荐）` / `2 个` |
| `audio_edit` (**3**) | `scope` (`改动幅度`): `只改指定部分（推荐）` / `中度调整` / `大幅重绘` · `count` (`数量`): `1 个（推荐）` / `2 个` · `prompt` (`提示词`, `提示词如何处理？`): `自动扩写（推荐）` / `我提供原文` / `保留原话` |

- **TTS adaptation on `audio_generate` (appended to `rules.instructions`):** when the active model is a TTS speech model (such as Xiaomi MiMo TTS), the model may replace `duration`/`vocal` questions with **`voice`** options `冰糖（推荐）` / `茉莉` / `苏打` / `白桦` / `Mia` / `Chloe` / `Milo` / `Dean` and **`tone`** options `自然（推荐）` / `温柔` / `活泼` / `沉稳`, omitting `duration` and `vocal`. Map chosen voice/tone via `options.voice` / `options.instruction` (when Auto-exposed) and keep transcript in `prompt`.
- **`sizeTable` on `image_generate` — exact values from `IMAGE_SIZE_TABLE` in `host/tools.js`:**

  | `resolution` / `aspect` | `1:1` | `3:4` | `4:3` | `16:9` | `9:16` |
  | --- | --- | --- | --- | --- | --- |
  | `1K` | `1024x1024` | `1024x1365` | `1365x1024` | `1280x720` | `720x1280` |
  | `2K` | `2048x2048` | `1536x2048` | `2048x1536` | `2048x1152` | `1152x2048` |
  | `4K` | `4096x4096` | `3072x4096` | `4096x3072` | `4096x2304` | `2304x4096` |

  `rules.instructions` appends size conversion guidance with examples (`2K 3:4 → 1536x2048`, `1K 1:1 → 1024x1024`, `4K 16:9 → 4096x2304`).
- **Model size caveat (`MiniMax-H3-Image`):** its `size` accepts `WxH` strings or a resolution tier (such as `2K` square tier), but passing **only an aspect token like `3:4`** falls back to **`1024x1024`** instead of a 3:4 frame. Convert `aspect × resolution` through `sizeTable` into `WxH`, and pass `size` only when `image_settings` reports `sizeMode: "auto"` (fixed size mode overrides `size` with the configured preset or `width×height`).
- **End-to-end example:** user says "画 3:4 竖图、2K、写实摄影的猫穿宇航服，要 2 张" → first `image_generate` call without `preferences` (gate allows; returns `needs_questions`) → model calls `ask_user_question` (or omits questions already answered by the user) → second `image_generate` call with `preferences: { aspect: '3:4', resolution: '2K', style: '写实摄影', count: 2 }`, `prompt: '穿着宇航服的猫，写实摄影'`, `size: '1536x2048'`, `output_count: 2` → confirmation card shows 2 concurrent deliverables and estimated cost → Allow starts **one** background job producing both images concurrently.

### Multi-image and multi-task submission (tasks and output_count)

Implemented by `normalizeBatchArgs` in `host/tools.js` (no upper limit on quantity):

- **`tasks` (explicit task list):** optional array of **at least 1** plain non-array task objects (schema `minItems: 1`, no `maxItems`; runtime validation). Each item accepts that tool's single-task fields: `prompt`, `size`, `quality`, `params`, `negative_prompt`, `images`, `audios`, `videos`, `image_mode`, `options`, `model` (must be from active provider catalog in Auto mode, or match fixed active model), `inspect_result`. Per-task `output_count`/`output_index`/`batch_confirmation`/`tasks`/`preferences` are stripped so a task item cannot multiply deliverables or inflate usage.
  - Providing `tasks` (even alongside `output_count`) **overrides count fields**: `output_count`, `output_index`, and `batch_confirmation` are ignored. `normalizeBatchArgs` shallow-copies each item as-is and does **not** merge top-level `size`/`options`/`prompt` into items — put all needed parameters inside each task object.
  - Validation errors before job creation: non-array or length 0 → `tasks 必须是由至少 1 个任务对象组成的数组（数量不限）。`; an element that is not a plain non-array object → `tasks 的每一项必须是对象（该工具的单任务参数字段）。`
- **`output_count` (same-parameter copies):** optional integer **≥ 1**, default **1** (no upper limit). When `tasks` is absent and `output_count` is an integer `≥ 2`, `normalizeBatchArgs` expands to **`N` shallow copies** of top-level `args` with `output_count`, `output_index`, `batch_confirmation`, `tasks` deleted. `output_count: 1` or omitted runs the single-task path.
  - Explicit `output_count` that is not a safe integer or `< 1` (for example `0` or `1.5`) throws `output_count 必须是大于等于 1 的整数（默认 1，数量不限）。` — no job and no upstream call.
  - Runtime schema for `output_count` is `{ type: 'integer', minimum: 1 }` (no `maximum`), so any positive integer is accepted.
- **Deprecated fields and pass-through authorization:** `output_index` and `batch_confirmation` remain in JSON schema only for compatibility — their descriptions state `Deprecated and ignored (kept only for compatibility with older calls).` and `Deprecated and ignored; batch confirmation is no longer required.` Runtime code never branches on either value. There is **no two-step `batch_confirmation` warning, no slot lock, and no per-slot retry budget**: `createOutputAuthorization()` now returns `() => ({ submit: work => work() })` (unconditional pass-through). The exported `MAX_OUTPUT_RETRIES = 3` constant is legacy and unused by this pass-through.
  - **What `outputLimit` does now:** `behavior.outputLimit` / `behavior.outputLimits` switches still exist in `media.json` and UI and `outputLimit` is still reported in settings payloads and `media_settings`/`image_settings` replies, but `authorizeOutput` ignores it — it does not require or limit `output_count`. The sync media-only `concludeTurn()` guard still checks `selection.outputLimit !== false && args.output_count === 1` together with `result.path` and `args.inspect_result !== true` (so omitting `output_count` leaves it undefined and does not call `concludeTurn`).
- **Reference fields validated per task (`checkMediaRefs`):** removing top-level `required` / `anyOf` from `audio_edit` / `video_edit` JSON schema allows each `tasks[]` entry to supply its own references. In `execute`, `checkMediaRefs` runs directly on `args` when single-task, or inside each `prepareOne(taskArgs)` when batch:
  - Non-edit tools given `audios`, `images`, `videos`, or `image_mode` throw `带参考素材请使用 <audio_edit|video_edit>。`
  - `image_edit` requires non-empty `images` per task (`图片编辑至少需要 1 张参考图（images）。`); `audio_edit` requires `audios` and forbids `images`/`videos`/`image_mode` per task (`音频编辑需要 audios 作为参考。`); `video_edit` requires `images` or `videos` per task (`视频编辑需要 images 或 videos 作为参考。`). Top-level `model` type/length validation is skipped for batch outer args and applied per `taskArgs.model` in `prepareOne` instead.

**Unified whole-batch preflight (nothing partial is submitted):**
- Single task runs `prepareOne(args)`; batch runs `await Promise.all(batchTasks.map(prepareOne))` **before** `startMediaBackground` (hence before `jobs.start`).
- `prepareOne` checks model/provider consistency and catalog membership (`pickImage` or audio/video `taskModel` rules: Auto requires model from `settings.models`; fixed rejects a different model), resolved `prompt` and preset `{prompt}` slot (`当前预设包含 {prompt}，请在 prompt 中传入要填充的内容。` / `prompt 不能为空。`), `validateMediaPrompt`, credential and required extra-credential presence (image API key resolved unless `optionalKey` or `auth.mode === 'none'`), `quality` against `qualityOptions` in auto quality mode, reference array lengths/URL-or-absolute-path rules/≤8192-char strings, and `mergeCallOptions` (only `null`-delegated Auto `options` keys allowed; otherwise `Media settings mismatch (not submitted): … Unsupported option`).
- **If any task fails preflight, the entire batch rejects before `jobs.start`: zero jobs created and zero upstream generation calls made.** After non-empty `preferences` handshake passes, settings handoff (`needsSettings`) still runs before batch preflight and likewise creates no job. Actual reference byte downloads (`loadImageReferences` in edit work functions, MiMo voice-clone reference download inside generator) happen inside per-task work after job start and are caught per task by `Promise.allSettled`.

**One background job, concurrent execution, single cancellation:**
- Batch calls start **one** `jobs.start` job (`kind: 'media-generation'`, `outputLimitBytes: 65536` = 64 KiB, `owner` = `exec.agent.id`, `toolCall` ids). Job label uses `labelText` of the form `<action> ×<N> · <model> · <N> 个任务` (e.g. `生成图片 ×3 · <model> · 3 个任务`), description `<action>（批量 <N> 个并发任务）`, initial progress `<action>中 · <N> 个任务并发`. Single-task jobs keep `<action> · <model> · <60-char prompt summary>` labels.
- **Immediate return for batch:** `{ status: 'running', jobId, kind: 'image'|'audio'|'video', model: <first task's resolved model>, count: N, hint: '已同时提交 N 个任务，完成后自动通知；可用 job_kill 取消整批，或 job_output 查看结果' }`. Single-task `running` results omit `count` (`startMediaBackground` spreads `...(count ? { count } : {})`). `runningRenderText` renders batch running text as `已提交 N 个并发生成任务（jobId：…，模型：…）。<hint>` and single running text as `已提交后台生成任务（jobId：…，模型：…）。<hint>。`.
- Inside the job: `Promise.allSettled(prepared.map(p => p.run(signal, job)))` runs all N tasks **concurrently** under **one shared `signal`** derived from the job's controller. Calling `job_kill(job_id)` aborts that controller and cancels the whole batch. Results are mapped in original order into `{ items: [ { ok: true, payload } | { ok: false, error } ], total: N, succeeded: M }`, where `error` is `shortErrorText` (HTTP status prefix plus collapsed message, capped at 300 chars).
- **Job status on mixed outcomes (`batchJobOutcome`):** `succeeded > 0` (including partial success such as 2/3) settles **`status: 'completed'`** with full result text; `succeeded === 0` (all failed) settles **`status: 'failed'`** with `detail` = first failure reason clipped to 200 chars and `result` still holding the complete summary text (all failure lines). On cancellation where outer work throws, job cancel handling settles `killed` with the cancel reason.

**Batch result text, synchronous fallback, render, and presentationMeta:**
- Background completion text (plain text, no auto-present): first line `已生成 <succeeded>/<total> 张图片` for images, `已生成 <succeeded>/<total> 个音频` for audio, or `已生成 <succeeded>/<total> 个视频` for video. Then for each item in order: success image → markdown image link `![生成图片](http://127.0.0.1:<port>/api/dsh-multimodal-support/files/<token>)` plus newline `生成图片本地路径：<path>`; success media → `<音频|视频>本地路径：<path>`, `链接：/api/dsh-multimodal-support/files/<token>`, and `时长：<n> 秒` when `durationSeconds > 0`; failure → `任务 <i> 失败：<reason>` (1-based `i`; fallback `未知错误`).
- **Synchronous fallback (no `jobs` service or `jobs.start` throws):** batch executes inline via `runBatch` and returns **`{ items: [ { ok: true, payload }, { ok: false, error } ], total, succeeded }`** directly (no `status: 'running'`, no `jobId` in summary object). `summarizeBatch` computes `succeeded` as count of `item.ok`.
- **`output.render` for batch results** (checks `Array.isArray(value.items)` before `path`): emits a header text block `已生成 X/N …` then per-item text blocks — images push markdown image link text and local-path text per success; media push path text (or `{ "path": … }` JSON string when top-level `args.inspect_result === true`) plus a `{ type: 'file', attachment }` block when `item.payload.file` was attached via `proactiveRead`; failures push `任务 i 失败：<error>`.
- **`presentationMeta` for batch returns `null`** for both image and media tools (both require top-level `result.path` and no `running`/`needsSettings`, which batch summaries lack). So neither sync batch results nor background batch completions produce tool-metadata inline previews or turn-tail previews. (On sync path, per-task work still calls `presentFile` for successful items when turn boundary is open.)
- **Usage ledger per successful task:** inside each task's work function, after saving output, `recordPricingUsage` is called with `args: taskArgs` (that task's own parameters) and `jobId: job?.id` (shared job id for background batches, `null` for sync). One batch of 3 with 2 successes therefore writes **2 usage entries sharing one `jobId`** and **0 entries for the failed item**. Whole-batch preflight failure, handshake (`needs_questions`), `needsSettings` handoff, and confirmation rejection all write 0 entries.

Example with `tasks` (note: with `tasks` present, top-level `prompt` is not required — `prepareOne` validates each `taskArgs.prompt`; top-level fields other than `tasks`/`preferences` are not auto-merged into `tasks[]` items by host code):

~~~json
{
  "preferences": { "style": "写实摄影", "count": 2 },
  "tasks": [
    { "prompt": "雪地里的柴犬，写实摄影", "size": "1024x1365" },
    { "prompt": "海边咖啡馆落日，写实摄影", "size": "2048x1152" }
  ]
}
~~~

(Pass per-task `size` only when model `sizeMode` is auto; `1024x1365` is 1K 3:4 and `2048x1152` is 2K 16:9 from `sizeTable`. For homogeneous same-prompt images use `prompt` at top level plus `output_count: N` without `tasks`.)
### Providers, presets, and model selection
- **Image catalog:** **18** built-in protocol adapters (`IMAGE_ADAPTER_IDS`): `google-gemini`, `recraft`, `ideogram`, `stability`, `dashscope-qwen-image`, `dashscope-wanx`, `a1111`, `comfyui`, `swarmui`, `bfl`, `fal`, `replicate`, `modelscope`, `openai-responses`, `openrouter-images`, `tokenhub-hy-image`, `openai-chat`, `openai-images`. Image capabilities (`canEdit`, `sizeControl`/`sizeOptions`, `qualityMode`/`qualityOptions`, workflow `params`) are reported per model by `image_settings`.
- **Audio/video catalog:** **51** protocol presets and **51** registered generators/preset keys (`MEDIA_PRESETS`, `GENERATOR_META`, `GENERATORS`): **35 audio presets + 16 video presets**. Of the 51 presets, **45** are catalog-visible and **6** are hidden same-family aliases (`catalogVisible: false`). Coverage spans hosted APIs (ElevenLabs, MiniMax, Google, OpenAI-compatible speech/video, Runway, Kling, DashScope/Bailian, Doubao, Tencent, iFlytek, Zhipu, SiliconFlow, TokenHub Mureka, and others), local runtimes (ComfyUI, Kokoro, GPT-SoVITS, CosyVoice, ACE-Step, LocalAI, vLLM-Omni, SGLang), and custom endpoints, plus **Xiaomi MiMo TTS (`mimo-tts`)**.
- **Model selection belongs to the user** (`active[kind].providerId` / `active[kind].modelId` in `media.json`):
  - **Fixed model mode:** omit `model` or pass the exact active model id; passing a different model fails preflight with `Media settings mismatch (not submitted)` / `配置不匹配（未提交）`. `provider`, when passed, must match the active provider id or name.
  - **Model Auto (`modelId: "auto"`):** `image_generate` and audio/video tools require `model` from `settings.models` (exact id from the active provider's model catalog); `image_edit` in Auto may omit `model` to use the first edit-capable candidate or pass one from `editModels` / `editModelIndexes`. Candidate details come from `image_settings model=…` or `media_settings kind=… model=…`. Tools **never switch providers** to work around a failure; changing providers/models for an already-attempted slot requires asking the user first.
- **Request profile resolution (provider vs. model format):**
  - Each provider holds default `adapter`/`protocol`, `baseUrl`, `credentials` refs, and `defaultHeaders`. Each model entry has a `kind` (`image` / `audio` / `video`), `options`, and a `customFormat` flag (default `false`).
  - When `customFormat` is `false` (or omitted), engine calls use the **provider's** `adapter`/`baseUrl`/`defaultHeaders` (if provider `adapter`/`baseUrl` are blank, the first model entry of that kind supplies fallback values via `buildEngineProvider`).
  - When `customFormat: true`, non-empty model `adapter` and `baseUrl` override the provider's, and model `headers` are merged onto `defaultHeaders` (header names case-insensitive; model values win on conflict).
- **Auto parameters vs. fixed parameters (`options`):** in model-entry `options`:
  - A key set to **`null`** delegates that option to the model as an **Auto parameter** — it appears under `settings.options` (from `media_settings`) and is the only kind of key the model may pass in call-time `args.options`.
  - A key set to a **concrete value** (string/number/boolean) pins it as a fixed parameter merged on every call; passing it in `args.options` is rejected with `Unsupported option` unless it is also delegated (set to `null`).
  - Only keys present in `mediaOptionSpec` for that model are eligible (preset `modelOptionOverrides` entries with value `null` remove inapplicable options from a model's spec). Passing any key not listed in `settings.options` fails with `Unsupported option` before any request is sent.
- **Settings handshake (`needsSettings`):**
  - Call `image_settings` / `media_settings` before the first generation in a chat. Settings are tracked per session with a signature and revision: replies are full snapshots (with `revision`), deltas (apply `changes` at `baseRevision` and remove `removed` keys — use `refresh: true` if you lack the baseline), or `{ unchanged: true }`. `candidateRevision` (SHA-256 digest prefix) identifies Model Auto candidate catalogs; cached candidate details stay valid while it is unchanged.
  - If a generation tool returns `{ needsSettings: true, settings?, note }` (settings never read in this session, changed since last read, or re-read in the same step), **nothing was submitted**: no job was started, no upstream call was made. Apply the returned settings and call again on a later step. Tools without a session context skip session handshake tracking.
- **Quantity and batch arguments (`output_count` and `tasks`, replacing legacy batch locking):** `output_count` is optional integer ≥ 1 (default 1, expands to N concurrent copies of same arguments; no upper limit) and `tasks` accepts any number (≥ 1) of independent task objects (overriding count fields). `output_index` and `batch_confirmation` are **deprecated and ignored**, and `authorizeOutput` is an unconditional pass-through (no two-step batch confirmation warning, no slot locks, no per-slot retry counters). See [Multi-image and multi-task submission](#multi-image-and-multi-task-submission-tasks-and-output_count) for full rules.
- **Prompt system (`promptGuide` and `promptPreset`):**
  - Image prompts: when an image model is selected, system prompt section `dsh-multimodal-support:image-prompt` (order `2950`) injects the current model family's prompt dialect, generation/editing formulas, size/quality rules, and config-state marker.
  - Audio/video prompts: `media_settings` returns the active/candidate model's `promptGuide`, `audioType`, `options`, reference capabilities (e.g. `audioReference`, `imageModes`, `imageRequiresUrl`), and preset metadata. Follow `promptGuide` when writing prompts. When `promptOptimization` is `false` (or a fixed preset applies), keep the user's wording.
  - `promptPreset` templates: when `promptPreset.template` contains a `{prompt}` slot, pass **only the slot content** in `prompt` (you do not repeat the preset's surrounding text); if a template contains `{prompt}` and resolved `prompt` is empty, the call fails preflight. For a fixed template without `{prompt}`, **omit `prompt`** — `renderPresetPrompt` substitutes the preset's fixed `content` verbatim (replacing any prompt passed). With a fixed preset, `promptOptimizationEnabled` always reports optimization disabled (`presetPromptGuide` instructs the model to use the preset directly and omit `prompt`).
- Output formats and presets are validated before submission (e.g. invalid voice/style/format choices fail with `Invalid media option: <key>`, and prompt-required rules via `validateMediaPrompt` run pre-job).

### Xiaomi MiMo TTS (mimo-tts)
Xiaomi MiMo TTS is a built-in audio preset and generator (`id: "mimo-tts"`, `kind: "audio"`, `audioType: "speech"`, protocol/adapter `mimo-tts`, `outputId: "mimo-tts"`). All three of its models are **free** on Xiaomi's platform and are exempt from confirmation cards by default via `skipModels`.

- **Default base URL:** `https://api.xiaomimimo.com/v1` (website: `https://platform.xiaomimimo.com`). Custom compatible base URLs work too — the generator posts to `<baseUrl>/chat/completions`.
- **Endpoint and auth:** `POST https://api.xiaomimimo.com/v1/chat/completions` with headers `Authorization: Bearer <apiKey>` and `Accept: application/json` (JSON body; returns JSON containing base64 audio).
- **Credential reference:** conventionally `keyRef: "MIMO_API_KEY"` pointing at a key stored under name `MIMO_API_KEY` in DSH's credential store (`.credentials.yaml` under `DSH_HOME`, managed by DSH — never put keys directly in docs or commit them), or an environment variable named by the reference. If you save a key through the provider form without an existing reference, the plugin creates a reference named `DSH_MM_<PROVIDER_ID>_API_KEY` (for `id: mimo-tts`, `DSH_MM_MIMO_TTS_API_KEY`). Resolution order is: DSH `credentials.resolve(ref)` → in-memory secrets saved this process → `process.env[ref]`. A key is needed for normal operation unless the provider explicitly sets `auth.mode: "none"`.

#### The three MiMo models

| Model id | Display name | Call with | What goes in `prompt` | Auto-exposable `options` keys (when set to `null`) | Upstream request body shape |
| --- | --- | --- | --- | --- | --- |
| `mimo-v2.5-tts` | MiMo TTS 2.5（朗读/唱歌） | `audio_generate` | Text to speak, or multiline lyrics when singing (line breaks preserved) | `voice`, `format`, `style`, `instruction` | `messages: [{ role: 'user', content: styleInstruction }, { role: 'assistant', content: prompt }]`; `audio: { format, voice }` |
| `mimo-v2.5-tts-voiceclone` | MiMo TTS 2.5 音色克隆 | `audio_edit` | The exact text to synthesize in the cloned voice (do not put voice descriptions here) | `format` only | `messages: [{ role: 'user', content: '' }, { role: 'assistant', content: prompt }]`; `audio: { format, voice: 'data:audio/wav;base64,…' }` (or `audio/mpeg`) |
| `mimo-v2.5-tts-voicedesign` | MiMo TTS 2.5 音色设计 | `audio_generate` | The exact transcript to read (keep voice description out of `prompt`) | `format`, `voiceDesign` | `messages: [{ role: 'user', content: options.voiceDesign }, { role: 'assistant', content: prompt }]`; `audio: { format }` (no `voice` field) |

Options specification (`voice`, `format`, `style`, `instruction`, `voiceDesign`):

| Option | Type / choices | Default | Applies to | Notes |
| --- | --- | --- | --- | --- |
| `voice` | One of the 8 built-in voices: **冰糖** (Bingtang), **茉莉** (Moli), **苏打** (Suda), **白桦** (Baihua), **Mia**, **Chloe**, **Milo**, **Dean** | `冰糖` | `mimo-v2.5-tts` | Removed from spec for clone and design models |
| `format` | `'wav'` or `'mp3'` | `'wav'` | All three models | Output audio encoding; default file extension is `wav` |
| `style` | `'speak'` (read aloud) or `'sing'` (singing) | `'speak'` (omitted → normal speech) | `mimo-v2.5-tts` | `options.style: "sing"` switches to the singing instruction and treats `prompt` as lyrics |
| `instruction` | String ≤ 2048 chars (pace, tone, emotion, singing style) | Unset | `mimo-v2.5-tts` | When non-empty, overrides the default style instruction. Built-in defaults: normal = clear/natural/accurate delivery at moderate pace; sing = melodic singing with clear pitch changes and steady beat, not read-aloud |
| `voiceDesign` | String ≤ 2048 chars describing timbre/age/style (e.g. documentary narrator, warm female voice) | Unset | `mimo-v2.5-tts-voicedesign` | **Required non-empty** for voice design — missing/blank `voiceDesign` throws a clear error before any HTTP request |

Mode rules and boundaries:

- **Singing is lyric-driven, not melody-covering:** `options.style: "sing"` synthesizes melody and singing style from your lyrics; it does not guarantee matching a specific existing song's tune. Pass multiline lyrics in `prompt` with line breaks intact. Extra singing-style instructions (genre, tempo feel) go in `options.instruction`.
- **Voice clone reference audio (`audio_edit`):**
  - Tool-level `audios` must be a non-empty array of **HTTP(S) URLs** (strings ≤ 8192 chars; general tool schema allows 1–10, but MiMo voice clone accepts **exactly 1** reference — 0 or ≥2 fail before any POST to MiMo).
  - The plugin downloads the first URL with an **unauthenticated GET** (no provider `Authorization` header is ever sent to the reference URL's host) and sniffs the actual bytes: only **WAV** (`RIFF…WAVE`) and **MP3** (`ID3` or MPEG frame sync) are accepted. M4A/MP4, FLAC, Ogg, or other formats are rejected with a message advising conversion to **24 kHz mono WAV or MP3** first.
  - Non-clone MiMo models (`mimo-v2.5-tts`, `mimo-v2.5-tts-voicedesign`) reject `audios` with a message directing you to `mimo-v2.5-tts-voiceclone` + `audio_edit`. Conversely, reference fields on `audio_generate` are rejected by the tool itself.
- **Option validation:** unknown `voice`, `style` (e.g. `"rap"`), or `format` (e.g. `"flac"`) values are rejected with `Invalid media option: <name>`. String options default to max length 2048.
- **Response parsing and error hygiene:** audio bytes come from `choices[0].message.audio.data` (base64, decoded and verified by `detectedBase64`). Missing audio data produces an explicit error naming `choices[0].message.audio.data` (including `finish_reason` when present). API error payloads and HTTP errors are surfaced as readable errors (≤ 500 chars for error detail) with **API key substrings redacted** from error messages.

#### Recommended MiMo TTS configuration (generic, copy-safe)
Why explicit `null` entries matter: MiMo TTS models only accept `options` keys delegated with `null` in the **model entry's** `options`. If a model entry has `options: {}`, `style` and `voice` (or `voiceDesign`) are **not** in `settings.options`, and passing them at call time fails with `Media settings mismatch (not submitted): Unsupported option`. The recommended configuration below delegates exactly the documented Auto keys per model — and pins no fixed values — while default voices/formats still come from the preset defaults (`冰糖`, `wav`) when the model omits an option.

1. Put your Xiaomi MiMo API key into DSH's credential store under the name `MIMO_API_KEY` (using DSH's own credential management, e.g. its credential settings UI; DSH persists credentials in `.credentials.yaml` under `DSH_HOME`, default `~/.dsh`). Alternatively, define environment variable `MIMO_API_KEY` for the DSH host process. **Never paste the key into README issues or commit it.**
2. Add the provider and models to `~/.dsh/dsh-multimodal-support/media.json` (directory overridable with `DSH_MULTIMODAL_SUPPORT_HOME`), or send the same v2 patch via `PUT /api/dsh-multimodal-support/config`. Below is a complete, minimal v2 example containing **no secrets** (merge with your existing `providers` if you have others):

~~~json
{
  "version": 2,
  "providers": [
    {
      "id": "mimo-tts",
      "name": "Xiaomi MiMo TTS",
      "adapter": "mimo-tts",
      "protocol": "mimo-tts",
      "baseUrl": "https://api.xiaomimimo.com/v1",
      "credentials": { "keyRef": "MIMO_API_KEY" },
      "models": [
        { "id": "mimo-v2.5-tts", "name": "MiMo TTS 2.5", "kind": "audio", "options": { "voice": null, "format": null, "style": null, "instruction": null } },
        { "id": "mimo-v2.5-tts-voiceclone", "name": "MiMo TTS 2.5 Voice Clone", "kind": "audio", "options": { "format": null } },
        { "id": "mimo-v2.5-tts-voicedesign", "name": "MiMo TTS 2.5 Voice Design", "kind": "audio", "options": { "voiceDesign": null, "format": null } }
      ]
    }
  ],
  "active": {
    "image": { "providerId": "", "modelId": "" },
    "audio": { "providerId": "mimo-tts", "modelId": "mimo-v2.5-tts" },
    "video": { "providerId": "", "modelId": "" }
  },
  "behavior": { "outputLimit": true, "proactiveRead": false }
}
~~~

- **Pinning a fixed parameter instead:** to force every call of `mimo-v2.5-tts` to use voice `Chloe` and never let the model change it, set `"options": { "voice": "Chloe", "format": null, "style": null, "instruction": null }` — `voice` then disappears from `settings.options` and `"Chloe"` is merged automatically. For voice clone you can pin `"options": { "format": "mp3" }` (then `settings.options` is empty and calls simply omit `options`).
- **Where to set adapter and baseUrl:** `mimo-tts` is a normal provider/model in the Settings UI once configured (provider cards, model rows, active-model dropdowns all work without special-casing). Note that the UI model form's **adapter dropdown shortlist** (`GEN_ADAPTER_CHOICES`) lists common adapters plus the current value, not all 51 presets, so the cleanest way to introduce the `mimo-tts` adapter is setting `adapter`/`protocol` in `media.json` or via `PUT …/config` (or using model-level `options` JSON merge for `null` keys). External `media.json` edits are picked up on the next read via file-stamp invalidation — no host restart needed for configuration-only changes.
- **Example calls once configured:**
  - Normal speech: `audio_generate` with `model: "mimo-v2.5-tts"` (or omit in fixed mode), `prompt: "Welcome to the show."`, `output_count: 1`.
  - Singing: `audio_generate` with `prompt` = multiline lyrics, `options: { "style": "sing", "voice": "茉莉" }`, output-limit fields.
  - Voice clone: `audio_edit` with `model: "mimo-v2.5-tts-voiceclone"`, `audios: ["https://your-host.example/ref.wav"]` (WAV/MP3), `prompt` = line to speak, output-limit fields.
  - Voice design: `audio_generate` with `model: "mimo-v2.5-tts-voicedesign"`, `options: { "voiceDesign": "warm documentary narrator, low and calm" }`, `prompt` = transcript, output-limit fields. (None of these four pops a confirmation card while default `skipModels` is kept.)

### Background generation jobs

Exact layered order (DSH runs `tools/pre-execute` hooks **before** the tool's `execute` method — knowing this explains why card display precedes in-tool preflight):

1. **`tools/pre-execute` confirmation gate:** non-generation tools and non-`allow` prior decisions pass straight through. Missing/non-object/empty `preferences` returns `{ kind: 'allow' }` immediately with **no card** (handshake call). With non-empty `preferences`, free-model `skipModels` matches allow without card; other calls show the confirmation card. **Reject / skip / timeout / abort denies or cancels right here**, so `execute` never runs — no settings check, no job, no usage, no upstream request, no credits used.
2. **`execute` first statement — `preferences` handshake:** missing/`{}`/non-object `preferences` returns `needs_questions` immediately (before config read, settings handoff, and parameter prechecks).
3. **Settings handoff (`needsSettings`):** with non-empty `preferences`, tools read config and run `imageHandoff` / `mediaHandoff`. If settings were never read in this session, changed since last read, or read earlier in the same tool step, return `{ needsSettings: true, settings?, note }` — **nothing submitted, no job started**. Apply returned settings (delta/snapshot) and call again on a later step. Settings tools `image_settings`/`media_settings` never create jobs.
4. **Unified synchronous preflight inside `execute` (before `jobs.start`):**
   - `normalizeBatchArgs(args)` checks `tasks` (non-empty array of plain objects, any length) or explicit `output_count` (integer ≥ 1, no upper limit); `output_index`/`batch_confirmation` ignored; `authorizeOutput` is pass-through. In audio/video single-task calls, outer `checkMediaRefs(args)` and top-level `model` string check also run early in `execute` before `store.read()`; batch items run `checkMediaRefs` inside `prepareOne` after settings handoff.
   - Single task runs `prepareOne(args)`; batch runs `await Promise.all(batchTasks.map(prepareOne))` (**all-or-nothing**). `prepareOne` checks provider/model consistency (fixed model match, Auto model in catalog, provider match, `canEdit` for image edit, valid adapter/baseUrl), prompt and preset `{prompt}` slot non-emptiness, `validateMediaPrompt`, image API key presence (unless `optionalKey` or `auth.mode === 'none'`) and audio/video `selection.issue` + required extra credentials, `quality` against `qualityOptions` in auto quality mode, reference array shape/URL-or-absolute-path rules/8192-char caps, and `mergeCallOptions` (`Unsupported option` for non-delegated keys).
   - **Whole-batch guarantee:** if any `prepareOne` rejects, the entire batch aborts before `jobs.start` — **no job is created and zero upstream generation requests are sent**. Only reference byte downloads (`loadImageReferences` for edit images; MiMo reference audio download inside generator) and upstream submit/poll/download work happen inside per-task execution after job start.

**Job submission and immediate return:**
- Lookup checks `ctx.get('jobs')` (fallback `ctx.jobs`) with `jobs.start` function and non-empty `exec.agent.id` (`owner`).
- `jobs.start` spec: `kind: 'media-generation'`, `outputLimitBytes: 65536` (**64 KiB**), `owner`, `toolCall: { callId, rootCallId: exec.rootCallId ?? exec.callId }`, `description`, `label` (single: `<action> · <model> · <prompt summary ≤60 chars>`; batch via `labelText`: `<action> ×<N> · <model> · <N> 个任务`), initial progress (single: `图像生成中 · <model>` style lines; batch: `<action>中 · <N> 个任务并发`).
- Immediate tool return: single → `{ status: 'running', jobId, kind, model, hint }` (no `count` key); batch → `{ status: 'running', jobId, kind, model: prepared[0].model, count: N, hint: '已同时提交 N 个任务，完成后自动通知；可用 job_kill 取消整批，或 job_output 查看结果' }` (`kind` here is media kind `image|audio|video`, not job kind `media-generation`). Model may keep working, call `job_output(job_id, wait: true)`, or `job_kill(job_id)`. DSH job runtime notifies owner agent on completion (next step if busy, wake if idle).

**Work per task and result texts:**
- Each task's work loads reference images if needed (`loadImageReferences` — 15 MiB each / 48 MiB total / magic-sniffed PNG/JPEG/WEBP/GIF), calls upstream (`runImageApi` or `runGenerateMedia` — submit/poll/download from configured provider endpoints), saves atomically (temp + rename, 32 MiB audio / 128 MiB video caps), optionally attaches media via `proactiveRead` (`attachments.saveImage` for images, `attachments.saveFile` for audio/video), calls `presentFile` **only when `!job` (sync path)** (never auto-presented for background jobs), and records usage on success.

| Case | Settlement / timeout behavior |
| --- | --- |
| Tool schema `timeoutMs` | Image: 360,000 ms (360 s); audio: 240,000 ms (240 s); video: 900,000 ms (900 s); settings tools: 15 s |
| Work abort signal budget | Image 360 s; audio 235 s (240 s − 5 s); video 895 s (900 s − 5 s); `AbortSignal.any` combines work signal and `AbortSignal.timeout` |
| `job_kill` / `cancel(reason)` | Sets cancelled flag + reason and aborts shared `AbortController` (all batch tasks sharing that signal abort together). Idempotent repeated cancels. Single-task `done` returns `{ status: 'killed', detail: reason or '生成任务已取消' }` |
| Single-task failure | `done` resolves (never rejects) `{ status: 'failed', detail: '<HTTP status + message ≤300 chars>', result: '<action>失败：<detail>' }`; temp files removed |
| Batch mixed / all fail (`batchJobOutcome`) | `succeeded > 0` → `{ status: 'completed', result: batchSummaryText }` (partial success is a completed job); `succeeded === 0` → `{ status: 'failed', detail: <first item error ≤200 chars>, result: batchSummaryText }`. Per-item errors come from `Promise.allSettled` (`shortErrorText` ≤300 chars) |
| Success | `{ status: 'completed', result: <plain text> }` |

Completion notification text formats (plain text delivered by DSH's local job system; never auto-presented as deliverable cards and never auto-opened with read tools):
- Single image:
  ~~~text
  ![生成图片](http://127.0.0.1:<port>/api/dsh-multimodal-support/files/<signed-token>)
  生成图片本地路径：<absolute path>
  ~~~
- Single audio/video:
  ~~~text
  音频本地路径：<absolute path>
  链接：/api/dsh-multimodal-support/files/<signed-token>
  时长：<seconds> 秒
  ~~~
  (`音频` or `视频`; `时长` line only when duration > 0.)
- Batch: header `已生成 X/N 张图片` / `已生成 X/N 个音频` / `已生成 X/N 个视频`, followed by per-item success blocks or `任务 i 失败：<reason>` lines in task order (see [Multi-image and multi-task submission](#multi-image-and-multi-task-submission-tasks-and-output_count)). Even 8-item summaries stay well under the 64 KiB job output cap. Links point to the local DSH web origin and require DSH auth + HMAC token. Do not claim to have seen/heard results unless the user asks and you read them with `read_image` / `read_video` / `read_audio` (or `ffmpeg` frames).

**Synchronous fallback, concludeTurn, and duplicate protection:**
- Sync fallback runs when `jobs` is missing, `jobs.start` not a function, no `exec.agent.id`, `jobs.start` throws (`JOB_LIMIT_REACHED`, `JOB_CONTROLLER_UNAVAILABLE`, etc. — caught and logged with fixed prefix, never retried through jobs), or returns no job id. Work runs **exactly once** (no duplicate upstream calls after failed `jobs.start`).
- Single sync result is the payload with `path` and returns `presentationMeta` (`dshMultimodalImage` / `dshMultimodalMedia`) for inline and turn-tail previews. Media single sync results call `exec.concludeTurn()` only when `result.path`, `args.inspect_result !== true`, `selection.outputLimit !== false`, and **explicit `args.output_count === 1`** (omitted `output_count` is undefined → skipped). Batch sync results return `{ items, total, succeeded }` with `presentationMeta: null` and multi-item `render` blocks.
- Per-invocation dedupe registry keys on `<tool>:<sessionId>:<callId>` + JSON-stringified args (LRU max 256): replayed same `callId` with identical args shares one promise and never starts a duplicate job. Media `render` outputs `{ "path": … }` JSON text instead of path note when top-level `inspect_result === true` (and per successful batch item for batches).
### Mandatory confirmation card (multi-level confirmation card)

The confirmation gate runs on `tools/pre-execute` for **only** the six generation/edit tools (`APPROVAL_TOOLS`); `image_settings`, `media_settings`, and all other tools pass straight to `next()`. Prior decisions from `await next()` with `kind !== 'allow'` are returned untouched.

**Gate evaluation order (two early bypasses before any cost lookup or card):**
1. **Handshake bypass:** if `!hasPreferences(args)` (missing, `{}`, array, non-object), returns `{ kind: 'allow' }` — handshake call never shows a confirmation card.
2. **Free-model exemption:** if `isExemptModel(conf.skipModels, activeSel.providerId, resolvedModel)` where `resolvedModel = explicitModel || activeSel.modelId` (`explicitModel` = trimmed `args.model` when non-empty string), returns `{ kind: 'allow' }` — no card, no `pricing.estimate` call.

For other calls with non-empty `preferences`, gate reads confirmation settings from `media.json` via `store.readSync()` (`readConfirmationSettings`), computes `pricingInfo` via `safeEstimate` only when `showCost` is on, builds `approval = buildGenerationApproval(…)` (`zh`, `en`, and short `reason` audit text), and uses `userQuestions` when available.

#### Why userQuestions works under approval: never — and how the client gets the payload

- DSH presets like `danger-full-access` set `approval: never`, which auto-rejects native approval-service asks without showing a card. `userQuestions.ask` with `intent: { kind: 'approval' }` is not gated by that policy. Showing the card via `userQuestions.ask` makes **no network call** (it talks to the local UI host).
- **Unique question id:** `confirmId = 'confirm-generation-' + randomUUID()` per gated call. Question fields: `id: confirmId`, `header: '生成确认'`, `question: '是否执行本次生成？'`, `detail: approval.zh`, `options: [{ label: '允许执行', description: '确认后提交生成请求，可能消耗账户额度。' }, { label: '拒绝', description: '不提交请求，不消耗额度。' }]`, `intent: { kind: 'approval', approve: '允许执行', reject: '拒绝', display: { question: { en: 'Confirm generation', zh: '确认生成' }, detail: { en: approval.en, zh: approval.zh }, approve: { en: 'Allow', zh: '允许执行' } } }`. Request also passes `agent`, `signal: exec.signal`, and `timeoutMs: conf.timeoutSeconds * 1000` only when `timeoutSeconds > 0`.
- **In-memory payload Map (never persisted):** before awaiting `uq.ask`, gate builds `payload = buildConfirmationPayload(…)`, sets `payload.id = confirmId`, and saves into `confirmations` — an in-memory `Map` created per `applyGeneration` instance (also exposed on its return object and passed to `registerGenerationRoutes`). In the `finally` block after `uq.ask` settles or throws, `dropConfirmation()` starts a `setTimeout(() => confirmations.delete(confirmId), 60000)` (60 seconds, `unref()`'d) — entries live while the card is open and are deleted **60 seconds after confirmation settles**. Nothing is written to `media.json` or any file.
- **Custom client card fetches it:** `client.js`'s `GenerationConfirmCard` (registered on `conversation.composer` priority −20 for question ids starting with `confirm-generation` and `intent.kind === 'approval'` — full UI details in [Generation confirmation card](#mandatory-confirmation-card-multi-level-confirmation-card)) fetches `GET /api/dsh-multimodal-support/confirmations/<id>`. If that GET fails or returns 404 (or entry already expired), it displays `q.detail` fallback text and **Allow/Reject buttons still work**.

**Structured payload fields (payload never contains credentials):**

| Field | Exact content |
| --- | --- |
| `id`, `toolName`, `actionZh`, `actionEn` | `confirm-generation-<uuid>`; tool name; localized action labels (e.g. `图像生成` / `Image generation`) |
| `providerName`, `providerId` | Active provider display name and id (empty string if none) |
| `model`, `modelZh`, `modelEn` | `model` = top-level `args.model` trimmed or fixed active model or `'auto'`; `modelZh`/`modelEn` display strings (≤90 chars, include active/Auto labels) |
| `count` | `tasks.length` (from `taskListOf(args) or fallback [args]`) |
| `tasks` | Array of `{ index: i+1, prompt: clipText(task.prompt, showFullPrompt ? 600 : 160), size: String(task.size) or '', quality: String(task.quality) or '', options: plain object or null, params: plain object or null, refs: [...], rawArgs: task }`. For explicit `tasks`, `rawArgs` is the item copy; for `output_count > 1` display copies, `taskListOf` clones top-level `args` with `output_count: 1, batch_confirmation: undefined, tasks: undefined` (card display only — execution's `normalizeBatchArgs` handles counts separately); single task uses `[args]` so `rawArgs` is top-level `args`. Note `clipText` collapses whitespace to single spaces, so stored `task.prompt` is a single-line string of ≤600 or ≤160 chars (the UI's scrollable prompt box preserves that string and re-applies the 160-char cap when `showFullPrompt` is false). |
| `tasks[].refs[]` | `{ kind: 'images' or 'audios' or 'videos', labelZh: '参考图' / '参考音频' / '参考视频', labelEn: 'ref images' / 'ref audios' / 'ref videos', count: list.length, names: showRefs ? first up to 8 basenames (each ≤40 chars) : [] }` (when `showRefs: false`, `names` is an empty array while count remains) |
| `pricing` | `null` when `pricingInfo` undefined (e.g. `showCost: false`); else `{ configured: pricingInfo.configured !== false, textZh: String(pricingInfo.textZh or ''), textEn: String(pricingInfo.textEn or '') }` |
| `timeoutSeconds`, `showFullPrompt`, `showRefs`, `preferences`, `createdAt` | Effective timeout (default 120), flags (defaults true), `args.preferences` if plain object (non-array) else `null`, and `Date.now()` timestamp |

`taskListOf(args)` (shared display helper): non-empty array of plain-object items from `args.tasks` → returns those items (filtered); else safe integer `args.output_count > 1` → returns `Math.min(args.output_count, 16)` display copies; else `null`.

#### Confirmation outcomes (fail-closed)

| Outcome / condition | Gate return value | Effect |
| --- | --- | --- |
| Missing/empty/non-object `preferences` | `{ kind: 'allow' }` | Tool returns `needs_questions` in `execute`; no card, no job, no upstream call |
| Non-exempt with non-empty `preferences` — user selects **Allow** (`允许执行` in `answers[0].selected`) | `{ kind: 'allow' }` | Tool proceeds to settings handoff & preflight and starts background job (or sync fallback); **no second text confirmation** |
| User selects **Reject** (`拒绝`) or skips/dismisses without selecting Allow | `{ kind: 'deny', reason: 'the user rejected tool "<name>"', info: { name: 'ApprovalError', code: 'APPROVAL_REJECTED' } }` | No job, no upstream request, no usage, no credits |
| `uq.ask` rejects with `error.code === 'ASK_ABORTED'` | `{ kind: 'cancel' }` | Cancelled; no job or upstream request |
| `uq.ask` rejects with `error.code === 'ASK_TIMED_OUT'` | `{ kind: 'deny', reason: 'the user did not respond to the confirmation within <N>s; the generation was not submitted', info: { name: 'ApprovalError', code: 'APPROVAL_TIMEOUT' } }` | Timed out; no job or upstream request |
| `userQuestions` missing / no `ask` function, or `exec.agent` missing | `{ kind: 'ask', reason: approval.reason, displayReason: { en, zh } }` | DSH native approval service and session approval policy apply (fail-closed under restrictive policies) |
| `uq.ask` throws `DELEGATED_CALLER` (subagent/delegated), `NO_PROVIDER`, `BAD_INTENT`, or other non-abort/timeout error | Logs `generation confirmation card unavailable (<code>): <message>; falling back to the native approval service`, then returns `{ kind: 'ask', … }` | Native approval decides (never silently allows when custom card fails) |

#### Plain-text fallback detail (q.detail / native displayReason, ≤ 1,100 chars per language)

`buildGenerationApproval` builds `zh` and `en` strings used for `q.detail` (zh), `intent.display.detail` (both), and native fallback. Prompt/option whitespace is collapsed inline via `cleanInline`; each language block is capped at **1,100 characters** with `…` on overflow (`capLines`). Lines joined with newline:

| Line | Single-task (`taskList` null, `count` = 1) | Multi-task / multi-deliverable (`taskList` non-null, `count` items) |
| --- | --- | --- |
| Header, provider, model | `[Image generation] Confirm execution (image_generate)` (zh `【图像生成】请确认是否执行（image_generate）`), optional `Provider: <name>` (`供应商：…`, clipped 60), `Model: <model>` (`模型：…`) | Same |
| Prompt (`Prompt:` / `提示词/台词：`) | Single prompt clipped to 600 or 160 chars (or `(no prompt provided)` / `（未提供 prompt）`) | First **3** tasks: zh `任务 1：<p1>；任务 2：<p2>；任务 3：<p3>` plus `；…等 N 个任务` when N > 3; EN `Task 1: …; Task 2: …; Task 3: …` plus `; … N tasks in total`. Each prompt clipped to 600/160 |
| Quantity (`Quantity:` / `数量：`) | zh `数量：output_count=<count>，output_index=<index>（本次为第 <index>/<count> 条）` / EN `Quantity: output_count=<count>, output_index=<index> (item <index> of <count>)` (reached when `taskList` is null, i.e. `output_count` 1/omitted/non-positive; `index` from positive `args.output_index` else 1) | Because `taskListOf` is non-null for both explicit `tasks` and `output_count > 1`, both take the `taskList` branch in current code: zh `数量：N 个任务（一次同时提交，并发执行）` / EN `Quantity: N tasks (submitted together, run concurrently)`. (Code's alternate `数量：N 份…` / `N deliverables` branch sits under `!taskList && count > 1` and is unreachable with current `taskListOf`.) |
| Parameters (`关键参数：` / `Parameters:`) | `size=` / `quality=` (≤32 chars), `options:` compact list (priority keys `voice, style, format, voiceDesign, instruction, duration, resolution, ratio, lyrics` first, values ≤32 chars, summary ≤140 chars), ref summary (`showRefs: true`: count + up to 4 basenames (≤40 chars each) joined by `、` / `, ` with ` 等` / `, …`, line ≤150 chars; `showRefs: false`: counts only), `inspect_result=true`; `默认参数` / `defaults` when none | Per-task parameter strings for first 3 tasks (`任务 1：size=…，…` / `Task 1: size=…; …`, defaults when empty) joined by `；` / `; ` plus `…等 N 个任务` / `… N tasks` when N > 3; whole joined string clipped to **320** chars |
| Pricing line | When `showCost` true and estimate text available (clipped 260 chars): `Estimated cost: …` / `预估费用：…` or missing-price / Auto / `no_quantity` text | Same estimate on top-level `args` (sums `tasks` quantities or multiplies by `output_count` — see [Estimation rules](#price-list-and-usage-ledger)) |
| Timeout line | `timeoutSeconds > 0`: zh `超时：若 N 秒内未回复，将自动取消本次生成（不提交、不扣额度）。` / EN `Timeout: if you do not reply within N s, this generation is cancelled automatically (nothing is submitted or charged).` · `timeoutSeconds === 0`: zh `超时：不超时，将一直等待你的选择。` / EN `Timeout: none — the card waits for your choice.` | Same |
| Background line | zh `允许后将提交后台生成任务，完成后自动通知；可用 job_kill 取消。` / EN `After you allow, a background generation job starts and notifies you on completion; use job_kill to cancel.` | `taskList` branch: zh `允许后将同时提交 N 个后台生成任务（并发执行），完成后自动通知；可用 job_kill 取消。` / EN `After you allow, N background generation tasks are submitted together and run concurrently; you are notified on completion, and job_kill cancels them.` |
| Credits reminder | zh `确认后才提交生成请求，可能消耗账户额度。请核对模型与参数后选择允许或拒绝。` / EN `The generation request is submitted only after confirmation and may consume account credits.` | Same |

Audit `reason` string: when `taskList` uses `(tasks=<count>)`, otherwise `(output_count=<count>, output_index=<index>)`, full form `Confirm <tool> with model <model> <that clause> before submitting a billable generation request.`

#### System prompt rule and tool descriptions

- Six generation tool descriptions append background execution text (English: returns `status: "running"` and `jobId` immediately, delivers result automatically when done, use `job_output` with `wait: true` or `job_kill`) plus confirmation notice (Chinese: approval requested before each execution except confirmation-exempt free models like Xiaomi MiMo TTS). `outputLimitDescription` included in tool descriptions now reads: optional `output_count` (any positive integer, default 1, no upper limit) generates multiple deliverables concurrently in one background job, or pass `tasks` (any number of independent task objects, at least 1) to submit together; `output_index` and `batch_confirmation` are deprecated and ignored. Parameter descriptions for `preferences` and `tasks` explain handshake and multi-task rules directly.
- System prompt section `dsh-multimodal-support:image-prompt` appends `GENERATION_APPROVAL_RULE_TEXT` (`【生成前询问与强制确认规则 / Pre-call questions & mandatory confirmation】`, bilingual zh + en) when generation tools are registered:
  1. **Call tool first WITHOUT `preferences`** → tool submits nothing and returns `status:"needs_questions"` with `rules.questions` (image aspect/resolution/style/count/prompt; video aspect/resolution/duration/style/audio; audio & edit per returned rules).
  2. **Model autonomously calls `ask_user_question`** — adapt wording/options, omit items user already specified, skip asking when user says "直接生成 / 不用问".
  3. **Merge answers into arguments and call same tool again WITH `preferences` object.**
  4. **Multi-level confirmation card pops up** (level 1 shows count/model/estimated cost or missing-price-list notice/timeout; level 2 expands full prompts & parameters) — **only clicking Allow submits the background job**, no extra text confirmation. Free models (default Xiaomi MiMo TTS provider `mimo-tts`, models `mimo-v2.5-tts*`) show no card and run without limit — still ask per returned rules first, or pass `preferences: { skipped: true }` when user already clear.
  - Also states: multiple images/tasks use `tasks` (any number of concurrent tasks in one call returning one `jobId`) or `output_count` — **do not use old two-step `batch_confirmation` flow**; on user reject/cancel/timeout never retry, tweak params, or switch tools to bypass — immediately call `ask_user_question` with at least the 3 options (retry as-is / change params and retry / cancel generation; concrete alternatives as options when known), acting on choice, or short numbered options without `ask_user_question`.
### After rejection, cancellation, or timeout
A `tools/post-execute` listener inspects error results from the six generation/edit tools and appends a model-facing instruction to present an **options card** instead of silently retrying.

- **When it appends a hint** (all must hold):
  1. Tool is one of the six generation/edit tools and `result.isError === true`.
  2. Downstream decision from `await next()` is **not** `kind === 'block'` (an explicit block decision wins and is returned untouched).
  3. `behavior.confirmation.hintAfterReject` is not `false` (default `true`).
  4. Error matches rejection/cancel or timeout criteria:

  | Error signature | Hint appended |
  | --- | --- |
  | `result.error.info.code` is `'APPROVAL_REJECTED'` or `'APPROVAL_CANCELLED'`, or message matches `the user rejected tool` / `approval for tool … was cancelled` | `GENERATION_REJECTION_CARD_HINT` (bilingual: rejection/cancel notice + "Next: call ask_user_question with selectable options (retry as-is / change parameters and retry / cancel) instead of retrying on your own.") |
  | `result.error.info.code` is `'APPROVAL_TIMEOUT'`, or message matches `did not respond to the confirmation` (case-insensitive) | `GENERATION_TIMEOUT_CARD_HINT` (bilingual: adds telling the user the confirmation timed out + "Next: tell the user the confirmation timed out, then call ask_user_question …") |

Upstream HTTP errors, invalid parameters, and missing-credential errors are **not** approval rejections and do not trigger this hint.

- **What the model is instructed to do on the options card:**
  - Do **not** retry on its own, change parameters to bypass the rejection, or switch to another tool; no generation request was submitted and no credits were consumed.
  - Immediately call **`ask_user_question`** with an options card containing at least three options (concrete alternative parameters, models, or styles inferred from context may be added as extra options):
    1. **Retry with the same parameters** (`按原参数重新确认`) — re-call the **same tool with unchanged arguments**; the confirmation card appears again (unless still in `skipModels`).
    2. **Change parameters and retry** (`修改参数后重试`) — apply the user's requested parameter/model/prompt changes and call again.
    3. **Cancel this generation** (`取消本次生成`) — stop; do not generate anything.
  - If the environment has **no `ask_user_question` tool**, ask the user with **short numbered options** and wait for their reply; never call a generation tool again before the user has chosen.
- **Result mechanics:** appends one `{ type: 'text', text: <hint> }` block after existing content blocks (preserving prior `decision.content` from `next()` if `accept`, else `result.content`) and preserves `decision.additionalContexts`. Returns `{ kind: 'accept', content, additionalContexts? }`. **Idempotent:** if any existing text block already mentions `ask_user_question`, the hook returns the prior decision without appending a duplicate.

### Confirmation settings (behavior.confirmation)
Stored in `~/.dsh/dsh-multimodal-support/media.json` under `behavior.confirmation` and read live on every gate invocation via `store.readSync()`. Edited in **Settings → Generation → Settings → Confirmation** card (`data-gen-settings-group="confirmation"`, Chinese title `确认与询问`).

| Key | Default | Values / range | Effect |
| --- | --- | --- | --- |
| `timeoutSeconds` | `120` | UI dropdown: `30`, `60`, `120`, `300`, `600`, or `0` (Never / 不超时). Host accepts any finite number ≥ 0, floors it, clamps to **0–3600** s; invalid/negative falls back to 120 | Seconds before card auto-cancels (`ASK_TIMED_OUT` → `APPROVAL_TIMEOUT`, not submitted, no credits). **`0` = no timeout**: `timeoutMs` omitted and card waits indefinitely |
| `showCost` | `true` | boolean | When `true`, runs `pricing.estimate` and shows the estimated cost line or missing-price-list / Auto-model notice on the card. When `false`, skips cost estimation entirely and omits pricing lines |
| `showFullPrompt` | `true` | boolean | `true`: prompt clipped at 600 chars; `false`: clipped at 160 chars (card length itself still capped at 1,100 per language) |
| `showRefs` | `true` | boolean | `true`: reference summary shows count + up to 4 file basenames; `false`: shows item counts only |
| `hintAfterReject` | `true` | boolean | `true`: `tools/post-execute` appends options-card hints on reject/cancel/timeout. `false`: returns error results unchanged (system prompt rule still advises not to bypass silently) |
| `skipModels` | `'mimo-tts, mimo-v2.5-tts'` | String of tokens separated by comma (`,` / `，`), semicolon (`;` / `；`), or newline (`\n`) | Comma/newline/semicolon-separated exemption tokens (trimmed, case-insensitive). Empty or whitespace-only → no exemptions (all six tools require confirmation) |

UI save behavior on the Confirmation card:

- Changing the timeout dropdown or toggling any of the four switches saves **immediately** (merges `behavior.confirmation` into existing `behavior` without clobbering other behavior keys, shows a saved/failed toast).
- The `skipModels` text input saves on **blur**, **Enter**, or clicking its **Save** button (trims surrounding whitespace; skips PUT when unchanged).

**`skipModels` matching algorithm (exact code semantics):** tokens are lowercased and trimmed; a model is exempt when **any** non-empty token satisfies `token === providerId.toLowerCase()` (exact provider id) **or** `modelId.toLowerCase() === token` / `modelId.toLowerCase().startsWith(token)` (exact or **prefix** match on model id). The resolved model for exemption is `args.model` (trimmed, if non-empty) or the active model id from config. Provider id used for matching is the active kind's `active.providerId`.

### Free models exempt from confirmation

- Default `skipModels: "mimo-tts, mimo-v2.5-tts"` exempts calls whose active `providerId` equals `mimo-tts` (case-insensitive exact) **or** whose resolved `modelId` equals or starts with `mimo-tts` or `mimo-v2.5-tts` — covering `mimo-v2.5-tts`, `mimo-v2.5-tts-voiceclone`, and `mimo-v2.5-tts-voicedesign` even if provider id is customized. Matching algorithm (separators `, ,` / full-width `，` / `;` / `；` / newline, trimmed lowercase tokens; exact `providerId` match or `mid === tok || mid.startsWith(tok)`) is unchanged.
- **Order relative to preference handshake:** a first call **without** `preferences` (or with `{}`) hits the handshake branch first — gate allows without card and tool returns `needs_questions` rules (no model check needed on that path). Once called **with non-empty `preferences`**, `skipModels` short-circuits the confirmation gate immediately: no card, no `pricing.estimate` lookup, unlimited calls by the confirmation gate. Per skill and system prompt guidance, models still ask preferences per rules first for free models or pass `preferences: { skipped: true }` when user already specified them / asked to generate directly.
- Exemption from confirmation does **not** skip tool-side validation: `output_count` and `tasks` must still be valid positive quantities (`normalizeBatchArgs`, no upper limit), prompt/reference/option prechecks still run (so e.g. voice clone still requires 1 WAV/MP3 URL in `audios`, design still requires `options.voiceDesign`). Old `authorizeOutput` slot locking no longer applies (pass-through). Successful MiMo TTS generations are still recorded in local `usage.json` (with `cost: null` unless priced in price list, or `0.00` cost when a `price: 0` row exists).
- Clear `skipModels` to `""` (or whitespace/separators only) to require confirmation for every model (on calls that carry non-empty `preferences`).
### Price list and usage ledger
Managed by `host/pricing.js` (`createPricingStore({ directory, log })`) inside the plugin data directory (`~/.dsh/dsh-multimodal-support/` or `DSH_MULTIMODAL_SUPPORT_HOME`).

#### Local files and defaults
- `pricing.json` — shape `{ "version": 1, "prices": [] }`. **Completely empty by default: no built-in reference prices are shipped or assumed.** Corrupt JSON or wrong shape falls back to an empty in-memory list and logs a fixed Chinese notice (`pricing.json 损坏或格式无效，已按空价目表处理`).
- `usage.json` — shape `{ "version": 1, "entries": [ … ] }`. Lazily loaded on first use; corrupt files fall back to empty entries with a fixed log notice.
- Both files are written **atomically** (write unique temp file in same directory, then rename). `pricing.json` writes are synchronous atomic; `usage.json` writes go through a serialized promise queue (`enqueueUsage`) so concurrent background jobs never lose each other's entries. Keeps at most **5,000** usage entries (oldest dropped when exceeding the cap).
- Neither file is ever uploaded, and neither is read by any model tool.

#### Price entries and units
Each entry in `prices`:

| Field | Required | Validation / default |
| --- | --- | --- |
| `providerId` | Yes | Non-empty string after `trim()` (stored trimmed) |
| `modelId` | Yes | Non-empty string after `trim()` (stored trimmed); must be the concrete model id — `'auto'` never matches a price row |
| `unit` | Yes | One of `PRICE_UNITS` keys: `'image'`, `'second'`, `'1k_chars'`, `'track'`, `'call'` |
| `price` | Yes | Finite number **≥ 0** (`0` is allowed to mark a model explicitly free) |
| `currency` | No | Defaults to `'CNY'` when omitted/empty; if set, must match `^[A-Z]{3,8}$` (3–8 uppercase ASCII letters, e.g. `CNY`, `USD`) |

- `writePrices` validates every row and **deduplicates by exact `(providerId, modelId)` keeping the last entry**. Lookup in `estimate` is exact and case-sensitive on both `providerId` and `modelId` against the active provider id and resolved model id.
- Units and labels:

| `unit` value | Chinese label | English label (pricing) | Settings UI unit label (EN) | Typical use |
| --- | --- | --- | --- | --- |
| `image` | `张` | `image` | `image` | Per generated/edited image |
| `second` | `秒` | `second` | `sec` | Per second of video or audio duration |
| `1k_chars` | `千字符` | `1k chars` | `1k chars` | TTS per **1k chars** (thousand characters) |
| `track` | `首` | `track` | `track` | Per music track / output item |
| `call` | `次` | `call` | `call` | Per API call / per output item |

#### Estimation rules (estimate with tasks and output_count)

`countOf(x)` = `x.output_count` when positive safe integer, else `1`; `durationOf(x)` = positive finite `Number(x.options?.duration)` or `0`. For the matched price row (`unit`, `unitPrice = found.price`, `currency = found.currency || 'CNY'`), `estimate` computes base `perTaskQty(oneArgs)` and multiplies by `countOf(oneArgs)`:

| Condition | Base `perTaskQty(oneArgs)` | Multiplied by `countOf`? | Notes |
| --- | --- | --- | --- |
| `unit === '1k_chars'` AND tool is `audio_generate` or `audio_edit` | `max(0.01, round2(String(oneArgs?.prompt or '').length / 1000))` (JS string length) | **Yes** — current code multiplies every branch by `countOf` | Minimum 0.01k chars; with `tasks` each item's own `prompt` is measured |
| `unit === 'second'` AND tool is `video_generate`, `video_edit`, `audio_generate`, or `audio_edit` | `durationOf(oneArgs) or null` | Yes (when non-null) | Missing duration returns `null` → whole estimate becomes `no_quantity` (if any task in `tasks` lacks duration, sum becomes invalid) |
| Other combinations (`image`, `track`, `call`, or other tool/unit pairs) | `1` | Yes | Base 1 per item/call |

Summing and count handling in `estimate`:
- **Non-empty `args.tasks` (array with length > 0):** `quantity` = sum over each task `one` of `(perTaskQty(one) × countOf(one))` (computed via `sum += q * countOf(one)`; if any `q === null`, `sum` becomes `NaN` and final `quantity = null`). `taskList` flag is set to `args.tasks`, and the multi-task text template is used when `taskList && taskList.length > 1`.
- **Without `args.tasks` (or empty `tasks` array):** `quantity = perTaskQty(args) × countOf(args)` — so `output_count: 2` on an `image` unit gives `quantity = 2` (price × 2). (Estimate's `taskList` is `null` here, so it uses the plain non-multi-task template even when quantity is 2.)
- `cost = round2(quantity × unitPrice)` formatted via `cost.toFixed(2)` with currency symbol `¥` (`CNY`), `$` (`USD`), or `<CUR> ` (other uppercase currency). Unit price display `fmtPrice` has at least 2 decimals (preserving longer decimals like `0.0005`); quantity display `fmtQty` is integer string when integer else rounded 2 decimals.

Exact verified strings from `host/pricing.js`:

| Case | Fields returned | `textZh` / `textEn` |
| --- | --- | --- |
| `modelId` empty or `'auto'` | `configured: false, reason: 'auto_model'` | zh `未配置价目表：当前模型为 Auto，无法匹配单价；请前往「设置 → 生成 → 设置 → 价目表」填写该模型单价，或向供应商获取官方价格。` · EN `No price list configured: the model is Auto, so no unit price matches. Open Settings → Generation → Settings → Price list to add a unit price, or get the official price from the provider.` |
| No exact `(providerId, modelId)` row (`no_price`) | `configured: false, reason: 'no_price'` | zh `未配置价目表：请前往「设置 → 生成 → 设置 → 价目表」填写该模型单价，或向供应商获取官方价格。` · EN `No price list configured: add a unit price for this model in Settings → Generation → Settings → Price list, or get the official price from the provider.` |
| Single item, `quantity = 1` | `configured: true, quantity, unit, unitPrice, currency, cost` | zh `预估费用：¥0.30（1 张 × ¥0.30/张）` · EN `Estimated cost: ¥0.30 (1 image × ¥0.30/image)` |
| `output_count: 2` (no `tasks`) on `image` ¥0.30 | `quantity: 2`, `cost: 0.6` | zh `预估费用：¥0.60（2 张 × ¥0.30/张）` · EN `Estimated cost: ¥0.60 (2 image × ¥0.30/image)` |
| `tasks` of 2 items on `image` ¥0.30 | `quantity: 2`, `cost: 0.6` | zh `预估费用：¥0.60（共 2 个任务，合计 2 张 × ¥0.30/张）` · EN `Estimated cost: ¥0.60 (2 tasks, total 2 image × ¥0.30/image)` (EN unit label inserts raw `enUnit` string `image`) |
| `no_quantity` (`quantity === null`, non-finite, or ≤ 0) | `configured: true, reason: 'no_quantity', currency, unit, unitPrice` (no `cost` or `quantity`) | zh `已配置单价（¥0.50/秒），但本次未指定时长，无法估算费用。` · EN `Unit price is configured (¥0.50/second), but no duration was specified for this call, so the cost cannot be estimated.` |

**Per-task model boundary:** `estimate` looks up **one** unit price row by exact `(providerId, modelId)` — in the confirmation gate these are active provider id and top-level `args.model` (if given) or active model id. If a `tasks` array overrides `model` per task with different models, cost estimation and the card's model header still use that single top-level resolved model's price row (and show the unconfigured-price notice whenever that row is absent). Missing prices **never block generation**.
#### Price list settings card (`data-gen-settings-group="pricing"`)
- Empty state shows a localized hint explaining that adding model unit prices enables estimated costs on confirmation cards, and that without prices you are prompted to get official pricing from the provider and fill it in.
- **Add price** (`Add price` / `添加单价`) opens an inline form: Provider dropdown (combined unique providers across all three kinds, plus current value if custom), Model ID input with datalist of the selected provider's model IDs (free text allowed for any concrete id), Billing unit dropdown (`image`, `second`, `1k chars`, `track`, `call` labels), Unit price number input (`min=0`, `step=0.0001`), and Currency text input (default `CNY`). Save disabled until provider/model non-empty and price a finite number ≥ 0.
- Existing rows render provider/model, price/unit/currency, and **Edit** / **Delete** actions; Edit loads the inline form for that row (Save replaces that index) and **Delete immediately saves the table without that row**.
- **Whole-table persistence:** add, edit, and delete all call `submitRows(nextRows)`, which immediately sends a `PUT` request to `/api/dsh-multimodal-support/pricing` with JSON body `{ "prices": nextRows }` and `Content-Type: application/json` (whole-table replacement, not a per-row PATCH). A successful response replaces local rows with `body.prices` and shows a `Price list saved` status message; failures set the localized `Could not save price list; check entries and retry` error banner.

#### Usage recording (recordUsage)

- **Recorded per successful task only:** inside each task's work function, right after saving the generated file (and optional `proactiveRead` attach), `recordPricingUsage` calls `pricing.recordUsage({ toolName, args: taskArgs, providerId, modelId: <resolved model for this task>, result: payload, jobId: job?.id, status: 'completed' })`.
  - **Background batch:** each successful task appends its own usage entry sharing **the same `jobId`** (the single batch job id); failed items in a partially successful batch record **nothing**. Background single tasks record one row with that job id; **synchronous runs (single or batch fallback) record with `jobId: null`** per successful task.
  - **Never recorded:** `needs_questions` handshake returns, `needsSettings` handoffs, confirmation reject/cancel/timeout (tool body never entered), preflight failures (single task or whole batch), or failed tasks inside a batch. `batch_confirmation` is no longer produced at all.
- **Error isolation:** `recordPricingUsage` wraps calls in try/catch and logs `pricing recordUsage failed: …` without failing an already-saved generation. Underlying store still serializes `usage.json` writes via its promise queue and caps at 5,000 entries (atomic temp+rename).

Each `usage.json` entry fields:

| Field | Value |
| --- | --- |
| `id`, `ts` | Random UUID and `Date.now()` epoch ms |
| `tool`, `kind` | Tool name; kind derived by prefix: starts with `audio_` → `'audio'`, else `video_` → `'video'`, else `'image'` |
| `providerId`, `modelId` | Active provider id and this task's resolved model id |
| `quantity` | `est.quantity ?? countOf(args)` (for per-task `taskArgs`, estimate computes for that single task — its `output_count` if still present, else 1) |
| `unit` | Matched price unit when price configured, else fallback `'image'` for image kind or `'call'` for audio/video |
| `unitPrice` | Configured unit price number, or `null` |
| `currency` | Price currency (default `'CNY'`) |
| `cost` | `round2(quantity × unitPrice)` when configured and computable, else **`null`** (unpriced, Auto, or `no_quantity`) |
| `jobId`, `status` | Background job id or `null` (sync); `status` is `'completed'` |

**Never stored in `usage.json`:** prompt text, lyrics, negative prompts, `preferences` objects, reference URLs or local file paths, HTTP headers, API keys, or upstream raw responses. Paths and signed links appear only in local tool results and completion notifications.
#### Usage & cost settings card (`data-gen-settings-group="usage"`)
- Fetches `GET /api/dsh-multimodal-support/usage` on mount and on the **Refresh** button click (`data-usage-refresh`). Shows loading text on first load, a localized error line on failure (keeping stale summary if already loaded), and `No usage recorded yet` when empty.
- Three stat boxes: **Today**, **This month**, **All time** (`usageToday` / `usageMonth` / `usageTotal`), computed against **local calendar** midnight/day/month boundaries. Each box shows the summed cost (formatted `¥0.00` etc.) and call count (`N calls` / `N 次`).
- Per-model rows group all entries by `providerId/modelId` (sorted by summed cost desc, then count desc, then modelId), showing provider/model, count, and summed cost.
- **Known currency boundary:** `usageSummary()` sums numeric `cost` values without currency conversion and labels the summary `currency: 'CNY'` by convention. Keep unit prices in one currency (or treat cross-currency sums as approximate) if you mix currencies.

### Account balance polling
Implemented in `host/balance.js` (`createBalancePoller`, `BALANCE_ADAPTERS`, `formatBalanceMoney`) and wired into `registerGenerationRoutes` on the `dsh-multimodal-generation` row.

#### Official balance adapters
Only providers with official balance query APIs are polled; keys are sent **only** as `Authorization: Bearer <key>` (with `Accept: application/json`) to these three fixed HTTPS URLs:

| Adapter id | Display name | Credential ref name (exact spelling) | Fixed GET endpoint | Parsed balance and details |
| --- | --- | --- | --- | --- |
| `moonshot` | `Moonshot / Kimi API` | `KIMIAPI_API_KEY` (not `KIMI_API_KEY`) | `https://api.moonshot.cn/v1/users/me/balance` | Reads `data.available_balance` (or top-level), `voucher_balance`, `cash_balance`; currency `CNY` (`¥`); detail joins voucher/cash parts such as `赠送 ¥… · 现金 ¥…`. Non-zero business `code` treated as error |
| `deepseek` | `DeepSeek` | `DEEPSEEK_API_KEY` | `https://api.deepseek.com/user/balance` | Reads `balance_infos` (prefers entry with `currency === 'CNY'`, else first); amount = `total_balance` (fallback `granted_balance`); currency from entry (`CNY` `¥` / `USD` `$`); detail `赠送 … · 充值 …` (`granted_balance` / `topped_up_balance`) |
| `minimax` | `MiniMax` | `MINIMAX_API_KEY` | `https://api.minimaxi.com/v1/account/balance` | Best-effort numeric `balance` / `available_balance` / `total_balance` (from merged `json.data` + root) and `currency` (default `CNY`); if response JSON has no numeric balance fields it still reports `ok` with `amount: null` |

Credential resolution per adapter: `credentials.resolve(ref)` from DSH's credential service (which manages `.credentials.yaml`), falling back to `process.env[ref]` environment variable of the same name. Note that balance polling looks up these three **fixed ref names** directly in the credentials service / environment — it does not look up a provider's custom `DSH_MM_…` keyRef alias unless that alias is the name above or you mirror the key into the listed env var.

Status and error mapping:

| Condition | Item `status` | Displayed `error` / `reason` (string produced by host, shown in UI) |
| --- | --- | --- |
| HTTP 2xx with valid parsed balance | `'ok'` | — (shows `display` formatted amount + `detail`) |
| Key ref not configured (empty after resolve) | `'unsupported'` | `未配置密钥` (credential not configured — **no network request made**) |
| MiniMax admin-key requirement: HTTP 403, or body error code `'token_type_mismatch'`, or message containing `admin key` / `not an admin key`, or HTTP 401 with `type: 'permission_error'` / `code: 2049` | `'unsupported'` | `需管理员密钥（当前密钥不支持查询余额）` ("admin key required — ordinary keys get 403 token_type_mismatch") |
| HTTP 401 (non-MiniMax-admin case) | `'error'` | `凭据无效（HTTP 401）` ("invalid credential (HTTP 401)") |
| Other HTTP 403 | `'error'` | `无访问权限（HTTP 403）` |
| Other non-2xx HTTP status | `'error'` | `查询失败（HTTP <status>）` (or `网络请求失败` when status 0) |
| Aborted / 10 s timeout / network failure | `'error'` | `查询超时或已取消` / `网络请求异常` |
| Invalid/missing balance JSON fields | `'error'` | `返回数据格式异常` / `返回数据缺少余额字段` / `返回数据缺少余额信息` / `接口返回业务错误` |

**Providers without a public balance API:** Xiaomi MiMo TTS (`mimo-tts`) and OpenCode Go are **never queried**. The card footnote explains: EN `Only providers with an official balance API are shown; Xiaomi MiMo TTS, OpenCode Go, and others without an API are omitted.` (ZH `仅显示提供官方余额查询接口的供应商；小米 MiMo TTS、OpenCode Go 等未提供接口的暂不显示。`)

#### Polling cadence, caching, and lifecycle
- Constants: `BALANCE_DEFAULT_INTERVAL_MS = 5 * 60 * 1000` (**5-minute timer**), `BALANCE_DEFAULT_TTL_MS = 5 * 60 * 1000` (**5-minute TTL**), `BALANCE_DEFAULT_TIMEOUT_MS = 10000` (**10-second timeout** per adapter request via `AbortController`).
- Timer: created on poller construction (when routes mount) with `setInterval` and `unref()` so it never keeps the process alive. Each tick calls `refreshAll({ force: true })`. That means **while the generation row is loaded and its webServer routes are active, background balance checks run every 5 minutes even when the settings page is closed** — but each adapter returns immediately with `未配置密钥` and makes **zero HTTP requests** when its credential ref is not configured.
- Non-forced `refreshAll({ force: false })` returns the cached snapshot without network calls when `now − lastCompletedAt < ttlMs`.
- **Concurrency deduplication:** concurrent `refreshAll` calls share a single `inFlight` promise; all adapters within one refresh run in parallel via `Promise.all` and settle independently (one adapter's failure never rejects the batch).
- **Disposal:** `dispose()` marks disposed, clears the interval, and aborts all active request controllers. Route teardown calls `poller.dispose()` (both via disposer list and wrapper cleanup).

#### Balance snapshot whitelist and route
`GET /api/dsh-multimodal-support/balance` returns `poller.refreshAll({ force: query.refresh === '1' })` — plain GET returns cached data within the 5-minute TTL; **`?refresh=1` forces a fresh upstream refresh** (still deduplicated if a refresh is already in flight).

Snapshots are rebuilt from a strict field whitelist — raw HTTP response bodies, headers, and keys are discarded after parsing:

~~~json
{
  "ok": true,
  "updatedAt": 1760000000000,
  "intervalMs": 300000,
  "items": [
    { "id": "deepseek", "name": "DeepSeek", "status": "ok", "currency": "CNY", "amount": 12.34, "display": "¥12.34", "detail": "…", "fetchedAt": 1760000000000 },
    { "id": "minimax", "name": "MiniMax", "status": "unsupported", "error": "需管理员密钥（当前密钥不支持查询余额）", "fetchedAt": 1760000000000 }
  ],
  "unsupported": [{ "id": "minimax", "name": "MiniMax", "reason": "需管理员密钥（当前密钥不支持查询余额）" }],
  "footnote": "…"
}
~~~

For `ok` items only `id, name, status, currency, amount, display, detail, fetchedAt` are emitted; for non-`ok` items only `id, name, status ('unsupported' or 'error'), error, fetchedAt` are emitted. The poller never logs response bodies or keys — its only log strings are fixed messages (`balance: refresh failed`, `balance: timer refresh failed`, and route-level `balance route error`).

#### Account balances UI card (`data-gen-settings-group="balance"`, component `BalanceGroupCard`)
- Fetches local `GET /api/dsh-multimodal-support/balance` on mount and every **60,000 ms (60 s)** while the Settings tab card is mounted (timer cleaned up on unmount; non-forced requests normally hit the host's 5-minute cache).
- **Refresh** button (`data-balance-refresh`) calls `/api/dsh-multimodal-support/balance?refresh=1` (force bypassing host TTL) and disables itself while refreshing; a client `busyRef` guard prevents overlapping UI fetches. Requests use `credentials: 'same-origin'` and `cache: 'no-store'`.
- `ok` rows show a green status dot, provider name, formatted amount, optional breakdown `detail`, and `Updated HH:MM:SS` local clock. Non-`ok` rows render a muted line `<name>: <reason>` with `data-balance-status` set to `error` or `unsupported` (the reason strings themselves are produced in Chinese by `host/balance.js` as listed above; card titles, buttons, and footnote are localized).

### Bundled runtime skill (media-generation)

The plugin registers one concise bundled runtime skill named `media-generation`. **Core design rule (state this clearly to users and models): the skill only contains the application/generation flow rules (简明「申请生成流程」版) — detailed parameter tables, question/size tables, examples, MiMo TTS option matrices, and common-error references live in documentation (`docs/README.zh.md`「媒体生成子系统」and `docs/DETAIL.md`, plus this English `docs/README.en.md`) and tool descriptions / settings hints / returned `rules`, not inside the skill body.**

- **Registration metadata:** `skills.register({ name: 'media-generation', description, whenToUse, content, source: 'bundled', provider: 'dsh-multimodal-support' })` on optional `skills` service (via `ctx.inject(['skills'], …)` or direct `ctx.skills`), unregistered via returned disposer on `dispose()`. `whenToUse` is unchanged (`用户要求生成或编辑图片、音频、音乐、语音、视频，或询问能否生成时。`); `description` now advertises the new flow (工具返回提问规则、模型自主提问、带 `preferences` 提交、多级确认卡允许、后台并发任务与多任务同时提交).
- **Lifecycle & fault tolerance:** hosts without `skills` service or with a throwing `register()` still register all 8 tools (verified by `gen-invocation-skill.test.js`, 3 tests). After host restart / profile reload it appears in the skill catalog and models load its body on demand via the `skill` tool (`name: 'media-generation'`).
- **Measured static body:** `GENERATION_INVOCATION_SKILL.content` in `prompts/profiles.js` is fixed static text of **2,005 UTF-16 code units (3,878 UTF-8 bytes)** and **31 newline-separated lines (30 newline joins)** — one H1 title (`# 多模态生成（media generation）申请生成流程`) plus an intro paragraph and **5 H2 sections**. No file access, no network, no keys, no dynamic parameters.
- **Exact five H2 sections and key contents:**

  | H2 section (exact heading) | What it teaches (concise rules only, no long tables or recipes) |
  | --- | --- |
  | `## 工具（8 个）` | Lists all **8** tools in four bullets: image (`image_generate`, `image_edit`), audio (`audio_generate`, `audio_edit`), video (`video_generate`, `video_edit`), and settings (`image_settings`, `media_settings` — read current model and passable parameters). Intro paragraph above sections still says plugin tools are preferred (no local drawing/modeling scripts or ffmpeg synthesis substitute) and to tell user to check `设置 → 生成` if tools are missing rather than faking calls |
  | `## 申请生成流程（按顺序）` | **8 ordered steps:** **1. 先读设置** (first `image_settings`/`media_settings` per kind in chat; apply `settings` and retry next step on `needsSettings`) → **2. 握手拿提问规则** (call generation tool without `preferences` → gets `status: "needs_questions"` with `rules.questions`, `instructions`, `sizeTable?`, nothing submitted) → **3. 模型自主提问** (call `ask_user_question` once per `rules.questions` — adjust wording/options, omit user-known items, skip when user says direct generate; recommended option first ending label with `（推荐）`) → **4. 带 preferences 提交申请** (organize answers into `preferences` like `{ aspect, resolution, style, count, prompt }` or `{ skipped: true }` plus final params, re-call same tool) → **5. 多级确认卡（每次申请单独确认）** (level 1 highlights quantity/model/estimated cost or missing-price-list notice/timeout; level 2 expands full prompt & parameters; **Allow** `允许执行` submits directly — no extra text confirmation) → **6. 后台任务** (after Allow immediately returns `{ status: "running", jobId, count, hint }` [skill shorthand; single-task code return omits `count`], auto notification on completion, continue other work meanwhile, `job_kill(jobId)` cancels [whole batch for a batch job]) → **7. 拒绝 / 取消 / 超时** (no self-retry / param-tweak / tool-switch bypass; immediately `ask_user_question` options card with at least retry as-is / change parameters / cancel generation plus concrete alternatives when known, then follow user choice) → **8. 申请规则** (every tool call is one independent application confirmed once, never reused across calls; all tasks go into that single application; usage records only actually successful tasks — failed/cancelled/unsubmitted tasks are not counted) |
  | `## 多张图片与多任务同时提交` | `tasks: [{ prompt, size?, quality?, params?, … }]` — **any number (≥ 1)** tasks submitted **concurrently** in one call returning **one `jobId`**, completion notice lists per-item results; same-prompt multiple images via `output_count: N` (**any positive integer, default 1**); audio/video also support `tasks`; deprecated `output_index` / `batch_confirmation` must not be passed |
  | `## 免费模型` | Xiaomi MiMo TTS (provider `mimo-tts`; `mimo-v2.5-tts` / `mimo-v2.5-tts-voiceclone` / `mimo-v2.5-tts-voicedesign`) is free and confirmation-exempt — direct calls without limit; still asks preferences per rules first, or passes `preferences: { skipped: true }` when user already specified |
  | `## 详细用法在哪里` | Points models to `docs/README.zh.md`「媒体生成子系统」and `docs/DETAIL.md` for tool parameters, provider/model options, MiMo TTS voices & Auto keys, aspect×resolution→size table, complete examples, and common errors — plus **tool descriptions** and **settings `hint`** — and says **the `rules` returned by the tool are authoritative** for that call's question template and `sizeTable`. (In English, this README's Media generation subsystem chapter provides those detailed tables alongside the named Chinese references.) |

- **The one canonical flow to remember (identical across skill, system prompt rule, and README):**
  `工具握手返回提问规则 (needs_questions) → 模型自主 ask_user_question → 带 preferences 再次调用同一工具 → 多级确认卡 → 用户点允许执行 → 后台并发任务 → 完成通知`. (Free models skip the card after preferences; preference handshake itself never shows a card.)
- **Naming clarification:** the personal skill previously named `mimotts` on a developer machine was a personal local skill, not shipped by this plugin, and is neither included nor needed by the plugin. Only bundled `media-generation` is registered.
### Configuration storage and one-time import
#### Data directory and files
Default directory: `~/.dsh/dsh-multimodal-support/`, overridable with environment variable **`DSH_MULTIMODAL_SUPPORT_HOME`** (or row option `directory`). Legacy mo home directory follows **`DSH_HOME`** (default `~/.dsh`).

| File | Purpose | Secrets inside? |
| --- | --- | --- |
| `media.json` | Generation configuration schema **v2**: `version: 2`, `providers`, `active`, `behavior` (including `behavior.confirmation`) | **No plaintext keys written by v2 code.** Only non-secret credential **reference names** (`keyRef`, `apiKeyEnv`, `extraRef`, `secretIdRef`, `secretKeyRef`) in `provider.credentials`. Plaintext secret fields (`key`, `apiKey`, `secretId`, `SecretId`, `secretKey`, `SecretKey`, `token`, `secret`) are stripped by normalization |
| `pricing.json` | User price list `{ version: 1, prices: [] }` | None (prices and currency codes only) |
| `usage.json` | Local usage ledger `{ version: 1, entries: [] }` (≤ 5,000 entries) | None (no prompts, paths, or keys — see field list above) |
| `.preview-key` | Random 256-bit (32-byte) HMAC-SHA256 key for signing preview file tokens; created with mode `0600` | Local signing key (never sent over the network or returned by APIs) |
| `out/` | Fallback output root when there is no session working directory (`out/generated-images/`, `out/generated-audio/`, `out/generated-videos/`) | Generated media only |

#### `media.json` v2 shape and credential handling
- Top-level fields:
  - `version: 2`
  - `providers`: unified provider list shared across kinds. Each provider: `id` (`^[A-Za-z0-9._-]+$` in UI validation), `name`, `adapter` / `protocol`, `baseUrl`, `defaultHeaders` (array of `{ name, value }`), `credentials` (reference strings only: `keyRef`, `apiKeyEnv`, `extraRef`, `secretIdRef`, `secretKeyRef`), and `models` (each with `id`, `name`, `kind` ∈ `image|audio|video`, `adapter`, `baseUrl`, `headers`, `options`, `customFormat`, plus prompt fields `promptPresetId` / `promptOptimization`). Duplicate model entries for the same `(kind, id)` are deduplicated keeping the first.
  - `active`: `{ image: { providerId, modelId }, audio: { providerId, modelId }, video: { providerId, modelId } }` (`modelId` can be a concrete model id or `'auto'`).
  - `behavior`: `outputLimit` (default `true`), `outputLimits` (`{ image, audio, video }` booleans overriding per kind), `proactiveRead` (default `false`), `promptPresets` (`{ image: [], audio: [], video: [] }`), `imageDefaults` (quality `'high'`, `auto: true`, `width: 1024`, `height: 1024`, `promptOptimization: true`, etc.), and `confirmation` (see [Confirmation settings](#confirmation-settings-behaviorconfirmation)).
- **Migration of older `media.json`:** a stored v1 sectioned document (`image`/`audio`/`video` sections, or single-section legacy shape, with `version !== 2`) is migrated once and written back atomically as v2 on first async `store.read()`. Missing or empty `media.json` yields an in-memory empty v2 config without writing a file until something is saved.
- **Live file-stamp reload:** every `store.read()` / `store.readSync()` stats the file and compares a composite stamp (device, inode, size, mtime, ctime); external file edits invalidate the cache and are reloaded on the next call.
- **Saving secrets (`sanitizeDraftProvider`):** when a `PUT …/config` draft includes plaintext `apiKey`, `secretId`/`SecretId`, `secretKey`/`SecretKey`, or `extraCredentials` (extra field map such as app ids):
  - A ref name is chosen from the draft's `credentials.<ref>` (or previous provider's ref), or auto-generated as `DSH_MM_<SLUG>_API_KEY` / `_SECRET_ID` / `_SECRET_KEY` / `_EXTRA` (slug = uppercase provider id with non-alphanumerics → `_`).
  - Secrets are stored via DSH's `credentials.set(ref, value)` service (persisted by DSH, e.g. in `.credentials.yaml`) and mirrored in an in-memory `memorySecrets` map for the process. If the credential service has **no `set` method**, secrets are kept **only in process memory** until restart — never written to `media.json`.
  - `extraCredentials` fields are merged into the JSON object stored at `extraRef` (empty string or `null` deletes a field).
  - Plaintext secret fields and top-level `keyRef`/`extraRef` fields are deleted from the draft; normalized `credentials` refs are written instead.
- **Resolving secrets for requests:** `credentials.resolve(ref)` (DSH credential store) → `memorySecrets` (in-memory map) → `process.env[ref]`. For multi-field providers, refs resolve to `apiKey`, `secretId`/`SecretId`, `secretKey`/`SecretKey`, and a `credentials` map for engine signers (falling back between `secretKey` and `apiKey` when one is absent). Plaintext values are attached only to requests for the configured provider's endpoints.
- **Browser-facing config view (`publicView`):** `GET …/config` and successful `PUT …/config` return `{ ok: true, config: { version: 2, providers, active, behavior } }` where providers include reference names plus **boolean status flags only** for secrets: `hasKey`, `keyConfigured`, `hasSecretId`, `hasSecretKey` (top-level and inside `credentials`) and boolean `credentials.secretId` / `credentials.secretKey`. **Plaintext key material is never returned to the browser.** Keys entered in password fields are never pre-filled back into inputs.

#### One-time read-only import from mo-image / mo-anything
- **Trigger condition:** on async `store.read()`, **only if** the plugin's own `media.json` does not exist, has size 0, or is blank JSON `{}` (whitespace-only file content also counts as blank), **and** at least one of these legacy files exists and parses:
  - `~/.dsh/mo-image/config.json`
  - `~/.dsh/mo-anything/config.json` (paths relative to `moDirectory` = `DSH_HOME` or `~/.dsh`; configurable via row option `moDirectory`).
- **What it does:** converts both legacy files through `moConfigsToV2` (v1 normalization → v2 merge of providers by `id`, merging model lists and active selections and behavior defaults) and writes the plugin's own v2 `media.json` once via atomic write. Legacy files themselves are **never opened for writing and never modified**.
- **Never re-imported or overwritten:** once a non-blank plugin `media.json` exists on disk (and is not `{}`), `tryMigrate` returns false forever — later launches never overwrite user edits with mo configs, and the two products never write each other's files. (Corrupt legacy JSON files are treated as absent during import.)
- **Plaintext legacy key fields:** `normalizeProviderV2` strips plaintext key fields and retains `keyRef` / `apiKeyEnv` / `extraRef` / `secretIdRef` / `secretKeyRef` references. So legacy entries that used environment refs (`apiKeyEnv` / `keyRef`) continue resolving; legacy entries that stored only an inline plaintext key in the mo JSON must have their key entered once more in the Settings UI after import so it lands in DSH's credential store.

### HTTP routes
All routes are registered only while row `dsh-multimodal-generation` is active and `ctx.webServer` is available, under prefix `/api/dsh-multimodal-support` (`API_PREFIX`). None of them upload composer media to any external service.

**Security envelope shared by all routes (`registerPrivateRoute` in `host/http-util.js`):**

1. Registered with `auth: 'required'` on DSH's private web server.
2. Every request is additionally checked by `routeAccessRejection`: uses the authenticated `peer` when supplied by DSH, otherwise `ctx.get('connection').admit(req)` or `requestRejection(req)`; the principal must have `principal.kind === 'owner'`. Unauthenticated callers get **401**, non-owner principals **403**, and when connection admission is unavailable or throws it **fails closed** with **503** (never open access). Error bodies are JSON `{ ok: false, error: 'unauthorized' | 'forbidden' | '…' }` with `Cache-Control: no-store`.

**Additional local request checks (`assertLocalRequest`) on JSON API routes** (`/config`, `/balance`, `/pricing`, `/usage`, `/confirmations`):

- `Host` header required; hostname must be `127.0.0.1`, `localhost`, `::1`, an IP literal, or the hostname of `DSH_WEB_URL` / `webServer.getOrigin()` — otherwise **403**.
- If `Origin` header is present it must parse and have the exact same `host` as the request's `Host` header — otherwise **403**.
- If `Sec-Fetch-Site` header is present it must be `same-origin` or `none` (cross-site requests rejected with **403**).
- `PUT` requests must carry `Content-Type: application/json…` (otherwise **415**), and bodies are capped at **8 MiB** (`413` on overflow, `400` on invalid JSON). Unsupported methods return **405**.

| Route | Methods | Handler behavior and status codes |
| --- | --- | --- |
| `/api/dsh-multimodal-support/config` | `GET`, `PUT` | `GET` → `200 { ok: true, config: publicView() }` (sanitized). `PUT` body: v2 patch with keys from `providers`, `active`, `behavior` (top-level unknown keys other than `version` → **400**; `version` ignored), or wrapper `{ config: { … } }` (via `saveV2` when no top-level patch keys/version), or `{ section, config }` where `section` is one of `'providers'` / `'active'` / `'behavior'`. Invalid types/fields → **400** with error message; applies atomically and returns sanitized `publicView()`. Other methods → **405** |
| `/api/dsh-multimodal-support/files/<token>` (prefix route `…/files`) | `GET`, `HEAD` | Serves generated/preview files by HMAC-signed token: token is `base64url(JSON{p: resolvedAbsPath}).base64url(HMAC-SHA256)` verified with `timingSafeEqual`. Extension must be in `FILE_MIME` allowlist: `.png .jpg .jpeg .webp .gif`, `.mp3 .wav .pcm .ogg .opus .flac .m4a .aac .webm`, `.mp4 .mov .m4v`. Must be a readable regular file. Supports `Range` requests (`206` with `Content-Range` / `Accept-Ranges: bytes`, invalid range → **416**), headers `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=3600`. Invalid token/path/missing file → **404**; other methods → **405**. No directory listing or write path |
| `/api/dsh-multimodal-support/confirmations/<id>` (prefix route `…/confirmations`) | `GET` | Reads only from in-memory `confirmations` `Map` (never disk). URI-decodes `<id>`, enforces private owner auth and `assertLocalRequest(…, false)`. Found → **200 `{ ok: true, confirmation }`** (payload fields under [Mandatory confirmation card](#mandatory-confirmation-card-multi-level-confirmation-card)). Unknown/expired id → **404** `Confirmation not found.`; non-GET → **405**. Errors → 4xx JSON or **500** `Confirmation request failed.` with fixed log `confirmation route error` |
| `/api/dsh-multimodal-support/pricing` | `GET`, `PUT` | `GET` → `200 { ok: true, prices: [...], units: PRICE_UNITS }` (returns `prices: []` gracefully if pricing store missing). `PUT` body must be `{ prices: [...] }` (**400** if not array); validates and dedups whole table, atomically writes `pricing.json`, returns `200 { ok: true, prices }`. Validation errors (bad unit, negative/non-finite price, bad currency, empty ids) → **400** with message; pricing store unavailable on PUT → **503** `Pricing store unavailable.`. Other methods → **405** |
| `/api/dsh-multimodal-support/usage` | `GET` | `GET` → `200 { ok: true, summary }` with `{ currency: 'CNY', today: {cost,count}, month: {cost,count}, total: {cost,count}, byModel: [...] }`. If pricing store is unavailable, returns an empty summary object (`0` costs/counts, `byModel: []`) rather than failing. Other methods → **405** |
| `/api/dsh-multimodal-support/balance` | `GET` | `GET` (optional `?refresh=1`) → `200` whitelist balance snapshot (see [Account balance polling](#account-balance-polling)). Runs `assertLocalRequest(…, false)`. Failures → JSON **403** / **500** (`Balance query failed.`) without leaking details. Other methods → **405** |
| `/api/dsh-multimodal-support/pdfjs/<asset>` (prefix route `…/pdfjs`) | `GET`, `HEAD` | Read-only static server for vendored PDF.js under `vendor/pdfjs/` only (`PDFJS_BASE_PATH`). Allowlist: exact `pdf.min.mjs`, `pdf.worker.min.mjs`, `image_decoders/pdf.image_decoders.min.mjs`, and patterns `cmaps/*.bcmap`, `standard_fonts/*.pfb|*.ttf`, `wasm/*.wasm|*.js` (strict filename character classes). Rejects rel paths > 200 chars, leading `/`, backslashes, NUL bytes, empty/`.`/`..` segments, non-allowlisted names, and paths whose resolved or `realpath` location escapes vendor root — all return **404** (bad URI encoding → **400**). Other methods → **405** with `Allow: GET, HEAD`. Responses: correct MIME (`.mjs/.js` as `text/javascript`, `.wasm` as `application/wasm`, etc.), `Cache-Control: private, max-age=86400, immutable`, `X-Content-Type-Options: nosniff` |

Signed preview tokens encode the resolved absolute file path and an HMAC-SHA256 signature using the persistent `.preview-key` key (256 bits), verified with `timingSafeEqual`. Because the key file persists, existing signed links keep verifying across host restarts as long as `.preview-key` and the files themselves remain and the local origin is reachable with an authenticated session.

### Limits and known boundaries
**Generation size, reference, and format limits:**

| Limit | Value / rule |
| --- | --- |
| Saved audio file max size | **32 MiB** (`MEDIA_OUTPUT_LIMITS.audio = 33554432`) — enforced on streamed and buffered downloads before final rename |
| Saved video file max size | **128 MiB** (`MEDIA_OUTPUT_LIMITS.video = 134217728`) — enforced likewise |
| Supported saved audio/video extensions | Audio: `mp3`, `wav`, `pcm`, `ogg`, `opus`, `flac`, `m4a`, `aac`, `webm`; video: `mp4`, `webm`, `mov`, `m4v` (must have an entry in `MEDIA_FORMAT`) |
| Image output extensions | `.png`, `.jpg`, `.jpeg` (stored `.jpg`), `.webp`, `.gif` (unmapped upstream MIME falls back to `.png` extension on save) |
| `image_edit` `images` | **1–16** items (`MAX_REF_COUNT = 16`); absolute path, session-relative path, or HTTP(S) URL; **≤ 15 MiB per image** (`MAX_REF_BYTES`) and **≤ 48 MiB total** (`MAX_REF_TOTAL`); file extension in `.png/.jpg/.jpeg/.webp/.gif` and content sniffed as PNG/JPEG/WEBP/GIF (URLs must also download within 15 MiB and sniff as a supported image MIME) |
| `video_edit` `images` | Tool schema max **30** items (`VIDEO_IMAGE_MAX_COUNT = 30`); items must be non-empty local **absolute paths** or **HTTP(S) URLs**; reference images total budget **45 MiB** (`VIDEO_IMAGE_TOTAL_BYTES = 47185920`) and per-model count/mode/input encoding rules enforced by engine |
| `video_edit` `videos` | Tool schema max **10** items (`MAX_VIDEO_REFERENCES = 10`); non-empty strings ≤ 8192 chars (HTTP(S) URLs or provider asset IDs — per-model `validateVideoReferences` enforces URL vs asset-id, count, and duration support). `image_mode` ∈ `first_frame`, `first_last_frames`, `reference` |
| `audio_edit` `audios` | Tool layer: **1–10** HTTP(S) URL strings ≤ 8192 chars (schema `maxItems` = `MAX_AUDIO_REFERENCES = 10`); per-model audio count caps enforced by engine (`mimo-tts` accepts **1** reference; non-clone MiMo models accept 0) |
| Path vs. URL distinction | `image_edit` and `video_edit` accept local paths for `images`; `audio_edit` tool layer accepts **only HTTP(S) URLs** in `audios` (a MiMo clone reference hosted only on your disk must be reachable over HTTP(S), e.g. a local static server URL) |

**Operational boundaries to be aware of:**

- **Confirmation card scope and fallback:**
  - Confirmation card content shows the active provider/model and up to 1,100 chars of detail per language — it summarizes parameters compactly (`options` line ≤ 140 chars), it is not a dump of raw JSON args.
  - In contexts where `userQuestions` is unavailable or raises `DELEGATED_CALLER` (e.g. subagents where questions delegate to a parent session), `NO_PROVIDER`, or when `exec.agent` is absent, the gate returns native `{ kind: 'ask' }`. There, DSH's native approval service and the session's `approval` policy apply — this plugin never overrides a non-allow prior decision, and a native `ask` is subject to host approval policy rather than the `userQuestions` card.
  - `skipModels` checks the active provider id and `args.model` (or configured active model id). With Model Auto and no `args.model` passed, model-prefix tokens cannot match an unresolved model, though provider-id tokens still do.
- **Background job persistence:** DSH job records and `memorySecrets` are in-memory runtime state; an abrupt host process exit interrupts running jobs (upstream tasks already accepted by a provider cannot be recalled by the plugin). Saved files on disk, `pricing.json`, and `usage.json` persist. Do not treat `cost` estimates as invoices — provider billing dashboards are authoritative.
- **Completion notices are text:** background completion messages carry a signed local preview link and local file path. The plugin does not auto-call `present` for background outputs, does not attach them to model context unless `proactiveRead` is on, and does not auto-open them with read tools. Opening `http://127.0.0.1:…/api/…/files/…` links requires reaching that DSH web origin.
- **Settings handoff and honest model follow-through:** `needsSettings` and `preferences` handshake returns are enforced in tool code (with zero side effects), while `ask_user_question` follow-ups after rejection are **model instructions** delivered via appended tool-result text plus the system prompt rule (and reinforced by the bundled skill when loaded) — DSH cannot force a model to choose a particular option inside its next text reply. The hard guarantee enforced in host code is that **Reject / timeout never submits an upstream request**.
- **Balance polling boundaries:** snapshots are cached up to 5 minutes unless forced; polling is limited to Moonshot/Kimi, DeepSeek, and MiniMax official endpoints; MiniMax ordinary keys cannot query balance without an admin key; error reason strings from host are Chinese text regardless of UI locale.

- **Batch and handshake boundaries:** `tasks` items are shallow-copied without inheriting sibling/top-level `size`/`options`/`prompt` — put needed parameters inside each item explicitly. Non-empty `preferences` skips the question handshake even if partial and is carried onto the confirmation card as a summary; host never maps `preferences` into provider parameters itself. Per-task `model` inside `tasks` is respected for generation, while card header model and price-list lookup use the single top-level resolved model. Mixed partial-success batches settle job status `completed`, so read the `X/N` summary counts.

## Interaction UI
All UI ships in `client.js` and is rendered in native DSH style. The client takes over only its own registered extension slots and never overrides built-in `read_image` or other kernel-owned tool views.

- **Slots it uses:** `conversation.composer` (priority −20, multi-level generation confirmation card), `conversation.input.attachments` (priority −10), `conversation.input.right` (generation model seat), 14 keyed `tool.call.toolview` entries (its own 6 read tools and 8 generation/settings tools), `conversation.chat.turnTail` (generation previews), `settings.section` + `settings.section.icon` (id `dsh-multimodal-generation`, order `30`, label `Generation` / `生成`), `plugins.bundle.config` (key `dsh-multimodal-support`), and three `plugins.row.config` entries (one per component row). It also exposes reusable picker pieces on `mod.generationPicker` and uses `ctx.configForms` for bridge/header settings forms.

**Multi-level generation confirmation card (`GenerationConfirmCard` in `client.js`):** registered on `conversation.composer` chain slot with `priority: -20` (ascending — before user-questions default 0 and approval 1). `select` returns `pendingInteraction` **only** when `questions[0].id` is a string starting with `confirm-generation` AND `intent.kind === 'approval'`; all other pending interactions return `null` to official handlers. Component reads `props.matched` (fallback `props.pendingInteraction`) and fetches `/api/dsh-multimodal-support/confirmations/<qId>` (GET, `credentials: 'same-origin'`, `cache: 'no-store'`) to load structured `info`:
- **Level 1 (always visible when loaded):** top bar with warning `StateDot`, `Waiting for confirmation` (`等待确认`), and action badge (`actionZh`/`actionEn` by locale or question header); big title `Generate {n} images` / `Generate {n} videos` / `Generate {n} audio clips` (zh `生成 {n} 张图片` / `生成 {n} 个视频` / `生成 {n} 段音频`); grid with Model (`providerName / modelZh`, EN `modelEn`), Count, **estimated cost** (when `pricing.configured`) OR **amber warning box** (`Price list not configured` / `未配置价目表` + hint to visit Settings → Generation → Settings → Price list for unit prices or ask provider official prices — shown when `pricing` is null/unconfigured and `showCost` is not false; when `showCost: false` the cost cell and warning box are both hidden), and Timeout (`Auto-cancels in {n}s if unanswered (not submitted, no credits used)` or `No timeout; waits until answered`); **preference chips** (`Your choices` / `用户选择`) up to **5** `key: value` chips when `preferences` is a plain object with `skipped` falsy (skips `skipped`/empty/null values; hidden when `preferences.skipped` true); and **task list** (`#i` index for multi, prompt summary ≤160 chars, `size` and `quality` mini tags).
- **Level 2 (default collapsed):** button `View full prompt & parameters` / `查看完整提示词与参数` toggles per-task scrollable prompt boxes (`max-height: 220px`, pre-wrap — stored prompt text, re-clipped to 160 chars if `showFullPrompt` false), `size`/`quality`/`options`/`params` lines, references line when `showRefs !== false` (`refs` labels + `names` — note `names` is empty when `showRefs` is false so it shows labels), and background note (`Once allowed, the job runs in background and notifies you on completion; cancel anytime with job_kill.`). Closing level 2 also closes level 3.
- **Level 3 (nested in level 2, default collapsed):** button `Raw call parameters (JSON)` / `原始调用参数 (JSON)` toggles `<pre>` (`max-height: 260px`, scrollable) of pretty-printed JSON `JSON.stringify(tasks.map(t => t.rawArgs ?? null), null, 2)`.
- **Actions, keyboard, fallback, and styles:** outlined **Reject** / `拒绝` and primary **Allow execution** / `允许执行` buttons call `props.matched.answer({ answers: [{ id: q.id, selected: ['允许执行'] }] })` or `['拒绝']` (via `props.matched.answer` or `pi.answer`). On click both disable and show `Submitting…` / `提交中…`; sync throw, rejection, or `res === false` re-enables buttons and renders `<p role='alert'>` `Submission failed, please retry` / `提交失败，请重试`. Root `tabIndex: 0` `onKeyDown`: **Enter** triggers Allow except on `input`/`textarea`/`select`/`button` targets; **Escape** triggers Reject except on `input`/`textarea`/`select` targets. If payload GET fails or returns 404, `info` remains null and the card shows `q.detail` fallback text (`data-confirm-detail-fallback`) with **Allow/Reject buttons still working**. `mmconfirm-*` CSS uses `--dsw-*` design tokens with fallbacks (light/dark themes, focus-visible rings, ``media(max-width:520px)` single-column grid + tighter padding), bilingual zh/en labels.

### Composer generation model selector
- **Trigger:** native-style chip labelled **Generation model** (`生成模型`) seated on `conversation.input.right` immediately left of the native model selector (seat order 10, priority −10). Shows a warning indicator when a kind is not configured. When the composer narrows it collapses together with the native language-model selector: it consumes `--dsh-composer-model-text-display` / `--dsh-composer-model-icon-display`, hiding the label and summary while keeping only the generation icon and chevron.
- **Panel:** clicking opens a menu surface panel with vertical **Image generation** (`图像生成`) / **Audio generation** (`音频生成`) / **Video generation** (`视频生成`) selector rows, each displaying the current model or `Auto` (`自动`).
- **Drill-in menus:** selecting a kind opens that kind's single-layer searchable model menu (`Search models…`), with an Auto / Fixed choice, current model indicator, and a management action (**Manage generation models…**) that opens the Generation settings section. Back navigation returns to all generation types or the trigger.
- Rendered **identically in main and subagent composers** (no subagent gate). Switching the active model writes through `PUT /api/dsh-multimodal-support/config` (v2 `active.<kind>` patch) and applies immediately.

### Composer upload and attachment cards
- **`+` menu is the only upload entry**; file inputs accept `*/*` (kernel `disabled` on subagent file inputs cleared); pick / drop / paste run through `conversation.createDrafts` → DSH `fileUpload`. Real thumbnails: image, video first frame, audio waveform, PDF first page via local PDF.js (loaded lazily from `/api/dsh-multimodal-support/pdfjs/…`, no external CDN). Cards show name, size, progress, retry, and remove. Old plugin `▷` button is removed.
- Main-session typed/pasted local media paths auto-convert to real attachment cards; subagent files become `@"path"` mentions with local visual cards labelled **Inlined with the message on send** (see [Subagent sessions](#subagent-sessions)).

### Settings page: Models and Settings tabs
Entry: **Settings dialog → Generation** sidebar section (label `Generation` / `生成`, placed below native **Models**, with its own icon). Native **Models** settings page bottom (`settings.models.footer`) contains **Media generation models →** (`媒体生成模型 →`), which opens the Generation page; each model row's native input-type line has the bridge plugin's inline **Audio / Video / PDF** checkboxes (see the bridge section); the Generation page top-left has **← Model settings** (`← 模型设置`) to go back.

At the top of the page (under title **Media generation** and intro text) are two tabs, **Models** (`模型`, `data-gen-tab="models"`, default on open) and **Settings** (`设置`, `data-gen-tab="settings"`). Both tabs have a kind segmented control **Image | Audio | Video** (`图像` | `音频` | `视频`). Saves through the shared generation config store show a success or failure toast and refresh local state.

#### Models tab (`data-gen-tab-panel="models"`)
Rendered in this exact order:

1. **Kind segmented bar** (`data-kind-segment="image|audio|video"`).
2. **Current model card** (`data-gen-block="current-model"`, compact `rowCard` style):
   - `Current model` (`当前模型`) title, health dot + status label (ready vs. key/provider missing), and **Auto** / **Fixed** (`Auto` / `固定`) segmented radio buttons (`data-segment="auto|fixed"`).
   - **Provider** dropdown and, in Fixed mode, **Model** dropdown (current off-catalog active model id is included in the list so the select never shows a blank value). In Auto mode the model dropdown is replaced by an Auto pool hint.
3. **Providers block** (`Providers` / `供应商管理`, `data-gen-block="providers"`):
   - Native-style **`rowCard` provider cards** (`mmgen-nat-rowCard`, `data-provider-card="<id>"`, `data-editing="0|1"`):
     - Collapsed header row (`data-provider-row`): provider display name, id tag, model count tag (`{n} models`), kind distribution tags (e.g. Image 2 / Audio 1 counts for providers holding multiple kinds), **credential status dot** (`data-key-dot="configured|missing"`; shows `Missing API key` text when unconfigured), and **Edit** / **Delete** buttons.
     - Delete on a collapsed card opens an inline confirmation bar (cancel / confirm delete).
     - **In-place provider editor** (clicking **Edit** or adding a new provider): opens inline inside the card — Provider ID (read-only after creation, validated `^[A-Za-z0-9._-]+$` and unique), Display name, **API Key** password input (write-only, placeholder indicates already-set vs. unset, status dot below), `SecretId` field only for `tencent-tts` providers, **Default headers** key-value editor, and **Cancel / Apply** (plus **Delete** with confirmation popover when editing). `Apply` sends keys/refs through the config route so new plaintext keys go straight to DSH's credential store and never to `media.json`.
     - **Model list inside each provider card** (`Models` / `模型列表`, filtered to the current kind, plus `Add model`):
       - Each model row (`data-model-card`, summary `data-model-row`) shows model ID, display name (when different), and adapter tag, with an **Edit** button. Clicking the row or **Edit** **expands single-model settings in place** (one expanded at a time within that provider card).
       - Expanded model form (`ModelCardForm`, `data-model-form="<provider>/<model>"`): Display name, Model ID, **Custom format** (`单独设置格式`) switch — default off inherits provider protocol and URL (shows a summary line `Use provider defaults: <adapter> · <host>`); turning it on reveals adapter dropdown, Request URL input (validated `^https?://…`), and per-model headers key-value editor.
       - Model options fold (kind/adapter-aware fields — e.g. size mode/size/quality/output count/reference limit/edit strength for image; duration/resolution/aspect ratio/image mode/reference video/generate-audio for video; audio type/voice/emotion/speed/ volume/lyrics/duration/stability for audio — plus **Extra protocol params (JSON)** textarea validated to be a JSON object; put `"param": null` here to delegate a parameter to Auto mode).
       - Prompt settings fold: Prompt preset dropdown (from the kind's preset library) and per-model Prompt optimization switch.
       - Footer: **Cancel / Apply** (and **Delete** for existing models). Saving reconciles the model into the provider's `models` for that kind (preserving models of other kinds) and updates `active.<kind>` if the renamed model was active.
   - **+ Add provider** button (`+ 新增供应商`) at the bottom toggles an inline **Add provider** card (`data-add-provider-card`) with the same in-place provider form; opening it collapses expanded provider cards.

#### Settings tab (`data-gen-tab-panel="settings"`)
Starts with a kind segmented bar (scopes the first two cards to the selected kind), followed by **six cards in fixed order**:

| # | Card title (EN / ZH) | `data-gen-settings-group` | Contents and behavior | Detailed reference |
| --- | --- | --- | --- | --- |
| 1 | **Prompt** / `提示词` | `prompt` | Prompt optimization switch (per kind) + divider + **Prompt presets** collapsible fold (`NatFold`, expanded by default, count badge). Presets have name and content, a badge showing `{prompt} slot` vs. `Fixed template (no {prompt})`, delete button, and **+ Add preset** / **Save presets** (Save disabled if any name or content is empty). Presets persist to `behavior.promptPresets[kind]` (and image defaults preset list sync) | [Providers, presets, and model selection](#providers-presets-and-model-selection) |
| 2 | **Generation behavior** / `生成行为` | `behavior` | **Output limit** switch (per selected kind — `behavior.outputLimits[kind]`, default on) and **Auto-attach to context (proactiveRead)** switch (global `behavior.proactiveRead`, default off; hint explains attaching generated images natively to model context) | [Background generation jobs](#background-generation-jobs) |
| 3 | **Confirmation** / `确认与询问` | `confirmation` | Confirmation timeout dropdown (30/60/120/300/600 s, Never), four switches (show cost & price-list hints, show full prompt, show reference filenames, prompt model to offer choices after reject/timeout), and `skipModels` input + Save | [Confirmation settings](#confirmation-settings-behaviorconfirmation) |
| 4 | **Account balances** / `账户余额` | `balance` | Balance rows or error/unsupported reasons, **Refresh** button, 60 s client re-poll, updated timestamps, footnote about unsupported providers | [Account balance polling](#account-balance-polling) |
| 5 | **Price list** / `价目表` | `pricing` | Empty-state hint, add/edit/delete unit-price entries (provider, model, unit, price, currency), whole-table save | [Price list](#price-list-and-usage-ledger) |
| 6 | **Usage & cost** / `用量与费用` | `usage` | Today / This month / All time cost and count boxes, per-model usage rows, **Refresh** button, empty/error states | [Usage & cost settings card](#usage--cost-settings-card-data-gen-settings-groupusage) |

#### Plugin page settings cards
- **Bundle detail two-tab form** (`plugins.bundle.config`, key `dsh-multimodal-support`, shown between description and component rows): tabs **Bridge settings (dsh-multimodal)** and **OpenCode session header settings**.
- **Per-row Configure cards** (`plugins.row.config`):
  - `dsh-multimodal-support#dsh-multimodal` → bridge form (18 fields).
  - `dsh-multimodal-support#dsh-opencode-session-header` → session-header form (6 fields).
  - `dsh-multimodal-support#dsh-multimodal-generation` → **Generation quick settings card** (`GenerationRowCard`, `data-gen-row-card`): summary description in summary view; full view has per-kind (Image / Audio / Video) Auto/Fixed segmented switches plus Provider and Model dropdowns (model dropdown shown in Fixed mode), a **Generation behavior** section with **Output limit** (for the active kind) and **proactiveRead** switches, and an **Open full generation settings →** (`打开完整生成设置 →`) button opening the sidebar Generation section.

### Tool-call rows (14 native-style toolviews)
All 14 rows are registered globally on `tool.call.toolview` keyed by exact tool name — the client never claims `read_image`, `read`, or other kernel keys. All 14 render in main and subagent sessions.

| Group | Tool keys | Collapsed row | Expanded body |
| --- | --- | --- | --- |
| Read (6) | `read_video`, `read_audio`, `read_pdf`, `load_media`, `view_video`, `listen_audio` | Native disclosure row with browse icon, localized media title, state (preparing/running shimmer/done/stopped/error) | Media previews alongside output — video frame strip/player, audio waveform/player, PDF panel / first page — plus raw text envelope and Inspect button. Previews respect `mediaPreview`; failed media loads degrade to a file card with a path link, never a blank screen |
| Generation & settings (8) | `image_generate`, `image_edit`, `audio_generate`, `audio_edit`, `video_generate`, `video_edit`, `image_settings`, `media_settings` | Kind icon + localized title + summary (settings: kind/model; generate/edit: prompt snippet ≤ 40 chars + model, or error first line in error state) | See below |

How the 8 generation/settings rows behave in 2.1.0:

- While the tool call itself is still running preflight (`state === 'preparing'` or `'running'`), the row shows a shimmer summary and is expandable once output or `needsSettings` exists.
- **Background job accepted (`status: 'running'` result):** `output.render` returns a single text block naming the jobId and model and the job hint, and `presentationMeta` returns `null`. The expanded row shows that **plain text output card** (jobId, model, hint); there is **no media preview card** attached to the `running` tool result.
- **Background completion notice is text, not a tool result preview:** when the job later completes, DSH's job notification delivers plain text (Markdown signed link + local path for images; local path + link + duration for audio/video). It is not a `tool.call.toolview` result carrying `dshMultimodalImage` / `dshMultimodalMedia` metadata, so the client **does not auto-render inline media cards, turn-tail previews, or presented-file cards from it** and does not auto-open the media. To view or listen to a result the user asks about, the model uses `read_image` / `read_video` / `read_audio` (or opens the local file path).
- **`needsSettings` results:** expanded body shows the notice "Generation model is not configured yet, or settings need to be applied first." plus a button that switches the store's active kind to match and opens the Generation settings section.
- **Synchronous results (fallback or non-job execution):** when `presentationMeta` is present, `extractGenPreviewFromBlock` builds previews from `dshMultimodalImage` / `dshMultimodalMedia`: generation rows render image / audio / video previews in the expanded body (gated by bridge `mediaPreview`, video autoplay by `mediaAutoplay`) alongside raw output and Inspect. On the same tool result metadata, **turn-tail previews** (`conversation.chat.turnTail`, `GenerationTurnTail`) render deduplicated media items for the turn when `mediaPreview` is on, with an **Attach to context** bar/button when `proactiveRead` is off (attaching via native attachments or path mention fallback). None of this fires for `running` job handles.

## Settings reference
Entry points for all settings:

1. **Settings → Generation** sidebar section — full generation provider/model/behavior/confirmation/balance/pricing/usage UI (details in [Settings page](#settings-page-models-and-settings-tabs)). Stored in `media.json` and local store files.
2. **Plugins → installed bundle `dsh-multimodal-support` detail page** — two-tab form: **Bridge settings (dsh-multimodal)** and **OpenCode session header settings**.
3. **Each component row's Configure button** — bridge form on `dsh-multimodal`, header form on `dsh-opencode-session-header`, generation quick card on `dsh-multimodal-generation`.
4. **Profile patch YAML (`cordis.patch.yml`)** — manual override for bridge/header fields (replaces `config` wholesale on that row — restate every field you override):

~~~yaml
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
~~~

All 24 bridge (18) + header (6) fields are declared **`.volatile()`** in `config.js`: saving through a form updates live request handling immediately **without remounting or restarting DSH**, and persists through DSH's settings service into the profile patch. Leaving a field blank or pressing reset restores the composition/schema default. The old standalone sidebar `Multimodal Support` tab was removed in 2.0.0.

### dsh-multimodal bridge settings (18 options: 16 bridge + 2 preview)

| Key | Default | Range / type | Meaning |
| --- | --- | --- | --- |
| `enableBridge` | `true` | boolean | Master switch for request-body bridging and all media read tools (when off, media read tools refuse too) |
| `autoScanUserPaths` | `true` | boolean | Scan user messages for local media paths (`@"…"`, `file://`, quoted, backticked, Markdown-linked, bare tokens) and inline them; also powers subagent path-mention inlining on send |
| `attachUserAttachments` | `true` | boolean | Convert DSH `[File … sha256:…]` uploaded attachment handles in user messages into native media parts |
| `attachToolResults` | `true` | boolean | Convert `read_video` / `read_audio` / `read_pdf` / `load_media` (and aliases `view_video` / `listen_audio`) tool results into native media parts on the next request |
| `injectGuidance` | `true` | boolean | Append native-perception guidance to the system prompt on converted requests |
| `includeHistory` | `true` | boolean | Include earlier user turns' media. When `false`, only the latest user turn's media and current-turn tool results are inlined (reduces re-uploading) |
| `targetHosts` | `['opencode.ai', 'api.kimi.com', 'api.xiaomimimo.com', 'api.minimax.cn']` | string[] | HTTPS hostnames allowed to receive bridged media bytes. **Adding a host authorizes sending local media to it** (HTTPS only; non-HTTPS never matched) |
| `maxVideoSizeMiB` | `0` (unlimited by default) | number, 0–4096 MiB | Per-video raw size limit. **Default is unlimited; only the duration cap applies by default.** With an explicit finite cap, oversized videos are compressed before native upload |
| `maxAudioSizeMiB` | `0` (unlimited by default) | number, 0–1024 MiB | Per-audio raw size limit. **`0` = unlimited (default)** |
| `maxPdfSizeMiB` | `0` (unlimited by default) | number, 0–1024 MiB | Per-PDF raw size limit. **`0` = unlimited (default)** |
| `maxVideoDurationSeconds` | `600` | number, 0–86400 s | Per-video duration limit (parsed from container headers). **`0` = unlimited** |
| `maxAudioDurationSeconds` | `1800` | number, 0–86400 s | Per-audio duration limit. **`0` = unlimited** |
| `allowUnknownDuration` | `false` | boolean | When a duration limit is active (> 0), allow audio/video whose duration header cannot be parsed |
| `maxTotalMediaSizeMiB` | `0` (unlimited by default) | number, 0–1024 MiB | Combined raw media byte budget per request; media beyond the budget is skipped. **`0` = unlimited (default)** |
| `modelOverrides` | `[]` | string[] (one `target: kinds` per line) | Per-model modality grants added on top of DSH `inputModalities`. Validated on save (see [modelOverrides syntax](#modeloverrides-syntax)); `disabledModels` still wins |
| `disabledModels` | `[]` | string[] | Model ids or `provider/model` excluded from both media bridging and media tools, even when declared or overridden |
| `mediaPreview` | `true` | boolean | **Client-only:** render inline previews for read/generated media in expanded tool rows and turn-tail previews (failures fall back to file cards) |
| `mediaAutoplay` | `false` | boolean | **Client-only:** autoplay generated audio/video previews when they appear (off by default; browser autoplay policies may still apply to unmuted media) |

- **Duration parsing is pure JavaScript in local memory** (no `ffmpeg`/`ffprobe` needed): MP4/M4A/MOV `mvhd` boxes, AVI `avih`, WAV `fmt`/`data` byte rate, MP3 frame walking, and AAC ADTS frames.
- **Size is unlimited by default; only duration is limited:** `maxVideoSizeMiB` / `maxAudioSizeMiB` / `maxPdfSizeMiB` / `maxTotalMediaSizeMiB` all default to `0` (unlimited), while `maxVideoDurationSeconds=600` and `maxAudioDurationSeconds=1800` still apply. Large in-duration videos (e.g. 69 MB / 207 MB phone 4K clips) therefore upload natively and are inlined by the bridge instead of arriving as metadata only. (This personal profile currently sets `maxVideoSizeMiB: 50`, so oversized videos are compressed to fit 50 MiB before upload.) When media is not inlined because of an unsupported format, size/duration/budget overage or attachment verification failure, the bridge appends the failure reason plus that kind's call standard (file formats / maximum duration / per-file size / combined request budget) to the model-visible message; media tool errors include the same standard.
- **Optional pre-upload compression:** when an explicit finite size cap is configured, oversized videos are compressed before native upload through the local `ffmpeg` route (1080p H.264/AAC MP4, bitrate computed from the byte cap and duration) and the composer shows **Compressing video…** during the operation.
- **Where fields are read:** the 16 bridge fields are read by the host bridge and media read tools; `mediaPreview` and `mediaAutoplay` are display preferences read live by `client.js` (they never change request rewriting or tool admission). None of these 18 fields contains generation providers or API keys.

### dsh-opencode-session-header settings (6 options: `rules` + 5 legacy fields)

| Key | Default | Meaning |
| --- | --- | --- |
| `rules` | `[]` (empty → legacy fields) | Ordered header rules, one compact string per entry/line in multi-line form. When non-empty and valid, **replaces all five legacy fields** |
| `providers` | `['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google']` | Legacy default rule: route/provider names receiving the session header (OR with `matchHost`) |
| `matchHost` | `'opencode.ai/inference/go'` | Legacy default rule: also apply when request `baseURL` contains this substring (`''` disables host matching) |
| `header` | `'x-opencode-session'` | Legacy default rule: header name to write |
| `prefix` | `'ses_dsh_'` | Prefix before sanitized session id in legacy mode; also the value of `{prefix}` placeholder in rules |
| `traceFile` | `''` (off) | Optional local JSON-lines debug log path: appends `{ provider, model, baseURL, header, value }` per finally written header (misses not logged). Never logs prompts or API keys; `value` contains session id and may include provider/model by design |

#### Rule syntax
Each non-blank entry is one compact `;`-separated `key=value` rule:

~~~text
providers=opencode-go,opencode-go-responses;host=opencode.ai;protocols=openai-chat;header=X-Session;value={prefix}{sessionId}
~~~

- **Keys and validation:** case-insensitive keys — `providers` (alias `provider`), `host` (alias `matchHost`), `protocols` (alias `protocol`), `header`, `value`. `header` and `value` are **required**. Unknown keys, duplicate keys, empty values, invalid HTTP header names, unknown placeholders, and unknown protocol names are **rejected on settings save** (and in client-side staging).
- **AND within a rule:** when `providers`, `host`, and/or `protocols` are present, every present condition must match; omitted conditions do not restrict. A rule with only `header` and `value` matches every request carrying a `sessionId`.
- **Lists and host match:** `providers` and `protocols` are comma-separated lists (any listed value matches); `host` is a substring match against request `baseURL` (renamed from legacy `matchHost` — both key spellings are accepted).
- **Protocol vocabulary:** `openai-chat` (alias `openai-completions`), `openai-responses`, `anthropic-messages`, `google-generative-ai`. Resolution order: request's own protocol field → live route's declared API from DSH's LLM loader / route profiles → unambiguous `baseURL` features.
- **`value` template placeholders:** `{sessionId}` (sanitized: leading `session-` stripped, characters outside `[A-Za-z0-9_-]` replaced with `_`), `{prefix}` (the `prefix` setting), `{provider}`, `{model}` (control characters in provider/model replaced with `_`). Unknown placeholders are rejected.
- **Combining multiple rules:** all matching rules apply; if several matching rules target the same header name (case-insensitive), the **later rule wins** for that header (original casing of the later rule used). Rules apply only to requests that carry a `sessionId`.
- **Legacy fallback:** when `rules` is empty or only blank lines, the five legacy fields apply with their historical **OR** semantics — header set when provider ∈ `providers` **or** `baseURL` contains `matchHost` — with value `prefix + sanitized session id` (equivalent to `{prefix}{sessionId}`). Any explicit valid rule set replaces legacy fields completely.
- **Fail-closed on bad stored rules:** invalid rules reject a settings save; if an already-stored `rules` array is non-empty but wholly invalid, it fails closed rather than silently re-enabling the legacy header.
- **`traceFile`:** one JSON line per header finally written: `{ provider, model, baseURL, header, value }`. Off by default; never contains prompt content or API keys.

**Static fallback for OpenCode Go auxiliary calls without `sessionId`:** session-title generation and other auxiliary calls may not carry a conversation `sessionId`, and rules never fire without one. To keep the OpenCode Go gateway from rejecting them with `MissingSessionID`, add a static fallback header on each OpenCode Go route in your profile/route config:

~~~yaml
headers:
  x-opencode-session: ses_dsh_static_fallback
~~~

### Generation behavior and confirmation settings
These settings live in `media.json` under `behavior` (not in the 18 bridge fields) and are read/written through `PUT /api/dsh-multimodal-support/config` or directly on disk:

| Path under `behavior` | Default | Where edited in UI | Meaning |
| --- | --- | --- | --- |
| `outputLimit` | `true` | Settings → Generation → Settings → Generation behavior (updates `outputLimit` and `outputLimits`) | Legacy compatibility switch — `authorizeOutput` is a pass-through and ignores it; still reported in settings payloads and checked in media sync `concludeTurn` (`output_count === 1`). Never requires `output_index` or `batch_confirmation` |
| `outputLimits.image` / `.audio` / `.video` | inherit `outputLimit` (`true`) | Per-kind **Output limit** switch (or generation row card for active kind) | Passed to tools as `outputLimit` metadata (pass-through authorization). Batch size comes from optional `output_count` (any positive integer, default 1) or `tasks` (any length ≥ 1), independent of this flag |
| `proactiveRead` | `false` | Settings → Generation → Settings → Generation behavior | Auto-attach generated media into DSH attachments on both background and sync paths so it enters model context |
| `confirmation.timeoutSeconds` | `120` | Confirmation card timeout dropdown (30/60/120/300/600/0) | Card wait timeout in seconds; 0 = never time out (host clamps 0–3600) |
| `confirmation.showCost` | `true` | Confirmation switch "Show estimated cost and price list hints" | Show cost estimate or price-list notice (and compute estimate) |
| `confirmation.showFullPrompt` | `true` | Confirmation switch "Show full prompt on confirmation card" | 600-char vs 160-char prompt display cap |
| `confirmation.showRefs` | `true` | Confirmation switch "Show reference media file names" | Reference filenames vs counts only |
| `confirmation.hintAfterReject` | `true` | Confirmation switch "Prompt model to offer choices after rejection or timeout" | Append post-execute options-card hints |
| `confirmation.skipModels` | `'mimo-tts, mimo-v2.5-tts'` | Confirmation input **Models that skip confirmation (free models)** | Exemption tokens: providerId exact or modelId exact/prefix, case-insensitive; empty = confirm all |
| `promptPresets` | `{ image: [], audio: [], video: [] }` | Prompt card preset library | User prompt presets per kind (`{ id, name, content }`, `content` may include `{prompt}`) |
| `imageDefaults` | quality `'high'`, `auto: true`, `width: 1024`, `height: 1024`, `promptOptimization: true`, etc. | Prompt optimization switch / model-level settings | Image generation defaults (per-model overrides applied via `defaultsForModel`) |

## Optional kernel patch
> **Optional, opt-in, off by default. The plugin never applies it automatically and never modifies DSH core files or `app.asar` on its own.**

`kernel-patch/` is shipped **as source only** (in both this repository and the npm tarball) as a script (`kernel-patch/apply.mjs`), unified diffs, and a manifest (`manifest.json`). It maps the plugin's media/PDF read tools into the DSH client's native `read` row variant with dedicated localized titles across **8 languages** — it is **not required** for the plugin to work, because the plugin's own `client.js` already provides native-style tool rows and previews.

According to `manifest.json`, it rewrites six tool keys to `variant: "read"` and these kernel `tool.title.*` keys:

| Tool keys | Variant | Kernel title key | English title |
| --- | --- | --- | --- |
| `read_video`, `view_video` | `read` | `tool.title.readVideo` | `Read video` |
| `read_audio`, `listen_audio` | `read` | `tool.title.readAudio` | `Read audio` |
| `read_pdf` | `read` | `tool.title.readPdf` | `Read PDF` |
| `load_media` | `read` | `tool.title.readMedia` | `Read media` |

**Maintenance cost and risk:**

- Running it modifies the local DSH installation's `app.asar` (4 package files). **Every DSH upgrade replaces `app.asar`, so the patch must be re-applied after each DSH upgrade** (or rolled back from a backup first).
- `manifest.json` targets DSH **`0.3.0-rc.4`** (`@deepseek-ai/dsh-client-ui-tool` and `@deepseek-ai/dsh-client-ui-conversation` versions `0.3.0-rc.4`). It matches exact source anchors rather than requiring the original archive hash, and **aborts safely** rather than patching blindly if anchors do not match on a newer build.
- Do nothing if you do not want to maintain re-application: default installs never need it.

Run with **system Node.js >= 18** (not inside Electron):

~~~sh
# 0) read-only dry run: build and verify everything without writing app.asar
node kernel-patch/apply.mjs --check --asar-lib <path-to-@electron/asar/lib/asar.js>
# 1) apply: back up app.asar, verify backup hash, rebuild, verify every entry, syntax-check, write, re-verify
node kernel-patch/apply.mjs --asar-lib <path-to-@electron/asar/lib/asar.js>
# 2) roll back from a backup directory
node kernel-patch/apply.mjs --rollback ~/.dsh/backups/tool-read-titles-<timestamp>
~~~

- **`@electron/asar` resolution order:** `--asar-lib <path>` or env `DSH_ASAR_LIB` → a locally installed copy in this repository → a copy under the system temp directory. Optional flags/env: `--asar "<DSH resources>/app.asar"` (or `DSH_APP_ASAR`) and `--backup-root <dir>`.
- **Backups and integrity:** before writing, creates `~/.dsh/backups/tool-read-titles-<timestamp>/` with the complete original `app.asar`, original copies of the 4 patched files, and hash metadata. Re-applying when already patched is idempotent; a half-applied state is reported and must be rolled back before applying again. It never touches plugin sources, never makes network requests, and never performs git operations.
- **Four patched files:** `dsh-client-ui-tool` runtime `lib/client.js` and source `tool-call-model.ts`; `dsh-client-ui-conversation` runtime `lib/client.js` and source `locales.ts` (8-language strings).
- **After applying or rolling back:** **fully quit DeepSeek Harness (including tray and background processes — not just closing the window or refreshing the page) and start it again.** The script never kills or restarts DSH for you. Full procedure and edge cases: [kernel-patch/README.md](../kernel-patch/README.md).

## Privacy and security
Summary of the guarantees and boundaries (full data-flow table, credential lifecycle, and audit notes in [PRIVACY.md](../PRIVACY.md)):

- **Zero telemetry, analytics, crash reporting, remote config, update checks, or external CDN requests.** Runtime dependencies list is empty (only devDependency `@deepseek-ai/schemastery` for Config schema tests) and there are **no install-time scripts** (`scripts` only defines `"test": "node --test"`).
- **Bridge outbound boundary:** bridged local media bytes leave the machine **only** in HTTPS `POST` requests to the four endpoint families on hosts in `targetHosts`, for main model calls on admitted models, within size/duration/total-budget limits. Auxiliary LLM calls and HTTP(S) URLs typed in text are never uploaded. The bridge never constructs or modifies `Authorization` or `Cookie` headers (it removes only a stale `content-length` after rewriting a body).
- **Send fallback adds no new destination:** an ordinary-file retry goes only to the exact URL/headers/credentials of the rejected request, at most once, and never for `401/403/404/429` or other non-media 4xx.
- **Media generation network requests:**
  - Generation/editing upstream calls happen only after a generation/edit tool call passes confirmation (or is exempt via `skipModels`) and preflight — to the **active provider's configured endpoints** with **that provider's** resolved credential. Never automatically by the model without a tool call.
  - Caller-supplied HTTP(S) reference URLs (`image_edit` reference images, MiMo voice-clone reference audio) are downloaded over **unauthenticated GETs** without the provider's API key, or forwarded as references to the configured provider per its protocol.
  - **Account balance polling is separate from generation calls:** once the generation row's routes are active, a 5-minute timer queries fixed official balance endpoints for `KIMIAPI_API_KEY` / `DEEPSEEK_API_KEY` / `MINIMAX_API_KEY` — only when the corresponding key resolves. Keys go only in `Authorization: Bearer` to those three fixed official URLs.
- **Credentials:** in v2, plaintext keys are **stripped from `media.json`** and saved via DSH's `credentials.set` into DSH's credential store (`.credentials.yaml`) — or held only in process memory if no credential `set` service exists — with `process.env[ref]` as a read fallback. Keys are never written to logs or returned to the browser (`publicView` exposes reference names and booleans such as `hasKey` / `keyConfigured` only). MiMo TTS error messages redact the API key.
- **Confirmation card and options follow-up are local:** card text (which contains your prompt and reference filenames) is passed only to DSH's local `userQuestions` UI service for display to you — the confirmation gate makes **no network requests** of its own and sends nothing to any LLM. The post-execute hint is appended locally to the tool result. Rejected/timed-out calls never reach preflight/job submission.
- **Local data files:** `media.json` (config + `behavior.confirmation`), `pricing.json` (prices), `usage.json` (metadata usage only — provider/model, quantity, unit, unit price, cost or null, jobId, status, timestamps; no prompts/paths/keys), and `.preview-key` (mode 0600 HMAC key) stay under `~/.dsh/dsh-multimodal-support/`. Generated files stay under the session working directory (`generated-images/`, `generated-audio/`, `generated-videos/`) or `~/.dsh/dsh-multimodal-support/out/`.
- **Background jobs and skill are local:** jobs run in DSH's local jobs registry (state in memory, output limit 64 KiB); the bundled `media-generation` skill is static text in `prompts/profiles.js` with no file or network access.
- **Local routes and files:** every route requires DSH private authentication plus owner-principal admission (fail-closed 503 if admission unavailable). JSON routes also enforce Host allowlist, same-host `Origin`, `Sec-Fetch-Site`, JSON content-type on PUT, and an 8 MiB body cap. Preview files require 256-bit HMAC tokens verified in timing-safe fashion and allowlisted MIME extensions, read-only with range support and no directory listing. PDF.js assets come only from a strict allowlist inside `vendor/pdfjs/` with path and `realpath` containment checks (pdfjs-dist 6.3.289).
- **Logs:** bridge logs only model id and media part count; ordinary-file fallback logs fixed text (model id, status/error-signal excerpt, swapped part count); generation routes/stores log fixed messages and confirmation fallback error codes — never API keys, headers, media bytes, or prompt bodies.
- **Reward QR image:** `.github/assets/reward-qrcode.png` is a static GitHub documentation asset only. It is **not in `package.json` `files`** (not in the npm tarball), is never loaded by `client.js` or host code, and is never served by any plugin route.

## Development and tests

~~~sh
npm install   # installs devDependencies only: @deepseek-ai/schemastery (for Config schema tests)
npm test      # runs: node --test
# or directly:
node --test
~~~

- **Current suite (2.1.0): 346 tests passing, 0 failures** via `node --test` (verified locally: `tests 346`, `pass 346`, `fail 0`). Count arithmetic: 308 prior + 10 tests in `gen-batch.test.js` + 1 in `confirmations-route.test.js` + 5 in `client-confirm-card.test.js` + 1 added test in `gen-approval.test.js` (9 → 10) + 4 in `bridge-models.test.js` + 4 in `client-bridge-input-types.test.js`. Updated suites include `gen-invocation-skill` (3), `gen-host-tools`, `gen-background` (7, now testing `output_count` batch without `batch_confirmation`), `pricing-meter` (8), `gen-host-v2`, and `gen-integration`.
- All tests use **stubbed network/fetch** and **fake credentials** only (no real API keys, no external network calls) and write temporary files into OS temp directories (cleaned up on teardown); no personal recordings or media are committed.

New 2.1.0 test files and what they verify:

| Test file | Coverage |
| --- | --- |
| `test/gen-approval.test.js` (10 tests) | `tools/pre-execute` gate scope and prior-decision passthrough, handshake-without-preferences allow without card, unique `confirm-generation-<uuid>` ids and stored confirmations payload (`tasks`/`preferences`/pricing), multi-level card text lines and truncation, bilingual parameter cards and truncation caps, `userQuestions` approval-intent card + native fallback on `DELEGATED_CALLER`/`NO_PROVIDER`/etc., `APPROVAL_REJECTED`/`APPROVAL_TIMEOUT` codes, timeout 0, `behavior.confirmation` toggles, `skipModels` free-model exemption, post-execute hints with block/idempotency/additionalContexts rules, system prompt rule |
| `test/gen-background.test.js` | `jobs.start` spec (`kind: 'media-generation'`, 64 KiB `outputLimitBytes`, owner, toolCall), immediate `running` return and `presentationMeta: null`, all six completion text formats, failure `failed` settlement, idempotent cancel → `killed` with upstream abort, sync fallback when jobs missing or `jobs.start` throws (no duplicate upstream call), `output_count` batch creates one job without `batch_confirmation` (preflight failures create none), and media `needsSettings` handoff creates no job |
| `test/gen-mimo-tts.test.js` | Preset/generator/option registration per model, prompt profiles, normal/sing/design/clone request bodies and headers, custom base URL, WAV/MP3 byte sniffing and data URI encoding, unauthenticated reference download, reference boundary errors, option validation, API-key redaction in errors, `mediaModelDetail` / `mergeCallOptions` Auto behavior |
| `test/gen-invocation-skill.test.js` | Bundled skill name/source/provider/content fields, concise calling-rules phrases (`调用规则`, `needs_questions`, `rules.questions`, `preferences`, `ask_user_question`, `tasks`, `output_count`, `多级确认卡`, `允许执行`, `job_kill`, MiMo model ids), disposal on `dispose()`, both `ctx.inject` and direct `ctx.skills` channels, graceful operation without skill service or with throwing registry |
| `test/pricing-meter.test.js` | `PRICE_UNITS`, empty default price list and `no_price`/`auto_model`, `writePrices` validation/dedup/atomicity/currency default, `estimate` across units including `no_quantity` and exact strings, priced and unpriced `recordUsage`, today/month/total/byModel summaries, 5,000-entry cap and concurrent write serialization, corrupt-file fallback, usage recorded once on background and sync success and never on failure, error isolation |
| `test/pricing-routes.test.js` | `GET/PUT …/pricing` and `GET …/usage` behavior, private auth, local request checks, 400 on invalid entries, 503/missing-store tolerance |
| `test/balance-polling.test.js` | Adapter endpoints and auth headers, Moonshot/DeepSeek/MiniMax parsing, admin-key vs 401 handling, missing-key skip, TTL caching, force refresh, concurrency dedupe, timeout, dispose aborts timers/requests, snapshot field whitelist without keys |
| `test/client-confirm-settings.test.js` | Confirmation card placement (after Generation behavior, before Account balances), defaults (120 s, four switches on, default `skipModels`), timeout change to 0/60, switches, skipModels trim/save, preserving other `behavior` fields |
| `test/client-pricing.test.js` | Price list card empty state, add/edit/delete forms, unit labels including 1k chars, whole-table PUT bodies, Usage & cost card summaries and model grouping, error/empty states |
| `test/client-balance.test.js` | Account balances card rows, ok/error/unsupported rendering, Refresh `?refresh=1`, 60 s polling lifecycle cleanup, footnote |

| `test/gen-batch.test.js` (10 tests) | Six-tool `needs_questions` rules ids/`sizeTable`/TTS wording before handoff/precheck with zero side effects (even `{}` or missing references); `preferences` `{ skipped: true }` / non-empty object passing to one single job; image `tasks` 3 concurrent in one job recording 3 usage rows sharing `jobId`; mixed success (`completed`) vs all-failed (`failed`); `image_edit`/`audio`/`video` `tasks`; whole-batch preflight failure creates no job; no quantity cap (`tasks` 10 and `output_count` 9 accepted); per-task `output_count` ignored with no over-reported usage; empty `tasks` / `output_count: 0` rejected; `output_count: 3` expands without `batch_confirmation`; sync fallback `{ items, total, succeeded }` object with multi-item `render` and `presentationMeta: null` |
| `test/confirmations-route.test.js` (1 test) | `/confirmations` prefix route serves payload 200 `{ ok: true, confirmation }` to owner peer only, 404 for unknown ids, 405 for POST, and rejects non-owner principals |
| `test/client-confirm-card.test.js` (5 tests) | `conversation.composer` registration priority −20 and `select` filtering (`confirm-generation*` + approval intent only, disposer works); level-1 summary (count/model/cost/timeout/≤5 preference chips/task list tags) and level-2/level-3 folds; amber missing-price warning, timeout 0 text, hidden chips for `skipped`, English labels; Allow/Reject `matched.answer` payloads, disabled-during-submit & failure re-enable with `role='alert'`, Enter/Esc focus-tag guards; 404/network failure fallback to `question.detail` with usable buttons |
Existing suites continue to cover bridge protocols (`protocols.test.js`), fallback (`fallback.test.js`), model overrides (`model-overrides.test.js`), session-header rules and live config (`session-header.test.js`), duration parsers (`duration.test.js`), PDF handling (`pdf.test.js`), media read tools (`tools.test.js`, `media.test.js`), plugin schema/mount (`plugin.test.js`), generation host config/v2/tools/routes, image adapters, media engine/presets/prompts, and client native UI, toolviews, generation selector/settings, media previews, and PDF thumbnails.

**Packaging check and GitHub-only assets:**

- `package.json` `files` is an explicit whitelist. It includes plugin entry files, `cordis.patch.yml`, `client.js`, `host/`, `prompts/`, `providers/`, `vendor/pdfjs/`, `kernel-patch/`, `docs/`, `README.md`, `README.zh.md`, `PRIVACY.md`, `NOTICE.md`, and `LICENSE`. **`.github` is not listed** — repository-only files under `.github/` (including `.github/assets/reward-qrcode.png`) are **not published to npm** and are not present in release tarballs built with `npm pack`.
- To inspect contents without creating a tarball file, run `npm pack --dry-run` (or `npm pack --dry-run --json`). Verified on 2.1.0: 0 files under `.github/`, and `kernel-patch/` + `vendor/pdfjs/` present.

Repository layout quick map:

| Path | Role |
| --- | --- |
| `multimodal.js`, `index.js` | Bridge component entry and main package export (host bridge apply only from `index.js`) |
| `media.js`, `options.js`, `duration.js`, `config.js` | Bridge media readers, native part conversion, path scanning, limits, duration parsers, volatile schemas |
| `session.js`, `opencode-session-header.js` | Session-header rule parser/matcher and component row entry |
| `generation.js`, `host/generation.js`, `host/tools.js` | Generation row entry, gates/skill/prompt section assembly, 8 tool implementations and background runner |
| `host/config-store.js`, `host/v2-schema.js`, `host/media-state.js`, `host/output-auth.js`, `host/settings-memory.js` | v2 config store, credential refs, one-time import, model detail/options resolution, pass-through output authorization wrapper (`output-auth.js`), settings handoff memory |
| `host/pricing.js`, `host/balance.js`, `host/routes.js`, `host/http-util.js`, `host/pdfjs-static.js` | Price/usage ledger, balance poller, private routes, HMAC signing & request guards, PDF.js static allowlist |
| `prompts/profiles.js`, `prompts/media-profiles.js`, `prompts/presets.js` | Image prompt section and skill text, confirmation rule/hints, per-generator media prompt guides, preset rendering |
| `providers/image*.js`, `providers/image/`, `providers/media*.js`, `providers/media/`, `providers/request-profile.js` | 18 image adapters and presets, 51 audio/video presets/generators, engine/transport/output parsing, model profile resolution |
| `client.js` | All browser UI: composer, selector, `GenerationConfirmCard`, settings tabs/cards, 14 toolviews, turn-tail previews |
| `vendor/pdfjs/`, `kernel-patch/`, `test/` | Vendored pdfjs-dist 6.3.289 (Apache-2.0), optional kernel patch source, test suites |

Additional reference documentation: [PRIVACY.md](../PRIVACY.md) (English privacy & security review) and [docs/DETAIL.md](DETAIL.md) (Chinese detailed reference notes in the repository).

## Support the author
If you find this plugin useful, you are welcome to tip the author as a token of appreciation.

<img src="../.github/assets/reward-qrcode.png" alt="Reward QR code" width="220">

(This image is displayed in GitHub documentation only — it is **not** published with the npm package, is not included in release tarballs, and is never loaded or served by the plugin.)

## License and attribution
- **MIT License** © 2026 ayst-z — see [LICENSE](../LICENSE) and repository <https://github.com/ayst-z/dsh-multimodal-support>.
- **dsh-mo-anything attribution:** the media generation subsystem is a functional rewrite inspired by **dsh-mo-anything** (0.5.4 series semantics referenced; **MIT License, Copyright (c) 2026 CM-Silence**). It is implemented independently in this repository — dsh-mo-anything is not a runtime dependency and none of its source code is vendored. Full MIT notice text is preserved in [NOTICE.md](../NOTICE.md).
- **PDF.js (pdfjs-dist 6.3.289):** vendored unmodified under `vendor/pdfjs/` for local PDF first-page thumbnails, licensed under the **Apache License 2.0** (Copyright © 2024 Mozilla Foundation and PDF.js contributors); full license text shipped at [vendor/pdfjs/LICENSE](../vendor/pdfjs/LICENSE).
- **Reward QR image:** provided by the plugin author for display in repository GitHub documentation only.
