import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { SessionHeaderConfig } from '../config.js'
import { apply as applySessionModule } from '../opencode-session-header.js'
import {
  SESSION_HEADER_PROTOCOLS, applySessionHeader, expandSessionHeaderTemplate, formatSessionHeaderValue,
  inferSessionProtocolFromBaseURL, normalizeSessionHeaderOptions, normalizeSessionProtocol,
  parseSessionHeaderRule, parseSessionHeaderRules, readPiAiRouteProtocols, resolvePiAiProtocol,
  resolveSessionRequestProtocol, validateSessionHeaderRules,
} from '../session.js'

function register(configOrGetter, options) {
  let handler
  const ctx = { on(event, fn) { if (event === 'llm-pi-ai/request-headers') handler = fn }, effect() {} }
  applySessionHeader(ctx, configOrGetter, options)
  assert.equal(typeof handler, 'function')
  return (request, headers = new Headers()) => {
    const returned = handler(request, headers, () => headers)
    return returned === undefined ? headers : returned
  }
}

test('rule parser accepts compact lines, aliases and every documented protocol', () => {
  const rule = parseSessionHeaderRule('provider=opencode-go, kimi; matchHost=opencode.ai; protocol=openai-completions; header=x-a; value={prefix}{sessionId}-{provider}-{model}')
  assert.deepEqual(rule, {
    providers: ['opencode-go', 'kimi'], matchHost: 'opencode.ai', protocols: ['openai-chat'], header: 'x-a',
    value: '{prefix}{sessionId}-{provider}-{model}', legacy: false,
  })
  assert.deepEqual(parseSessionHeaderRule('header=x-any;value=static'), { providers: [], matchHost: '', protocols: [], header: 'x-any', value: 'static', legacy: false })
  const protocols = parseSessionHeaderRule(`protocols=${SESSION_HEADER_PROTOCOLS.join(',')};header=x-all;value=v`).protocols
  assert.deepEqual(protocols, ['openai-chat', 'openai-responses', 'anthropic-messages', 'google-generative-ai'])
  assert.equal(normalizeSessionProtocol('OpenAI-Completions'), 'openai-chat')
  assert.equal(normalizeSessionProtocol('bogus'), '')
})

test('invalid rule lines are rejected by the parser, the list validator and the config schema', () => {
  const bad = [
    ['header=x', /missing value/],
    ['value=v', /missing header/],
    ['header=bad header;value=v', /invalid header name/],
    ['header=x;value=v;protcol=foo', /unknown key/],
    ['header=x;header=y;value=v', /duplicate key/],
    ['header=x;value=v;protocols=openai-chat,grpc', /unknown protocol/],
    ['header=x;value={sessionId}-{unknown}', /unknown placeholder/],
    ['providers= , ;header=x;value=v', /providers must name/],
    ['header=x;value=', /empty value/],
    ['noequals', /expected key=value/],
  ]
  for (const [line, pattern] of bad) assert.throws(() => parseSessionHeaderRule(line), pattern, line)
  assert.throws(() => validateSessionHeaderRules(['header=x;value=v', 'protocols=bogus;header=x;value=v']), /rule 2: unknown protocol/)
  assert.doesNotThrow(() => validateSessionHeaderRules(['header=x;value=v', ' ', 'protocols=openai-responses;header=y;value={sessionId}']))
  assert.throws(() => SessionHeaderConfig({ rules: ['protocols=bogus;header=x;value=v'] }), /unknown protocol/)
  assert.throws(() => SessionHeaderConfig({ rules: ['header=x'] }), /missing value/)
  const accepted = SessionHeaderConfig({ rules: ['providers=opencode-go;protocols=openai-chat;header=x-a;value={prefix}{sessionId}'] })
  assert.deepEqual(accepted.rules.get(), ['providers=opencode-go;protocols=openai-chat;header=x-a;value={prefix}{sessionId}'])
  assert.deepEqual(parseSessionHeaderRules(['not a rule', 'header=x;value=v']).map(r => r.header), ['x'])
})

