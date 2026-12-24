// Tests for the Xiaomi MiMo TTS adapter (mimo-tts). Network is always stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMedia } from '../providers/media.js';
import { MEDIA_PRESETS, mediaAudioType, mediaGeneratorId, mediaOptionSpec } from '../providers/media-presets.js';
import { GENERATOR_META } from '../providers/media/registry.js';
import { GENERATE_PATHS } from '../providers/media/constants.js';
import { GENERATORS, MIMO_TTS_INSTRUCTIONS } from '../providers/media/generators.js';
import { mediaPromptProfile } from '../prompts/media-profiles.js';
import { buildEngineProvider } from '../host/v2-schema.js';
import { mediaModelDetail, mergeCallOptions } from '../host/media-state.js';

const API_KEY = 'test-mimo-secret-key';
const ENDPOINT = 'https://api.xiaomimimo.com/v1/chat/completions';
const VOICES = ['冰糖', '茉莉', '苏打', '白桦', 'Mia', 'Chloe', 'Milo', 'Dean'];

function wavBytes(tag = 1) {
  const buf = Buffer.alloc(48);
  buf.write('RIFF', 0, 'latin1');
  buf.writeUInt32LE(40, 4);
  buf.write('WAVE', 8, 'latin1');
  buf.write('fmt ', 12, 'latin1');
  buf.fill(tag, 44);
  return buf;
}
const MP3_BYTES = Buffer.concat([Buffer.from('ID3\x04\x00', 'latin1'), Buffer.from('fake-mp3-payload')]);
const M4A_BYTES = (() => { const b = Buffer.alloc(24); b.write('ftyp', 4, 'latin1'); b.write('M4A ', 8, 'latin1'); return b; })();

function jsonReply(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
}
function audioReply(bytes) {
  return jsonReply({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', audio: { data: bytes.toString('base64') } } }] });
}
function makeFetch(handler) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const call = { url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body };
    try { call.json = call.body ? JSON.parse(call.body) : undefined; } catch { call.json = undefined; }
    calls.push(call);
    return handler(call);
  };
  return { fetch, calls };
}
const headersOf = (call) => Object.fromEntries(Object.entries(call.headers).map(([k, v]) => [k.toLowerCase(), v]));

test('mimo-tts preset, generator and option specs are registered consistently', () => {
  const preset = MEDIA_PRESETS['mimo-tts'];
  assert.ok(preset);
  assert.equal(preset.kind, 'audio');
  assert.equal(preset.baseUrl, 'https://api.xiaomimimo.com/v1');
  assert.equal(preset.defaultAuth.mode, 'bearer');
  assert.deepEqual(preset.models, ['mimo-v2.5-tts', 'mimo-v2.5-tts-voiceclone', 'mimo-v2.5-tts-voicedesign']);
  assert.equal(preset.defaultAudioType, 'speech');
  assert.equal(mediaAudioType(preset, 'mimo-v2.5-tts-voicedesign'), 'speech');
  assert.equal(mediaGeneratorId('mimo-tts', 'speech'), 'mimo-tts');
  assert.equal(mediaGeneratorId(preset, 'speech'), 'mimo-tts');
  assert.equal(GENERATE_PATHS['mimo-tts'], '/chat/completions');
  assert.equal(GENERATOR_META['mimo-tts'].kind, 'audio');
  assert.equal(typeof GENERATORS['mimo-tts'], 'function');
  assert.deepEqual(Object.keys(mediaOptionSpec(preset, 'mimo-v2.5-tts', 'speech')).sort(), ['format', 'instruction', 'style', 'voice']);
  assert.deepEqual(Object.keys(mediaOptionSpec(preset, 'mimo-v2.5-tts-voiceclone', 'speech')), ['format']);
  assert.deepEqual(Object.keys(mediaOptionSpec(preset, 'mimo-v2.5-tts-voicedesign', 'speech')).sort(), ['format', 'voiceDesign']);
  assert.deepEqual(mediaOptionSpec(preset, 'mimo-v2.5-tts', 'speech').voice.choices, VOICES);
});

