/** Pure-JS container duration probe (seconds) for MP4/MOV/M4A, AVI, WAV, MP3, AAC ADTS. */

function boxHeader(data, offset, end) {
  if (offset + 8 > end) return null
  let size = data.readUInt32BE(offset)
  const type = data.toString('ascii', offset + 4, offset + 8)
  let header = 8
  if (size === 1) {
    if (offset + 16 > end) return null
    const big = data.readBigUInt64BE(offset + 8)
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) return null
    size = Number(big)
    header = 16
  } else if (size === 0) {
    size = end - offset
  }
  if (size < header || offset + size > end) return null
  return { type, start: offset, payload: offset + header, end: offset + size }
}

function findChildBox(data, start, end, wanted) {
  let cursor = start
  while (cursor + 8 <= end) {
    const box = boxHeader(data, cursor, end)
    if (!box) return null
    if (box.type === wanted) return box
    cursor = box.end
  }
  return null
}

function mp4Duration(data) {
  if (data.length < 12) return undefined
  const moov = findChildBox(data, 0, data.length, 'moov')
  if (!moov) return undefined
  const mvhd = findChildBox(data, moov.payload, moov.end, 'mvhd')
  if (!mvhd) return undefined
  const p = mvhd.payload
  if (p + 20 > mvhd.end) return undefined
  const version = data[p]
  let timescale, duration
  if (version === 1) {
    if (p + 32 > mvhd.end) return undefined
    timescale = data.readUInt32BE(p + 20)
    duration = Number(data.readBigUInt64BE(p + 24))
  } else {
    timescale = data.readUInt32BE(p + 12)
    duration = data.readUInt32BE(p + 16)
  }
  if (timescale <= 0 || !Number.isFinite(duration) || duration >= 0xFFFFFFFF) return undefined
  const seconds = duration / timescale
  return seconds > 0 ? seconds : 0
}

