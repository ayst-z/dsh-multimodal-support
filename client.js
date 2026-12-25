window.__ModuleLoader__.load({
  id: 'dsh-multimodal-support',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const {
      SettingsForm, SettingsFormModel, SettingsValueField, settingsTextField, Checkbox,
      DisclosureRow, TextShimmer, InspectButton, IconBrowseOutlineRegular,
      IconCloseFillRegular, IconRefreshOutlineRegular, IconWarningOutlineRegular,
      IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular,
      Tooltip, ImageLightbox, FileTypeIcon, fileExtension, fileSizeText,
      MenuGroup, MenuSurface, StateDot, Toast, IconCheckOutlineRegular, IconChevronDownOutlineRegular,
    } = require('@deepseek-ai/dsh-client-ui-primitives/client')

    const MM_NS = 'settings.dshMultimodalUi'
    const SES_NS = 'settings.dshOpencodeSessionHeaderUi'
    const ACCEPT = '.mp3,.wav,.m4a,.aac,.mp4,.mov,.avi,.pdf,application/pdf,audio/mpeg,audio/wav,audio/mp4,audio/aac,video/mp4,video/quicktime,video/x-msvideo'

    const COMMON_EN = {
      overridden: 'Overridden', reset: 'Reset', invalidNumber: 'Enter a number within the allowed range (0 = unlimited).',
      invalidList: 'Enter comma-separated valid values.',
      enabled: 'Enabled', bridgeGroup: 'Bridge switches', limitGroup: 'Size & duration limits', scopeGroup: 'Hosts & model lists',
      unavailable: 'This component is not loaded, so its settings are unavailable right now.',
      readOnly: 'Settings are read-only in this deployment.',
      saveFailed: 'The settings were not accepted; review the values and try again.',
      save: 'Save settings', saving: 'Saving…',
    }
    const COMMON_ZH = {
      overridden: '已覆盖', reset: '恢复默认', invalidNumber: '请输入允许范围内的数字（0 表示不限）。',
      invalidList: '请用逗号分隔填写合法的域名或模型 ID。',
      enabled: '开启', bridgeGroup: '桥接开关', limitGroup: '体积与时长限制', scopeGroup: '域名与模型名单',
      unavailable: '该组件当前未加载，暂时无法修改设置。',
      readOnly: '当前部署的设置文档为只读。',
      saveFailed: '设置未被接受（数值越界或已被其他修改更新），请检查后重试。',
      save: '保存设置', saving: '保存中…',
    }


    const MM_EN = { ...COMMON_EN,
      title: 'dsh-multimodal (bridge settings)', nav: 'Multimodal Support', tabBridge: 'Bridge settings (dsh-multimodal)', tabSession: 'OpenCode session header settings',
      description: 'Configure native video/audio/PDF bridging, size caps, duration limits, and model capability overrides.',
      scopeGroup: 'Hosts, model overrides & exclusions',
      enableBridge: 'Enable media bridge', enableBridgeHint: 'When off, no request bodies are rewritten and media tools refuse calls.',
      autoScanUserPaths: 'Auto-detect local media paths', autoScanUserPathsHint: 'Attach local audio/video paths written in user messages.',
      attachUserAttachments: 'Convert uploaded attachments', attachUserAttachmentsHint: 'Convert DSH file handles from uploads into native media parts.',
      attachToolResults: 'Attach tool media results', attachToolResultsHint: 'Turn view_video / listen_audio tool markers into native media.',
      mediaPreview: 'Show media previews', mediaPreviewHint: 'Render inline previews for generated and read media results.',
      mediaAutoplay: 'Autoplay generated media', mediaAutoplayHint: 'Automatically play generated audio and video previews when they appear (off by default).',
      injectGuidance: 'Append perception guidance', injectGuidanceHint: 'Tell the model it perceives native media directly instead of transcribing or extracting frames.',
      includeHistory: 'Include earlier user turns', includeHistoryHint: 'Also inline media from older user messages; turn off to inline only the latest user turn and current tool results.',
      allowUnknownDuration: 'Allow unknown-duration media', allowUnknownDurationHint: 'When a duration limit is set, still allow files whose container duration cannot be parsed.',
      maxVideoSizeMiB: 'Max video size (MiB)', maxVideoSizeMiBHint: 'Per-video raw byte cap. 0 means unlimited.',
      maxAudioSizeMiB: 'Max audio size (MiB)', maxAudioSizeMiBHint: 'Per-audio raw byte cap. 0 means unlimited.',
      maxPdfSizeMiB: 'Max PDF size (MiB)', maxPdfSizeMiBHint: 'Per-PDF raw byte cap. 0 means unlimited.',
      maxVideoDurationSeconds: 'Max video duration (seconds)', maxVideoDurationSecondsHint: 'Skip or reject videos longer than this. 0 disables the duration limit.',
      maxAudioDurationSeconds: 'Max audio duration (seconds)', maxAudioDurationSecondsHint: 'Skip or reject audio longer than this. 0 disables the duration limit.',
      maxTotalMediaSizeMiB: 'Max total media per request (MiB)', maxTotalMediaSizeMiBHint: 'Combined raw media cap for one request (guards against history bloat). 0 = unlimited.',
      targetHosts: 'Allowed target hosts', targetHostsHint: 'Comma-separated HTTPS hostnames allowed to receive media bytes.',
      modelOverrides: 'Model capability overrides (one per line)',
      modelOverridesHint: 'Advanced line-based override editor. You can also tick the 音频 / 视频 / PDF checkboxes injected by this plugin directly into each model row\'s native 输入类型 line in Settings → Models. Adds media kinds on top of modalities declared in DSH model settings; excluded models below still win.',
      modelOverridesPlaceholder: 'model-id: video,pdf\nprovider/model: audio',
      invalidModelOverrides: 'Invalid override. Use one "model" or "provider/model: video,audio,pdf" entry per line, with no duplicate targets or empty values.',
      disabledModels: 'Excluded models', disabledModelsHint: 'Model IDs that must never receive bridged media (comma-separated).',
      bridgeInputTitle: 'Input types (multimodal bridge)',
      bridgeInputHint: 'Text/image show what DSH currently declares for each model. Audio, video and PDF are supplied by the bridge plugin: tick a media type to add a capability override for that model. Ticked native declarations are managed in the model settings above.',
      bridgeInputRefresh: 'Refresh',
      bridgeInputRetry: 'Retry',
      bridgeInputLoading: 'Loading models…',
      bridgeInputLoadFailed: 'Could not load the model list.',
      bridgeInputEmpty: 'No models were returned by the current provider routes.',
      bridgeInputInvalid: 'The draft model capability overrides in the bridge settings are invalid; fix them there before using these checkboxes.',
      bridgeInputNativeLocked: 'Declared by DSH model settings; change it in this model\'s options above.',
      bridgeInputDisabled: 'Excluded by disabledModels',
      bridgeInputUnsaved: 'Unsaved changes',
      bridgeInputDiscard: 'Discard',
      bridgeInputSaveFailed: 'Save failed; check the bridge settings and try again.',
      bridgeInputKindText: 'Text', bridgeInputKindImage: 'Image', bridgeInputKindAudio: 'Audio', bridgeInputKindVideo: 'Video', bridgeInputKindPdf: 'PDF',
    }
    const MM_ZH = { ...COMMON_ZH,
      title: '多模态桥接设置 (dsh-multimodal)', nav: '多模态支持', tabBridge: '桥接设置 (dsh-multimodal)', tabSession: 'OpenCode 会话头设置',
      description: '设置音视频/PDF 桥接开关、单文件大小上限、最大时长、请求总体积预算与模型能力覆盖。',
      scopeGroup: '域名、模型覆盖与排除',
      enableBridge: '启用媒体桥接', enableBridgeHint: '关闭后不拦截改写请求体，媒体工具也会拒绝调用。',
      autoScanUserPaths: '自动识别消息中的本地路径', autoScanUserPathsHint: '把用户消息里提到的本地音视频路径附加为原生媒体。',
      attachUserAttachments: '转换上传附件', attachUserAttachmentsHint: '将用户消息中的 DSH 文件句柄转换成原生音视频。',
      attachToolResults: '附加工具媒体结果', attachToolResultsHint: '把 view_video / listen_audio 工具结果转成原生媒体内容。',
      mediaPreview: '显示媒体预览', mediaPreviewHint: '在工具展开体与轮次末尾内联展示生成或读取的媒体。',
      mediaAutoplay: '自动播放生成媒体', mediaAutoplayHint: '生成的音视频预览出现时自动播放（默认关闭）。',
      injectGuidance: '注入原生感知提示', injectGuidanceHint: '提示模型直接感知原生媒体，不要仅靠转写或抽帧。',
      includeHistory: '包含历史用户轮次的媒体', includeHistoryHint: '开启时附带历史消息里的媒体；关闭则只附最新一轮用户消息和当前工具结果，减少重复上传。',
      allowUnknownDuration: '允许时长未知的媒体', allowUnknownDurationHint: '当设置了时长上限但容器无法解析出时长时，是否仍允许内联。',
      maxVideoSizeMiB: '单个视频最大体积 (MiB)', maxVideoSizeMiBHint: '按原始字节限制，超过则不内联。0 表示不限。',
      maxAudioSizeMiB: '单个音频最大体积 (MiB)', maxAudioSizeMiBHint: '按原始字节限制，超过则不内联。0 表示不限。',
      maxPdfSizeMiB: '单个 PDF 最大体积 (MiB)', maxPdfSizeMiBHint: '按原始字节限制，超过则不内联。0 表示不限。',
      maxVideoDurationSeconds: '单个视频最大时长 (秒)', maxVideoDurationSecondsHint: '超过该时长的视频不内联、工具也拒绝读取。0 表示不限时长。',
      maxAudioDurationSeconds: '单个音频最大时长 (秒)', maxAudioDurationSecondsHint: '超过该时长的音频不内联、工具也拒绝读取。0 表示不限时长。',
      maxTotalMediaSizeMiB: '单次请求媒体总体积上限 (MiB)', maxTotalMediaSizeMiBHint: '单次请求内联所有媒体原始字节总和上限，防止历史累积过大。0 表示不限。',
      targetHosts: '允许的目标域名', targetHostsHint: '允许接收媒体字节的 HTTPS 域名，用逗号分隔。',
      modelOverrides: '模型能力覆盖（每行一条）',
      modelOverridesHint: '高级按行编辑。也可以直接在每个模型展开后的「输入类型」行（文本 / 图片 右侧）勾选由本插件注入的 音频 / 视频 / PDF 复选框。在 DSH 模型设置声明的模态之外做并集追加；下方排除名单优先级最高。',
      modelOverridesPlaceholder: 'model-id: video,pdf\nprovider/model: audio',
      invalidModelOverrides: '覆盖条目无效：每行填写「模型ID 或 provider/模型ID: video,audio,pdf」，不允许空项、未知模态或重复目标。',
      disabledModels: '禁用媒体桥接的模型', disabledModelsHint: '即使模型声明了对应模态或在上方覆盖中列出，也一律排除的模型 ID，逗号分隔。',
      bridgeInputTitle: '输入类型（多模态桥接）',
      bridgeInputHint: '文本/图片显示 DSH 当前为该模型声明的能力；音频、视频、PDF 由桥接插件提供，勾选会为这个模型写入模型能力覆盖。原生已声明的类型由上方模型选项管理。',
      bridgeInputRefresh: '刷新',
      bridgeInputRetry: '重试',
      bridgeInputLoading: '正在加载模型列表…',
      bridgeInputLoadFailed: '无法加载模型列表。',
      bridgeInputEmpty: '当前供应商路由没有返回任何模型。',
      bridgeInputInvalid: '配置里的「模型能力覆盖」存在无效条目，请先在桥接设置中修正后再使用这些复选框。',
      bridgeInputNativeLocked: '该类型由 DSH 模型设置原生声明，请到上方该模型的「模型选项」修改。',
      bridgeInputDisabled: '已被 disabledModels 排除',
      bridgeInputUnsaved: '有未保存的改动',
      bridgeInputDiscard: '放弃',
      bridgeInputSaveFailed: '保存失败，请检查桥接设置后重试。',
      bridgeInputKindText: '文本', bridgeInputKindImage: '图片', bridgeInputKindAudio: '音频', bridgeInputKindVideo: '视频', bridgeInputKindPdf: 'PDF',
    }

    const SES_EN = { ...COMMON_EN,
      title: 'dsh-opencode-session-header (request header rules)',
      description: 'Write per-conversation request headers for any provider, host or wire protocol. While the rule list is empty, the legacy fields below still build the default OpenCode Go x-opencode-session header.',
      legacyGroup: 'Legacy default rule (used only while the rule list is empty)',
      rules: 'Header rules (one per line)',
      rulesHint: 'One rule per line, e.g. providers=opencode-go,opencode-go-responses;host=opencode.ai;protocols=openai-chat;header=x-opencode-session;value={prefix}{sessionId}. Condition keys providers, host and protocols are optional and must all match when given; header and value are required. Protocols: openai-chat, openai-responses, anthropic-messages, google-generative-ai. Placeholders: {sessionId} (sanitized), {prefix}, {provider}, {model}. Any rule replaces the legacy fields below.',
      rulesPlaceholder: 'header=x-my-session;value={prefix}{sessionId}',
      invalidRules: 'Invalid rule. Use key=value pairs separated by ";" with keys providers, host, protocols, header, value; header and value are required, and protocol names and {placeholders} must be valid.',
      providers: 'Legacy target providers', providersHint: 'Comma-separated provider route names for the legacy default rule.',
      matchHost: 'Legacy base URL substring', matchHostHint: 'Legacy rule: also apply when the request base URL contains this text. Empty = match by provider only.',
      header: 'Legacy header name', headerHint: 'HTTP header written by the legacy default rule (default x-opencode-session).',
      prefix: 'Legacy value prefix', prefixHint: 'Prepended before the sanitized session id ({prefix} in rules).',
      traceFile: 'Debug trace file (optional)', traceFileHint: 'Local path to append JSON lines of written headers. Leave empty to disable logging.',
    }
    const SES_ZH = { ...COMMON_ZH,
      title: 'OpenCode 会话头设置 (dsh-opencode-session-header)',
      description: '按供应商、主机与协议规则写入每会话请求头。规则列表为空时，仍由下方旧字段生成默认的 OpenCode Go x-opencode-session 头。',
      legacyGroup: '旧版默认规则（仅当上方规则列表为空时生效）',
      rules: '请求头规则（每行一条）',
      rulesHint: '每行一条规则，例如：providers=opencode-go,opencode-go-responses;host=opencode.ai;protocols=openai-chat;header=x-opencode-session;value={prefix}{sessionId}。条件键 providers、host、protocols 均可省略，填写时须全部满足；header 与 value 必填。协议可选 openai-chat、openai-responses、anthropic-messages、google-generative-ai。占位符：{sessionId}（自动净化）、{prefix}、{provider}、{model}。只要填写了任意规则，就由规则接管，不再使用下方旧字段。',
      rulesPlaceholder: 'header=x-my-session;value={prefix}{sessionId}',
      invalidRules: '规则无效：请使用以 ";" 分隔的 key=value，键只能是 providers、host、protocols、header、value；header 与 value 必填，协议名与 {占位符} 必须合法。',
      providers: '旧版作用的路由名称', providersHint: '旧版默认规则要注入请求头的 provider 名称，逗号分隔。',
      matchHost: '旧版匹配接口地址包含文本', matchHostHint: '旧版默认规则：请求的 baseURL 含该子串时也生效；留空则只按路由名称匹配。',
      header: '旧版请求头名称', headerHint: '旧版默认规则写入的请求头，默认 x-opencode-session。',
      prefix: '旧版请求值前缀', prefixHint: '拼接在处理后的会话 ID 前面（规则中用 {prefix} 引用）。',
      traceFile: '调试记录文件（可选）', traceFileHint: '填写本地文件路径后记录已写入的请求头日志；默认留空不写文件。',
    }

    function boolSpec(field) {
      return {
        field,
        format: value => value === false ? 'false' : 'true',
        parse: text => text === 'true' ? { kind: 'set', value: true } : text === 'false' ? { kind: 'set', value: false } : undefined,
      }
    }
    function numSpec(field, min, max) {
      return {
        field,
        format: value => typeof value === 'number' ? String(value) : '',
        parse: text => {
          const s = text.trim()
          if (s === '') return { kind: 'clear' }
          const n = Number(s)
          return Number.isFinite(n) && n >= min && n <= max ? { kind: 'set', value: n } : undefined
        },
      }
    }
    function listSpec(field, validItem) {
      return {
        field,
        format: value => Array.isArray(value) ? value.join(', ') : '',
        parse: text => {
          const s = text.trim()
          if (s === '') return { kind: 'clear' }
          const items = s.split(/[,\n，]/).map(v => v.trim()).filter(Boolean)
          return items.length > 0 && items.every(validItem) ? { kind: 'set', value: items } : undefined
        },
      }
    }
    const validHost = raw => /^[a-z0-9.-]+(?::\d+)?$/.test(raw.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0])
    const validModel = raw => /^[A-Za-z0-9._:/-]+$/.test(raw)
    // Mirror of session.js rule parsing: draft text is rejected here before it can be saved.
    function normalizeRuleProtocol(raw) {
      const key = String(raw).trim().toLowerCase()
      return key === 'openai-chat' || key === 'openai-completions' ? 'openai-chat'
        : key === 'openai-responses' || key === 'anthropic-messages' || key === 'google-generative-ai' ? key : ''
    }
    function validHeaderRule(line) {
      const text = String(line).trim()
      if (text === '') return false
      const fields = {}
      for (const part of text.split(';')) {
        const piece = part.trim()
        if (piece === '') continue
        const eq = piece.indexOf('=')
        if (eq <= 0) return false
        const rawKey = piece.slice(0, eq).trim().toLowerCase()
        const value = piece.slice(eq + 1).trim()
        if (value === '') return false
        const key = rawKey === 'providers' || rawKey === 'provider' ? 'providers'
          : rawKey === 'host' || rawKey === 'matchhost' ? 'host'
          : rawKey === 'protocols' || rawKey === 'protocol' ? 'protocols'
          : rawKey === 'header' ? 'header' : rawKey === 'value' ? 'value' : ''
        if (key === '' || Object.prototype.hasOwnProperty.call(fields, key)) return false
        fields[key] = value
      }
      if (typeof fields.header !== 'string' || !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(fields.header)) return false
      if (typeof fields.value !== 'string') return false
      const placeholder = /\{([^{}]*)\}/g
      let match
      while ((match = placeholder.exec(fields.value)) !== null) {
        if (!['sessionId', 'prefix', 'provider', 'model'].includes(match[1])) return false
      }
      if (fields.protocols !== undefined && fields.protocols.split(',').some(token => normalizeRuleProtocol(token) === '')) return false
      if (fields.providers !== undefined && fields.providers.split(',').map(v => v.trim()).filter(Boolean).length === 0) return false
      return true
    }
    function rulesSpec(field) {
      return {
        field,
        format: value => Array.isArray(value) ? value.join('\n') : typeof value === 'string' ? value : '',
        parse: text => {
          const lines = String(text).split(/\r?\n/).map(line => line.trim()).filter(Boolean)
          if (lines.length === 0) return { kind: 'clear' }
          return lines.every(validHeaderRule) ? { kind: 'set', value: lines } : undefined
        },
      }
    }
    // Mirror of config.js modelOverrides transform: draft lines are checked before they can be saved.
    function validModelOverrideLine(line, seen) {
      if (typeof line !== 'string') return false
      const text = line.trim()
      if (text === '') return false
      const colon = text.indexOf(':')
      if (colon <= 0) return false
      const target = text.slice(0, colon).trim()
      if (target === '' || /[\s,;]/.test(target)) return false
      const slash = target.indexOf('/')
      if (slash !== -1 && (target.indexOf('/', slash + 1) !== -1 || target.slice(0, slash).trim() === '' || target.slice(slash + 1).trim() === '')) return false
      const allowed = { video: 1, audio: 1, pdf: 1 }
      const kinds = text.slice(colon + 1).split(',').map(k => k.trim())
      if (kinds.length === 0 || !kinds.every(k => allowed[k])) return false
      if (new Set(kinds).size !== kinds.length) return false
      const key = target.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }
    function modelOverridesSpec(field) {
      return {
        field,
        format: value => Array.isArray(value) ? value.join('\n') : '',
        parse: text => {
          const lines = String(text).split(/\r?\n/).map(line => line.trim()).filter(Boolean)
          if (lines.length === 0) return { kind: 'clear' }
          const seen = new Set()
          return lines.every(line => validModelOverrideLine(line, seen)) ? { kind: 'set', value: lines } : undefined
        },
      }
    }

    // All-file picker support for BOTH main and subagent (steering) composers. Kernel
    // InputBar sets accept={continuable ? IMAGE_MEDIA_TYPES.join(',') : undefined} and
    // disabled={!canAcceptDrop}; non-continuable subagent inputs carry NO accept attribute
    // (so the old prev===null guard skipped them), and React re-renders restore the
    // attribute. Widen every composer/document file input to */*, clear DOM disabled,
    // keep it applied via MutationObserver + bounded rescans, and optionally bridge
    // picked files straight into the native draft pipeline (createDrafts + addAttachments).
    const FULL_FILE_ACCEPT = '*/*'
    // Resolve a real local filesystem path for a browser File in Desktop (shell bridge
    // or Electron File.path). Returns '' when the environment exposes no disk path.
    function defaultLocalPathForFile(file) {
      try {
        const bridge = globalThis && globalThis.__DSH_HOST_PATHS__
        if (bridge && typeof bridge.pathFor === 'function') { const p = bridge.pathFor(file); if (p) return String(p) }
      } catch {}
      return file && typeof file.path === 'string' && file.path ? file.path : ''
    }
    const BRIDGE_MEDIA_LIMITS_ENDPOINT = '/api/dsh-multimodal-support/bridge/media-limits'
    const BRIDGE_COMPRESS_VIDEO_ENDPOINT = '/api/dsh-multimodal-support/bridge/compress-video'
    const BRIDGE_VIDEO_EXT_RE = /\.(mp4|mov|avi)$/i
    function isBridgeVideoFile(file) {
      if (!file || typeof file !== 'object') return false
      const name = typeof file.name === 'string' ? file.name : ''
      if (BRIDGE_VIDEO_EXT_RE.test(name)) return true
      const type = typeof file.type === 'string' ? file.type.toLowerCase() : ''
      return type === 'video/mp4' || type === 'video/quicktime' || type === 'video/x-msvideo' || type === 'video/avi' || type === 'video/mov'
    }
    function bridgeFetchImpl(fetchImpl) {
      if (typeof fetchImpl === 'function') return fetchImpl
      if (typeof fetch === 'function') return fetch
      try { if (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function') return globalThis.fetch.bind(globalThis) } catch {}
      return null
    }
    async function fetchBridgeMediaLimits(fetchImpl) {
      const doFetch = bridgeFetchImpl(fetchImpl)
      if (!doFetch) return null
      try {
        const res = await doFetch(BRIDGE_MEDIA_LIMITS_ENDPOINT, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
        if (!res || res.ok === false || typeof res.json !== 'function') return null
        const data = await res.json()
        return data && data.ok !== false ? data : null
      } catch { return null }
    }
    async function compressBridgeVideoFile(file, localPath, maxBytes, fetchImpl) {
      const doFetch = bridgeFetchImpl(fetchImpl)
      if (!doFetch) throw new Error('fetch unavailable')
      const res = await doFetch(BRIDGE_COMPRESS_VIDEO_ENDPOINT, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'video/mp4, application/json' },
        body: JSON.stringify({ path: localPath, maxBytes }),
      })
      if (!res || res.ok === false) throw new Error('video compression failed (HTTP ' + String(res && res.status || 'error') + ')')
      const type = String(res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') || '' : '')
      if (type && !/^video\//i.test(type)) throw new Error('video compression returned ' + type)
      const blob = typeof res.blob === 'function' ? await res.blob() : null
      if (!blob || !(blob.size > 0)) throw new Error('video compression returned no bytes')
      const FileCtor = typeof File === 'function' ? File : (typeof globalThis !== 'undefined' && typeof globalThis.File === 'function' ? globalThis.File : null)
      if (!FileCtor) throw new Error('File constructor unavailable')
      const base = String(file && file.name || 'video.mp4').replace(/\.[^.]+$/, '') || 'video'
      return new FileCtor([blob], base + '.mp4', { type: 'video/mp4', lastModified: typeof file.lastModified === 'number' ? file.lastModified : Date.now() })
    }
    // Before the native upload, compress oversized videos with the plugin host's ffmpeg route so
    // the ordinary native upload + bridge can inline them instead of leaving only a file handle.
    async function prepareBridgeUploadFiles(list, opts) {
      const o = opts || {}
      const videos = list.filter(file => isBridgeVideoFile(file) && Number.isFinite(file.size) && file.size > 0)
      if (videos.length === 0) return list
      const limits = await fetchBridgeMediaLimits(o.fetchImpl)
      // New defaults are unlimited (0/null): only compress when the user explicitly configured a finite cap.
      const maxVideoBytes = limits && Number.isFinite(limits.maxVideoBytes) && limits.maxVideoBytes > 0 ? limits.maxVideoBytes : 0
      const maxTotalBytes = limits && Number.isFinite(limits.maxTotalMediaBytes) && limits.maxTotalMediaBytes > 0 ? limits.maxTotalMediaBytes : 0
      const caps = [maxVideoBytes, maxTotalBytes].filter(value => value > 0)
      if (caps.length === 0) return list
      const cap = Math.min(...caps)
      const oversized = videos.filter(file => file.size > cap)
      if (oversized.length === 0) return list
      const pathFor = typeof o.pathFor === 'function' ? o.pathFor : defaultLocalPathForFile
      const perFileCap = Math.max(256 * 1024, Math.floor((maxTotalBytes > 0 ? Math.min(maxVideoBytes > 0 ? maxVideoBytes : maxTotalBytes, maxTotalBytes / oversized.length) : maxVideoBytes) * 0.94))
      const out = []
      for (const file of list) {
        if (!oversized.includes(file)) { out.push(file); continue }
        let localPath = ''
        try { localPath = String(pathFor(file) || '').trim() } catch { localPath = '' }
        try { if (typeof o.onCompressStart === 'function') o.onCompressStart(file) } catch {}
        try {
          if (!localPath) throw new Error('local path unavailable')
          const compressed = await compressBridgeVideoFile(file, localPath, perFileCap, o.fetchImpl)
          out.push(compressed)
          try { if (typeof o.onCompressed === 'function') o.onCompressed(file, compressed) } catch {}
        } catch (error) {
          try { if (typeof o.onCompressError === 'function') o.onCompressError(file, error) } catch {}
          out.push(file)
        } finally {
          try { if (typeof o.onCompressEnd === 'function') o.onCompressEnd(file) } catch {}
        }
      }
      return out
    }
    // Unified file intake bridge used by BOTH the hidden file input change and drag-drop.
    // Main/normal sessions upload via native createDrafts + addAttachments; subagent
    // sessions (Host rejects file parts with subagent/attachment-invalid) and failed
    // uploads fall back to @"absPath" path mentions in the draft text, which host
    // autoScanUserPaths inlines on send, plus local visual preview cards via callback.
    function createComposerFileBridge(opts) {
      const o = opts || {}
      const pathFor = typeof o.pathFor === 'function' ? o.pathFor : defaultLocalPathForFile
      const uploadNative = list => {
        const conv = o.conversation
        const ia = o.inputActions
        if (!(o.sessionId !== undefined && conv && typeof conv.createDrafts === 'function' && ia && typeof ia.addAttachments === 'function')) return false
        const uploadImages = o.uploadImages === undefined ? true : Boolean(o.uploadImages)
        let drafts = null
        try { drafts = conv.createDrafts(o.sessionId, list, uploadImages) } catch { drafts = null }
        const arr = drafts ? (Array.isArray(drafts) ? drafts : Array.from(drafts)) : []
        if (arr.length > 0) {
          let added = false
          try { added = Boolean(ia.addAttachments(arr.map(d => d.id))) } catch { added = false }
          if (added) return true
        }
        try { if (conv.releaseDraftAttachments) conv.releaseDraftAttachments(drafts) } catch {}
        return false
      }
      const fallbackMentions = list => {
        const ia = o.inputActions
        const items = []
        for (const f of list) {
          let p = ''
          try { p = String(pathFor(f) || '').trim() } catch { p = '' }
          if (p) items.push({ file: f, path: p })
        }
        if (items.length === 0 || !ia || typeof ia.setDraft !== 'function') return false
        const cur = typeof o.getDraft === 'function' ? String(o.getDraft() || '') : ''
        const base = cur.replace(/\s+$/, '')
        const mentionText = items.map(it => '@"' + it.path.replace(/"/g, '') + '"').join(' ')
        const nextText = (base ? base + ' ' : '') + mentionText
        try { ia.setDraft(nextText) } catch { return false }
        try { if (o.onPathMentionAdded) o.onPathMentionAdded(items, nextText) } catch {}
        return true
      }
      return function bridgeFiles(files) {
        const list = Array.from(files || [])
        if (list.length === 0) return false
        const preferMention = typeof o.getPreferPathMention === 'function' ? Boolean(o.getPreferPathMention()) : Boolean(o.preferPathMention)
        const hasSizedVideo = list.some(file => isBridgeVideoFile(file) && Number.isFinite(file.size) && file.size > 0)
        if (!preferMention && hasSizedVideo) {
          // Oversized videos must be compressed before the native upload; keep the intake
          // callback synchronous so the picker/drop handlers can prevent the kernel path.
          void prepareBridgeUploadFiles(list, {
            pathFor, fetchImpl: o.fetchImpl,
            onCompressStart: o.onCompressStart, onCompressEnd: o.onCompressEnd,
            onCompressed: o.onCompressed, onCompressError: o.onCompressError,
          }).then(prepared => {
            if (!uploadNative(prepared)) fallbackMentions(list)
          }).catch(() => { if (!uploadNative(list)) fallbackMentions(list) })
          return true
        }
        if (!preferMention && uploadNative(list)) return true
        return fallbackMentions(list)
      }
    }
    function collectComposerFileInputs(rootEl) {
      const out = []
      const addList = list => {
        if (!list) return
        for (const item of Array.from(list)) if (item && !out.includes(item)) out.push(item)
      }
      try { if (rootEl && typeof rootEl.querySelectorAll === 'function') addList(rootEl.querySelectorAll('input[type="file"]')) } catch {}
      let host = rootEl ? rootEl.parentElement : null
      for (let depth = 0; depth < 12 && host; depth++) {
        try { if (typeof host.querySelectorAll === 'function') addList(host.querySelectorAll('input[type="file"]')) } catch {}
        host = host.parentElement
      }
      try {
        if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') addList(document.querySelectorAll('input[type="file"]'))
      } catch {}
      return out
    }
    function findComposerFileInput(rootEl) {
      return collectComposerFileInputs(rootEl)[0]
    }
    function applyAcceptToInput(fileInput) {
      if (!fileInput || typeof fileInput.getAttribute !== 'function' || typeof fileInput.setAttribute !== 'function') return null
      const prev = fileInput.getAttribute('accept')
      if (prev !== FULL_FILE_ACCEPT) fileInput.setAttribute('accept', FULL_FILE_ACCEPT)
      return () => {
        if (prev === null) { if (typeof fileInput.removeAttribute === 'function') fileInput.removeAttribute('accept') }
        else fileInput.setAttribute('accept', prev)
      }
    }
    function installComposerAcceptWidening(rootEl, options) {
      const opts = options || {}
      const tracked = []
      let stopped = false, timer = null, observer = null
      const intakeReady = Boolean(
        opts.sessionId !== undefined && opts.conversation && typeof opts.conversation.createDrafts === 'function'
        && opts.inputActions && typeof opts.inputActions.addAttachments === 'function'
      )
      const internalBridge = intakeReady ? createComposerFileBridge({
        sessionId: opts.sessionId, conversation: opts.conversation, inputActions: opts.inputActions,
        uploadImages: opts.uploadImages, preferPathMention: opts.preferPathMention, getDraft: opts.getDraft, pathFor: opts.pathFor,
      }) : null
      const onPickChange = event => {
        const target = event && (event.currentTarget || event.target)
        const files = target && target.files ? Array.from(target.files) : []
        if (files.length === 0) return
        const bridgeFn = typeof opts.bridge === 'function' ? opts.bridge : internalBridge
        if (!bridgeFn || stopped) return
        if (event.preventDefault) event.preventDefault()
        if (event.stopPropagation) event.stopPropagation()
        if (event.stopImmediatePropagation) event.stopImmediatePropagation()
        try { target.value = '' } catch {}
        bridgeFn(files)
      }
      const syncEntry = entry => {
        const input = entry.input
        try {
          if (typeof input.getAttribute === 'function' && typeof input.setAttribute === 'function') {
            if (input.getAttribute('accept') !== FULL_FILE_ACCEPT) input.setAttribute('accept', FULL_FILE_ACCEPT)
          }
          if (input.disabled === true) input.disabled = false
          if (typeof input.removeAttribute === 'function' && typeof input.getAttribute === 'function' && input.getAttribute('disabled') !== null) {
            input.removeAttribute('disabled')
          }
        } catch {}
      }
      const scan = () => {
        if (stopped) return
        for (const input of collectComposerFileInputs(rootEl)) {
          let entry = null
          for (const e of tracked) if (e.input === input) { entry = e; break }
          if (!entry) {
            entry = {
              input,
              prevAccept: typeof input.getAttribute === 'function' ? input.getAttribute('accept') : null,
              prevDisabled: Boolean(input.disabled),
              hasListener: false,
            }
            tracked.push(entry)
            if ((intakeReady || typeof opts.bridge === 'function') && typeof input.addEventListener === 'function') {
              try { input.addEventListener('change', onPickChange, true); entry.hasListener = true } catch {}
            }
          }
          syncEntry(entry)
        }
      }
      try { scan() } catch {}
      try {
        const MO = (typeof MutationObserver === 'function') ? MutationObserver
          : (rootEl && rootEl.ownerDocument && rootEl.ownerDocument.defaultView && rootEl.ownerDocument.defaultView.MutationObserver)
        const docBody = (typeof document !== 'undefined' && document.body) || (rootEl && rootEl.ownerDocument && rootEl.ownerDocument.body) || rootEl
        if (typeof MO === 'function' && docBody && typeof docBody === 'object') {
          observer = new MO(() => { try { scan() } catch {} })
          observer.observe(docBody, { childList: true, subtree: true, attributes: true, attributeFilter: ['accept', 'disabled'] })
        }
      } catch { observer = null }
      if (typeof setInterval === 'function') {
        let tries = 0
        timer = setInterval(() => {
          tries++
          try { scan() } catch {}
          if (tries >= 40 && timer !== null && typeof clearInterval === 'function') { clearInterval(timer); timer = null }
        }, 300)
      }
      return () => {
        if (stopped) return
        stopped = true
        if (timer !== null && typeof clearInterval === 'function') { clearInterval(timer); timer = null }
        if (observer) { try { observer.disconnect() } catch {} observer = null }
        for (const entry of tracked) {
          const input = entry.input
          try { if (entry.hasListener && typeof input.removeEventListener === 'function') input.removeEventListener('change', onPickChange, true) } catch {}
          try {
            if (typeof input.setAttribute === 'function') {
              if (entry.prevAccept === null) { if (typeof input.removeAttribute === 'function') input.removeAttribute('accept') }
              else input.setAttribute('accept', entry.prevAccept)
            }
            input.disabled = entry.prevDisabled
          } catch {}
        }
      }
    }

    // Media tool views: keyed tool.call.toolview entries for this plugin's six media tools.
    // Kernel ToolRow is internal to dsh-client-ui-tool, so we compose the same exported
    // primitives (DisclosureRow/TextShimmer/InspectButton/IconBrowseOutlineRegular) and
    // ToolRow's CSS/token values directly. Never declare children.tool.call.images (owned
    // by read_image) and never register kernel-owned keys such as read_image or read.
    const TOOLVIEW_NS = 'dsh-multimodal-support-toolview'
    const TOOLVIEW_EN = {
      titleReadVideo: 'Read video', titleReadAudio: 'Read audio', titleReadPdf: 'Read PDF', titleReadMedia: 'Read media',
      openInSidebar: 'Open in sidebar', previewFailed: 'Media preview unavailable',
      frameStrip: 'Sampled video frames', audioWaveform: 'Audio waveform',
    }
    const TOOLVIEW_ZH = {
      titleReadVideo: '读取视频', titleReadAudio: '读取音频', titleReadPdf: '读取 PDF', titleReadMedia: '读取媒体',
      openInSidebar: '在侧栏打开', previewFailed: '媒体预览不可用',
      frameStrip: '视频抽帧预览', audioWaveform: '音频波形',
    }
    const MEDIA_TOOL_TITLE_KEYS = {
      read_video: 'titleReadVideo',
      read_audio: 'titleReadAudio',
      read_pdf: 'titleReadPdf',
      load_media: 'titleReadMedia',
      view_video: 'titleReadMedia',
      listen_audio: 'titleReadMedia',
    }
    const MEDIA_TOOL_KEYS = Object.keys(MEDIA_TOOL_TITLE_KEYS)

    const TOOLVIEW_CSS = '.mmtr-root{display:flex;flex-direction:column}.mmtr-leading{flex-shrink:0}.mmtr-title{font-weight:400}' +
      '.mmtr-sep{flex:none;width:2px;height:2px;border-radius:1px;margin:0 8px;background:var(--dsw-alias-label-caption)}' +
      '.mmtr-summary{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(24px + var(--dsh-content-font-delta,0px))}' +
      '.mmtr-fileLink{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin:0;padding:0;border:none;background:none;font:inherit;text-align:left;font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(24px + var(--dsh-content-font-delta,0px));color:inherit;text-decoration:underline dotted;text-decoration-color:currentColor;text-decoration-thickness:1px;text-underline-offset:3px;cursor:pointer}' +
      '.mmtr-errorSummary{color:var(--dsw-alias-state-error-primary)}.mmtr-stoppedSummary{color:var(--dsw-alias-state-warn-label)}' +
      '.mmtr-bodyWrap{display:flex;flex-direction:column}' +
      '.mmtr-ioCard{display:grid;grid-template-columns:max-content minmax(0,1fr);column-gap:14px;margin:4px 0 4px 4px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-markdown-code-block);font:var(--dsw-font-markdown-code-block-small)}' +
      '.mmtr-ioSection{display:grid;grid-column:1/-1;grid-template-columns:subgrid;align-items:baseline;padding:12px 16px;max-height:150px;overflow-y:auto}' +
      '.mmtr-ioSection::-webkit-scrollbar-thumb{border:2px solid transparent;background-clip:padding-box;border-radius:var(--dsw-radius-sm)}' +
      '.mmtr-ioLabel{position:sticky;top:0;align-self:start;color:var(--dsw-alias-label-caption)}' +
      '.mmtr-ioText{min-width:0;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-secondary)}' +
      '.mmtr-ioText[data-error]{color:var(--dsw-alias-state-error-primary)}' +
      '.mmtr-visuallyHidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}' +
      '.mmtv-wrap{display:flex;flex-direction:column;gap:8px;margin:4px 0 6px 4px;max-width:640px;font-size:13px;line-height:1.4;color:var(--dsw-alias-label-primary)}' +
      '.mmtv-video{display:block;width:100%;max-height:360px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-1,#111)}' +
      '.mmtv-audio{display:block;width:100%;height:32px;margin:0}' +
      '.mmtv-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}' +
      '.mmtv-cell{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:var(--dsw-radius-md,6px);background:var(--dsw-alias-interactive-bg-hover)}' +
      '.mmtv-wave{display:block;width:100%;height:44px;padding:6px 8px;box-sizing:border-box;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-markdown-code-block);color:var(--dsw-alias-brand-primary)}' +
      '.mmtv-pdfWrap{display:flex;flex-direction:column;gap:6px;margin:4px 0 0 4px;max-width:640px}' +
      '.mmpdf-pageImg{display:block;width:100%;max-width:480px;border-radius:var(--dsw-radius-md,8px);border:0.5px solid var(--dsw-alias-border-l1);background:#fff}' +
      '.mmtv-pdf{display:flex;align-items:center;gap:10px;padding:10px 12px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,8px);background:var(--dsw-alias-markdown-code-block)}' +
      '.mmtv-pdfBody{display:flex;flex:1;flex-direction:column;min-width:0}' +
      '.mmtv-name{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500}' +
      '.mmtv-meta{font-size:12px;color:var(--dsw-alias-label-tertiary)}' +
      '.mmtv-openBtn{height:28px;padding:0 12px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,6px);background:var(--dsw-specific-input-major,transparent);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1;cursor:pointer;flex:none}' +
      '.mmtv-fallback{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:4px 0 0 4px;padding:8px 10px;border:0.5px dashed var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,6px);font-size:12px;color:var(--dsw-alias-label-secondary)}'

    function isWindowsStylePath(value) { return /^[A-Za-z]:[/\\]/.test(value) || value.startsWith('\\\\') }
    function isAbsoluteWorkspacePath(path) { return path.startsWith('/') || isWindowsStylePath(path) }
    function relativizeToCwd(text, cwd) {
      if (cwd === undefined || cwd === '') return text
      const root = cwd.replace(/[/\\]+$/, '')
      if (text.startsWith(root + '/') || text.startsWith(root + '\\')) return text.slice(root.length + 1)
      return text
    }
    function abbreviateHomePath(path, home) {
      if (home === undefined || home === '') return path
      if (isWindowsStylePath(path) || isWindowsStylePath(home)) return path
      const root = home.replace(/\/+$/, '')
      if (root === '' || root === '/') return path
      if (path.replace(/\/+$/, '') === root) return '~'
      if (path.startsWith(root + '/')) return '~' + path.slice(root.length)
      return path
    }
    function firstLine(text) { const nl = text.indexOf('\n'); return nl === -1 ? text : text.slice(0, nl) }
    function parseRawArgs(block) {
      const raw = 'kind' in block ? block.call?.argsRaw : block.argsRaw
      if (typeof raw !== 'string' || raw === '') return { raw, obj: undefined }
      try { const parsed = JSON.parse(raw); return { raw, obj: typeof parsed === 'object' && parsed !== null ? parsed : undefined } }
      catch { return { raw, obj: undefined } }
    }
    function completeArgString(block, rawObj, key) {
      const args = block?.args
      if (args && typeof args.complete === 'function' && typeof args.text === 'function') {
        try { if (args.complete(key)) { const v = args.text(key); if (typeof v === 'string' && v !== '') return v } } catch {}
      } else if (args && typeof args === 'object' && typeof args[key] === 'string' && args[key] !== '') {
        return args[key]
      }
      return rawObj && typeof rawObj[key] === 'string' && rawObj[key] !== '' ? rawObj[key] : undefined
    }
    function resultTextOf(node) {
      const parts = []
      if (Array.isArray(node.content)) {
        for (const item of node.content) {
          if (item && item.type === 'text' && typeof item.text === 'string') parts.push(item.text)
          else { try { parts.push(JSON.stringify(item, null, 2)) } catch { parts.push(String(item)) } }
        }
      }
      if (parts.length === 0 && node.error) parts.push(`${node.error.name}: ${node.error.code}`)
      return parts.reduce((text, part, i) => text + (i === 0 || text.endsWith('\n') ? '' : '\n') + part, '')
    }
    function mediaRowModel(toolName, block, cwd, home) {
      const done = 'kind' in block
      const stopped = done && typeof block.meta === 'object' && block.meta !== null && !Array.isArray(block.meta) && block.meta.stopped === true
      const state = !done ? (block.phase === 'preparing' ? 'preparing' : 'running')
        : block.error?.code === 'interrupted' ? 'stopped' : (block.isError || stopped ? 'error' : 'ok')
      const { raw: argsRaw, obj: rawObj } = parseRawArgs(block)
      const picked = completeArgString(block, rawObj, 'file_path') ?? completeArgString(block, rawObj, 'path')
      const argPath = picked !== undefined ? firstLine(picked) : undefined
      const metaPath = done && block.meta && typeof block.meta === 'object' && !Array.isArray(block.meta) && typeof block.meta.path === 'string' && isAbsoluteWorkspacePath(block.meta.path) ? block.meta.path : undefined
      const output = done ? (resultTextOf(block) || null) : null
      // Plugin read tools do not write block.meta.path: recover the resolved absolute path from
      // the [dsh-multimodal-support:media-tool] JSON marker first, then the <path> envelope tag.
      const env = output !== null ? parseMediaEnvelope(output) : {}
      const markerAbs = env.markerPath !== undefined && isAbsoluteWorkspacePath(env.markerPath) ? env.markerPath : undefined
      const tagAbs = env.tagPath !== undefined && isAbsoluteWorkspacePath(env.tagPath) ? env.tagPath : undefined
      const resultAbs = markerAbs ?? tagAbs ?? metaPath
      const usableArg = argPath !== undefined && (isAbsoluteWorkspacePath(argPath) || (done && !block.isError && block.parentCallId === undefined))
      const filePath = resultAbs ?? (argPath === undefined ? undefined : (usableArg ? argPath : undefined))
      const summary = argPath !== undefined ? abbreviateHomePath(relativizeToCwd(argPath, cwd), home)
        : (typeof argsRaw === 'string' && argsRaw !== '' && rawObj === undefined ? abbreviateHomePath(relativizeToCwd(firstLine(argsRaw), cwd), home) : '')
      const errorSummary = state === 'error' && output !== null ? firstLine(output) : null
      const mediaAbs = resultAbs ?? (argPath !== undefined && isAbsoluteWorkspacePath(argPath) ? argPath : undefined)
      const mediaKind = env.markerKind ?? env.tagKind ?? (mediaAbs !== undefined ? kindFromExtension(mediaAbs) : undefined)
      const media = state === 'ok' && mediaAbs !== undefined && mediaKind !== undefined
        ? { kind: mediaKind, path: mediaAbs, bytes: env.bytes, name: env.name || fileNameOf(mediaAbs), mime: env.mime }
        : undefined
      return { state, summary, filePath, output, errorSummary, media, titleKey: MEDIA_TOOL_TITLE_KEYS[toolName] || 'titleReadMedia' }
    }
    function MediaToolRow(props) {
      const { toolName, block, cwd, home, openFile, useDisclosure, inspect } = props
      const t = typeof props.t === 'function' ? props.t : key => TOOLVIEW_EN[key] ?? key
      const tStatus = typeof props.tStatus === 'function' ? props.tStatus : t
      const disclosure = useDisclosure()
      const expanded = disclosure.expanded
      const toggleExpand = disclosure.toggle
      const model = mediaRowModel(toolName, block, cwd, home)
      const settledWithCue = model.state === 'error' || model.state === 'stopped'
      const canOpen = model.filePath !== undefined && typeof openFile === 'function' && !settledWithCue
      const normalSummary = model.summary
      const summaryText = (model.state === 'error' ? (model.errorSummary ?? normalSummary) : null) ?? normalSummary
      // Single-file read row: path link is the only args interaction (bodyRaw = null).
      const expandable = model.state !== 'preparing' && model.output !== null
      const open = expanded && expandable
      const running = model.state === 'running' || model.state === 'preparing'
      const statusText = model.state === 'preparing' ? tStatus('row.preparing')
        : model.state === 'running' ? tStatus('row.running')
        : model.state === 'error' ? tStatus('row.failed')
        : model.state === 'stopped' ? tStatus('row.stopped') : null
      let fileContextMenuProps
      if (model.filePath !== undefined && typeof props.useContextMenu === 'function') {
        const bindings = props.useContextMenu()
        if (bindings && typeof bindings.getTriggerProps === 'function') {
          fileContextMenuProps = bindings.getTriggerProps(() => ({
            kind: 'file',
            value: { sessionId: props.sessionId, path: typeof props.resolveFilePath === 'function' ? props.resolveFilePath(model.filePath) : model.filePath },
          }))
        }
      }
      const summaryLinkKeyDown = event => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
        fileContextMenuProps?.onKeyDown?.(event)
      }
      const handleOpenClick = event => {
        event.stopPropagation()
        openFile(model.filePath)
      }
      const collapsedContent = summaryText !== '' ? h(React.Fragment, null,
        h('span', { className: 'mmtr-sep', 'data-shimmer-decoration': '', 'aria-hidden': true }),
        canOpen
          ? h('button', { type: 'button', className: 'mmtr-fileLink', ...fileContextMenuProps, onClick: handleOpenClick, onKeyDown: summaryLinkKeyDown }, h(TextShimmer, null, summaryText))
          : h('span', { className: 'mmtr-summary' + (model.state === 'error' ? ' mmtr-errorSummary' : model.state === 'stopped' ? ' mmtr-stoppedSummary' : '') }, h(TextShimmer, null, summaryText))) : null
      const expandedContent = open ? h('div', { className: 'mmtr-bodyWrap' },
        model.media !== undefined && bridgePrefsRef.current().mediaPreview !== false ? h(MediaToolPreview, { key: model.media.kind + ':' + model.media.path, media: model.media, openFile, resolveFilePath: props.resolveFilePath, t }) : null,
        model.output !== null ? h('div', { className: 'mmtr-ioCard' },
          h('div', { className: 'mmtr-ioSection' },
            h('span', { className: 'mmtr-ioLabel' }, tStatus('row.output')),
            h('span', { className: 'mmtr-ioText', ...(model.state === 'error' ? { 'data-error': true } : {}) }, model.output))) : null,
        inspect !== undefined ? h(InspectButton, { label: tStatus('row.inspect'), onClick: inspect }) : null) : undefined
      return h('div', { className: 'mmtr-root', 'data-inspect-scope': true, 'data-variant': 'read', 'data-tool': toolName, 'data-state': model.state },
        h('style', null, TOOLVIEW_CSS),
        statusText !== null ? h('span', { className: 'mmtr-visuallyHidden' }, statusText) : null,
        h(DisclosureRow, {
          rowClassName: 'mmtr-row', leadingClassName: 'mmtr-leading', titleClassName: 'mmtr-title',
          icon: h(IconBrowseOutlineRegular, { size: 14 }),
          title: t(model.titleKey),
          running, open, expandable, expandOnRowClick: true, keepContentWhenOpen: true,
          onToggle: toggleExpand, collapsedContent,
        }, expandedContent))
    }
    function registerMediaToolviews(ctx) {
      for (const key of MEDIA_TOOL_KEYS) {
        // 只认领本插件 6 个媒体工具 key；绝不覆盖 read_image/read 等内核键，也不声明子槽。
        if (!Object.prototype.hasOwnProperty.call(MEDIA_TOOL_TITLE_KEYS, key)) continue
        ctx.effect(() => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
          name: 'tool.call.toolview', key, locale: TOOLVIEW_NS,
          inject: () => ({ tStatus: ctx.locale.bind('conversation') }),
        }, MediaToolRow)), 'dsh-multimodal-support: ' + key + ' toolview')
      }
    }
    // -------------------------------------------------------------------------
    // Shared browser-side media engine (composer thumbnails + tool previews).
    // No vendor decoders; no global DOM access at module evaluation time. These
    // components/helpers apply globally in apply(), including subagent session views.
    // -------------------------------------------------------------------------
    const MEDIA_TOOL_MARKER = '[dsh-multimodal-support:media-tool]'
    const FILE_DRAG_TOKEN = 'application/x-dsh-file'
    const MAX_WAVEFORM_BYTES = 5 * 1024 * 1024
    const VIDEO_THUMB_SIZE = 64
    const WAVE_BUCKETS_SMALL = 28
    const WAVE_BUCKETS_WIDE = 48
    function defaultMediaFileUrl(absPath) {
      return '/api/file?path=' + encodeURIComponent(absPath)
    }
    // URL construction seam: future tokenized Range routes only need to replace
    // mediaFileUrl.builder (exposed as mod.mediaFileUrl.builder) with a new function.
    function mediaFileUrl(absPath) { return mediaFileUrl.builder(absPath) }
    mediaFileUrl.builder = defaultMediaFileUrl
    mediaFileUrl.reset = () => { mediaFileUrl.builder = defaultMediaFileUrl }

    function fileNameOf(p) {
      const norm = String(p || '').split('\\').join('/')
      return norm.slice(norm.lastIndexOf('/') + 1)
    }
    function extOf(name) {
      const base = fileNameOf(name)
      const dot = base.lastIndexOf('.')
      return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
    }
    function kindFromExtension(name) {
      const ext = extOf(name)
      if (ext === 'mp4' || ext === 'mov' || ext === 'avi' || ext === 'mkv' || ext === 'webm' || ext === 'm4v') return 'video'
      if (ext === 'mp3' || ext === 'wav' || ext === 'm4a' || ext === 'aac' || ext === 'ogg' || ext === 'flac') return 'audio'
      if (ext === 'pdf') return 'pdf'
      return undefined
    }
    function kindFromFile(file) {
      const mime = String(file && file.type || '').toLowerCase()
      if (mime.indexOf('video/') === 0) return 'video'
      if (mime.indexOf('audio/') === 0) return 'audio'
      if (mime === 'application/pdf') return 'pdf'
      return kindFromExtension(file && file.name)
    }
    function formatBytesFallback(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return ''
      if (bytes < 1024) return bytes + ' B'
      const units = ['KB', 'MB', 'GB', 'TB']
      let v = bytes / 1024, i = 0
      while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
      return (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) + ' ' + units[i]
    }
    function fileSizeLabel(bytes) {
      const s = typeof fileSizeText === 'function' && typeof bytes === 'number' ? fileSizeText(bytes) : ''
      return s || formatBytesFallback(bytes)
    }
    function parseMediaEnvelope(text) {
      const out = {}
      if (typeof text !== 'string' || text === '') return out
      const tagIdx = text.indexOf(MEDIA_TOOL_MARKER)
      if (tagIdx !== -1) {
        const b0 = text.indexOf('{', tagIdx + MEDIA_TOOL_MARKER.length)
        if (b0 !== -1) {
          let nl = text.indexOf('\n', b0)
          if (nl === -1) nl = text.length
          let cr = text.lastIndexOf('\r', nl)
          if (cr < b0) cr = nl
          try {
            const j = JSON.parse(text.slice(b0, cr))
            if (j && typeof j === 'object') {
              if (typeof j.path === 'string' && j.path !== '') out.markerPath = j.path
              if (j.kind === 'video' || j.kind === 'audio' || j.kind === 'pdf') out.markerKind = j.kind
              if (typeof j.name === 'string' && j.name !== '') out.name = j.name
              if (typeof j.bytes === 'number' && Number.isFinite(j.bytes)) out.bytes = j.bytes
            }
          } catch {}
        }
      }
      const ps = text.indexOf('<path>'), pe = text.indexOf('</path>')
      if (ps !== -1 && pe > ps + 6) out.tagPath = text.slice(ps + 6, pe).trim()
      const ts = text.indexOf('<type>'), te = text.indexOf('</type>')
      if (ts !== -1 && te > ts + 6) {
        const tv = text.slice(ts + 6, te)
        if (tv === 'video' || tv === 'audio' || tv === 'pdf') out.tagKind = tv
      }
      const rows = text.split('\n')
      for (const row of rows) {
        const m = /(\d+) bytes/.exec(row)
        if (m && row.indexOf(',') !== -1) {
          if (out.bytes === undefined) out.bytes = Number(m[1])
          const firstSpace = row.indexOf(' ')
          if (firstSpace > 0) out.mime = row.slice(0, firstSpace).trim()
          break
        }
      }
      return out
    }

    function createBoundedCache(limit) {
      const map = new Map()
      const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 64
      return {
        get(key) {
          if (!map.has(key)) return undefined
          const v = map.get(key)
          map.delete(key); map.set(key, v)
          return v
        },
        set(key, value) {
          if (map.has(key)) map.delete(key)
          map.set(key, value)
          while (map.size > cap) map.delete(map.keys().next().value)
        },
        delete(key) { return map.delete(key) },
        clear() { map.clear() },
        get size() { return map.size },
      }
    }
    const mediaThumbCache = createBoundedCache(64)
    const mediaWaveCache = createBoundedCache(32)
    function thumbCacheKey(file) {
      const f = file || {}
      return String(f.name || '') + ':' + String(f.size || 0) + ':' + String(f.lastModified || 0)
    }
    // Tracks object URLs created here so release is idempotent and removal/unmount
    // revokes every outstanding blob: URL immediately (never touches /api/file URLs).
    function makeObjectUrlTracker(URLApi) {
      const live = new Set()
      const api = URLApi || (typeof URL !== 'undefined' ? URL : undefined)
      return {
        create(file) {
          if (!api || typeof api.createObjectURL !== 'function') throw new Error('createObjectURL unavailable')
          const u = api.createObjectURL(file)
          live.add(u)
          return u
        },
        release(u) {
          if (u && live.delete(u) && typeof api.revokeObjectURL === 'function') {
            try { api.revokeObjectURL(u) } catch {}
          }
        },
        liveCount() { return live.size },
      }
    }
    function onEvt(target, name, fn) {
      if (target && typeof target.addEventListener === 'function') {
        target.addEventListener(name, fn)
        return () => { try { target.removeEventListener(name, fn) } catch {} }
      }
      if (target) {
        target['on' + name] = fn
        return () => { try { target['on' + name] = null } catch {} }
      }
      return () => {}
    }
    function drawCoverFrame(video, canvas, w, h) {
      const vw = Number(video.videoWidth) > 0 ? Number(video.videoWidth) : w
      const vh = Number(video.videoHeight) > 0 ? Number(video.videoHeight) : h
      const scale = Math.max(w / vw, h / vh)
      const sw = w / scale, sh = h / scale
      const sx = (vw - sw) / 2, sy = (vh - sh) / 2
      canvas.width = w; canvas.height = h
      const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null
      if (!ctx || typeof ctx.drawImage !== 'function') throw new Error('2d canvas context unavailable')
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h)
      return canvas.toDataURL('image/jpeg', 0.8)
    }
    // Extracts one cover-cropped frame via an offscreen <video preload=metadata muted playsInline>.
    // Always resolves (string data URL or null); never rejects. Cancelling revokes the blob URL now.
    function startVideoThumbJob(file, opts = {}) {
      const doc = opts.document !== undefined ? opts.document : (typeof document !== 'undefined' ? document : undefined)
      const size = opts.size || VIDEO_THUMB_SIZE
      let resolveDone
      const promise = new Promise(resolve => { resolveDone = resolve })
      let settled = false
      let cleanup = () => {}
      let timer = null
      const finish = value => {
        if (settled) return
        settled = true
        if (timer !== null) clearTimeout(timer)
        try { cleanup() } catch {}
        resolveDone(value)
      }
      const abort = () => finish(null)
      if (!doc || typeof doc.createElement !== 'function') { finish(null); return { promise, cancel: abort } }
      const tracker = opts.tracker || makeObjectUrlTracker(opts.URLApi)
      let blobUrl, video, canvas
      try {
        blobUrl = tracker.create(file)
        video = doc.createElement('video')
        canvas = doc.createElement('canvas')
      } catch {
        if (blobUrl) tracker.release(blobUrl)
        finish(null)
        return { promise, cancel: abort }
      }
      try {
        video.preload = 'metadata'; video.muted = true; video.playsInline = true
        if (typeof video.setAttribute === 'function') { video.setAttribute('muted', ''); video.setAttribute('playsinline', '') }
      } catch {}
      const off = []
      let seekArmed = false
      const drawNow = () => {
        if (settled) return
        try { finish(drawCoverFrame(video, canvas, size, size) || null) } catch { finish(null) }
      }
      off.push(onEvt(video, 'loadedmetadata', () => {
        if (settled) return
        const dur = Number(video.duration)
        const target = Number.isFinite(dur) && dur > 0 ? Math.min(1, dur * 0.1) : 0
        if (target > 0) {
          seekArmed = true
          try { video.currentTime = target } catch { drawNow() }
        }
      }))
      off.push(onEvt(video, 'loadeddata', () => { if (!seekArmed) drawNow() }))
      off.push(onEvt(video, 'canplay', () => { if (!seekArmed) drawNow() }))
      off.push(onEvt(video, 'seeked', drawNow))
      off.push(onEvt(video, 'error', () => finish(null)))
      cleanup = () => {
        for (const fn of off) fn()
        try { if (typeof video.pause === 'function') video.pause() } catch {}
        try { if (typeof video.removeAttribute === 'function') video.removeAttribute('src') } catch {}
        try { video.src = '' } catch {}
        try { if (typeof video.load === 'function') video.load() } catch {}
        if (blobUrl) tracker.release(blobUrl)
      }
      timer = setTimeout(() => finish(null), opts.timeoutMs || 4000)
      try { video.src = blobUrl } catch { finish(null) }
      return { promise, cancel: abort }
    }
    // Serializes concurrent video thumbnail decodes so selecting many videos never
    // spawns parallel hardware decoders. Cancelled queued jobs skip decoding.
    let videoThumbChain = Promise.resolve()
    function enqueueVideoThumb(file, opts) {
      let cancelled = false, innerCancel = null
      const run = videoThumbChain.then(() => {
        if (cancelled) return null
        const job = startVideoThumbJob(file, opts)
        innerCancel = job.cancel
        return job.promise
      })
      videoThumbChain = run.then(() => undefined, () => undefined)
      return { promise: run, cancel() { cancelled = true; if (innerCancel) innerCancel() } }
    }
    // Samples 9 evenly spaced midpoints from a /api/file <video> source for a 3x3 grid.
    // url is a network URL (not blob:), so cleanup never calls revokeObjectURL on it.
    function startVideoGridJob(url, opts = {}) {
      const doc = opts.document !== undefined ? opts.document : (typeof document !== 'undefined' ? document : undefined)
      const count = opts.count || 9
      const w = opts.width || 240, ht = opts.height || 135
      const onFrame = typeof opts.onFrame === 'function' ? opts.onFrame : () => {}
      let resolveDone
      const promise = new Promise(resolve => { resolveDone = resolve })
      let settled = false, idx = -1, gen = 0, lastDrawnGen = -1
      let times = [], canvas, video, timer = null, stepTimer = null
      const off = []
      const finish = ok => {
        if (settled) return
        settled = true
        if (timer !== null) clearTimeout(timer)
        if (stepTimer !== null) clearTimeout(stepTimer)
        for (const fn of off) { try { fn() } catch {} }
        if (video) {
          try { if (typeof video.pause === 'function') video.pause() } catch {}
          try { if (typeof video.removeAttribute === 'function') video.removeAttribute('src') } catch {}
          try { video.src = '' } catch {}
          try { if (typeof video.load === 'function') video.load() } catch {}
        }
        resolveDone(Boolean(ok))
      }
      if (!doc || typeof doc.createElement !== 'function') { finish(false); return { promise, cancel: () => finish(false) } }
      try { video = doc.createElement('video'); canvas = doc.createElement('canvas') } catch { finish(false); return { promise, cancel: () => finish(false) } }
      try { video.preload = 'metadata'; video.muted = true; video.playsInline = true } catch {}
      const advance = () => {
        if (settled) return
        idx += 1
        if (idx >= times.length) { finish(true); return }
        const myGen = ++gen
        if (stepTimer !== null) clearTimeout(stepTimer)
        stepTimer = setTimeout(() => { if (gen === myGen && !settled) advance() }, opts.seekTimeoutMs || 1500)
        try { video.currentTime = times[idx] } catch { if (gen === myGen) advance() }
      }
      off.push(onEvt(video, 'loadedmetadata', () => {
        if (settled) return
        const dur = Number(video.duration)
        times = Number.isFinite(dur) && dur > 0
          ? Array.from({ length: count }, (_, i) => dur * (i + 0.5) / count)
          : Array.from({ length: count }, (_, i) => (i + 0.5) * 0.5)
        advance()
      }))
      off.push(onEvt(video, 'seeked', () => {
        if (settled || idx < 0 || idx >= times.length) return
        if (lastDrawnGen !== gen) {
          lastDrawnGen = gen
          try {
            const dataUrl = drawCoverFrame(video, canvas, w, ht)
            try { onFrame({ index: idx, time: Number(video.currentTime) || times[idx], url: dataUrl }) } catch {}
          } catch {}
        }
        advance()
      }))
      off.push(onEvt(video, 'error', () => finish(false)))
      timer = setTimeout(() => finish(false), opts.timeoutMs || 20000)
      try { video.src = url } catch { finish(false) }
      return { promise, cancel: () => finish(false) }
    }

    // Bounded-stride peak extraction (<= 48 samples per bucket): O(buckets*48) CPU and
    // never materializes large intermediate arrays. Caller enforces <= 5 MiB input.
    function peaksFromDecodedAudio(buffer, buckets) {
      const nBuckets = buckets || WAVE_BUCKETS_SMALL
      if (!buffer || typeof buffer.getChannelData !== 'function') return undefined
      const ch0 = buffer.getChannelData(0)
      const n = ch0 && typeof ch0.length === 'number' ? ch0.length : 0
      if (n === 0) return undefined
      const out = []
      let peakMax = 0
      for (let b = 0; b < nBuckets; b++) {
        const s0 = Math.floor(n * b / nBuckets)
        const span = Math.max(1, Math.floor(n * (b + 1) / nBuckets) - s0)
        const samples = Math.min(span, 48)
        let peak = 0
        for (let k = 0; k < samples; k++) {
          const v = Math.abs(ch0[Math.min(n - 1, s0 + Math.floor(span * k / samples))] || 0)
          if (v > peak) peak = v
        }
        if (peak > peakMax) peakMax = peak
        out.push(peak)
      }
      if (!(peakMax > 0)) return out.map(() => 0.12)
      return out.map(v => Math.max(0.12, Math.min(1, v / peakMax)))
    }
    function decodeAudioBytesToPeaks(arrayBuffer, deps, buckets) {
      const AC = (deps && deps.AudioContext) || globalThis.AudioContext || globalThis.webkitAudioContext
      if (typeof AC !== 'function' || !arrayBuffer) return Promise.resolve(undefined)
      let ctx
      try { ctx = new AC() } catch { return Promise.resolve(undefined) }
      return Promise.resolve(ctx.decodeAudioData(arrayBuffer))
        .then(buf => peaksFromDecodedAudio(buf, buckets), () => undefined)
        .then(peaks => Promise.resolve(ctx.close ? ctx.close() : undefined).catch(() => undefined).then(() => peaks), () => undefined)
    }
    // NEVER decodes files above 5 MiB (a 40 MB MP3 expands to ~0.9 GB PCM).
    function computeComposerAudioPeaks(file, deps) {
      if (!file || typeof file.size !== 'number' || file.size > MAX_WAVEFORM_BYTES || typeof file.arrayBuffer !== 'function') return Promise.resolve(undefined)
      return Promise.resolve(file.arrayBuffer())
        .then(buf => decodeAudioBytesToPeaks(buf, deps, WAVE_BUCKETS_SMALL), () => undefined)
        .catch(() => undefined)
    }
    // Deterministic simplified amplitude bars used when a file is too large to decode
    // or decoding fails (and as an instant placeholder before decode finishes).
    function fallbackAudioPeaks(seed, buckets) {
      const n = buckets || WAVE_BUCKETS_SMALL
      const s = String(seed || 'audio')
      let h = 2166136261
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 }
      const out = []
      for (let i = 0; i < n; i++) {
        h = (Math.imul(h, 1664525) + 1013904223) >>> 0
        out.push(Math.round((0.25 + (h / 4294967296) * 0.65) * 1000) / 1000)
      }
      return out
    }
    function waveformSvg(peaks, opts = {}) {
      const vw = 120, vh = 36, n = peaks.length || 1
      const slot = vw / n
      return h('svg', {
        className: opts.className, viewBox: '0 0 ' + vw + ' ' + vh, width: opts.width || '100%', height: opts.height || '100%',
        preserveAspectRatio: 'none', role: 'img', 'aria-label': opts.label,
        'data-wave-bars': n, 'data-wave-mode': opts.mode || 'decoded',
      }, peaks.map((v, i) => {
        const barH = Math.max(2, Math.round(v * 15) * 2)
        return h('rect', {
          key: i, x: (i * slot + 1).toFixed(2), y: ((vh - barH) / 2).toFixed(2),
          width: Math.max(1, slot - 3).toFixed(2), height: barH, rx: 1, fill: 'currentColor', opacity: 0.85,
        })
      }))
    }

    // -------------------------------------------------------------------------
    // Task 1: composer attachment rail (priority -10 takes over the single slot).
    // Replicates official ComposerAttachments responsibilities and adds browser-side
    // video first-frame and audio waveform thumbnails on 64x64 cards. PDF intentionally
    // keeps the official 240x64 file icon card (no 6MB pdf.js vendor).
    // TODO(pdf-thumbnail): revisit pdf.js first-page rendering only if a tiny build exists.
    // -------------------------------------------------------------------------
    const ATT_CSS =
      '.mmatt-railOuter{min-width:0;padding:2px 10px 0;margin-bottom:-6px}' +
      '.mmatt-railRoot{position:relative;min-width:0}' +
      '.mmatt-rail{display:flex;align-items:stretch;gap:10px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}' +
      '.mmatt-rail::-webkit-scrollbar{display:none}' +
      '.mmatt-railItem{flex:none;height:64px}' +
      '.mmatt-arrow{position:absolute;top:50%;z-index:2;display:grid;place-items:center;width:24px;height:24px;padding:0;border:0;border-radius:999px;background:var(--dsw-specific-input-major);color:var(--dsw-alias-label-secondary);box-shadow:var(--dsw-elevation-panel);cursor:pointer;transform:translateY(-50%)}' +
      '.mmatt-arrowLeft{left:4px}.mmatt-arrowRight{right:4px}' +
      '.mmatt-item{position:relative;width:64px;height:64px}' +
      '.mmatt-thumb{position:relative;width:64px;height:64px;padding:0;overflow:hidden;border:0.5px solid var(--dsw-alias-border-l2-darkmode-thin);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-interactive-bg-hover);cursor:zoom-in;display:block;box-sizing:border-box}' +
      '.mmatt-thumbMedia{cursor:default}' +
      '.mmatt-thumbImg{display:block;width:100%;height:100%;object-fit:cover}' +
      '.mmatt-thumbPlaceholder{display:grid;place-items:center;width:100%;height:100%;color:var(--dsw-alias-label-tertiary);background:var(--dsw-alias-interactive-bg-hover)}' +
      '.mmatt-playBadge{position:absolute;left:4px;bottom:4px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-button-contrast-fill);color:var(--dsw-alias-label-primary-inverted);display:grid;place-items:center;pointer-events:none}' +
      '.mmatt-audioInner{display:flex;align-items:center;justify-content:center;width:100%;height:100%;padding:10px 4px 4px;box-sizing:border-box;color:var(--dsw-alias-brand-primary);position:relative}' +
      '.mmatt-audioIcon{position:absolute;top:4px;left:5px;color:var(--dsw-alias-label-tertiary)}' +
      '.mmatt-failedLayer{position:absolute;inset:0;z-index:2;display:grid;place-items:center;padding:0;border:0;border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-bg-mask,rgba(0,0,0,.24));cursor:pointer}' +
      '.mmatt-failGlyph{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-error-primary);box-shadow:var(--dsw-elevation-panel)}' +
      '.mmatt-refusalGlyph{cursor:default}' +
      '.mmatt-progressTrack{position:absolute;right:8px;bottom:6px;left:8px;z-index:3;overflow:hidden;height:2px;border-radius:1px;background:var(--dsw-specific-file-upload-track);pointer-events:none}' +
      '.mmatt-progressBar{display:block;width:35%;height:100%;border-radius:inherit;background:var(--dsw-alias-brand-primary);animation:mmatt-progress 1.2s ease-in-out infinite alternate}' +
      '.mmatt-progressBar[style]{animation:none}' +
      '@keyframes mmatt-progress{from{transform:translateX(-70%)}to{transform:translateX(220%)}}' +
      '.mmatt-remove{position:absolute;top:4px;right:4px;z-index:4;display:grid;place-items:center;width:18px;height:18px;padding:0;border:none;border-radius:50%;background:var(--dsw-alias-button-contrast-fill);color:var(--dsw-alias-label-primary-inverted);cursor:pointer;opacity:.85;transition:opacity .2s ease-in-out}' +
      '.mmatt-item:hover .mmatt-remove,.mmatt-remove:focus-visible{opacity:1}' +
      '.mmatt-fileCard{position:relative;display:inline-flex;align-items:center;gap:10px;width:240px;height:64px;padding:0 12px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-input-major,transparent);box-sizing:border-box;text-align:left}' +
      '.mmatt-fileFailed{border-color:var(--dsw-alias-state-error-primary)}' +
      '.mmatt-fileIcon{display:inline-flex;flex:none;align-items:center;justify-content:center;width:28px;height:28px;color:var(--dsw-alias-label-tertiary)}' +
      '.mmatt-spinner{display:block;width:20px;height:20px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:mmatt-spin .8s linear infinite}' +
      '@keyframes mmatt-spin{to{transform:rotate(360deg)}}' +
      '.mmatt-fileBody{display:flex;flex:1;flex-direction:column;min-width:0;padding:8px 0}' +
      '.mmatt-fileRetry{padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}' +
      '.mmatt-fileName{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500;line-height:20px;padding-right:16px}' +
      '.mmatt-fileMeta{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:16px}' +
      '.mmatt-fileMetaFailed{color:var(--dsw-alias-state-error-primary)}' +
      '.mmatt-fileRemove{position:absolute;top:6px;right:6px;z-index:4;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border:none;border-radius:50%;background:var(--dsw-alias-button-contrast-fill);color:var(--dsw-alias-label-primary-inverted);cursor:pointer;opacity:.85}' +
      '.mmatt-fileCard:hover .mmatt-fileRemove,.mmatt-fileRemove:focus-visible{opacity:1}' +
      '.mmatt-mask{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;pointer-events:none;background-color:var(--dsw-alias-bg-mask-drop);backdrop-filter:blur(10px)}' +
      '.mmatt-dropWrap{display:flex;flex-direction:column;align-items:center;padding:0 40px;color:var(--dsw-alias-label-primary);text-align:center}' +
      '.mmatt-dropTitle{margin-top:12px;font:var(--dsw-font-l-20)}' +
      '.mmatt-dropDesc{margin-top:10px;font-size:13px;color:var(--dsw-alias-label-tertiary);white-space:pre-wrap}'

    function closeIconNode() { return IconCloseFillRegular ? h(IconCloseFillRegular, { size: 12 }) : h('span', null, '\u00d7') }
    function refreshIconNode() { return IconRefreshOutlineRegular ? h(IconRefreshOutlineRegular, { size: 16 }) : h('span', null, '\u21bb') }
    function warnIconNode() { return IconWarningOutlineRegular ? h(IconWarningOutlineRegular, { size: 16 }) : h('span', null, '!') }
    function playIconNode() {
      return h('svg', { width: 9, height: 9, viewBox: '0 0 10 10', 'aria-hidden': true }, h('path', { d: 'M2 1.5L8.5 5L2 8.5Z', fill: 'currentColor' }))
    }
    function mediaNoteIcon() {
      return h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M6 11.5V3.8l6-1.3v7.7M6 11.5a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0Zm6-1.3a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0Z', stroke: 'currentColor', strokeWidth: 1.3 }))
    }
    function fileGlyphNode(name) {
      if (FileTypeIcon) return h(FileTypeIcon, { path: name })
      return h('svg', { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M6 3h8l4 4v14H6z', stroke: 'currentColor', strokeWidth: 1.4 }))
    }
    function wrapTooltip(label, child, openOnClick) {
      if (!Tooltip) return child
      return h(Tooltip, Object.assign({ label, side: 'top', delayMs: 300, portal: true }, openOnClick ? { openOnClick: true } : {}), child)
    }
    function uploadStateOf(upload) {
      return upload === undefined || upload.status === 'uploading' ? 'uploading' : upload.status === 'ready' ? 'ready' : 'error'
    }
    function uploadProgressOf(upload) {
      return upload && upload.status === 'uploading' && typeof upload.total === 'number' && upload.total > 0
        ? Math.min(1, Math.max(0, upload.loaded / upload.total)) : undefined
    }

    // Official 240x64 FileCard replica (uploading spinner/progress, error retry body, remove).
    function MmFileCard(props) {
      const { name, bytes, state, progress, labels, onRemove, onRetry } = props
      const rawExt = typeof fileExtension === 'function' ? fileExtension(name) : extOf(name)
      const extension = String(rawExt || '').toUpperCase().slice(0, 8)
      const sizeText = fileSizeLabel(bytes)
      const meta = state === 'uploading' ? labels.uploading
        : state === 'error' ? labels.failed : [extension, sizeText].filter(p => p !== '').join(' ')
      const retryable = state === 'error'
      return h('div', { className: 'mmatt-fileCard' + (retryable ? ' mmatt-fileFailed' : ''), title: name, 'data-mm-file-card': '1', 'data-state': state },
        h('span', { className: 'mmatt-fileIcon', 'aria-hidden': true },
          state === 'uploading' ? h('span', { className: 'mmatt-spinner' }) : fileGlyphNode(name)),
        retryable
          ? h('button', { type: 'button', className: 'mmatt-fileBody mmatt-fileRetry', 'aria-label': labels.retry, onClick: onRetry },
            h('span', { className: 'mmatt-fileName' }, name),
            h('span', { className: 'mmatt-fileMeta mmatt-fileMetaFailed' }, meta))
          : h('span', { className: 'mmatt-fileBody', 'aria-label': labels.label },
            h('span', { className: 'mmatt-fileName' }, name),
            h('span', { className: 'mmatt-fileMeta' }, meta)),
        h('button', { type: 'button', className: 'mmatt-fileRemove', 'aria-label': labels.remove, onClick: onRemove }, closeIconNode()),
        state === 'uploading' ? h('span', { className: 'mmatt-progressTrack', 'aria-hidden': true },
          h('span', { className: 'mmatt-progressBar', style: progress !== undefined ? { width: (progress * 100) + '%' } : undefined })) : null,
      )
    }

    // Shared 64px-card overlays: refusal Tooltip (no retry), retryable failure, upload
    // progress track, and remove button. Removal always calls onRemoveAttachment(id).
    function thumbOverlayNodes(opts) {
      const { upload, id, name, t, uploadFailureText, onRemove, onRetry, removeLabel } = opts
      const out = []
      const refusal = upload && upload.status === 'error' && upload.reason !== undefined
        ? (typeof uploadFailureText === 'function' ? uploadFailureText(upload.reason) : String(upload.reason)) : undefined
      if (refusal !== undefined) {
        out.push(wrapTooltip(refusal, h('button', {
          key: 'refusal', type: 'button', className: 'mmatt-failedLayer', 'aria-label': refusal,
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation() },
        }, h('span', { className: 'mmatt-failGlyph', 'aria-hidden': true }, warnIconNode())), true))
      } else if (upload && upload.status === 'error') {
        out.push(wrapTooltip(t('file.uploadFailed'), h('button', {
          key: 'retry', type: 'button', className: 'mmatt-failedLayer', 'aria-label': t('file.retry', { name }),
          onClick: () => onRetry(id),
        }, h('span', { className: 'mmatt-failGlyph', 'aria-hidden': true }, refreshIconNode()))))
      }
      if (upload && upload.status === 'uploading') {
        const pct = uploadProgressOf(upload)
        out.push(h('span', { key: 'prog', className: 'mmatt-progressTrack', 'aria-hidden': true },
          h('span', { className: 'mmatt-progressBar', style: pct !== undefined ? { width: (pct * 100) + '%' } : undefined })))
      }
      out.push(h('button', { key: 'rm', type: 'button', className: 'mmatt-remove', 'aria-label': removeLabel, onClick: () => onRemove(id) }, closeIconNode()))
      return out
    }

    function MediaComposerCard(props) {
      const { attachment, upload, t, uploadFailureText, onRemove, onRetry, onOpenPreview } = props
      const file = attachment.file || {}
      const isImage = attachment.kind === 'image'
      const mediaKind = isImage ? 'image' : kindFromFile(file)
      const cacheKey = thumbCacheKey(file)
      const [videoThumb, setVideoThumb] = React.useState(() => mediaKind === 'video' ? mediaThumbCache.get(cacheKey) : undefined)
      const [videoFailed, setVideoFailed] = React.useState(false)
      const [audioPeaks, setAudioPeaks] = React.useState(() => mediaKind === 'audio' ? mediaWaveCache.get(cacheKey) : undefined)
      const useFx = React.useEffect || (() => {})
      useFx(() => {
        if (mediaKind !== 'video') return undefined
        setVideoFailed(false)
        const cached = mediaThumbCache.get(cacheKey)
        if (cached) { setVideoThumb(cached); return undefined }
        let active = true
        const job = enqueueVideoThumb(file, {})
        job.promise.then(dataUrl => {
          if (!active) return
          if (dataUrl) { mediaThumbCache.set(cacheKey, dataUrl); setVideoThumb(dataUrl) }
          else setVideoFailed(true)
        })
        return () => { active = false; job.cancel() }
      }, [cacheKey, mediaKind])
      useFx(() => {
        if (mediaKind !== 'audio' || audioPeaks) return undefined
        let active = true
        computeComposerAudioPeaks(file).then(peaks => {
          if (!active || !peaks) return
          mediaWaveCache.set(cacheKey, peaks)
          setAudioPeaks(peaks)
        })
        return () => { active = false }
      }, [cacheKey, mediaKind])
      const name = file.name || t('file.label')
      if (isImage) {
        const refusal = upload && upload.status === 'error' && upload.reason !== undefined && typeof uploadFailureText === 'function'
          ? uploadFailureText(upload.reason) : undefined
        const thumbInner = h('img', { src: attachment.previewUrl, alt: refusal !== undefined || (upload && upload.status === 'error') ? '' : name })
        let thumbNode
        if (refusal !== undefined) {
          thumbNode = wrapTooltip(refusal, h('button', { type: 'button', className: 'mmatt-thumb', style: { borderColor: 'var(--dsw-alias-state-error-primary)' }, 'aria-label': refusal, 'data-image-state': 'refused' }, thumbInner), true)
        } else if (upload && upload.status === 'error') {
          thumbNode = wrapTooltip(t('file.uploadFailed'), h('button', { type: 'button', className: 'mmatt-thumb', style: { borderColor: 'var(--dsw-alias-state-error-primary)' }, 'aria-label': t('file.retry', { name }), 'data-image-state': 'error', onClick: () => onRetry(attachment.id) }, thumbInner))
        } else {
          thumbNode = h('button', { type: 'button', className: 'mmatt-thumb', title: t('image.openOriginal'), 'aria-busy': upload && upload.status === 'uploading' ? true : undefined, 'data-image-state': 'ready', onClick: () => onOpenPreview(attachment) }, thumbInner)
        }
        return h('div', { className: 'mmatt-item', 'data-mm-media': 'image' },
          thumbNode,
          thumbOverlayNodes({ upload, id: attachment.id, name, t, uploadFailureText, onRemove, onRetry, removeLabel: t('image.remove', { name }) }).filter(n => n.key !== 'retry' && n.key !== 'refusal'))
      }
      const labels = {
        label: t('file.pending'), remove: t('file.remove', { name }), uploading: t('file.uploading'),
        failed: t('file.uploadFailed'), retry: t('file.retry', { name }),
      }
      if (mediaKind === 'video') {
        if (videoFailed) return h('div', { 'data-mm-media': 'video-fallback' }, h(MmFileCard, {
          name, bytes: file.size, state: uploadStateOf(upload), progress: uploadProgressOf(upload), labels, onRemove: () => onRemove(attachment.id), onRetry: () => onRetry(attachment.id),
        }))
        return h('div', { className: 'mmatt-item', 'data-mm-media': 'video', 'data-thumb-ready': videoThumb ? '1' : '0' },
          h('div', { className: 'mmatt-thumb mmatt-thumbMedia' },
            videoThumb
              ? h('img', { className: 'mmatt-thumbImg', src: videoThumb, alt: name })
              : h('div', { className: 'mmatt-thumbPlaceholder' }, upload && upload.status === 'uploading' ? h('span', { className: 'mmatt-spinner' }) : fileGlyphNode(name)),
            h('span', { className: 'mmatt-playBadge', 'aria-hidden': true }, playIconNode())),
          ...thumbOverlayNodes({ upload, id: attachment.id, name, t, uploadFailureText, onRemove, onRetry, removeLabel: t('file.remove', { name }) }))
      }
      if (mediaKind === 'audio') {
        const peaks = audioPeaks || fallbackAudioPeaks(cacheKey, WAVE_BUCKETS_SMALL)
        return h('div', { className: 'mmatt-item', 'data-mm-media': 'audio' },
          h('div', { className: 'mmatt-thumb mmatt-thumbMedia' },
            h('div', { className: 'mmatt-audioInner' },
              h('span', { className: 'mmatt-audioIcon', 'aria-hidden': true }, mediaNoteIcon()),
              waveformSvg(peaks, { height: 34, label: name, mode: audioPeaks ? 'decoded' : 'simplified' }))),
          ...thumbOverlayNodes({ upload, id: attachment.id, name, t, uploadFailureText, onRemove, onRetry, removeLabel: t('file.remove', { name }) }))
      }
      if (mediaKind === 'pdf') {
        return h(PdfComposerCard, {
          file, name, upload, t, uploadFailureText, attachmentId: attachment.id,
          labels, onRemove: id => onRemove(id), onRetry: () => onRetry(attachment.id),
        })
      }
      // Other non-image/non-audio-video files: official file card.
      return h(MmFileCard, {
        key: 'filecard', name, bytes: file.size, state: uploadStateOf(upload), progress: uploadProgressOf(upload), labels,
        onRemove: () => onRemove(attachment.id), onRetry: () => onRetry(attachment.id),
        'data-media-kind': mediaKind || 'file',
      })
    }

    // Horizontal scrollbar-less rail with edge paging arrows, wheel pan, ResizeObserver,
    // and scroll-to-end when new items are appended (mirrors official AttachmentRail).
    function ComposerAttachmentRail(props) {
      const { items, labels, renderItem } = props
      const railRef = React.useRef(null)
      const countRef = React.useRef(null)
      const [edges, setEdges] = React.useState({ left: false, right: false })
      const updateEdges = () => {
        const el = railRef.current
        if (!el) return
        const left = el.scrollLeft > 1
        const right = el.scrollLeft < el.scrollWidth - el.clientWidth - 1
        setEdges(prev => prev.left === left && prev.right === right ? prev : { left, right })
      }
      const useLayoutFx = React.useLayoutEffect || React.useEffect || (() => {})
      const useFx = React.useEffect || (() => {})
      useLayoutFx(() => {
        const grew = countRef.current !== null && items.length > countRef.current
        countRef.current = items.length
        const el = railRef.current
        if (!el) return
        if (grew) el.scrollLeft = el.scrollWidth - el.clientWidth
        updateEdges()
      }, [items.length])
      useFx(() => {
        const el = railRef.current
        if (!el) return undefined
        let disconnect = () => {}
        if (typeof ResizeObserver !== 'undefined') {
          const observer = new ResizeObserver(updateEdges)
          observer.observe(el)
          disconnect = () => observer.disconnect()
        }
        const onWheel = event => {
          if (!event || event.deltaY === 0) return
          const modeConst = typeof WheelEvent !== 'undefined' ? WheelEvent : { DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 }
          const scale = event.deltaMode === modeConst.DOM_DELTA_LINE ? 16 : event.deltaMode === modeConst.DOM_DELTA_PAGE ? el.clientWidth : 1
          if (event.preventDefault) event.preventDefault()
          if (typeof el.scrollBy === 'function') el.scrollBy({
            left: event.deltaX !== 0 ? event.deltaX * scale : Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY) * scale, 60),
            behavior: 'auto',
          })
        }
        el.addEventListener('wheel', onWheel, { passive: false })
        return () => { disconnect(); el.removeEventListener('wheel', onWheel) }
      }, [])
      const page = dir => {
        const el = railRef.current
        if (!el || typeof el.scrollBy !== 'function') return
        el.scrollBy({ left: dir * Math.max(el.clientWidth - 64, 200), behavior: 'smooth' })
      }
      return h('div', { className: 'mmatt-railRoot' },
        edges.left ? h('button', { type: 'button', className: 'mmatt-arrow mmatt-arrowLeft', 'aria-label': labels.scrollLeft, onClick: () => page(-1) },
          IconChevronLeftOutlineRegular ? h(IconChevronLeftOutlineRegular, null) : h('span', null, '\u2039')) : null,
        h('div', { ref: railRef, className: 'mmatt-rail', role: 'group', 'aria-label': labels.group, onScroll: updateEdges },
          items.map(item => h('div', { key: item.id, className: 'mmatt-railItem' }, renderItem(item)))),
        edges.right ? h('button', { type: 'button', className: 'mmatt-arrow mmatt-arrowRight', 'aria-label': labels.scrollRight, onClick: () => page(1) },
          IconChevronRightOutlineRegular ? h(IconChevronRightOutlineRegular, null) : h('span', null, '\u203a')) : null,
      )
    }

    function MediaDropOverlay(props) {
      const { disabled, labels, Portal } = props
      const body = h('div', { className: 'mmatt-mask', role: 'status', 'data-drop-overlay': disabled ? 'blocked' : 'active' },
        h('div', { className: 'mmatt-dropWrap' },
          h('svg', { width: 64, height: 56, viewBox: '0 0 64 56', fill: 'none', 'aria-hidden': true },
            h('rect', { x: 8, y: 22, width: 48, height: 26, rx: 6, stroke: disabled ? 'var(--dsw-alias-label-tertiary)' : 'var(--dsw-alias-brand-primary)', strokeWidth: 2 }),
            h('path', { d: 'M32 6v24M22 16l10-10 10 10', stroke: disabled ? 'var(--dsw-alias-label-tertiary)' : 'var(--dsw-alias-brand-primary)', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' })),
          h('div', { className: 'mmatt-dropTitle' }, labels.title),
          !disabled && labels.desc !== undefined ? h('div', { className: 'mmatt-dropDesc' }, labels.desc) : null))
      return Portal ? h(Portal, null, body) : h(React.Fragment || 'div', null, body)
    }

    function droppedDirectoriesOf(dataTransfer, files) {
      const dirs = new Set()
      const items = dataTransfer && dataTransfer.items ? dataTransfer.items : []
      let fileIndex = 0
      for (const item of items) {
        if (!item || item.kind !== 'file') continue
        const file = files[fileIndex++]
        if (typeof item.webkitGetAsEntry !== 'function') continue
        let entry
        try { entry = item.webkitGetAsEntry() } catch { continue }
        if (entry && entry.isDirectory === true && file !== undefined) dirs.add(file)
      }
      return dirs
    }
    function installMediaDropEvents(canAcceptDrop, onAddFiles, dragDepth, setDragActive, readFileDrag) {
      if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return () => {}
      const fileTransfer = event => {
        const dt = event.dataTransfer
        if (!dt || !dt.types || (!dt.types.includes('Files') && !dt.types.includes(FILE_DRAG_TOKEN))) return null
        if (dt.types.includes(FILE_DRAG_TOKEN) && !(event.target && typeof event.target.closest === 'function' && event.target.closest('[data-composer-card]') !== null)) return null
        return dt
      }
      const reset = () => { dragDepth.current = 0; setDragActive(false) }
      const guardModal = (event, dt) => {
        if (document.querySelector('[role="dialog"][aria-modal="true"]') === null) return false
        reset()
        if (event.type === 'dragover' && !event.defaultPrevented) dt.dropEffect = 'none'
        event.preventDefault()
        return true
      }
      const onDragEnter = event => {
        const dt = fileTransfer(event)
        if (!dt || guardModal(event, dt)) return
        event.preventDefault()
        dragDepth.current += 1
        if (!dt.types.includes(FILE_DRAG_TOKEN)) setDragActive(true)
      }
      const onDragOver = event => {
        const dt = fileTransfer(event)
        if (!dt || guardModal(event, dt)) return
        event.preventDefault()
        dt.dropEffect = canAcceptDrop ? 'copy' : 'none'
      }
      const onDragLeave = event => {
        const dt = fileTransfer(event)
        if (!dt || guardModal(event, dt)) return
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDragActive(false)
        const w = typeof window !== 'undefined' ? window : { innerWidth: 1024, innerHeight: 768 }
        const leftViewport = event.clientX <= 0 || event.clientY <= 0 || event.clientX >= w.innerWidth || event.clientY >= w.innerHeight
        if ((event.target === document.documentElement || event.target === document.body) && leftViewport) reset()
      }
      const onDrop = event => {
        const dt = fileTransfer(event)
        if (!dt || guardModal(event, dt)) return
        event.preventDefault()
        if (event.stopPropagation) event.stopPropagation()
        if (event.stopImmediatePropagation) event.stopImmediatePropagation()
        reset()
        if (canAcceptDrop && typeof onAddFiles === 'function') {
          const image = dt.types.includes(FILE_DRAG_TOKEN) && typeof readFileDrag === 'function' ? readFileDrag(dt) : undefined
          const files = image === undefined ? Array.from(dt.files || []) : [image]
          if (files.length > 0) onAddFiles(files, droppedDirectoriesOf(dt, files))
        }
      }
      document.addEventListener('dragenter', onDragEnter)
      document.addEventListener('dragover', onDragOver)
      document.addEventListener('dragleave', onDragLeave)
      document.addEventListener('drop', onDrop, true)
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('dragend', reset)
      return () => {
        document.removeEventListener('dragenter', onDragEnter)
        document.removeEventListener('dragover', onDragOver)
        document.removeEventListener('dragleave', onDragLeave)
        document.removeEventListener('drop', onDrop, true)
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('dragend', reset)
      }
    }

    const CONV_FALLBACK = {
      'image.preview': 'Original image preview', 'image.closePreview': 'Close original image preview',
      'image.openOriginal': 'View original', 'image.original': 'Original image', 'image.remove': 'Remove image {name}',
      'file.label': 'File', 'file.pending': 'Pending file', 'file.remove': 'Remove file {name}',
      'file.uploading': 'Uploading…', 'file.uploadFailed': 'Upload failed; click to retry', 'file.retry': 'Retry uploading {name}',
      'attachment.pending': 'Pending attachments', 'attachment.scrollLeft': 'Scroll attachments left', 'attachment.scrollRight': 'Scroll attachments right',
      'attachment.dropTitle': 'Drag files or images here to add them', 'attachment.dropBlocked': 'Files and images cannot be added right now',
      'attachment.dropDesc': 'Up to {count} files, {size} each',
      'attachment.inlineOnSend': 'Inlined when the message is sent',
    }
    // Our own keys are absent from the host's conversation dictionary, so pick the
    // badge language by probing a host key the host always localizes.
    function convPrefersEnglish(rawT) {
      try {
        if (typeof rawT !== 'function') return false
        const probe = rawT('attachment.pending')
        return typeof probe === 'string' && probe !== '' && probe !== 'attachment.pending' && !/[\u4e00-\u9fff]/.test(probe)
      } catch { return false }
    }
    function makeConvT(rawT) {
      return (key, params) => {
        let val
        try { if (typeof rawT === 'function') val = rawT(key, params) } catch {}
        if (typeof val !== 'string' || val === '' || val === key) {
          val = CONV_FALLBACK[key] || key
          if (params && typeof params === 'object') {
            val = val.replace(/\{([a-zA-Z]+)\}/g, (whole, k) => params[k] !== undefined ? String(params[k]) : whole)
          }
        }
        return val
      }
    }

    const INLINE_CARD_CSS = [
      '.mm-inlineRail{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0;padding:2px 4px}',
      '.mm-inlineCard{display:flex;align-items:center;gap:8px;max-width:100%;padding:6px 10px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}',
      '.mm-inlineThumb{width:36px;height:28px;object-fit:cover;border-radius:var(--dsw-radius-sm);flex:none;background:var(--dsw-alias-bg-module-platform)}',
      '.mm-inlineName{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.mm-inlineBadge{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
    ].join('')
    function ComposerMediaAttachments(props) {
      const attachments = Array.isArray(props.attachments) ? props.attachments : []
      const uploads = props.uploads || {}
      const canAcceptDrop = Boolean(props.canAcceptDrop)
      const onAddFiles = props.onAddFiles
      const onRemove = props.onRemoveAttachment
      const onRetry = props.onRetryFile
      const t = makeConvT(props.t)
      const inlineLabel = convPrefersEnglish(props.t) ? t('attachment.inlineOnSend') : '发送时随消息内联'
      const compressLabel = convPrefersEnglish(props.t) ? 'Compressing video…' : '正在压缩视频…'
      const [preview, setPreview] = React.useState(null)
      const [compressing, setCompressing] = React.useState([])
      const [dragActive, setDragActive] = React.useState(false)
      const dragDepth = React.useRef(0)
      const rootRef = React.useRef(null)
      const useFx = React.useEffect || (() => {})
      const inputDraft = typeof props.useInput === 'function' ? props.useInput(s => s && typeof s.draft === 'string' ? s.draft : '') : undefined
      const inputPhase = typeof props.useInput === 'function' ? props.useInput(s => s && s.phase ? s.phase : 'plain') : 'plain'
      const sessionCwd = typeof props.useSession === 'function' ? props.useSession(s => s && typeof s.cwd === 'string' ? s.cwd : undefined) : undefined
      const subViaSession = typeof props.useSession === 'function' ? props.useSession(s => Boolean(s && s.subagent)) : false
      const isSubSession = Boolean(props.isSubagent || props.subagent || subViaSession || (typeof props.isSubagentSession === 'function' && props.isSubagentSession(props.sessionId)))
      const draftText = props.draftText !== undefined ? String(props.draftText) : (inputDraft || '')
      const cwd = props.cwd !== undefined ? props.cwd : sessionCwd
      const draftTextRef = React.useRef(draftText)
      draftTextRef.current = draftText

      // Local visual cards for path-mention fallback (subagent cannot accept file uploads).
      const [inlineCards, setInlineCards] = React.useState([])
      const inlineCardsRef = React.useRef(inlineCards)
      inlineCardsRef.current = inlineCards
      const bridgeOptsRef = React.useRef({})
      const compressKeyOf = file => String(file && file.name || 'video') + ':' + String(file && file.size || 0) + ':' + String(file && file.lastModified || 0)
      bridgeOptsRef.current = {
        sessionId: props.sessionId, conversation: props.conversation, inputActions: props.inputActions,
        uploadImages: !isSubSession, isSub: isSubSession,
        onCompressStart: file => { const key = compressKeyOf(file); setCompressing(prev => prev.some(c => c.id === key) ? prev : [...prev, { id: key, name: String(file && file.name || 'video') }]) },
        onCompressEnd: file => { const key = compressKeyOf(file); setCompressing(prev => prev.filter(c => c.id !== key)) },
      }
      const pathAddedCbRef = React.useRef(null)
      if (!pathAddedCbRef.current) {
        pathAddedCbRef.current = items => {
          setInlineCards(prev => {
            const next = prev.slice()
            for (const it of items) {
              if (next.some(c => c.path === it.path)) continue
              let objectUrl
              try { if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') objectUrl = URL.createObjectURL(it.file) } catch {}
              const kind = bridgeKindForName(it.path) || (it.file && it.file.type && it.file.type.startsWith('video/') ? 'video' : (it.file && it.file.type && it.file.type.startsWith('image/') ? 'image' : 'file'))
              next.push({
                id: 'inl-' + it.path, name: (it.file && it.file.name) || fileNameOf(it.path), path: it.path, kind, objectUrl,
                thumbUrl: (kind === 'video' || kind === 'image') ? objectUrl : undefined,
              })
            }
            return next
          })
        }
      }
      const bridgeFilesRef = React.useRef(null)
      if (!bridgeFilesRef.current) {
        bridgeFilesRef.current = files => {
          const cur = bridgeOptsRef.current
          const bridge = createComposerFileBridge({
            sessionId: cur.sessionId, conversation: cur.conversation, inputActions: cur.inputActions,
            uploadImages: cur.uploadImages, getPreferPathMention: () => bridgeOptsRef.current.isSub,
            getDraft: () => draftTextRef.current, onPathMentionAdded: pathAddedCbRef.current,
            onCompressStart: cur.onCompressStart, onCompressEnd: cur.onCompressEnd,
          })
          return bridge(files)
        }
      }
      const dropBridgeFnRef = React.useRef(null)
      if (!dropBridgeFnRef.current) dropBridgeFnRef.current = files => { bridgeFilesRef.current(files); return true }
      const canBridgeFiles = Boolean(props.sessionId !== undefined && props.conversation && typeof props.conversation.createDrafts === 'function' && props.inputActions && typeof props.inputActions.addAttachments === 'function')

      useFx(() => installComposerAcceptWidening(rootRef.current, canBridgeFiles ? { bridge: bridgeFilesRef.current } : { sessionId: props.sessionId, conversation: props.conversation, inputActions: props.inputActions, uploadImages: !isSubSession }), [props.sessionId, props.conversation, props.inputActions, canBridgeFiles])
      const readFileDrag = typeof props.readFileDrag === 'function' ? props.readFileDrag : undefined
      useFx(() => {
        if (preview !== null && !attachments.some(a => a.id === preview.id)) setPreview(null)
      }, [attachments, preview])
      useFx(() => installMediaDropEvents(canAcceptDrop || canBridgeFiles, canBridgeFiles ? dropBridgeFnRef.current : onAddFiles, dragDepth, setDragActive, readFileDrag), [canAcceptDrop, canBridgeFiles, onAddFiles, readFileDrag])

      // Prune visual fallback cards once their path mentions leave the draft (e.g. after send).
      const hasDraftSource = props.draftText !== undefined || typeof inputDraft === 'string'
      useFx(() => {
        if (!hasDraftSource) return
        setInlineCards(prev => {
          if (!prev.length) return prev
          const keep = prev.filter(c => draftText.includes(c.path))
          if (keep.length === prev.length) return prev
          for (const c of prev) if (!keep.includes(c)) { try { if (c.objectUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) URL.revokeObjectURL(c.objectUrl) } catch {} }
          return keep
        })
      }, [draftText, hasDraftSource])
      useFx(() => () => {
        for (const c of inlineCardsRef.current || []) { try { if (c.objectUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) URL.revokeObjectURL(c.objectUrl) } catch {} }
      }, [])

      // Auto-recognize local media paths typed or pasted into composer text. Disabled in
      // subagent sessions and while fallback mention cards are live, so @"path" mentions
      // stay intact for the host autoScanUserPaths bridge instead of failing uploads.
      const hasInlineMentions = inlineCards.length > 0
      const pathInFlightRef = React.useRef(null)
      if (pathInFlightRef.current === null) pathInFlightRef.current = new Set()
      const pathFailedRef = React.useRef(null)
      if (pathFailedRef.current === null) pathFailedRef.current = new Set()
      const canAutoPath = Boolean(!isSubSession && !hasInlineMentions && props.sessionId && props.inputActions && props.conversation && props.conversation.createDrafts && inputPhase !== 'adjudicating' && inputPhase !== 'submitting' && inputPhase !== 'sending')
      const runAutoNow = immediate => runAutoPathConversion({
        text: draftTextRef.current, cwd, sessionId: props.sessionId,
        conversation: props.conversation, inputActions: props.inputActions,
        fetchImpl: props.fetchImpl, makeFile: props.makeFile,
        inFlight: pathInFlightRef.current, failed: pathFailedRef.current,
        immediate, isBusy: !canAutoPath,
        getLatestText: () => draftTextRef.current,
      })
      useFx(() => {
        if (!canAutoPath || !draftText) return undefined
        const timer = setTimeout(() => { runAutoNow(false).catch(() => {}) }, props.pathDebounceMs || 220)
        return () => clearTimeout(timer)
      }, [draftText, cwd, props.sessionId, canAutoPath, props.pathDebounceMs])
      useFx(() => {
        if (!canAutoPath || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
        const onPaste = () => { setTimeout(() => { runAutoNow(true).catch(() => {}) }, 0) }
        document.addEventListener('paste', onPaste)
        return () => document.removeEventListener('paste', onPaste)
      }, [canAutoPath, cwd, props.sessionId, props.pathDebounceMs])
      const Portal = typeof props.useDocumentPortal === 'function' ? props.useDocumentPortal() : null
      const closePreview = () => setPreview(null)
      const items = attachments.map(a => ({ id: a.id, attachment: a }))
      const renderItem = item => h(MediaComposerCard, {
        attachment: item.attachment, upload: uploads[item.attachment.id], t, uploadFailureText: props.uploadFailureText,
        onRemove: typeof onRemove === 'function' ? onRemove : () => {},
        onRetry: typeof onRetry === 'function' ? onRetry : () => {},
        onOpenPreview: setPreview,
      })
      let lightbox = null
      if (preview !== null) {
        const alt = preview.file && preview.file.name || t('image.original')
        const lbLabels = { dialog: t('image.preview'), close: t('image.closePreview') }
        lightbox = ImageLightbox
          ? h(ImageLightbox, { src: preview.previewUrl, alt, labels: lbLabels, onClose: closePreview })
          : h('div', { className: 'mmatt-lightboxFallback', role: 'dialog', 'aria-modal': true, onClick: closePreview }, h('img', { src: preview.previewUrl, alt }))
      }
      const effectiveDropOk = canAcceptDrop || canBridgeFiles
      return h('div', { ref: rootRef, className: 'mmatt-root', style: { display: 'contents' }, 'data-attachments-slot': 'media' },
        h('style', null, ATT_CSS + INLINE_CARD_CSS),
        dragActive ? h(MediaDropOverlay, {
          Portal, disabled: !effectiveDropOk,
          labels: effectiveDropOk
            ? { title: t('attachment.dropTitle'), desc: props.dropLimits !== undefined ? t('attachment.dropDesc', props.dropLimits) : undefined }
            : { title: t('attachment.dropBlocked') },
        }) : null,
        items.length > 0 ? h('div', { className: 'mmatt-railOuter' }, h(ComposerAttachmentRail, {
          items, labels: { group: t('attachment.pending'), scrollLeft: t('attachment.scrollLeft'), scrollRight: t('attachment.scrollRight') }, renderItem,
        })) : null,
        compressing.length > 0 ? h('div', { className: 'mm-inlineRail', 'data-compressing-rail': '1' },
          ...compressing.map(c => h('div', { key: c.id, className: 'mm-inlineCard', 'data-compressing-card': c.id },
            h('span', { className: 'mm-inlineName', title: c.name }, c.name),
            h('span', { className: 'mm-inlineBadge', 'data-compressing-badge': '1' }, compressLabel)))) : null,
        inlineCards.length > 0 ? h('div', { className: 'mm-inlineRail', 'data-inline-rail': '1' },
          ...inlineCards.map(c => h('div', { key: c.id, className: 'mm-inlineCard', 'data-inline-card': c.id },
            c.thumbUrl && c.kind === 'image' ? h('img', { className: 'mm-inlineThumb', src: c.thumbUrl, alt: c.name }) : null,
            c.thumbUrl && c.kind === 'video' ? h('video', { className: 'mm-inlineThumb', src: c.thumbUrl, muted: true, preload: 'metadata', 'data-inline-thumb-video': '1' }) : null,
            h('span', { className: 'mm-inlineName', title: c.name }, c.name),
            h('span', { className: 'mm-inlineBadge', 'data-inline-badge': '1' }, inlineLabel)
          ))) : null,
        lightbox,
      )
    }

    // -------------------------------------------------------------------------
    // Task 2: expanded tool-row media preview (preview always on, autoplay always off).
    // Any media element load/decode failure flips to the fallback card with a path link;
    // the caller also keeps the raw OUT card right below, so this can never white-screen.
    // -------------------------------------------------------------------------
    function MediaToolPreview(props) {
      const { media, openFile, t } = props
      const kind = media.kind
      const path = media.path
      const label = key => {
        try {
          const v = typeof t === 'function' ? t(key) : undefined
          if (typeof v === 'string' && v !== '' && v !== key) return v
        } catch {}
        return TOOLVIEW_EN[key] || key
      }
      // Re-reads mediaFileUrl.builder on every render so route overrides apply live.
      const url = mediaFileUrl(path)
      const [failed, setFailed] = React.useState(false)
      const [frames, setFrames] = React.useState([])
      const [peaks, setPeaks] = React.useState(null)
      const useFx = React.useEffect || (() => {})
      useFx(() => {
        setFailed(false); setFrames([]); setPeaks(null)
      }, [path, kind])
      useFx(() => {
        if (kind !== 'video') return undefined
        let active = true
        const collected = []
        const job = startVideoGridJob(url, {
          count: 9, width: 240, height: 135,
          onFrame: f => {
            if (!active) return
            collected.push(f)
            collected.sort((a, b) => a.index - b.index)
            setFrames(collected.slice())
          },
        })
        return () => { active = false; job.cancel() }
      }, [url, kind])
      useFx(() => {
        if (kind !== 'audio') return undefined
        // Static waveform only for known small files (<=5 MiB): never fetch multi-hundred-MB audio.
        if (typeof media.bytes !== 'number' || media.bytes <= 0 || media.bytes > MAX_WAVEFORM_BYTES || typeof fetch !== 'function') return undefined
        let active = true
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined
        fetch(url, controller ? { signal: controller.signal } : undefined)
          .then(res => { if (!res || res.ok === false) throw new Error('audio fetch failed'); return res.arrayBuffer() })
          .then(buf => decodeAudioBytesToPeaks(buf, undefined, WAVE_BUCKETS_WIDE))
          .then(p => { if (active && p) setPeaks(p) })
          .catch(() => {})
        return () => { active = false; if (controller) controller.abort() }
      }, [url, kind])
      const pdfThumb = usePdfFirstPage({
        enabled: kind === 'pdf',
        cacheKey: 'toolpdf:' + path + ':' + String(media.bytes || ''),
        targetWidth: 640,
        bytesLoader: async () => {
          const f = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined
          if (!f) throw new Error('fetch unavailable')
          const res = await f(url, { credentials: 'same-origin' })
          if (!res || res.ok === false) throw new Error('pdf fetch failed')
          return res.arrayBuffer()
        },
      })
      const openThisFile = e => {
        if (e && e.stopPropagation) e.stopPropagation()
        if (typeof openFile === 'function') openFile(path)
      }
      if (failed) {
        return h('div', { className: 'mmtv-fallback', 'data-media-preview': 'fallback', 'data-kind': kind },
          h('span', null, label('previewFailed')),
          h('button', { type: 'button', className: 'mmtr-fileLink', onClick: openThisFile }, media.name || fileNameOf(path)),
          media.bytes !== undefined ? h('span', { className: 'mmtv-meta' }, fileSizeLabel(media.bytes)) : null)
      }
      if (kind === 'video') {
        return h('div', { className: 'mmtv-wrap', 'data-media-preview': 'video' },
          frames.length > 0 ? h('div', { className: 'mmtv-grid', role: 'group', 'aria-label': label('frameStrip'), 'data-frame-count': frames.length },
            frames.map(f => h('img', { key: f.index, className: 'mmtv-cell', src: f.url, alt: (Math.round(f.time * 10) / 10) + 's' }))) : null,
          h('video', {
            className: 'mmtv-video', src: url, controls: true, muted: true, preload: 'metadata', playsInline: true,
            ref: el => { if (el) el.muted = true }, onError: () => setFailed(true),
          }))
      }
      if (kind === 'audio') {
        const shown = peaks || fallbackAudioPeaks(path + ':' + String(media.bytes || 0), WAVE_BUCKETS_WIDE)
        return h('div', { className: 'mmtv-wrap', 'data-media-preview': 'audio' },
          h('audio', { className: 'mmtv-audio', src: url, controls: true, preload: 'metadata', onError: () => setFailed(true) }),
          waveformSvg(shown, { className: 'mmtv-wave', label: label('audioWaveform'), mode: peaks ? 'decoded' : 'simplified' }))
      }
      // kind === 'pdf': metadata card + native right-sidebar viewer via openFile().
      const mimeText = media.mime || 'application/pdf'
      const sizeText = fileSizeLabel(media.bytes)
      return h('div', { className: 'mmtv-pdfWrap' },
        pdfThumb.dataUrl ? h('img', { className: 'mmpdf-pageImg', src: pdfThumb.dataUrl, alt: media.name || path, 'data-pdf-first-page': '1' }) : null,
        h('div', { className: 'mmtv-pdf', 'data-media-preview': 'pdf' },
          h('span', { className: 'mmatt-fileIcon', 'aria-hidden': true }, fileGlyphNode(media.name || path)),
          h('div', { className: 'mmtv-pdfBody' },
            h('span', { className: 'mmtv-name' }, media.name || fileNameOf(path)),
            h('span', { className: 'mmtv-meta' }, sizeText !== '' ? sizeText + ' · ' + mimeText : mimeText)),
          h('button', { type: 'button', className: 'mmtv-openBtn', onClick: openThisFile }, label('openInSidebar'))))
    }

    // -------------------------------------------------------------------------
    // Auto-recognize local media paths typed or pasted into the composer text and
    // turn them into real native draft attachment cards (createDrafts + addAttachments),
    // removing the path text ONLY after attachments were accepted. Failures, missing
    // files, non-media extensions and >50 MiB files keep the text untouched (the host
    // autoScanUserPaths bridge still inlines paths at send time).
    // -------------------------------------------------------------------------
    const AUTO_PATH_MAX_BYTES = 50 * 1024 * 1024
    const PATH_BOUNDARY_CHARS = ' \t\r\n"\'`,;()[]{}<>、，；。（）【】'
    function isPathBoundaryChar(ch) { return ch === undefined || ch === '' || PATH_BOUNDARY_CHARS.indexOf(ch) !== -1 }
    function bridgeKindForName(name) {
      const ext = extOf(name)
      if (ext === 'mp4' || ext === 'mov' || ext === 'avi') return 'video'
      if (ext === 'mp3' || ext === 'wav' || ext === 'm4a' || ext === 'aac') return 'audio'
      if (ext === 'pdf') return 'pdf'
      return undefined
    }
    function defaultMimeFor(kind, name) {
      const ext = extOf(name)
      if (kind === 'pdf') return 'application/pdf'
      if (kind === 'video') return ext === 'mov' ? 'video/quicktime' : ext === 'avi' ? 'video/x-msvideo' : 'video/mp4'
      if (ext === 'wav') return 'audio/wav'
      if (ext === 'm4a' || ext === 'aac') return 'audio/mp4'
      return 'audio/mpeg'
    }
    function resolveLocalPath(rawPath, cwd) {
      const p = String(rawPath || '').split('\\').join('/')
      if (p === '' || p.indexOf('://') !== -1) return undefined
      const driveAbs = p.length > 2 && p.charCodeAt(1) === 58 && p.charCodeAt(2) === 47
      if (p.charAt(0) === '/' || driveAbs) return p
      if (typeof cwd !== 'string' || cwd === '') return undefined
      const cParts = cwd.split('\\').join('/').split('/').filter(Boolean)
      const out = cParts.slice()
      for (const seg of p.split('/')) {
        if (seg === '' || seg === '.') continue
        if (seg === '..') { if (out.length > 0) out.pop(); continue }
        out.push(seg)
      }
      const prefix = cwd.startsWith('/') ? '/' : ''
      return prefix + out.join('/')
    }
    // Pure scanner: finds absolute, cwd-relative, quoted, @"..." mention and @path tokens whose
    // extension is a supported media type. Bounded=true means terminated by whitespace/punctuation
    // or a closing quote (typing trigger); paste/immediate also accepts end-of-text tokens.
    function scanMediaPathCandidates(text, cwd) {
      const src = String(text || '')
      const out = []
      let i = 0
      const pushCandidate = (start, end, pathText, bounded) => {
        const cleaned = pathText.trim()
        if (!cleaned || cleaned.indexOf('://') !== -1) return
        const kind = bridgeKindForName(cleaned)
        if (kind === undefined) return
        const absPath = resolveLocalPath(cleaned, cwd)
        if (!absPath) return
        out.push({ start, end, raw: src.slice(start, end), pathText: cleaned, absPath, name: fileNameOf(cleaned), kind, bounded: Boolean(bounded) })
      }
      while (i < src.length) {
        const ch = src[i]
        if (ch === '@' && src[i + 1] === '"') {
          const qEnd = src.indexOf('"', i + 2)
          if (qEnd !== -1) { pushCandidate(i, qEnd + 1, src.slice(i + 2, qEnd), true); i = qEnd + 1; continue }
          pushCandidate(i, src.length, src.slice(i + 2), false); i = src.length; break
        }
        if (ch === '"' || ch === "'") {
          if (i > 0 && !isPathBoundaryChar(src[i - 1])) { i++; continue }
          const qEnd = src.indexOf(ch, i + 1)
          if (qEnd !== -1) { pushCandidate(i, qEnd + 1, src.slice(i + 1, qEnd), true); i = qEnd + 1; continue }
          pushCandidate(i, src.length, src.slice(i + 1), false); i = src.length; break
        }
        if (ch === '@' && !isPathBoundaryChar(src[i + 1]) && src[i + 1] !== '"') {
          let e = i + 1
          while (e < src.length && !isPathBoundaryChar(src[e])) e++
          const inner = src.slice(i + 1, e)
          if (inner.startsWith('/') || inner.startsWith('./') || inner.startsWith('../') || inner.indexOf('/') !== -1 || inner.indexOf('\\') !== -1 || inner.length > 2 && inner[1] === ':') {
            pushCandidate(i, e, inner, e < src.length)
          }
          i = Math.max(e, i + 1); continue
        }
        if (!isPathBoundaryChar(ch)) {
          let e = i
          while (e < src.length && !isPathBoundaryChar(src[e])) e++
          let tok = src.slice(i, e)
          let end = e
          if (bridgeKindForName(tok) === undefined && tok.endsWith('.')) { tok = tok.slice(0, -1); end = e - 1 }
          pushCandidate(i, end, tok, e < src.length)
          i = Math.max(e, i + 1); continue
        }
        i++
      }
      // Remove overlapping spans defensively (keep earliest, longest non-overlap).
      const nonOverlap = []
      for (const c of out) {
        if (nonOverlap.some(p => c.start < p.end && p.start < c.end)) continue
        nonOverlap.push(c)
      }
      return nonOverlap
    }
    function removeConvertedSpans(text, spans) {
      const ordered = spans.slice().sort((a, b) => b.start - a.start)
      let out = String(text || '')
      for (const s of ordered) {
        let st = s.start, en = s.end
        if (out.slice(st, en) !== s.raw) {
          const alt = out.indexOf(s.raw)
          if (alt === -1) continue
          st = alt; en = alt + s.raw.length
        }
        let before = out.slice(0, st), after = out.slice(en)
        if (before.endsWith(' ') && after.startsWith(' ')) after = after.slice(1)
        else if (before === '' && after.startsWith(' ')) after = after.slice(1)
        else if (after === '' && before.endsWith(' ')) before = before.slice(0, -1)
        out = before + after
      }
      return out
    }
    async function fetchMediaCandidateFile(cand, fetchImpl, makeFile) {
      try {
        const res = await fetchImpl(mediaFileUrl(cand.absPath), { credentials: 'same-origin' })
        if (!res || res.ok === false) return { ok: false, cand }
        const hdr = res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('content-length')) : NaN
        if (Number.isFinite(hdr) && hdr > AUTO_PATH_MAX_BYTES) return { ok: false, cand }
        const blob = await res.blob()
        if (!blob || typeof blob.size !== 'number' || blob.size <= 0 || blob.size > AUTO_PATH_MAX_BYTES) return { ok: false, cand }
        const file = makeFile([blob], cand.name, { type: blob.type || defaultMimeFor(cand.kind, cand.name) })
        return { ok: true, cand, file }
      } catch { return { ok: false, cand } }
    }
    // One scan+convert pass. Mutates inFlight synchronously before awaiting so concurrent
    // paste and debounce passes never double-fetch or double-attach the same file.
    async function runAutoPathConversion(opts) {
      const result = { converted: 0, paths: [], skipped: 0 }
      const ia = opts.inputActions, conv = opts.conversation
      if (!conv || typeof conv.createDrafts !== 'function' || !ia || typeof ia.addAttachments !== 'function' || typeof ia.setDraft !== 'function') return result
      if (typeof opts.sessionId !== 'string' || opts.sessionId === '' || opts.isBusy) return result
      const text = String(opts.text || '')
      const inFlight = opts.inFlight || (opts.inFlight = new Set())
      const failed = opts.failed || (opts.failed = new Set())
      // Allow retrying a token once it no longer exists in the draft (user deleted & re-typed).
      for (const raw of Array.from(failed)) if (text.indexOf(raw) === -1) failed.delete(raw)
      const candidates = scanMediaPathCandidates(text, opts.cwd).filter(c => {
        if (!opts.immediate && !c.bounded) return false
        if (inFlight.has(c.absPath) || failed.has(c.raw)) { result.skipped++; return false }
        return true
      })
      if (candidates.length === 0) return result
      for (const c of candidates) inFlight.add(c.absPath)
      const fetchImpl = opts.fetchImpl || globalThis.fetch
      const makeFile = opts.makeFile || ((parts, name, init) => new globalThis.File(parts, name, init))
      let settled
      try { settled = await Promise.all(candidates.map(c => fetchMediaCandidateFile(c, fetchImpl, makeFile))) }
      finally { for (const c of candidates) inFlight.delete(c.absPath) }
      const good = settled.filter(x => x.ok)
      for (const x of settled) {
        if (!x.ok) {
          if (failed.size > 128) failed.delete(failed.values().next().value)
          failed.add(x.cand.raw)
        }
      }
      if (good.length === 0) return result
      let drafts
      try { drafts = conv.createDrafts(opts.sessionId, good.map(x => x.file), true) } catch { return result }
      const list = Array.isArray(drafts) ? drafts : Array.from(drafts || [])
      const ids = list.map(d => d.id)
      let added = false
      try { added = ia.addAttachments(ids) } catch { added = false }
      if (!added) {
        try { conv.releaseDraftAttachments?.(drafts) } catch {}
        return result
      }
      const latest = typeof opts.getLatestText === 'function' ? String(opts.getLatestText() ?? text) : text
      const nextText = removeConvertedSpans(latest, good.map(x => x.cand))
      ia.setDraft(nextText)
      result.converted = good.length
      result.paths = good.map(x => x.cand.absPath)
      return result
    }


    // -------------------------------------------------------------------------
    // Generation client (selector seat, generation settings sections, generation
    // tool views, turnTail previews) and lazy vendored pdf.js first-page previews.
    // Self-contained inside this module factory (client.js is loaded directly by
    // the DSH ModuleLoader). All styles use --dsw-* tokens, 28px controls, 13px body.
    // -------------------------------------------------------------------------
    const GEN_NS = 'dsh-multimodal-support-gen'
    const GEN_CONFIG_URL = '/api/dsh-multimodal-support/config'
    const PDFJS_ROUTE_BASE = '/api/dsh-multimodal-support/pdfjs'
    const GEN_SECTION_ID = {
      image: 'dsh-multimodal-generation',
      audio: 'dsh-multimodal-generation',
      video: 'dsh-multimodal-generation',
    }
    const GEN_SETTINGS_SECTION_ID_CONST = 'dsh-multimodal-generation'
    const GEN_KINDS = ['image', 'audio', 'video']
    const GEN_EN = {
      navLabel: 'Generation model',
      groupLabel: 'Generation models',
      typeImage: 'Image generation', typeAudio: 'Audio generation', typeVideo: 'Video generation',
      auto: 'Auto', fixed: 'Fixed',
      searchPlaceholder: 'Search models…', manageInSettings: 'Manage generation models…', emptyLabelImage: 'Image model', emptyLabelAudio: 'Audio model', emptyLabelVideo: 'Video model',
      detailEntry: 'Current model options', back: 'Back', backToTypes: 'All generation types',
      promptGuideLabel: 'Prompt guide', presetLabel: 'Prompt preset', noPreset: 'No preset',
      promptOptLabel: 'Prompt optimization', promptOptHint: 'Adapt prompts to the selected model dialect',
      outputLimitLabel: 'Output limit', enabledOn: 'On', enabledOff: 'Off',
      emptyModels: 'No models yet. Add a provider and model IDs first.',
      saveFailed: 'Save failed',
      currentModelGroup: 'Current model', providerLabel: 'Provider', modelLabel: 'Model',
      selectProvider: 'Select a provider', keyConfiguredText: 'API key configured', keyMissingText: 'API key missing',
      noProviderText: 'No provider configured', autoPoolHint: 'Automatically picks from this provider model list',
      providerGroup: 'Providers', addProvider: 'Add provider', modelsCount: '{n} models',
      fieldId: 'ID', fieldName: 'Name', fieldAdapter: 'Adapter / protocol', fieldBaseUrl: 'Base URL',
      fieldKey: 'API Key (write-only)', fieldKeyPlaceholder: 'Enter a new API key', fieldKeyPlaceholderSet: 'Configured — enter a new key to replace',
      fieldModels: 'Models', addModelPlaceholder: 'Model ID, press Enter to add', add: 'Add',
      save: 'Save', cancel: 'Cancel', delete: 'Delete', editHint: 'Click to expand or collapse',
      confirmDeleteTitle: 'Delete this provider?', confirmDeleteBody: 'It will be removed from the generation configuration.',
      confirmDelete: 'Delete', promptGroup: 'Prompt', promptPresetsLabel: 'Prompt presets',
      slotBadge: '{prompt} slot', genGroupNav: 'Generation', fixedTemplateBadge: 'Fixed template (no {prompt})',
      addPreset: 'Add preset', newPresetName: 'New preset', presetNamePlaceholder: 'Preset name',
      errPresetName: 'Preset name must not be empty', savePresets: 'Save prompt presets',
      outputGroup: 'Output', outputLimitDesc: 'Limit model output parameters and returned item counts per call',
      backToModels: '← Model settings', manageLink: 'Media generation models →',
      rowSummary: 'Pick current image, audio, and video models and quick generation switches.', rowOpenFullSettings: 'Open full generation settings →',
      savedToast: 'Settings saved', saveFailedToast: 'Save failed: {message}',
      errIdRequired: 'ID is required', errIdChars: 'ID may only contain letters, digits, dot, underscore or hyphen',
      errIdDup: 'Provider ID already exists', errBaseUrl: 'Enter a valid http(s) base URL',
      genImage: 'Generate image', editImage: 'Edit image', genVideo: 'Generate video', editVideo: 'Edit video',
      genAudio: 'Generate audio', editAudio: 'Edit audio', imageSettings: 'Image settings', mediaSettings: 'Media settings',
      needsSettingsTitle: 'Generation model is not configured yet, or settings need to be applied first.',
      goModelSettings: 'Open model settings',
      outLabel: 'OUT', mediaKindsLabel: 'audio/video',
      attachHint: 'Generated output is not automatically attached to the model context',
      attachToContext: 'Attach to context', attachedMsg: 'Attached to composer', attachFailedMsg: 'Could not attach files; inserted local paths instead',
    }
    const GEN_ZH = {
      navLabel: '生成模型',
      groupLabel: '生成模型',
      typeImage: '图像生成', typeAudio: '音频生成', typeVideo: '视频生成',
      auto: 'Auto', fixed: '固定',
      searchPlaceholder: '搜索模型…', manageInSettings: '管理生成模型…', emptyLabelImage: '生成图像', emptyLabelAudio: '生成音频', emptyLabelVideo: '生成视频',
      detailEntry: '当前模型选项', back: '返回', backToTypes: '全部生成类型',
      promptGuideLabel: '提示词指南', presetLabel: '提示词预设', noPreset: '不使用预设',
      promptOptLabel: '提示词优化', promptOptHint: '按所选模型的写法习惯优化提示词',
      outputLimitLabel: '输出上限', enabledOn: '开', enabledOff: '关',
      emptyModels: '暂无模型，请先添加供应商和模型 ID。',
      saveFailed: '保存失败',
      currentModelGroup: '当前模型', providerLabel: '供应商', modelLabel: '模型',
      selectProvider: '选择供应商', keyConfiguredText: '已配置密钥', keyMissingText: '缺少 API Key',
      noProviderText: '未配置供应商', autoPoolHint: '从当前供应商模型列表中自动挑选',
      providerGroup: '供应商管理', addProvider: '新增供应商', modelsCount: '{n} 个模型',
      fieldId: 'ID', fieldName: '名称', fieldAdapter: 'Adapter / 协议', fieldBaseUrl: '接口地址',
      fieldKey: 'API Key（只写不回显）', fieldKeyPlaceholder: '输入 API Key', fieldKeyPlaceholderSet: '已配置（输入新密钥以覆盖）',
      fieldModels: '模型列表', addModelPlaceholder: '输入模型 ID 后回车添加', add: '添加',
      save: '保存', cancel: '取消', delete: '删除', editHint: '点击展开或收起',
      confirmDeleteTitle: '确认删除该供应商？', confirmDeleteBody: '删除后将从生成配置中移除。',
      confirmDelete: '确认删除', promptGroup: '提示词', promptPresetsLabel: '预设库',
      slotBadge: '{prompt} 槽位', genGroupNav: '生成', fixedTemplateBadge: '固定模板（无 {prompt}）',
      addPreset: '新增预设', newPresetName: '新预设', presetNamePlaceholder: '预设名称',
      errPresetName: '预设名称不能为空', savePresets: '保存提示词预设',
      outputGroup: '输出行为', outputLimitDesc: '限制单次调用的输出参数与返回数量',
      backToModels: '← 模型设置', manageLink: '媒体生成模型 →',
      rowSummary: '为图像、音频、视频分别选择当前生成模型，并快速调整常用生成开关。', rowOpenFullSettings: '打开完整生成设置 →',
      savedToast: '设置已保存', saveFailedToast: '保存失败：{message}',
      errIdRequired: '请填写 ID', errIdChars: 'ID 只能包含字母、数字、点、下划线或连字符',
      errIdDup: '供应商 ID 已存在', errBaseUrl: '请输入合法的 http(s) 接口地址',
      genImage: '生成图片', editImage: '编辑图片', genVideo: '生成视频', editVideo: '编辑视频',
      genAudio: '生成音频', editAudio: '编辑音频', imageSettings: '图像设置', mediaSettings: '媒体设置',
      needsSettingsTitle: '生成模型尚未配置，或需要先应用/确认生成设置。',
      goModelSettings: '去模型设置', openModelSettingsEn: '去模型设置',
      outLabel: 'OUT', mediaKindsLabel: 'audio/video',
      attachHint: '生成结果尚未自动附加到模型上下文',
      attachToContext: '附加到上下文', attachedMsg: '已附加到输入框', attachFailedMsg: '直接附加失败，已改为在草稿中插入本地路径',
    }

    function makeGenT(rawT, fallbackDict) {
      const baseDict = fallbackDict || GEN_ZH
      return (key, params) => {
        let val
        try { if (typeof rawT === 'function') val = rawT(key, params) } catch {}
        if (typeof val !== 'string' || val === '' || val === key) val = baseDict[key] || GEN_EN[key] || key
        if (params && typeof params === 'object') {
          val = val.replace(/\{([a-zA-Z]+)\}/g, (whole, k) => params[k] !== undefined ? String(params[k]) : whole)
        }
        return val
      }
    }

    const GEN_UI_CSS = [
      '.mmgen-root{position:relative;min-width:0;display:inline-flex;align-items:center}',
      '.mmgen-groupRoot{position:relative;min-width:0;display:inline-flex;align-items:center}',
      '.mmgen-trigger{box-sizing:border-box;display:flex;align-items:center;gap:4px;min-width:0;max-width:360px;height:28px;padding:0 4px 0 8px;border:none;border-radius:var(--dsw-radius-sm);outline:none;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;font-weight:400;font-family:inherit;cursor:pointer}',
      '.mmgen-trigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.mmgen-trigger:focus-visible:not([data-selection-focus]){box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline:none}',
      '.mmgen-trigger:disabled{color:var(--dsw-alias-label-dimmed);cursor:default}',
      '.mmgen-triggerLabel{display:var(--dsh-composer-model-text-display,block);flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.mmgen-triggerSummary{display:var(--dsh-composer-model-text-display,block);flex-shrink:1000;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-caption)}',
      '.mmgen-kindIcon{display:inline-flex;flex:0 0 auto;align-items:center;color:var(--dsw-alias-label-secondary)}',
      '.mmgen-groupIcon{display:var(--dsh-composer-model-icon-display,none);flex:0 0 auto;line-height:0;color:var(--dsw-alias-label-secondary)}',
      '.mmgen-groupIcon svg{display:block}',
      '.mmgen-chevron{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:12px;height:12px;color:var(--dsw-alias-label-caption);transition:transform 120ms ease}',
      '.mmgen-chevronOpen{transform:rotate(180deg)}',
      '.mmgen-chevron svg{width:12px;height:12px;display:block}',
      '.mmgen-menu{box-sizing:border-box;position:fixed;display:flex;flex-direction:column;width:min(280px,calc(100vw - 24px));height:fit-content;min-width:min(240px,calc(100vw - 24px));max-width:min(420px,calc(100vw - 24px));max-height:min(360px,calc(100dvh - 96px));overflow:hidden;padding:4px;border:0;background:transparent;--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary);z-index:1100;font-size:13px;line-height:20px;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}',
      '.mmgen-panelList{display:flex;flex-direction:column;gap:2px;min-width:0;padding:0}',
      '.mmgen-panelItem{box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;height:34px;padding:0 8px;border:none;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;font-family:inherit;text-align:left;cursor:pointer;outline:none}',
      '.mmgen-panelItem:hover:not(:disabled),.mmgen-panelItem:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}',
      '.mmgen-panelItemLabel{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.mmgen-scroll{min-height:0;overflow-x:hidden;overflow-y:auto;display:flex;flex-direction:column;gap:2px;padding:1px}',
      '.mmgen-cell{box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;min-width:0;height:34px;padding:0 8px;border:none;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;text-align:left;cursor:pointer;font-family:inherit}',
      '.mmgen-opt{box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;min-width:100%;min-height:34px;padding:5px 7px;border:none;border-radius:var(--dsw-radius-md);outline:none;background:transparent;color:inherit;font-size:13px;line-height:18px;text-align:left;cursor:pointer;font-family:inherit}',
      '.mmgen-cell:hover,.mmgen-opt:hover:not(:disabled),.mmgen-cell:focus-visible,.mmgen-opt:focus-visible,.mmgen-opt[data-highlighted]{background:var(--dsw-alias-interactive-bg-hover)}',
      '.mmgen-cell:disabled,.mmgen-opt:disabled{color:var(--dsw-alias-label-dimmed);cursor:default}',
      '.mmgen-cell:focus-visible,.mmgen-opt:focus-visible,.mmgen-manageRow:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}',
      '.mmgen-cellLabel{flex:0 0 auto;white-space:nowrap}',
      '.mmgen-cellValue{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right;color:var(--dsw-alias-label-tertiary);font-size:12px}',
      '.mmgen-grow{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.mmgen-rightVal{flex:0 0 auto;color:var(--dsw-alias-label-tertiary);font-size:12px}',
      '.mmgen-groupTitle{padding:6px 8px 4px;font-size:12px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.mmgen-searchRow{position:relative;flex-shrink:0;margin:2px 0 3px;padding:0}',
      '.mmgen-search{box-sizing:border-box;display:block;width:100%;height:auto;min-height:28px;padding:5px 7px;border:0 solid transparent;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;outline:none}',
      '.mmgen-search::placeholder{color:var(--dsw-alias-label-caption)}',
      '.mmgen-search:focus-visible{box-shadow:inset 0 0 0 0.5px var(--dsw-alias-border-l3)}',
      '.mmgen-menuFoot{display:flex;align-items:center;justify-content:space-between;gap:4px;border-top:0.5px solid var(--dsw-alias-border-l1);margin-top:3px;padding-top:3px}',
      '.mmgen-footItem{flex:1 1 auto}',
      '.mmgen-guideBox{margin:4px 0;padding:8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}',
      '.mmgen-switchRow{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;min-height:44px;padding:12px 0;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer;box-sizing:border-box}',
      '.mmgen-switchRow:focus-visible{outline:none}',
      '.mmgen-switchRow:focus-visible .mmgen-track{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}',
      '.mmgen-switchRow:disabled{cursor:default}',
      '.mmgen-switchRow:disabled .mmgen-track{opacity:0.5}',
      '.mmgen-switchText{display:flex;flex:1;flex-direction:column;gap:2px;min-width:0}',
      '.mmgen-switchLabel{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}',
      '.mmgen-switchHint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.mmgen-track{box-sizing:border-box;position:relative;display:block;flex:0 0 auto;width:36px;height:20px;padding:2px;border:0;border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l3)}',
      '.mmgen-track[data-on="true"]{background:var(--dsw-alias-brand-primary)}',
      '.mmgen-thumbKnob{display:block;position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-switch-thumb);transition:transform 120ms ease}',
      '.mmgen-thumbKnob[data-on="true"]{background:var(--dsw-alias-label-primary-foreground);transform:translateX(16px)}',
      '.mmgen-check{display:inline-flex;flex:0 0 14px;align-items:center;justify-content:center;width:14px;height:14px;color:var(--dsw-alias-label-primary)}',
      '.mmgen-check svg{width:14px;height:14px}',
      '.mmgen-paramSwitch{display:flex;align-items:center;gap:8px;min-height:28px;color:var(--dsw-alias-label-primary);font-size:12px;cursor:pointer}',
      '.mmgen-paramSwitch input{accent-color:var(--dsw-alias-brand-primary)}',
      '.mmgen-seg{position:relative;display:inline-grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:2px;padding:4px;border:0;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover)}',
      '.mmgen-segBtn{box-sizing:border-box;position:relative;z-index:1;height:28px;padding:0 16px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:13px;line-height:20px;font-weight:500;white-space:nowrap;cursor:pointer;transition:color 120ms ease}',
      '.mmgen-segBtn[data-active="true"]{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-elevation-soft)}',
      '.mmgen-segBtn:hover:not(:disabled){color:var(--dsw-alias-label-primary)}',
      '.mmgen-segBtn:disabled{cursor:default;opacity:0.4}',
      '.mmgen-segBtn:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}',
      '.mmgen-select,.mmgen-input{box-sizing:border-box;height:28px;padding:0 8px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:20px}',
      '.mmgen-select:focus-visible,.mmgen-input:focus-visible,.mmgen-textarea:focus-visible{outline:none;border-color:var(--dsw-alias-state-business-primary)}',
      '.mmgen-btn:focus-visible,.mmgen-provRow:focus-visible,.mmgen-chipX:focus-visible,.mmgen-footerLink:focus-visible,.mmgen-backLink:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}',
      '.mmgen-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:28px;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:18px;cursor:pointer}',
      '.mmgen-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.mmgen-btn:disabled{opacity:.4;cursor:default}',
      '.mmgen-btnPrimary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);border-color:transparent}',
      '.mmgen-btnPrimary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}',
      '.mmgen-btnDanger{color:var(--dsw-alias-state-error-primary)}',
      '.mmgen-btnDangerSolid{background:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary-foreground);border-color:transparent}',
      '.mmgen-secPage{box-sizing:border-box;width:100%;padding:8px 0 24px;display:flex;flex-direction:column;gap:28px;font-size:13px;color:var(--dsw-alias-label-primary)}',
      '.mmgen-secHead{display:flex;flex-direction:column;gap:8px}',
      '.mmgen-secTitle{margin:0;font-size:18px;line-height:28px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.mmgen-backLink,.mmgen-footerLink{align-self:flex-start;padding:0;border:none;border-radius:var(--dsw-radius-xs);background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;line-height:18px;text-decoration:none;cursor:pointer}',
      '.mmgen-backLink:hover,.mmgen-footerLink:hover{color:var(--dsw-alias-label-primary)}',
      '.mmgen-block{display:flex;flex-direction:column;gap:10px;min-width:0}',
      '.mmgen-groupHead{display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '.mmgen-secGroupTitle{margin:0;font-size:13px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.mmgen-card{min-width:0;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-1))}',
      '.mmgen-cardSwitches > .mmgen-switchRow + .mmgen-switchRow{border-top:0.5px solid var(--dsw-alias-border-l1)}',
      '.mmgen-provRow{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:8px 16px;border:none;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer;border-radius:var(--dsw-radius-lg);box-sizing:border-box}',
      '.mmgen-provRow:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.mmgen-provSummary{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}',
      '.mmgen-provMuted{color:var(--dsw-alias-label-tertiary)}',
      '.mmgen-formPad{padding:12px 16px 16px;border-top:0.5px solid var(--dsw-alias-border-l1)}',
      '.mmgen-formGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
      '@media(max-width:680px){.mmgen-formGrid{grid-template-columns:minmax(0,1fr)}}',
      '.mmgen-col{display:flex;flex-direction:column;gap:10px;min-width:0}',
      '.mmgen-field{display:flex;flex-direction:column;gap:6px;min-width:0}',
      '.mmgen-label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.mmgen-fieldErr{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}',
      '.mmgen-input[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary)}',
      '.mmgen-formActions{position:relative;display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:6px}',
      '.mmgen-formActionsLeft{position:relative;margin-right:auto}',
      '.mmgen-chips{display:flex;flex-wrap:wrap;gap:6px}',
      '.mmgen-chip{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 6px 0 8px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-module-platform);font-size:12px;line-height:24px;color:var(--dsw-alias-label-primary)}',
      '.mmgen-chipX{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;padding:0;border:none;border-radius:50%;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:13px;cursor:pointer}',
      '.mmgen-chipX:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.mmgen-chipAdd{display:flex;gap:6px}',
      '.mmgen-textarea{box-sizing:border-box;width:100%;padding:6px 8px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;resize:vertical}',
      '.mmgen-presetItem{display:flex;flex-direction:column;gap:8px;padding:12px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg)}',
      '.mmgen-presetHead{display:flex;align-items:center;gap:8px}',
      '.mmgen-slotTag{flex:none;padding:1px 6px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}',
      '.mmgen-popover{position:absolute;right:0;bottom:36px;z-index:20;width:250px;padding:12px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-prominent);display:flex;flex-direction:column;gap:8px}',
      '.mmgen-popTitle{font-size:13px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.mmgen-popBody{font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.mmgen-popBtns{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}',
      '.mmgen-statusRow{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-tertiary)}',
      '.mmgen-dotFallback{display:inline-block;width:8px;height:8px;border-radius:50%}',
      '.mmgen-previewWrap{display:flex;flex-direction:column;gap:6px;margin:4px 0 6px 4px;max-width:640px}',
      '.mmgen-img{display:block;max-width:100%;max-height:420px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-markdown-code-block)}',
      '.mmgen-video{display:block;width:100%;max-height:420px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-1,#111)}',
      '.mmgen-audio{display:block;width:100%;height:32px}',
      '.mmgen-nsCard{display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin:4px 0 6px 4px;max-width:560px;padding:10px 12px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,8px);background:var(--dsw-alias-markdown-code-block);font-size:13px;color:var(--dsw-alias-label-primary)}',
      '.mmgen-turnWrap{display:flex;flex-direction:column;gap:8px;margin:4px 0 8px;max-width:720px}',
      '.mmgen-attachBar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--dsw-alias-label-tertiary)}',
      '.mmgen-errorText{color:var(--dsw-alias-state-error-primary)}',
      '.mmtv-pdfWrap{display:flex;flex-direction:column;gap:6px}',
      '.mmpdf-pageImg{display:block;width:100%;max-width:480px;border-radius:var(--dsw-radius-md,8px);border:0.5px solid var(--dsw-alias-border-l1);background:#fff}',
    ].join('')
    const GEN_NAT_CSS = [
      '.mmgen-nat-page{display:flex;flex-direction:column;gap:24px;max-width:720px;width:100%;box-sizing:border-box;color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-back{align-self:flex-start;padding:0 2px;border:none;border-radius:var(--dsw-radius-xs);background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;line-height:18px;cursor:pointer}',
      '.mmgen-nat-back:hover{color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-sectionHeader{display:flex;flex-direction:column;gap:4px}',
      '.mmgen-nat-title{margin:0;font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-intro{margin:0;font-size:14px;line-height:22px;color:var(--dsw-alias-label-tertiary)}',
      '.mmgen-nat-seg{position:relative;display:inline-grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:2px;padding:4px;border:0;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover);align-self:flex-start}',
      '.mmgen-nat-segBtn{box-sizing:border-box;position:relative;z-index:1;height:28px;padding:0 16px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:13px;line-height:20px;font-weight:500;white-space:nowrap;cursor:pointer;transition:color 120ms ease}',
      '.mmgen-nat-segBtn[data-active="true"]{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-elevation-soft)}',
      '.mmgen-nat-segBtn:hover:not(:disabled){color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-segBtn:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}',
      '.mmgen-nat-panel{display:flex;flex-direction:column;gap:24px;min-width:0;width:100%}',
      '.mmgen-nat-block{display:flex;flex-direction:column;gap:12px;min-width:0}',
      '.mmgen-nat-blockTitle{margin:0;font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-rows{display:flex;flex-direction:column;gap:12px;margin:0;padding:0;list-style:none}',
      '.mmgen-nat-rowCard{border:0.5px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:var(--dsw-radius-xl);padding:12px 14px;display:flex;flex-direction:column;gap:16px;min-width:0}',
      '.mmgen-nat-rowCardOpen{border-color:transparent;background:var(--dsw-alias-bg-module-platform);padding:14px 16px;overflow:clip;--editor-inset:16px;--editor-end:14px}',
      '.mmgen-nat-rowHead{display:flex;align-items:center;gap:10px;min-height:28px;min-width:0}',
      '.mmgen-nat-rowIdentity{display:inline-flex;flex:1 1 auto;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0}',
      '.mmgen-nat-rowName{font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.mmgen-nat-route{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.mmgen-nat-tag{flex:none;padding:1px 6px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-xs);font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
      '.mmgen-nat-dot{box-sizing:border-box;display:inline-block;flex:none;width:8px;height:8px;border-radius:50%;corner-shape:round}',
      '.mmgen-nat-dotOk{background:var(--dsw-alias-state-success-primary)}',
      '.mmgen-nat-dotMiss{background:var(--dsw-alias-state-error-primary)}',
      '.mmgen-nat-missing{display:inline-flex;flex:none;align-items:center;gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}',
      '.mmgen-nat-credRow{display:inline-flex;flex:none;align-items:center;gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.mmgen-nat-rowActions{display:inline-flex;flex:none;align-items:center;gap:4px;margin-left:auto}',
      '.mmgen-nat-btnPrimary,.mmgen-nat-btnSecondary{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:36px;padding:0 14px;border-radius:var(--dsw-radius-md);font-family:inherit;font-size:14px;line-height:22px;cursor:pointer}',
      '.mmgen-nat-btnPrimary{border:none;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}',
      '.mmgen-nat-btnPrimary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}',
      '.mmgen-nat-btnSecondary{border:0.5px solid var(--dsw-alias-border-l3);background:transparent;color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-btnSecondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.mmgen-nat-btnDanger{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 14px;border:none;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-state-error-primary);font-family:inherit;font-size:14px;line-height:22px;cursor:pointer}',
      '.mmgen-nat-btnDanger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger)}',
      '.mmgen-nat-rowActions .mmgen-nat-btnSecondary,.mmgen-nat-rowActions .mmgen-nat-btnDanger,.mmgen-nat-compactBtn{height:28px;padding:0 10px;border-radius:var(--dsw-radius-sm);font-size:12px;line-height:18px}',
      '.mmgen-nat-btnPrimary:disabled,.mmgen-nat-btnSecondary:disabled,.mmgen-nat-btnDanger:disabled,.mmgen-nat-addButton:disabled,.mmgen-nat-addModelBtn:disabled{opacity:0.4;cursor:default}',
      '.mmgen-nat-btnPrimary:focus-visible,.mmgen-nat-btnSecondary:focus-visible,.mmgen-nat-btnDanger:focus-visible,.mmgen-nat-addButton:focus-visible,.mmgen-nat-addModelBtn:focus-visible,.mmgen-nat-back:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}',
      '.mmgen-nat-editor{display:flex;flex-direction:column;gap:14px;min-width:0;--editor-inset:16px;--editor-end:14px}',
      '.mmgen-nat-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
      '@media(max-width:560px){.mmgen-nat-pair{grid-template-columns:minmax(0,1fr)}}',
      '.mmgen-nat-field{display:flex;flex-direction:column;gap:6px;min-width:0}',
      '.mmgen-nat-label{display:inline-flex;align-items:center;gap:10px;font-size:12px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary)}',
      '.mmgen-nat-input{box-sizing:border-box;width:100%;height:32px;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);font-family:inherit;font-size:14px;line-height:22px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-select{max-width:240px;cursor:pointer}',
      '.mmgen-nat-field .mmgen-nat-select{width:100%}',
      '.mmgen-nat-input:focus{outline:none;border-color:var(--dsw-alias-state-business-primary)}',
      '.mmgen-nat-input[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary)}',
      '.mmgen-nat-input::placeholder{color:var(--dsw-alias-label-tertiary)}',
      '.mmgen-nat-input:disabled{opacity:0.6;cursor:default}',
      '.mmgen-nat-textarea{box-sizing:border-box;width:100%;padding:6px 10px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);font-family:inherit;font-size:13px;line-height:20px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);resize:vertical;min-height:56px}',
      '.mmgen-nat-textarea:focus{outline:none;border-color:var(--dsw-alias-state-business-primary)}',
      '.mmgen-nat-textarea[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary)}',
      '.mmgen-nat-error{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}',
      '.mmgen-nat-hint{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.mmgen-nat-inherit{margin:0;padding:8px 10px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.mmgen-nat-footer{position:sticky;bottom:0;z-index:2;display:flex;flex-flow:row wrap;align-items:center;gap:8px 12px;margin:0 calc(-1 * var(--editor-inset)) calc(-1 * var(--editor-end));padding:12px 16px;border-top:0.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform)}',
      '.mmgen-nat-footLeft{display:flex;flex:1 1 200px;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}',
      '.mmgen-nat-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-left:auto}',
      '.mmgen-nat-confirmBar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.mmgen-nat-addActions{display:flex}',
      '.mmgen-nat-addButton{box-sizing:border-box;flex:1 1 0;min-width:180px;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 14px;border:1px dashed var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;line-height:22px;cursor:pointer}',
      '.mmgen-nat-addButton:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.mmgen-nat-addCard{border:0.5px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:var(--dsw-radius-xl);padding:14px 16px;display:flex;flex-direction:column;gap:14px;list-style:none;overflow:clip;--editor-inset:16px;--editor-end:14px}',
      '.mmgen-nat-addCard .mmgen-nat-editor{background:none;padding:0}',
      '.mmgen-nat-fold{display:flex;flex-direction:column;gap:12px;padding-top:12px;border-top:0.5px solid var(--dsw-alias-border-l2)}',
      '.mmgen-nat-foldHead{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-height:28px}',
      '.mmgen-nat-foldTitle{font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-foldToggle{display:inline-flex;align-items:center;gap:4px;margin-left:-4px;padding:2px 2px 2px 4px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;font-family:inherit;font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary);cursor:pointer}',
      '.mmgen-nat-foldToggle:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.mmgen-nat-chevClosed{transform:rotate(-90deg)}',
      '.mmgen-nat-foldBody{display:flex;flex-direction:column;gap:12px}',
      '.mmgen-nat-foldBody[hidden]{display:none}',
      '.mmgen-nat-cardModels{display:flex;flex-direction:column;gap:12px;padding-top:12px;border-top:0.5px solid var(--dsw-alias-border-l2)}',
      '.mmgen-nat-subHead{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px}',
      '.mmgen-nat-modelList{display:flex;flex-direction:column;gap:12px}',
      '.mmgen-nat-modelEmpty{margin:0;padding:12px;border:1px dashed var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg);color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}',
      '.mmgen-nat-modelEntry{display:flex;flex-direction:column;gap:10px;position:relative;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);padding:6px 6px 6px 12px;background:transparent}',
      '.mmgen-nat-modelRow{display:flex;align-items:center;gap:8px;min-width:0}',
      '.mmgen-nat-modelSummary{display:flex;flex:1 1 auto;align-items:center;gap:8px;min-width:0;min-height:32px;padding-left:4px;cursor:pointer}',
      '.mmgen-nat-modelSummaryId{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-modelSummaryName{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}',
      '.mmgen-nat-addModelBtn{box-sizing:border-box;align-self:flex-start;display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:18px;cursor:pointer;margin-top:4px}',
      '.mmgen-nat-addModelBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.mmgen-nat-currentCompact{gap:12px;padding:12px 14px}',
      '.mmgen-nat-switchList{display:flex;flex-direction:column;min-width:0}',
      '.mmgen-nat-groupCard{border:0.5px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:var(--dsw-radius-xl);padding:14px 16px;display:flex;flex-direction:column;gap:14px;min-width:0}',
      '.mmgen-nat-groupTitle{margin:0;font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-divider{height:0;border-top:0.5px solid var(--dsw-alias-border-l2)}',
      '.mmgen-nat-presetItem{display:flex;flex-direction:column;gap:8px;padding:10px 12px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);min-width:0}',
      '.mmgen-nat-presetHead{display:flex;align-items:center;gap:8px}',
      '.mmgen-nat-paramSwitch{display:flex;align-items:center;gap:8px;min-height:32px;font-size:13px;color:var(--dsw-alias-label-primary);cursor:pointer}',
      '.mmgen-nat-paramSwitch input{accent-color:var(--dsw-alias-state-business-primary)}',
      '.mmgen-nat-balHead{display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '.mmgen-nat-balList{display:flex;flex-direction:column;gap:10px;min-width:0}',
      '.mmgen-nat-balRow{display:flex;align-items:center;gap:10px;min-width:0;min-height:28px;flex-wrap:wrap}',
      '.mmgen-nat-balMain{display:flex;flex:1 1 auto;flex-direction:column;gap:2px;min-width:0}',
      '.mmgen-nat-balName{font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.mmgen-nat-balAmount{font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}',
      '.mmgen-nat-statGrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}',
      '.mmgen-nat-statBox{display:flex;flex-direction:column;gap:4px;padding:10px 12px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);min-width:0}',
      '.mmgen-nat-statValue{font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}',
    ].join('')

    function cloneJson(value) {
      try { return JSON.parse(JSON.stringify(value)) } catch { return value }
    }
    function safeGetCtx(ctx, name) {
      try { return typeof ctx?.get === 'function' ? ctx.get(name) : undefined } catch { return undefined }
    }
    function safeKeyLabel(t, fallback) { return typeof t === 'function' ? t : fallback }

    function StateDotNode(props) {
      if (StateDot) return h(StateDot, { state: props.state, className: props.className })
      const color = props.state === 'done' ? 'var(--dsw-alias-state-success-primary,#22c55e)'
        : props.state === 'warning' ? 'var(--dsw-alias-state-warn-label,#eab308)'
        : props.state === 'error' ? 'var(--dsw-alias-state-error-primary,#dc2626)' : 'var(--dsw-alias-label-caption,#9ca3af)'
      return h('span', { className: 'mmgen-dotFallback ' + (props.className || ''), 'data-state': props.state, style: { background: color, width: 8, height: 8, borderRadius: '50%' } })
    }
    function ToastNode(props) {
      if (Toast) return h(Toast, { key: props.toastKey, text: props.text, onDone: props.onDone, anchor: props.anchor || undefined })
      return h('div', { key: props.toastKey, role: 'status', className: 'mmgen-toastFallback', style: { fontSize: 13, marginTop: 4, color: 'var(--dsw-alias-label-secondary)' } }, props.text)
    }
    function ChevronDownNode({ className, size }) {
      if (IconChevronDownOutlineRegular) return h(IconChevronDownOutlineRegular, size ? { className, size } : { className })
      return h('svg', { className, width: 12, height: 12, viewBox: '0 0 16 16', 'aria-hidden': true }, h('path', { d: 'M4 6l4 4 4-4', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }))
    }
    function ChevronRightNode({ className }) {
      if (IconChevronRightOutlineRegular) return h(IconChevronRightOutlineRegular, { className })
      return h('svg', { className, width: 12, height: 12, viewBox: '0 0 16 16', 'aria-hidden': true }, h('path', { d: 'M6 4l4 4-4 4', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }))
    }
    function CheckNode() {
      if (IconCheckOutlineRegular) return h(IconCheckOutlineRegular)
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': true }, h('path', { d: 'M3 8.5l3 3 7-7', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))
    }
    function GenKindIcon({ kind, size = 16 }) {
      const s = size || 16
      const common = { width: s, height: s, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true }
      let body
      if (kind === 'video') {
        body = h('g', null,
          h('rect', { x: 1.8, y: 3.5, width: 8.4, height: 9, rx: 1.8, stroke: 'currentColor', strokeWidth: 1.3 }),
          h('path', { d: 'M10.5 6.8l3.5-2v6.4l-3.5-2z', fill: 'currentColor' }))
      } else if (kind === 'audio') {
        body = h('g', null,
          h('path', { d: 'M6 12.5V4.2l6.5-1.4v8.2', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
          h('ellipse', { cx: 4.3, cy: 12.2, rx: 2.1, ry: 1.6, stroke: 'currentColor', strokeWidth: 1.3 }),
          h('ellipse', { cx: 10.8, cy: 10.7, rx: 2.1, ry: 1.6, stroke: 'currentColor', strokeWidth: 1.3 }))
      } else {
        body = h('g', null,
          h('rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 2, stroke: 'currentColor', strokeWidth: 1.3 }),
          h('circle', { cx: 5.6, cy: 6.2, r: 1.3, stroke: 'currentColor', strokeWidth: 1.2 }),
          h('path', { d: 'M2.5 12l3.5-3.5 2.6 2.6 2.2-2.1 2.7 3', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))
      }
      return h('span', { className: 'mmgen-kindIcon', 'data-kind-icon': kind }, h('svg', common, body))
    }
    function SwitchControl({ checked, onChange, label, hint, disabled, testId, extra }) {
      return h('button', {
        ...(extra || {}),
        type: 'button', role: 'switch', 'aria-checked': Boolean(checked), 'aria-label': label, disabled: Boolean(disabled),
        className: 'mmgen-switchRow', 'data-switch': testId || label,
        onClick: e => { e?.stopPropagation?.(); if (!disabled) onChange(!checked) },
      },
      h('span', { className: 'mmgen-switchText' },
        h('span', { className: 'mmgen-switchLabel' }, label),
        hint ? h('span', { className: 'mmgen-switchHint' }, hint) : null),
      h('span', { className: 'mmgen-track', 'data-on': checked ? 'true' : 'false', 'aria-hidden': true },
        h('span', { className: 'mmgen-thumbKnob', 'data-on': checked ? 'true' : 'false' })))
    }

    const VIEW_MARK = '__genViewConfig'
    function isV2Wire(raw) {
      if (!raw || typeof raw !== 'object') return false
      if (raw[VIEW_MARK]) return false
      if (raw.version === 2 || Array.isArray(raw.providers)) return true
      return Boolean(raw.behavior && raw.active && raw.active.image && !Array.isArray(raw.active))
    }
    function headersObjectOf(raw) {
      const out = {}
      if (Array.isArray(raw)) {
        for (const r of raw) {
          if (!r || typeof r !== 'object') continue
          const k = r.name !== undefined ? r.name : r.key
          if (k !== undefined && String(k) !== '') out[String(k)] = String(r.value == null ? '' : r.value)
        }
        return out
      }
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) if (v !== undefined && v !== null) out[k] = String(v)
      }
      return out
    }
    function headersArrayOf(raw) {
      const obj = headersObjectOf(raw)
      return Object.entries(obj).map(([name, value]) => ({ name, value }))
    }
    function detectSectionModelShape(config) {
      if (isV2Wire(config)) return 2
      for (const k of GEN_KINDS) {
        for (const p of (config && config[k] && config[k].providers) || []) {
          for (const m of (Array.isArray(p.models) ? p.models : [])) if (m && typeof m === 'object') return 2
        }
      }
      return 1
    }
    function detectWireVersion(raw) { return isV2Wire(raw) ? 2 : 1 }

    function viewSectionForKind(rawOrView, kind) {
      if (!rawOrView || typeof rawOrView !== 'object') return normalizeGenSectionFallback(kind)
      if (isV2Wire(rawOrView)) {
        const behavior = rawOrView.behavior && typeof rawOrView.behavior === 'object' ? rawOrView.behavior : {}
        const imgDef = behavior.imageDefaults && typeof behavior.imageDefaults === 'object' ? behavior.imageDefaults : {}
        const act = rawOrView.active && rawOrView.active[kind] ? rawOrView.active[kind] : {}
        const model = act.modelId !== undefined ? act.modelId : act.model
        const outputLimit = behavior.outputLimits && typeof behavior.outputLimits[kind] === 'boolean' ? behavior.outputLimits[kind] : behavior.outputLimit !== false
        return {
          providers: Array.isArray(rawOrView.providers) ? rawOrView.providers : [],
          active: { providerId: String(act.providerId || ''), model: model == null ? '' : String(model) },
          defaults: {
            ...imgDef,
            promptOptimization: imgDef.promptOptimization !== false,
            promptPresetId: imgDef.promptPresetId || '',
            promptPresets: behavior.promptPresets && typeof behavior.promptPresets === 'object' ? behavior.promptPresets : { image: [], audio: [], video: [] },
            outputLimit, proactiveRead: behavior.proactiveRead === true,
          },
          outputLimit,
        }
      }
      const sec = rawOrView[kind]
      return normalizeGenSectionFallback(kind, sec)
    }
    function normalizeGenSectionFallback(kind, raw) {
      const src = raw && typeof raw === 'object' ? raw : {}
      const providers = Array.isArray(src.providers) ? src.providers : []
      const active = src.active && typeof src.active === 'object'
        ? { providerId: String(src.active.providerId || ''), model: src.active.model == null ? (src.active.modelId == null ? '' : String(src.active.modelId)) : String(src.active.model) }
        : { providerId: '', model: '' }
      const d = src.defaults && typeof src.defaults === 'object' ? src.defaults : {}
      if (kind === 'image') {
        return {
          version: 1, providers, active,
          defaults: {
            quality: d.quality || 'high', auto: d.auto !== false, width: d.width || 1024, height: d.height || 1024,
            promptOptimization: d.promptOptimization !== false, outputLimit: d.outputLimit !== false, proactiveRead: d.proactiveRead === true,
            promptPresetId: d.promptPresetId || '',
            promptPresets: d.promptPresets && typeof d.promptPresets === 'object' ? d.promptPresets : { image: [], audio: [], video: [] },
          },
        }
      }
      return { providers, active, outputLimit: src.outputLimit !== false, defaults: { ...d, promptPresets: d.promptPresets } }
    }
    function normalizePublicConfig(wire) {
      const cfg = {
        version: wire && wire.version ? wire.version : 1,
        image: viewSectionForKind(wire, 'image'),
        audio: viewSectionForKind(wire, 'audio'),
        video: viewSectionForKind(wire, 'video'),
      }
      try { Object.defineProperty(cfg, VIEW_MARK, { value: true, enumerable: false }) } catch {}
      return cfg
    }
    function sectionOf(config, kind) {
      if (!config || typeof config !== 'object') return normalizeGenSectionFallback(kind)
      if (config[VIEW_MARK] || (config[kind] && config[kind].active && config[kind].active.model !== undefined && !isV2Wire(config) && !config.providers)) {
        const sec = config[kind] || {}
        return {
          providers: Array.isArray(sec.providers) ? sec.providers : [],
          active: sec.active ? { providerId: String(sec.active.providerId || ''), model: sec.active.model == null ? '' : String(sec.active.model) } : { providerId: '', model: '' },
          defaults: sec.defaults || normalizeGenSectionFallback(kind).defaults,
          outputLimit: sec.outputLimit !== false,
        }
      }
      return viewSectionForKind(config, kind)
    }
    function activeProviderOf(section) {
      const providers = section && Array.isArray(section.providers) ? section.providers : []
      const pid = section && section.active ? section.active.providerId : ''
      return providers.find(p => p.id === pid) || null
    }
    function isKindConfigured(config, kind) {
      const sec = sectionOf(config, kind)
      return Boolean(activeProviderOf(sec) && sec.active.model !== '')
    }
    function modelDisplayName(provider, model) {
      if (model === 'auto') return 'Auto'
      if (!model) return ''
      const names = provider && provider.names
      if (names && typeof names[model] === 'string' && names[model] !== '') return names[model]
      const arr = Array.isArray(provider && provider.models) ? provider.models : []
      const found = arr.find(m => m && typeof m === 'object' && (m.id === model || m.model === model))
      if (found && typeof found.name === 'string' && found.name) return found.name
      return String(model)
    }
    function kindTitleKey(kind) { return kind === 'audio' ? 'typeAudio' : kind === 'video' ? 'typeVideo' : 'typeImage' }
    function providerHasKey(provider, kind) {
      if (!provider) return false
      const c = provider.credentials && typeof provider.credentials === 'object' ? provider.credentials : {}
      const flag = provider.keyConfigured !== undefined ? provider.keyConfigured
        : provider.hasKey !== undefined ? provider.hasKey
        : c.keyConfigured !== undefined ? c.keyConfigured
        : c.hasKey !== undefined ? c.hasKey : c.secretKey
      return Boolean(flag) || provider.optionalKey === true || provider.auth?.mode === 'none'
    }
    function providerHealth(section, kind) {
      const p = activeProviderOf(section)
      if (!p) return { state: 'idle', health: 'none', labelKey: 'noProviderText' }
      if (providerHasKey(p, kind)) return { state: 'done', health: 'ready', labelKey: 'keyConfiguredText' }
      return { state: 'warning', health: 'missing-key', labelKey: 'keyMissingText' }
    }
    function hostnameOfBaseUrl(baseUrl) {
      const s = String(baseUrl || '').trim()
      if (!s) return ''
      return s.replace(/^https?:\/\//i, '').split('/')[0].split('?')[0] || s
    }
    function triggerInfoForKind(config, kind, t) {
      const tr = makeGenT(t, GEN_ZH)
      const sec = sectionOf(config, kind)
      const p = activeProviderOf(sec)
      const model = sec.active.model
      const configured = Boolean(p && model !== '')
      return { kind, configured, provider: p, model, label: configured ? modelDisplayName(p, model) : tr('navLabel') }
    }
    function loadPersistedKind() {
      try {
        const ls = globalThis.localStorage
        const v = ls && ls.getItem('dsh-multimodal-support:gen-kind')
        if (GEN_KINDS.includes(v)) return v
      } catch {}
      return ''
    }

    // cleanProviderForPut strips public status booleans and empty apiKey; keeps refs,
    // defaultHeaders and any non-empty plaintext apiKey for host credential storage.
    function cleanProviderForPut(provider) {
      const copy = cloneJson(provider || {}) || {}
      if (typeof copy.apiKey === 'string' && copy.apiKey.trim() === '') delete copy.apiKey
      delete copy.hasKey
      delete copy.keySource
      delete copy.keyConfigured
      delete copy.hasSecretId
      if (copy.credentials && typeof copy.credentials === 'object') {
        const refs = {}
        for (const rk of ['keyRef', 'extraRef', 'secretIdRef', 'secretKeyRef', 'apiKeyEnv']) if (typeof copy.credentials[rk] === 'string' && copy.credentials[rk]) refs[rk] = copy.credentials[rk]
        copy.credentials = refs
      }
      return copy
    }
    function cleanSectionForPut(kind, section) {
      const sec = section || {}
      const out = cloneJson(sec) || {}
      out.providers = (Array.isArray(sec.providers) ? sec.providers : []).map(p => cleanProviderForPut(p))
      out.active = sec.active ? { providerId: String(sec.active.providerId || ''), model: sec.active.model == null ? '' : String(sec.active.model) } : { providerId: '', model: '' }
      if (kind === 'image') out.defaults = { ...(sec.defaults || {}) }
      else out.outputLimit = sec.outputLimit !== false
      return out
    }

    function modelIdOf(m) {
      if (typeof m === 'string') return m
      if (m && typeof m === 'object') return String(m.id || m.model || '')
      return ''
    }
    function modelIdsOfProvider(provider) {
      return (Array.isArray(provider && provider.models) ? provider.models : []).map(modelIdOf).filter(Boolean)
    }
    function normalizeModelEntry(rawM, kind, provider) {
      const obj = rawM && typeof rawM === 'object' ? rawM : {}
      const id = modelIdOf(rawM)
      const mo = provider && provider.modelOptions ? provider.modelOptions[id] : undefined
      const opts = { ...(mo && mo.options ? mo.options : {}), ...(obj.options || {}) }
      const audioType = obj.audioType || mo?.audioType || opts.audioType || ''
      if (audioType && opts.audioType === undefined) opts.audioType = audioType
      return {
        id, model: id, name: obj.name || id,
        kind: GEN_KINDS.includes(obj.kind) ? obj.kind : kind,
        adapter: obj.adapter || obj.protocol || mo?.adapter || '',
        baseUrl: obj.baseUrl || mo?.baseUrl || '',
        headers: headersObjectOf(obj.headers || mo?.headers),
        options: opts,
        promptPresetId: String(obj.promptPresetId !== undefined ? obj.promptPresetId : (mo?.promptPresetId || '')),
        promptOptimization: obj.promptOptimization !== undefined ? obj.promptOptimization !== false : mo?.promptOptimization !== false,
        customFormat: Boolean(obj.customFormat),
        ...(audioType ? { audioType } : {}),
      }
    }
    function modelsForProviderKind(provider, kind) {
      const out = []
      for (const m of (Array.isArray(provider && provider.models) ? provider.models : [])) {
        const e = normalizeModelEntry(m, kind, provider)
        if (e.kind !== kind) continue
        if (!e.adapter) e.adapter = provider.adapter || provider.protocol || ''
        if (!e.baseUrl) e.baseUrl = provider.baseUrl || ''
        out.push(e)
      }
      return out
    }
    function serializeEditorProviders(editorProviders, shapeVersion) {
      return (Array.isArray(editorProviders) ? editorProviders : []).map(ep => {
        const p = { ...ep }
        const rawModels = Array.isArray(ep.models) ? ep.models : []
        const modelOptions = { ...(ep.modelOptions || {}) }
        if (shapeVersion === 2) {
          p.models = rawModels.map(m => {
            const e = normalizeModelEntry(m, m?.kind || 'image', ep)
            const item = {
              id: e.id, model: e.id, name: e.name || e.id, kind: e.kind,
              adapter: e.adapter, baseUrl: e.baseUrl, headers: headersArrayOf(e.headers),
              options: { ...(e.options || {}) }, customFormat: Boolean(e.customFormat),
              promptPresetId: e.promptPresetId || '', promptOptimization: e.promptOptimization !== false,
            }
            delete item.options.audioType
            if (e.audioType) item.audioType = e.audioType
            modelOptions[e.id] = {
              ...(modelOptions[e.id] || {}), options: { ...item.options },
              promptOptimization: item.promptOptimization,
              ...(item.promptPresetId ? { promptPresetId: item.promptPresetId } : {}),
            }
            return item
          })
        } else {
          p.models = rawModels.map(modelIdOf).filter(Boolean)
          for (const m of rawModels) {
            const e = normalizeModelEntry(m, m?.kind || 'image', ep)
            modelOptions[e.id] = {
              ...(modelOptions[e.id] || {}), baseUrl: e.baseUrl, headers: headersObjectOf(e.headers),
              options: { ...e.options }, promptOptimization: e.promptOptimization !== false,
              customFormat: Boolean(e.customFormat),
              ...(e.promptPresetId ? { promptPresetId: e.promptPresetId } : {}),
              ...(e.audioType ? { audioType: e.audioType } : {}),
            }
          }
        }
        p.modelOptions = modelOptions
        return cleanProviderForPut(p)
      })
    }
    function upsertModelInProviders(providers, kind, providerId, nextModel, opts = {}) {
      return (Array.isArray(providers) ? providers : []).map(p => {
        const entries = (Array.isArray(p.models) ? p.models : []).map(m => normalizeModelEntry(m, kind, p))
        if (p.id !== providerId) return { ...p, models: entries }
        let models = entries
        if (opts.isNew) models = [...entries.filter(m => m.id !== nextModel.id), nextModel]
        else {
          const origId = opts.originalId || nextModel.id
          models = entries.some(m => m.id === origId) ? entries.map(m => m.id === origId ? nextModel : m) : [...entries, nextModel]
        }
        return { ...p, models }
      })
    }

    function buildV2PutBody(patchView, prevWire) {
      const wire = prevWire || {}
      const prevView = normalizePublicConfig(wire)
      let providers = (Array.isArray(wire.providers) ? wire.providers : []).map(p => cloneJson(p))
      const nextActive = cloneJson(wire.active || { image: { providerId: '', modelId: '' }, audio: { providerId: '', modelId: '' }, video: { providerId: '', modelId: '' } }) || {}
      const nextBehavior = { ...(wire.behavior || {}) }
      if (patchView && patchView.behavior && typeof patchView.behavior === 'object' && patchView.behavior.confirmation) {
        nextBehavior.confirmation = { ...(nextBehavior.confirmation || {}), ...cloneJson(patchView.behavior.confirmation || {}) }
      }
      let nextImgDef = { ...(nextBehavior.imageDefaults || {}) }
      for (const kind of GEN_KINDS) {
        if (!Object.prototype.hasOwnProperty.call(patchView, kind)) continue
        const vs = cleanSectionForPut(kind, patchView[kind])
        const prevSec = prevView[kind]
        // Reconcile shared provider list: update/insert providers from vs.providers; drop removed ones.
        const vsIds = new Set(vs.providers.map(p => String(p.id)))
        const prevIds = new Set((prevSec.providers || []).map(p => String(p.id)))
        for (const id of prevIds) if (!vsIds.has(id)) providers = providers.filter(p => String(p.id) !== id)
        const serializedProviders = serializeEditorProviders(vs.providers.map(p => ({ ...p, models: (Array.isArray(p.models) ? p.models : []).map(m => normalizeModelEntry(m, kind, p)).filter(e => e.kind === kind) })), 2)
        for (const sp of serializedProviders) {
          const at = providers.findIndex(p => String(p.id) === String(sp.id))
          if (at === -1) {
            // Brand new provider: models normalized with current kind unless given.
            providers.push({ ...sp, models: sp.models.map(m => ({ ...m, kind: m.kind || kind })) })
          } else {
            const ex = providers[at]
            const exOther = (Array.isArray(ex.models) ? ex.models : []).filter(m => {
              const mk = m && typeof m === 'object' && m.kind ? m.kind : kind
              return mk !== kind
            })
            const newModelsForKind = sp.models.map(m => ({ ...m, kind }))
            const mergedProvider = { ...ex, ...sp }
            delete mergedProvider.modelOptions
            // Keep non-empty apiKey for credential storage; strip modelOptions noise in v2 wire.
            mergedProvider.models = [...exOther, ...newModelsForKind]
            providers[at] = mergedProvider
          }
        }
        // Reconcile active.<kind> when changed
        if (vs.active.providerId !== prevSec.active.providerId || vs.active.model !== prevSec.active.model || !nextActive[kind]) {
          nextActive[kind] = { providerId: vs.active.providerId || '', modelId: vs.active.model || '', model: vs.active.model || '' }
        }
        // Behavior toggles / defaults
        if (kind === 'image' || Object.prototype.hasOwnProperty.call(vs, 'outputLimit')) {
          const nextOut = kind === 'image' ? vs.defaults?.outputLimit !== false : vs.outputLimit !== false
          const prevOut = kind === 'image' ? prevSec.defaults?.outputLimit !== false : prevSec.outputLimit !== false
          if (nextOut !== prevOut || nextBehavior.outputLimit === undefined || (nextBehavior.outputLimits && nextBehavior.outputLimits[kind] !== nextOut)) { nextBehavior.outputLimits = { ...(nextBehavior.outputLimits || {}), [kind]: nextOut }; if (kind === 'image') nextBehavior.outputLimit = nextOut }
        }
        const prevPro = prevSec.defaults?.proactiveRead === true
        const nextPro = vs.defaults?.proactiveRead === true
        if (nextPro !== prevPro || nextBehavior.proactiveRead === undefined) nextBehavior.proactiveRead = nextPro
        const prevPresets = prevSec.defaults?.promptPresets
        if (vs.defaults?.promptPresets && JSON.stringify(vs.defaults.promptPresets) !== JSON.stringify(prevPresets)) {
          nextBehavior.promptPresets = cloneJson(vs.defaults.promptPresets)
        }
        if (vs.defaults && vs.defaults.promptOptimization !== prevSec.defaults?.promptOptimization) nextImgDef.promptOptimization = vs.defaults.promptOptimization !== false
        if (kind === 'image' && vs.defaults) {
          const { promptPresets: _pp, outputLimit: _ol, proactiveRead: _pr, ...imgRest } = vs.defaults
          nextImgDef = { ...nextImgDef, ...cloneJson(imgRest) }
        }
      }
      if (!nextBehavior.promptPresets) nextBehavior.promptPresets = prevView.image.defaults?.promptPresets || { image: [], audio: [], video: [] }
      nextBehavior.imageDefaults = nextImgDef
      return { providers, active: nextActive, behavior: nextBehavior }
    }

    function serializeViewSectionForV1(kind, viewSec) {
      const clean = cleanSectionForPut(kind, viewSec)
      clean.providers = serializeEditorProviders(clean.providers, 1)
      return clean
    }

    function createGenConfigStore(deps = {}) {
      const getFetch = () => deps.fetchImpl || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
      const initialWire = deps.initialConfig || null
      const initialWireVer = initialWire ? detectWireVersion(initialWire) : 2
      let state = {
        wire: initialWire ? cloneJson(initialWire) : null,
        wireVersion: initialWireVer,
        config: initialWire ? normalizePublicConfig(initialWire) : null,
        status: initialWire ? 'ready' : 'idle',
        error: null,
        activeKind: GEN_KINDS.includes(deps.activeKind) ? deps.activeKind : (loadPersistedKind() || 'image'),
      }
      let snapshot = state
      const listeners = new Set()
      const notify = () => { for (const fn of Array.from(listeners)) { try { fn() } catch {} } }
      const setState = patch => { state = { ...state, ...patch }; snapshot = state; notify() }
      let refreshInFlight = null

      async function doRefresh() {
        const f = getFetch()
        if (typeof f !== 'function') return snapshot
        try {
          const res = await f(GEN_CONFIG_URL, { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
          const j = await res.json()
          if (res.ok === false || !j || j.ok !== true || !j.config) throw new Error((j && j.error) || 'load failed')
          const wire = cloneJson(j.config)
          setState({ wire, wireVersion: detectWireVersion(wire), config: normalizePublicConfig(wire), status: 'ready', error: null })
        } catch (err) {
          setState({ status: state.config ? 'ready' : 'error', error: String(err && err.message || err) })
        }
        return snapshot
      }

      async function sendPut(body, nextWireOptimistic, viewFromWire) {
        const f = getFetch()
        if (typeof f !== 'function') return { ok: false, error: 'Network unavailable' }
        const prevState = { wire: snapshot.wire, wireVersion: snapshot.wireVersion, config: snapshot.config }
        setState({ wire: nextWireOptimistic, config: viewFromWire(nextWireOptimistic), error: null })
        try {
          const res = await f(GEN_CONFIG_URL, {
            method: 'PUT', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
          })
          const j = await res.json()
          if (res.ok === false || !j || j.ok !== true) throw new Error((j && j.error) || ('HTTP ' + (res.status || 500)))
          const wire = j.config ? cloneJson(j.config) : nextWireOptimistic
          setState({ wire, wireVersion: detectWireVersion(wire), config: normalizePublicConfig(wire), error: null })
          return { ok: true, config: snapshot.config }
        } catch (err) {
          const msg = String(err && err.message || err || 'Save failed')
          setState({ ...prevState, error: msg })
          return { ok: false, error: msg }
        }
      }

      const api = {
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
        getSnapshot() { return snapshot },
        getShapeVersion() { return snapshot.wireVersion === 2 ? 2 : (detectSectionModelShape(snapshot.wire || snapshot.config) || 1) },
        setActiveKind(kind) {
          if (!GEN_KINDS.includes(kind) || state.activeKind === kind) return
          try { globalThis.localStorage?.setItem('dsh-multimodal-support:gen-kind', kind) } catch {}
          setState({ activeKind: kind })
        },
        refresh() {
          if (!refreshInFlight) refreshInFlight = doRefresh().finally(() => { refreshInFlight = null })
          return refreshInFlight
        },
        async putSections(patchView) {
          const prevWire = snapshot.wire || (snapshot.wireVersion === 2 ? { version: 2, providers: [], active: {}, behavior: {} } : { version: 1, image: snapshot.config?.image, audio: snapshot.config?.audio, video: snapshot.config?.video })
          if (snapshot.wireVersion === 2 || (snapshot.wire && isV2Wire(snapshot.wire))) {
            const body = buildV2PutBody(patchView, prevWire)
            const nextWire = { ...prevWire, ...body, version: 2 }
            return sendPut(body, nextWire, w => normalizePublicConfig(w))
          }
          const cleanPatch = {}
          for (const k of Object.keys(patchView || {})) {
            if (!GEN_KINDS.includes(k)) continue
            cleanPatch[k] = serializeViewSectionForV1(k, patchView[k])
          }
          if (Object.keys(cleanPatch).length === 0) return { ok: false, error: 'No sections to save' }
          const nextWire = { ...prevWire }
          for (const k of Object.keys(cleanPatch)) nextWire[k] = cleanPatch[k]
          return sendPut(cleanPatch, nextWire, w => normalizePublicConfig(w))
        },
        putSection(kind, viewSection) {
          if (!GEN_KINDS.includes(kind)) return Promise.resolve({ ok: false, error: 'Unsupported section: ' + String(kind) })
          if (snapshot.wireVersion === 2 || (snapshot.wire && isV2Wire(snapshot.wire))) {
            return api.putSections({ [kind]: viewSection })
          }
          const sec = serializeViewSectionForV1(kind, viewSection)
          const prevWire = snapshot.wire || {}
          const nextWire = { ...prevWire, [kind]: sec }
          return sendPut({ section: kind, config: sec }, nextWire, w => normalizePublicConfig(w))
        },
      }
      return api
    }

    function nextSectionWithActive(config, kind, providerId, model) {
      const clean = cleanSectionForPut(kind, sectionOf(config, kind))
      clean.active = { providerId: String(providerId || ''), model: String(model == null ? '' : model) }
      return clean
    }
    function buildOutputLimitPatch(config, kind, value) {
      const on = Boolean(value)
      if (kind === 'image') {
        const sec = cleanSectionForPut('image', sectionOf(config, 'image'))
        return { image: { ...sec, defaults: { ...(sec.defaults || {}), outputLimit: on } } }
      }
      return { [kind]: { ...cleanSectionForPut(kind, sectionOf(config, kind)), outputLimit: on } }
    }
    function applyModelOptionsOverride(providers, activeProviderId, model, key, value) {
      return (Array.isArray(providers) ? providers : []).map(p => {
        if (!activeProviderId || p.id !== activeProviderId) return p
        const targets = model && model !== 'auto' ? [model] : (Array.isArray(p.models) ? p.models : [])
        if (targets.length === 0) return p
        const modelOptions = { ...(p.modelOptions || {}) }
        for (const m of targets) modelOptions[m] = { ...(modelOptions[m] || {}), [key]: value }
        return { ...p, modelOptions }
      })
    }
    function buildPromptOptPatch(config, kind, value) {
      const on = Boolean(value)
      const sec = cleanSectionForPut(kind, sectionOf(config, kind))
      if (kind === 'image') return { image: { ...sec, defaults: { ...(sec.defaults || {}), promptOptimization: on } } }
      const pid = sec.active.providerId
      const model = sec.active.model
      return {
        [kind]: {
          ...sec,
          defaults: { ...(sec.defaults || {}), promptOptimization: on },
          providers: applyModelOptionsOverride(sec.providers, pid, model, 'promptOptimization', on),
        },
      }
    }
    function buildPresetPatch(config, kind, presetId) {
      const pid = String(presetId || '')
      const img = cleanSectionForPut('image', sectionOf(config, 'image'))
      const nextImg = { ...img, defaults: { ...(img.defaults || {}), promptPresetId: pid } }
      if (kind === 'image') return { image: nextImg }
      const sec = cleanSectionForPut(kind, sectionOf(config, kind))
      const model = sec.active.model
      return {
        image: nextImg,
        [kind]: {
          ...sec,
          providers: applyModelOptionsOverride(sec.providers, sec.active.providerId, model, 'promptPresetId', pid),
        },
      }
    }
    function currentPromptOpt(config, kind) {
      const sec = sectionOf(config, kind)
      if (kind === 'image') return sec.defaults?.promptOptimization !== false
      const p = activeProviderOf(sec)
      const entry = p && p.modelOptions && sec.active.model ? p.modelOptions[sec.active.model] : undefined
      if (entry && entry.promptOptimization !== undefined) return entry.promptOptimization !== false
      if (sec.defaults && sec.defaults.promptOptimization !== undefined) return sec.defaults.promptOptimization !== false
      return true
    }
    function currentOutputLimit(config, kind) {
      const sec = sectionOf(config, kind)
      return kind === 'image' ? sec.defaults?.outputLimit !== false : sec.outputLimit !== false
    }
    function currentPresetId(config, kind) {
      const sec = sectionOf(config, kind)
      const p = activeProviderOf(sec)
      const entry = p && p.modelOptions && sec.active.model ? p.modelOptions[sec.active.model] : undefined
      const id = entry && entry.promptPresetId ? entry.promptPresetId : sectionOf(config, 'image').defaults?.promptPresetId
      return id ? String(id) : ''
    }
    function presetsForKind(config, kind) {
      const lib = sectionOf(config, 'image').defaults?.promptPresets
      const list = lib && Array.isArray(lib[kind]) ? lib[kind] : []
      return list.filter(p => p && p.id)
    }
    function promptGuideSummary(kind, provider, model, entry, defaults) {
      if (entry && typeof entry.promptGuide === 'string' && entry.promptGuide.trim()) return entry.promptGuide.trim()
      const m = String(model || '').toLowerCase()
      const proto = String(provider?.protocol || provider?.adapter || '').toLowerCase()
      let base = ''
      if (kind === 'image') {
        if (m.includes('gpt-image')) base = '自然语言按场景→主体→细节→约束书写，英文优先，不使用 negative prompt。'
        else if (m.includes('nano-banana') || proto.includes('gemini')) base = '自然语言叙事、正向描述主体与画面关系，中英皆可。'
        else if (m.includes('seedream') || m.includes('qwen')) base = '简洁中文自然语言，写清主体、动作与环境，可使用 negative prompt。'
        else if (m.includes('flux')) base = '英文自然语言段落，主体与动作前置（约 30–80 词），不使用 negative prompt。'
        else base = '自然语言写清主体、动作、环境、风格、光影与构图；中英皆可。'
      } else if (kind === 'video') {
        base = '描述主体、动作、场景与镜头变化；按片长安排动作顺序，原样保留指定台词、文字与限制。'
      } else {
        const at = String(entry?.audioType || provider?.audioType || '').toLowerCase()
        if (at === 'music' || m.includes('music')) base = '写清曲风、情绪、速度、主要乐器与人声需求，歌词逐字保留。'
        else if (at === 'sound' || at === 'sfx' || m.includes('effect')) base = '描述声源、材质、空间距离、起音与尾声，按时间顺序组织。'
        else base = 'prompt 放实际要说的台词并逐字保留语言与标点；语气、情绪按当前模型支持的写法说明。'
      }
      return base
    }

    // Opens the DSH Settings modal on a registered settings.section entry.
    // Uses the documented slot DOM seam ([data-slot="sidebar.settings"],
    // [data-shortcut-modal="settings"]) plus slots.entries order/labels so it
    // works for both built-in ids ('models') and our generation section ids.
    function createSettingsOpener(getEntries, getDocument) {
      const docOf = () => {
        if (typeof getDocument === 'function') return getDocument()
        return typeof document !== 'undefined' ? document : undefined
      }
      const resolveText = label => {
        try { return typeof label === 'function' ? label() : (label == null ? '' : String(label)) } catch { return '' }
      }
      function trySelect(sectionId) {
        const doc = docOf()
        if (!doc || typeof doc.querySelector !== 'function') return false
        const dialog = doc.querySelector('[data-shortcut-modal="settings"]')
        if (!dialog || typeof dialog.querySelectorAll !== 'function') return false
        let rows = []
        try { rows = (typeof getEntries === 'function' ? getEntries() : []) || [] } catch {}
        // slots.entries() wraps registration options in { options }, unwrap to id/order/label.
        rows = rows.map(r => (r && r.options && r.id === undefined) ? r.options : r).filter(r => r && r.id != null)
        rows = rows.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
        const idx = rows.findIndex(r => r.id === sectionId)
        const wantedLabel = idx >= 0 ? resolveText(rows[idx].label) : ''
        const buttons = Array.from(dialog.querySelectorAll('nav button, nav [role="tab"], [role="tablist"] button, [role="tablist"] [role="tab"]'))
        let target = idx >= 0 ? buttons[idx] : undefined
        const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()
        if (!target && wantedLabel) {
          const want = norm(wantedLabel)
          target = buttons.find(b => norm(b.textContent) === want
            || norm(b.getAttribute && b.getAttribute('aria-label')) === want)
        }
        if (target && typeof target.click === 'function') { target.click(); return true }
        return false
      }
      return function openSettings(sectionId) {
        const targetId = sectionId || 'models'
        if (trySelect(targetId)) return { ok: true }
        const doc = docOf()
        if (doc && typeof doc.querySelector === 'function') {
          const launcher = doc.querySelector('[data-slot="sidebar.settings"] button[aria-haspopup="dialog"]')
            || doc.querySelector('button[aria-haspopup="dialog"]')
          if (launcher && typeof launcher.click === 'function') launcher.click()
        }
        const delays = [30, 100, 250, 500, 900]
        for (const d of delays) {
          const timerFn = typeof setTimeout === 'function' ? setTimeout : null
          if (timerFn) timerFn(() => { trySelect(targetId) }, d)
        }
        return { ok: true, pending: true }
      }
    }

    function restoreFocusLater(elRef) {
      const run = () => { try { elRef.current?.focus?.() } catch {} }
      if (typeof queueMicrotask === 'function') queueMicrotask(run)
      else if (typeof setTimeout === 'function') setTimeout(run, 0)
    }

    // Shared single-layer kind menu model and JSX. Both the standalone per-kind
    // seat and the composer panel's drilled kind pane render this exact menu:
    // Auto row on top of model rows, providers MenuGroup, >4 search, manage footer.
    function kindMenuView(config, kind, query, t) {
      const sec = sectionOf(config, kind)
      const active = sec.active
      const providerGroups = (sec.providers || []).map(p => ({
        provider: p,
        entries: modelsForProviderKind(p, kind),
      })).filter(g => g.entries.length > 0)
      const modelTotal = providerGroups.reduce((acc, g) => acc + g.entries.length, 0)
      const showSearch = modelTotal > 4
      const q = String(query || '').trim().toLowerCase()
      const visibleGroups = providerGroups.map(g => ({
        provider: g.provider,
        entries: q ? g.entries.filter(e => e.id.toLowerCase().includes(q) || modelDisplayName(g.provider, e.id).toLowerCase().includes(q)) : g.entries,
      })).filter(g => g.entries.length > 0)
      const flatVisible = visibleGroups.flatMap(g => g.entries.map(e => ({ providerId: g.provider.id, model: e.id })))
      const activeProvider = activeProviderOf(sec)
      const configured = Boolean(activeProvider && active.model !== '')
      const unconfiguredLabel = kind === 'audio' ? t('emptyLabelAudio') : kind === 'video' ? t('emptyLabelVideo') : t('emptyLabelImage')
      const triggerLabel = active.model === 'auto' ? t('auto') : (configured ? modelDisplayName(activeProvider, active.model) : unconfiguredLabel)
      return { sec, active, providerGroups, modelTotal, showSearch, visibleGroups, flatVisible, activeProvider, configured, triggerLabel }
    }

    function renderKindMenuScroll(opts) {
      const { kind, view, t, query, onQuery, onChooseModel } = opts
      const { active, providerGroups, modelTotal, showSearch, visibleGroups } = view
      const modelRowNode = (p, entry) => {
        const selected = active.providerId === p.id && active.model === entry.id
        return h('button', {
          key: p.id + '/' + entry.id, type: 'button', role: 'menuitemradio', 'aria-checked': selected,
          className: 'mmgen-opt', 'data-gen-model-row': p.id + '/' + entry.id, title: String(entry.id),
          onClick: () => onChooseModel(p.id, entry.id),
        },
          h('span', { className: 'mmgen-grow' }, modelDisplayName(p, entry.id)),
          h('span', { className: 'mmgen-check' }, selected ? h(CheckNode) : null))
      }
      const groupNodes = visibleGroups.map(g => {
        const rows = g.entries.map(e => modelRowNode(g.provider, e))
        return MenuGroup
          ? h(MenuGroup, { key: g.provider.id, label: g.provider.name || g.provider.id }, ...rows)
          : h('div', { key: g.provider.id, 'data-menu-group': g.provider.name || g.provider.id },
              h('div', { className: 'mmgen-groupTitle' }, g.provider.name || g.provider.id), ...rows)
      })
      const autoSelected = active.model === 'auto'
      const autoPid = providerGroups.some(g => g.provider.id === active.providerId) ? active.providerId : (providerGroups[0] ? providerGroups[0].provider.id : '')
      const searchBlock = showSearch ? h('div', { className: 'mmgen-searchRow' },
        h('input', {
          ref: opts.searchRef, type: 'text', role: 'searchbox', className: 'mmgen-search',
          'data-gen-search': '1', placeholder: t('searchPlaceholder'), 'aria-label': t('searchPlaceholder'),
          value: query, onChange: e => onQuery(e.target.value),
        })) : null
      const autoRow = h('div', { className: 'mmgen-autoWrap' },
        h('button', {
          type: 'button', role: 'menuitemradio', 'aria-checked': autoSelected, className: 'mmgen-opt', 'data-gen-auto': '1',
          disabled: !autoPid, onClick: () => onChooseModel(autoPid, 'auto'),
        },
          h('span', { className: 'mmgen-grow' }, t('auto')),
          h('span', { className: 'mmgen-check' }, autoSelected ? h(CheckNode) : null)))
      return h('div', { className: 'mmgen-scroll' },
        searchBlock,
        autoRow,
        modelTotal === 0 ? h('div', { className: 'mmgen-guideBox', role: 'status' }, t('emptyModels')) : null,
        ...groupNodes)
    }

    function renderKindMenuFooter(kind, t, onManage, onBack) {
      return h('div', { className: 'mmgen-menuFoot' },
        onBack ? h('button', { type: 'button', role: 'menuitem', className: 'mmgen-cell mmgen-footItem', 'data-gen-panel-back': '1', onClick: onBack },
          h('span', { className: 'mmgen-grow' }, t('back'))) : null,
        h('button', { type: 'button', role: 'menuitem', className: 'mmgen-cell mmgen-footItem', 'data-gen-manage': kind, onClick: onManage },
          h('span', { className: 'mmgen-grow' }, t('manageInSettings'))))
    }

    function measureSeatMenuPos(triggerRef, setMenuPos) {
      try {
        const rect = triggerRef.current && typeof triggerRef.current.getBoundingClientRect === 'function' ? triggerRef.current.getBoundingClientRect() : null
        const vw = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1200
        const vh = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 800
        if (rect) setMenuPos({ left: Math.max(8, Math.min(Math.round(rect.left), Math.max(8, vw - 292))), bottom: Math.max(8, Math.round(vh - rect.top + 8)) })
      } catch {}
    }

    // Standalone single-kind generation seat (kept exported for embedders).
    function GenerationModelSeat(props) {
      const kind = GEN_KINDS.includes(props.kind) ? props.kind : 'image'
      const store = props.store || getGenerationStore()
      const snap = React.useSyncExternalStore(cb => store.subscribe(cb), () => store.getSnapshot())
      const config = snap.config || normalizePublicConfig({})
      const t = makeGenT(props.t, GEN_ZH)
      const useFx = React.useEffect || (() => {})
      const [open, setOpen] = React.useState(false)
      const [query, setQuery] = React.useState('')
      const [highlightIdx, setHighlightIdx] = React.useState(0)
      const [toast, setToast] = React.useState(null)
      const [selectionFocus, setSelectionFocus] = React.useState(false)
      const [menuPos, setMenuPos] = React.useState({ left: 12, bottom: 88 })
      const toastSeqRef = React.useRef(0)
      const rootRef = React.useRef(null)
      const triggerRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const searchRef = React.useRef(null)
      const focusOnOpenRef = React.useRef(false)
      const Portal = typeof props.useDocumentPortal === 'function' ? props.useDocumentPortal() : null
      const view = kindMenuView(config, kind, query, t)
      const { configured, triggerLabel, flatVisible, showSearch } = view

      useFx(() => { store.refresh().catch(() => {}) }, [])
      useFx(() => {
        if (!open || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
        const closeOutside = event => {
          const target = event && event.target
          try {
            if (target && rootRef.current && typeof rootRef.current.contains === 'function' && rootRef.current.contains(target)) return
            if (target && menuRef.current && typeof menuRef.current.contains === 'function' && menuRef.current.contains(target)) return
          } catch {}
          setOpen(false)
        }
        document.addEventListener('pointerdown', closeOutside)
        document.addEventListener('mousedown', closeOutside)
        return () => {
          try { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('mousedown', closeOutside) } catch {}
        }
      }, [open])
      useFx(() => {
        if (!open || !focusOnOpenRef.current) return
        focusOnOpenRef.current = false
        try {
          if (showSearch && searchRef.current && typeof searchRef.current.focus === 'function') { searchRef.current.focus(); return }
          const checked = menuRef.current && typeof menuRef.current.querySelector === 'function' ? menuRef.current.querySelector('[role="menuitemradio"][aria-checked="true"]') : null
          const target = checked || menuRef.current || triggerRef.current
          target && target.focus && target.focus()
        } catch {}
      }, [open])

      const closeMenu = restore => {
        setOpen(false)
        setQuery('')
        setHighlightIdx(0)
        if (restore) { setSelectionFocus(true); restoreFocusLater(triggerRef) }
      }
      const reportPut = promise => Promise.resolve(promise).then(r => {
        if (!r || r.ok === false) setToast({ seq: ++toastSeqRef.current, text: t('saveFailedToast', { message: r && r.error || t('saveFailed') }) })
        return r
      }).catch(err => setToast({ seq: ++toastSeqRef.current, text: t('saveFailedToast', { message: String(err && err.message || err) }) }))
      const chooseModel = (providerId, model) => {
        reportPut(store.putSection(kind, nextSectionWithActive(config, kind, providerId, model)))
        closeMenu(true)
      }
      const showMenu = () => {
        setSelectionFocus(false)
        setQuery('')
        setHighlightIdx(0)
        measureSeatMenuPos(triggerRef, setMenuPos)
        focusOnOpenRef.current = true
        setOpen(true)
        store.refresh().catch(() => {})
      }
      const openManage = () => {
        if (store && typeof store.setActiveKind === 'function') store.setActiveKind(kind)
        closeMenu(false)
        if (typeof props.openSettings === 'function') props.openSettings(GEN_SECTION_ID[kind])
      }
      const moveMenuFocus = offset => {
        try {
          const list = Array.from(menuRef.current && typeof menuRef.current.querySelectorAll === 'function' ? menuRef.current.querySelectorAll('button[role="menuitem"]:not([disabled]), button[role="menuitemradio"]:not([disabled])') : [])
          if (!list.length) return
          const activeEl = typeof document !== 'undefined' ? document.activeElement : null
          const at = list.indexOf(activeEl)
          const next = at === -1 ? (offset > 0 ? 0 : list.length - 1) : (at + offset + list.length) % list.length
          list[next] && list[next].focus && list[next].focus()
        } catch {}
      }
      const onRootKeyDown = event => {
        if (event && event.nativeEvent && event.nativeEvent.isComposing) return
        if (event.key === 'Escape' && open) { event.preventDefault(); closeMenu(true); return }
        if (!open) return
        const isSearch = event.target === searchRef.current || (event.target && event.target.getAttribute && event.target.getAttribute('data-gen-search') === '1')
        if (isSearch && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault()
          if (flatVisible.length) setHighlightIdx(prev => (prev + (event.key === 'ArrowDown' ? 1 : -1) + flatVisible.length) % flatVisible.length)
          return
        }
        if (isSearch && event.key === 'Enter' && flatVisible.length) {
          event.preventDefault()
          const pick = flatVisible[Math.min(highlightIdx, flatVisible.length - 1)]
          if (pick) chooseModel(pick.providerId, pick.model)
          return
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); moveMenuFocus(event.key === 'ArrowDown' ? 1 : -1) }
      }


      const menuBody = h(MenuSurface || 'div', {
        ref: menuRef, id: 'mmgen-menu-' + kind, className: 'mmgen-menu',
        style: { position: 'fixed', left: menuPos.left, right: 'auto', bottom: menuPos.bottom, top: 'auto' },
        role: 'menu', 'aria-label': t(kindTitleKey(kind)), 'data-gen-kind-menu': kind, tabIndex: -1,
      },
        renderKindMenuScroll({ kind, view, t, query, searchRef, onQuery: v => { setQuery(v); setHighlightIdx(0) }, onChooseModel: chooseModel }),
        renderKindMenuFooter(kind, t, openManage, null))

      const triggerButton = h('button', {
        ref: triggerRef, type: 'button', className: 'mmgen-trigger', 'data-gen-seat-trigger': kind, 'data-kind': kind,
        'data-configured': configured ? 'true' : 'false',
        'aria-label': triggerLabel, 'aria-haspopup': 'menu', 'aria-expanded': open, title: triggerLabel,
        'data-selection-focus': selectionFocus ? '' : undefined,
        onBlur: () => setSelectionFocus(false),
        onClick: () => { if (open) closeMenu(true); else showMenu() },
      },
        h(GenKindIcon, { kind, size: 16 }),
        h('span', { className: 'mmgen-triggerLabel' }, triggerLabel),
        !configured ? h(StateDotNode, { state: 'warning', className: 'mmgen-warnDot' }) : null,
        h('span', { className: 'mmgen-chevron' + (open ? ' mmgen-chevronOpen' : ''), 'data-open': open ? 'true' : 'false' }, h(ChevronDownNode, { size: 12 })))

      return h('div', {
        ref: rootRef, className: 'mmgen-root', 'data-gen-seat': kind, onKeyDown: onRootKeyDown,
        onBlur: event => {
          const next = event && event.relatedTarget
          if (!next) return
          try { if (rootRef.current && rootRef.current.contains && rootRef.current.contains(next)) return; if (menuRef.current && menuRef.current.contains && menuRef.current.contains(next)) return } catch {}
          if (open) closeMenu(false)
        },
      },
        h('style', null, GEN_UI_CSS),
        triggerButton,
        open ? (Portal ? h(Portal, null, menuBody) : menuBody) : null,
        toast !== null ? h(ToastNode, { key: toast.seq, toastKey: toast.seq, text: toast.text, anchor: null, onDone: () => setToast(null) }) : null)
    }

    const CONFIRM_CARD_CSS = [
      '.mmconfirm-root{box-sizing:border-box;width:100%;max-width:100%;margin:0 auto;padding:14px 16px;display:flex;flex-direction:column;gap:12px;border:0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.35));border-radius:var(--dsw-radius-lg, 10px);background:var(--dsw-alias-bg-layer-1, #1f2026);box-shadow:var(--dsw-elevation-prominent, 0 8px 28px rgba(0,0,0,0.28));color:var(--dsw-alias-label-primary, #f3f4f6);font-size:13px;line-height:20px;overflow-wrap:anywhere;outline:none}',
      '.mmconfirm-root:focus-visible{border-color:var(--dsw-alias-state-business-primary, #4f7cff)}',
      '.mmconfirm-topbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary, #b8bcc6)}',
      '.mmconfirm-actionBadge{display:inline-flex;align-items:center;padding:1px 8px;border:0.5px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.4));border-radius:var(--dsw-radius-sm, 6px);background:var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.1));color:var(--dsw-alias-label-primary, #f3f4f6);font-size:12px;line-height:18px;font-weight:500}',
      '.mmconfirm-title{margin:0;font-size:18px;line-height:26px;font-weight:600;color:var(--dsw-alias-label-primary, #f3f4f6)}',
      '.mmconfirm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}',
      '.mmconfirm-cell{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:var(--dsw-radius-md, 8px);background:var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.1));min-width:0}',
      '.mmconfirm-cellLabel{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary, #9aa0ab)}',
      '.mmconfirm-cellVal{font-size:14px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary, #f3f4f6);overflow-wrap:anywhere}',
      '.mmconfirm-warnBox{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:var(--dsw-radius-md, 8px);border:0.5px solid var(--dsw-alias-state-warn-label, #d97706);background:var(--dsw-alias-state-warn-bg, rgba(217,119,6,0.12));min-width:0}',
      '.mmconfirm-warnTitle{font-size:14px;line-height:20px;font-weight:600;color:var(--dsw-alias-state-warn-label, #d97706)}',
      '.mmconfirm-warnHint{font-size:12px;line-height:17px;color:var(--dsw-alias-state-warn-label, #d97706)}',
      '.mmconfirm-timeoutTxt{font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary, #e5e7eb);font-weight:500}',
      '.mmconfirm-prefRow{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary, #b8bcc6)}',
      '.mmconfirm-tasks{display:flex;flex-direction:column;gap:6px}',
      '.mmconfirm-taskRow{display:flex;flex-direction:column;gap:5px;padding:8px 10px;border-radius:var(--dsw-radius-md, 8px);border:0.5px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.22))}',
      '.mmconfirm-taskLine{display:flex;align-items:flex-start;gap:8px;min-width:0}',
      '.mmconfirm-taskIdx{flex:none;font-size:12px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-secondary, #b8bcc6)}',
      '.mmconfirm-taskPrompt{flex:1;min-width:0;color:var(--dsw-alias-label-primary, #f3f4f6);font-size:13px;line-height:20px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-wrap}',
      '.mmconfirm-taskTags{display:flex;flex-wrap:wrap;gap:4px}',
      '.mmconfirm-miniTag{display:inline-flex;align-items:center;padding:0 6px;border-radius:var(--dsw-radius-xs, 4px);background:var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.12));color:var(--dsw-alias-label-secondary, #c0c4ce);font-size:11px;line-height:17px}',
      '.mmconfirm-foldBtn{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border:0.5px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.35));border-radius:var(--dsw-radius-sm, 6px);background:transparent;color:var(--dsw-alias-label-primary, #eceef2);font-family:inherit;font-size:12px;line-height:18px;font-weight:500;cursor:pointer}',
      '.mmconfirm-foldBtn:hover{background:var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.14))}',
      '.mmconfirm-foldBtn:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4f7cff))}',
      '.mmconfirm-chevClosed{transform:rotate(-90deg)}',
      '.mmconfirm-detailPanel{display:flex;flex-direction:column;gap:10px;margin-top:8px;padding:10px;border-radius:var(--dsw-radius-md, 8px);border:0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.3));background:var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.08))}',
      '.mmconfirm-taskBlock{display:flex;flex-direction:column;gap:6px}',
      '.mmconfirm-taskBlockTitle{font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary, #c4c8d2)}',
      '.mmconfirm-fullPrompt{max-height:220px;overflow:auto;padding:8px 10px;border-radius:var(--dsw-radius-sm, 6px);background:var(--dsw-alias-bg-layer-1, #1f2026);white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;line-height:19px;color:var(--dsw-alias-label-primary, #f3f4f6)}',
      '.mmconfirm-paramLine{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary, #c8ccd4);overflow-wrap:anywhere}',
      '.mmconfirm-note{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary, #a3a8b3)}',
      '.mmconfirm-pre{margin:0;max-height:260px;overflow:auto;padding:8px 10px;border-radius:var(--dsw-radius-sm, 6px);background:var(--dsw-alias-markdown-code-block, #15161b);font-size:11px;line-height:17px;color:var(--dsw-alias-label-primary, #f3f4f6);white-space:pre}',
      '.mmconfirm-fallbackDetail{margin:0;max-height:200px;overflow:auto;padding:8px 10px;border-radius:var(--dsw-radius-sm, 6px);background:var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.1));white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary, #d0d4dc)}',
      '.mmconfirm-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;padding-top:2px}',
      '.mmconfirm-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:32px;padding:0 14px;border-radius:var(--dsw-radius-md, 8px);font-family:inherit;font-size:13px;line-height:20px;font-weight:500;cursor:pointer}',
      '.mmconfirm-btnPrimary{border:none;background:var(--dsw-alias-button-primary-fill, #f4f4f5);color:var(--dsw-alias-label-primary-foreground, #18181b)}',
      '.mmconfirm-btnPrimary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover, #e4e4e7)}',
      '.mmconfirm-btnSecondary{border:0.5px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.45));background:transparent;color:var(--dsw-alias-label-primary, #f3f4f6)}',
      '.mmconfirm-btnSecondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.14))}',
      '.mmconfirm-btn:disabled{opacity:0.55;cursor:default}',
      '.mmconfirm-btn:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4f7cff))}',
      '.mmconfirm-errTxt{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary, #ef4444)}',
      '@media(max-width:520px){.mmconfirm-grid{grid-template-columns:minmax(0,1fr)}.mmconfirm-root{padding:12px}}',
    ].join('')

    function confirmPromptSummary(text) {
      const s = String(text || '').replace(/[ \t]+\n/g, '\n').trim()
      return s.length > 160 ? s.slice(0, 160).trimEnd() + '…' : s
    }

    function GenerationConfirmCard(props) {
      const useFx = React.useEffect || (() => {})
      const t = makeGenT(props.t, GEN_ZH)
      const isZh = t('mmLocaleTag') !== 'en'
      const pi = props.matched || props.pendingInteraction || null
      const q = pi && Array.isArray(pi.questions) ? pi.questions[0] : null
      const qId = q && typeof q.id === 'string' ? q.id : ''

      const [info, setInfo] = React.useState(null)
      const [loading, setLoading] = React.useState(true)
      const [showDetail, setShowDetail] = React.useState(false)
      const [showRaw, setShowRaw] = React.useState(false)
      const [submitting, setSubmitting] = React.useState(null)
      const [submitErr, setSubmitErr] = React.useState('')

      useFx(() => {
        let alive = true
        setShowDetail(false); setShowRaw(false); setSubmitting(null); setSubmitErr(''); setInfo(null); setLoading(true)
        if (!qId) { setLoading(false); return () => { alive = false } }
        const f = typeof props.fetchImpl === 'function' ? props.fetchImpl
          : (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null)
        if (typeof f !== 'function') { setLoading(false); return () => { alive = false } }
        f('/api/dsh-multimodal-support/confirmations/' + encodeURIComponent(qId), { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
          .then(res => (res && typeof res.json === 'function') ? res.json().then(b => ({ ok: res.ok !== false && b && b.ok === true, b })) : { ok: false, b: null })
          .then(({ ok, b }) => {
            if (!alive) return
            if (ok && b.confirmation && typeof b.confirmation === 'object') setInfo(b.confirmation)
            setLoading(false)
          })
          .catch(() => { if (alive) { setInfo(null); setLoading(false) } })
        return () => { alive = false }
      }, [qId, props.fetchImpl])

      const tasks = info && Array.isArray(info.tasks) ? info.tasks : []
      const kind = info && info.toolName ? (/video/i.test(info.toolName) ? 'video' : /audio|tts|speech/i.test(info.toolName) ? 'audio' : 'image') : (/video/i.test(String(q && q.detail || '') + String(q && q.question || '')) ? 'video' : 'image')
      const count = info && Number.isFinite(Number(info.count)) ? Number(info.count) : (tasks.length > 1 ? tasks.length : 1)
      const actionText = info ? (isZh ? (info.actionZh || info.actionEn || '') : (info.actionEn || info.actionZh || '')) : ''
      const badgeText = actionText || (q && q.header) || t('cfFallbackBadge')
      const titleKey = kind === 'video' ? 'cfTitleVideo' : kind === 'audio' ? 'cfTitleAudio' : 'cfTitleImage'
      const titleText = info ? t(titleKey, { n: count }) : (q && (q.question || q.header)) || t('cfWaitConfirm')
      const modelStr = info ? ((info.providerName || info.providerId || '') + ((info.providerName || info.providerId) ? ' / ' : '') + (isZh ? (info.modelZh || info.model || '') : (info.modelEn || info.modelZh || info.model || ''))) : '—'
      const countUnit = kind === 'video' ? t('cfUnitVideo') : kind === 'audio' ? t('cfUnitAudio') : t('cfUnitImage')
      const countText = isZh ? (countUnit ? count + ' ' + countUnit : String(count)) : String(count)
      const timeoutSec = info && info.timeoutSeconds !== undefined && info.timeoutSeconds !== null ? Number(info.timeoutSeconds) : 120
      const timeoutText = timeoutSec > 0 ? t('cfTimeoutAfter', { n: timeoutSec }) : t('cfTimeoutNever')
      const showCost = !info || info.showCost !== false
      const pricingOk = Boolean(info && info.pricing && info.pricing.configured)
      const priceText = info && info.pricing ? (isZh ? (info.pricing.textZh || info.pricing.textEn || '') : (info.pricing.textEn || info.pricing.textZh || '')) : ''
      const prefsRaw = info && info.preferences && typeof info.preferences === 'object' && !info.preferences.skipped ? info.preferences : null
      const prefChips = prefsRaw ? Object.entries(prefsRaw).filter(([k, v]) => k !== 'skipped' && v !== undefined && v !== null && v !== '').slice(0, 5).map(([k, v]) => k + ': ' + (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v))) : []

      const decide = allow => {
        if (submitting) return
        const target = (props.matched && typeof props.matched.answer === 'function') ? props.matched
          : (pi && typeof pi.answer === 'function' ? pi : null)
        if (!target || !qId) { setSubmitErr(t('cfSubmitFailed')); return }
        setSubmitting(allow ? 'allow' : 'reject')
        setSubmitErr('')
        let p
        try { p = target.answer({ answers: [{ id: qId, selected: [allow ? '允许执行' : '拒绝'] }] }) } catch { setSubmitting(null); setSubmitErr(t('cfSubmitFailed')); return }
        Promise.resolve(p).then(res => {
          if (res === false) { setSubmitting(null); setSubmitErr(t('cfSubmitFailed')) }
        }).catch(() => { setSubmitting(null); setSubmitErr(t('cfSubmitFailed')) })
      }
      const onRootKeyDown = e => {
        if (!e || submitting) return
        const tag = String(e.target && e.target.tagName || '').toLowerCase()
        if (e.key === 'Escape') {
          if (['input', 'textarea', 'select'].includes(tag)) return
          e.preventDefault?.()
          decide(false)
          return
        }
        if (e.key === 'Enter') {
          if (['input', 'textarea', 'select', 'button'].includes(tag)) return
          e.preventDefault?.()
          decide(true)
        }
      }

      const detailBlocks = info ? tasks.map((task, i) => {
        const rawPrompt = String(task.prompt || '')
        const shownPrompt = info.showFullPrompt === false && rawPrompt.length > 160 ? rawPrompt.slice(0, 160).trimEnd() + '…' : rawPrompt
        const refs = Array.isArray(task.refs) ? task.refs : []
        const refText = refs.map(r => {
          const lbl = isZh ? (r.labelZh || r.labelEn || r.kind || '') : (r.labelEn || r.labelZh || r.kind || '')
          const names = Array.isArray(r.names) && r.names.length ? r.names.join(', ') : ''
          return names ? lbl + ' (' + names + ')' : lbl
        }).filter(Boolean).join(' · ')
        const lines = [
          task.size ? h('div', { key: 'sz', className: 'mmconfirm-paramLine' }, t('cfSizeTag') + ': ' + task.size) : null,
          task.quality ? h('div', { key: 'ql', className: 'mmconfirm-paramLine' }, t('cfQualityTag') + ': ' + task.quality) : null,
          task.options && Object.keys(task.options).length ? h('div', { key: 'op', className: 'mmconfirm-paramLine' }, t('cfParamsLabel') + ' (options): ' + JSON.stringify(task.options)) : null,
          task.params && Object.keys(task.params).length ? h('div', { key: 'pr', className: 'mmconfirm-paramLine' }, t('cfParamsLabel') + ': ' + JSON.stringify(task.params)) : null,
          info.showRefs !== false && refText ? h('div', { key: 'rf', className: 'mmconfirm-paramLine', 'data-confirm-refs': '1' }, t('cfRefsLabel') + ': ' + refText) : null,
        ].filter(Boolean)
        return h('div', { key: 'td-' + i, className: 'mmconfirm-taskBlock' },
          tasks.length > 1 ? h('div', { className: 'mmconfirm-taskBlockTitle' }, '#' + (i + 1)) : null,
          h('div', { className: 'mmconfirm-fullPrompt', 'data-confirm-full-prompt': String(i) }, shownPrompt),
          ...lines)
      }) : []

      const taskSummaryNodes = tasks.map((task, i) => {
        const lineKids = [h('div', { key: 'p', className: 'mmconfirm-taskPrompt' }, confirmPromptSummary(task.prompt))]
        if (tasks.length > 1) lineKids.unshift(h('span', { key: 'idx', className: 'mmconfirm-taskIdx' }, '#' + (i + 1)))
        const tagKids = []
        if (task.size) tagKids.push(h('span', { key: 'sz', className: 'mmconfirm-miniTag', 'data-task-size': '1' }, String(task.size)))
        if (task.quality) tagKids.push(h('span', { key: 'ql', className: 'mmconfirm-miniTag', 'data-task-quality': '1' }, String(task.quality)))
        const children = [h('div', { key: 'l', className: 'mmconfirm-taskLine' }, ...lineKids)]
        if (tagKids.length) children.push(h('div', { key: 'tags', className: 'mmconfirm-taskTags' }, ...tagKids))
        return h('div', { key: 't-' + i, className: 'mmconfirm-taskRow', 'data-confirm-task': String(i) }, ...children)
      })
      const detailToggleBtn = h('button', { type: 'button', className: 'mmconfirm-foldBtn', 'data-confirm-toggle-detail': '1', 'aria-expanded': showDetail, onClick: () => { const next = !showDetail; setShowDetail(next); if (!next) setShowRaw(false) } },
        h(ChevronDownNode, { size: 12, className: showDetail ? '' : 'mmconfirm-chevClosed' }), h('span', null, t('cfViewDetail')))
      const rawToggleBtn = h('button', { type: 'button', className: 'mmconfirm-foldBtn', 'data-confirm-toggle-raw': '1', 'aria-expanded': showRaw, onClick: () => setShowRaw(v => !v) },
        h(ChevronDownNode, { size: 12, className: showRaw ? '' : 'mmconfirm-chevClosed' }), h('span', null, t('cfRawJson')))
      const detailPanel = showDetail ? h('div', { className: 'mmconfirm-detailPanel', 'data-confirm-detail-panel': '1' },
        ...detailBlocks,
        h('p', { className: 'mmconfirm-note', 'data-confirm-bg-note': '1' }, t('cfBgNote')),
        rawToggleBtn,
        showRaw ? h('pre', { className: 'mmconfirm-pre', 'data-confirm-raw-json': '1' }, JSON.stringify(tasks.map(task => task ? (task.rawArgs ?? null) : null), null, 2)) : null) : null
      const foldSection = info ? h('div', null, detailToggleBtn, detailPanel) : null
      const prefChipNodes = prefChips.map((txt, i) => h('span', { key: i, className: 'mmconfirm-miniTag', 'data-pref-chip': '1' }, txt))
      const gridNode = info ? h('div', { className: 'mmconfirm-grid' },
        h('div', { className: 'mmconfirm-cell' }, h('span', { className: 'mmconfirm-cellLabel' }, t('cfModelLabel')), h('span', { className: 'mmconfirm-cellVal', 'data-confirm-model': '1' }, modelStr)),
        h('div', { className: 'mmconfirm-cell' }, h('span', { className: 'mmconfirm-cellLabel' }, t('cfCountLabel')), h('span', { className: 'mmconfirm-cellVal', 'data-confirm-count': '1' }, countText)),
        !showCost ? null : (pricingOk
          ? h('div', { className: 'mmconfirm-cell' }, h('span', { className: 'mmconfirm-cellLabel' }, t('cfCostLabel')), h('span', { className: 'mmconfirm-cellVal', 'data-confirm-cost': '1' }, priceText))
          : h('div', { className: 'mmconfirm-warnBox', 'data-confirm-pricing-warning': '1' }, h('span', { className: 'mmconfirm-warnTitle' }, t('cfNoPriceTitle')), h('span', { className: 'mmconfirm-warnHint' }, t('cfNoPriceHint')))),
        h('div', { className: 'mmconfirm-cell' }, h('span', { className: 'mmconfirm-cellLabel' }, t('cfTimeoutLabel')), h('span', { className: 'mmconfirm-timeoutTxt', 'data-confirm-timeout': '1' }, timeoutText))) : null
      const tasksNode = info && taskSummaryNodes.length ? h('div', { className: 'mmconfirm-tasks', 'data-confirm-tasks': '1' }, ...taskSummaryNodes) : null
      const prefNode = prefChipNodes.length ? h('div', { className: 'mmconfirm-prefRow', 'data-confirm-preferences': '1' }, h('span', null, t('cfPrefsLabel') + ':'), ...prefChipNodes) : null
      const actionsNode = h('div', { className: 'mmconfirm-actions' },
        h('button', { type: 'button', className: 'mmconfirm-btn mmconfirm-btnSecondary', 'data-confirm-reject': '1', disabled: Boolean(submitting), onClick: () => decide(false) }, submitting === 'reject' ? t('cfSubmitting') : t('cfReject')),
        h('button', { type: 'button', className: 'mmconfirm-btn mmconfirm-btnPrimary', 'data-confirm-allow': '1', disabled: Boolean(submitting), onClick: () => decide(true) }, submitting === 'allow' ? t('cfSubmitting') : t('cfAllow')))
      return h('div', { className: 'mmconfirm-root', 'data-gen-confirm-card': '1', tabIndex: 0, onKeyDown: onRootKeyDown },
        h('style', null, CONFIRM_CARD_CSS),
        h('div', { className: 'mmconfirm-topbar' }, h(StateDotNode, { state: 'warning' }), h('span', null, t('cfWaitConfirm')), h('span', { className: 'mmconfirm-actionBadge', 'data-confirm-action': '1' }, badgeText)),
        h('h3', { className: 'mmconfirm-title', ...(info ? { 'data-confirm-title': '1' } : {}) }, titleText),
        gridNode,
        prefNode,
        loading ? h('p', { className: 'mmconfirm-note' }, t('cfLoadingInfo')) : null,
        tasksNode,
        foldSection,
        !info && !loading && q && q.detail ? h('div', { className: 'mmconfirm-fallbackDetail', 'data-confirm-detail-fallback': '1' }, String(q.detail)) : null,
        submitErr ? h('p', { className: 'mmconfirm-errTxt', role: 'alert' }, submitErr) : null,
        actionsNode
      )
    }

    let seatGroupSeq = 0
    // Composer generation entry: a single native ModelSelect-style trigger that opens
    // a MenuSurface panel with three vertically stacked mini selectors (image, audio,
    // video). Clicking one switches the MenuSurface to that kind's single-layer model
    // menu; Escape / Shift+Tab / Back returns to the panel, then closes to the trigger.
    function GenerationSeatGroup(props) {
      const store = props.store || getGenerationStore()
      const snap = React.useSyncExternalStore(cb => store.subscribe(cb), () => store.getSnapshot())
      const config = snap.config || normalizePublicConfig({})
      const t = makeGenT(props.t, GEN_ZH)
      const useFx = React.useEffect || (() => {})
      const [open, setOpen] = React.useState(false)
      const [paneKind, setPaneKind] = React.useState(null)
      const [query, setQuery] = React.useState('')
      const [highlightIdx, setHighlightIdx] = React.useState(0)
      const [toast, setToast] = React.useState(null)
      const [selectionFocus, setSelectionFocus] = React.useState(false)
      const [menuPos, setMenuPos] = React.useState({ left: 12, bottom: 88 })
      const toastSeqRef = React.useRef(0)
      const rootRef = React.useRef(null)
      const triggerRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const searchRef = React.useRef(null)
      const focusOnOpenRef = React.useRef(false)
      const panelReturnKindRef = React.useRef(null)
      const menuIdRef = React.useRef('mmgen-gen-group-menu-' + (++seatGroupSeq))
      const Portal = typeof props.useDocumentPortal === 'function' ? props.useDocumentPortal() : null

      const activeView = paneKind ? kindMenuView(config, paneKind, query, t) : null
      const summary = GEN_KINDS.map(k => {
        const v = kindMenuView(config, k, '', t)
        return v.configured ? (v.active.model === 'auto' ? t('auto') : v.triggerLabel) : ''
      }).filter(Boolean).join(' · ')
      const triggerTitle = summary ? t('groupLabel') + ' · ' + summary : t('groupLabel')

      useFx(() => { store.refresh().catch(() => {}) }, [])
      useFx(() => {
        if (!open || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
        const closeOutside = event => {
          const target = event && event.target
          try {
            if (target && rootRef.current && typeof rootRef.current.contains === 'function' && rootRef.current.contains(target)) return
            if (target && menuRef.current && typeof menuRef.current.contains === 'function' && menuRef.current.contains(target)) return
          } catch {}
          setOpen(false)
          setPaneKind(null)
        }
        document.addEventListener('pointerdown', closeOutside)
        document.addEventListener('mousedown', closeOutside)
        return () => {
          try { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('mousedown', closeOutside) } catch {}
        }
      }, [open])
      useFx(() => {
        if (!open || !focusOnOpenRef.current) return
        focusOnOpenRef.current = false
        try {
          if (paneKind === null) {
            const wanted = panelReturnKindRef.current
            panelReturnKindRef.current = null
            const qSel = menuRef.current && typeof menuRef.current.querySelector === 'function' ? menuRef.current.querySelector.bind(menuRef.current) : null
            const target = (qSel && ((wanted && qSel('[data-gen-panel-selector="' + wanted + '"]')) || qSel('[data-gen-panel-selector]'))) || menuRef.current || triggerRef.current
            target && target.focus && target.focus()
            return
          }
          if (activeView && activeView.showSearch && searchRef.current && typeof searchRef.current.focus === 'function') { searchRef.current.focus(); return }
          const checked = menuRef.current && typeof menuRef.current.querySelector === 'function' ? menuRef.current.querySelector('[role="menuitemradio"][aria-checked="true"]') : null
          const target = checked || menuRef.current || triggerRef.current
          target && target.focus && target.focus()
        } catch {}
      }, [open, paneKind])

      const closeGroup = restore => {
        setOpen(false)
        setPaneKind(null)
        setQuery('')
        setHighlightIdx(0)
        if (restore) { setSelectionFocus(true); restoreFocusLater(triggerRef) }
      }
      const openGroup = () => {
        setSelectionFocus(false)
        panelReturnKindRef.current = null
        setQuery('')
        setHighlightIdx(0)
        measureSeatMenuPos(triggerRef, setMenuPos)
        focusOnOpenRef.current = true
        setPaneKind(null)
        setOpen(true)
        store.refresh().catch(() => {})
      }
      const drillKind = kind => {
        panelReturnKindRef.current = null
        setQuery('')
        setHighlightIdx(0)
        focusOnOpenRef.current = true
        setPaneKind(kind)
      }
      const backToPanel = fromKind => {
        const from = fromKind || paneKind || 'image'
        panelReturnKindRef.current = from
        setQuery('')
        setHighlightIdx(0)
        focusOnOpenRef.current = true
        setPaneKind(null)
      }
      const reportPut = promise => Promise.resolve(promise).then(r => {
        if (!r || r.ok === false) setToast({ seq: ++toastSeqRef.current, text: t('saveFailedToast', { message: r && r.error || t('saveFailed') }) })
        return r
      }).catch(err => setToast({ seq: ++toastSeqRef.current, text: t('saveFailedToast', { message: String(err && err.message || err) }) }))
      const chooseModelFor = (kind, providerId, model) => {
        reportPut(store.putSection(kind, nextSectionWithActive(config, kind, providerId, model)))
        closeGroup(true)
      }
      const openManage = kind => {
        if (store && typeof store.setActiveKind === 'function') store.setActiveKind(kind)
        closeGroup(false)
        if (typeof props.openSettings === 'function') props.openSettings(GEN_SECTION_ID[kind])
      }
      const moveFocusAmong = (selector, offset) => {
        try {
          const list = Array.from(menuRef.current && typeof menuRef.current.querySelectorAll === 'function' ? menuRef.current.querySelectorAll(selector) : [])
          if (!list.length) return
          const activeEl = typeof document !== 'undefined' ? document.activeElement : null
          const at = list.indexOf(activeEl)
          const next = at === -1 ? (offset > 0 ? 0 : list.length - 1) : (at + offset + list.length) % list.length
          list[next] && list[next].focus && list[next].focus()
        } catch {}
      }
      const onRootKeyDown = event => {
        if (event && event.nativeEvent && event.nativeEvent.isComposing) return
        if (event.key === 'Escape' && open) {
          event.preventDefault()
          if (paneKind !== null) backToPanel(paneKind)
          else closeGroup(true)
          return
        }
        if (!open) return
        if (event.key === 'Tab' && event.shiftKey) {
          event.preventDefault()
          if (paneKind !== null) backToPanel(paneKind)
          else closeGroup(true)
          return
        }
        if (paneKind === null) {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            moveFocusAmong('button[data-gen-panel-selector]:not([disabled])', event.key === 'ArrowDown' ? 1 : -1)
          }
          return
        }
        const isSearch = event.target === searchRef.current || (event.target && event.target.getAttribute && event.target.getAttribute('data-gen-search') === '1')
        if (isSearch && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault()
          const flat = activeView ? activeView.flatVisible : []
          if (flat.length) setHighlightIdx(prev => (prev + (event.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length)
          return
        }
        if (isSearch && event.key === 'Enter' && activeView && activeView.flatVisible.length) {
          event.preventDefault()
          const flat = activeView.flatVisible
          const pick = flat[Math.min(highlightIdx, flat.length - 1)]
          if (pick) chooseModelFor(paneKind, pick.providerId, pick.model)
          return
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          moveFocusAmong('button[role="menuitem"]:not([disabled]), button[role="menuitemradio"]:not([disabled])', event.key === 'ArrowDown' ? 1 : -1)
        }
      }


      const panelSelectors = GEN_KINDS.map((kind, index) => {
        const v = kindMenuView(config, kind, '', t)
        return h('button', {
          key: kind, type: 'button', className: 'mmgen-panelItem',
          'data-gen-panel-selector': kind, 'data-kind': kind, 'data-panel-index': String(index),
          'data-configured': v.configured ? 'true' : 'false',
          'aria-label': t(kindTitleKey(kind)) + ' ' + v.triggerLabel, 'aria-haspopup': 'menu', title: v.triggerLabel,
          onClick: () => drillKind(kind),
        },
          h(GenKindIcon, { kind, size: 14 }),
          h('span', { className: 'mmgen-panelItemLabel' }, v.triggerLabel),
          !v.configured ? h(StateDotNode, { state: 'warning' }) : null,
          h('span', { className: 'mmgen-chevron', 'data-open': 'false' }, h(ChevronDownNode, { size: 12 })))
      })

      const menuNode = paneKind === null
        ? h(MenuSurface || 'div', {
            ref: menuRef, id: menuIdRef.current, className: 'mmgen-menu mmgen-groupPanel',
            style: { position: 'fixed', left: menuPos.left, right: 'auto', bottom: menuPos.bottom, top: 'auto', width: 'min(280px, calc(100vw - 24px))' },
            role: 'group', 'aria-label': t('groupLabel'), 'data-gen-group-panel': '1', 'data-gen-panel': '1', tabIndex: -1,
          }, h('div', { className: 'mmgen-panelList', 'data-panel-layout': 'vertical' }, ...panelSelectors))
        : h(MenuSurface || 'div', {
            ref: menuRef, id: menuIdRef.current, className: 'mmgen-menu',
            style: { position: 'fixed', left: menuPos.left, right: 'auto', bottom: menuPos.bottom, top: 'auto', width: 'min(280px, calc(100vw - 24px))' },
            role: 'menu', 'aria-label': t(kindTitleKey(paneKind)), 'data-gen-kind-menu': paneKind, tabIndex: -1,
          },
          renderKindMenuScroll({
            kind: paneKind, view: activeView, t, query, searchRef,
            onQuery: v => { setQuery(v); setHighlightIdx(0) },
            onChooseModel: (pid, m) => chooseModelFor(paneKind, pid, m),
          }),
          renderKindMenuFooter(paneKind, t, () => openManage(paneKind), () => backToPanel(paneKind)))

      const triggerButton = h('button', {
        ref: triggerRef, type: 'button', className: 'mmgen-trigger mmgen-groupTrigger',
        'data-gen-group-toggle': '1', 'data-gen-group-trigger': '1',
        'aria-label': triggerTitle, 'aria-haspopup': 'menu', 'aria-expanded': open,
        'aria-controls': open ? menuIdRef.current : undefined, title: triggerTitle,
        'data-selection-focus': selectionFocus ? '' : undefined,
        onBlur: () => setSelectionFocus(false),
        onClick: () => { if (open) closeGroup(true); else openGroup() },
      },
        h('span', { className: 'mmgen-groupIcon', 'aria-hidden': true }, h(GenerationSettingsIcon, { size: 16 })),
        h('span', { className: 'mmgen-triggerLabel' }, t('groupLabel')),
        summary ? h('span', { className: 'mmgen-triggerSummary' }, summary) : null,
        h('span', { className: 'mmgen-chevron' + (open ? ' mmgen-chevronOpen' : ''), 'data-open': open ? 'true' : 'false' }, h(ChevronDownNode, { size: 12 })))

      return h('div', {
        ref: rootRef, className: 'mmgen-groupRoot', 'data-gen-seat-group': '1', onKeyDown: onRootKeyDown,
        onMouseDown: event => {
          try {
            const target = event && event.target
            const closest = target && typeof target.closest === 'function' ? target.closest.bind(target) : null
            if (closest && !closest('button, input, select, textarea, a[href]') && menuRef.current && menuRef.current.contains && menuRef.current.contains(target)) event.preventDefault()
          } catch {}
        },
        onBlur: event => {
          const next = event && event.relatedTarget
          if (!next) return
          try { if (rootRef.current && rootRef.current.contains && rootRef.current.contains(next)) return; if (menuRef.current && menuRef.current.contains && menuRef.current.contains(next)) return } catch {}
          if (open) closeGroup(false)
        },
      },
        h('style', null, GEN_UI_CSS),
        triggerButton,
        open ? (Portal ? h(Portal, null, menuNode) : menuNode) : null,
        toast !== null ? h(ToastNode, { key: toast.seq, toastKey: toast.seq, text: toast.text, anchor: null, onDone: () => setToast(null) }) : null)
    }


    // -------------------------------------------------------------------------
    // C: Generation tool views (8 keyed tool.call.toolview entries, global, no
    // subagent gate) and D: turnTail generation previews.
    // -------------------------------------------------------------------------
    const GEN_TOOL_TITLE_KEYS = {
      image_generate: 'genImage', image_edit: 'editImage',
      video_generate: 'genVideo', video_edit: 'editVideo',
      audio_generate: 'genAudio', audio_edit: 'editAudio',
      image_settings: 'imageSettings', media_settings: 'mediaSettings',
    }
    const GEN_TOOL_KEYS = Object.keys(GEN_TOOL_TITLE_KEYS)
    const GEN_TOOL_KIND = {
      image_generate: 'image', image_edit: 'image', image_settings: 'image',
      video_generate: 'video', video_edit: 'video',
      audio_generate: 'audio', audio_edit: 'audio', media_settings: 'media',
    }

    function parseJsonFromText(text) {
      if (typeof text !== 'string') return undefined
      const s = text.trim()
      if (!s.startsWith('{')) return undefined
      try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : undefined } catch { return undefined }
    }
    function needsSettingsOf(block, outputText) {
      if (block && typeof block === 'object') {
        if (block.needsSettings === true || block.value?.needsSettings === true) return true
        if (block.meta && typeof block.meta === 'object' && block.meta.needsSettings === true) return true
      }
      const parsed = parseJsonFromText(outputText)
      return Boolean(parsed && parsed.needsSettings === true)
    }
    function metaOfBlock(block) {
      if (!block || typeof block !== 'object') return undefined
      const m = block.meta !== undefined ? block.meta : block.presentationMeta
      return m && typeof m === 'object' && !Array.isArray(m) ? m : undefined
    }
    function extractGenPreviewFromBlock(block) {
      if (!block || block.isError || (block.error && block.error.code)) return null
      const meta = metaOfBlock(block)
      if (!meta) return null
      const img = meta.dshMultimodalImage
      if (img && typeof img === 'object' && (typeof img.url === 'string' && img.url !== '' || typeof img.path === 'string' && img.path !== '')) {
        return { kind: 'image', url: typeof img.url === 'string' && img.url !== '' ? img.url : defaultMediaFileUrl(img.path), path: img.path }
      }
      const med = meta.dshMultimodalMedia
      if (med && typeof med === 'object' && (med.kind === 'video' || med.kind === 'audio')) {
        const url = typeof med.url === 'string' && med.url !== '' ? med.url
          : (typeof med.token === 'string' && med.token !== '' ? '/api/dsh-multimodal-support/files/' + encodeURIComponent(med.token) : '')
        if (url) return { kind: med.kind, url, token: med.token, durationSeconds: med.durationSeconds }
      }
      return null
    }
    function truncateSummary(text, maxLen) {
      const clean = String(text || '').replace(/\s+/g, ' ').trim()
      const chars = Array.from(clean)
      const limit = maxLen || 40
      return chars.length > limit ? chars.slice(0, limit).join('') + '…' : clean
    }
    function genToolRowModel(toolName, block, config) {
      const done = block && typeof block === 'object' && 'kind' in block
      const stopped = done && block.meta && typeof block.meta === 'object' && block.meta.stopped === true
      const state = !done ? (block?.phase === 'preparing' ? 'preparing' : 'running')
        : block?.error?.code === 'interrupted' ? 'stopped' : (block?.isError || stopped ? 'error' : 'ok')
      const { raw: argsRaw, obj: rawObj } = parseRawArgs(block || {})
      const argModel = completeArgString(block || {}, rawObj, 'model')
      const prompt = completeArgString(block || {}, rawObj, 'prompt')
      const kind = GEN_TOOL_KIND[toolName] || 'image'
      const activeModelFallback = config && kind !== 'media' ? sectionOf(config, kind).active.model : ''
      const modelText = argModel || activeModelFallback || ''
      let summary
      if (toolName === 'image_settings' || toolName === 'media_settings') {
        const kindPart = toolName === 'media_settings' ? String(rawObj?.kind || 'audio/video') : String(rawObj?.kind || 'image')
        summary = [kindPart, argModel || ''].filter(Boolean).join(' · ')
      } else {
        summary = [truncateSummary(prompt || (argsRaw && !rawObj ? firstLine(argsRaw) : ''), 40), modelText].filter(Boolean).join(' · ')
      }
      let output = done ? (resultTextOf(block) || null) : null
      if (output === null && done && block && typeof block === 'object') {
        const v = block.value !== undefined ? block.value : block.resultValue
        if (v !== undefined) { try { output = JSON.stringify(v, null, 2) } catch {} }
      }
      const needsSettings = state === 'ok' ? needsSettingsOf(block, output || '') : false
      const preview = state === 'ok' ? extractGenPreviewFromBlock(block) : null
      const errorSummary = state === 'error' ? firstLine(output || String(block?.error?.message || 'Error')) : null
      const settingsKindArg = rawObj?.kind === 'video' ? 'video' : rawObj?.kind === 'audio' ? 'audio' : 'image'
      const settingsSectionKind = kind === 'media' ? settingsKindArg : kind
      return { state, summary, output, errorSummary, needsSettings, preview, settingsKind: settingsSectionKind, settingsSectionId: GEN_SECTION_ID[settingsSectionKind] || 'dsh-multimodal-generation' }
    }

    function GenerateToolRow(props) {
      const { block, toolName } = props
      const disclosure = typeof props.useDisclosure === 'function' ? props.useDisclosure() : { expanded: false, toggle() {} }
      const t = makeGenT(props.t, GEN_ZH)
      const store = props.store
      const snap = store && typeof React.useSyncExternalStore === 'function'
        ? React.useSyncExternalStore(cb => store.subscribe(cb), () => store.getSnapshot()) : null
      const config = props.genConfig || snap?.config || null
      const model = genToolRowModel(toolName || props.name || '', block || {}, config)
      const expanded = Boolean(disclosure.expanded)
      const expandable = model.state !== 'preparing' && (model.output !== null || model.needsSettings)
      const open = expanded && expandable
      const running = model.state === 'running' || model.state === 'preparing'
      const summaryText = (model.state === 'error' ? model.errorSummary : null) || model.summary
      const iconKind = toolName === 'image_settings' ? 'image' : (GEN_TOOL_KIND[toolName] === 'audio' ? 'audio' : GEN_TOOL_KIND[toolName] === 'video' ? 'video' : 'image')
      const collapsed = summaryText !== '' ? h('span', { className: 'mmtr-summary mmgen-summary' + (model.state === 'error' ? ' mmtr-errorSummary mmgen-errorText' : ''), style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
        running && TextShimmer ? h(TextShimmer, null, summaryText) : summaryText) : null

      let body = null
      if (open) {
        const children = []
        if (model.needsSettings) {
          const openSettingsFn = typeof props.openSettings === 'function' ? props.openSettings : () => {}
          const storeForKind = store
          children.push(h('div', { key: 'ns', className: 'mmgen-nsCard', 'data-gen-needs-settings': '1' },
            h('div', null, t('needsSettingsTitle')),
            h('button', {
              type: 'button', className: 'mmgen-btn', 'data-gen-go-model-settings': model.settingsSectionId,
              onClick: e => { e?.stopPropagation?.(); if (storeForKind && storeForKind.setActiveKind) storeForKind.setActiveKind(model.settingsKind); openSettingsFn(model.settingsSectionId) },
            }, t('goModelSettings'))))
        } else if (model.preview) {
          const pv = model.preview
          if (pv.kind === 'image') {
            children.push(h('div', { key: 'pv', className: 'mmgen-previewWrap', 'data-gen-preview': 'image' },
              h('img', { className: 'mmgen-img', src: pv.url, alt: 'generated image', 'data-gen-image': '1' })))
          } else if (pv.kind === 'video') {
            children.push(h('div', { key: 'pv', className: 'mmgen-previewWrap', 'data-gen-preview': 'video' },
              h('video', { className: 'mmgen-video', src: pv.url, controls: true, preload: 'metadata', playsInline: true, ...(props.autoplay === true ? { autoPlay: true } : {}) })))
          } else {
            children.push(h('div', { key: 'pv', className: 'mmgen-previewWrap', 'data-gen-preview': 'audio' },
              h('audio', { className: 'mmgen-audio', src: pv.url, controls: true, preload: 'metadata' })))
          }
        }
        if (model.output !== null && !model.needsSettings) {
          children.push(h('div', { key: 'out', className: 'mmtr-ioCard mmgen-out', 'data-gen-out': '1' },
            h('div', { className: 'mmtr-ioSection' },
              h('span', { className: 'mmtr-ioLabel' }, t('outLabel')),
              h('span', { className: 'mmtr-ioText' + (model.state === 'error' ? ' mmgen-errorText' : ''), 'data-error': model.state === 'error' ? true : undefined }, model.output))))
        }
        if (typeof props.inspect === 'function' && InspectButton) {
          children.push(h(InspectButton, { key: 'insp', label: 'Inspect', onClick: props.inspect }))
        }
        body = h('div', { className: 'mmtr-bodyWrap mmgen-toolBody' }, children)
      }

      return h('div', {
        className: 'mmtr-root mmgen-toolRoot', 'data-variant': 'gen', 'data-tool': toolName,
        'data-state': model.state, 'data-settings-tool': GEN_TOOL_TITLE_KEYS[toolName] === 'imageSettings' || GEN_TOOL_TITLE_KEYS[toolName] === 'mediaSettings' ? '1' : undefined,
      },
        h('style', null, TOOLVIEW_CSS + GEN_UI_CSS),
        h(DisclosureRow || 'div', {
          rowClassName: 'mmtr-row', leadingClassName: 'mmtr-leading', titleClassName: 'mmtr-title',
          icon: h(GenKindIcon, { kind: iconKind, size: 14 }),
          title: t(GEN_TOOL_TITLE_KEYS[toolName] || 'mediaSettings'),
          running, open, expandable, expandOnRowClick: true, keepContentWhenOpen: true,
          onToggle: disclosure.toggle, collapsedContent: collapsed,
        }, body))
    }

    function collectTurnToolBlocks(props, chatSnap) {
      const out = []
      const pushCall = c => { if (c && typeof c === 'object') out.push(c) }
      const collectTree = call => {
        if (!call) return
        pushCall(call)
        for (const child of call.subCalls || []) collectTree(child)
      }
      try {
        if (Array.isArray(props.toolBlocks)) return props.toolBlocks
        if (Array.isArray(props.blocks)) return props.blocks
        const turnObj = props.turn
        if (Array.isArray(turnObj?.blocks)) return turnObj.blocks
        if (Array.isArray(turnObj?.toolCalls)) return turnObj.toolCalls
        const turnNum = turnObj && typeof turnObj.turn === 'number' ? turnObj.turn : undefined
        if (chatSnap && typeof chatSnap === 'object') {
          const dataSource = turnNum !== undefined && typeof chatSnap.nodes?.turnDataSource === 'function'
            ? chatSnap.nodes.turnDataSource(turnNum, 'tool-call') : null
          const sources = dataSource ? [dataSource] : []
          for (const src of sources) {
            if (src && typeof src.getSnapshot === 'function') {
              const rows = src.getSnapshot()
              if (Array.isArray(rows)) {
                for (const r of rows) { if (r && r.root) collectTree(r.root); else pushCall(r) }
                return out
              }
            }
          }
          if (turnNum !== undefined && typeof chatSnap.locations?.getTurn === 'function') {
            const nodesMap = chatSnap.nodes
            for (const key of chatSnap.locations.getTurn(turnNum) || []) {
              const node = typeof nodesMap?.get === 'function' ? nodesMap.get(key) : nodesMap?.[key]
              if (node && node.kind === 'tool-call' && node.data) collectTree(node.data)
            }
            if (out.length > 0) return out
          }
          if (nodesMapIterable(chatSnap.nodes)) {
            for (const node of chatSnap.nodes.values()) {
              if (node && node.kind === 'tool-call' && node.data) {
                if (turnNum === undefined || node.location?.turn?.turn === turnNum) collectTree(node.data)
              }
            }
          }
        }
      } catch {}
      const seen = new Set()
      return out.filter(b => { if (seen.has(b)) return false; seen.add(b); return true })
    }
    function nodesMapIterable(nodes) {
      return nodes && typeof nodes.values === 'function' && typeof nodes.get === 'function'
    }

    async function attachPreviewsToComposer(items, props) {
      const inputActions = props.inputActions
      const conv = props.conversation
      const f = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined
      try {
        if (typeof f !== 'function' || !conv || typeof conv.createDrafts !== 'function' || !inputActions || typeof inputActions.addAttachments !== 'function') throw new Error('attachment pipeline unavailable')
        const files = []
        for (const item of items) {
          const res = await f(item.url, { credentials: 'same-origin' })
          if (!res || res.ok === false || typeof res.blob !== 'function') throw new Error('fetch failed')
          const blob = await res.blob()
          const name = item.path ? fileNameOf(item.path) : ('generated-' + (item.kind === 'image' ? 'image.png' : item.kind === 'video' ? 'video.mp4' : 'audio.mp3'))
          const FileCtor = typeof globalThis.File === 'function' ? globalThis.File : null
          const file = FileCtor ? new FileCtor([blob], name, { type: blob.type || item.contentType || '' }) : { name, size: blob.size, type: blob.type, blob }
          files.push(file)
        }
        const drafts = conv.createDrafts(props.sessionId, files, true)
        const list = Array.isArray(drafts) ? drafts : Array.from(drafts || [])
        const ids = list.map(d => d.id)
        const ok = inputActions.addAttachments(ids)
        if (ok === false) {
          try { conv.releaseDraftAttachments?.(drafts) } catch {}
          throw new Error('addAttachments rejected')
        }
        return { ok: true, mode: 'attachments' }
      } catch {
        const paths = items.map(it => it.path || it.url).filter(Boolean).join(' ')
        if (inputActions && typeof inputActions.setDraft === 'function' && paths) {
          try {
            const cur = typeof props.getDraft === 'function' ? String(props.getDraft() || '') : ''
            inputActions.setDraft((cur ? cur + ' ' : '') + paths)
            return { ok: true, mode: 'paths' }
          } catch {}
        }
        return { ok: false }
      }
    }

    function GenerationTurnTail(props) {
      const t = makeGenT(props.t, GEN_ZH)
      const store = props.store
      const snap = store && typeof React.useSyncExternalStore === 'function'
        ? React.useSyncExternalStore(cb => store.subscribe(cb), () => store.getSnapshot()) : null
      const config = props.genConfig || snap?.config || null
      const [attachState, setAttachState] = React.useState('')
      const useFx = React.useEffect || (() => {})
      useFx(() => { if (store && snap && snap.status === 'idle') store.refresh().catch(() => {}) }, [Boolean(store), snap?.status])
      const chatSnap = typeof props.useChat === 'function' ? props.useChat(s => s) : (props.chatSnapshot || null)
      const previewEnabled = props.previewEnabled !== undefined
        ? props.previewEnabled !== false
        : (props.bridgePreviewEnabled !== undefined ? props.bridgePreviewEnabled !== false : true)
      const blocks = collectTurnToolBlocks(props, chatSnap)
      const itemsByUrl = new Map()
      for (const b of blocks) {
        const pv = extractGenPreviewFromBlock(b)
        if (pv) {
          const pathHint = metaOfBlock(b)?.dshMultimodalImage?.path || b.path
          itemsByUrl.set(pv.url, { ...pv, ...(pathHint && !pv.path ? { path: pathHint } : {}) })
        }
      }
      const items = Array.from(itemsByUrl.values())
      const proactiveRead = config ? sectionOf(config, 'image').defaults?.proactiveRead === true : Boolean(props.proactiveRead)
      if (!previewEnabled || items.length === 0) return null

      const onAttach = async () => {
        const r = await attachPreviewsToComposer(items, props)
        setAttachState(r.mode === 'attachments' ? t('attachedMsg') : (r.ok ? t('attachFailedMsg') : t('saveFailed')))
      }
      return h('div', { className: 'mmgen-turnWrap', 'data-gen-turn-tail': '1' },
        h('style', null, TOOLVIEW_CSS + GEN_UI_CSS),
        items.map((item, idx) => h('div', { key: item.url || idx, className: 'mmgen-previewWrap', 'data-turn-preview': item.kind },
          item.kind === 'image'
            ? h('img', { className: 'mmgen-img', src: item.url, alt: 'generated image' })
            : item.kind === 'video'
              ? h('video', { className: 'mmgen-video', src: item.url, controls: true, preload: 'metadata', playsInline: true, ...(props.autoplay === true ? { autoPlay: true } : {}) })
              : h('audio', { className: 'mmgen-audio', src: item.url, controls: true, preload: 'metadata' }))),
        !proactiveRead ? h('div', { className: 'mmgen-attachBar', 'data-gen-attach-hint': '1' },
          h('span', null, attachState || t('attachHint')),
          h('button', { type: 'button', className: 'mmgen-btn', 'data-gen-attach-btn': '1', onClick: onAttach }, t('attachToContext'))) : null,
      )
    }

    // -------------------------------------------------------------------------
    // PDF first-page rendering via lazy vendored pdf.js (pdfjs-dist@6.3.289).
    // pdf.js module instance is loaded on demand and cached; per-render loadingTask
    // is destroyed afterwards so its worker never leaks. Any failure returns null.
    // -------------------------------------------------------------------------
    const pdfThumbCache = createBoundedCache(48)
    let pdfjsInstancePromise = null
    const pdfInFlight = new Map()
    function absoluteAssetUrl(path) {
      const loc = typeof globalThis.location !== 'undefined' ? globalThis.location : undefined
      const origin = loc && loc.origin ? loc.origin : (loc && loc.href ? new URL(loc.href).origin : '')
      if (origin && typeof URL !== 'undefined') return origin + path
      return path
    }
    async function defaultLoadPdfjs() {
      const mainUrl = PDFJS_ROUTE_BASE + '/pdf.min.mjs'
      const absMain = typeof globalThis.location !== 'undefined' && globalThis.location?.origin ? globalThis.location.origin + mainUrl : mainUrl
      // Native dynamic import of a same-origin ES module; never run at module init.
      const mod = await Promise.resolve().then(() => import(absMain))
      const lib = mod && typeof mod.getDocument === 'function' ? mod : (mod && mod.default && typeof mod.default.getDocument === 'function' ? mod.default : mod)
      if (!lib || typeof lib.getDocument !== 'function') throw new Error('pdfjs module has no getDocument')
      if (lib.GlobalWorkerOptions) lib.GlobalWorkerOptions.workerSrc = absoluteAssetUrl(PDFJS_ROUTE_BASE + '/pdf.worker.min.mjs')
      return lib
    }
    const pdfLoaderRef = { load: defaultLoadPdfjs }
    function loadPdfjsCached() {
      if (!pdfjsInstancePromise) {
        pdfjsInstancePromise = Promise.resolve().then(() => pdfLoaderRef.load()).then(lib => {
          if (!lib || typeof lib.getDocument !== 'function') throw new Error('invalid pdfjs')
          return lib
        }).catch(err => { pdfjsInstancePromise = null; throw err })
      }
      return pdfjsInstancePromise
    }
    function pdfjsDocParams(bytes) {
      const data = bytes instanceof Uint8Array ? new Uint8Array(bytes) : new Uint8Array(bytes && bytes.buffer ? bytes.buffer.slice(0) : bytes)
      const base = absoluteAssetUrl(PDFJS_ROUTE_BASE) + '/'
      return {
        data,
        cMapUrl: base + 'cmaps/',
        cMapPacked: true,
        standardFontDataUrl: base + 'standard_fonts/',
        wasmUrl: base + 'wasm/',
        isEvalSupported: false,
      }
    }
    async function renderPdfFirstPage(pdfjs, bytes, opts = {}) {
      let loadingTask, doc
      const docRef = opts.documentRef || (typeof document !== 'undefined' ? document : undefined)
      try {
        loadingTask = pdfjs.getDocument(pdfjsDocParams(bytes))
        doc = await loadingTask.promise
        const page = await doc.getPage(1)
        const baseViewport = page.getViewport({ scale: 1 })
        const targetWidth = Number(opts.targetWidth) > 0 ? Number(opts.targetWidth) : 240
        const baseW = Number(baseViewport && baseViewport.width) > 0 ? Number(baseViewport.width) : targetWidth
        const viewport = page.getViewport({ scale: targetWidth / baseW })
        const canvas = opts.canvas || docRef?.createElement?.('canvas')
        if (!canvas) return null
        canvas.width = Math.max(1, Math.round(Number(viewport?.width) || targetWidth))
        canvas.height = Math.max(1, Math.round(Number(viewport?.height) || targetWidth * 1.3))
        const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null
        if (!ctx) return null
        try {
          if (typeof ctx.save === 'function') { ctx.save(); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore() }
        } catch {}
        const renderTask = page.render({ canvasContext: ctx, viewport, canvas })
        await (renderTask && typeof renderTask.promise?.then === 'function' ? renderTask.promise : renderTask)
        return typeof canvas.toDataURL === 'function' ? canvas.toDataURL('image/png') : null
      } catch { return null }
      finally {
        try { const dr = loadingTask?.destroy?.(); if (dr && typeof dr.catch === 'function') dr.catch(() => {}) } catch {}
        if (!loadingTask && doc) { try { if (typeof doc.destroy === 'function') doc.destroy() } catch {} }
      }
    }
    async function loadPdfThumbDataUrl(opts) {
      const { cacheKey, bytesLoader, targetWidth, loaderOverride } = opts
      if (pdfThumbCache.get(cacheKey)) return pdfThumbCache.get(cacheKey)
      if (pdfInFlight.has(cacheKey)) return pdfInFlight.get(cacheKey)
      const run = (async () => {
        try {
          const bytes = await bytesLoader()
          if (!bytes) return null
          const lib = loaderOverride ? await loaderOverride() : await loadPdfjsCached()
          const dataUrl = await renderPdfFirstPage(lib, bytes, { targetWidth })
          if (dataUrl) pdfThumbCache.set(cacheKey, dataUrl)
          return dataUrl || null
        } catch { return null }
      })()
      pdfInFlight.set(cacheKey, run)
      try { return await run } finally { pdfInFlight.delete(cacheKey) }
    }
    function usePdfFirstPage(opts) {
      const [state, setState] = React.useState(() => {
        const cached = pdfThumbCache.get(opts.cacheKey)
        return { dataUrl: cached || null, failed: false }
      })
      const useFx = React.useEffect || (() => {})
      useFx(() => {
        if (!opts.enabled) return undefined
        let alive = true
        const cached = pdfThumbCache.get(opts.cacheKey)
        if (cached) { setState(prev => prev.dataUrl === cached && !prev.failed ? prev : { dataUrl: cached, failed: false }); return undefined }
        loadPdfThumbDataUrl(opts).then(dataUrl => {
          if (!alive) return
          if (dataUrl) setState({ dataUrl, failed: false })
          else setState(prev => prev.dataUrl === null && prev.failed ? prev : { dataUrl: null, failed: true })
        })
        return () => { alive = false }
      }, [opts.enabled, opts.cacheKey, opts.targetWidth])
      return state
    }
    function PdfComposerCard(props) {
      const { file, name, labels, onRemove, onRetry } = props
      const canRead = Boolean(file && typeof file.arrayBuffer === 'function')
      const th = usePdfFirstPage({
        enabled: canRead,
        cacheKey: 'thumb:' + thumbCacheKey(file),
        targetWidth: 128,
        bytesLoader: () => file.arrayBuffer(),
      })
      if (th.dataUrl) {
        return h('div', { className: 'mmatt-item', 'data-mm-media': 'pdf', 'data-thumb-ready': '1' },
          h('div', { className: 'mmatt-thumb mmatt-thumbMedia', title: name },
            h('img', { className: 'mmatt-thumbImg', src: th.dataUrl, alt: name })),
          ...thumbOverlayNodes({ upload: props.upload, id: props.attachmentId, name, t: props.t, uploadFailureText: props.uploadFailureText, onRemove: id => onRemove(id), onRetry: () => onRetry(), removeLabel: labels.remove || name }))
      }
      if (canRead && !th.failed) {
        return h('div', { className: 'mmatt-item', 'data-mm-media': 'pdf', 'data-thumb-ready': '0' },
          h('div', { className: 'mmatt-thumb mmatt-thumbMedia' },
            h('div', { className: 'mmatt-thumbPlaceholder' }, fileGlyphNode(name))),
          ...thumbOverlayNodes({ upload: props.upload, id: props.attachmentId, name, t: props.t, uploadFailureText: props.uploadFailureText, onRemove: id => onRemove(id), onRetry: () => onRetry(), removeLabel: labels.remove || name }))
      }
      return h(MmFileCard, { name, bytes: file && file.size, state: uploadStateOf(props.upload), progress: uploadProgressOf(props.upload), labels, onRemove, onRetry })
    }


    Object.assign(GEN_ZH, {
      modelsGroup: '模型卡配置', addModel: '新增模型', modelIdLabel: '模型 ID',
      defaultHeadersLabel: '默认请求头（可选）', headersLabel: '请求头（Headers）', addHeader: '添加请求头',
      headerKeyPlaceholder: 'Header 名', headerValuePlaceholder: 'Header 值',
      adapterSelectLabel: '协议（Adapter）', baseUrlLabel: '请求地址（URL）',
      promptSettingsLabel: '提示词设置', customFormatLabel: '单独设置格式', customFormatHint: '默认继承供应商协议与地址；开启后可单独覆盖',
      useProviderDefaultFormat: '使用供应商默认：{adapter} · {host}',
      behaviorGroup: '生成行为', proactiveReadLabel: '自动附加到上下文（proactiveRead）', proactiveReadHint: '开启后生成图片自动作为原生附件进入模型上下文',
      sizeModeLabel: '尺寸模式', sizeLabel: '尺寸值（如 1024x1024）', qualityLabel: '质量', outputCountLabel: '输出数',
      refImageLimitLabel: '参考图上限', editStrengthLabel: '编辑强度',
      durationLabel: '时长（秒）', resolutionLabel: '分辨率', ratioLabel: '画面比例', imageModeLabel: '首帧图模式', refVideoLabel: '参考视频',
      audioTypeLabel: '音频类型（audioType）', voiceLabel: '音色', emotionLabel: '情绪', speedLabel: '语速', volumeLabel: '音量', lyricsLabel: '歌词',
      extraOptionsLabel: '其他协议参数（JSON 合并）', errExtraOptions: '其他参数必须是合法 JSON 对象',
      noModelsOfKind: '当前类型下还没有模型，点击「新增模型」添加。',
      pageTitle: '媒体生成模型', noProviderInKind: '暂无供应商，先在上方新增。',
      nativeTitle: '媒体生成', nativeIntro: '在这里管理图像、音频与视频生成的供应商、模型与生成偏好。',
      tabModels: '模型', tabSettings: '设置', editLabel: '编辑', applyLabel: '应用', savingLabel: '保存中…',
      credentialMissingLabel: '未配置密钥', modelsListTitle: '模型列表', noModelsShort: '当前类型下暂无模型',
      kindShortImage: '图像', kindShortAudio: '音频', kindShortVideo: '视频', advancedGroup: '默认请求头与高级设置', modelNameLabel: '显示名称', modelParamsGroup: '模型参数',
      balanceGroupTitle: '账户余额', balanceRefresh: '刷新', balanceRefreshing: '刷新中…', balanceLoading: '正在查询余额…', balanceLoadFailed: '余额查询暂不可用，请稍后重试', balanceEmpty: '暂无可显示的余额账户', balanceUpdatedPrefix: '更新于', balanceUnavailable: '暂不可用', balanceFootnote: '仅显示提供官方余额查询接口的供应商；小米 MiMo TTS、OpenCode Go 等未提供接口的暂不显示。',
pricingTitle: '价目表', pricingAdd: '添加单价', pricingEmpty: '尚未配置价目表。添加模型单价后，生成确认卡会显示预估费用；未配置时确认卡会提示你前往供应商获取官方价格后填写。', pricingLoadFailed: '价目表加载失败，请稍后重试', pricingSaveFailed: '价目表保存失败，请检查条目后重试', pricingSaved: '价目表已保存', unitPriceLabel: '单价', unitLabel: '计费单位', currencyLabel: '币种',
      confirmGroupTitle: '确认与询问', confirmTimeoutLabel: '确认超时时间', timeoutNever: '不超时', secondsUnit: '秒', confirmTimeoutHint: '超时后自动取消本次生成（不提交、不扣额度），并提示模型给出选项卡。', confirmShowCostLabel: '确认卡显示预估费用与价目表提示', confirmShowFullPromptLabel: '确认卡显示完整提示词', confirmShowRefsLabel: '确认卡显示参考素材文件名', confirmHintAfterRejectLabel: '拒绝/超时后提示模型给出选项卡', skipModelsLabel: '免确认模型（免费模型）', skipModelsHint: '逗号或换行分隔；填供应商 ID（如 mimo-tts）或模型 ID 前缀（如 mimo-v2.5-tts）。匹配的模型直接调用、不弹确认卡。默认 mimo-tts, mimo-v2.5-tts：小米 MiMo TTS 免费模型无限调用不确认。',
unitImage: '张', unitSecond: '秒', unit1kChars: '千字符', unitTrack: '首', unitCall: '次',
      mmLocaleTag: 'zh', cfPrefsLabel: '用户选择', cfWaitConfirm: '等待确认', cfFallbackBadge: '图像生成', cfCountLabel: '数量', cfCostLabel: '预估费用', cfTimeoutLabel: '超时', cfModelLabel: '模型',
      cfTitleImage: '生成 {n} 张图片', cfTitleVideo: '生成 {n} 个视频', cfTitleAudio: '生成 {n} 段音频', cfTitleGeneric: '生成 {n} 个作品',
      cfUnitImage: '张', cfUnitVideo: '个', cfUnitAudio: '段',
      cfNoPriceTitle: '未配置价目表', cfNoPriceHint: '请前往 设置 → 生成 → 设置 → 价目表 填写单价，或向供应商获取官方价格',
      cfTimeoutAfter: '{n} 秒内未回复将自动取消（不提交、不扣额度）', cfTimeoutNever: '不超时，将一直等待',
      cfLoadingInfo: '正在加载确认详情…', cfViewDetail: '查看完整提示词与参数', cfRawJson: '原始调用参数 (JSON)',
      cfParamsLabel: '调用参数', cfRefsLabel: '参考素材', cfBgNote: '允许后提交后台任务，完成后自动通知，可用 job_kill 取消',
      cfAllow: '允许执行', cfReject: '拒绝', cfSubmitting: '提交中…', cfSubmitFailed: '提交失败，请重试', cfSizeTag: '尺寸', cfQualityTag: '质量',
usageTitle: '用量与费用', usageToday: '今日', usageMonth: '本月', usageTotal: '累计', usageEmpty: '暂无用量记录', usageLoadFailed: '用量数据加载失败，请稍后重试', usageCostLabel: '费用', usageCountLabel: '次数', usageCountUnit: '次',
      stepsLabel: '采样步数 steps', cfgLabel: '引导强度 CFG', genAudioOptLabel: '生成音效/配音', stabilityLabel: '稳定性 stability',
    })
    Object.assign(GEN_EN, {
      modelsGroup: 'Model profiles', addModel: 'Add model', modelIdLabel: 'Model ID',
      defaultHeadersLabel: 'Default headers (optional)', headersLabel: 'Headers', addHeader: 'Add header',
      headerKeyPlaceholder: 'Header name', headerValuePlaceholder: 'Header value',
      adapterSelectLabel: 'Protocol (adapter)', baseUrlLabel: 'Request URL',
      promptSettingsLabel: 'Prompt settings', customFormatLabel: 'Custom format', customFormatHint: 'Inherits provider protocol and URL by default',
      useProviderDefaultFormat: 'Use provider defaults: {adapter} · {host}',
      behaviorGroup: 'Generation behavior', proactiveReadLabel: 'Auto-attach to context (proactiveRead)', proactiveReadHint: 'Attach generated images natively to model context',
      sizeModeLabel: 'Size mode', sizeLabel: 'Size (e.g. 1024x1024)', qualityLabel: 'Quality', outputCountLabel: 'Output count',
      refImageLimitLabel: 'Reference image limit', editStrengthLabel: 'Edit strength',
      durationLabel: 'Duration (seconds)', resolutionLabel: 'Resolution', ratioLabel: 'Aspect ratio', imageModeLabel: 'First-frame mode', refVideoLabel: 'Reference video',
      audioTypeLabel: 'Audio type (audioType)', voiceLabel: 'Voice', emotionLabel: 'Emotion', speedLabel: 'Speed', volumeLabel: 'Volume', lyricsLabel: 'Lyrics',
      extraOptionsLabel: 'Extra protocol params (JSON)', errExtraOptions: 'Extra params must be a valid JSON object',
      noModelsOfKind: 'No models of this type yet. Click Add model.',
      pageTitle: 'Media generation models', noProviderInKind: 'No providers yet; add one above.',
      nativeTitle: 'Media generation', nativeIntro: 'Manage image, audio, and video generation providers, models, and preferences here.',
      tabModels: 'Models', tabSettings: 'Settings', editLabel: 'Edit', applyLabel: 'Apply', savingLabel: 'Saving…',
      credentialMissingLabel: 'Missing API key', modelsListTitle: 'Models', noModelsShort: 'No models of this type yet',
      kindShortImage: 'Image', kindShortAudio: 'Audio', kindShortVideo: 'Video', advancedGroup: 'Default headers & advanced', modelNameLabel: 'Display name', modelParamsGroup: 'Model options',
      balanceGroupTitle: 'Account balances', balanceRefresh: 'Refresh', balanceRefreshing: 'Refreshing…', balanceLoading: 'Checking balances…', balanceLoadFailed: 'Balance check unavailable; try again later.', balanceEmpty: 'No balances to display yet', balanceUpdatedPrefix: 'Updated', balanceUnavailable: 'Unavailable', balanceFootnote: 'Only providers with an official balance API are shown; Xiaomi MiMo TTS, OpenCode Go, and others without an API are omitted.',
pricingTitle: 'Price list', pricingAdd: 'Add price', pricingEmpty: 'No prices configured yet. Add model unit prices to show estimated costs on confirmation cards; without them the card prompts you to get official pricing and fill it in.', pricingLoadFailed: 'Could not load price list', pricingSaveFailed: 'Could not save price list; check entries and retry', pricingSaved: 'Price list saved', unitPriceLabel: 'Unit price', unitLabel: 'Billing unit', currencyLabel: 'Currency',
      confirmGroupTitle: 'Confirmation', confirmTimeoutLabel: 'Confirmation timeout', timeoutNever: 'Never', secondsUnit: 's', confirmTimeoutHint: 'On timeout this generation is cancelled automatically (not submitted, no credits used), and the model is prompted to offer options.', confirmShowCostLabel: 'Show estimated cost and price list hints', confirmShowFullPromptLabel: 'Show full prompt on confirmation card', confirmShowRefsLabel: 'Show reference media file names', confirmHintAfterRejectLabel: 'Prompt model to offer choices after rejection or timeout', skipModelsLabel: 'Models that skip confirmation (free models)', skipModelsHint: 'Comma- or newline-separated provider IDs (e.g. mimo-tts) or model ID prefixes (e.g. mimo-v2.5-tts). Matching models run directly without a confirmation card. Default mimo-tts, mimo-v2.5-tts: Xiaomi MiMo TTS is free and runs without confirmation.',
unitImage: 'image', unitSecond: 'sec', unit1kChars: '1k chars', unitTrack: 'track', unitCall: 'call',
      mmLocaleTag: 'en', cfPrefsLabel: 'Your choices', cfWaitConfirm: 'Waiting for confirmation', cfFallbackBadge: 'Image generation', cfCountLabel: 'Count', cfCostLabel: 'Estimated cost', cfTimeoutLabel: 'Timeout', cfModelLabel: 'Model',
      cfTitleImage: 'Generate {n} images', cfTitleVideo: 'Generate {n} videos', cfTitleAudio: 'Generate {n} audio clips', cfTitleGeneric: 'Generate {n} items',
      cfUnitImage: '', cfUnitVideo: '', cfUnitAudio: '',
      cfNoPriceTitle: 'Price list not configured', cfNoPriceHint: 'Go to Settings → Generation → Settings → Price list to fill unit prices, or get official pricing from the provider',
      cfTimeoutAfter: 'Auto-cancels in {n}s if unanswered (not submitted, no credits used)', cfTimeoutNever: 'No timeout; waits until answered',
      cfLoadingInfo: 'Loading confirmation details…', cfViewDetail: 'View full prompt & parameters', cfRawJson: 'Raw call parameters (JSON)',
      cfParamsLabel: 'Parameters', cfRefsLabel: 'References', cfBgNote: 'Once allowed, the job runs in background and notifies you on completion; cancel anytime with job_kill.',
      cfAllow: 'Allow execution', cfReject: 'Reject', cfSubmitting: 'Submitting…', cfSubmitFailed: 'Submission failed, please retry', cfSizeTag: 'Size', cfQualityTag: 'Quality',
usageTitle: 'Usage & cost', usageToday: 'Today', usageMonth: 'This month', usageTotal: 'All time', usageEmpty: 'No usage recorded yet', usageLoadFailed: 'Could not load usage data', usageCostLabel: 'Cost', usageCountLabel: 'Count', usageCountUnit: 'calls',
      stepsLabel: 'Steps', cfgLabel: 'CFG scale', genAudioOptLabel: 'Generate audio track', stabilityLabel: 'Stability',
    })

    const GEN_SETTINGS_SECTION_ID = 'dsh-multimodal-generation'
    const GEN_ADAPTER_CHOICES = {
      image: ['openai-images', 'google-gemini', 'recraft', 'tokenhub-hy-image', 'dashscope-wanx', 'custom'],
      audio: ['minimax-speech', 'elevenlabs', 'openai-compatible-speech', 'google-speech', 'tencent-tts', 'custom'],
      video: ['minimax-video', 'openai-videos', 'google-video', 'runway', 'kling', 'custom'],
    }
    function slugCredentialRef(id, kind) {
      const slug = String(id || 'provider').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'PROVIDER'
      return 'DSH_MM_' + slug + '_API_KEY'
    }
    function validHttpBaseUrl(value) { return /^https?:\/\/[^\s/?#]+[^\s]*$/i.test(String(value || '').trim()) }
    function modelKindCounts(provider, fallbackKind) {
      const counts = { image: 0, audio: 0, video: 0 }
      for (const m of (provider && provider.models) || []) {
        const k = (m && typeof m === 'object' && GEN_KINDS.includes(m.kind)) ? m.kind : fallbackKind
        counts[k] = (counts[k] || 0) + 1
      }
      return counts
    }
    function providerDefaultFormat(provider, modelEntry) {
      const firstModel = Array.isArray(provider?.models) && provider.models.length > 0 && typeof provider.models[0] === 'object' ? provider.models[0] : null
      const adapter = provider?.adapter || provider?.protocol || firstModel?.adapter || modelEntry?.adapter || ''
      const baseUrl = provider?.baseUrl || firstModel?.baseUrl || modelEntry?.baseUrl || ''
      return { adapter, baseUrl, host: hostnameOfBaseUrl(baseUrl) || '—' }
    }
    function modelParamFields(kind, adapterValue) {
      const adapter = String(adapterValue || '').toLowerCase()
      if (kind === 'image') {
        const rows = [
          { key: 'sizeMode', labelKey: 'sizeModeLabel', type: 'select', options: [['auto', 'Auto'], ['fixed', '固定']] },
          { key: 'size', labelKey: 'sizeLabel', type: 'text', placeholder: '1024x1024' },
          { key: 'quality', labelKey: 'qualityLabel', type: 'select', options: [['auto', 'Auto'], ['high', 'high'], ['medium', 'medium'], ['low', 'low'], ['standard', 'standard'], ['hd', 'hd']] },
          { key: 'outputCount', labelKey: 'outputCountLabel', type: 'number', min: 1, max: 16, step: 1 },
          { key: 'refImageLimit', labelKey: 'refImageLimitLabel', type: 'number', min: 0, max: 64, step: 1 },
          { key: 'editStrength', labelKey: 'editStrengthLabel', type: 'number', min: 0, max: 1, step: 0.05 },
        ]
        if (adapter.includes('gemini')) rows.push({ key: 'aspectRatio', labelKey: 'ratioLabel', type: 'select', options: [['auto', 'Auto'], ['1:1', '1:1'], ['16:9', '16:9'], ['9:16', '9:16'], ['4:3', '4:3'], ['3:4', '3:4']] })
        if (adapter.includes('a1111') || adapter.includes('comfyui') || adapter === 'custom') {
          rows.push({ key: 'steps', labelKey: 'stepsLabel', type: 'number', min: 1, max: 150, step: 1 })
          rows.push({ key: 'cfgScale', labelKey: 'cfgLabel', type: 'number', min: 0, max: 30, step: 0.5 })
        }
        return rows
      }
      if (kind === 'video') {
        const rows = [
          { key: 'duration', labelKey: 'durationLabel', type: 'number', min: 1, max: 600, step: 1 },
          { key: 'resolution', labelKey: 'resolutionLabel', type: 'select', options: [['auto', 'Auto'], ['480p', '480p'], ['720p', '720p'], ['1080p', '1080p'], ['4k', '4K']] },
          { key: 'ratio', labelKey: 'ratioLabel', type: 'select', options: [['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:3', '4:3'], ['3:4', '3:4'], ['auto', 'Auto']] },
          { key: 'imageMode', labelKey: 'imageModeLabel', type: 'select', options: [['auto', 'Auto'], ['first_frame', 'first_frame'], ['first_last_frames', 'first_last_frames'], ['reference', 'reference']] },
          { key: 'refVideo', labelKey: 'refVideoLabel', type: 'switch' },
        ]
        if (adapter.includes('google') || adapter.includes('veo') || adapter.includes('kling')) rows.push({ key: 'generateAudio', labelKey: 'genAudioOptLabel', type: 'switch' })
        return rows
      }
      const rows = [
        { key: 'audioType', labelKey: 'audioTypeLabel', type: 'select', options: [['speech', 'speech'], ['music', 'music'], ['sound_effect', 'sound_effect']] },
        { key: 'voice', labelKey: 'voiceLabel', type: 'text' },
        { key: 'emotion', labelKey: 'emotionLabel', type: 'text' },
        { key: 'speed', labelKey: 'speedLabel', type: 'number', min: 0.5, max: 2, step: 0.05 },
        { key: 'volume', labelKey: 'volumeLabel', type: 'number', min: 0, max: 4, step: 0.1 },
        { key: 'lyrics', labelKey: 'lyricsLabel', type: 'textarea' },
        { key: 'duration', labelKey: 'durationLabel', type: 'number', min: 1, max: 3600, step: 1 },
      ]
      if (adapter.includes('elevenlabs')) rows.push({ key: 'stability', labelKey: 'stabilityLabel', type: 'number', min: 0, max: 1, step: 0.05 })
      return rows
    }

    function KeyValueEditor(props) {
      const [rows, setRows] = React.useState(() => {
        const obj = headersObjectOf(props.value)
        return Object.entries(obj).map(([key, value]) => ({ key, value }))
      })
      const emit = next => {
        setRows(next)
        props.onChange(headersObjectOf(next.map(r => ({ name: r.key, value: r.value }))))
      }
      return h('div', { className: 'mmgen-nat-editor', style: { gap: 6 }, 'data-kv-editor': props.testId || 'kv' },
        ...rows.map((r, idx) => h('div', { key: idx, style: { display: 'flex', gap: 6, alignItems: 'center' }, 'data-kv-row': idx },
          h('input', {
            className: 'mmgen-nat-input', style: { flex: 1, minWidth: 0 }, value: r.key, placeholder: props.t('headerKeyPlaceholder'),
            'data-kv-key': idx, onChange: e => emit(rows.map((it, i) => i === idx ? { ...it, key: e.target.value } : it)),
          }),
          h('input', {
            className: 'mmgen-nat-input', style: { flex: 1, minWidth: 0 }, value: r.value, placeholder: props.t('headerValuePlaceholder'),
            'data-kv-value': idx, onChange: e => emit(rows.map((it, i) => i === idx ? { ...it, value: e.target.value } : it)),
          }),
          h('button', { type: 'button', className: 'mmgen-nat-btnSecondary mmgen-nat-compactBtn', 'aria-label': 'Remove header', onClick: () => emit(rows.filter((_, i) => i !== idx)) }, '×'))),
        h('button', { type: 'button', className: 'mmgen-nat-btnSecondary mmgen-nat-compactBtn', style: { alignSelf: 'flex-start' }, 'data-add-kv': props.testId || 'kv', onClick: () => setRows(prev => [...prev, { key: '', value: '' }]) }, '+ ' + props.t('addHeader')))
    }

    function validateProviderProfileForm(form, allProviders, originalId) {
      const errors = {}
      const id = String(form.id || '').trim()
      if (!id) errors.id = 'errIdRequired'
      else if (!/^[A-Za-z0-9._-]+$/.test(id)) errors.id = 'errIdChars'
      else if ((allProviders || []).some(p => p.id === id && p.id !== originalId)) errors.id = 'errIdDup'
      return errors
    }

    function kindShortTitle(kind, t) {
      return kind === 'audio' ? t('kindShortAudio') : kind === 'video' ? t('kindShortVideo') : t('kindShortImage')
    }
    function natField(labelText, control, key) {
      return h('div', { key, className: 'mmgen-nat-field' }, h('label', { className: 'mmgen-nat-label' }, labelText), control)
    }
    function NatFold(props) {
      const [open, setOpen] = React.useState(props.defaultOpen !== false)
      return h('section', { className: 'mmgen-nat-fold', 'aria-label': props.title },
        h('div', { className: 'mmgen-nat-foldHead' },
          h('button', { type: 'button', className: 'mmgen-nat-foldToggle', 'aria-expanded': open, onClick: () => setOpen(v => !v) },
            h('span', null, props.title),
            h(ChevronDownNode, { size: 12, className: open ? '' : 'mmgen-nat-chevClosed' })),
          props.right ? h('span', { className: 'mmgen-nat-tag' }, props.right) : null),
        h('div', { className: 'mmgen-nat-foldBody', hidden: !open }, props.content !== undefined ? props.content : props.children))
    }

    function ProviderForm(props) {
      const { kind, provider, isNew, allProviders, store, t } = props
      const p = provider || {}
      const [form, setForm] = React.useState(() => ({ id: p.id || '', name: p.name || '', apiKey: '', secretId: '' }))
      const [defaultHeaders, setDefaultHeaders] = React.useState(() => headersObjectOf(p.defaultHeaders))
      const [confirmDel, setConfirmDel] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const errors = validateProviderProfileForm(form, allProviders, isNew ? null : p.id)
      const invalid = Object.keys(errors).length > 0
      const setF = (k, v) => setForm(prev => ({ ...prev, [k]: v }))
      const onSave = async () => {
        if (invalid || busy) return
        setBusy(true)
        const id = isNew ? String(form.id).trim() : p.id
        const baseClean = cleanProviderForPut(p)
        const nextP = {
          ...baseClean, id, name: String(form.name || '').trim() || id,
          defaultHeaders: headersArrayOf(defaultHeaders),
          models: Array.isArray(p.models) ? cloneJson(p.models) : [],
        }
        const key = String(form.apiKey || '').trim()
        if (key) nextP.apiKey = key
        if (form.secretId.trim()) nextP.secretId = form.secretId.trim()
        if (kind === 'image') { if (!nextP.apiKeyEnv) nextP.apiKeyEnv = slugCredentialRef(id, kind) }
        else if (!nextP.keyRef) nextP.keyRef = slugCredentialRef(id, kind)
        const secNow = sectionOf(store.getSnapshot().config, kind)
        let providers = (secNow.providers || []).map(x => cleanProviderForPut(x))
        if (isNew) providers = [...providers, nextP]
        else providers = providers.map(x => x.id === p.id ? { ...x, ...nextP, models: Array.isArray(p.models) ? p.models : (x.models || []) } : x)
        const nextActive = { ...(secNow.active || { providerId: '', model: '' }) }
        if (!nextActive.providerId) nextActive.providerId = id
        const nextSec = { ...secNow, providers, active: nextActive }
        const res = await store.putSection(kind, nextSec)
        setBusy(false)
        if (props.onFeedback) props.onFeedback(res)
        if (res.ok && props.onSaved) props.onSaved(id)
      }
      const onConfirmDelete = async () => {
        setBusy(true)
        const sec = sectionOf(store.getSnapshot().config, kind)
        const providers = (sec.providers || []).filter(x => x.id !== p.id)
        const nextActive = sec.active?.providerId === p.id ? { providerId: '', model: '' } : sec.active
        const res = await store.putSection(kind, { ...sec, providers, active: nextActive })
        setBusy(false)
        setConfirmDel(false)
        if (props.onFeedback) props.onFeedback(res)
        if (res.ok && props.onDeleted) props.onDeleted(p.id)
      }
      const hasKey = providerHasKey(p, kind)
      const isTc = p.adapter === 'tencent-tts' || p.protocol === 'tencent-tts'
      const idInput = h('input', {
        className: 'mmgen-nat-input', value: form.id, readOnly: !isNew, disabled: !isNew, 'data-field': 'id',
        'aria-label': t('fieldId'), 'aria-invalid': errors.id ? true : undefined, onChange: e => setF('id', e.target.value),
      })
      const idField = h('div', { className: 'mmgen-nat-field' }, h('label', { className: 'mmgen-nat-label' }, t('fieldId')), idInput,
        errors.id ? h('p', { className: 'mmgen-nat-error', 'data-field-error': 'id' }, t(errors.id)) : null)
      return h('div', { 'data-provider-form': p.id || 'new', className: 'mmgen-nat-editor' },
        h('div', { className: 'mmgen-nat-pair' },
          idField,
          natField(t('fieldName'), h('input', { className: 'mmgen-nat-input', value: form.name, 'data-field': 'name', 'aria-label': t('fieldName'), onChange: e => setF('name', e.target.value) }))),
        h('div', { className: 'mmgen-nat-field' },
          h('label', { className: 'mmgen-nat-label' }, t('fieldKey')),
          h('input', {
            className: 'mmgen-nat-input', type: 'password', autoComplete: 'new-password', value: form.apiKey,
            placeholder: hasKey ? t('fieldKeyPlaceholderSet') : t('fieldKeyPlaceholder'),
            'data-field': 'apiKey', 'aria-label': t('fieldKey'), onChange: e => setF('apiKey', e.target.value),
          }),
          h('div', { className: 'mmgen-nat-credRow', 'data-key-dot': hasKey ? 'configured' : 'missing' },
            h('span', { className: 'mmgen-nat-dot ' + (hasKey ? 'mmgen-nat-dotOk' : 'mmgen-nat-dotMiss'), 'aria-hidden': true }),
            h('span', { style: hasKey ? undefined : { color: 'var(--dsw-alias-state-error-primary)' } }, hasKey ? t('keyConfiguredText') : t('credentialMissingLabel')))),
        isTc ? natField(t('secretIdLabel'), h('input', { className: 'mmgen-nat-input', type: 'text', value: form.secretId, 'data-field': 'secretId', onChange: e => setF('secretId', e.target.value) })) : null,
        natField(t('defaultHeadersLabel'), h(KeyValueEditor, { value: defaultHeaders, onChange: setDefaultHeaders, t, testId: 'default-headers' })),
        h('div', { className: 'mmgen-nat-footer', 'data-editor-footer': 'provider' },
          h('div', { className: 'mmgen-nat-footLeft' },
            !isNew ? h('button', { type: 'button', className: 'mmgen-nat-btnDanger', 'data-delete-provider': p.id, disabled: busy, onClick: () => setConfirmDel(true) }, t('delete')) : null,
            confirmDel ? h('div', { className: 'mmgen-nat-confirmBar', 'data-confirm-popover': 'provider', role: 'alertdialog', 'aria-label': t('confirmDeleteTitle') },
              h('span', null, t('confirmDeleteBody')),
              h('button', { type: 'button', className: 'mmgen-nat-btnSecondary mmgen-nat-compactBtn', onClick: () => setConfirmDel(false) }, t('cancel')),
              h('button', { type: 'button', className: 'mmgen-nat-btnPrimary mmgen-nat-compactBtn', 'data-confirm-delete': p.id, disabled: busy, onClick: onConfirmDelete }, t('confirmDelete'))) : null),
          h('div', { className: 'mmgen-nat-actions' },
            h('button', { type: 'button', className: 'mmgen-nat-btnSecondary', 'data-cancel-provider': '1', disabled: busy, onClick: props.onCancel }, t('cancel')),
            h('button', { type: 'button', className: 'mmgen-nat-btnPrimary', disabled: invalid || busy, 'data-save-provider': '1', 'data-apply-provider': '1', onClick: onSave }, busy ? t('savingLabel') : t('applyLabel')))))
    }

    function ModelCardForm(props) {
      const { kind, provider, modelEntry, isNew, t, store, onFeedback } = props
      const init = modelEntry || { id: '', adapter: '', baseUrl: '', headers: {}, options: {}, promptPresetId: '', promptOptimization: true, customFormat: false }
      const [customFormat, setCustomFormat] = React.useState(init.customFormat === true)
      const [modelId, setModelId] = React.useState(init.id || '')
      const [modelName, setModelName] = React.useState(init.name || '')
      const [adapter, setAdapter] = React.useState(init.adapter || provider.adapter || provider.protocol || '')
      const [baseUrl, setBaseUrl] = React.useState(init.baseUrl || provider.baseUrl || '')
      const [headers, setHeaders] = React.useState(() => headersObjectOf(init.headers))
      const [options, setOptions] = React.useState(() => ({ ...(init.options || {}), ...(init.audioType && init.options?.audioType === undefined ? { audioType: init.audioType } : {}) }))
      const [presetId, setPresetId] = React.useState(init.promptPresetId || '')
      const [promptOpt, setPromptOpt] = React.useState(init.promptOptimization !== false)
      const [extraJson, setExtraJson] = React.useState('')
      const [extraErr, setExtraErr] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const baseUrlOk = validHttpBaseUrl(baseUrl)
      const idOk = String(modelId).trim() !== ''
      const invalid = !idOk || (customFormat ? !baseUrlOk : false) || extraErr
      const choices = Array.from(new Set([adapter || 'custom', ...GEN_ADAPTER_CHOICES[kind]]))
      const paramFields = modelParamFields(kind, adapter)
      const presets = presetsForKind(store.getSnapshot().config, kind)
      const defFmt = providerDefaultFormat(provider, modelEntry)

      const setOpt = (k, v) => setOptions(prev => ({ ...prev, [k]: v }))
      const onToggleCustomFormat = next => {
        if (next) {
          if (!baseUrl) setBaseUrl(defFmt.baseUrl || '')
          if (!adapter) setAdapter(defFmt.adapter || '')
        }
        setCustomFormat(next)
      }
      const onSave = async () => {
        if (invalid || busy) return
        let mergedOptions = { ...options }
        if (extraJson.trim()) {
          try {
            const parsed = JSON.parse(extraJson)
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { setExtraErr(true); return }
            mergedOptions = { ...mergedOptions, ...parsed }
          } catch { setExtraErr(true); return }
        }
        setBusy(true)
        const sec = sectionOf(store.getSnapshot().config, kind)
        const nextModelObj = {
          ...normalizeModelEntry(init, kind, provider),
          id: modelId.trim(), model: modelId.trim(), name: String(modelName || '').trim() || modelId.trim(), kind,
          customFormat: Boolean(customFormat),
          adapter: customFormat ? adapter.trim() : (modelEntry?.adapter || defFmt.adapter || adapter.trim()),
          baseUrl: customFormat ? baseUrl.trim() : (modelEntry?.baseUrl || ''),
          headers: customFormat ? { ...headers } : (modelEntry ? headersObjectOf(modelEntry.headers) : {}),
          options: mergedOptions, promptPresetId: presetId, promptOptimization: Boolean(promptOpt),
        }
        if (nextModelObj.options.audioType) nextModelObj.audioType = nextModelObj.options.audioType
        const nextProviders = upsertModelInProviders(sec.providers, kind, provider.id, nextModelObj, { isNew, originalId: modelEntry?.id })
        let active = { ...(sec.active || { providerId: '', model: '' }) }
        if (!isNew && modelEntry && active.providerId === provider.id && active.model === modelEntry.id && active.model !== nextModelObj.id) active = { ...active, model: nextModelObj.id }
        const res = await store.putSection(kind, { ...sec, providers: nextProviders, active })
        setBusy(false)
        if (onFeedback) onFeedback(res)
        if (res.ok && props.onSaved) props.onSaved(nextModelObj.id)
      }
      const onDeleteModel = async () => {
        setBusy(true)
        const sec = sectionOf(store.getSnapshot().config, kind)
        const providers = (sec.providers || []).map(p => p.id !== provider.id ? p : {
          ...p, models: (Array.isArray(p.models) ? p.models : []).filter(m => modelIdOf(m) !== modelEntry.id),
        })
        let active = sec.active
        if (active && active.providerId === provider.id && active.model === modelEntry.id) active = { ...active, model: '' }
        const res = await store.putSection(kind, { ...sec, providers, active })
        setBusy(false)
        if (onFeedback) onFeedback(res)
        if (res.ok && props.onDeleted) props.onDeleted(modelEntry.id)
      }

      const paramControl = field => {
        if (field.type === 'select') {
          return h('select', { className: 'mmgen-nat-input mmgen-nat-select', 'data-opt-field': field.key, value: options[field.key] === undefined ? '' : String(options[field.key]), onChange: e => setOpt(field.key, e.target.value) },
            h('option', { value: '' }, '—'),
            ...field.options.map(([v, lbl]) => h('option', { key: v, value: v }, lbl)))
        }
        if (field.type === 'switch') {
          return h('input', { type: 'checkbox', checked: options[field.key] === true, 'data-opt-field': field.key, onChange: e => setOpt(field.key, e.target.checked) })
        }
        if (field.type === 'textarea') {
          return h('textarea', { className: 'mmgen-nat-textarea', rows: 3, 'data-opt-field': field.key, value: options[field.key] || '', onChange: e => setOpt(field.key, e.target.value) })
        }
        return h('input', {
          className: 'mmgen-nat-input', type: field.type === 'number' ? 'number' : 'text', min: field.min, max: field.max, step: field.step,
          placeholder: field.placeholder || '', 'data-opt-field': field.key,
          value: options[field.key] !== undefined && options[field.key] !== null ? String(options[field.key]) : '',
          onChange: e => setOpt(field.key, field.type === 'number' ? (e.target.value === '' ? undefined : Number(e.target.value)) : e.target.value),
        })
      }
      const formatChildren = customFormat
        ? [
            natField(t('adapterSelectLabel'), h('select', { className: 'mmgen-nat-input mmgen-nat-select', value: adapter || 'custom', 'data-field': 'modelAdapter', onChange: e => setAdapter(e.target.value) },
              ...choices.map(c => h('option', { key: c, value: c }, c))), 'adapter'),
            h('div', { key: 'url', className: 'mmgen-nat-field' },
              h('label', { className: 'mmgen-nat-label' }, t('baseUrlLabel')),
              h('input', { className: 'mmgen-nat-input', value: baseUrl, placeholder: 'https://…', 'data-field': 'modelBaseUrl', 'aria-invalid': baseUrlOk ? undefined : true, onChange: e => setBaseUrl(e.target.value) }),
              !baseUrlOk ? h('p', { className: 'mmgen-nat-error', 'data-field-error': 'modelBaseUrl' }, t('errBaseUrl')) : null),
            natField(t('headersLabel'), h(KeyValueEditor, { value: headers, onChange: setHeaders, t, testId: 'model-headers' }), 'hdr'),
          ]
        : [h('p', { key: 'inherit', className: 'mmgen-nat-inherit', 'data-format-inherit-summary': '1' },
            t('useProviderDefaultFormat', { adapter: defFmt.adapter || '—', host: defFmt.host }))]

      return h('div', { 'data-model-form': (provider.id || '') + '/' + (modelEntry ? modelEntry.id : 'new'), 'data-custom-format': customFormat ? '1' : '0', className: 'mmgen-nat-editor' },
        h('div', { className: 'mmgen-nat-pair' },
          natField(t('modelNameLabel'), h('input', { className: 'mmgen-nat-input', value: modelName, placeholder: modelId || t('modelIdLabel'), 'data-field': 'modelDisplayName', onChange: e => setModelName(e.target.value) }), 'mname'),
          natField(t('modelIdLabel'), h('input', { className: 'mmgen-nat-input', value: modelId, 'data-field': 'modelId', 'aria-invalid': !idOk ? true : undefined, onChange: e => setModelId(e.target.value) }), 'mid')),
        h(SwitchControl, { checked: customFormat, label: t('customFormatLabel'), hint: t('customFormatHint'), testId: 'model-customFormat', onChange: onToggleCustomFormat }),
        ...formatChildren,
        h('div', { className: 'mmgen-nat-fold' },
          h('div', { className: 'mmgen-nat-foldTitle' }, t('modelParamsGroup')),
          h('div', { className: 'mmgen-nat-pair', 'data-model-params': kind },
            ...paramFields.map(f => f.type === 'switch'
              ? h('label', { key: f.key, className: 'mmgen-nat-paramSwitch' }, paramControl(f), h('span', null, t(f.labelKey)))
              : natField(t(f.labelKey), paramControl(f), f.key))),
          h('div', { className: 'mmgen-nat-field' },
            h('label', { className: 'mmgen-nat-label' }, t('extraOptionsLabel')),
            h('textarea', {
              className: 'mmgen-nat-textarea', rows: 2, value: extraJson, 'data-field': 'extraOptions',
              onChange: e => {
                setExtraJson(e.target.value)
                if (!e.target.value.trim()) setExtraErr(false)
                else { try { const v = JSON.parse(e.target.value); setExtraErr(!v || typeof v !== 'object' || Array.isArray(v)) } catch { setExtraErr(true) } }
              },
            }),
            extraErr ? h('p', { className: 'mmgen-nat-error' }, t('errExtraOptions')) : null)),
        h('div', { className: 'mmgen-nat-fold', 'data-model-prompt-settings': '1' },
          h('div', { className: 'mmgen-nat-foldTitle' }, t('promptSettingsLabel')),
          natField(t('presetLabel'), h('select', { className: 'mmgen-nat-input mmgen-nat-select', value: presetId, 'data-model-preset-select': '1', onChange: e => setPresetId(e.target.value) },
            h('option', { value: '' }, t('noPreset')),
            ...presets.map(pr => h('option', { key: pr.id, value: pr.id }, pr.name || pr.id)))),
          h(SwitchControl, { checked: promptOpt, label: t('promptOptLabel'), testId: 'model-promptOptimization', onChange: setPromptOpt })),
        h('div', { className: 'mmgen-nat-footer', 'data-editor-footer': 'model' },
          h('div', { className: 'mmgen-nat-footLeft' },
            !isNew ? h('button', { type: 'button', className: 'mmgen-nat-btnDanger', 'data-delete-model': modelEntry?.id, disabled: busy, onClick: onDeleteModel }, t('delete')) : null),
          h('div', { className: 'mmgen-nat-actions' },
            h('button', { type: 'button', className: 'mmgen-nat-btnSecondary', 'data-cancel-model': '1', disabled: busy, onClick: props.onCancel }, t('cancel')),
            h('button', { type: 'button', className: 'mmgen-nat-btnPrimary', disabled: invalid || busy, 'data-save-model': '1', 'data-apply-model': '1', onClick: onSave }, busy ? t('savingLabel') : t('applyLabel')))))
    }

    function ModelCard(props) {
      const { entry, provider, kind, t, expanded, onToggle } = props
      const key = provider.id + '/' + entry.id
      const summaryRow = h('div', { className: 'mmgen-nat-modelRow' },
        h('div', { className: 'mmgen-nat-modelSummary', 'data-model-row': key, onClick: onToggle },
          h('span', { className: 'mmgen-nat-modelSummaryId' }, entry.id),
          entry.name && entry.name !== entry.id ? h('span', { className: 'mmgen-nat-modelSummaryName' }, entry.name) : null,
          h('span', { className: 'mmgen-nat-tag' }, entry.adapter || provider.adapter || provider.protocol || kindShortTitle(kind, t))),
        !expanded ? h('button', { type: 'button', className: 'mmgen-nat-btnSecondary', 'data-model-edit': key, onClick: () => onToggle && onToggle() }, t('editLabel')) : null)
      return h('div', { className: 'mmgen-nat-modelEntry', 'data-model-card': entry.id, 'data-model-kind': kind },
        summaryRow,
        expanded ? h(ModelCardForm, {
          kind, provider, modelEntry: entry, isNew: false, t, store: props.store,
          onFeedback: props.onFeedback, onSaved: props.onSaved, onDeleted: props.onDeleted, onCancel: onToggle,
        }) : null)
    }

    function ProviderCard(props) {
      const { provider: p, expanded, kind, t } = props
      const [editingModelKey, setEditingModelKey] = React.useState(null)
      const [confirmRowDel, setConfirmRowDel] = React.useState(false)
      const [delBusy, setDelBusy] = React.useState(false)
      const count = Array.isArray(p.models) ? p.models.length : 0
      const dist = modelKindCounts(p, kind)
      const distText = GEN_KINDS.filter(k => dist[k] > 0).map(k => kindShortTitle(k, t) + dist[k]).join('/')
      const hasKey = providerHasKey(p, kind)
      const entries = modelsForProviderKind(p, kind)

      const onRowConfirmDelete = async () => {
        if (delBusy) return
        setDelBusy(true)
        const sec = sectionOf(props.store.getSnapshot().config, kind)
        const providers = (sec.providers || []).filter(x => x.id !== p.id)
        const nextActive = sec.active?.providerId === p.id ? { providerId: '', model: '' } : sec.active
        const res = await props.store.putSection(kind, { ...sec, providers, active: nextActive })
        setDelBusy(false)
        setConfirmRowDel(false)
        if (props.onFeedback) props.onFeedback(res)
        if (res.ok && props.onDeleted) props.onDeleted(p.id)
      }

      const modelNodes = entries.map(entry => {
        const k = p.id + '/' + entry.id
        return h(ModelCard, {
          key: k, provider: p, entry, kind, t, store: props.store,
          expanded: editingModelKey === k,
          onToggle: () => setEditingModelKey(prev => prev === k ? null : k),
          onFeedback: props.onFeedback,
          onSaved: () => setEditingModelKey(null),
          onDeleted: () => setEditingModelKey(null),
        })
      })
      const addingModel = editingModelKey === '__new__'
      return h('div', { className: 'mmgen-nat-rowCard' + (expanded ? ' mmgen-nat-rowCardOpen' : ''), 'data-provider-card': p.id, 'data-editing': expanded ? '1' : '0' },
        h('div', { className: 'mmgen-nat-rowHead', 'data-provider-row': p.id },
          h('div', { className: 'mmgen-nat-rowIdentity', 'data-provider-summary': p.id },
            h('span', { className: 'mmgen-nat-rowName' }, p.name || p.id),
            h('span', { className: 'mmgen-nat-route' }, p.id),
            h('span', { className: 'mmgen-nat-tag' }, t('modelsCount', { n: count })),
            distText ? h('span', { className: 'mmgen-nat-tag' }, distText) : null),
          h('span', { className: hasKey ? 'mmgen-nat-credRow' : 'mmgen-nat-missing', 'data-key-dot': hasKey ? 'configured' : 'missing' },
            h('span', { className: 'mmgen-nat-dot ' + (hasKey ? 'mmgen-nat-dotOk' : 'mmgen-nat-dotMiss'), 'aria-hidden': true }),
            !hasKey ? h('span', null, t('credentialMissingLabel')) : null),
          !expanded ? h('div', { className: 'mmgen-nat-rowActions' },
            h('button', { type: 'button', className: 'mmgen-nat-btnSecondary', 'data-provider-edit': p.id, onClick: () => props.onToggle && props.onToggle() }, t('editLabel')),
            h('button', { type: 'button', className: 'mmgen-nat-btnDanger', 'data-provider-delete': p.id, onClick: () => setConfirmRowDel(true) }, t('delete'))) : null),
        confirmRowDel && !expanded ? h('div', { className: 'mmgen-nat-confirmBar', 'data-provider-delete-confirm': p.id },
          h('span', null, t('confirmDeleteBody')),
          h('button', { type: 'button', className: 'mmgen-nat-btnSecondary mmgen-nat-compactBtn', onClick: () => setConfirmRowDel(false) }, t('cancel')),
          h('button', { type: 'button', className: 'mmgen-nat-btnPrimary mmgen-nat-compactBtn', 'data-confirm-delete-row': p.id, disabled: delBusy, onClick: onRowConfirmDelete }, t('confirmDelete'))) : null,
        expanded ? h(ProviderForm, {
          kind, provider: p, isNew: false, allProviders: props.allProviders, store: props.store,
          t, onFeedback: props.onFeedback,
          onSaved: id => { if (props.onSaved) props.onSaved(id); if (props.onClose) props.onClose() },
          onDeleted: id => { if (props.onDeleted) props.onDeleted(id); if (props.onClose) props.onClose() },
          onCancel: () => { if (props.onClose) props.onClose() },
        }) : null,
        h('div', { className: 'mmgen-nat-cardModels' },
          h('div', { className: 'mmgen-nat-subHead' },
            h('span', { className: 'mmgen-nat-foldTitle' }, t('modelsListTitle')),
            h('span', { className: 'mmgen-nat-tag' }, kindShortTitle(kind, t))),
          h('div', { className: 'mmgen-nat-modelList' },
            ...modelNodes,
            addingModel ? h('div', { className: 'mmgen-nat-fold' },
              h('div', { className: 'mmgen-nat-foldTitle' }, t('addModel')),
              h(ModelCardForm, {
                key: 'new-model-' + p.id + '-' + kind,
                kind, provider: p,
                modelEntry: { id: '', adapter: p.adapter || p.protocol || '', baseUrl: p.baseUrl || '', headers: {}, options: {}, promptPresetId: '', promptOptimization: true, customFormat: false },
                isNew: true, t, store: props.store, onFeedback: props.onFeedback,
                onSaved: () => setEditingModelKey(null), onCancel: () => setEditingModelKey(null),
              })) : null,
            entries.length === 0 && !addingModel ? h('p', { className: 'mmgen-nat-modelEmpty' }, t('noModelsShort')) : null,
            h('div', null, h('button', { type: 'button', className: 'mmgen-nat-addModelBtn', 'data-add-model': '1', 'data-add-model-for': p.id, onClick: () => setEditingModelKey(prev => prev === '__new__' ? null : '__new__') }, '+ ' + t('addModel')))))
      )
    }

    function ProviderManagerBlock(props) {
      const { kind, section, store, t } = props
      const [expandedId, setExpandedId] = React.useState(null)
      const [adding, setAdding] = React.useState(false)
      const providers = section.providers || []
      return h('div', { className: 'mmgen-nat-block', 'data-gen-block': 'providers' },
        h('div', { className: 'mmgen-nat-subHead' },
          h('h3', { className: 'mmgen-nat-blockTitle' }, t('providerGroup'))),
        adding ? h('div', { className: 'mmgen-nat-addCard', 'data-add-provider-card': '1' },
          h('div', { className: 'mmgen-nat-foldTitle' }, t('addProvider')),
          h(ProviderForm, {
            kind, provider: null, isNew: true, allProviders: providers, store, t,
            onFeedback: props.onFeedback,
            onSaved: () => { setAdding(false); setExpandedId(null) },
            onCancel: () => setAdding(false),
          })) : null,
        h('div', { className: 'mmgen-nat-rows' },
          ...providers.map(p => h(ProviderCard, {
            key: p.id, provider: p, kind, t, store, allProviders: providers,
            expanded: !adding && expandedId === p.id,
            onToggle: () => setExpandedId(prev => prev === p.id ? null : p.id),
            onClose: () => setExpandedId(null),
            onFeedback: props.onFeedback,
            onSaved: () => setExpandedId(null),
            onDeleted: () => setExpandedId(null),
          }))),
        h('div', { className: 'mmgen-nat-addActions' },
          h('button', { type: 'button', className: 'mmgen-nat-addButton', 'data-add-provider': '1', onClick: () => { setAdding(v => !v); setExpandedId(null) } }, '+ ' + t('addProvider'))))
    }

    function ModelProfilesBlock(props) {
      const { kind, section, store, t } = props
      const [expandedKey, setExpandedKey] = React.useState(null)
      const [adding, setAdding] = React.useState(false)
      const [targetProviderId, setTargetProviderId] = React.useState('')
      const providers = section.providers || []
      const pairs = []
      for (const p of providers) for (const entry of modelsForProviderKind(p, kind)) pairs.push({ provider: p, entry })
      return h('div', { className: 'mmgen-nat-block', 'data-gen-block': 'models' },
        h('div', { className: 'mmgen-nat-subHead' },
          h('div', { className: 'mmgen-nat-foldTitle' }, t('modelsGroup') + ' · ' + kindShortTitle(kind, t)),
          h('button', { type: 'button', className: 'mmgen-nat-addModelBtn', 'data-add-model': '1', onClick: () => {
            const firstP = providers.find(p => p.id === targetProviderId) || providers[0]
            setTargetProviderId(firstP ? firstP.id : '')
            setExpandedKey(null)
            setAdding(true)
          } }, '+ ' + t('addModel'))),
        adding ? h('div', { className: 'mmgen-nat-addCard' },
          natField(t('providerLabel'), h('select', { className: 'mmgen-nat-input mmgen-nat-select', value: targetProviderId, 'data-new-model-provider': '1', onChange: e => setTargetProviderId(e.target.value) },
            ...providers.map(p => h('option', { key: p.id, value: p.id }, p.name || p.id)))),
          providers.length > 0
            ? h(ModelCardForm, {
                key: 'new-model-' + targetProviderId,
                kind, provider: providers.find(p => p.id === targetProviderId) || providers[0],
                modelEntry: { id: '', adapter: '', baseUrl: (providers.find(p => p.id === targetProviderId) || providers[0])?.baseUrl || '', headers: {}, options: {}, promptPresetId: '', promptOptimization: true, customFormat: false },
                isNew: true, t, store, onFeedback: props.onFeedback,
                onSaved: () => setAdding(false), onCancel: () => setAdding(false),
              })
            : h('p', { className: 'mmgen-nat-error' }, t('noProviderInKind'))) : null,
        pairs.length === 0 && !adding ? h('p', { className: 'mmgen-nat-modelEmpty' }, t('noModelsShort')) : null,
        h('div', { className: 'mmgen-nat-modelList' },
          ...pairs.map(({ provider, entry }) => {
            const k = provider.id + '/' + entry.id
            return h(ModelCard, {
              key: k, provider, entry, kind, t, store,
              expanded: expandedKey === k,
              onToggle: () => setExpandedKey(prev => prev === k ? null : k),
              onFeedback: props.onFeedback,
              onSaved: () => setExpandedKey(null),
              onDeleted: () => setExpandedKey(null),
            })
          })))
    }

    function PresetLibraryBlock(props) {
      const { kind, config, store, t } = props
      const library = presetsForKind(config, kind)
      const libKey = JSON.stringify(library)
      const [draft, setDraft] = React.useState(() => cloneJson(library) || [])
      const lastLibKeyRef = React.useRef(libKey)
      const seqRef = React.useRef(1)
      const useFx = React.useEffect || (() => {})
      useFx(() => {
        if (lastLibKeyRef.current !== libKey) {
          lastLibKeyRef.current = libKey
          setDraft(cloneJson(library) || [])
        }
      }, [libKey])
      const updateItem = (idx, patch) => setDraft(prev => prev.map((it, i) => i === idx ? { ...it, ...patch } : it))
      const addItem = () => {
        const ids = new Set(draft.map(x => x.id))
        let n = seqRef.current++
        while (ids.has('preset-' + n)) n = seqRef.current++
        setDraft(prev => [...prev, { id: 'preset-' + n, name: t('newPresetName'), content: '{prompt}' }])
      }
      const removeItem = idx => setDraft(prev => prev.filter((_, i) => i !== idx))
      const hasEmptyName = draft.some(x => !String(x.name || '').trim())
      const hasEmptyContent = draft.some(x => !String(x.content || '').trim())
      const invalid = hasEmptyName || hasEmptyContent
      const onSave = async () => {
        if (invalid) return
        const img = cleanSectionForPut('image', sectionOf(config, 'image'))
        const nextPresets = { ...(img.defaults?.promptPresets || {}) }
        nextPresets[kind] = draft.map(x => ({ id: x.id, name: String(x.name).trim(), content: x.content }))
        const stillThere = nextPresets[kind].some(x => x.id === img.defaults?.promptPresetId)
        const nextDefaults = { ...(img.defaults || {}), promptPresets: nextPresets }
        if (!stillThere) nextDefaults.promptPresetId = ''
        const res = await store.putSection('image', { ...img, defaults: nextDefaults })
        if (typeof props.onFeedback === 'function') props.onFeedback(res)
      }
      const presetItems = draft.map((item, idx) => {
        const hasSlot = String(item.content || '').includes('{prompt}')
        return h('div', { key: item.id, className: 'mmgen-nat-presetItem', 'data-preset-item': item.id },
          h('div', { className: 'mmgen-nat-presetHead' },
            h('input', {
              className: 'mmgen-nat-input', style: { flex: 1, minWidth: 0 }, value: item.name, placeholder: t('presetNamePlaceholder'),
              'aria-label': t('presetNamePlaceholder'), 'aria-invalid': !String(item.name || '').trim() ? true : undefined,
              'data-preset-name': item.id, onChange: e => updateItem(idx, { name: e.target.value }),
            }),
            h('span', { className: 'mmgen-nat-tag', 'data-has-slot': hasSlot ? 'true' : 'false' }, hasSlot ? t('slotBadge') : t('fixedTemplateBadge')),
            h('button', { type: 'button', className: 'mmgen-nat-btnDanger mmgen-nat-compactBtn', onClick: () => removeItem(idx) }, t('delete'))),
          !String(item.name || '').trim() ? h('p', { className: 'mmgen-nat-error' }, t('errPresetName')) : null,
          h('textarea', {
            className: 'mmgen-nat-textarea', rows: 3, value: item.content, 'data-preset-content': item.id,
            onChange: e => updateItem(idx, { content: e.target.value }),
          }),
          hasEmptyContent && !String(item.content || '').trim() ? h('p', { className: 'mmgen-nat-error' }, t('errPresetContent')) : null)
      })
      const presetActions = h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
        h('button', { type: 'button', className: 'mmgen-nat-btnSecondary', 'data-add-preset': '1', onClick: addItem }, '+ ' + t('addPreset')),
        h('button', { type: 'button', className: 'mmgen-nat-btnPrimary', disabled: invalid, 'data-save-presets': '1', onClick: onSave }, t('savePresets')))
      return h('div', { className: 'mmgen-nat-editor', 'data-gen-block': 'prompt' },
        h(NatFold, { title: t('promptPresetsLabel'), defaultOpen: true, right: String(draft.length), content: [...presetItems, presetActions] }))
    }
    function CurrentModelBlock(props) {
      const { kind, section, store, t, onFeedback } = props
      const active = section.active || { providerId: '', model: '' }
      const providers = section.providers || []
      const isAuto = active.model === 'auto'
      const provider = activeProviderOf(section)
      const health = providerHealth(section, kind)
      const putActive = nextActive => {
        const sec = cleanSectionForPut(kind, section)
        return store.putSection(kind, { ...sec, active: nextActive }).then(r => { if (onFeedback) onFeedback(r); return r })
      }
      const kindModels = p => (p ? modelsForProviderKind(p, kind).map(e => e.id) : [])
      const onAutoClick = () => {
        if (isAuto) return
        const pid = providers.some(p => p.id === active.providerId) ? active.providerId : (providers[0] ? providers[0].id : '')
        putActive({ providerId: pid, model: 'auto' })
      }
      const onFixedClick = () => {
        if (!isAuto) return
        const p = provider || providers[0]
        const models = kindModels(p)
        const nextModel = active.model && active.model !== 'auto' && models.includes(active.model) ? active.model : (models[0] || '')
        putActive({ providerId: p ? p.id : '', model: nextModel })
      }
      const currentIds = kindModels(provider)
      const modelOptionList = (active.model && active.model !== 'auto' && !currentIds.includes(active.model) ? [active.model] : []).concat(currentIds)
      const providerSelect = natField(t('providerLabel'), h('select', {
        className: 'mmgen-nat-input mmgen-nat-select', value: active.providerId, 'aria-label': t('providerLabel'), 'data-gen-provider-select': '1',
        onChange: e => {
          const np = providers.find(p => p.id === e.target.value)
          const model = isAuto ? 'auto' : (kindModels(np)[0] || '')
          putActive({ providerId: e.target.value, model })
        },
      },
        h('option', { value: '' }, t('selectProvider')),
        ...providers.map(p => h('option', { key: p.id, value: p.id }, p.name || p.id))), 'provSel')
      const modelSelect = !isAuto ? natField(t('modelLabel'), h('select', {
        className: 'mmgen-nat-input mmgen-nat-select', value: active.model, 'aria-label': t('modelLabel'), 'data-gen-model-select': '1',
        onChange: e => putActive({ providerId: active.providerId, model: e.target.value }),
      }, modelOptionList.map(m => h('option', { key: m, value: m }, modelDisplayName(provider, m)))), 'modSel') : null
      return h('div', { className: 'mmgen-nat-rowCard mmgen-nat-currentCompact', 'data-gen-block': 'current-model' },
        h('div', { className: 'mmgen-nat-subHead' },
          h('span', { className: 'mmgen-nat-foldTitle' }, t('currentModelGroup')),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
            h('span', { className: 'mmgen-nat-credRow', 'data-gen-health': health.health },
              h('span', { className: 'mmgen-nat-dot ' + (health.health === 'ready' ? 'mmgen-nat-dotOk' : 'mmgen-nat-dotMiss'), 'aria-hidden': true }),
              h('span', null, t(health.labelKey))),
            h('div', { className: 'mmgen-nat-seg', role: 'radiogroup', 'aria-label': t('modelLabel') },
              h('button', { type: 'button', role: 'radio', 'aria-checked': isAuto, className: 'mmgen-nat-segBtn', 'data-segment': 'auto', 'data-active': isAuto ? 'true' : 'false', onClick: onAutoClick }, t('auto')),
              h('button', { type: 'button', role: 'radio', 'aria-checked': !isAuto, className: 'mmgen-nat-segBtn', 'data-segment': 'fixed', 'data-active': !isAuto ? 'true' : 'false', onClick: onFixedClick }, t('fixed'))))),
        h('div', { className: 'mmgen-nat-pair' }, providerSelect, modelSelect),
        isAuto ? h('p', { className: 'mmgen-nat-hint' }, t('autoPoolHint')) : null)
    }

    function buildProactiveReadPatch(config, value) {
      const sec = cleanSectionForPut('image', sectionOf(config, 'image'))
      return { image: { ...sec, defaults: { ...(sec.defaults || {}), proactiveRead: Boolean(value) } } }
    }

    function GenerationBehaviorBlock(props) {
      const { kind, config, store, t, onFeedback } = props
      const outVal = currentOutputLimit(config, kind)
      const preVal = sectionOf(config, 'image').defaults?.proactiveRead === true
      return h('div', { className: 'mmgen-nat-switchList', 'data-gen-block': 'output' },
        h(SwitchControl, {
          checked: outVal, label: t('outputLimitLabel'), hint: t('outputLimitDesc'), testId: 'settings-outputLimit',
          onChange: next => { store.putSections(buildOutputLimitPatch(config, kind, next)).then(r => onFeedback?.(r)) },
        }),
        h(SwitchControl, {
          checked: preVal, label: t('proactiveReadLabel'), hint: t('proactiveReadHint'), testId: 'settings-proactiveRead',
          onChange: next => { store.putSections(buildProactiveReadPatch(config, next)).then(r => onFeedback?.(r)) },
        }))
    }

    function PromptOptBlock(props) {
      const { kind, config, store, t, onFeedback } = props
      const val = currentPromptOpt(config, kind)
      return h(SwitchControl, {
        checked: val, label: t('promptOptLabel'), hint: t('promptOptHint'), testId: 'settings-promptOptimization',
        onChange: next => { store.putSections(buildPromptOptPatch(config, kind, next)).then(r => onFeedback?.(r)) },
      })
    }

    const BALANCE_API_PATH = '/api/dsh-multimodal-support/balance'
    function formatBalanceAmount(value, currency) {
      const n = Number(value)
      if (!Number.isFinite(n)) return '—'
      const sym = currency === 'USD' ? '$' : currency === 'CNY' || !currency ? '¥' : String(currency) + ' '
      return sym + n.toFixed(2)
    }
    function formatLocalClock(ts) {
      const d = new Date(Number(ts))
      if (!Number.isFinite(d.getTime())) return ''
      const p = n => String(n).padStart(2, '0')
      return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
    }

    function BalanceGroupCard(props) {
      const t = makeGenT(props.t, GEN_ZH)
      const useFx = React.useEffect || (() => {})
      const [state, setState] = React.useState({ status: 'loading', data: null, refreshing: false })
      const aliveRef = React.useRef(true)
      const busyRef = React.useRef(false)
      const loadRef = React.useRef(null)
      loadRef.current = async (force) => {
        if (!aliveRef.current || busyRef.current) return
        const f = typeof props.fetchImpl === 'function' ? props.fetchImpl
          : (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null)
        if (typeof f !== 'function') { setState(prev => ({ status: prev.data ? 'ready' : 'error', data: prev.data, refreshing: false })); return }
        busyRef.current = true
        if (force) setState(prev => ({ ...prev, refreshing: true }))
        try {
          const res = await f(force ? BALANCE_API_PATH + '?refresh=1' : BALANCE_API_PATH, { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
          const body = res && typeof res.json === 'function' ? await res.json() : null
          if (!res || res.ok === false || !body || body.ok !== true) throw new Error('balance unavailable')
          if (aliveRef.current) setState({ status: 'ready', data: body, refreshing: false })
        } catch {
          if (aliveRef.current) setState(prev => ({ status: prev.data ? 'ready' : 'error', data: prev.data, refreshing: false }))
        } finally { busyRef.current = false }
      }
      useFx(() => {
        aliveRef.current = true
        loadRef.current && loadRef.current(false)
        let timer = null
        try { if (typeof setInterval === 'function') { timer = setInterval(() => { loadRef.current && loadRef.current(false) }, 60000); if (timer && typeof timer.unref === 'function') timer.unref() } } catch {}
        return () => {
          aliveRef.current = false
          try { if (timer !== null && typeof clearInterval === 'function') clearInterval(timer) } catch {}
        }
      }, [])

      const items = state.data && Array.isArray(state.data.items) ? state.data.items : []
      const rows = items.map(item => {
        if (item.status === 'ok') {
          const ts = item.fetchedAt || (state.data && state.data.updatedAt)
          const clock = ts ? formatLocalClock(ts) : ''
          return h('div', { key: item.id, className: 'mmgen-nat-balRow', 'data-balance-item': item.id, 'data-balance-status': 'ok' },
            h('span', { className: 'mmgen-nat-dot mmgen-nat-dotOk', 'aria-hidden': true }),
            h('div', { className: 'mmgen-nat-balMain' },
              h('span', { className: 'mmgen-nat-balName' }, item.name || item.id),
              item.detail ? h('span', { className: 'mmgen-nat-hint' }, item.detail) : null),
            h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 } },
              h('span', { className: 'mmgen-nat-balAmount', 'data-balance-amount': item.id }, item.display || formatBalanceAmount(item.amount, item.currency)),
              clock ? h('span', { className: 'mmgen-nat-hint' }, t('balanceUpdatedPrefix') + ' ' + clock) : null))
        }
        const reason = item.error || t('balanceUnavailable')
        return h('div', { key: item.id, className: 'mmgen-nat-balRow', 'data-balance-item': item.id, 'data-balance-status': item.status || 'error', style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: '18px' } },
          h('span', null, (item.name || item.id) + '：' + reason))
      })

      return h('section', { className: 'mmgen-nat-groupCard', 'data-gen-settings-group': 'balance', 'aria-label': t('balanceGroupTitle') },
        h('div', { className: 'mmgen-nat-balHead' },
          h('h3', { className: 'mmgen-nat-groupTitle' }, t('balanceGroupTitle')),
          h('button', { type: 'button', className: 'mmgen-nat-btnSecondary mmgen-nat-compactBtn', 'data-balance-refresh': '1', disabled: Boolean(state.refreshing), onClick: () => { loadRef.current && loadRef.current(true) } }, state.refreshing ? t('balanceRefreshing') : t('balanceRefresh'))),
        h('div', { className: 'mmgen-nat-balList', 'aria-live': 'polite', role: 'status' },
          state.status === 'loading' ? h('p', { className: 'mmgen-nat-hint' }, t('balanceLoading')) : null,
          state.status === 'error' ? h('p', { className: 'mmgen-nat-hint' }, t('balanceLoadFailed')) : null,
          state.status === 'ready' && items.length === 0 ? h('p', { className: 'mmgen-nat-hint' }, t('balanceEmpty')) : null,
          ...rows),
        h('p', { className: 'mmgen-nat-hint', 'data-balance-footnote': '1' }, t('balanceFootnote')))
    }

    const PRICING_API_PATH = '/api/dsh-multimodal-support/pricing'
    const USAGE_API_PATH = '/api/dsh-multimodal-support/usage'
    const DEFAULT_UNIT_KEYS = ['image', 'second', '1k_chars', 'track', 'call']

    function normalizePriceUnits(unitsProp) {
      if (Array.isArray(unitsProp) && unitsProp.length) {
        return unitsProp.map(u => typeof u === 'string' ? u : (u && (u.value || u.id || u.key)) || '').filter(Boolean)
      }
      if (unitsProp && typeof unitsProp === 'object' && Object.keys(unitsProp).length) return Object.keys(unitsProp)
      return DEFAULT_UNIT_KEYS.slice()
    }
    function unitLabelText(unitKey, unitsProp, t) {
      const known = { image: 'unitImage', second: 'unitSecond', '1k_chars': 'unit1kChars', track: 'unitTrack', call: 'unitCall' }
      if (known[unitKey]) return t(known[unitKey])
      if (unitsProp && !Array.isArray(unitsProp) && unitsProp[unitKey]) {
        const e = unitsProp[unitKey]
        if (typeof e === 'string') return e
        if (e && (e.zh || e.en)) return e.zh || e.en
      }
      return unitKey || ''
    }
    function priceValueOfRow(row) {
      const v = row && (row.price !== undefined ? row.price : row.unitPrice)
      const n = Number(v)
      return Number.isFinite(n) ? n : 0
    }
    function formatUsageCost(cost, currency) {
      if (cost === null || cost === undefined || cost === '') return '—'
      return formatBalanceAmount(cost, currency || 'CNY')
    }

    function PriceEntryForm(props) {
      const initial = props.initial || null
      const providers = Array.isArray(props.providers) ? props.providers : []
      const t = props.t
      const [providerId, setProviderId] = React.useState(() => initial?.providerId || (providers[0] ? providers[0].id : ''))
      const [modelId, setModelId] = React.useState(() => initial?.modelId || '')
      const [unit, setUnit] = React.useState(() => initial?.unit || 'image')
      const [price, setPrice] = React.useState(() => initial ? String(initial.price ?? '') : '')
      const [currency, setCurrency] = React.useState(() => initial?.currency || 'CNY')
      const provider = providers.find(p => p.id === providerId)
      const modelOptions = provider ? modelIdsOfProvider(provider) : []
      const unitKeys = normalizePriceUnits(props.units)
      const providerOptions = providers.map(p => p.id)
      if (providerId && !providerOptions.includes(providerId)) providerOptions.push(providerId)
      const priceNum = price === '' ? NaN : Number(price)
      const invalid = !String(providerId).trim() || !String(modelId).trim() || !Number.isFinite(priceNum) || priceNum < 0
      const submit = () => {
        if (invalid || props.busy) return
        props.onSubmit({ providerId: String(providerId).trim(), modelId: String(modelId).trim(), unit, price: priceNum, currency: String(currency || '').trim() || 'CNY' })
      }
      const providerOptionNodes = providerOptions.map(id => { const p = providers.find(x => x.id === id); return h('option', { key: id, value: id }, (p && (p.name || p.id)) || id) })
      const modelOptionNodes = modelOptions.map(m => h('option', { key: m, value: m }))
      const unitOptionNodes = unitKeys.map(u => h('option', { key: u, value: u }, unitLabelText(u, props.units, t)))
      const provSelect = h('select', { className: 'mmgen-nat-input mmgen-nat-select', value: providerId, 'data-pricing-field': 'providerId', onChange: e => setProviderId(e.target.value) }, providerOptionNodes)
      const modelInput = h('input', { className: 'mmgen-nat-input', list: 'mmgen-pricing-model-dl', value: modelId, 'data-pricing-field': 'modelId', onChange: e => setModelId(e.target.value) })
      const unitSelect = h('select', { className: 'mmgen-nat-input mmgen-nat-select', value: unit, 'data-pricing-field': 'unit', onChange: e => setUnit(e.target.value) }, unitOptionNodes)
      const priceInput = h('input', { className: 'mmgen-nat-input', type: 'number', min: 0, step: '0.0001', value: price, 'data-pricing-field': 'price', onChange: e => setPrice(e.target.value) })
      const currencyInput = h('input', { className: 'mmgen-nat-input', value: currency, 'data-pricing-field': 'currency', onChange: e => setCurrency(e.target.value) })
      const actionsRow = h('div', { className: 'mmgen-nat-actions' },
        h('button', { type: 'button', className: 'mmgen-nat-btnSecondary', 'data-pricing-cancel': '1', disabled: Boolean(props.busy), onClick: props.onCancel }, t('cancel')),
        h('button', { type: 'button', className: 'mmgen-nat-btnPrimary', 'data-pricing-save': '1', disabled: invalid || Boolean(props.busy), onClick: submit }, t('save')))
      return h('div', { className: 'mmgen-nat-editor', 'data-pricing-form': '1' },
        h('div', { className: 'mmgen-nat-pair' }, natField(t('providerLabel'), provSelect, 'prov'), natField(t('modelLabel'), modelInput, 'mod')),
        h('datalist', { id: 'mmgen-pricing-model-dl' }, modelOptionNodes),
        h('div', { className: 'mmgen-nat-pair' }, natField(t('unitLabel'), unitSelect, 'unit'), natField(t('unitPriceLabel'), priceInput, 'price')),
        h('div', { className: 'mmgen-nat-pair' }, natField(t('currencyLabel'), currencyInput, 'cur')),
        actionsRow
      )
    }

    function PricingGroupCard(props) {
      const t = props.t
      const useFx = React.useEffect || (() => {})
      const [state, setState] = React.useState({ rows: null, units: null, error: '' })
      const [editing, setEditing] = React.useState(null) // null closed; { idx: number|null }
      const [busy, setBusy] = React.useState(false)
      const [statusMsg, setStatusMsg] = React.useState('')
      const loadRef = React.useRef(null)
      loadRef.current = async () => {
        const f = typeof props.fetchImpl === 'function' ? props.fetchImpl : (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null)
        if (!f) { setState(prev => ({ ...prev, rows: prev.rows || [], error: t('pricingLoadFailed') })); return }
        try {
          const res = await f(PRICING_API_PATH, { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
          const body = res && typeof res.json === 'function' ? await res.json() : null
          if (!res || res.ok === false || !body || body.ok !== true) throw new Error('load failed')
          setState({ rows: Array.isArray(body.prices) ? body.prices : [], units: body.units || null, error: '' })
        } catch { setState(prev => ({ rows: prev.rows || [], units: prev.units, error: t('pricingLoadFailed') })) }
      }
      useFx(() => { loadRef.current && loadRef.current() }, [])

      const submitRows = async nextRows => {
        if (busy) return false
        const f = typeof props.fetchImpl === 'function' ? props.fetchImpl : (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null)
        if (!f) { setState(prev => ({ ...prev, error: t('pricingSaveFailed') })); return false }
        setBusy(true)
        try {
          const res = await f(PRICING_API_PATH, {
            method: 'PUT', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prices: nextRows }),
          })
          const body = res && typeof res.json === 'function' ? await res.json() : null
          if (!res || res.ok === false || !body || body.ok !== true) throw new Error('save failed')
          setState(prev => ({ ...prev, rows: Array.isArray(body.prices) ? body.prices : nextRows, error: '' }))
          setStatusMsg(t('pricingSaved'))
          setBusy(false)
          return true
        } catch {
          setState(prev => ({ ...prev, error: t('pricingSaveFailed') }))
          setStatusMsg('')
          setBusy(false)
          return false
        }
      }
      const providers = Array.isArray(props.providers) ? props.providers : []
      const providerNameOf = id => { const p = providers.find(x => x.id === id); return (p && (p.name || p.id)) || id }
      const rows = Array.isArray(state.rows) ? state.rows : []
      const unitKeysLabel = row => unitLabelText(row.unit || 'image', state.units, t)
      const saveForm = async entry => {
        const isEdit = editing && typeof editing.idx === 'number'
        const next = isEdit ? rows.map((r, i) => i === editing.idx ? entry : r) : [...rows, entry]
        const ok = await submitRows(next)
        if (ok) setEditing(null)
      }
      const removeRow = async idx => {
        await submitRows(rows.filter((_, i) => i !== idx))
      }
      return h('section', { className: 'mmgen-nat-groupCard', 'data-gen-settings-group': 'pricing', 'aria-label': t('pricingTitle') },
        h('div', { className: 'mmgen-nat-balHead' },
          h('h3', { className: 'mmgen-nat-groupTitle' }, t('pricingTitle')),
          h('button', { type: 'button', className: 'mmgen-nat-btnSecondary mmgen-nat-compactBtn', 'data-pricing-add': '1', onClick: () => { setEditing(prev => prev && prev.idx === null ? null : { idx: null }); setStatusMsg('') } }, t('pricingAdd'))),
        state.error ? h('div', { role: 'alert', className: 'mmgen-nat-error', 'data-pricing-error': '1' }, state.error) : null,
        h('div', { 'aria-live': 'polite' }, statusMsg ? h('p', { className: 'mmgen-nat-hint', 'data-pricing-status': '1' }, statusMsg) : null),
        state.rows === null ? h('p', { className: 'mmgen-nat-hint' }, t('balanceLoading')) : null,
        editing ? h(PriceEntryForm, {
          initial: editing.idx !== null && rows[editing.idx] ? rows[editing.idx] : null,
          providers, units: state.units, t, busy,
          onSubmit: saveForm, onCancel: () => setEditing(null),
        }) : null,
        state.rows !== null && rows.length === 0 && !editing ? h('p', { className: 'mmgen-nat-hint', 'data-pricing-empty': '1' }, t('pricingEmpty')) : null,
        ...rows.map((row, idx) => h('div', { key: (row.providerId || '') + '/' + (row.modelId || '') + '-' + idx, className: 'mmgen-nat-balRow', 'data-pricing-row': String(idx) },
          h('div', { className: 'mmgen-nat-balMain' },
            h('span', { className: 'mmgen-nat-balName' }, providerNameOf(row.providerId) + ' · ' + String(row.modelId || '')),
            h('span', { className: 'mmgen-nat-hint', 'data-pricing-unit-price': '1' }, formatBalanceAmount(priceValueOfRow(row), row.currency || 'CNY') + '/' + unitKeysLabel(row))),
          h('div', { className: 'mmgen-nat-rowActions' },
            h('button', { type: 'button', className: 'mmgen-nat-btnSecondary', 'data-pricing-edit': String(idx), onClick: () => { setEditing({ idx }); setStatusMsg('') } }, t('editLabel')),
            h('button', { type: 'button', className: 'mmgen-nat-btnDanger', 'data-pricing-delete': String(idx), disabled: busy, onClick: () => removeRow(idx) }, t('delete')))))
      )
    }

    function UsageGroupCard(props) {
      const t = props.t
      const useFx = React.useEffect || (() => {})
      const [state, setState] = React.useState({ summary: null, error: false, loading: true })
      const loadRef = React.useRef(null)
      loadRef.current = async () => {
        const f = typeof props.fetchImpl === 'function' ? props.fetchImpl : (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null)
        if (!f) { setState({ summary: null, error: true, loading: false }); return }
        try {
          const res = await f(USAGE_API_PATH, { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
          const body = res && typeof res.json === 'function' ? await res.json() : null
          if (!res || res.ok === false || !body || body.ok !== true) throw new Error('usage load failed')
          setState({ summary: body.summary || {}, error: false, loading: false })
        } catch { setState(prev => ({ summary: prev.summary, error: !prev.summary, loading: false })) }
      }
      useFx(() => { loadRef.current && loadRef.current() }, [])
      const summary = state.summary || {}
      const currency = summary.currency || 'CNY'
      const stats = [
        ['today', t('usageToday')],
        ['month', t('usageMonth')],
        ['total', t('usageTotal')],
      ]
      const byModel = Array.isArray(summary.byModel) ? summary.byModel : []
      return h('section', { className: 'mmgen-nat-groupCard', 'data-gen-settings-group': 'usage', 'aria-label': t('usageTitle') },
        h('div', { className: 'mmgen-nat-balHead' },
          h('h3', { className: 'mmgen-nat-groupTitle' }, t('usageTitle')),
          h('button', { type: 'button', className: 'mmgen-nat-btnSecondary mmgen-nat-compactBtn', 'data-usage-refresh': '1', onClick: () => { setState(prev => ({ ...prev, loading: true })); loadRef.current && loadRef.current() } }, t('balanceRefresh'))),
        h('div', { 'aria-live': 'polite', className: 'mmgen-nat-editor' },
          state.loading && !state.summary ? h('p', { className: 'mmgen-nat-hint' }, t('balanceLoading')) : null,
          state.error ? h('p', { className: 'mmgen-nat-error', 'data-usage-error': '1' }, t('usageLoadFailed')) : null,
          state.summary ? h('div', { className: 'mmgen-nat-statGrid' },
            ...stats.map(([key, label]) => h('div', { key, className: 'mmgen-nat-statBox', 'data-usage-stat': key },
              h('span', { className: 'mmgen-nat-label' }, label),
              h('span', { className: 'mmgen-nat-statValue', 'data-usage-cost': '1' }, formatUsageCost(summary[key]?.cost, currency)),
              h('span', { className: 'mmgen-nat-hint', 'data-usage-count': '1' }, String(summary[key]?.count ?? 0) + ' ' + t('usageCountUnit'))))) : null,
          state.summary ? byModel.map(item => h('div', { key: (item.providerId || '') + '/' + (item.modelId || ''), className: 'mmgen-nat-balRow', 'data-usage-model': String(item.providerId || '') + '/' + String(item.modelId || '') },
            h('div', { className: 'mmgen-nat-balMain' },
              h('span', { className: 'mmgen-nat-balName' }, String(item.providerId || '') + '/' + String(item.modelId || '')),
              h('span', { className: 'mmgen-nat-hint', 'data-usage-model-count': '1' }, t('usageCountLabel') + ' ' + String(item.count ?? 0))),
            h('span', { className: 'mmgen-nat-balAmount', 'data-usage-model-cost': '1' }, formatUsageCost(item.cost, currency)))) : null,
          state.summary && byModel.length === 0 ? h('p', { className: 'mmgen-nat-hint', 'data-usage-empty': '1' }, t('usageEmpty')) : null)
      )
    }

    const CONFIRM_DEFAULTS = { timeoutSeconds: 120, showCost: true, showFullPrompt: true, showRefs: true, hintAfterReject: true, skipModels: 'mimo-tts, mimo-v2.5-tts' }
    function readConfirmationValues(store) {
      const wire = (store && store.getSnapshot && store.getSnapshot().wire) || {}
      const raw = (wire.behavior && wire.behavior.confirmation) || {}
      const timeoutNum = raw.timeoutSeconds === undefined || raw.timeoutSeconds === null || raw.timeoutSeconds === '' ? NaN : Number(raw.timeoutSeconds)
      return {
        timeoutSeconds: Number.isFinite(timeoutNum) ? timeoutNum : CONFIRM_DEFAULTS.timeoutSeconds,
        showCost: raw.showCost !== false,
        showFullPrompt: raw.showFullPrompt !== false,
        showRefs: raw.showRefs !== false,
        hintAfterReject: raw.hintAfterReject !== false,
        skipModels: typeof raw.skipModels === 'string' ? raw.skipModels : CONFIRM_DEFAULTS.skipModels,
      }
    }

    function ConfirmationSettingsCard(props) {
      const { store, t, onFeedback } = props
      const useFx = React.useEffect || (() => {})
      const current = readConfirmationValues(store)
      const [skipDraft, setSkipDraft] = React.useState(current.skipModels)
      const skipSavedRef = React.useRef(current.skipModels)
      useFx(() => { skipSavedRef.current = current.skipModels; setSkipDraft(current.skipModels) }, [current.skipModels])
      const save = patch => {
        const next = { ...current, ...patch }
        skipSavedRef.current = next.skipModels
        store.putSections({ behavior: { confirmation: next } }).then(r => { if (onFeedback) onFeedback(r) }).catch(() => { if (onFeedback) onFeedback({ ok: false }) })
      }
      const saveSkip = () => {
        const val = String(skipDraft ?? '').trim()
        if (val === skipSavedRef.current) return
        save({ skipModels: val })
      }
      const timeoutSelect = h('select', {
        className: 'mmgen-nat-input mmgen-nat-select', value: String(current.timeoutSeconds), 'data-confirm-timeout': '1',
        onChange: e => { const v = Number(e.target.value); save({ timeoutSeconds: Number.isFinite(v) ? v : 120 }) },
      }, ...[30, 60, 120, 300, 600, 0].map(v => h('option', { key: v, value: String(v) }, v === 0 ? t('timeoutNever') : v + ' ' + t('secondsUnit'))))

      const skipInput = h('input', {
        className: 'mmgen-nat-input', value: skipDraft, 'data-confirm-skipModels': '1',
        onChange: e => setSkipDraft(e.target.value),
        onBlur: () => saveSkip(),
        onKeyDown: e => { if (e.key === 'Enter') { e.preventDefault?.(); saveSkip() } },
      })
      const switchDefs = [
        ['showCost', t('confirmShowCostLabel'), 'data-confirm-showCost'],
        ['showFullPrompt', t('confirmShowFullPromptLabel'), 'data-confirm-showFullPrompt'],
        ['showRefs', t('confirmShowRefsLabel'), 'data-confirm-showRefs'],
        ['hintAfterReject', t('confirmHintAfterRejectLabel'), 'data-confirm-hintAfterReject'],
      ]
      return h('section', { className: 'mmgen-nat-groupCard', 'data-gen-settings-group': 'confirmation', 'aria-label': t('confirmGroupTitle') },
        h('h3', { className: 'mmgen-nat-groupTitle' }, t('confirmGroupTitle')),
        h('div', { className: 'mmgen-nat-field' },
          h('label', { className: 'mmgen-nat-label' }, t('confirmTimeoutLabel')),
          timeoutSelect,
          h('p', { className: 'mmgen-nat-hint' }, t('confirmTimeoutHint'))),
        h('div', { className: 'mmgen-nat-switchList' },
          ...switchDefs.map(([key, label, dataAttr]) => h(SwitchControl, {
            key, checked: current[key], label, testId: 'settings-confirm-' + key,
            extra: { [dataAttr]: '1', 'data-confirm-key': key },
            onChange: next => save({ [key]: Boolean(next) }),
          }))),
        h('div', { className: 'mmgen-nat-field' },
          h('label', { className: 'mmgen-nat-label' }, t('skipModelsLabel')),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('div', { style: { flex: 1, minWidth: 0 } }, skipInput),
            h('button', { type: 'button', className: 'mmgen-nat-btnSecondary mmgen-nat-compactBtn', 'data-confirm-skipSave': '1', onClick: saveSkip }, t('save'))),
          h('p', { className: 'mmgen-nat-hint' }, t('skipModelsHint')))
      )
    }

    function GenerationSettingsBody(props) {
      const { kind, store, t } = props
      const tab = props.tab === 'settings' ? 'settings' : 'models'
      React.useSyncExternalStore(cb => store.subscribe(cb), () => store.getSnapshot())
      const [toast, setToast] = React.useState(null)
      const seqRef = React.useRef(0)
      const onFeedback = res => {
        const ok = res && res.ok
        const text = ok ? t('savedToast') : t('saveFailedToast', { message: (res && res.error) || t('saveFailed') })
        setToast({ seq: ++seqRef.current, text })
      }
      const config = store.getSnapshot().config || { image: sectionOf({}, 'image'), audio: sectionOf({}, 'audio'), video: sectionOf({}, 'video') }
      const section = sectionOf(config, kind)
      const combinedProviders = []
      for (const k of GEN_KINDS) for (const p of sectionOf(config, k).providers || []) if (p && p.id && !combinedProviders.some(x => x.id === p.id)) combinedProviders.push(p)
      const kindSeg = h('div', { className: 'mmgen-nat-seg', role: 'radiogroup', 'aria-label': t('modelLabel') },
        ...GEN_KINDS.map(k => h('button', {
          key: k, type: 'button', role: 'radio', 'aria-checked': kind === k, className: 'mmgen-nat-segBtn',
          'data-kind-segment': k, 'data-active': kind === k ? 'true' : 'false', onClick: () => props.onSwitchKind && props.onSwitchKind(k),
        }, kindShortTitle(k, t))))
      const content = tab === 'settings'
        ? [
            h('div', { className: 'mmgen-nat-block', key: 'setKind' },
              h('div', { className: 'mmgen-nat-subHead' }, h('span', { className: 'mmgen-nat-foldTitle' }, kindShortTitle(kind, t))), kindSeg),
            h('section', { key: 'promptCard', className: 'mmgen-nat-groupCard', 'data-gen-settings-group': 'prompt', 'aria-label': t('promptGroup') },
              h('h3', { className: 'mmgen-nat-groupTitle' }, t('promptGroup')),
              h(PromptOptBlock, { kind, config, store, t, onFeedback }),
              h('div', { className: 'mmgen-nat-divider' }),
              h(PresetLibraryBlock, { kind, config, store, t, onFeedback })),
            h('section', { key: 'behaviorCard', className: 'mmgen-nat-groupCard', 'data-gen-settings-group': 'behavior', 'aria-label': t('behaviorGroup') },
              h('h3', { className: 'mmgen-nat-groupTitle' }, t('behaviorGroup')),
              h(GenerationBehaviorBlock, { kind, config, store, t, onFeedback })),
            h(ConfirmationSettingsCard, { key: 'confirmCard', config, store, t, onFeedback }),
            h(BalanceGroupCard, { key: 'balanceCard', t, fetchImpl: props.fetchImpl }),
            h(PricingGroupCard, { key: 'pricingCard', t, fetchImpl: props.fetchImpl, providers: combinedProviders }),
            h(UsageGroupCard, { key: 'usageCard', t, fetchImpl: props.fetchImpl }),
          ]
        : [
            h('div', { className: 'mmgen-nat-block', key: 'kindBar' }, kindSeg),
            h(CurrentModelBlock, { key: 'currentModel', kind, section, config, store, t, onFeedback }),
            h(ProviderManagerBlock, { key: 'providers', kind, section, store, t, onFeedback }),
          ]
      return h('div', { className: 'mmgen-nat-panel', 'data-gen-settings-body': kind, 'data-gen-tab-panel': tab },
        ...content,
        toast ? h(ToastNode, { key: toast.seq, toastKey: toast.seq, text: toast.text, onDone: () => setToast(null) }) : null)
    }

    function GenerationSettingsPage(props) {
      const store = props.store
      const snap = React.useSyncExternalStore(cb => store.subscribe(cb), () => store.getSnapshot())
      const t = makeGenT(props.t, GEN_ZH)
      const [kind, setKind] = React.useState(GEN_KINDS.includes(snap.activeKind) ? snap.activeKind : 'image')
      const [tab, setTab] = React.useState('models')
      const useFx = React.useEffect || (() => {})
      useFx(() => { store.refresh().catch(() => {}) }, [])
      useFx(() => { if (GEN_KINDS.includes(snap.activeKind)) setKind(snap.activeKind) }, [snap.activeKind])
      const switchKind = k => { setKind(k); store.setActiveKind(k) }
      return h('div', { className: 'mmgen-nat-page', 'data-gen-settings-page': '1' },
        h('style', null, GEN_UI_CSS + GEN_NAT_CSS),
        h('button', {
          type: 'button', className: 'mmgen-nat-back', 'data-gen-back-models': '1',
          onClick: () => { if (props.openSettings) props.openSettings('models') },
        }, t('backToModels')),
        h('div', { className: 'mmgen-nat-sectionHeader' },
          h('h2', { className: 'mmgen-nat-title' }, t('nativeTitle')),
          h('p', { className: 'mmgen-nat-intro' }, t('nativeIntro'))),
        h('div', { className: 'mmgen-nat-seg', role: 'tablist', 'aria-label': t('nativeTitle') },
          h('button', { type: 'button', role: 'tab', 'aria-selected': tab === 'models', className: 'mmgen-nat-segBtn', 'data-gen-tab': 'models', 'data-active': tab === 'models' ? 'true' : 'false', onClick: () => setTab('models') }, t('tabModels')),
          h('button', { type: 'button', role: 'tab', 'aria-selected': tab === 'settings', className: 'mmgen-nat-segBtn', 'data-gen-tab': 'settings', 'data-active': tab === 'settings' ? 'true' : 'false', onClick: () => setTab('settings') }, t('tabSettings'))),
        h(GenerationSettingsBody, { kind, tab, store, t, fetchImpl: props.fetchImpl, onSwitchKind: switchKind }))
    }

    function GenerationModelsFooterLink(props) {
      const t = makeGenT(props.t, GEN_ZH)
      return h('div', { className: 'mmgen-footerLinkWrap', style: { marginTop: 20, paddingTop: 14, borderTop: '0.5px solid var(--dsw-alias-border-l1)', display: 'flex', flexDirection: 'column', gap: 4 } },
        h('style', null, GEN_UI_CSS),
        h('span', { className: 'mmgen-secGroupTitle' }, t('navLabel')),
        h('button', {
          type: 'button', className: 'mmgen-footerLink', 'data-gen-footer-link': '1',
          onClick: () => {
            if (props.openSettings) props.openSettings(GEN_SETTINGS_SECTION_ID)
          },
        }, t('manageLink')))
    }
    // Compact third-row (dsh-multimodal-generation) config card for the Plugins page:
    // per-kind Auto/fixed current model + quick output switches + link to the full
    // sidebar Generation section. Provider/model CRUD stays in settings.
    function GenerationRowCard(props) {
      const store = props.store || getGenerationStore()
      const snap = React.useSyncExternalStore(cb => store.subscribe(cb), () => store.getSnapshot())
      const t = makeGenT(props.t, GEN_ZH)
      const useFx = React.useEffect || (() => {})
      const [toast, setToast] = React.useState(null)
      const seqRef = React.useRef(0)
      useFx(() => { store.refresh().catch(() => {}) }, [])
      if (props.view === 'summary') return t('rowSummary')
      const config = snap.config || normalizePublicConfig({})
      const onFeedback = res => {
        const ok = res && res.ok
        const text = ok ? t('savedToast') : t('saveFailedToast', { message: (res && res.error) || t('saveFailed') })
        setToast({ seq: ++seqRef.current, text })
      }
      const putQuiet = promise => Promise.resolve(promise).then(onFeedback).catch(err => onFeedback({ ok: false, error: String(err && err.message || err) }))
      const outKind = GEN_KINDS.includes(snap.activeKind) ? snap.activeKind : 'image'

      const kindRow = kind => {
        const sec = sectionOf(config, kind)
        const active = sec.active || { providerId: '', model: '' }
        const providers = sec.providers || []
        const isAuto = active.model === 'auto'
        const provider = activeProviderOf(sec) || providers[0] || null
        const kindModelsOf = p => modelsForProviderKind(p, kind).map(e => e.id)
        const currentIds = provider ? kindModelsOf(provider) : []
        const modelOptionList = (active.model && active.model !== 'auto' && !currentIds.includes(active.model) ? [active.model] : []).concat(currentIds)
        const write = (pid, m) => { putQuiet(writeActive(kind, pid, m, store)) }
        const onAutoClick = () => {
          if (isAuto) return
          const pid = providers.some(p => p.id === active.providerId) ? active.providerId : (providers[0] ? providers[0].id : '')
          if (pid) write(pid, 'auto')
        }
        const onFixedClick = () => {
          if (!isAuto) return
          const p = activeProviderOf(sec) || providers[0]
          if (!p) return
          const ids = kindModelsOf(p)
          const nextModel = active.model && active.model !== 'auto' && ids.includes(active.model) ? active.model : (ids[0] || '')
          write(p.id, nextModel)
        }
        const seg = h('div', { className: 'mmgen-seg', role: 'radiogroup', 'aria-label': t('modelLabel'), 'data-gen-row-seg': kind },
          h('button', {
            type: 'button', role: 'radio', 'aria-checked': isAuto, className: 'mmgen-segBtn',
            'data-row-segment': 'auto', 'data-active': isAuto ? 'true' : 'false', onClick: onAutoClick,
          }, t('auto')),
          h('button', {
            type: 'button', role: 'radio', 'aria-checked': !isAuto, className: 'mmgen-segBtn',
            'data-row-segment': 'fixed', 'data-active': !isAuto ? 'true' : 'false', onClick: onFixedClick,
          }, t('fixed')))
        const providerField = h('div', { className: 'mmgen-field' },
          h('label', { className: 'mmgen-label' }, t('providerLabel')),
          h('select', {
            className: 'mmgen-select', value: active.providerId || (provider ? provider.id : ''), 'aria-label': t(kindTitleKey(kind)) + ' ' + t('providerLabel'),
            'data-gen-row-provider': kind,
            onChange: e => {
              const np = providers.find(p => p.id === e.target.value)
              const nextM = isAuto ? 'auto' : ((np ? kindModelsOf(np)[0] : '') || '')
              if (e.target.value) write(e.target.value, nextM)
            },
          },
            providers.map(p => h('option', { key: p.id, value: p.id }, p.name || p.id))))
        const modelField = !isAuto ? h('div', { className: 'mmgen-field' },
          h('label', { className: 'mmgen-label' }, t('modelLabel')),
          h('select', {
            className: 'mmgen-select', value: active.model || '', 'aria-label': t(kindTitleKey(kind)) + ' ' + t('modelLabel'),
            'data-gen-row-model': kind,
            onChange: e => { if (e.target.value && provider) write(provider.id, e.target.value) },
          }, modelOptionList.map(m => h('option', { key: m, value: m }, modelDisplayName(provider, m))))) : null
        return h('div', { key: kind, className: 'mmgen-block', 'data-gen-row-kind': kind, style: { gap: 8 } },
          h('div', { className: 'mmgen-groupHead' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
              h(GenKindIcon, { kind, size: 14 }),
              h('span', { className: 'mmgen-secGroupTitle' }, t(kindTitleKey(kind)))),
            seg),
          providers.length === 0
            ? h('div', { className: 'mmgen-statusRow' }, t('noProviderText'))
            : h('div', { style: { display: 'grid', gridTemplateColumns: isAuto ? 'minmax(0,1fr)' : 'repeat(2,minmax(0,1fr))', gap: 8 } }, providerField, modelField))
      }

      const outVal = currentOutputLimit(config, outKind)
      const preVal = sectionOf(config, 'image').defaults?.proactiveRead === true
      return h('div', { className: 'mmgen-secPage', 'data-gen-row-card': '1', style: { gap: 20, padding: '4px 0 8px' } },
        h('style', null, GEN_UI_CSS),
        ...GEN_KINDS.map(kindRow),
        h('div', { className: 'mmgen-block' },
          h('div', { className: 'mmgen-secGroupTitle' }, t('behaviorGroup')),
          h('div', { className: 'mmgen-card mmgen-cardSwitches', style: { padding: '0 16px', display: 'flex', flexDirection: 'column' } },
            h(SwitchControl, {
              checked: outVal, label: t('outputLimitLabel'), hint: t('outputLimitDesc'), testId: 'row-outputLimit',
              onChange: next => putQuiet(store.putSections(buildOutputLimitPatch(config, outKind, next))),
            }),
            h(SwitchControl, {
              checked: preVal, label: t('proactiveReadLabel'), hint: t('proactiveReadHint'), testId: 'row-proactiveRead',
              onChange: next => putQuiet(store.putSections(buildProactiveReadPatch(config, next))),
            }))),
        h('div', { style: { borderTop: '0.5px solid var(--dsw-alias-border-l1)', paddingTop: 12 } },
          h('button', {
            type: 'button', className: 'mmgen-footerLink', 'data-gen-row-open-settings': '1',
            onClick: () => { if (typeof props.openSettings === 'function') props.openSettings(GEN_SETTINGS_SECTION_ID) },
          }, t('rowOpenFullSettings'))),
        toast ? h(ToastNode, { key: toast.seq, toastKey: toast.seq, text: toast.text, onDone: () => setToast(null) }) : null)
    }

    function GenerationSettingsIcon({ size = 16 }) {
      const s = Number.isFinite(size) ? size : 16
      return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 3, y: 4, width: 18, height: 14, rx: 2.5, stroke: 'currentColor', strokeWidth: 1.7 }),
        h('path', { d: 'M8 21h8M12 18v3M7.5 9.5l3 2-3 2z', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }))
    }


    // Reusable generation picker pieces exposed as mod.generationPicker so the
    // host/lead can embed them in native conversation.input.model options/panes
    // as well as our standalone chip seat.
    let sharedGenStore = null
    function getGenerationStore() {
      if (!sharedGenStore) sharedGenStore = createGenConfigStore()
      return sharedGenStore
    }
    function useGenerationConfig(storeOverride) {
      const store = storeOverride || getGenerationStore()
      return React.useSyncExternalStore(cb => store.subscribe(cb), () => store.getSnapshot())
    }
    function writeActive(kind, providerId, modelId, storeOverride) {
      const store = storeOverride || getGenerationStore()
      const config = store.getSnapshot().config || normalizePublicConfig({})
      return store.putSection(kind, nextSectionWithActive(config, kind, providerId, modelId))
    }
    function KindTabs({ kind, onSelect, t, activeKind }) {
      const tr = makeGenT(t, GEN_ZH)
      const cur = kind || activeKind || 'image'
      return h('div', { className: 'mmgen-seg', role: 'radiogroup', 'aria-label': tr('modelLabel'), 'data-gen-kind-tabs': '1' },
        ...GEN_KINDS.map(k => h('button', {
          key: k, type: 'button', role: 'radio', 'aria-checked': cur === k, className: 'mmgen-segBtn',
          'data-kind-tab': k, 'data-active': cur === k ? 'true' : 'false',
          onClick: e => { e?.stopPropagation?.(); if (onSelect) onSelect(k) },
        }, tr(kindTitleKey(k)))))
    }
    function ModelList(props) {
      const kind = GEN_KINDS.includes(props.kind) ? props.kind : 'image'
      const store = props.store || getGenerationStore()
      const config = props.config || store.getSnapshot().config
      const t = makeGenT(props.t, GEN_ZH)
      const sec = sectionOf(config, kind)
      const providers = Array.isArray(props.providers) ? props.providers : (sec.providers || [])
      const q = String(props.query || '').trim().toLowerCase()
      const onChoose = props.onChoose || ((pid, m) => writeActive(kind, pid, m, store))
      const active = sec.active
      const groups = providers.map(p => {
        const entries = modelsForProviderKind(p, kind).map(e => ({ id: e.id, label: modelDisplayName(p, e.id) || e.id }))
        const filtered = q ? entries.filter(e => e.id.toLowerCase().includes(q) || e.label.toLowerCase().includes(q)) : entries
        return { provider: p, models: filtered }
      }).filter(g => g.models.length > 0)
      const groupsNodes = groups.map(g => {
        const rows = g.models.map(m => {
          const selected = active.providerId === g.provider.id && active.model === m.id
          return h('button', {
            key: m.id, type: 'button', role: 'menuitemradio', 'aria-checked': selected,
            className: 'mmgen-opt', 'data-gen-model-row': g.provider.id + '/' + m.id,
            onClick: e => { e?.stopPropagation?.(); onChoose(g.provider.id, m.id) },
          },
          h('span', { className: 'mmgen-grow' }, m.label),
          h('span', { className: 'mmgen-check' }, selected ? h(CheckNode) : null))
        })
        return MenuGroup
          ? h(MenuGroup, { key: g.provider.id, label: g.provider.name || g.provider.id }, ...rows)
          : h('div', { key: g.provider.id, 'data-menu-group': g.provider.name || g.provider.id },
              h('div', { className: 'mmgen-groupTitle' }, g.provider.name || g.provider.id), ...rows)
      })
      const autoChecked = active.model === 'auto'
      const autoRow = h('button', {
        type: 'button', role: 'menuitemradio', 'aria-checked': autoChecked, className: 'mmgen-opt', 'data-gen-auto': '1',
        disabled: providers.length === 0,
        onClick: e => {
          e?.stopPropagation?.()
          const pid = providers.some(p => p.id === active.providerId) ? active.providerId : (providers[0] ? providers[0].id : '')
          if (pid) onChoose(pid, 'auto')
        },
      },
        h('span', { className: 'mmgen-grow' }, t('auto')),
        h('span', { className: 'mmgen-check' }, autoChecked ? h(CheckNode) : null))
      return h('div', { 'data-gen-model-list': kind, style: { display: 'flex', flexDirection: 'column' } },
        autoRow,
        ...groupsNodes)
    }
    function DetailPane(props) {
      const kind = GEN_KINDS.includes(props.kind) ? props.kind : 'image'
      const store = props.store || getGenerationStore()
      const snap = useGenerationConfig(store)
      const t = makeGenT(props.t, GEN_ZH)
      const config = props.config || snap.config || normalizePublicConfig({})
      const sec = sectionOf(config, kind)
      const presetId = currentPresetId(config, kind)
      const library = presetsForKind(config, kind)
      const report = r => { if (props.onFeedback) props.onFeedback(r) }
      return h('div', { 'data-gen-detail-pane': kind, style: { display: 'flex', flexDirection: 'column', gap: 6, padding: 4 } },
        h('div', { className: 'mmgen-guideBox', 'data-gen-prompt-guide': '1' },
          promptGuideSummary(kind, activeProviderOf(sec), sec.active.model, null, sectionOf(config, 'image').defaults)),
        h('button', {
          type: 'button', role: 'menuitemradio', 'aria-checked': presetId === '', className: 'mmgen-opt',
          onClick: () => store.putSections(buildPresetPatch(config, kind, '')).then(report),
        }, h('span', { className: 'mmgen-grow' }, t('noPreset'))),
        ...library.map(preset => h('button', {
          key: preset.id, type: 'button', role: 'menuitemradio', 'aria-checked': presetId === preset.id, className: 'mmgen-opt',
          'data-gen-preset': preset.id,
          onClick: () => store.putSections(buildPresetPatch(config, kind, preset.id)).then(report),
        }, h('span', { className: 'mmgen-grow' }, preset.name || preset.id))),
        h(SwitchControl, {
          checked: currentPromptOpt(config, kind), label: t('promptOptLabel'), testId: 'detail-promptOptimization',
          onChange: next => store.putSections(buildPromptOptPatch(config, kind, next)).then(report),
        }),
        h(SwitchControl, {
          checked: currentOutputLimit(config, kind), label: t('outputLimitLabel'), testId: 'detail-outputLimit',
          onChange: next => store.putSections(buildOutputLimitPatch(config, kind, next)).then(report),
        }))
    }

    const BRIDGE_SPECS = [
      boolSpec('enableBridge'), boolSpec('autoScanUserPaths'), boolSpec('attachUserAttachments'), boolSpec('attachToolResults'),
      boolSpec('injectGuidance'), boolSpec('includeHistory'), boolSpec('allowUnknownDuration'),
      numSpec('maxVideoSizeMiB', 0, 4096), numSpec('maxAudioSizeMiB', 0, 1024), numSpec('maxPdfSizeMiB', 0, 1024),
      numSpec('maxVideoDurationSeconds', 0, 86400), numSpec('maxAudioDurationSeconds', 0, 86400), numSpec('maxTotalMediaSizeMiB', 0, 1024),
      listSpec('targetHosts', validHost), modelOverridesSpec('modelOverrides'), listSpec('disabledModels', validModel),
      boolSpec('mediaPreview'), boolSpec('mediaAutoplay'),
    ]
    const bridgePrefsRef = { current: () => ({ mediaPreview: true, mediaAutoplay: false }) }
    const SESSION_SPECS = [
      rulesSpec('rules'),
      listSpec('providers', raw => raw.trim().length > 0),
      settingsTextField('matchHost'), settingsTextField('header'), settingsTextField('prefix'), settingsTextField('traceFile'),
    ]

    function createCardModel(scope, specs) {
      const form = new SettingsFormModel(scope, specs)
      const store = form.bind(() => ({ ...form.shell(), fields: Object.fromEntries(specs.map(s => [s.field, form.field(s.field)])) }))
      return {
        store,
        actions: form.actions(),
        rowFace() { return { hooks: { formStore: store }, ...form.actions() } },
        dispose() { form.dispose() },
      }
    }

    const FORM_CSS = [
      '.dmm-section{box-sizing:border-box;width:100%;padding:4px 0 8px;color:var(--dsw-alias-label-primary)}',
      '.dmm-groups{display:flex;flex-direction:column;gap:28px;width:100%;color:var(--dsw-alias-label-primary)}',
      '.dmm-group{display:flex;flex-direction:column;gap:10px;min-width:0}',
      '.dmm-section-title{margin:0;font-size:13px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.dmm-card{min-width:0;padding:0 16px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-1))}',
      '.dmm-field{display:flex;flex-direction:column;gap:6px;padding:12px 0;margin:0;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary)}',
      '.dmm-fieldHead,.dmm-labelRow{display:flex;align-items:center;gap:8px;min-width:0}',
      '.dmm-fieldHead{justify-content:space-between}',
      '.dmm-label{font-size:12px;font-weight:400;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dmm-hint{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.dmm-reset{border:none;background:none;padding:0;font-family:inherit;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.dmm-reset:hover:not(:disabled){color:var(--dsw-alias-label-primary)}',
      '.dmm-reset:disabled{cursor:default}',
      '.dmm-switchRow{display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:16px;min-height:44px;padding:12px 0}',
      '.dmm-switchCopy{display:flex;flex:1;flex-direction:column;gap:4px;min-width:0}',
      '.dmm-switch{box-sizing:border-box;position:relative;flex:0 0 auto;width:36px;height:20px;padding:2px;border:0;border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l3);cursor:pointer}',
      '.dmm-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}',
      '.dmm-switch:disabled{cursor:default;opacity:0.5}',
      '.dmm-switch:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}',
      '.dmm-switchThumb{display:block;width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-switch-thumb);transition:transform 120ms ease}',
      '.dmm-switch[aria-checked="true"] .dmm-switchThumb{background:var(--dsw-alias-label-primary-foreground);transform:translateX(16px)}',
      '.dmm-pageTitle{margin:0 0 8px;font-size:18px;line-height:28px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.dmm-pageDesc{margin:0 0 16px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dmm-tabs{display:inline-grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:2px;padding:4px;margin-bottom:20px;border:0;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover)}',
      '.dmm-tab{box-sizing:border-box;height:28px;padding:0 16px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:13px;line-height:20px;font-weight:500;white-space:nowrap;cursor:pointer;transition:color 120ms ease}',
      '.dmm-tab:hover:not(:disabled){color:var(--dsw-alias-label-primary)}',
      '.dmm-tab:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}',
      '.dmm-tab-active{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-elevation-soft)}',
    ].join('')

    function valueField(state, fieldName, t, disabled, onEdit, onReset, invalidKey) {
      const field = state.fields[fieldName]
      return h(SettingsValueField, {
        key: fieldName, numeric: invalidKey !== 'invalidList',
        id: 'dmm-' + fieldName, label: t(fieldName), hint: t(fieldName + 'Hint'),
        text: field.text, overridden: field.overridden, invalid: field.invalid,
        overriddenLabel: t('overridden'), resetLabel: t('reset'), invalidLabel: t(invalidKey || 'invalidNumber'),
        disabled, onEdit, onReset,
      })
    }
    const RULES_CSS = '.dmm-rules{width:100%;box-sizing:border-box;display:block;margin:0;padding:6px 8px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;resize:vertical;outline:none}.dmm-rules:focus-visible{border-color:var(--dsw-alias-state-business-primary)}.dmm-rules:disabled{color:var(--dsw-alias-label-tertiary);cursor:default}.dmm-rules-invalid{font-size:12px;line-height:18px;margin:0;color:var(--dsw-alias-state-error-primary)}'
    function rulesField(state, fieldName, t, disabled, onEdit, onReset, invalidKey) {
      const field = state.fields[fieldName]
      return h('div', { key: fieldName, className: 'dmm-field' },
        h('div', { className: 'dmm-fieldHead' },
          h('label', { className: 'dmm-label', htmlFor: 'dmm-' + fieldName }, t(fieldName)),
          field.overridden ? h('button', { type: 'button', className: 'dmm-reset', disabled, onClick: onReset }, t('reset')) : null),
        h('textarea', {
          id: 'dmm-' + fieldName, className: 'dmm-rules', rows: 4, spellCheck: false, value: field.text, placeholder: t(fieldName + 'Placeholder'), disabled,
          style: field.invalid ? { borderColor: 'var(--dsw-alias-state-error-primary)' } : undefined,
          'aria-invalid': field.invalid ? true : undefined, onChange: event => onEdit(event.target.value),
        }),
        h('p', { className: field.invalid ? 'dmm-rules-invalid' : 'dmm-hint' }, field.invalid ? t(invalidKey || 'invalidRules') : t(fieldName + 'Hint')))
    }
    function boolField(state, fieldName, t, disabled, onEdit, onReset) {
      const field = state.fields[fieldName]
      const checked = field.text === 'true'
      return h('div', { key: fieldName, className: 'dmm-field dmm-switchRow' },
        h('div', { className: 'dmm-switchCopy' },
          h('div', { className: 'dmm-labelRow' },
            h('label', { className: 'dmm-label', htmlFor: 'dmm-' + fieldName }, t(fieldName)),
            field.overridden ? h('button', { type: 'button', className: 'dmm-reset', disabled, onClick: onReset }, t('reset')) : null),
          h('p', { className: 'dmm-hint' }, t(fieldName + 'Hint'))),
        h('button', {
          type: 'button', id: 'dmm-' + fieldName, role: 'switch', 'aria-checked': checked, 'aria-label': t(fieldName),
          className: 'dmm-switch', 'data-dmm-switch': fieldName, disabled: Boolean(disabled),
          onClick: () => { if (!disabled) onEdit(checked ? 'false' : 'true') },
        }, h('span', { className: 'dmm-switchThumb' })))
    }
    function formLabels(t) {
      return { unavailable: t('unavailable'), readOnly: t('readOnly'), saveFailed: t('saveFailed'), save: t('save'), saving: t('saving') }
    }

    function renderBridge(view, state, actions, t) {
      if (view === 'summary') return t('description')
      const edit = (f, v) => actions.edit(f, v)
      const reset = f => actions.resetField(f)
      const dis = !state.writable
      const bf = f => boolField(state, f, t, dis, v => edit(f, v), () => reset(f))
      const vf = (f, invalidKey) => valueField(state, f, t, dis, v => edit(f, v), () => reset(f), invalidKey)
      return h(SettingsForm, { labels: formLabels(t), state, onSave: actions.save, onDiscard: actions.discard },
        h('style', null, FORM_CSS + RULES_CSS),
        h('div', { className: 'dmm-groups', 'data-dmm-form-groups': 'bridge' },
          h('section', { className: 'dmm-group' },
            h('h4', { className: 'dmm-section-title' }, t('bridgeGroup')),
            h('div', { className: 'dmm-card' },
              bf('enableBridge'), bf('autoScanUserPaths'), bf('attachUserAttachments'), bf('attachToolResults'),
              bf('mediaPreview'), bf('mediaAutoplay'), bf('includeHistory'), bf('injectGuidance'))),
          h('section', { className: 'dmm-group' },
            h('h4', { className: 'dmm-section-title' }, t('limitGroup')),
            h('div', { className: 'dmm-card' },
              vf('maxVideoSizeMiB'), vf('maxAudioSizeMiB'), vf('maxPdfSizeMiB'), vf('maxVideoDurationSeconds'), vf('maxAudioDurationSeconds'),
              bf('allowUnknownDuration'), vf('maxTotalMediaSizeMiB'))),
          h('section', { className: 'dmm-group' },
            h('h4', { className: 'dmm-section-title' }, t('scopeGroup')),
            h('div', { className: 'dmm-card' },
              vf('targetHosts', 'invalidList'),
              rulesField(state, 'modelOverrides', t, dis, v => edit('modelOverrides', v), () => reset('modelOverrides'), 'invalidModelOverrides'),
              vf('disabledModels', 'invalidList')))))
    }

    function renderSession(view, state, actions, t) {
      if (view === 'summary') return t('description')
      const dis = !state.writable
      const edit = (f, v) => actions.edit(f, v)
      const reset = f => actions.resetField(f)
      const vf = (f, invalidKey) => valueField(state, f, t, dis, v => edit(f, v), () => reset(f), invalidKey)
      return h(SettingsForm, { labels: formLabels(t), state, onSave: actions.save, onDiscard: actions.discard },
        h('style', null, FORM_CSS + RULES_CSS),
        h('div', { className: 'dmm-groups', 'data-dmm-form-groups': 'session' },
          h('div', { className: 'dmm-group' },
            h('div', { className: 'dmm-card' },
              rulesField(state, 'rules', t, dis, v => edit('rules', v), () => reset('rules')))),
          h('section', { className: 'dmm-group' },
            h('h4', { className: 'dmm-section-title' }, t('legacyGroup')),
            h('div', { className: 'dmm-card' },
              vf('providers', 'invalidList'), vf('matchHost'), vf('header'), vf('prefix'), vf('traceFile')))))
    }

    // ── Bridge-side inline input-type checkboxes (injected into every native model row) ──
    // The plugin never patches DSH core: it reads the live model catalog through its own
    // private host route and augments the native "输入类型" fieldset of the Models editor
    // with 音频 / 视频 / PDF checkboxes backed by the bridge modelOverrides config.
    const BRIDGE_MODELS_ENDPOINT = '/api/dsh-multimodal-support/bridge/models'
    const BRIDGE_INPUT_KINDS = ['text', 'image', 'audio', 'video', 'pdf']
    const BRIDGE_MEDIA_INPUT_KINDS = ['audio', 'video', 'pdf']
    const BRIDGE_OVERRIDE_KIND_ORDER = ['video', 'audio', 'pdf']
    const BRIDGE_INPUT_LABEL_KEYS = { text: 'bridgeInputKindText', image: 'bridgeInputKindImage', audio: 'bridgeInputKindAudio', video: 'bridgeInputKindVideo', pdf: 'bridgeInputKindPdf' }

    function parseBridgeOverridesDraft(text) {
      const lines = String(text == null ? '' : text).split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      const seen = new Set()
      const entries = []
      let valid = true
      for (const line of lines) {
        if (!validModelOverrideLine(line, seen)) { valid = false; continue }
        const colon = line.indexOf(':')
        const target = line.slice(0, colon).trim()
        const slash = target.indexOf('/')
        const provider = slash === -1 ? null : target.slice(0, slash).trim().toLowerCase()
        const model = (slash === -1 ? target : target.slice(slash + 1)).trim().toLowerCase()
        const kinds = line.slice(colon + 1).split(',').map(kind => kind.trim().toLowerCase())
        entries.push({ line, target: target.toLowerCase(), provider, model, kinds })
      }
      return { lines, entries, valid }
    }

    function bridgeOverrideKindsFor(entries, provider, modelId) {
      const out = new Set()
      const p = String(provider || '').toLowerCase()
      const m = String(modelId || '').toLowerCase()
      if (!Array.isArray(entries) || m === '') return out
      for (const entry of entries) {
        const hit = entry.provider === null ? entry.model === m : (entry.provider === p && entry.model === m)
        if (hit) for (const kind of entry.kinds) out.add(kind)
      }
      return out
    }

    function sortBridgeOverrideKinds(kinds) {
      return BRIDGE_OVERRIDE_KIND_ORDER.filter(kind => kinds.has(kind))
    }

    // Rebuild modelOverrides draft text after toggling one media kind for one model row.
    // Bare "model: kinds" entries are expanded to provider/model entries for every known
    // provider advertising that model id, so toggling one row never silently changes another.
    // Returns null when the draft already contains invalid/duplicate lines.
    function modelOverridesWithToggle(text, models, provider, modelId, kind, checked) {
      if (!BRIDGE_MEDIA_INPUT_KINDS.includes(kind)) return null
      const parsed = parseBridgeOverridesDraft(text)
      if (!parsed.valid) return null
      const p = String(provider || '').toLowerCase()
      const m = String(modelId || '').toLowerCase()
      if (!p || !m) return null
      const known = new Map()
      for (const model of Array.isArray(models) ? models : []) {
        if (!model || typeof model.id !== 'string' || !model.id) continue
        if (model.id.toLowerCase() !== m) continue
        const prov = String(model.provider || '')
        if (prov) known.set(prov.toLowerCase(), { provider: prov, id: model.id })
      }
      if (!known.has(p)) known.set(p, { provider: String(provider), id: String(modelId) })
      const before = new Map()
      for (const key of known.keys()) before.set(key, bridgeOverrideKindsFor(parsed.entries, key, m))
      const edited = new Set(before.get(p) || [])
      if (checked) edited.add(kind)
      else edited.delete(kind)
      const after = new Map(before)
      after.set(p, edited)
      const kept = []
      let inserted = false
      const emit = () => {
        for (const [key, kinds] of after) {
          const sorted = sortBridgeOverrideKinds(kinds)
          if (sorted.length === 0) continue
          const row = known.get(key)
          kept.push(row.provider + '/' + row.id + ': ' + sorted.join(','))
        }
        inserted = true
      }
      for (const entry of parsed.entries) {
        const affected = entry.model === m && (entry.provider === null || known.has(entry.provider))
        if (!affected) { kept.push(entry.line); continue }
        if (!inserted) emit()
      }
      if (!inserted) emit()
      return kept.join('\n')
    }

    function bridgeModelDisabled(disabledModelsText, provider, modelId) {
      const list = String(disabledModelsText == null ? '' : disabledModelsText).split(/[,\n，]/).map(item => item.trim().toLowerCase()).filter(Boolean)
      if (list.length === 0) return false
      const id = String(modelId || '').toLowerCase()
      const full = String(provider || '').toLowerCase() + '/' + id
      return list.includes(id) || list.includes(full)
    }

    function readBridgeInputRowContext(fieldset) {
      let fiber = null
      try {
        for (const key of Object.keys(fieldset || {})) {
          if (key.startsWith('__reactFiber$')) { fiber = fieldset[key]; break }
        }
      } catch { fiber = null }
      let model = null
      let field = ''
      let fallback = []
      let provider = ''
      for (let depth = 0; fiber && depth < 40; depth++) {
        const props = fiber.memoizedProps
        if (props && typeof props === 'object') {
          if (!model && props.model && typeof props.model === 'object' && typeof props.field === 'string' && typeof props.onChange === 'function') {
            model = props.model
            field = props.field
            fallback = Array.isArray(props.fallback) ? props.fallback : []
          }
          if (!provider && typeof props.provider === 'string' && props.provider.trim()) provider = props.provider.trim()
          if (!provider && props.probe && typeof props.probe === 'object' && typeof props.probe.provider === 'string' && props.probe.provider.trim()) provider = props.probe.provider.trim()
          if (model && provider) break
        }
        fiber = fiber.return
      }
      if (!model) return null
      const id = typeof model.id === 'string' ? model.id.trim() : ''
      if (!id) return null
      const declared = new Set()
      const collect = list => { if (Array.isArray(list)) for (const k of list) if (typeof k === 'string' && k.trim()) declared.add(k.trim().toLowerCase()) }
      collect(field ? model[field] : undefined)
      if (field !== 'inputModalities') collect(model.inputModalities)
      collect(fallback)
      return { modelId: id, provider, field, declared }
    }

    function findBridgeInputFields() {
      if (typeof document === 'undefined') return []
      let fieldsets = []
      try { fieldsets = Array.from(document.querySelectorAll('fieldset[class*="modelInputTypes"]')) } catch { fieldsets = [] }
      if (fieldsets.length > 0) return fieldsets
      try {
        const legendTexts = new Set(['输入类型', 'Input types', '入力タイプ', 'Tipos de entrada', "Types d'entrée", 'Eingabetypen', 'Tipos de entrada'])
        for (const fs of Array.from(document.querySelectorAll('fieldset'))) {
          let legend = null
          try { legend = fs.querySelector ? fs.querySelector('legend') : null } catch {}
          const text = legend && legend.textContent ? String(legend.textContent).trim() : ''
          if (legendTexts.has(text)) fieldsets.push(fs)
        }
      } catch {}
      return fieldsets
    }

    // Inline model-row input types: the bridge plugin appends 音频 / 视频 / PDF checkboxes
    // inside every native "输入类型" fieldset of the DSH Models editor. It never touches the
    // DSH kernel; the native 文本 / 图片 checkboxes keep driving DSH model declarations, while
    // the injected checkboxes drive this plugin's modelOverrides and auto-save the bridge config.
    function installBridgeInputTypeInjector(options) {
      if (typeof document === 'undefined' || !document.documentElement) return () => {}
      const store = options.store
      const scope = options.scope
      const actions = options.actions || {}
      const t = typeof options.t === 'function' ? options.t : key => key
      const rows = new Map()
      let catalog = []
      let catalogLoaded = false
      let loadingCatalog = false
      let disposed = false
      let scheduled = false
      let busy = false

      const loadCatalog = () => {
        if (catalogLoaded || loadingCatalog) return Promise.resolve(catalog)
        loadingCatalog = true
        const doFetch = typeof fetch === 'function' ? fetch : (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
        if (!doFetch) { loadingCatalog = false; return Promise.resolve(catalog) }
        let request
        try { request = doFetch(BRIDGE_MODELS_ENDPOINT, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }) } catch (error) { request = Promise.reject(error) }
        return Promise.resolve(request)
          .then(res => { if (!res || res.ok === false) throw new Error('HTTP ' + String(res && res.status || 'error')); return typeof res.json === 'function' ? res.json() : res })
          .then(data => { if (data && Array.isArray(data.models)) catalog = data.models; catalogLoaded = true; loadingCatalog = false; return catalog })
          .catch(() => { loadingCatalog = false; return catalog })
      }

      const stateSnapshot = () => { try { return store.getSnapshot() || {} } catch { return {} } }
      const namespaceView = () => { try { const view = typeof options.namespaceView === 'function' ? options.namespaceView() : null; return view && typeof view === 'object' ? view : null } catch { return null } }

      // Prefer the form draft (including staged edits); fall back to the accepted namespace
      // value when the form store has not been seeded yet.
      const listText = (value, separator) => {
        if (Array.isArray(value)) return value.filter(item => typeof item === 'string').join(separator)
        if (typeof value === 'string') return value
        return ''
      }

      // Read the namespace's raw Host view. The plugin config schema is not always decodable by
      // the client SettingsFormModel (its snapshot can stay `loading`), but the raw section and
      // its revision are still served by the config mirror and are what we mutate below.
      const readOverridesText = state => {
        const view = namespaceView()
        if (view) {
          const value = view.value && typeof view.value === 'object' ? view.value : null
          const user = view.user && typeof view.user === 'object' ? view.user : null
          if (value && value.modelOverrides !== undefined) return listText(value.modelOverrides, '\n')
          if (user && user.modelOverrides !== undefined) return listText(user.modelOverrides, '\n')
        }
        const field = state && state.fields ? state.fields.modelOverrides : undefined
        let text = field && typeof field.text === 'string' ? field.text : ''
        if (state && state.dirty === true) return text
        if (text.trim() === '' && scope && typeof scope.getSnapshot === 'function') {
          try {
            const snapshot = scope.getSnapshot()
            for (const candidate of [snapshot && snapshot.value, snapshot && snapshot.user, snapshot && snapshot.base]) {
              if (candidate && candidate.modelOverrides !== undefined) return listText(candidate.modelOverrides, '\n')
            }
          } catch {}
        }
        return text
      }

      const readDisabledText = state => {
        const view = namespaceView()
        if (view) {
          const value = view.value && typeof view.value === 'object' ? view.value : null
          const user = view.user && typeof view.user === 'object' ? view.user : null
          if (value && value.disabledModels !== undefined) return listText(value.disabledModels, ', ')
          if (user && user.disabledModels !== undefined) return listText(user.disabledModels, ', ')
        }
        const field = state && state.fields ? state.fields.disabledModels : undefined
        let text = field && typeof field.text === 'string' ? field.text : ''
        if (state && state.dirty === true) return text
        if (text.trim() === '' && scope && typeof scope.getSnapshot === 'function') {
          try {
            const snapshot = scope.getSnapshot()
            for (const candidate of [snapshot && snapshot.value, snapshot && snapshot.user, snapshot && snapshot.base]) {
              if (candidate && candidate.disabledModels !== undefined) return listText(candidate.disabledModels, ', ')
            }
          } catch {}
        }
        return text
      }

      const toggle = async (rowState, kind, nextChecked) => {
        if (busy || disposed) return
        const ctx = rowState.context
        if (!ctx || !ctx.provider || !ctx.modelId) { scheduleSync(); return }
        busy = true
        try {
          if (!catalogLoaded) await loadCatalog()
          const state = stateSnapshot()
          if (state.writable === false) return
          const overridesText = readOverridesText(state)
          const parsed = parseBridgeOverridesDraft(overridesText)
          if (!parsed.valid) return
          const models = catalog.length > 0 ? catalog : [{ provider: ctx.provider, id: ctx.modelId }]
          const next = modelOverridesWithToggle(overridesText, models, ctx.provider, ctx.modelId, kind, nextChecked)
          if (next === null) return
          const lines = next.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
          const view = namespaceView()
          const snapshot = scope && typeof scope.getSnapshot === 'function' ? scope.getSnapshot() : null
          const revision = view && typeof view.revision === 'number' ? view.revision : (snapshot ? snapshot.revision : undefined)
          if (scope && typeof scope.mutate === 'function' && revision !== undefined) {
            const op = lines.length === 0 ? { op: 'unset', path: ['modelOverrides'] } : { op: 'set', path: ['modelOverrides'], value: lines }
            const accepted = await scope.mutate([op], revision)
            if (!accepted) { try { console.warn('dsh-multimodal-support: modelOverrides write was refused') } catch {} }
          } else {
            if (typeof actions.edit === 'function') actions.edit('modelOverrides', next)
            await Promise.resolve()
            if (typeof actions.save === 'function') actions.save()
          }
        } catch (error) {
          try { console.warn('dsh-multimodal-support: inline input-type toggle failed', error) } catch {}
        } finally {
          busy = false
          setTimeout(() => { scheduleSync() }, 300)
        }
      }

      const buildInput = (template, kind, labelText) => {
        let label = template && typeof template.cloneNode === 'function' ? template.cloneNode(true) : null
        let input = label && typeof label.querySelector === 'function' ? label.querySelector('input[type="checkbox"]') : null
        if (!label || !input) {
          label = document.createElement('label')
          label.className = 'mmb-inline-checkbox'
          input = document.createElement('input')
          input.type = 'checkbox'
          label.appendChild(input)
          const span = document.createElement('span')
          span.textContent = labelText
          label.appendChild(span)
        }
        label.setAttribute('data-mm-bridge-input', kind)
        input.setAttribute('data-mm-bridge-input', kind)
        try { input.removeAttribute('data-modal-autofocus') } catch {}
        try {
          const host = label === null ? null : Array.from(label.children || []).find(el => el && el.tagName === 'SPAN' && !(el.querySelector && el.querySelector('input')))
          if (host) host.textContent = labelText
        } catch {}
        return { label, input }
      }

      function sync() {
        if (disposed) return
        const state = stateSnapshot()
        const writable = state.writable !== false && (namespaceView() !== null || state.available !== false)
        const overridesText = readOverridesText(state)
        const disabledText = readDisabledText(state)
        const parsed = parseBridgeOverridesDraft(overridesText)
        const fieldsets = findBridgeInputFields()
        const alive = new Set(fieldsets)
        for (const fs of Array.from(rows.keys())) if (!alive.has(fs)) rows.delete(fs)
        for (const fieldset of fieldsets) {
          const context = readBridgeInputRowContext(fieldset)
          if (!context) continue
          const choices = (fieldset.children ? Array.from(fieldset.children) : []).find(el => el && el.tagName === 'DIV') || fieldset
          let rowState = rows.get(fieldset)
          if (!rowState) { rowState = { context, choices, inputs: new Map(), template: null }; rows.set(fieldset, rowState) }
          if (rowState.choices !== choices) { rowState.choices = choices; rowState.template = null; rowState.inputs.clear() }
          rowState.context = context
          if (!rowState.template) {
            const native = Array.from(choices.children || []).filter(el => el && el.tagName === 'LABEL' && !el.hasAttribute('data-mm-bridge-input'))
            rowState.template = native[0] || null
          }
          for (const kind of BRIDGE_MEDIA_INPUT_KINDS) {
            let item = rowState.inputs.get(kind)
            const labelText = t(BRIDGE_INPUT_LABEL_KEYS[kind])
            if (!item) {
              const built = buildInput(rowState.template, kind, labelText)
              item = { label: built.label, input: built.input, labelText }
              rowState.inputs.set(kind, item)
              try { item.input.addEventListener('change', () => { void toggle(rowState, kind, Boolean(item.input.checked)) }) } catch {}
            }
            if (!item.label.parentNode || item.label.parentNode !== choices) {
              try { choices.appendChild(item.label) } catch {}
            }
            if (item.labelText !== labelText) {
              let host = null
              try { host = Array.from(item.label.children || []).find(el => el && el.tagName === 'SPAN' && !(el.querySelector && el.querySelector('input'))) } catch {}
              if (host) host.textContent = labelText
              item.labelText = labelText
            }
            const declared = context.declared.has(kind)
            const overrideHit = bridgeOverrideKindsFor(parsed.entries, context.provider, context.modelId).has(kind)
            const checked = declared || overrideHit
            const excluded = bridgeModelDisabled(disabledText, context.provider, context.modelId)
            const disabled = !writable || busy || excluded || declared || !parsed.valid
            const title = declared ? t('bridgeInputNativeLocked') : excluded ? t('bridgeInputDisabled') : !parsed.valid ? t('bridgeInputInvalid') : ''
            if (item.input.checked !== checked) { try { item.input.checked = checked } catch {} }
            if (item.input.disabled !== disabled) { try { item.input.disabled = disabled } catch {} }
            if (title) { try { item.input.title = title } catch {} } else { try { item.input.removeAttribute('title') } catch {} }
            try { item.label.title = title } catch {}
          }
        }
      }

      function scheduleSync() {
        if (scheduled || disposed) return
        scheduled = true
        const run = () => { scheduled = false; if (!disposed) { try { sync() } catch (error) { try { console.warn('dsh-multimodal-support: inline input-type sync failed', error) } catch {} } } }
        if (typeof queueMicrotask === 'function') queueMicrotask(run)
        else Promise.resolve().then(run)
      }

      let unsubscribe = null
      try { unsubscribe = typeof store.subscribe === 'function' ? store.subscribe(scheduleSync) : null } catch {}
      let scopeUnsubscribe = null
      try { scopeUnsubscribe = scope && typeof scope.subscribe === 'function' ? scope.subscribe(scheduleSync) : null } catch {}
      let observer = null
      if (typeof MutationObserver === 'function') {
        observer = new MutationObserver(scheduleSync)
        try { observer.observe(document.documentElement, { childList: true, subtree: true }) } catch {}
      }
      scheduleSync()
      return () => {
        disposed = true
        try { unsubscribe?.() } catch {}
        try { scopeUnsubscribe?.() } catch {}
        try { observer?.disconnect() } catch {}
        for (const rowState of rows.values()) for (const item of rowState.inputs.values()) { try { item.label.remove() } catch {} }
        rows.clear()
      }
    }

    function NavIcon({ size = 16, active = false }) {
      const n = Number.isFinite(size) ? size : 16
      return h('svg', { width: n, height: n, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true, style: { display: 'block', opacity: active ? 1 : 0.78 } },
        h('rect', { x: 3, y: 5, width: 11, height: 12, rx: 2.5, stroke: 'currentColor', strokeWidth: 1.7 }),
        h('path', { d: 'M6.8 9.6L10.6 11L6.8 12.4V9.6Z', fill: 'currentColor' }),
        h('path', { d: 'M17 7.5C18 9 18.6 10.4 18.6 12C18.6 13.6 18 15 17 16.5M20 5.5C21.5 7.6 22.2 9.8 22.2 12', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))
    }
    return {
      inject: ['slots', 'locale', 'configForms'],
      generationPicker: {
        KindTabs, ModelList, DetailPane, GenerationModelSeat,
        useGenerationConfig, writeActive, getGenerationStore,
        get store() { return getGenerationStore() },
        createStore: createGenConfigStore,
        openSettingsForKind: (kind, openSettingsFn) => {
          const s = getGenerationStore()
          if (GEN_KINDS.includes(kind)) s.setActiveKind(kind)
          if (typeof openSettingsFn === 'function') openSettingsFn(GEN_SETTINGS_SECTION_ID)
        },
        writePreset: (kind, presetId, storeOverride) => {
          const s = storeOverride || getGenerationStore()
          const cfg = s.getSnapshot().config || normalizePublicConfig({})
          return s.putSections(buildPresetPatch(cfg, kind, presetId))
        },
        sectionId: GEN_SETTINGS_SECTION_ID_CONST,
      },
      genInternals: {
        GEN_NS, GEN_EN, GEN_ZH, GEN_SECTION_ID, GEN_TOOL_KEYS, GEN_TOOL_TITLE_KEYS,
        createGenConfigStore, GenerationModelSeat, GenerateToolRow, genToolRowModel, needsSettingsOf, GEN_SETTINGS_SECTION_ID,
        GenerationTurnTail, collectTurnToolBlocks, extractGenPreviewFromBlock, triggerInfoForKind,
        createSettingsOpener, promptGuideSummary, ProviderForm, ProviderCard, ProviderManagerBlock, GenerationSettingsBody,
        PresetLibraryBlock, CurrentModelBlock, GenerationBehaviorBlock, PromptOptBlock, validateProviderProfileForm,
        ModelCardForm, ModelProfilesBlock, ModelCard, GenerationSettingsPage, GenerationRowCard, GenerationModelsFooterLink, KeyValueEditor,
        modelParamFields, modelIdsOfProvider, modelsForProviderKind, normalizeModelEntry, buildV2PutBody, isV2Wire,
        buildOutputLimitPatch, buildPromptOptPatch, buildPresetPatch, nextSectionWithActive,
      },
      pdfInternals: {
        PDFJS_ROUTE_BASE, renderPdfFirstPage, loadPdfThumbDataUrl, cache: pdfThumbCache, PdfComposerCard,
        setLoader(fn) { pdfLoaderRef.load = fn; pdfjsInstancePromise = null },
        resetLoader() { pdfLoaderRef.load = defaultLoadPdfjs; pdfjsInstancePromise = null; pdfThumbCache.clear() },
      },
      // URL replacement point for future tokenized Range routes (mod.mediaFileUrl.builder = fn).
      mediaFileUrl,
      bridgeInternals: {
        BRIDGE_MODELS_ENDPOINT, BRIDGE_INPUT_KINDS, BRIDGE_MEDIA_INPUT_KINDS,
        parseBridgeOverridesDraft, bridgeOverrideKindsFor, modelOverridesWithToggle, bridgeModelDisabled,
        readBridgeInputRowContext, findBridgeInputFields, installBridgeInputTypeInjector,
      },
      mediaInternals: {
        parseMediaEnvelope, createBoundedCache, startVideoThumbJob, startVideoGridJob,
        computeComposerAudioPeaks, decodeAudioBytesToPeaks, fallbackAudioPeaks,
        mediaThumbCache, mediaWaveCache, thumbCacheKey, installMediaDropEvents, installComposerAcceptWidening, createComposerFileBridge, ACCEPT,
        PdfComposerCard,
        scanMediaPathCandidates, runAutoPathConversion, removeConvertedSpans, resolveLocalPath,
      },
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(MM_NS, { en: MM_EN, zh: MM_ZH }), 'dsh-multimodal-support: bridge locales')
        ctx.effect(() => ctx.locale.register(SES_NS, { en: SES_EN, zh: SES_ZH }), 'dsh-multimodal-support: header locales')
        ctx.effect(() => ctx.locale.register(TOOLVIEW_NS, { en: TOOLVIEW_EN, zh: TOOLVIEW_ZH }), 'dsh-multimodal-support: toolview locales')
        registerMediaToolviews(ctx)

        // Take over the single conversation.input.attachments slot at priority -10 (official
        // registers at default 0; ascending priority renders ours and restores official on dispose).
        // Registered globally at apply level — subagent session views render it identically.
        ctx.effect(() => ctx.slots.inject('conversation.input.attachments', () => ctx.slots.register({
          name: 'conversation.input.attachments', priority: -10, locale: 'conversation',
          inject: () => ({
            conversation: (() => { try { return ctx.get('conversation') } catch { return undefined } })(),
            isSubagentSession: sid => { try { return Boolean(ctx.get('sessions')?.subagentAddress?.(sid)) } catch { return false } },
            readFileDrag: transfer => {
              try {
                const svc = typeof ctx.get === 'function' ? ctx.get('fileDrag') : undefined
                return svc && typeof svc.read === 'function' ? svc.read(transfer) : undefined
              } catch { return undefined }
            },
          }),
        }, ComposerMediaAttachments)), 'dsh-multimodal-support: composer media attachments')


        const mmScope = ctx.configForms.get('dsh-multimodal')
        const mmModel = createCardModel(mmScope, BRIDGE_SPECS)
        const sesModel = createCardModel(ctx.configForms.get('dsh-opencode-session-header'), SESSION_SPECS)
        ctx.effect(() => () => { mmModel.dispose(); sesModel.dispose() }, 'dsh-multimodal-support: settings form models')
        const mmT = ctx.locale.bind(MM_NS)
        const sesT = ctx.locale.bind(SES_NS)
        // Inline input-type checkboxes inside every native Models-editor row (文本/图片 旁边).
        ctx.effect(() => installBridgeInputTypeInjector({
          store: mmModel.store, scope: mmScope, actions: mmModel.actions, t: mmT,
          namespaceView: () => {
            try {
              const mirror = ctx.configForms.describe()
              const snapshot = mirror && typeof mirror.getSnapshot === 'function' ? mirror.getSnapshot() : null
              const view = snapshot && snapshot.view
              const rows = view && Array.isArray(view.namespaces) ? view.namespaces : []
              return rows.find(row => row && row.ns === 'dsh-multimodal') || null
            } catch { return null }
          },
        }), 'dsh-multimodal-support: inline model input types')

        function BridgeRowCard(props) {
          const state = props.useFormStore(s => s)
          return renderBridge(props.view, state, props, props.t)
        }
        function SessionRowCard(props) {
          const state = props.useFormStore(s => s)
          return renderSession(props.view, state, props, props.t)
        }
        function BundleSettingsPage() {
          const [tab, setTab] = React.useState('bridge')
          const mmState = React.useSyncExternalStore(cb => mmModel.store.subscribe(cb), () => mmModel.store.getSnapshot())
          const sesState = React.useSyncExternalStore(cb => sesModel.store.subscribe(cb), () => sesModel.store.getSnapshot())
          const tabBtn = (key, label) => h('button', {
            key, type: 'button', role: 'tab', 'aria-selected': tab === key, className: 'dmm-tab' + (tab === key ? ' dmm-tab-active' : ''),
            onClick: () => setTab(key),
          }, label)
          return h('div', null,
            h('style', null, FORM_CSS),
            h('div', { className: 'dmm-tabs', role: 'tablist' },
              tabBtn('bridge', mmT('tabBridge')),
              tabBtn('session', mmT('tabSession'))),
            tab === 'bridge'
              ? renderBridge('page', mmState, mmModel.actions, mmT)
              : renderSession('page', sesState, sesModel.actions, sesT))
        }

        function SettingsSectionPage() {
          const [tab, setTab] = React.useState('bridge')
          const mmState = React.useSyncExternalStore(cb => mmModel.store.subscribe(cb), () => mmModel.store.getSnapshot())
          const sesState = React.useSyncExternalStore(cb => sesModel.store.subscribe(cb), () => sesModel.store.getSnapshot())
          const tabBtn = (key, label) => h('button', {
            key, type: 'button', role: 'tab', 'aria-selected': tab === key, className: 'dmm-tab' + (tab === key ? ' dmm-tab-active' : ''),
            onClick: () => setTab(key),
          }, label)
          return h('div', { className: 'dmm-section', 'data-dsh-multimodal-settings': '' },
            h('style', null, FORM_CSS),
            h('h2', { className: 'dmm-pageTitle' }, mmT('nav')),
            h('p', { className: 'dmm-pageDesc' }, mmT('description')),
            h('div', { className: 'dmm-tabs', role: 'tablist' },
              tabBtn('bridge', mmT('tabBridge')),
              tabBtn('session', mmT('tabSession'))),
            tab === 'bridge'
              ? renderBridge('page', mmState, mmModel.actions, mmT)
              : renderSession('page', sesState, sesModel.actions, sesT))
        }

        // Bridge / session-header settings live in the plugin component config only
        // (plugins.row.config + plugins.bundle.config above). The standalone
        // sidebar tab was removed per user decision: those are infrequent settings
        // and belong to the plugin component, not the settings sidebar.

        // Bundle detail page form (between description and component rows), keyed by npm package name.
        ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: 'dsh-multimodal-support', locale: MM_NS,
        }, BundleSettingsPage)), 'dsh-multimodal-support: bundle settings page')

        // Each component row gets a Configure control that opens its own settings page.
        ctx.effect(() => ctx.configForms.whileServed(['dsh-multimodal'], () => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config', key: 'dsh-multimodal-support#dsh-multimodal', locale: MM_NS,
          inject: () => mmModel.rowFace(),
        }, BridgeRowCard))), 'dsh-multimodal-support: bridge row settings page')

        ctx.effect(() => ctx.configForms.whileServed(['dsh-opencode-session-header'], () => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config', key: 'dsh-multimodal-support#dsh-opencode-session-header', locale: SES_NS,
          inject: () => sesModel.rowFace(),
        }, SessionRowCard))), 'dsh-multimodal-support: session row settings page')

        // Generation UI: shared config store + settings navigation seam.
        const genStore = createGenConfigStore()
        sharedGenStore = genStore
        const openSettingsNav = createSettingsOpener(() => {
          try { return (ctx.slots.entries ? ctx.slots.entries('settings.section') : []) || [] } catch { return [] }
        }, () => (typeof document !== 'undefined' ? document : undefined))
        ctx.effect(() => ctx.locale.register(GEN_NS, { en: GEN_EN, zh: GEN_ZH }), 'dsh-multimodal-support: generation locales')
        // Third component row (media generation) config card on the Plugins page; its
        // config lives behind /api/dsh-multimodal-support/config (genStore), not configForms.
        ctx.effect(() => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config', key: 'dsh-multimodal-support#dsh-multimodal-generation', locale: GEN_NS,
          inject: () => ({ store: genStore, openSettings: openSettingsNav }),
        }, GenerationRowCard)), 'dsh-multimodal-support: generation row settings page')

        let bridgeScope = null
        try { bridgeScope = ctx.configForms.get('dsh-multimodal') } catch { bridgeScope = null }
        bridgePrefsRef.current = () => {
          try {
            const v = bridgeScope && typeof bridgeScope.getSnapshot === 'function' ? bridgeScope.getSnapshot()?.value : null
            return { mediaPreview: v?.mediaPreview !== false, mediaAutoplay: v?.mediaAutoplay === true }
          } catch { return { mediaPreview: true, mediaAutoplay: false } }
        }

        // A: one merged generation seat group (single native-style trigger; click opens
        // a MenuSurface panel with three vertical kind selectors that drill into each
        // kind's single-layer model menu), immediately left of the native model selector.
        // Rendered identically in main and subagent composers (no subagent gate). It
        // reuses mo's seat cell id at priority -10 so mo's old seat stays shadowed
        // while mo is still installed.
        ctx.effect(() => ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right', id: 'mo-anything-model-seat', order: 10, priority: -10, locale: GEN_NS,
          inject: sessionId => ({
            store: genStore, openSettings: openSettingsNav,
            isSubagent: (() => { try { return Boolean(ctx.get('sessions')?.subagentAddress?.(sessionId)) } catch { return false } })(),
          }),
        }, GenerationSeatGroup)), 'dsh-multimodal-support: generation seat group')

        // Dedicated multi-level confirmation takeover for our generation confirm questions.
        // priority -20 beats user-questions (0) and client-ui-approval (1) on the composer chain.
        ctx.effect(() => ctx.slots.inject('conversation.composer', () => ctx.slots.register({
          name: 'conversation.composer', priority: -20, locale: GEN_NS,
          select: ({ pendingInteraction }) => {
            const q = pendingInteraction && Array.isArray(pendingInteraction.questions) ? pendingInteraction.questions[0] : null
            return q && typeof q.id === 'string' && q.id.startsWith('confirm-generation') && q.intent && q.intent.kind === 'approval' ? pendingInteraction : null
          },
        }, GenerationConfirmCard)), 'dsh-multimodal-support: generation confirm card')

        // C: 8 generation tool views — globally registered, never gated on subagent view.
        for (const key of GEN_TOOL_KEYS) {
          ctx.effect(() => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
            name: 'tool.call.toolview', key, locale: GEN_NS,
            inject: () => ({
              store: genStore, openSettings: openSettingsNav,
              previewEnabled: bridgePrefsRef.current().mediaPreview,
              autoplay: bridgePrefsRef.current().mediaAutoplay === true,
            }),
          }, GenerateToolRow)), 'dsh-multimodal-support: ' + key + ' toolview')
        }

        // B: single generation settings section (layout 甲, order 11 immediately below Models order 10).
        const genSectionT = ctx.locale.bind(GEN_NS)
        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: GEN_SETTINGS_SECTION_ID, order: 30, label: () => genSectionT('genGroupNav'), locale: GEN_NS,
          inject: () => ({ store: genStore, openSettings: openSettingsNav }),
        }, GenerationSettingsPage)), 'dsh-multimodal-support: generation settings section')
        ctx.effect(() => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon', id: GEN_SETTINGS_SECTION_ID, order: 30, label: () => genSectionT('genGroupNav'),
        }, GenerationSettingsIcon)), 'dsh-multimodal-support: generation settings icon')
        // Entry link at bottom of native Models tab (after provider list) + back link on our page.
        ctx.effect(() => ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
          name: 'settings.models.footer', id: 'dsh-multimodal-generation-footer', order: 20, locale: GEN_NS,
          inject: () => ({ store: genStore, openSettings: openSettingsNav }),
        }, GenerationModelsFooterLink)), 'dsh-multimodal-support: models footer generation link')


        // D: turnTail generation previews — same id/priority shadowing for mo's old entry.
        ctx.effect(() => ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
          name: 'conversation.chat.turnTail', id: 'mo-anything-media-previews', order: -10, priority: -10, locale: GEN_NS,
          inject: () => ({
            store: genStore, conversation: safeGetCtx(ctx, 'conversation'),
            previewEnabled: bridgePrefsRef.current().mediaPreview,
            autoplay: bridgePrefsRef.current().mediaAutoplay === true,
          }),
        }, GenerationTurnTail)), 'dsh-multimodal-support: generation turnTail previews')
      },
    }
  },
})