test('mimo-tts prompt profiles guide each mode and options', () => {
  const normal = mediaPromptProfile('mimo-tts', 'audio', 'mimo-v2.5-tts', 'speech', {}, true);
  assert.match(normal, /options\.style="sing"/);
  assert.match(normal, /冰糖、茉莉/);
  const clone = mediaPromptProfile('mimo-tts', 'audio', 'mimo-v2.5-tts-voiceclone', 'speech', {}, true);
  assert.match(clone, /audio_edit/);
  assert.match(clone, /audios/);
  const design = mediaPromptProfile('mimo-tts', 'audio', 'mimo-v2.5-tts-voicedesign', 'speech', {}, true);
  assert.match(design, /options\.voiceDesign/);
});

test('normal mode posts default style instruction and built-in voice, decodes wav base64', async () => {
  const wav = wavBytes(7);
  const { fetch, calls } = makeFetch(() => audioReply(wav));
  const out = await generateMedia({ providerId: 'mimo-tts', model: 'mimo-v2.5-tts', prompt: '你好，世界', apiKey: API_KEY }, { fetch });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ENDPOINT);
  assert.equal(calls[0].method, 'POST');
  assert.equal(headersOf(calls[0]).authorization, 'Bearer ' + API_KEY);
  assert.deepEqual(calls[0].json, {
    model: 'mimo-v2.5-tts',
    messages: [{ role: 'user', content: MIMO_TTS_INSTRUCTIONS.normal }, { role: 'assistant', content: '你好，世界' }],
    audio: { format: 'wav', voice: '冰糖' },
  });
  assert.deepEqual(out.bytes, wav);
  assert.equal(out.extension, 'wav');
  assert.equal(out.contentType, 'audio/wav');
});

test('normal mode honors custom instruction, voice, mp3 format and custom baseUrl', async () => {
  const mp3 = MP3_BYTES;
  const { fetch, calls } = makeFetch(() => audioReply(mp3));
  const out = await generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts', baseUrl: 'https://proxy.example.com/mimo/v1/',
    prompt: '慢一点说', apiKey: API_KEY, options: { voice: 'Chloe', format: 'mp3', instruction: '语速缓慢，温柔' },
  }, { fetch });
  assert.equal(calls[0].url, 'https://proxy.example.com/mimo/v1/chat/completions');
  assert.deepEqual(calls[0].json.messages, [{ role: 'user', content: '语速缓慢，温柔' }, { role: 'assistant', content: '慢一点说' }]);
  assert.deepEqual(calls[0].json.audio, { format: 'mp3', voice: 'Chloe' });
  assert.equal(out.extension, 'mp3');
  assert.deepEqual(out.bytes, mp3);
});

test('sing mode uses exact SING_INSTRUCTION and preserves multiline lyrics', async () => {
  const { fetch, calls } = makeFetch(() => audioReply(wavBytes()));
  const lyrics = '祝你生日快乐\n祝你生日快乐\nHappy birthday to you';
  await generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts', prompt: lyrics, apiKey: API_KEY,
    options: { style: 'sing', voice: '茉莉' },
  }, { fetch });
  assert.equal(calls[0].json.model, 'mimo-v2.5-tts');
  assert.deepEqual(calls[0].json.messages, [{ role: 'user', content: MIMO_TTS_INSTRUCTIONS.sing }, { role: 'assistant', content: lyrics }]);
  assert.deepEqual(calls[0].json.audio, { format: 'wav', voice: '茉莉' });
});

