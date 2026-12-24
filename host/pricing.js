import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export const PRICE_UNITS = {
  image: { zh: '张', en: 'image' },
  second: { zh: '秒', en: 'second' },
  '1k_chars': { zh: '千字符', en: '1k chars' },
  track: { zh: '首', en: 'track' },
  call: { zh: '次', en: 'call' },
}

const AUTO_MODEL_ZH = '未配置价目表：当前模型为 Auto，无法匹配单价；请前往「设置 → 生成 → 设置 → 价目表」填写该模型单价，或向供应商获取官方价格。'
const AUTO_MODEL_EN = 'No price list configured: the model is Auto, so no unit price matches. Open Settings → Generation → Settings → Price list to add a unit price, or get the official price from the provider.'
const NO_PRICE_ZH = '未配置价目表：请前往「设置 → 生成 → 设置 → 价目表」填写该模型单价，或向供应商获取官方价格。'
const NO_PRICE_EN = 'No price list configured: add a unit price for this model in Settings → Generation → Settings → Price list, or get the official price from the provider.'
const LOG_CORRUPT_PRICES = 'pricing.json 损坏或格式无效，已按空价目表处理'
const LOG_CORRUPT_USAGE = 'usage.json 损坏或格式无效，已按空用量记录处理'
const MAX_USAGE_ENTRIES = 5000

function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100 }

function currencySymbol(currency) {
  if (currency === 'CNY') return '¥'
  if (currency === 'USD') return '$'
  return String(currency || 'CNY') + ' '
}

function fmtPrice(n) {
  const s = String(n)
  const dot = s.indexOf('.')
  if (dot === -1 || s.length - dot - 1 < 2) return n.toFixed(2)
  return s
}

function fmtQty(n) { return Number.isInteger(n) ? String(n) : String(round2(n)) }

function countOf(args) { return Number.isSafeInteger(args?.output_count) && args.output_count > 0 ? args.output_count : 1 }

function durationOf(args) {
  const d = Number(args?.options?.duration)
  return Number.isFinite(d) && d > 0 ? d : 0
}

function writeJsonAtomicSync(file, value) {
  const dir = path.dirname(file)
  mkdirSync(dir, { recursive: true })
  const tmp = file + '.' + process.pid + '.' + randomUUID().slice(0, 8) + '.tmp'
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
    renameSync(tmp, file)
  } catch (error) {
    try { unlinkSync(tmp) } catch {}
    throw error
  }
}

async function writeJsonAtomic(file, value) {
  const dir = path.dirname(file)
  await mkdir(dir, { recursive: true })
  const tmp = file + '.' + process.pid + '.' + randomUUID().slice(0, 8) + '.tmp'
  try {
    await writeFile(tmp, JSON.stringify(value, null, 2), 'utf8')
    await rename(tmp, file)
  } catch (error) {
    try { await unlink(tmp) } catch {}
    throw error
  }
}

function normalizePriceRow(row) {
  if (!row || typeof row !== 'object') throw new Error('价目表条目必须是对象')
  const providerId = typeof row.providerId === 'string' ? row.providerId.trim() : ''
  const modelId = typeof row.modelId === 'string' ? row.modelId.trim() : ''
  if (!providerId || !modelId) throw new Error('价目表条目的 providerId 和 modelId 必须是非空字符串')
  const unit = String(row.unit || '')
  if (!Object.prototype.hasOwnProperty.call(PRICE_UNITS, unit)) throw new Error('无效的计费单位 unit：' + unit + '（可选：' + Object.keys(PRICE_UNITS).join(', ') + '）')
  const price = row.price
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) throw new Error('price 必须是 >= 0 的有限数字')
  const currency = row.currency === undefined || row.currency === null || row.currency === '' ? 'CNY' : String(row.currency).trim()
  if (!/^[A-Z]{3,8}$/.test(currency)) throw new Error('currency 必须是 3-8 位大写字母（如 CNY、USD）')
  return { providerId, modelId, unit, price, currency }
}