test('config adds volatile rules and keeps the five legacy fields and defaults', () => {
  const empty = SessionHeaderConfig({})
  assert.deepEqual(empty.rules.get(), [])
  assert.equal(empty.prefix.get(), 'ses_dsh_')
  assert.equal(empty.header.get(), 'x-opencode-session')
  assert.equal(empty.matchHost.get(), 'opencode.ai/inference/go')
  assert.deepEqual(empty.providers.get(), ['opencode-go', 'opencode-go-responses', 'opencode-go-messages', 'opencode-go-google'])
  assert.equal(empty.traceFile.get(), '')
  const live = SessionHeaderConfig({ rules: ['header=x-live;value=one-{sessionId}'] })
  assert.deepEqual(live.rules.get(), ['header=x-live;value=one-{sessionId}'])
})

test('with no rules the five legacy fields keep their provider/host OR matching and live volatile reads', () => {
  let prefix = 'p_one_'
  const run = register({ prefix: { get: () => prefix }, providers: { get: () => ['opencode-go'] }, matchHost: { get: () => '' }, header: { get: () => 'x-opencode-session' }, traceFile: { get: () => '' } })
  const h1 = run({ provider: 'opencode-go', baseURL: 'https://other', sessionId: 'session-abc' })
  assert.equal(h1.get('x-opencode-session'), 'p_one_abc')
  prefix = 'p_two_'
  assert.equal(run({ provider: 'opencode-go', baseURL: 'https://other', sessionId: 'session-abc' }).get('x-opencode-session'), 'p_two_abc')

  const legacy = register({})
  assert.equal(legacy({ provider: 'opencode-go', baseURL: 'https://elsewhere.example/v1', sessionId: 'session-a/b c' }).get('x-opencode-session'), 'ses_dsh_a_b_c')
  assert.equal(legacy({ provider: 'unrelated', baseURL: 'https://opencode.ai/inference/go/openai/v1', sessionId: 'ses-1' }).get('x-opencode-session'), 'ses_dsh_ses-1')
  assert.equal(legacy({ provider: 'unrelated', baseURL: 'https://api.example/v1', sessionId: 'session-abc' }).get('x-opencode-session'), null)
  const fallback = new Headers({ 'x-opencode-session': 'static-fallback' })
  legacy({ provider: 'opencode-go', baseURL: 'https://opencode.ai/inference/go' }, fallback)
  assert.equal(fallback.get('x-opencode-session'), 'static-fallback', 'no sessionId keeps the static profile header')
})

test('any explicit rule replaces the legacy fields; blank rules fall back to them', () => {
  const run = register({ rules: ['header=x-new;value=N-{sessionId}'], prefix: 'old_', providers: ['opencode-go'], matchHost: 'opencode.ai/inference/go', header: 'x-opencode-session' })
  const h = run({ provider: 'opencode-go', baseURL: 'https://opencode.ai/inference/go/openai/v1', sessionId: 'session-abc' })
  assert.equal(h.get('x-new'), 'N-abc')
  assert.equal(h.get('x-opencode-session'), null)
  assert.equal(register({ rules: [] })({ provider: 'opencode-go', baseURL: 'https://x', sessionId: 'session-abc' }).get('x-opencode-session'), 'ses_dsh_abc')
  // A non-empty but wholly invalid rules array fails closed instead of silently re-enabling the legacy header.
  const invalid = register({ rules: ['not a rule'], providers: ['opencode-go'], matchHost: '' })
  assert.equal(invalid({ provider: 'opencode-go', baseURL: 'https://x', sessionId: 'session-abc' }).get('x-opencode-session'), null)
})