test('design mode puts options.voiceDesign in user message and omits voice', async () => {
  const { fetch, calls } = makeFetch(() => audioReply(wavBytes()));
  await generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts-voicedesign', prompt: '这是第一句台词。', apiKey: API_KEY,
    options: { voiceDesign: '中年男性，低沉磁性，纪录片旁白', format: 'mp3' },
  }, { fetch });
  assert.equal(calls[0].json.model, 'mimo-v2.5-tts-voicedesign');
  assert.deepEqual(calls[0].json.messages, [
    { role: 'user', content: '中年男性，低沉磁性，纪录片旁白' },
    { role: 'assistant', content: '这是第一句台词。' },
  ]);
  assert.deepEqual(calls[0].json.audio, { format: 'mp3' });
  assert.equal('voice' in calls[0].json.audio, false);
  await assert.rejects(generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts-voicedesign', prompt: '台词', apiKey: API_KEY, options: { voiceDesign: '  ' },
  }, { fetch }), /voiceDesign/);
});

test('clone mode downloads HTTP(S) reference audio and encodes data URI without leaking API key', async () => {
  const refWav = wavBytes(99);
  const { fetch, calls } = makeFetch((call) => {
    if (call.method === 'GET') return new Response(refWav, { status: 200, headers: { 'content-type': 'audio/wav' } });
    return audioReply(wavBytes(5));
  });
  await generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts-voiceclone', prompt: '像我说话一样', apiKey: API_KEY,
    options: { format: 'mp3' }, audios: ['https://cdn.example.com/voice/ref'],
  }, { fetch });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].method, 'GET');
  assert.equal(headersOf(calls[0]).authorization, undefined);
  const body = calls[1].json;
  assert.equal(body.model, 'mimo-v2.5-tts-voiceclone');
  assert.deepEqual(body.messages, [{ role: 'user', content: '' }, { role: 'assistant', content: '像我说话一样' }]);
  assert.equal(body.audio.format, 'mp3');
  assert.ok(body.audio.voice.startsWith('data:audio/wav;base64,'));
  assert.deepEqual(Buffer.from(body.audio.voice.split(',')[1], 'base64'), refWav);
});

test('clone mode accepts MP3 URL and direct data URI reference', async () => {
  const { fetch, calls } = makeFetch((call) => {
    if (call.method === 'GET') return new Response(MP3_BYTES, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    return audioReply(wavBytes());
  });
  await generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts-voiceclone', prompt: '第一句', apiKey: API_KEY,
    audios: ['https://cdn.example.com/ref.mp3'],
  }, { fetch });
  assert.ok(calls[1].json.audio.voice.startsWith('data:audio/mpeg;base64,'));
  const dataUri = 'data:audio/mpeg;base64,' + MP3_BYTES.toString('base64');
  await generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts-voiceclone', prompt: '第二句', apiKey: API_KEY, audios: [dataUri],
  }, { fetch });
  assert.equal(calls[2].json.audio.voice, dataUri);
});

test('clone boundaries: missing/too many/non-wav-mp3 reference and wrong model reference are clear errors', async () => {
  const { fetch, calls } = makeFetch((call) => {
    if (call.method === 'GET') return new Response(M4A_BYTES, { status: 200, headers: { 'content-type': 'audio/mp4' } });
    return audioReply(wavBytes());
  });
  await assert.rejects(generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts-voiceclone', prompt: '话', apiKey: API_KEY, audios: [],
  }, { fetch }), /需要 1 段参考音频/);
  await assert.rejects(generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts-voiceclone', prompt: '话', apiKey: API_KEY,
    audios: ['https://a.example.com/1.wav', 'https://a.example.com/2.wav'],
  }, { fetch }), /参考音频/);
  await assert.rejects(generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts-voiceclone', prompt: '话', apiKey: API_KEY,
    audios: ['https://cdn.example.com/ref.m4a'],
  }, { fetch }), /仅支持 WAV 或 MP3/);
  await assert.rejects(generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts', prompt: '话', apiKey: API_KEY,
    audios: ['https://cdn.example.com/ref.wav'],
  }, { fetch }), /不使用参考音频/);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
});

