import assert from 'node:assert/strict'
import test from 'node:test'
import { probeMediaDurationSeconds } from '../duration.js'

function makeMp4(seconds, timescale = 1000, version = 0) {
  const payloadSize = version === 1 ? 32 : 20
  const mvhd = Buffer.alloc(8 + payloadSize)
  mvhd.writeUInt32BE(mvhd.length, 0); mvhd.write('mvhd', 4, 'ascii')
  mvhd[8] = version
  if (version === 1) { mvhd.writeUInt32BE(timescale, 8 + 20); mvhd.writeBigUInt64BE(BigInt(Math.round(seconds * timescale)), 8 + 24) }
  else { mvhd.writeUInt32BE(timescale, 8 + 12); mvhd.writeUInt32BE(Math.round(seconds * timescale), 8 + 16) }
  const moov = Buffer.alloc(8 + mvhd.length)
  moov.writeUInt32BE(moov.length, 0); moov.write('moov', 4, 'ascii')
  mvhd.copy(moov, 8)
  return moov
}

function makeWav(seconds) {
  const byteRate = 44100 * 2 * 2
  const dataBytes = Math.floor(byteRate * seconds)
  const b = Buffer.alloc(44 + dataBytes)
  b.write('RIFF', 0); b.writeUInt32LE(36 + dataBytes, 4); b.write('WAVE', 8)
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22)
  b.writeUInt32LE(44100, 24); b.writeUInt32LE(byteRate, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34)
  b.write('data', 36); b.writeUInt32LE(dataBytes, 40)
  return b
}

function makeAvi(seconds) {
  const avih = Buffer.alloc(8 + 56)
  avih.write('avih', 0); avih.writeUInt32LE(56, 4); avih.writeUInt32LE(Math.round(seconds * 100000), 8); avih.writeUInt32LE(10, 24)
  const hdrlData = avih
  const hdrl = Buffer.alloc(12 + hdrlData.length)
  hdrl.write('LIST', 0); hdrl.writeUInt32LE(4 + hdrlData.length, 4); hdrl.write('hdrl', 8); hdrlData.copy(hdrl, 12)
  const out = Buffer.alloc(12 + hdrl.length)
  out.write('RIFF', 0); out.writeUInt32LE(4 + hdrl.length, 4); out.write('AVI ', 8); hdrl.copy(out, 12)
  return out
}

function makeMp3(frames) {
  // MPEG1 Layer III, 128 kbps, 44100 Hz: length = floor(144*128000/44100) = 417
  const len = Math.floor(144 * 128000 / 44100)
  const b = Buffer.alloc(len * frames)
  for (let i = 0; i < frames; i++) {
    const o = i * len
    b[o] = 0xff; b[o + 1] = 0xfb; b[o + 2] = 0x90; b[o + 3] = 0
  }
  return b
}

function makeAdts(frames) {
  const len = 200
  const b = Buffer.alloc(len * frames)
  for (let i = 0; i < frames; i++) {
    const o = i * len
    b[o] = 0xff; b[o + 1] = 0xf1; b[o + 2] = 0x50 // srIndex 4 = 44100
    b[o + 3] = (len >> 11) & 3; b[o + 4] = (len >> 3) & 0xff; b[o + 5] = ((len & 7) << 5) & 0xe0; b[o + 6] = 0
  }
  return b
}

test('duration probes compute expected seconds for all supported containers', () => {
  assert.equal(probeMediaDurationSeconds(makeMp4(5), { kind: 'video', format: 'mp4' }), 5)
  assert.equal(probeMediaDurationSeconds(makeMp4(70, 1000, 1), { kind: 'video', format: 'mp4' }), 70)
  assert.ok(Math.abs(probeMediaDurationSeconds(makeWav(12.5), { kind: 'audio', format: 'wav' }) - 12.5) < 1e-6)
  assert.ok(Math.abs(probeMediaDurationSeconds(makeAvi(7.5), { kind: 'video', format: 'avi' }) - 7.5) < 1e-6)
  const mp3 = probeMediaDurationSeconds(makeMp3(50), { kind: 'audio', format: 'mp3' })
  assert.ok(mp3 > 1.2 && mp3 < 1.4, 'mp3 ~1.3s, got ' + mp3)
  const aac = probeMediaDurationSeconds(makeAdts(40), { kind: 'audio', format: 'aac' })
  assert.ok(Math.abs(aac - (40 * 1024 / 44100)) < 1e-6, 'aac exact, got ' + aac)
  assert.equal(probeMediaDurationSeconds(Buffer.from('garbage'), { kind: 'video', format: 'mp4' }), undefined)
})