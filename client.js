window.__ModuleLoader__.load({
  id: 'dsh-multimodal-support',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dsh-multimodal-support'
    const EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'aac', 'mp4', 'mov', 'avi'])
    const ACCEPT = '.mp3,.wav,.m4a,.aac,.mp4,.mov,.avi,audio/mpeg,audio/wav,audio/mp4,audio/aac,video/mp4,video/quicktime,video/x-msvideo'
    const MESSAGES = {
      en: {
        attach: 'Add audio or video for native model input',
        invalid: 'Select MP3, WAV, M4A, AAC, MP4, MOV, or AVI files.',
        unsupported: 'Uploads are unavailable in this conversation.',
        ready: 'Media attached. Wait for upload, then send with your question.',
      },
      zh: {
        attach: '添加音视频，交给模型原生理解',
        invalid: '请选择 MP3、WAV、M4A、AAC、MP4、MOV 或 AVI 文件。',
        unsupported: '当前会话不支持文件上传。',
        ready: '已添加媒体。等待上传完成后，连同问题一起发送。',
      },
    }

    function MediaPicker(props) {
      const { sessionId, inputActions, useInput, useSession, useAccess } = props
      const input = useInput(s => s)
      const subagent = useSession(s => s.subagent)
      const removed = useSession(s => s.removed)
      const canUpload = useAccess('fileUploads/upload') !== false
      const canPrompt = useAccess('session/prompt') !== false
      const pickerRef = React.useRef(null)
      const [status, setStatus] = React.useState(null)
      const t = props.translate
      if (!sessionId || subagent !== null || removed || !canUpload || !canPrompt) return null
      const busy = ['adjudicating', 'submitting', 'sending'].includes(input?.phase ?? 'plain')
      const disabled = busy || inputActions === undefined

      const handlePick = files => {
        if (files.length === 0) return
        if (files.some(f => !EXTENSIONS.has((f.name.split('.').pop() || '').toLowerCase()))) {
          setStatus(t('invalid'))
          return
        }
        const conversation = props.conversation
        if (typeof conversation?.createDrafts !== 'function') { setStatus(t('unsupported')); return }
        try {
          const drafts = conversation.createDrafts(sessionId, files, true)
          if (!inputActions.addAttachments(drafts.map(d => d.id))) {
            conversation.releaseDraftAttachments?.(drafts)
            setStatus(t('unsupported'))
            return
          }
          setStatus(t('ready'))
        } catch (err) {
          setStatus(err instanceof Error ? err.message : t('unsupported'))
        }
      }

      return h('span', { className: 'mm-support-picker' },
        h('style', null, '.mm-support-picker{display:inline-flex;align-items:center;margin-right:4px}.mm-support-btn{width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:7px;padding:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}.mm-support-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}.mm-support-btn:disabled{opacity:.45;cursor:default}.mm-support-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}'),
        h('input', {
          ref: pickerRef, type: 'file', accept: ACCEPT, multiple: true, hidden: true, disabled,
          onChange: e => { const files = [...(e.target.files || [])]; e.target.value = ''; handlePick(files) },
        }),
        h('button', {
          type: 'button', className: 'mm-support-btn', title: t('attach'), 'aria-label': t('attach'), disabled,
          onMouseDown: e => e.preventDefault(),
          onClick: () => pickerRef.current?.click(),
        }, h('svg', { width: 17, height: 17, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
          h('rect', { x: 2, y: 3.5, width: 10, height: 11, rx: 2, stroke: 'currentColor', strokeWidth: 1.4 }),
          h('path', { d: 'M5 8.3L8.8 10.5L5 12.7V8.3Z', fill: 'currentColor' }),
          h('path', { d: 'M14.5 5.5C15.5 6.8 16 8.3 16 10C16 11.7 15.5 13.2 14.5 14.5M17 4C18.2 5.7 18.8 7.8 18.8 10', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }))),
        h('span', { className: 'mm-support-sr', role: 'status', 'aria-live': 'polite' }, status ?? ''),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const cleanups = [ctx.locale.register(NS, 'en', MESSAGES.en), ctx.locale.register(NS, 'zh', MESSAGES.zh)]
        ctx.effect(() => () => { for (const fn of cleanups.reverse()) fn() }, 'dsh-multimodal-support: client strings')
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'dsh-multimodal-support-picker',
          order: 20,
          inject: () => ({ translate: ctx.locale.bind(NS), conversation: ctx.get('conversation') }),
        }, MediaPicker))
      },
    }
  },
})