export function createPricingStore({ directory, log = () => {} } = {}) {
  const dir = directory || path.join(os.homedir(), '.dsh', 'dsh-multimodal-support')
  const pricesFile = path.join(dir, 'pricing.json')
  const usageFile = path.join(dir, 'usage.json')
  const safeLog = (msg) => { try { log(msg) } catch {} }

  let pricesCache = []
  try {
    if (existsSync(pricesFile)) {
      const parsed = JSON.parse(readFileSync(pricesFile, 'utf8'))
      if (!parsed || !Array.isArray(parsed.prices)) throw new Error('invalid prices shape')
      pricesCache = parsed.prices.filter(r => r && typeof r.providerId === 'string' && typeof r.modelId === 'string' && Object.prototype.hasOwnProperty.call(PRICE_UNITS, r.unit) && typeof r.price === 'number' && Number.isFinite(r.price) && r.price >= 0)
    }
  } catch {
    pricesCache = []
    safeLog(LOG_CORRUPT_PRICES)
  }

  let usageCache = null
  let usageQueue = Promise.resolve()
  const ensureUsageLoaded = () => {
    if (usageCache !== null) return usageCache
    try {
      if (existsSync(usageFile)) {
        const parsed = JSON.parse(readFileSync(usageFile, 'utf8'))
        if (!parsed || !Array.isArray(parsed.entries)) throw new Error('invalid entries shape')
        usageCache = parsed.entries
      } else usageCache = []
    } catch {
      usageCache = []
      safeLog(LOG_CORRUPT_USAGE)
    }
    return usageCache
  }
  const enqueueUsage = (task) => {
    const run = usageQueue.then(task, task)
    usageQueue = run.catch(() => {})
    return run
  }

  function estimate({ toolName, args = {}, providerId, modelId } = {}) {
    const modelKey = typeof modelId === 'string' ? modelId.trim() : ''
    if (!modelKey || modelKey === 'auto') {
      return { configured: false, reason: 'auto_model', textZh: AUTO_MODEL_ZH, textEn: AUTO_MODEL_EN }
    }
    const found = pricesCache.find(p => p.providerId === providerId && p.modelId === modelKey)
    if (!found) {
      return { configured: false, reason: 'no_price', textZh: NO_PRICE_ZH, textEn: NO_PRICE_EN }
    }
    const unit = found.unit
    const unitPrice = found.price
    const currency = found.currency || 'CNY'

    const perTaskQty = (oneArgs) => {
      if (unit === '1k_chars' && (toolName === 'audio_generate' || toolName === 'audio_edit')) {
        const len = String(oneArgs?.prompt || '').length
        return Math.max(0.01, Math.round((len / 1000) * 100) / 100)
      }
      if (unit === 'second' && (toolName === 'video_generate' || toolName === 'video_edit' || toolName === 'audio_generate' || toolName === 'audio_edit')) {
        return durationOf(oneArgs) || null
      }
      return 1
    }

    const taskList = Array.isArray(args?.tasks) && args.tasks.length ? args.tasks : null
    let quantity = null
    if (taskList) {
      let sum = 0
      for (const one of taskList) {
        const q = perTaskQty(one)
        if (q === null) { sum = NaN; break }
        sum += q * countOf(one)
      }
      quantity = Number.isFinite(sum) ? sum : null
    } else {
      const q = perTaskQty(args)
      quantity = q === null ? null : q * countOf(args)
    }

    if (quantity === null || !Number.isFinite(quantity) || quantity <= 0) {
      const zhUnit = PRICE_UNITS[unit]?.zh || unit
      const enUnit = PRICE_UNITS[unit]?.en || unit
      const sym = currencySymbol(currency)
      return {
        configured: true,
        reason: 'no_quantity',
        currency, unit, unitPrice,
        textZh: '已配置单价（' + sym + fmtPrice(unitPrice) + '/' + zhUnit + '），但本次未指定时长，无法估算费用。',
        textEn: 'Unit price is configured (' + sym + fmtPrice(unitPrice) + '/' + enUnit + '), but no duration was specified for this call, so the cost cannot be estimated.',
      }
    }

    const cost = round2(quantity * unitPrice)
    const zhUnit = PRICE_UNITS[unit]?.zh || unit
    const enUnit = PRICE_UNITS[unit]?.en || unit
    const sym = currencySymbol(currency)
    const priceText = fmtPrice(unitPrice)
    const costText = cost.toFixed(2)
    const qtyText = fmtQty(quantity)
    const textZh = taskList && taskList.length > 1
      ? '预估费用：' + sym + costText + '（共 ' + taskList.length + ' 个任务，合计 ' + qtyText + ' ' + zhUnit + ' × ' + sym + priceText + '/' + zhUnit + '）'
      : '预估费用：' + sym + costText + '（' + qtyText + ' ' + zhUnit + ' × ' + sym + priceText + '/' + zhUnit + '）'
    const textEn = taskList && taskList.length > 1
      ? 'Estimated cost: ' + sym + costText + ' (' + taskList.length + ' tasks, total ' + qtyText + ' ' + enUnit + ' × ' + sym + priceText + '/' + enUnit + ')'
      : 'Estimated cost: ' + sym + costText + ' (' + qtyText + ' ' + enUnit + ' × ' + sym + priceText + '/' + enUnit + ')'
    return {
      configured: true,
      currency,
      unit,
      unitPrice,
      quantity,
      cost,
      textZh,
      textEn,
    }
  }

  function readPrices() { return [...pricesCache] }

  function writePrices(prices) {
    if (!Array.isArray(prices)) throw new Error('prices 必须是数组')
    const dedup = new Map()
    for (const raw of prices) {
      const row = normalizePriceRow(raw)
      dedup.set(row.providerId + '\u0000' + row.modelId, row)
    }
    const next = [...dedup.values()]
    writeJsonAtomicSync(pricesFile, { version: 1, prices: next })
    pricesCache = next
    return [...pricesCache]
  }

  async function recordUsage({ toolName, args = {}, providerId, modelId, result, jobId, status } = {}) {
    const est = estimate({ toolName, args, providerId, modelId })
    const kind = String(toolName || '').startsWith('audio_') ? 'audio' : String(toolName || '').startsWith('video_') ? 'video' : 'image'
    const entry = {
      id: randomUUID(),
      ts: Date.now(),
      tool: String(toolName || ''),
      kind,
      providerId: String(providerId || ''),
      modelId: String(modelId || ''),
      quantity: est.quantity ?? countOf(args),
      unit: est.unit || (kind === 'image' ? 'image' : 'call'),
      unitPrice: est.configured && est.unitPrice !== undefined ? est.unitPrice : null,
      currency: est.currency || 'CNY',
      cost: est.configured && typeof est.cost === 'number' ? est.cost : null,
      jobId: jobId || null,
      status: status || 'completed',
    }
    return enqueueUsage(async () => {
      const list = [...ensureUsageLoaded(), entry]
      const trimmed = list.length > MAX_USAGE_ENTRIES ? list.slice(list.length - MAX_USAGE_ENTRIES) : list
      await writeJsonAtomic(usageFile, { version: 1, entries: trimmed })
      usageCache = trimmed
      return { ...entry }
    })
  }

  async function readUsage() {
    return enqueueUsage(async () => [...ensureUsageLoaded()])
  }

  async function usageSummary(now = Date.now()) {
    return enqueueUsage(async () => {
      const list = ensureUsageLoaded()
      const d = new Date(now)
      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
      const dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
      const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
      const monthEnd = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()
      const bucket = (lo, hi) => {
        let cost = 0, count = 0
        for (const e of list) {
          const ts = Number(e?.ts) || 0
          if (ts >= lo && ts < hi) {
            count += 1
            if (typeof e.cost === 'number' && Number.isFinite(e.cost)) cost += e.cost
          }
        }
        return { cost: round2(cost), count }
      }
      const byMap = new Map()
      for (const e of list) {
        if (!e || typeof e !== 'object') continue
        const key = String(e.providerId || '') + '\u0000' + String(e.modelId || '')
        let g = byMap.get(key)
        if (!g) { g = { providerId: String(e.providerId || ''), modelId: String(e.modelId || ''), count: 0, cost: 0, quantity: 0, unit: e.unit || 'call' }; byMap.set(key, g) }
        g.count += 1
        if (typeof e.cost === 'number' && Number.isFinite(e.cost)) g.cost += e.cost
        if (typeof e.quantity === 'number' && Number.isFinite(e.quantity)) g.quantity += e.quantity
      }
      const byModel = [...byMap.values()]
        .map(g => ({ ...g, cost: round2(g.cost), quantity: round2(g.quantity) }))
        .sort((a, b) => b.cost - a.cost || b.count - a.count || a.modelId.localeCompare(b.modelId))
      return { currency: 'CNY', today: bucket(dayStart, dayEnd), month: bucket(monthStart, monthEnd), total: bucket(-Infinity, Infinity), byModel }
    })
  }

  return { readPrices, writePrices, estimate, recordUsage, usageSummary, readUsage, dispose() {} }
}
