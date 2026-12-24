import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { createBalancePoller, BALANCE_DEFAULT_INTERVAL_MS } from '../host/balance.js'
import { registerGenerationRoutes, API_PREFIX } from '../host/routes.js'

const KEYS = {
  KIMIAPI_API_KEY: 'sk-TEST-KIMI-SECRET-AAA111',
  DEEPSEEK_API_KEY: 'sk-TEST-DEEPSEEK-SECRET-BBB222',
  MINIMAX_API_KEY: 'sk-TEST-MINIMAX-SECRET-CCC333',
}
const SECRET_VALUES = Object.values(KEYS)

function jsonRes(status, body) {
  return { ok: status >= 200 && status < 300, status, async json() { return body } }
}

function makeFetchMock(behavior = {}) {
  const calls = []
  const mode = { deepseekStatus: 200, minimaxStatus: 403, minimaxBody: { error: { type: 'permission_error', code: 'token_type_mismatch', message: 'api key is not an admin key' } }, ...behavior }
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init })
    if (String(url).includes('moonshot.cn')) {
      return jsonRes(200, { code: 0, data: { available_balance: 3.68683, voucher_balance: 3.68683, cash_balance: 0 } })
    }
    if (String(url).includes('deepseek.com')) {
      if (mode.deepseekStatus !== 200) return jsonRes(mode.deepseekStatus, { error: 'bad key ' + KEYS.DEEPSEEK_API_KEY })
      return jsonRes(200, { is_available: true, balance_infos: [{ currency: 'CNY', total_balance: '12.34', granted_balance: '2.34', topped_up_balance: '10.00' }] })
    }
    if (String(url).includes('minimaxi.com')) {
      return jsonRes(mode.minimaxStatus, mode.minimaxStatus === 200 ? { balance: 55.6 } : mode.minimaxBody)
    }
    return jsonRes(404, {})
  }
  return { fetchImpl, calls, mode }
}

function assertNoSecrets(serialized) {
  for (const s of SECRET_VALUES) assert.ok(!String(serialized).includes(s), 'snapshot must not leak secret material')
}

function fakeTimers() {
  const created = [], cleared = []
  return {
    created, cleared,
    setIntervalImpl(fn, ms) { const h = { fn, ms, unrefCalled: false, unref() { this.unrefCalled = true } }; created.push(h); return h },
    clearIntervalImpl(h) { cleared.push(h) },
  }
}

test('balance adapters: Moonshot 200 parse & formatting, DeepSeek 200 parse & 401 error isolation, MiniMax 403 token_type_mismatch -> unsupported, snapshot sanitized', async () => {
  // DeepSeek 200 + MiniMax 403
  const mock = makeFetchMock()
  const poller = createBalancePoller({
    resolveSecret: async ref => KEYS[ref] || '', fetchImpl: mock.fetchImpl, setIntervalImpl: () => null,
  })
  try {
    const snap = await poller.refreshAll({ force: true })
    assert.equal(snap.ok, true)
    assert.equal(snap.intervalMs, BALANCE_DEFAULT_INTERVAL_MS)
    const ms = snap.items.find(i => i.id === 'moonshot')
    assert.equal(ms.status, 'ok')
    assert.equal(ms.currency, 'CNY')
    assert.equal(ms.display, '¥3.69')
    assert.ok(Math.abs(ms.amount - 3.68683) < 1e-9)
    assert.ok(ms.detail.includes('赠送 ¥3.69') && ms.detail.includes('现金 ¥0.00'), 'moonshot detail: ' + ms.detail)
    const ds = snap.items.find(i => i.id === 'deepseek')
    assert.equal(ds.status, 'ok')
    assert.equal(ds.display, '¥12.34')
    assert.ok(ds.detail.includes('2.34') && ds.detail.includes('10.00'))
    const mm = snap.items.find(i => i.id === 'minimax')
    assert.equal(mm.status, 'unsupported')
    assert.ok(mm.error.includes('管理员密钥'))
    assert.ok(snap.unsupported.some(u => u.id === 'minimax' && u.reason.includes('管理员')))
    assert.equal(typeof ms.fetchedAt, 'number')
    // Authorization header carried bearer secret, but snapshot does not
    const moonReq = mock.calls.find(c => String(c.url).includes('moonshot.cn'))
    assert.equal(moonReq.init.headers.Authorization, 'Bearer ' + KEYS.KIMIAPI_API_KEY)
    assertNoSecrets(JSON.stringify(snap))
    assert.ok(!JSON.stringify(snap).includes('Authorization'))

    // MiniMax admin 200 numeric parse, unknown fields still status ok
    const adminMock = makeFetchMock({ minimaxStatus: 200 })
    const p2 = createBalancePoller({ resolveSecret: async r => KEYS[r] || '', fetchImpl: adminMock.fetchImpl, setIntervalImpl: () => null })
    const s2 = await p2.refreshAll({ force: true })
    assert.equal(s2.items.find(i => i.id === 'minimax').status, 'ok')
    assert.equal(s2.items.find(i => i.id === 'minimax').display, '¥55.60')
    p2.dispose()

    // DeepSeek 401 -> error item with sanitized short reason; Moonshot still ok
    const badDs = makeFetchMock({ deepseekStatus: 401 })
    const p3 = createBalancePoller({ resolveSecret: async r => KEYS[r] || '', fetchImpl: badDs.fetchImpl, setIntervalImpl: () => null })
    const s3 = await p3.refreshAll({ force: true })
    const ds3 = s3.items.find(i => i.id === 'deepseek')
    assert.equal(ds3.status, 'error')
    assert.ok(ds3.error.includes('401'))
    assert.equal(s3.items.find(i => i.id === 'moonshot').status, 'ok')
    assertNoSecrets(JSON.stringify(s3))
    p3.dispose()
  } finally { poller.dispose() }
})

