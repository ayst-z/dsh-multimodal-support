// Balance polling service for providers with official balance endpoints.
// Secrets are read through the DSH credentials service (or injected resolveSecret)
// and ONLY sent as Bearer headers to fixed official HTTPS endpoints. Snapshots and
// logs never include keys, headers, or raw response bodies.

export const BALANCE_DEFAULT_INTERVAL_MS = 5 * 60 * 1000
export const BALANCE_DEFAULT_TTL_MS = 5 * 60 * 1000
export const BALANCE_DEFAULT_TIMEOUT_MS = 10000

export const BALANCE_FOOTNOTE = '仅显示提供官方余额查询接口的供应商；小米 MiMo TTS、OpenCode Go 等未提供公开余额接口的暂不查询。'

export const BALANCE_ADAPTERS = Object.freeze([
  Object.freeze({ id: 'moonshot', name: 'Moonshot / Kimi API', ref: 'KIMIAPI_API_KEY', url: 'https://api.moonshot.cn/v1/users/me/balance', kind: 'moonshot' }),
  Object.freeze({ id: 'deepseek', name: 'DeepSeek', ref: 'DEEPSEEK_API_KEY', url: 'https://api.deepseek.com/user/balance', kind: 'deepseek' }),
  Object.freeze({ id: 'minimax', name: 'MiniMax', ref: 'MINIMAX_API_KEY', url: 'https://api.minimaxi.com/v1/account/balance', kind: 'minimax' }),
])

function currencySymbol(currency) {
  if (currency === 'CNY') return '¥'
  if (currency === 'USD') return '$'
  return currency ? String(currency) + ' ' : ''
}

export function formatBalanceMoney(value, currency) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : NaN
  if (!Number.isFinite(n)) return ''
  return currencySymbol(currency) + n.toFixed(2)
}

function numOrNull(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    if (Number.isFinite(n)) return n
  }
  return null
}

function okItem(adapter, currency, amount, detail, fetchedAt) {
  return {
    id: adapter.id, name: adapter.name, status: 'ok', currency,
    amount: amount === null ? null : amount,
    display: amount === null ? '' : formatBalanceMoney(amount, currency),
    detail: detail || '', fetchedAt,
  }
}

function failItem(adapter, status, message, fetchedAt) {
  return { id: adapter.id, name: adapter.name, status, error: String(message || ''), fetchedAt }
}

async function readJsonSafe(res) {
  try { return typeof res.json === 'function' ? await res.json() : null } catch { return null }
}

function isMiniMaxAdminError(status, body) {
  if (status === 403) return true
  const err = body && typeof body === 'object' ? (body.error || body) : null
  const code = err && (err.code ?? err.status_code)
  const type = err && err.type
  if (code === 'token_type_mismatch') return true
  const msg = err && typeof err.message === 'string' ? err.message.toLowerCase() : ''
  if (msg.includes('not an admin key') || msg.includes('admin key')) return true
  return status === 401 && (type === 'permission_error' || code === 2049)
}

