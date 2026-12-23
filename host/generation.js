import { createMediaConfigStore } from './config-store.js'
import { createSettingsMemory } from './settings-memory.js'
import { createOutputAuthorization } from './output-auth.js'
import { createPreviewSigner } from './http-util.js'
import { registerGenerationRoutes } from './routes.js'
import { createGenerationTools, imagePromptContext } from './tools.js'
import { CONFIG_STATE_MARKER, CONFIG_STATE_VARIABLE, configStateText, promptSectionText } from '../prompts/profiles.js'

export function applyGeneration(ctx, options = {}) {
  const log = (msg) => { try { (ctx.logger?.info || ctx.logger?.log)?.bind(ctx.logger)(String(msg)) } catch {} }
  const disposers = []
  const store = options.store || createMediaConfigStore({
    directory: options.directory,
    moDirectory: options.moDirectory,
    credentials: () => { try { return ctx.get?.('credentials') } catch { return undefined } },
    log,
  })
  // Warm up config + one-time migration immediately so prompt sections see settings before first tool call.
  store.read().catch(() => {})
  const settingsMemory = options.settingsMemory || createSettingsMemory(ctx)
  const authorizeOutput = options.authorizeOutput || createOutputAuthorization(ctx)
  const signer = options.signer || createPreviewSigner(store.directory)
  const { tools } = createGenerationTools(ctx, { store, settingsMemory, authorizeOutput, signer, options })
  const registered = new Set()

  if (ctx.tools && typeof ctx.tools.register === 'function') {
    for (const tool of tools) {
      try {
        if (typeof ctx.effect === 'function') ctx.effect(() => ctx.tools.register(tool), 'dsh-multimodal-support: ' + tool.name)
        else disposers.push(ctx.tools.register(tool))
        registered.add(tool.name)
      } catch (error) {
        log('generation tool ' + tool.name + ' registration failed: ' + (error?.message || String(error)))
      }
    }
  }

  const mountOptionalService = (name, mount) => {
    try {
      if (typeof ctx.inject === 'function') {
        ctx.inject([name], target => mount(target) || (() => {}))
      } else if (ctx[name]) {
        const dispose = mount(ctx)
        if (dispose) disposers.push(dispose)
      }
    } catch (error) {
      log(name + ' mount failed: ' + (error?.message || String(error)))
    }
  }

  mountOptionalService('webServer', target => registerGenerationRoutes(target, { store, signer, log }))

  mountOptionalService('systemPrompt', (target) => {
    if (!target.systemPrompt || typeof target.systemPrompt.section !== 'function') return () => {}
    let marker = ''
    let disposeVar
    if (typeof target.systemPrompt.variable === 'function') {
      try {
        disposeVar = target.systemPrompt.variable(CONFIG_STATE_VARIABLE, (context) => {
          try {
            const { signature } = imagePromptContext(store.readSync())
            return configStateText(settingsMemory.state(context?.agent?.session, signature, ''), registered.has('image_settings'))
          } catch { return configStateText('unread', registered.has('image_settings')) }
        })
        marker = CONFIG_STATE_MARKER
      } catch { marker = '' }
    }
    const section = {
      name: 'dsh-multimodal-support:image-prompt',
      order: 2950,
      text: (context) => {
        if (!registered.has('image_generate') && !registered.has('image_edit')) return ''
        try {
          const { state, signature } = imagePromptContext(store.readSync())
          const effectiveMarker = marker || configStateText(settingsMemory.state(context?.agent?.session, signature, ''), registered.has('image_settings'))
          return promptSectionText(state, effectiveMarker)
        } catch (error) {
          log('image prompt section error: ' + (error?.message || String(error)))
          return ''
        }
      },
    }
    const disposeSection = target.systemPrompt.section(section)
    return () => { try { disposeSection?.() } catch {}; try { disposeVar?.() } catch {} }
  })

  return {
    store, settingsMemory, authorizeOutput, signer, tools, registered,
    dispose() { for (const d of disposers.splice(0).reverse()) { try { d?.() } catch {} } },
  }
}
