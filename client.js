window.__ModuleLoader__.load({
  id: 'dsh-multimodal-support',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const {
      SettingsForm, SettingsFormModel, SettingsValueField, settingsTextField,
    } = require('@deepseek-ai/dsh-client-ui-primitives/client')

    const PICKER_NS = 'dsh-multimodal-support-ui'
    const MM_NS = 'settings.dshMultimodalUi'
    const SES_NS = 'settings.dshOpencodeSessionHeaderUi'
    const EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'aac', 'mp4', 'mov', 'avi'])
    const NATIVE_MEDIA_ENDPOINT = '/api/dsh-multimodal/media'
    const ACCEPT = '.mp3,.wav,.m4a,.aac,.mp4,.mov,.avi,audio/mpeg,audio/wav,audio/mp4,audio/aac,video/mp4,video/quicktime,video/x-msvideo'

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

    const PICKER_EN = {
      attach: 'Add audio or video (native input when the current model supports it)',
      invalid: 'Select MP3, WAV, M4A, AAC, MP4, MOV, or AVI files.',
      unsupported: 'Uploads are unavailable in this conversation.',
      ready: 'Media attached. Wait for upload, then send with your question.',
      nativeReady: 'Added as native media input. Send with your question; the request bridge delivers it natively.',
      tooLarge: 'This media exceeds the configured native size limit.',
      duration: 'This media exceeds the configured native duration limit.',
      badType: 'Only MP3, WAV, M4A, AAC, MP4, MOV, or AVI files can be staged as native media.',
    }
    const PICKER_ZH = {
      attach: '添加音视频（当前模型支持的类型按原生输入处理）',
      invalid: '请选择 MP3、WAV、M4A、AAC、MP4、MOV 或 AVI 文件。',
      unsupported: '当前会话不支持文件上传。',
      ready: '已添加媒体。等待上传完成后，连同问题一起发送。',
      nativeReady: '已作为原生媒体加入输入框，发送时由请求桥接直接交给模型。',
      tooLarge: '媒体超过了配置的原生体积上限。',
      duration: '媒体超过了配置的原生时长上限。',
      badType: '只有 MP3、WAV、M4A、AAC、MP4、MOV 或 AVI 可以作为原生媒体加入。',
    }

    const MM_EN = { ...COMMON_EN,
      title: 'dsh-multimodal (bridge settings)', nav: 'Multimodal Support', tabBridge: 'Bridge settings (dsh-multimodal)', tabSession: 'OpenCode session header settings',
      description: 'Configure native video/audio bridging, size caps, duration limits, and model allowlists.',
      enableBridge: 'Enable media bridge', enableBridgeHint: 'When off, no request bodies are rewritten and media tools refuse calls.',
      autoScanUserPaths: 'Auto-detect local media paths', autoScanUserPathsHint: 'Attach local audio/video paths written in user messages.',
      attachUserAttachments: 'Convert uploaded attachments', attachUserAttachmentsHint: 'Convert DSH file handles from uploads into native media parts.',
      attachToolResults: 'Attach tool media results', attachToolResultsHint: 'Turn view_video / listen_audio tool markers into native media.',
      injectGuidance: 'Append perception guidance', injectGuidanceHint: 'Tell the model it perceives native media directly instead of transcribing or extracting frames.',
      includeHistory: 'Include earlier user turns', includeHistoryHint: 'Also inline media from older user messages; turn off to inline only the latest user turn and current tool results.',
      allowUnknownDuration: 'Allow unknown-duration media', allowUnknownDurationHint: 'When a duration limit is set, still allow files whose container duration cannot be parsed.',
      maxVideoSizeMiB: 'Max video size (MiB)', maxVideoSizeMiBHint: 'Per-video raw byte cap. 0 means unlimited.',
      maxAudioSizeMiB: 'Max audio size (MiB)', maxAudioSizeMiBHint: 'Per-audio raw byte cap. 0 means unlimited.',
      maxVideoDurationSeconds: 'Max video duration (seconds)', maxVideoDurationSecondsHint: 'Skip or reject videos longer than this. 0 disables the duration limit.',
      maxAudioDurationSeconds: 'Max audio duration (seconds)', maxAudioDurationSecondsHint: 'Skip or reject audio longer than this. 0 disables the duration limit.',
      maxTotalMediaSizeMiB: 'Max total media per request (MiB)', maxTotalMediaSizeMiBHint: 'Combined raw media cap for one request (guards against history bloat). 0 = unlimited.',
      targetHosts: 'Allowed target hosts', targetHostsHint: 'Comma-separated HTTPS hostnames allowed to receive media bytes.',
      extraVideoModels: 'Extra video models', extraVideoModelsHint: 'Additional model IDs treated as video-capable (comma-separated).',
      extraAudioModels: 'Extra audio models', extraAudioModelsHint: 'Additional model IDs treated as audio-capable for input_audio (comma-separated).',
      disabledModels: 'Excluded models', disabledModelsHint: 'Model IDs that must never receive bridged media (comma-separated).',
    }
    const MM_ZH = { ...COMMON_ZH,
      title: '多模态桥接设置 (dsh-multimodal)', nav: '多模态支持', tabBridge: '桥接设置 (dsh-multimodal)', tabSession: 'OpenCode 会话头设置',
      description: '设置音视频桥接开关、单文件大小上限、最大时长、请求总体积预算与模型名单。',
      enableBridge: '启用媒体桥接', enableBridgeHint: '关闭后不拦截改写请求体，媒体工具也会拒绝调用。',
      autoScanUserPaths: '自动识别消息中的本地路径', autoScanUserPathsHint: '把用户消息里提到的本地音视频路径附加为原生媒体。',
      attachUserAttachments: '转换上传附件', attachUserAttachmentsHint: '将用户消息中的 DSH 文件句柄转换成原生音视频。',
      attachToolResults: '附加工具媒体结果', attachToolResultsHint: '把 view_video / listen_audio 工具结果转成原生媒体内容。',
      injectGuidance: '注入原生感知提示', injectGuidanceHint: '提示模型直接感知原生媒体，不要仅靠转写或抽帧。',
      includeHistory: '包含历史用户轮次的媒体', includeHistoryHint: '开启时附带历史消息里的媒体；关闭则只附最新一轮用户消息和当前工具结果，减少重复上传。',
      allowUnknownDuration: '允许时长未知的媒体', allowUnknownDurationHint: '当设置了时长上限但容器无法解析出时长时，是否仍允许内联。',
      maxVideoSizeMiB: '单个视频最大体积 (MiB)', maxVideoSizeMiBHint: '按原始字节限制，超过则不内联。0 表示不限。',
      maxAudioSizeMiB: '单个音频最大体积 (MiB)', maxAudioSizeMiBHint: '按原始字节限制，超过则不内联。0 表示不限。',
      maxVideoDurationSeconds: '单个视频最大时长 (秒)', maxVideoDurationSecondsHint: '超过该时长的视频不内联、工具也拒绝读取。0 表示不限时长。',
      maxAudioDurationSeconds: '单个音频最大时长 (秒)', maxAudioDurationSecondsHint: '超过该时长的音频不内联、工具也拒绝读取。0 表示不限时长。',
      maxTotalMediaSizeMiB: '单次请求媒体总体积上限 (MiB)', maxTotalMediaSizeMiBHint: '单次请求内联所有媒体原始字节总和上限，防止历史累积过大。0 表示不限。',
      targetHosts: '允许的目标域名', targetHostsHint: '允许接收媒体字节的 HTTPS 域名，用逗号分隔。',
      extraVideoModels: '额外视频模型名单', extraVideoModelsHint: '追加视为支持视频的模型 ID，逗号分隔。',
      extraAudioModels: '额外音频模型名单', extraAudioModelsHint: '追加视为支持 input_audio 的模型 ID，逗号分隔。',
      disabledModels: '禁用媒体桥接的模型', disabledModelsHint: '即使在内置名单里也排除的模型 ID，逗号分隔。',
    }

    const SES_EN = { ...COMMON_EN,
      title: 'dsh-opencode-session-header (header settings)',
      description: 'Set how per-conversation x-opencode-session headers are written for OpenCode Go routes.',
      providers: 'Target providers', providersHint: 'Comma-separated provider route names to update.',
      matchHost: 'Match base URL substring', matchHostHint: 'Also apply when the request base URL contains this text. Empty = match by provider only.',
      header: 'Header name', headerHint: 'HTTP header to write (default x-opencode-session).',
      prefix: 'Value prefix', prefixHint: 'Prepended before the sanitized session id.',
      traceFile: 'Debug trace file (optional)', traceFileHint: 'Local path to append JSON lines of rewritten headers. Leave empty to disable logging.',
    }
    const SES_ZH = { ...COMMON_ZH,
      title: 'OpenCode 会话头设置 (dsh-opencode-session-header)',
      description: '配置每会话稳定的 x-opencode-session 请求头作用范围与格式。',
      providers: '作用的路由名称', providersHint: '要注入请求头的 provider 名称，逗号分隔。',
      matchHost: '匹配接口地址包含文本', matchHostHint: '请求的 baseURL 含该子串时也生效；留空则只按路由名称匹配。',
      header: '请求头名称', headerHint: '默认 x-opencode-session。',
      prefix: '请求值前缀', prefixHint: '拼接在处理后的会话 ID 前面。',
      traceFile: '调试记录文件（可选）', traceFileHint: '填写本地文件路径后记录改写日志；默认留空不写文件。',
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

    async function uploadNativeMedia(sessionId, file) {
      let response
      try {
        response = await fetch(NATIVE_MEDIA_ENDPOINT, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'content-type': 'application/octet-stream',
            'x-dsh-session-id': String(sessionId),
            'x-dsh-media-name': encodeURIComponent(file.name || 'upload'),
          },
          body: file,
        })
      } catch (error) {
        return { ok: false, network: true, error: error instanceof Error ? error.message : String(error) }
      }
      let data = null
      try { data = await response.json() } catch {}
      if (response.ok && data && data.ok && typeof data.path === 'string') return { ok: true, path: data.path }
      return { ok: false, status: response.status, code: data && data.code, error: (data && data.error) || ('HTTP ' + response.status) }
    }

    function pathMention(path) {
      return '@"' + String(path).split('"').join('') + '"'
    }

    function MediaPicker(props) {
      const { sessionId, inputActions, useInput, useSession, useAccess } = props
      const input = useInput(s => s)
      const subagent = useSession(s => s.subagent)
      const removed = useSession(s => s.removed)
      const canUpload = useAccess('fileUploads/upload') !== false
      const canPrompt = useAccess('session/prompt') !== false
      const pickerRef = React.useRef(null)
      const rootRef = React.useRef(null)
      const handlePickRef = React.useRef(null)
      const [status, setStatus] = React.useState(null)
      const t = props.translate
      const visible = !!(sessionId && subagent === null && !removed && canUpload && canPrompt)

      const handlePick = async files => {
        if (!files || files.length === 0) return
        if (files.some(f => !EXTENSIONS.has((f.name.split('.').pop() || '').toLowerCase()))) { setStatus(t('invalid')); return }
        const conversation = props.conversation
        const canDrafts = typeof conversation?.createDrafts === 'function' && typeof inputActions?.addAttachments === 'function'
        const nativePaths = []
        const nativeFiles = []
        const fallbackFiles = []
        for (const file of files) {
          const result = await uploadNativeMedia(sessionId, file)
          if (result.ok) { nativePaths.push(result.path); nativeFiles.push(file); continue }
          if (result.code === 'too-large') { setStatus(t('tooLarge')); return }
          if (result.code === 'duration') { setStatus(t('duration')); return }
          if (result.code === 'bad-type') { setStatus(t('badType')); return }
          fallbackFiles.push(file)
        }
        if (nativePaths.length > 0) {
          const mention = nativePaths.map(pathMention).join(' ') + ' '
          let inserted = false
          for (let attempt = 0; attempt < 3 && !inserted; attempt++) {
            try {
              const span = typeof inputActions?.captureInsertion === 'function' ? inputActions.captureInsertion() : undefined
              if (span && typeof inputActions?.insertText === 'function') inserted = inputActions.insertText(mention, span) === true
            } catch { inserted = false }
          }
          if (!inserted) { fallbackFiles.push(...nativeFiles); nativePaths.length = 0 }
        }
        if (fallbackFiles.length > 0) {
          if (!canDrafts) { setStatus(t('unsupported')); return }
          try {
            const drafts = conversation.createDrafts(sessionId, fallbackFiles, true)
            if (!inputActions.addAttachments(drafts.map(d => d.id))) {
              conversation.releaseDraftAttachments?.(drafts)
              setStatus(t('unsupported')); return
            }
          } catch (err) { setStatus(err instanceof Error ? err.message : t('unsupported')); return }
        }
        if (nativePaths.length > 0) setStatus(t('nativeReady'))
        else setStatus(t('ready'))
      }
      handlePickRef.current = handlePick

      React.useEffect(() => {
        if (!visible) return
        const root = rootRef.current
        if (!root) return
        let host = root.parentElement
        let fileInput = null
        for (let depth = 0; depth < 8 && host; depth++) {
          const candidates = host.querySelectorAll('input[type="file"]:not([data-mm-native-picker])')
          if (candidates.length > 0) { fileInput = candidates[0]; break }
          host = host.parentElement
        }
        if (!fileInput) return
        const previousAccept = fileInput.getAttribute('accept')
        if (previousAccept) {
          const parts = previousAccept.split(',').map(part => part.trim()).filter(Boolean)
          for (const extra of ACCEPT.split(',')) if (!parts.includes(extra)) parts.push(extra)
          fileInput.setAttribute('accept', parts.join(','))
        }
        const onChange = event => {
          if (event.target !== fileInput) return
          const files = Array.from(fileInput.files || [])
          if (files.length === 0) return
          if (!files.every(f => EXTENSIONS.has((f.name.split('.').pop() || '').toLowerCase()))) return
          event.preventDefault()
          event.stopImmediatePropagation()
          fileInput.value = ''
          if (handlePickRef.current) handlePickRef.current(files)
        }
        document.addEventListener('change', onChange, true)
        return () => {
          document.removeEventListener('change', onChange, true)
          if (previousAccept === null) fileInput.removeAttribute('accept')
          else fileInput.setAttribute('accept', previousAccept)
        }
      }, [visible, sessionId])

      if (!visible) return null
      const busy = ['adjudicating', 'submitting', 'sending'].includes(input?.phase ?? 'plain')
      const disabled = busy || inputActions === undefined
      return h('span', { ref: rootRef, className: 'mm-support-picker' },
        h('style', null, '.mm-support-picker{display:inline-flex;align-items:center;margin-right:4px}.mm-support-btn{width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:7px;padding:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}.mm-support-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}.mm-support-btn:disabled{opacity:.45;cursor:default}.mm-support-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}'),
        h('input', { ref: pickerRef, type: 'file', accept: ACCEPT, multiple: true, hidden: true, disabled, 'data-mm-native-picker': '1', onChange: e => { const files = [...(e.target.files || [])]; e.target.value = ''; handlePick(files) } }),
        h('button', { type: 'button', className: 'mm-support-btn', title: t('attach'), 'aria-label': t('attach'), disabled, onMouseDown: e => e.preventDefault(), onClick: () => pickerRef.current?.click() },
          h('svg', { width: 17, height: 17, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
            h('rect', { x: 2, y: 3.5, width: 10, height: 11, rx: 2, stroke: 'currentColor', strokeWidth: 1.4 }),
            h('path', { d: 'M5 8.3L8.8 10.5L5 12.7V8.3Z', fill: 'currentColor' }),
            h('path', { d: 'M14.5 5.5C15.5 6.8 16 8.3 16 10C16 11.7 15.5 13.2 14.5 14.5M17 4C18.2 5.7 18.8 7.8 18.8 10', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }))),
        h('span', { className: 'mm-support-sr', role: 'status', 'aria-live': 'polite' }, status ?? ''),
      )
    }

    const BRIDGE_SPECS = [
      boolSpec('enableBridge'), boolSpec('autoScanUserPaths'), boolSpec('attachUserAttachments'), boolSpec('attachToolResults'),
      boolSpec('injectGuidance'), boolSpec('includeHistory'), boolSpec('allowUnknownDuration'),
      numSpec('maxVideoSizeMiB', 0, 4096), numSpec('maxAudioSizeMiB', 0, 1024),
      numSpec('maxVideoDurationSeconds', 0, 86400), numSpec('maxAudioDurationSeconds', 0, 86400), numSpec('maxTotalMediaSizeMiB', 0, 1024),
      listSpec('targetHosts', validHost), listSpec('extraVideoModels', validModel), listSpec('extraAudioModels', validModel), listSpec('disabledModels', validModel),
    ]
    const SESSION_SPECS = [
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

    const FORM_CSS = '.dmm-field{margin-bottom:12px;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary,inherit)}.dmm-label{font-size:13px;font-weight:500;display:inline-block;margin-bottom:4px}.dmm-check input{accent-color:#4f46e5;width:15px;height:15px}.dmm-hint{font-size:12px;opacity:.72;margin:4px 0 0}.dmm-check{display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer}.dmm-reset{background:none;border:1px solid var(--dsw-alias-border-default,rgba(128,128,128,.35));border-radius:5px;margin-left:8px;padding:1px 8px;font-size:11px;cursor:pointer}.dmm-section-title{font-weight:600;font-size:13px;margin:14px 0 8px}.dmm-tabs{display:flex;gap:8px;margin-bottom:14px}.dmm-tab{padding:6px 12px;border-radius:7px;font-size:12px;cursor:pointer;border:1px solid var(--dsw-alias-border-default,rgba(128,128,128,.3));background:transparent}.dmm-tab-active{font-weight:600;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14))}'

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
    function boolField(state, fieldName, t, disabled, onEdit, onReset) {
      const field = state.fields[fieldName]
      return h('div', { key: fieldName, className: 'dmm-field' },
        h('div', null,
          h('label', { className: 'dmm-label', htmlFor: 'dmm-' + fieldName }, t(fieldName)),
          field.overridden ? h('button', { type: 'button', className: 'dmm-reset', disabled, onClick: onReset }, t('reset')) : null),
        h('label', { className: 'dmm-check', htmlFor: 'dmm-' + fieldName },
          h('input', { id: 'dmm-' + fieldName, type: 'checkbox', checked: field.text === 'true', disabled, onChange: e => onEdit(e.target.checked ? 'true' : 'false') }),
          h('span', null, t('enabled'))),
        h('p', { className: 'dmm-hint' }, t(fieldName + 'Hint')))
    }
    function formLabels(t) {
      return { unavailable: t('unavailable'), readOnly: t('readOnly'), saveFailed: t('saveFailed'), save: t('save'), saving: t('saving') }
    }

    function renderBridge(view, state, actions, t) {
      if (view === 'summary') return t('description')
      const edit = (f, v) => actions.edit(f, v)
      const reset = f => actions.resetField(f)
      const dis = !state.writable
      return h(SettingsForm, { labels: formLabels(t), state, onSave: actions.save, onDiscard: actions.discard },
        h('style', null, FORM_CSS),
        h('div', { className: 'dmm-section-title' }, t('bridgeGroup')),
        boolField(state, 'enableBridge', t, dis, edit, reset),
        boolField(state, 'autoScanUserPaths', t, dis, edit, reset),
        boolField(state, 'attachUserAttachments', t, dis, edit, reset),
        boolField(state, 'attachToolResults', t, dis, edit, reset),
        boolField(state, 'includeHistory', t, dis, edit, reset),
        boolField(state, 'injectGuidance', t, dis, edit, reset),
        h('div', { className: 'dmm-section-title' }, t('limitGroup')),
        valueField(state, 'maxVideoSizeMiB', t, dis, v => edit('maxVideoSizeMiB', v), () => reset('maxVideoSizeMiB')),
        valueField(state, 'maxAudioSizeMiB', t, dis, v => edit('maxAudioSizeMiB', v), () => reset('maxAudioSizeMiB')),
        valueField(state, 'maxVideoDurationSeconds', t, dis, v => edit('maxVideoDurationSeconds', v), () => reset('maxVideoDurationSeconds')),
        valueField(state, 'maxAudioDurationSeconds', t, dis, v => edit('maxAudioDurationSeconds', v), () => reset('maxAudioDurationSeconds')),
        boolField(state, 'allowUnknownDuration', t, dis, edit, reset),
        valueField(state, 'maxTotalMediaSizeMiB', t, dis, v => edit('maxTotalMediaSizeMiB', v), () => reset('maxTotalMediaSizeMiB')),
        h('div', { className: 'dmm-section-title' }, t('scopeGroup')),
        valueField(state, 'targetHosts', t, dis, v => edit('targetHosts', v), () => reset('targetHosts'), 'invalidList'),
        valueField(state, 'extraVideoModels', t, dis, v => edit('extraVideoModels', v), () => reset('extraVideoModels'), 'invalidList'),
        valueField(state, 'extraAudioModels', t, dis, v => edit('extraAudioModels', v), () => reset('extraAudioModels'), 'invalidList'),
        valueField(state, 'disabledModels', t, dis, v => edit('disabledModels', v), () => reset('disabledModels'), 'invalidList'),
      )
    }

    function renderSession(view, state, actions, t) {
      if (view === 'summary') return t('description')
      const dis = !state.writable
      const edit = (f, v) => actions.edit(f, v)
      const reset = f => actions.resetField(f)
      return h(SettingsForm, { labels: formLabels(t), state, onSave: actions.save, onDiscard: actions.discard },
        h('style', null, FORM_CSS),
        valueField(state, 'providers', t, dis, v => edit('providers', v), () => reset('providers'), 'invalidList'),
        valueField(state, 'matchHost', t, dis, v => edit('matchHost', v), () => reset('matchHost')),
        valueField(state, 'header', t, dis, v => edit('header', v), () => reset('header')),
        valueField(state, 'prefix', t, dis, v => edit('prefix', v), () => reset('prefix')),
        valueField(state, 'traceFile', t, dis, v => edit('traceFile', v), () => reset('traceFile')),
      )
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
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(PICKER_NS, { en: PICKER_EN, zh: PICKER_ZH }), 'dsh-multimodal-support: picker locales')
        ctx.effect(() => ctx.locale.register(MM_NS, { en: MM_EN, zh: MM_ZH }), 'dsh-multimodal-support: bridge locales')
        ctx.effect(() => ctx.locale.register(SES_NS, { en: SES_EN, zh: SES_ZH }), 'dsh-multimodal-support: header locales')

        ctx.effect(() => ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left', id: 'dsh-multimodal-support-picker', order: 20,
          inject: () => ({ translate: ctx.locale.bind(PICKER_NS), conversation: ctx.get('conversation') }),
        }, MediaPicker)), 'dsh-multimodal-support: composer picker')

        const mmModel = createCardModel(ctx.configForms.get('dsh-multimodal'), BRIDGE_SPECS)
        const sesModel = createCardModel(ctx.configForms.get('dsh-opencode-session-header'), SESSION_SPECS)
        ctx.effect(() => () => { mmModel.dispose(); sesModel.dispose() }, 'dsh-multimodal-support: settings form models')
        const mmT = ctx.locale.bind(MM_NS)
        const sesT = ctx.locale.bind(SES_NS)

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
            key, type: 'button', className: 'dmm-tab' + (tab === key ? ' dmm-tab-active' : ''),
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
            key, type: 'button', className: 'dmm-tab' + (tab === key ? ' dmm-tab-active' : ''),
            onClick: () => setTab(key),
          }, label)
          return h('div', { style: { boxSizing: 'border-box', width: '100%', padding: '4px 4px 24px' }, 'data-dsh-multimodal-settings': '' },
            h('style', null, FORM_CSS),
            h('div', { style: { marginBottom: '10px', fontSize: '15px', fontWeight: 600 } }, mmT('nav')),
            h('div', { style: { marginBottom: '12px', fontSize: '12px', opacity: '.75' } }, mmT('description')),
            h('div', { className: 'dmm-tabs', role: 'tablist' },
              tabBtn('bridge', mmT('tabBridge')),
              tabBtn('session', mmT('tabSession'))),
            tab === 'bridge'
              ? renderBridge('page', mmState, mmModel.actions, mmT)
              : renderSession('page', sesState, sesModel.actions, sesT))
        }

        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'dsh-multimodal-support', order: 16, label: () => mmT('nav'), locale: MM_NS,
        }, SettingsSectionPage)), 'dsh-multimodal-support: settings sidebar section')
        ctx.effect(() => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon', id: 'dsh-multimodal-support', label: () => mmT('nav'),
        }, NavIcon)), 'dsh-multimodal-support: settings sidebar icon')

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
      },
    }
  },
})