export function createBalancePoller(options = {}) {
  const ctx = options.ctx || {}
  const log = typeof options.log === 'function' ? options.log : () => {}
  const fetchImpl = options.fetchImpl || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null)
  const intervalMs = Number.isFinite(options.intervalMs) ? options.intervalMs : BALANCE_DEFAULT_INTERVAL_MS
  const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : BALANCE_DEFAULT_TTL_MS
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : BALANCE_DEFAULT_TIMEOUT_MS
  const now = typeof options.now === 'function' ? options.now : () => Date.now()
  const setIv = options.setIntervalImpl || ((fn, ms) => setInterval(fn, ms))
  const clearIv = options.clearIntervalImpl || (id => clearInterval(id))
  const adapters = Array.isArray(options.adapters) ? options.adapters : BALANCE_ADAPTERS
  const safeLog = msg => { try { log(msg) } catch {} }

  let disposed = false
  let items = []
  let updatedAt = 0
  let lastCompletedAt = 0
  let inFlight = null
  const activeControllers = new Set()

  async function resolveKey(ref) {
    if (!ref) return ''
    try {
      if (typeof options.resolveSecret === 'function') {
        const v = await options.resolveSecret(ref)
        return typeof v === 'string' ? v : (v && typeof v.value === 'string' ? v.value : '')
      }
      const service = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined
      if (service && typeof service.resolve === 'function') {
        const hit = await service.resolve(ref)
        const val = typeof hit === 'string' ? hit : (hit && typeof hit.value === 'string' ? hit.value : '')
        if (val) return val
      }
    } catch {}
    try { return (typeof process !== 'undefined' && process.env && process.env[ref]) || '' } catch { return '' }
  }

  async function queryAdapter(adapter) {
    const fetchedAt = now()
    if (disposed) return failItem(adapter, 'unsupported', '已停止查询', fetchedAt)
    let key = ''
    try { key = String(await resolveKey(adapter.ref) || '').trim() } catch { key = '' }
    if (!key) return failItem(adapter, 'unsupported', '未配置密钥', fetchedAt)
    if (typeof fetchImpl !== 'function') return failItem(adapter, 'error', '网络请求不可用', fetchedAt)

    const controller = new AbortController()
    activeControllers.add(controller)
    let timer = null
    const timeoutMsLocal = Number.isFinite(adapter.timeoutMs) ? adapter.timeoutMs : timeoutMs
    if (timeoutMsLocal > 0) timer = setTimeout(() => { try { controller.abort() } catch {} }, timeoutMsLocal)
    try {
      const res = await fetchImpl(adapter.url, {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
        signal: controller.signal,
      })
      const status = Number(res && res.status) || 0
      const okHttp = res && (res.ok === true || (status >= 200 && status < 300))
      if (!okHttp) {
        if (adapter.kind === 'minimax') {
          const body = await readJsonSafe(res)
          if (isMiniMaxAdminError(status, body)) return failItem(adapter, 'unsupported', '需管理员密钥（当前密钥不支持查询余额）', fetchedAt)
        }
        if (status === 401) return failItem(adapter, 'error', '凭据无效（HTTP 401）', fetchedAt)
        if (status === 403) return failItem(adapter, 'error', '无访问权限（HTTP 403）', fetchedAt)
        return failItem(adapter, 'error', status ? '查询失败（HTTP ' + status + '）' : '网络请求失败', fetchedAt)
      }

      const json = await readJsonSafe(res)
      if (!json || typeof json !== 'object') {
        if (adapter.kind === 'minimax') return okItem(adapter, 'CNY', null, '', fetchedAt)
        return failItem(adapter, 'error', '返回数据格式异常', fetchedAt)
      }
      if (adapter.kind === 'moonshot') {
        if (json.code !== undefined && Number(json.code) !== 0) return failItem(adapter, 'error', '接口返回业务错误', fetchedAt)
        const d = json.data && typeof json.data === 'object' ? json.data : json
        const avail = numOrNull(d.available_balance)
        const voucher = numOrNull(d.voucher_balance)
        const cash = numOrNull(d.cash_balance)
        const parts = []
        if (voucher !== null) parts.push('赠送 ' + formatBalanceMoney(voucher, 'CNY'))
        if (cash !== null) parts.push('现金 ' + formatBalanceMoney(cash, 'CNY'))
        if (avail === null && parts.length === 0) return failItem(adapter, 'error', '返回数据缺少余额字段', fetchedAt)
        return okItem(adapter, 'CNY', avail, parts.join(' · '), fetchedAt)
      }
      if (adapter.kind === 'deepseek') {
        const infos = Array.isArray(json.balance_infos) ? json.balance_infos : []
        const entry = infos.find(x => x && x.currency === 'CNY') || infos[0]
        if (!entry || typeof entry !== 'object') return failItem(adapter, 'error', '返回数据缺少余额信息', fetchedAt)
        const currency = String(entry.currency || 'CNY')
        const total = numOrNull(entry.total_balance)
        const granted = numOrNull(entry.granted_balance)
        const topped = numOrNull(entry.topped_up_balance)
        if (total === null && granted === null && topped === null) return failItem(adapter, 'error', '返回数据缺少余额字段', fetchedAt)
        const parts = []
        if (granted !== null) parts.push('赠送 ' + formatBalanceMoney(granted, currency))
        if (topped !== null) parts.push('充值 ' + formatBalanceMoney(topped, currency))
        return okItem(adapter, currency, total !== null ? total : granted, parts.join(' · '), fetchedAt)
      }
      // MiniMax admin response: parse common numeric fields best-effort; missing numbers still OK.
      const mbody = json.data && typeof json.data === 'object' ? { ...json.data, ...json } : json
      const bal = numOrNull(mbody.balance) ?? numOrNull(mbody.available_balance) ?? numOrNull(mbody.total_balance)
      const currency = typeof mbody.currency === 'string' && mbody.currency ? mbody.currency : 'CNY'
      return okItem(adapter, currency, bal, '', fetchedAt)
    } catch (error) {
      const aborted = controller.signal.aborted || error?.name === 'AbortError'
      return failItem(adapter, 'error', aborted ? '查询超时或已取消' : '网络请求异常', now())
    } finally {
      if (timer !== null) clearTimeout(timer)
      activeControllers.delete(controller)
    }
  }

  function cleanItem(item) {
    if (item.status === 'ok') {
      return { id: item.id, name: item.name, status: 'ok', currency: item.currency, amount: item.amount, display: item.display, detail: item.detail, fetchedAt: item.fetchedAt }
    }
    return { id: item.id, name: item.name, status: item.status === 'unsupported' ? 'unsupported' : 'error', error: String(item.error || ''), fetchedAt: item.fetchedAt }
  }

  function snapshot() {
    const safeItems = items.map(cleanItem)
    return {
      ok: true,
      updatedAt: updatedAt || null,
      intervalMs,
      items: safeItems,
      unsupported: safeItems.filter(i => i.status === 'unsupported').map(i => ({ id: i.id, name: i.name, reason: i.error || '' })),
      footnote: BALANCE_FOOTNOTE,
    }
  }

  async function runRefresh() {
    try {
      const results = await Promise.all(adapters.map(a => queryAdapter(a).catch(() => failItem(a, 'error', '查询异常', now()))))
      if (disposed) return snapshot()
      items = results
      updatedAt = now()
      lastCompletedAt = now()
      return snapshot()
    } catch {
      safeLog('balance: refresh failed')
      return snapshot()
    }
  }

  function refreshAll(opts = {}) {
    if (disposed) return Promise.resolve(snapshot())
    if (inFlight) return inFlight
    const force = Boolean(opts && opts.force)
    if (!force && updatedAt > 0 && (now() - lastCompletedAt) < ttlMs) return Promise.resolve(snapshot())
    const task = runRefresh()
    inFlight = task
    const clearTask = () => { if (inFlight === task) inFlight = null }
    task.then(clearTask, clearTask)
    return task
  }

  let timer = null
  if (intervalMs > 0 && typeof setIv === 'function') {
    try {
      timer = setIv(() => { refreshAll({ force: true }).catch(() => { safeLog('balance: timer refresh failed') }) }, intervalMs)
      if (timer && typeof timer.unref === 'function') timer.unref()
    } catch { timer = null }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    if (timer !== null && typeof clearIv === 'function') { try { clearIv(timer) } catch {} }
    timer = null
    for (const c of activeControllers) { try { c.abort() } catch {} }
    activeControllers.clear()
  }

  return { refreshAll, snapshot, dispose, get intervalMs() { return intervalMs } }
}
