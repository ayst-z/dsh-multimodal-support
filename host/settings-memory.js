import { createHash } from 'node:crypto'
import { stableStringify } from './stable.js'

const REFRESH_INTERVAL = 8
const MAX_CANDIDATES = 512

function digest(value) {
  return createHash('sha256').update(stableStringify(value)).digest('hex')
}

export function settingsSnapshot(payload, transform = value => value) {
  const visible = transform(payload)
  const fields = new Map()
  for (const [key, value] of Object.entries(visible)) {
    if (value !== undefined) fields.set(key, digest(value))
  }
  return { payload, visible, signature: digest([...fields.entries()].sort()), fields }
}

function contextPosition(ctx, session, preservedEdits) {
  let turn
  try {
    const boundary = ctx.get?.('agents')?.turnBoundaryOf?.(session)
      ?? ctx.get?.('sessionProjections')?.stateOf(session, 'turnBoundary')
    if (Number.isSafeInteger(boundary?.lastTurn)) turn = boundary.lastTurn
  } catch { /* optional projection */ }
  const surface = session.surface
  const generation = surface?.contentGeneration ?? surface?.replaceGeneration
  return { turn, generation: Number.isSafeInteger(generation) ? generation - preservedEdits : undefined }
}

function stateOf(previous, signature, position) {
  if (!previous) return 'unread'
  const checkpoint = previous.checkpoint
  if (position.generation !== checkpoint.generation || position.fallback !== checkpoint.fallback
    || position.count < checkpoint.count || position.count - checkpoint.count >= REFRESH_INTERVAL) return 'refresh'
  return previous.signature === signature ? 'fresh' : 'stale'
}

export function createSettingsMemory(ctx) {
  const sessions = new WeakMap()
  const countedSteps = new WeakSet()
  const stepReads = new WeakMap()
  const preservedEditCounts = new WeakMap()

  ctx?.on?.('session/event', (session, event) => {
    const memory = sessions.get(session)
    if (!memory) return
    if (event?.type === 'image/offload' && Number.isSafeInteger(session.surface?.contentGeneration)) {
      memory.preservedEdits++
      return
    }
    if (event?.type !== 'system/message') return
    const op = event.surfaceOp
    if (op?.op === 'replace' && op.startSeq === op.endSeq && session.eventAt?.(op.startSeq)?.type === 'system/message') {
      memory.preservedEdits++
    }
  })

  function position(session, memory, step, advance) {
    const { turn, generation } = contextPosition(ctx, session, memory.preservedEdits)
    if (turn !== undefined) return { count: turn, generation, fallback: false }
    if (advance) {
      if (step && typeof step === 'object') {
        if (!countedSteps.has(step)) { countedSteps.add(step); memory.uses++ }
      } else memory.uses++
    }
    return { count: memory.uses, generation, fallback: true }
  }

  function state(session, signature, scope = '') {
    const memory = sessions.get(session)
    return memory ? stateOf(memory.settings.get(scope), signature, position(session, memory, undefined, false)) : 'unread'
  }

  function readInStep(step, signature, scope = '') {
    if (!step || typeof step !== 'object') return false
    return stepReads.get(step)?.get(scope) === signature
  }

  function read(session, current, { step, scope = '', refresh = false, candidate = false, onlyIfNeeded = false, transform = value => value } = {}) {
    if (!session || typeof session !== 'object') return { state: 'unread', reply: { ...transform(current.payload), revision: 1 } }
    let memory = sessions.get(session)
    if (!memory) {
      memory = { uses: 0, preservedEdits: preservedEditCounts.get(session) || 0, settings: new Map(), candidates: new Map() }
      sessions.set(session, memory)
    }
    const now = position(session, memory, step, true)
    const key = candidate ? JSON.stringify([scope, current.payload.provider, current.payload.model]) : scope
    const previous = candidate ? memory.candidates.get(key) : memory.settings.get(key)
    const status = stateOf(previous, current.signature, now)
    const full = refresh || status === 'unread' || status === 'refresh'
    const revision = (previous?.revision || 0) + Number(previous?.signature !== current.signature)
    let reply
    if (full) {
      reply = { ...transform(current.payload), revision }
    } else if (status === 'stale') {
      const visible = transform(current.payload)
      const nextFields = new Map()
      for (const [k, v] of Object.entries(visible)) if (v !== undefined) nextFields.set(k, digest(v))
      const changes = {}
      const removed = []
      for (const [k, h] of nextFields) if (previous.fields.get(k) !== h) changes[k] = visible[k]
      for (const k of previous.fields.keys()) if (!nextFields.has(k)) removed.push(k)
      reply = { baseRevision: previous.revision, revision, changes, ...(removed.length ? { removed } : {}) }
      if (candidate && current.payload.model) reply.model = current.payload.model
    } else {
      if (onlyIfNeeded) return { state: status, reply: null }
      reply = { ...(candidate && current.payload.model ? { model: current.payload.model } : {}), unchanged: true, hint: '配置没变。' }
    }
    const visibleForSave = full ? transform(current.payload) : (status === 'stale' ? transform(current.payload) : current.visible)
    const savedFields = new Map()
    for (const [k, v] of Object.entries(visibleForSave)) if (v !== undefined) savedFields.set(k, digest(v))
    const saved = { signature: current.signature, fields: savedFields, revision, checkpoint: full ? now : previous.checkpoint }
    if (candidate) {
      memory.candidates.delete(key)
      memory.candidates.set(key, saved)
      if (memory.candidates.size > MAX_CANDIDATES) memory.candidates.delete(memory.candidates.keys().next().value)
    } else {
      memory.settings.set(key, saved)
      if (step && typeof step === 'object') {
        let reads = stepReads.get(step)
        if (!reads) stepReads.set(step, reads = new Map())
        reads.set(scope, current.signature)
      }
    }
    return { state: status, reply }
  }

  return { state, read, readInStep }
}
