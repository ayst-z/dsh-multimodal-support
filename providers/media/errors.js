// Shared error constructors and identifier validation.
export function submissionError(message, rejected = true) {
  const error = new Error(message);
  if (rejected) error.submissionState = 'rejected';
  return error;
}

export function taskFailed(message) {
  return Object.assign(new Error(message), { submissionState: 'accepted', code: 'task_failed' });
}

export function pathId(value, name) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(value)) throw new Error(`Invalid or missing ${name}`);
  return value;
}

export function pathSegment(value, name) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(value)) throw new Error(`Invalid or missing ${name}`);
  return value;
}