function wavDuration(data) {
  if (data.length < 12 || data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WAVE') return undefined
  let cursor = 12
  let byteRate, dataSize
  while (cursor + 8 <= data.length) {
    const id = data.toString('ascii', cursor, cursor + 4)
    const size = data.readUInt32LE(cursor + 4)
    if (id === 'fmt ' && cursor + 16 <= data.length) byteRate = data.readUInt32LE(cursor + 16)
    if (id === 'data') { dataSize = size; break }
    cursor += 8 + size + (size % 2)
  }
  if (!byteRate || byteRate <= 0 || dataSize === undefined || dataSize === 0xFFFFFFFF) return undefined
  return dataSize / byteRate
}

function aviDuration(data) {
  if (data.length < 12 || data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'AVI ') return undefined
  let cursor = 12
  const riffEnd = Math.min(data.length, 8 + data.readUInt32LE(4))
  while (cursor + 8 <= riffEnd) {
    const id = data.toString('ascii', cursor, cursor + 4)
    const size = data.readUInt32LE(cursor + 4)
    if (id === 'LIST' && data.toString('ascii', cursor + 8, cursor + 12) === 'hdrl') {
      let h = cursor + 12
      const hEnd = Math.min(riffEnd, cursor + 8 + size)
      while (h + 8 <= hEnd) {
        const hid = data.toString('ascii', h, h + 4)
        const hsize = data.readUInt32LE(h + 4)
        if (hid === 'avih' && h + 8 + 20 <= data.length) {
          const usPerFrame = data.readUInt32LE(h + 8)
          const totalFrames = data.readUInt32LE(h + 24)
          if (usPerFrame > 0 && totalFrames > 0) return (usPerFrame * totalFrames) / 1e6
          return undefined
        }
        h += 8 + hsize + (hsize % 2)
      }
    }
    cursor += 8 + size + (size % 2)
  }
  return undefined
}

function skipId3v2(data) {
  if (data.length >= 10 && data[0] === 0x49 && data[1] === 0x44 && data[2] === 0x33) {
    const size = ((data[6] & 0x7f) << 21) | ((data[7] & 0x7f) << 14) | ((data[8] & 0x7f) << 7) | (data[9] & 0x7f)
    return 10 + size + ((data[5] & 0x10) ? 10 : 0)
  }
  return 0
}

const V1_L3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const V2_L3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
const V1_L2_BITRATES = [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384]
const V2_L2_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
const L1_BITRATES = [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448]

function mp3Frame(data, offset) {
  if (offset + 4 > data.length || data[offset] !== 0xff || (data[offset + 1] & 0xe0) !== 0xe0) return null
  const versionBits = (data[offset + 1] >> 3) & 3
  const layerBits = (data[offset + 1] >> 1) & 3
  const brIndex = (data[offset + 2] >> 4) & 15
  const srIndex = (data[offset + 2] >> 2) & 3
  const padding = (data[offset + 2] >> 1) & 1
  if (versionBits === 1 || layerBits === 0 || brIndex === 0 || brIndex === 15 || srIndex === 3) return null
  const layer = 4 - layerBits // 1, 2, 3
  const mpeg1 = versionBits === 3
  const rates = mpeg1 ? [44100, 48000, 32000] : versionBits === 2 ? [22050, 24000, 16000] : [11025, 12000, 8000]
  const sampleRate = rates[srIndex]
  let kbps
  if (layer === 3) kbps = mpeg1 ? V1_L3_BITRATES[brIndex] : V2_L3_BITRATES[brIndex]
  else if (layer === 2) kbps = mpeg1 ? V1_L2_BITRATES[brIndex] : V2_L2_BITRATES[brIndex]
  else kbps = L1_BITRATES[brIndex]
  let frameLength, samplesPerFrame
  if (layer === 1) { frameLength = Math.floor((12 * kbps * 1000 / sampleRate + padding) * 4); samplesPerFrame = 384 }
  else if (layer === 3 && !mpeg1) { frameLength = Math.floor(72 * kbps * 1000 / sampleRate) + padding; samplesPerFrame = 576 }
  else { frameLength = Math.floor(144 * kbps * 1000 / sampleRate) + padding; samplesPerFrame = 1152 }
  if (frameLength <= 0) return null
  return { frameLength, seconds: samplesPerFrame / sampleRate }
}

function mp3Duration(data) {
  let start = skipId3v2(data)
  const limit = Math.min(data.length, start + 65536)
  for (let probe = start; probe < limit; probe++) {
    const first = mp3Frame(data, probe)
    if (!first) continue
    const second = mp3Frame(data, probe + first.frameLength)
    if (!second && probe + first.frameLength + 1 < data.length - 128) {
      if (probe + first.frameLength * 4 < data.length) continue
    }
    let cursor = probe
    let seconds = 0
    let frames = 0
    const endCap = data.length - (data.toString('ascii', Math.max(0, data.length - 128), data.length - 125) === 'TAG' ? 128 : 0)
    while (cursor + 4 <= endCap) {
      const f = mp3Frame(data, cursor)
      if (!f) break
      seconds += f.seconds
      frames++
      cursor += f.frameLength
    }
    if (frames > 0) return seconds
  }
  return undefined
}

function aacDuration(data) {
  let cursor = skipId3v2(data)
  const end = data.length
  while (cursor + 7 <= end) {
    if (data[cursor] !== 0xff || (data[cursor + 1] & 0xf6) !== 0xf0) { cursor++; continue }
    const srIndex = (data[cursor + 2] >> 2) & 15
    const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]
    const sampleRate = rates[srIndex]
    const frameLength = ((data[cursor + 3] & 3) << 11) | (data[cursor + 4] << 3) | ((data[cursor + 5] >> 5) & 7)
    if (!sampleRate || frameLength < 7) { cursor++; continue }
    let seconds = 0
    let frames = 0
    while (cursor + 7 <= end) {
      if (data[cursor] !== 0xff || (data[cursor + 1] & 0xf6) !== 0xf0) break
      const len = ((data[cursor + 3] & 3) << 11) | (data[cursor + 4] << 3) | ((data[cursor + 5] >> 5) & 7)
      if (len < 7) break
      const blocks = (data[cursor + 6] & 3) + 1
      seconds += (blocks * 1024) / sampleRate
      frames++
      cursor += len
    }
    if (frames > 0) return seconds
  }
  return undefined
}

export function probeMediaDurationSeconds(data, media) {
  try {
    if (!Buffer.isBuffer(data) || !media) return undefined
    if (media.format === 'mp4' || media.format === 'm4a' || media.format === 'mov') return mp4Duration(data)
    if (media.format === 'wav') return wavDuration(data)
    if (media.format === 'avi') return aviDuration(data)
    if (media.format === 'mp3') return mp3Duration(data)
    if (media.format === 'aac') return aacDuration(data)
    return undefined
  } catch {
    return undefined
  }
}