test('option validation rejects unknown voice, style and format choices', async () => {
  const { fetch } = makeFetch(() => audioReply(wavBytes()));
  await assert.rejects(generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts', prompt: 'x', apiKey: API_KEY, options: { voice: '未知音色' },
  }, { fetch }), /Invalid media option: voice/);
  await assert.rejects(generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts', prompt: 'x', apiKey: API_KEY, options: { style: 'rap' },
  }, { fetch }), /Invalid media option: style/);
  await assert.rejects(generateMedia({
    providerId: 'mimo-tts', model: 'mimo-v2.5-tts', prompt: 'x', apiKey: API_KEY, options: { format: 'flac' },
  }, { fetch }), /Invalid media option: format/);
});

test('HTTP errors, API error payloads and missing audio fields produce readable errors without leaking key', async () => {
  const key = 'sk-leak-canary-123';
  const r1 = makeFetch(() => jsonReply({ error: { message: 'Unauthorized token ' + key } }, 401));
  await assert.rejects(generateMedia({ providerId: 'mimo-tts', model: 'mimo-v2.5-tts', prompt: 'x', apiKey: key }, { fetch: r1.fetch }),
    (err) => { assert.equal(err.status, 401); assert.ok(!err.message.includes(key)); return true; });
  const r2 = makeFetch(() => audioReply(Buffer.alloc(0)).status === 200 ? jsonReply({ choices: [{ message: { audio: {} } }] }) : null);
  await assert.rejects(generateMedia({ providerId: 'mimo-tts', model: 'mimo-v2.5-tts', prompt: 'x', apiKey: API_KEY }, { fetch: r2.fetch }),
    /choices\[0\]\.message\.audio\.data/);
  const r3 = makeFetch(() => jsonReply({ error: { message: 'sensitive prompt rejected' } }));
  await assert.rejects(generateMedia({ providerId: 'mimo-tts', model: 'mimo-v2.5-tts', prompt: 'x', apiKey: API_KEY }, { fetch: r3.fetch }),
    /sensitive prompt rejected/);
});

test('v2 model entries with null options expose Auto params through mediaModelDetail and mergeCallOptions', () => {
  const autoOptions = {
    'mimo-v2.5-tts': { voice: null, format: null, style: null, instruction: null },
    'mimo-v2.5-tts-voiceclone': { format: null },
    'mimo-v2.5-tts-voicedesign': { voiceDesign: null, format: null },
  };
  const providerV2 = {
    id: 'mimo-tts', name: '小米 MiMo TTS', adapter: 'mimo-tts', protocol: 'mimo-tts',
    baseUrl: 'https://api.xiaomimimo.com/v1', defaultHeaders: [], options: {},
    models: Object.keys(autoOptions).map(id => ({
      id, model: id, name: id, kind: 'audio', adapter: 'mimo-tts', baseUrl: 'https://api.xiaomimimo.com/v1',
      headers: [], options: autoOptions[id], customFormat: false, promptOptimization: true, promptPresetId: '',
    })),
  };
  const engineProvider = buildEngineProvider(providerV2, 'audio', 'mimo-v2.5-tts');
  const expectedAutoKeys = {
    'mimo-v2.5-tts': ['format', 'instruction', 'style', 'voice'],
    'mimo-v2.5-tts-voiceclone': ['format'],
    'mimo-v2.5-tts-voicedesign': ['format', 'voiceDesign'],
  };
  for (const model of Object.keys(autoOptions)) {
    const detail = mediaModelDetail({ kind: 'audio', provider: engineProvider, preset: MEDIA_PRESETS['mimo-tts'] }, model, {});
    assert.deepEqual(Object.keys(detail.payload.options).sort(), expectedAutoKeys[model]);
    assert.match(detail.payload.promptGuide, /MiMo/);
  }
  const normalDetail = mediaModelDetail({ kind: 'audio', provider: engineProvider, preset: MEDIA_PRESETS['mimo-tts'] }, 'mimo-v2.5-tts', {});
  assert.deepEqual(mergeCallOptions(normalDetail, { style: 'sing' }), { style: 'sing' });
  assert.throws(() => mergeCallOptions(normalDetail, { unknownOpt: 1 }), /Unsupported option/);
});