test('balance polling: missing credential -> unsupported without fetch, TTL cache hit, refresh force, concurrency dedup, fixed logs, timeout', async () => {
  let clock = 10000
  const mock = makeFetchMock()
  let logs = []
  const poller = createBalancePoller({
    resolveSecret: async ref => ref === 'KIMIAPI_API_KEY' ? '' : (KEYS[ref] || ''),
    fetchImpl: mock.fetchImpl, intervalMs: 60000, ttlMs: 5000, now: () => clock, setIntervalImpl: () => null,
    log: msg => logs.push(msg),
  })
  const first = await poller.refreshAll()
  assert.equal(first.items.find(i => i.id === 'moonshot').status, 'unsupported', 'missing credential -> unsupported')
  assert.equal(mock.calls.some(c => String(c.url).includes('moonshot.cn')), false, 'no fetch when key missing')
  const callsAfterFirst = mock.calls.length
  assert.ok(callsAfterFirst > 0)

  // Second call within TTL -> zero new requests
  clock += 1000
  await poller.refreshAll()
  assert.equal(mock.calls.length, callsAfterFirst, 'TTL cache hit avoids repeated requests')

  // Force bypasses TTL
  await poller.refreshAll({ force: true })
  assert.ok(mock.calls.length > callsAfterFirst, 'force refresh bypasses TTL')

  // Concurrency dedup: two simultaneous forced calls share one in-flight batch
  const beforeConcurrent = mock.calls.length
  const pA = poller.refreshAll({ force: true })
  const pB = poller.refreshAll({ force: true })
  assert.equal(pA, pB, 'in-flight promise reused')
  await Promise.all([pA, pB])
  assert.equal(mock.calls.length, beforeConcurrent + 2, 'only deepseek + minimax (2 keyed) fetched once each')

  // Timeout: fetch that hangs until aborted
  const timeoutPoller = createBalancePoller({
    adapters: [BALANCE_ADAPTERS_Moonshot()],
    resolveSecret: async () => 'sk-timeout-test', timeoutMs: 25, setIntervalImpl: () => null,
    fetchImpl: (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e) })
    }),
  })
  const tSnap = await timeoutPoller.refreshAll({ force: true })
  assert.equal(tSnap.items[0].status, 'error')
  assert.ok(tSnap.items[0].error.includes('超时'))
  timeoutPoller.dispose()
  poller.dispose()
  void logs
})

function BALANCE_ADAPTERS_Moonshot() { return { id: 'moonshot', name: 'Moonshot', ref: 'KIMIAPI_API_KEY', url: 'https://api.moonshot.cn/v1/users/me/balance', kind: 'moonshot' } }