test('rules match by provider, host, protocol, any conjunction, and not at all', () => {
  const byProvider = register({ rules: ['providers=kimi-coding,anthropic-direct;header=x-route;value={sessionId}'] })
  assert.equal(byProvider({ provider: 'kimi-coding', baseURL: 'https://x/v1', sessionId: 'session-1' }).get('x-route'), '1')
  assert.equal(byProvider({ provider: 'other', baseURL: 'https://x/v1', sessionId: 'session-1' }).get('x-route'), null)

  const byHost = register({ rules: ['host=relay.example.com;header=x-host;value={provider}'] })
  assert.equal(byHost({ provider: 'foo', baseURL: 'https://relay.example.com/v1', sessionId: 'session-1' }).get('x-host'), 'foo')
  assert.equal(byHost({ provider: 'foo', baseURL: 'https://other.example.com/v1', sessionId: 'session-1' }).get('x-host'), null)

  const byProtocol = register({ rules: ['protocols=openai-responses;header=x-proto;value={model}'] })
  assert.equal(byProtocol({ provider: 'p', model: 'm', baseURL: 'https://gateway.example/v1', protocol: 'openai-responses', sessionId: 'session-1' }).get('x-proto'), 'm')
  assert.equal(byProtocol({ provider: 'p', model: 'm', baseURL: 'https://gateway.example/v1', api: 'openai-responses', sessionId: 'session-1' }).get('x-proto'), 'm')
  assert.equal(byProtocol({ provider: 'p', model: 'm', baseURL: 'https://gateway.example/v1/responses', sessionId: 'session-1' }).get('x-proto'), 'm')
  assert.equal(byProtocol({ provider: 'p', model: 'm', baseURL: 'https://gateway.example/v1', sessionId: 'session-1' }).get('x-proto'), null, 'ambiguous base stays unknown')
  assert.equal(byProtocol({ provider: 'p', model: 'm', baseURL: 'https://gateway.example/v1/chat/completions', sessionId: 'session-1' }).get('x-proto'), null)

  const all = register({
    rules: ['providers=opencode-go;host=opencode.ai/inference/go;protocols=openai-chat;header=x-all;value={prefix}{sessionId}:{provider}:{model}'],
    prefix: 'P_',
  }, { resolveProtocol: () => 'openai-completions' })
  const hit = { provider: 'opencode-go', model: 'glm-5', baseURL: 'https://opencode.ai/inference/go/openai/v1', sessionId: 'session-abc' }
  assert.equal(all(hit).get('x-all'), 'P_abc:opencode-go:glm-5')
  assert.equal(all({ ...hit, provider: 'opencode-go-messages' }).get('x-all'), null)
  assert.equal(all({ ...hit, baseURL: 'https://elsewhere.example/openai/v1' }).get('x-all'), null)
  const chatOnly = register({ rules: ['providers=opencode-go;host=opencode.ai;protocols=openai-chat;header=x-all;value=v'] }, { resolveProtocol: () => 'openai-responses' })
  assert.equal(chatOnly(hit).get('x-all'), null)

  const none = register({ rules: ['providers=never;header=x-none;value=v'] })
  assert.equal(none(hit).get('x-none'), null)
  const catchAll = register({ rules: ['header=x-any;value=static-{sessionId}'] })
  assert.equal(catchAll(hit).get('x-any'), 'static-abc')
  assert.equal(catchAll({ ...hit, sessionId: undefined }).get('x-any'), null)
})

test('an injected resolver and baseURL features both supply protocol hints', () => {
  const run = register({ rules: ['protocols=anthropic-messages;header=x-a;value=v'] }, { resolveProtocol: () => 'anthropic-messages' })
  assert.equal(run({ provider: 'p', baseURL: 'https://gateway.example/v1', sessionId: 'session-1' }).get('x-a'), 'v')
  assert.equal(resolveSessionRequestProtocol({ provider: 'p', protocol: 'openai-chat' }, () => 'anthropic-messages'), 'openai-chat', 'explicit field wins')
  assert.equal(resolveSessionRequestProtocol({ provider: 'p', baseURL: 'https://gateway.example/v1' }, () => { throw new Error('boom') }), '')
  assert.equal(inferSessionProtocolFromBaseURL('https://opencode.ai/inference/go/openai/v1/chat/completions'), 'openai-chat')
  assert.equal(inferSessionProtocolFromBaseURL('https://opencode.ai/inference/go/openai/v1/responses'), 'openai-responses')
  assert.equal(inferSessionProtocolFromBaseURL('https://opencode.ai/inference/go/anthropic'), 'anthropic-messages')
  assert.equal(inferSessionProtocolFromBaseURL('https://opencode.ai/inference/go/google/v1beta'), 'google-generative-ai')
  assert.equal(inferSessionProtocolFromBaseURL('https://generativelanguage.googleapis.com/v1beta'), 'google-generative-ai')
  assert.equal(inferSessionProtocolFromBaseURL('https://api.openai.com/v1'), '')
  assert.equal(inferSessionProtocolFromBaseURL('https://opencode.ai/inference/go/openai/v1'), '', 'chat and responses share this base')
  const fromUrl = register({ rules: ['protocols=google-generative-ai;header=x-gem;value={provider}'] })
  assert.equal(fromUrl({ provider: 'opencode-go-google', baseURL: 'https://opencode.ai/inference/go/google/v1beta', sessionId: 'session-1' }).get('x-gem'), 'opencode-go-google')
})

