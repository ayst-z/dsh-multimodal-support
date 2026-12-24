import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { applyGeneration } from '../host/generation.js'
import { GENERATION_INVOCATION_SKILL } from '../prompts/profiles.js'

async function makeHost({ skills, viaInject = false } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'mm-gen-skill-'))
  const moHome = path.join(root, 'mo-home')
  await mkdir(path.join(moHome, 'mo-image'), { recursive: true })
  await mkdir(path.join(moHome, 'mo-anything'), { recursive: true })
  await writeFile(path.join(moHome, 'mo-image', 'config.json'), JSON.stringify({
    version: 1,
    providers: [{ id: 'minimax-cn', name: 'MiniMax CN', baseUrl: 'https://api.minimax.cn/v1', apiKeyEnv: 'FAKE_IMG_KEY_ENV', adapter: 'openai-images', protocol: 'openai-images', models: ['MiniMax-H3-Image'] }],
    active: { providerId: 'minimax-cn', model: 'MiniMax-H3-Image' },
    defaults: { quality: 'high', auto: true, width: 1024, height: 1024, promptOptimization: true, outputLimit: true, proactiveRead: false, promptPresets: { image: [], audio: [], video: [] } },
  }))
  await writeFile(path.join(moHome, 'mo-anything', 'config.json'), JSON.stringify({
    version: 1,
    audio: { providers: [{ id: 'minimax-speech', protocol: 'minimax-speech', baseUrl: 'https://api.minimax.cn/v1', models: ['speech-2.8-hd'], options: {}, keyRef: 'k1' }], active: { providerId: 'minimax-speech', model: 'speech-2.8-hd' } },
    video: { providers: [{ id: 'minimax-video', protocol: 'minimax-video', baseUrl: 'https://api.minimax.cn', models: ['MiniMax-H3'], options: {}, keyRef: 'k2' }], active: { providerId: 'minimax-video', model: 'MiniMax-H3' } },
  }))
  const tools = new Map()
  const ctx = {
    logger: { info() {}, warn() {} },
    tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    effect(fn) { const d = fn(); return () => { try { d?.() } catch {} } },
    get(name) {
      if (name === 'credentials') return { async resolve() { return { value: 'key' } } }
      if (name === 'skills') return skills
      return undefined
    },
    systemPrompt: { section() { return () => {} }, variable() { return () => {} } },
  }
  if (skills) ctx.skills = skills
  if (viaInject) ctx.inject = (names, cb) => { if (names.includes('skills')) cb(ctx) }
  const gen = applyGeneration(ctx, {
    directory: path.join(root, 'own'),
    moDirectory: moHome,
    executeImageApi: async () => ({ bytes: Buffer.from('x'), contentType: 'image/png' }),
    generateMedia: async () => ({ bytes: Buffer.from('x'), extension: 'mp3' }),
  })
  await gen.store.read()
  return { gen, tools }
}

test('registers the bundled media-generation runtime skill and releases it on dispose', async () => {
  const registered = []
  let disposed = 0
  const skills = { register(skill) { registered.push(skill); return () => { disposed++ } } }
  const { gen, tools } = await makeHost({ skills })
  assert.equal(registered.length, 1)
  const skill = registered[0]
  assert.equal(skill.name, 'media-generation')
  assert.match(skill.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'kebab-case skill name')
  assert.equal(skill.source, 'bundled')
  assert.equal(skill.provider, 'dsh-multimodal-support')
  assert.equal(skill.description, GENERATION_INVOCATION_SKILL.description)
  assert.equal(skill.whenToUse, GENERATION_INVOCATION_SKILL.whenToUse)
  assert.equal(skill.content, GENERATION_INVOCATION_SKILL.content)
  assert.ok(skill.description.includes('生成'), 'routing description names generation')
  for (const tool of ['image_generate', 'image_edit', 'audio_generate', 'audio_edit', 'video_generate', 'video_edit']) {
    assert.ok(skill.description.includes(tool) || skill.content.includes(tool), 'skill mentions ' + tool)
  }
  for (const phrase of ['申请生成流程', 'needs_questions', 'rules.questions', 'preferences', 'ask_user_question', 'tasks', 'output_count', '多级确认卡', '允许执行', 'job_kill', 'mimo-tts', 'mimo-v2.5-tts-voiceclone', 'mimo-v2.5-tts-voicedesign', '免确认', 'docs/README.zh.md', 'docs/DETAIL.md', '每次工具调用都是一次独立申请', '用量只记实际成功生成的任务']) {
    assert.ok(skill.content.includes(phrase), 'skill content covers: ' + phrase)
  }
  assert.ok(skill.content.length < 4500, 'skill stays a concise invocation-rules guide: ' + skill.content.length)
  assert.ok(skill.content.split('\n').length < 60, 'skill stays short')
  assert.ok(!skill.content.includes('## 5. 各工具参数详解'), 'detailed usage lives in the docs, not the skill')
  for (const heading of ['## 工具（8 个）', '## 申请生成流程（按顺序）', '## 多张图片与多任务同时提交', '## 免费模型', '## 详细用法在哪里']) {
    assert.ok(skill.content.includes(heading), 'skill section present: ' + heading)
  }
  assert.ok(!skill.content.includes('vocallback'), 'model id typo guard')
  assert.equal(tools.size, 8, 'generation host still registers its tools')
  gen.dispose()
  assert.equal(disposed, 1, 'dispose unregisters the runtime skill')
})

test('skill registration also works through the optional ctx.inject service channel', async () => {
  const registered = []
  const skills = { register(skill) { registered.push(skill); return () => {} } }
  const { gen, tools } = await makeHost({ skills, viaInject: true })
  assert.equal(registered.length, 1)
  assert.equal(registered[0].name, 'media-generation')
  assert.equal(tools.size, 8)
  gen.dispose()
})

test('hosts without the skill service or with a failing registry still mount the generation tools', async () => {
  const plain = await makeHost({})
  assert.equal(plain.tools.size, 8)
  plain.gen.dispose()

  const failing = { register() { throw new Error('skills registry unavailable') } }
  const broken = await makeHost({ skills: failing })
  assert.equal(broken.tools.size, 8)
  broken.gen.dispose()
})
