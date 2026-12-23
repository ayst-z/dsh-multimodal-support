import { randomBytes } from 'node:crypto'

export const MAX_OUTPUT_RETRIES = 3
const EXHAUSTED = '该序号的 ' + MAX_OUTPUT_RETRIES + ' 次重试已用完，请报告失败原因并停止。'
const BATCH_WARNING = '你正在尝试一次生成多份素材，这会消耗大量额度，请确保你理解了用户的需求，不要浪费用户的额度。如果你确定这就是用户想要的结果，请重试'

export const outputLimitDescription = 'Read the latest settings.outputLimit before submitting. When true (the default), pass output_count and output_index for each new output. After a definite failure, adjust the inputs and retry up to 3 times with the same provider, model, count, index and batch_confirmation. Never resubmit pending, successful, cancelled, resumable or uncertain requests. When the limit is off, omit the count, index and batch_confirmation.'

export const outputParameters = {
  output_count: { type: 'integer', minimum: 1, description: 'Required for new requests when settings.outputLimit is true. Number of separate deliverables authorized by the user (1 for a single output). Omit when outputLimit is false.' },
  output_index: { type: 'integer', minimum: 1, description: 'Required when settings.outputLimit is true. Distinct integer from 1 to output_count for this deliverable.' },
  batch_confirmation: { type: 'string', description: 'When output_count exceeds 1, first call without this field, then pass the returned confirmation code in the calls for that batch.' },
}

function isRetryable(error) {
  if (error?.resumable || error?.name === 'AbortError' || error?.name === 'TimeoutError'
    || ['cancelled', 'timeout', 'submission_unknown', 'save_failed'].includes(error?.code)) return false
  return !error?.submissionState || error.submissionState === 'rejected'
    || (error.submissionState === 'accepted' && error.code === 'task_failed')
}

export function createOutputAuthorization(ctx) {
  const sessions = new WeakMap()
  ctx?.on?.('session/event', (session, event) => {
    if (event?.type === 'user/message' && event?.data?.source?.kind === 'user') sessions.delete(session)
  })

  return function authorizeOutput(kind, args, exec, limit = true) {
    const session = exec?.agent?.session
    if (!limit) return { submit: work => work() }
    const { output_count: count, output_index: index, batch_confirmation: confirmation } = args || {}
    if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(index) || index < 1 || index > count) {
      throw new Error('请填写用户授权的 output_count 和 1 至 output_count 之间的 output_index。数量不确定时必须先询问用户。')
    }
    if (!session && count > 1) throw new Error('多份素材需要在同一个会话中确认数量。')
    let byKind = sessions.get(session)
    if (!byKind) { byKind = new Map(); if (session) sessions.set(session, byKind) }
    let batch = byKind.get(kind)
    if (batch && batch.count !== count && batch.slots.size) {
      throw new Error('本次请求的成品总数已锁定。需要改变数量时请询问用户。')
    }
    if (!batch || batch.count !== count) {
      batch = { count, slots: new Map(), confirmation: count > 1 ? randomBytes(6).toString('hex') : undefined }
      byKind.set(kind, batch)
    }
    if (count > 1 && confirmation !== batch.confirmation) {
      return { warning: { path: '', note: BATCH_WARNING, batch_confirmation: batch.confirmation } }
    }
    const isCurrent = () => (!session || sessions.get(session) === byKind) && byKind.get(kind) === batch
    return {
      async submit(work, { provider, model } = {}) {
        if (!isCurrent()) throw new Error('素材请求已改变，请按当前用户需求重新核对数量。')
        const prev = batch.slots.get(index)
        if (prev?.state === 'pending') throw new Error('该序号的任务正在排队或进行中，请等待结果。')
        if (prev?.state === 'done') throw new Error('该序号已经尝试过并成功完成，不能重复生成或编辑。')
        if (prev?.state === 'blocked') throw new Error('该序号的任务已中断或可能已受理，不能重复提交。请先核实原任务。')
        if (prev?.remaining === 0) throw new Error(EXHAUSTED)
        if (prev?.model && (prev.providerId !== provider?.id || prev.model !== model)) {
          throw new Error('该序号已经尝试过其他模型。重试须沿用原提供商和模型，切换前请先询问用户。')
        }
        const remaining = prev ? prev.remaining - 1 : MAX_OUTPUT_RETRIES
        const slot = { state: 'pending', providerId: provider?.id, model, remaining }
        batch.slots.set(index, slot)
        try {
          const result = await work()
          slot.state = 'done'
          return result
        } catch (error) {
          const retryable = isCurrent() && !exec?.signal?.aborted && isRetryable(error)
          slot.state = retryable ? 'failed' : 'blocked'
          if (retryable && session && error instanceof Error) {
            const hint = remaining ? '请根据错误调整输入，沿用原模型和序号，还可重试 ' + remaining + ' 次。' : EXHAUSTED
            throw Object.assign(new Error(error.message + '\n' + hint, { cause: error }), error, { name: error.name })
          }
          throw error
        }
      },
    }
  }
}