test('value templates expand sessionId (sanitized), prefix, provider and model without regex pitfalls', () => {
  assert.equal(formatSessionHeaderValue('ses_dsh_', 'session-abc'), 'ses_dsh_abc')
  assert.equal(expandSessionHeaderTemplate('{prefix}{sessionId}', { prefix: 'p_$&_', sessionId: 'session-a/b c' }), 'p_$&_a_b_c')
  assert.equal(expandSessionHeaderTemplate('{prefix}{sessionId}', { prefix: 'p_$&_', sessionId: 'session-a/b c' }), 'p_$&_a_b_c', 'replacement text is literal')
  assert.equal(expandSessionHeaderTemplate('{provider}/{model}:{sessionId}:{prefix}', { prefix: 'x_', sessionId: 'session-9', provider: 'p', model: 'm-1' }), 'p/m-1:9:x_')
  assert.equal(expandSessionHeaderTemplate('static', {}), 'static')
  let rules = ['header=x-live;value=one-{prefix}{sessionId}']
  let prefix = 'p_'
  const run = register({ rules: { get: () => rules }, prefix: { get: () => prefix } })
  assert.equal(run({ provider: 'p', baseURL: 'https://x', sessionId: 'session-abc' }).get('x-live'), 'one-p_abc')
  prefix = 'q_'
  rules = ['header=x-live;value=two-{prefix}{sessionId}']
  assert.equal(run({ provider: 'p', baseURL: 'https://x', sessionId: 'session-abc' }).get('x-live'), 'two-q_abc')
})

test('overlapping rules all apply and the last writer wins per header', () => {
  const run = register({ rules: [
    'providers=opencode-go;header=x-dup;value=first-{sessionId}',
    'header=x-extra;value=extra-{provider}',
    'host=opencode.ai;header=x-dup;value=second-{prefix}{sessionId}',
  ], prefix: 'P_' })
  let h = run({ provider: 'opencode-go', baseURL: 'https://opencode.ai/v1', sessionId: 'session-abc' })
  assert.equal(h.get('x-dup'), 'second-P_abc')
  assert.equal(h.get('x-extra'), 'extra-opencode-go')
  h = run({ provider: 'opencode-go', baseURL: 'https://elsewhere.example/v1', sessionId: 'session-abc' })
  assert.equal(h.get('x-dup'), 'first-abc', 'host-only rule does not apply elsewhere')
  assert.equal(h.get('x-extra'), 'extra-opencode-go')
  h = run({ provider: 'other', baseURL: 'https://opencode.ai/v1', sessionId: 'session-abc' })
  assert.equal(h.get('x-dup'), 'second-P_abc')
  assert.equal(h.get('x-extra'), 'extra-other')
})

