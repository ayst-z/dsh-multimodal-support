// Response readers for raw-PCM CosyVoice and Doubao V3 SSE streams.
import { AUDIO_LIMIT, MIB } from './constants.js';
import { mediaResult, oversizedResponse, readBytes } from './files.js';
import { submissionError } from './errors.js';

export async function cosyVoiceOutput(response, options = {}) {
  const mime = response.headers?.get?.('content-type')?.split(';')[0].trim().toLowerCase();
  if (mime && mime !== 'application/octet-stream' && mime !== 'audio/pcm') {
    await response.body?.cancel?.().catch(() => {});
    throw new Error('CosyVoice did not return raw PCM audio.');
  }
  const pcm = await readBytes(response, AUDIO_LIMIT);
  if (!pcm.length || pcm.length % 2) throw new Error('CosyVoice returned invalid 16-bit PCM audio.');
  const headerSize = 44;
  if (pcm.length + headerSize > AUDIO_LIMIT) throw oversizedResponse(AUDIO_LIMIT);
  const sampleRate = Number(options.sampleRate) || 22050;
  const wav = Buffer.alloc(headerSize + pcm.length);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(pcm.length, 40);
  pcm.copy(wav, headerSize);
  return mediaResult(wav, 'wav');
}

export async function doubaoStreamOutput(response, options = {}, signal) {
  const chunks = [];
  let completed = false;
  let size = 0;
  const bytes = await readBytes(response, 4 * Math.ceil(AUDIO_LIMIT / 3) + MIB);
  for (const line of bytes.toString('utf8').split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    let frame;
    try { frame = JSON.parse(line.slice(5).trim()); } catch { continue; }
    const code = Number(frame?.code);
    if (code === 20000000) { completed = true; break; }
    if (code !== 0) {
      throw submissionError(`Doubao speech failed (code ${Number.isFinite(code) ? code : 'unknown'})`, Number.isFinite(code));
    }
    if (typeof frame.data !== 'string' || !frame.data) continue;
    const audio = Buffer.from(frame.data, 'base64');
    size += audio.length;
    if (size > AUDIO_LIMIT) throw new Error('Doubao speech exceeds the audio size limit');
    chunks.push(audio);
  }
  signal?.throwIfAborted?.();
  if (!completed) throw new Error('Doubao speech stream ended before completion');
  return mediaResult(Buffer.concat(chunks, size), options.format === 'ogg_opus' ? 'ogg' : (options.format || 'mp3'));
}
