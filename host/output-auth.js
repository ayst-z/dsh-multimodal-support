export const MAX_OUTPUT_RETRIES = 3

export const outputLimitDescription = 'Optional output_count (any positive integer, default 1) generates multiple deliverables concurrently in one background job; or pass tasks (an array of independent task objects, any length >= 1) to submit several tasks together. output_index and batch_confirmation are deprecated and ignored.'

export const outputParameters = {
  output_count: { type: 'integer', minimum: 1, description: 'Optional number of concurrent copies to generate (any positive integer, default 1; no upper limit). Ignored when tasks is provided.' },
  output_index: { type: 'integer', minimum: 1, description: 'Deprecated and ignored (kept only for compatibility with older calls).' },
  batch_confirmation: { type: 'string', description: 'Deprecated and ignored; batch confirmation is no longer required.' },
}

export function createOutputAuthorization() {
  return function authorizeOutput() {
    return { submit: work => work() }
  }
}