test('traceFile appends one JSON line per finally written header and stays silent on misses', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-session-header-'))
  const traceFile = join(dir, 'trace.jsonl')
  const run = register({ traceFile, rules: [
    'header=x-dup;value=first',
    'header=x-other;value=o-{provider}',
    'providers=never;header=x-none;value=n',
    'header=x-dup;value=final-{sessionId}',
  ] })
  const h = run({ provider: 'p', model: 'm', baseURL: 'https://x/v1', sessionId: 'session-abc' })
  assert.equal(h.get('x-dup'), 'final-abc')
  assert.equal(h.get('x-other'), 'o-p')
  const logged = (await readFile(traceFile, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  assert.equal(logged.length, 2, 'overridden writes are not logged; final writes are')
  const dup = logged.find(entry => entry.header === 'x-dup')
  assert.deepEqual(dup, { provider: 'p', model: 'm', baseURL: 'https://x/v1', header: 'x-dup', value: 'final-abc' })
  assert.deepEqual(logged.find(entry => entry.header === 'x-other').value, 'o-p')
  run({ provider: 'p', baseURL: 'https://x/v1' })
  assert.equal((await readFile(traceFile, 'utf8')).trim().split('\n').length, 2, 'requests without a sessionId write nothing')
  const missFile = join(dir, 'miss.jsonl')
  const miss = register({ traceFile: missFile, rules: ['providers=never;header=x-none;value=v'] })
  assert.equal(miss({ provider: 'p', baseURL: 'https://x/v1', sessionId: 'session-abc' }).get('x-none'), null)
  await assert.rejects(readFile(missFile, 'utf8'))
})

function fakeLoader() {
  const adapterProfiles = {
    'opencode-go': { api: 'openai-completions', baseURL: 'https://opencode.ai/inference/go/openai/v1' },
    'opencode-go-responses': { api: 'openai-responses', baseURL: 'https://opencode.ai/inference/go/openai/v1' },
    'opencode-go-messages': { api: 'anthropic-messages', baseURL: 'https://opencode.ai/inference/go/anthropic' },
    'opencode-go-google': { api: 'google-generative-ai', baseURL: 'https://opencode.ai/inference/go/google/v1beta' },
  }
  const entries = [
    { options: { id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai' }, fiber: { effectiveConfig: { providers: { get: () => adapterProfiles } } } },
    { options: { id: 'llm-pi-ai-team', name: '@deepseek-ai/dsh-llm-pi-ai/provider' }, fiber: { effectiveConfig: { provider: 'team-gateway', api: { get: () => 'anthropic-messages' } } } },
    { options: { id: 'unrelated', name: '@deepseek-ai/other' }, fiber: { effectiveConfig: { providers: { get: () => ({ 'opencode-go': { api: 'openai-responses' } }) } } } },
  ]
  return { entries: () => entries.values() }
}

test('the module resolves protocols from live llm-pi-ai route profiles through the Cordis loader', () => {
  const loader = fakeLoader()
  const ctx = { get(name) { return name === 'loader' ? loader : undefined } }
  const map = readPiAiRouteProtocols(ctx)
  assert.deepEqual(Object.fromEntries(map), {
    'opencode-go': 'openai-chat',
    'opencode-go-responses': 'openai-responses',
    'opencode-go-messages': 'anthropic-messages',
    'opencode-go-google': 'google-generative-ai',
    'team-gateway': 'anthropic-messages',
  })
  assert.equal(resolvePiAiProtocol(ctx, { provider: 'opencode-go-responses' }), 'openai-responses')
  assert.equal(resolvePiAiProtocol(ctx, { provider: 'unknown' }), '')
  assert.equal(resolvePiAiProtocol({}, { provider: 'opencode-go' }), '')
  assert.equal(resolvePiAiProtocol(ctx, null), '')

  let handler
  const pluginCtx = {
    on(event, fn) { if (event === 'llm-pi-ai/request-headers') handler = fn },
    get(name) { return name === 'loader' ? loader : undefined },
  }
  applySessionModule(pluginCtx, { rules: [
    'providers=opencode-go,opencode-go-responses;protocols=openai-chat;header=x-chat;value=C-{sessionId}',
    'providers=opencode-go-responses;protocols=openai-responses;header=x-resp;value=R-{sessionId}',
    'providers=opencode-go-google;protocols=google-generative-ai;header=x-gem;value=G-{prefix}{sessionId}',
    'providers=opencode-go-messages;protocols=anthropic-messages;header=x-ant;value=A-{model}',
  ], prefix: 'P_' })
  const send = (provider, model, baseURL) => {
    const headers = new Headers()
    handler({ provider, model, baseURL, sessionId: 'session-abc' }, headers, () => headers)
    return headers
  }
  const sharedBase = 'https://opencode.ai/inference/go/openai/v1'
  const responses = send('opencode-go-responses', 'gpt-5', sharedBase)
  assert.equal(responses.get('x-resp'), 'R-abc')
  assert.equal(responses.get('x-chat'), null, 'same baseURL as opencode-go, distinguished by the route api')
  const chat = send('opencode-go', 'glm-5', sharedBase)
  assert.equal(chat.get('x-chat'), 'C-abc')
  assert.equal(chat.get('x-resp'), null)
  assert.equal(send('opencode-go-google', 'gemini-4-argon', 'https://opencode.ai/inference/go/google/v1beta').get('x-gem'), 'G-P_abc')
  assert.equal(send('opencode-go-messages', 'claude-haiku-5-5', 'https://opencode.ai/inference/go/anthropic').get('x-ant'), 'A-claude-haiku-5-5')
})

function loadClient() {
  return readFile(new URL('../client.js', import.meta.url), 'utf8').then(code => {
    let def
    vm.runInNewContext(code, { window: { __ModuleLoader__: { load(d) { def = d } } } })
    const scopes = []
    class FormModel {
      constructor(scope, specs) {
        scopes.push(scope)
        this.scope = scope
        this.__value = scope.getSnapshot().value
        this.specs = new Map(specs.map(s => [s.field, s]))
        this.staged = new Map()
      }
      bind(project) { return { getSnapshot: () => project(), subscribe: () => () => {} } }
      field(field) {
        const spec = this.specs.get(field)
        const staged = this.staged.get(field)
        const base = spec.format(this.scopeValue(field))
        if (staged === undefined) return { text: base, overridden: false, invalid: false }
        const write = staged.clear ? { kind: 'clear' } : spec.parse(staged.text)
        return { text: staged.text, overridden: write?.kind === 'set', invalid: write === undefined }
      }
      scopeValue(field) { return this.__value?.[field] }
      shell() {
        const fields = [...this.specs.keys()].map(field => this.field(field))
        return { available: true, writable: true, dirty: this.staged.size > 0, invalid: fields.some(f => f.invalid), saving: false, failed: false }
      }
      actions() {
        return {
          edit: (field, text) => { this.staged.set(field, { text, clear: false }) },
          resetField: field => { this.staged.set(field, { text: '', clear: true }) },
          save: () => {
            const planned = [...this.staged].map(([field, staged]) => [field, staged.clear ? { kind: 'clear' } : this.specs.get(field).parse(staged.text)])
            if (planned.some(([, write]) => write === undefined)) return undefined
            const ops = planned.map(([field, write]) => write.kind === 'clear' ? { op: 'unset', path: [field] } : { op: 'set', path: [field], value: write.value })
            return this.scope.mutate(ops, this.scope.getSnapshot().revision)
          },
          discard: () => { this.staged.clear() },
        }
      }
      dispose() {}
    }
    const writes = []
    const otherScope = { value: {} }
    const sessionScope = { value: { prefix: 'ses_dsh_' } }
    const makeScope = holder => ({
      getSnapshot: () => ({ status: 'ready', value: holder.value, base: holder.value, user: {}, writable: true, revision: 3 }),
      subscribe: () => () => {},
      mutate: async (ops, revision) => { writes.push({ ops, revision }); return true },
    })
    const dicts = new Map()
    const slots = []
    const React = {
      createElement: (type, props, ...children) => ({ type, props, children }),
      useRef: () => ({ current: null }), useState: value => [value, () => {}], useSyncExternalStore: (_sub, get) => get(),
    }
    const primitives = {
      SettingsFormModel: FormModel,
      SettingsForm: 'SettingsForm', SettingsValueField: 'SettingsValueField',
      settingsTextField: field => ({ field, format: v => typeof v === 'string' ? v : '', parse: text => text.trim() === '' ? { kind: 'clear' } : { kind: 'set', value: text.trim() } }),
    }
    const mod = def.factory(id => id === 'react' ? React : primitives)
    const ctx = {
      effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {} },
      get(name) { return name === 'loader' ? undefined : {} },
      locale: {
        register(ns, langs) { for (const [lang, dict] of Object.entries(langs)) dicts.set(ns + ':' + lang, dict); return () => {} },
        bind: ns => key => dicts.get(ns + ':en')?.[key] ?? key,
      },
      slots: { inject: (_name, fn) => fn(), register: (opts, Component) => { slots.push({ opts, Component }); return () => {} } },
      configForms: {
        get: ns => ns === 'dsh-multimodal' ? makeScope(otherScope) : makeScope(sessionScope),
        whileServed: (_ns, mount) => mount(),
      },
    }
    mod.apply(ctx)
    const row = slots.find(s => s.opts.name === 'plugins.row.config' && s.opts.key === 'dsh-multimodal-support#dsh-opencode-session-header')
    assert.ok(row, 'session header row registered')
    const face = row.opts.inject()
    assert.ok(scopes.length >= 2, 'form models constructed')
    return { dicts, writes, face, row }
  })
}

test('client blocks invalid rule lines while staging and saves valid multi-line rules as an array', async () => {
  const { dicts, writes, face, row } = await loadClient()
  for (const lang of ['en', 'zh']) {
    const dict = dicts.get('settings.dshOpencodeSessionHeaderUi:' + lang)
    assert.ok(dict, lang + ' dictionary registered')
    for (const key of ['rules', 'rulesHint', 'rulesPlaceholder', 'invalidRules', 'legacyGroup']) assert.equal(typeof dict[key], 'string', lang + ' ' + key)
    assert.match(dict.rulesHint, /providers=.*header=.*value=/s)
  }
  for (const bad of ['header=x-a', 'header=x-a;value=v;protocols=grpc', 'header=x-a;value={secret}', 'header=x-a;value=v;protcol=x', 'bad header=x;value=v', 'header=x;value=v;header=y']) {
    face.edit('rules', bad)
    let snapshot = face.hooks.formStore.getSnapshot()
    assert.equal(snapshot.fields.rules.invalid, true, 'invalid rule: ' + bad)
    assert.equal(snapshot.invalid, true)
    face.edit('rules', 'header=x-b;value=v')
  }
  // The last draft is a valid rule after an invalid one; clear the invalid draft so the save can proceed.
  face.edit('rules', 'header=x-a')
  assert.equal(face.hooks.formStore.getSnapshot().invalid, true)
  await face.save()
  assert.equal(writes.length, 0, 'invalid drafts never reach mutate')
  face.discard()
  const lines = [
    'providers=opencode-go,opencode-go-responses;host=opencode.ai;protocols=openai-chat;header=x-opencode-session;value={prefix}{sessionId}',
    'provider=kimi-coding;protocol=openai-completions;header=x-kimi;value={prefix}{provider}-{model}-{sessionId}',
    'header=x-any;value=static',
  ]
  face.edit('rules', lines.join('\n'))
  const snapshot = face.hooks.formStore.getSnapshot()
  assert.equal(snapshot.fields.rules.invalid, false)
  assert.equal(snapshot.fields.rules.text, lines.join('\n'))
  await face.save()
  // Draft objects come from the vm realm, so compare their serialized shape.
  assert.equal(JSON.stringify(writes), JSON.stringify([{ ops: [{ op: 'set', path: ['rules'], value: lines }], revision: 3 }]))
  const tree = row.Component({ view: 'page', t: key => dicts.get('settings.dshOpencodeSessionHeaderUi:en')[key] ?? key, useFormStore: selector => selector(face.hooks.formStore.getSnapshot()), ...face })
  assert.equal(tree.type, 'SettingsForm')
})
