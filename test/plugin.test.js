import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { createLocalMediaReader, transformChatBody } from '../media.js'
import { formatSessionHeaderValue } from '../session.js'

test('patch manifest declares both modules enabled by default with expected ids', async () => {
  const text = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(text, /id: multimodal\s*\n\s*name: 'dsh-multimodal-support'/)
  assert.match(text, /id: opencode-session-header\s*\n\s*name: 'dsh-multimodal-support'/)
  assert.doesNotMatch(text, /disabled:\s*true/)
})

test('host multimodal mode registers fetch bridge and valid output-contract tools', async () => {
  const previous = globalThis.fetch
  const original = async () => new Response('ok')
  globalThis.fetch = original
  const tools = new Map()
  const disposers = []
  const ctx = {
    logger: { info() {}, warn() {} },
    on() {},
    get() { return undefined },
    effect(fn) { const d = fn(); disposers.push(d); return d },
    tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } },
  }
  try {
    apply(ctx, { mode: 'multimodal' })
    assert.notEqual(globalThis.fetch, original)
    assert.deepEqual([...tools.keys()].sort(), ['listen_audio', 'view_video'])
    for (const def of tools.values()) {
      assert.equal(def.output.schema.type, 'string')
      assert.deepEqual(def.output.render({}, 'ok'), [{ type: 'text', text: 'ok' }])
    }
    const dir = await mkdtemp(join(tmpdir(), 'mm-support-plugin-'))
    const vp = join(dir, 'sample.mp4')
    await writeFile(vp, Buffer.from('ftypisom-sample'))
    const exec = { agent: { session: {}, model: { current: () => ({ provider: 'kimi-coding', model: 'k3.2-flash' }) } } }
    const out = await tools.get('view_video').execute({ path: vp }, exec)
    const content = tools.get('view_video').output.render({ path: vp }, out)
    const body = { model: 'k3.2-flash', messages: [{ role: 'tool', content }] }
    const r = await transformChatBody(body, async () => { throw new Error('unused') }, { readLocalMedia: createLocalMediaReader(), cwd: dir })
    assert.equal(r.mediaCount, 1)
    assert.equal(body.messages[0].content.at(-1).type, 'video_url')
    await assert.rejects(tools.get('listen_audio').execute({ path: 'a.mp3' }, exec), /not an audio-capable/)
  } finally {
    for (const d of disposers.reverse()) if (typeof d === 'function') d()
    assert.equal(globalThis.fetch, original)
    assert.equal(tools.size, 0)
    globalThis.fetch = previous
  }
})

test('session header mode sets per-conversation header only for matching routes with sessionId', () => {
  let handler
  const ctx = { on(ev, fn) { if (ev === 'llm-pi-ai/request-headers') handler = fn }, effect() {} }
  apply(ctx, { mode: 'opencode-session' })
  const next = () => 'done'
  const h1 = new Headers({ 'x-opencode-session': 'static' })
  assert.equal(handler({ provider: 'opencode-go', baseURL: 'https://opencode.ai/inference/go/openai/v1', sessionId: 'session-123' }, h1, next), 'done')
  assert.equal(h1.get('x-opencode-session'), 'ses_dsh_123')
  const h2 = new Headers({ 'x-opencode-session': 'static' })
  handler({ provider: 'kimi-coding', baseURL: 'https://api.kimi.com/coding/v1', sessionId: 'session-456' }, h2, next)
  assert.equal(h2.get('x-opencode-session'), 'static')
  const h3 = new Headers({ 'x-opencode-session': 'static' })
  handler({ provider: 'opencode-go', baseURL: 'https://opencode.ai/inference/go/openai/v1' }, h3, next)
  assert.equal(h3.get('x-opencode-session'), 'static')
  assert.equal(formatSessionHeaderValue('ses_dsh_', 'session-a.b'), 'ses_dsh_a_b')
})