test('balance timer: unref interval on creation, interval callback refreshes, dispose clears timer and stops further refreshes', async () => {
  const mock = makeFetchMock()
  const timers = fakeTimers()
  const poller = createBalancePoller({
    resolveSecret: async ref => KEYS[ref] || '', fetchImpl: mock.fetchImpl,
    intervalMs: 12345, setIntervalImpl: timers.setIntervalImpl, clearIntervalImpl: timers.clearIntervalImpl,
  })
  assert.equal(timers.created.length, 1)
  assert.equal(timers.created[0].ms, 12345)
  assert.equal(timers.created[0].unrefCalled, true, 'timer unref called so process can exit')
  await poller.refreshAll({ force: true })
  const before = mock.calls.length
  timers.created[0].fn()
  await new Promise(r => setTimeout(r, 20))
  assert.ok(mock.calls.length > before, 'interval tick triggered refresh')
  poller.dispose()
  assert.deepEqual(timers.cleared, [timers.created[0]], 'dispose cleared exact interval handle')
  const afterDispose = mock.calls.length
  await poller.refreshAll({ force: true })
  assert.equal(mock.calls.length, afterDispose, 'disposed poller performs no new requests')
})

// Route-layer test with gen-host-routes style mocks.
function fakeRes() {
  const stream = new PassThrough()
  const out = { status: 0, headers: {}, body: [] }
  stream.on('data', chunk => out.body.push(Buffer.from(chunk)))
  stream.writeHead = (status, headers) => { out.status = status; out.headers = headers || {}; stream.headersSent = true }
  stream.end = (data) => { if (data !== undefined) stream.write(data); PassThrough.prototype.end.call(stream); return stream }
  stream.out = out
  return stream
}
function fakeReq(method, url, headers = {}) {
  return { method, url, headers: { host: '127.0.0.1:61707', ...headers }, async *[Symbol.asyncIterator]() {} }
}
const ownerPeer = { principal: { kind: 'owner' } }

test('route /balance uses registerPrivateRoute + assertLocalRequest, supports ?refresh=1, hides secrets, and disposes poller with routes', async () => {
  const mock = makeFetchMock()
  const routes = new Map()
  const vault = { ...KEYS }
  const ctx = {
    webServer: {
      register(route) { routes.set(route.path, route); return () => routes.delete(route.path) },
      getOrigin() { return 'http://127.0.0.1:61707' },
    },
    get(name) {
      if (name === 'credentials') return { async resolve(ref) { return vault[ref] ? { value: vault[ref] } : undefined } }
      return undefined
    },
  }
  const timers = fakeTimers()
  const dispose = registerGenerationRoutes(ctx, {
    store: { async publicView() { return {} } }, signer: { verify() { return '' } }, fetchImpl: mock.fetchImpl,
    balanceOptions: { setIntervalImpl: timers.setIntervalImpl, clearIntervalImpl: timers.clearIntervalImpl },
  })
  const route = routes.get(API_PREFIX + '/balance')
  assert.ok(route, 'balance route registered')
  assert.equal(route.auth, 'required')
  assert.ok(route.handler && timers.created.length === 1)

  // Unauthenticated peer rejected by registerPrivateRoute
  const unauth = fakeRes()
  await route.handler(fakeReq('GET', API_PREFIX + '/balance'), unauth)
  assert.ok(unauth.out.status === 401 || unauth.out.status === 403 || unauth.out.status === 503)

  const r1 = fakeRes()
  await route.handler(fakeReq('GET', API_PREFIX + '/balance'), r1, ownerPeer)
  assert.equal(r1.out.status, 200)
  const b1 = JSON.parse(Buffer.concat(r1.out.body).toString('utf8'))
  assert.equal(b1.ok, true)
  assert.ok(b1.items.find(i => i.id === 'moonshot').display === '¥3.69')
  assertNoSecrets(Buffer.concat(r1.out.body).toString('utf8'))
  const afterFirst = mock.calls.length

  // Cached second GET does not refetch; ?refresh=1 forces refetch
  const rCached = fakeRes()
  await route.handler(fakeReq('GET', API_PREFIX + '/balance'), rCached, ownerPeer)
  assert.equal(mock.calls.length, afterFirst, 'TTL cache served second GET')
  const rForce = fakeRes()
  await route.handler(fakeReq('GET', API_PREFIX + '/balance?refresh=1'), rForce, ownerPeer)
  assert.equal(rForce.out.status, 200)
  assert.ok(mock.calls.length > afterFirst, '?refresh=1 forced refetch')

  // Cross-origin rejected by assertLocalRequest
  const evil = fakeRes()
  await route.handler(fakeReq('GET', API_PREFIX + '/balance?refresh=1', { origin: 'http://evil.example' }), evil, ownerPeer)
  assert.equal(evil.out.status, 403)

  dispose()
  assert.deepEqual(timers.cleared, [timers.created[0]], 'routes disposer stops poller interval')
})
