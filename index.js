/**
 * Deep-dive heartbeat — Host half. Dependency-free (the projection and state
 * cache call exactly `schema.parse(value)`; no other schema surface is used).
 *
 * The `deepDiveRequests` projection: a pure fold of each `assistant/message`
 * (one per model call) into that request's latency, decode duration, output
 * tokens and failure code. `assistant/attempt` adds the in-flight timing and
 * retry error codes; `llm/retry` records mark a superseded attempt. The wire
 * view is what the Client panel renders.
 *
 * `startMs` is the request's absolute wall-clock send anchor (`step/start`,
 * moved to `llm/retry-started` for a retried attempt), not an offset: the
 * panel prints it directly as a local clock time and subtracts it from the
 * current time for an in-flight run.
 *
 * NOTE on the session log: `request/header` is emitted only on model/route
 * changes, not per call; most steps have no `assistant/attempt` at all. The
 * assembled `assistant/message` is the per-call anchor and carries its own
 * stream timestamps plus provider usage — that is the reliable source.
 *
 * @module dsh-deep-dive-heartbeat
 */

/** Cordis service this plugin requires; the fiber stays pending without it. */
export const inject = ['sessionProjections']

/** Whether a compact stream chunk record is a token delta, mirroring dsh-llm. */
function isTokenDeltaChunk(record) {
  if (record.type !== 'chunk') return false
  const chunk = record.chunk
  if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
    return typeof chunk.text === 'string' && chunk.text.trim() !== ''
  }
  if (chunk.type === 'tool-call-delta') {
    return chunk.argumentsDelta !== '' || chunk.name !== undefined
  }
  return false
}

/** First qualifying member time of one packed delta run, mirroring runFirstTokenTime. */
function runFirstTokenTime(run) {
  if (run.type === 'tool-call-chunks') {
    if (run.name !== undefined) return run.time0
    const fragments = Array.isArray(run.args) ? run.args : []
    let time = run.time0
    const dt = Array.isArray(run.dt) ? run.dt : []
    for (let index = 0; index < fragments.length; index += 1) {
      if (index > 0) time += typeof dt[index - 1] === 'number' ? dt[index - 1] : 0
      if (fragments[index] !== '') return time
    }
    return undefined
  }
  const fragments = Array.isArray(run.texts) ? run.texts : []
  let time = run.time0
  const dt = Array.isArray(run.dt) ? run.dt : []
  for (let index = 0; index < fragments.length; index += 1) {
    if (index > 0) time += typeof dt[index - 1] === 'number' ? dt[index - 1] : 0
    if (fragments[index] !== '') return time
  }
  return undefined
}

/** First token (or tool-call argument) time of one compact stream. */
function firstTokenTime(stream) {
  if (!Array.isArray(stream)) return undefined
  for (const record of stream) {
    if (record.type === 'chunk') {
      if (isTokenDeltaChunk(record)) return record.time
    } else {
      const time = runFirstTokenTime(record)
      if (time !== undefined) return time
    }
  }
  return undefined
}

/** Latest chunk time of one compact stream (packed runs sum their dt array). */
function lastChunkTime(stream) {
  if (!Array.isArray(stream)) return undefined
  let latest
  for (const record of stream) {
    let time
    if (record.type === 'chunk') {
      time = record.time
    } else {
      time = record.time0
      for (const gap of (Array.isArray(record.dt) ? record.dt : [])) {
        if (typeof gap === 'number') time += gap
      }
    }
    if (typeof time === 'number' && (latest === undefined || time > latest)) latest = time
  }
  return latest
}

/** Terminal failure code carried by one compact stream, if it ended in error. */
function failureCodeOf(stream) {
  if (!Array.isArray(stream)) return undefined
  for (const record of stream) {
    if (record.type === 'chunk' && record.chunk.type === 'finish') {
      const reason = record.chunk.reason
      if (reason?.kind === 'error' && typeof reason.failure?.code === 'string') {
        return reason.failure.code
      }
      return undefined
    }
  }
  return undefined
}

/** Keep this many finished requests in the fold; the view carries them all. */
const MAX_REQUESTS = 15

const REQUEST_STATUSES = ['ok', 'error', 'in-flight', 'interrupted']

/**
 * `parse`-shaped validator for one request record. The projection and state
 * cache call exactly `schema.parse(value)`; a valid value is returned as-is.
 */
function requestParse(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('deepDiveRequests record must be an object')
  }
  const record = value
  if (typeof record.provider !== 'string' || typeof record.model !== 'string') {
    throw new Error('deepDiveRequests record provider/model must be strings')
  }
  if (typeof record.startMs !== 'number' || !Number.isFinite(record.startMs) || record.startMs < 0) {
    throw new Error('deepDiveRequests record startMs must be a non-negative number')
  }
  for (const field of ['firstTokenMs', 'endMs']) {
    const v = record[field]
    if (v !== null && !(typeof v === 'number' && Number.isFinite(v) && v >= 0)) {
      throw new Error(`deepDiveRequests record ${field} must be a non-negative number or null`)
    }
  }
  const tokens = record.outputTokens
  if (tokens !== null && !(typeof tokens === 'number' && Number.isInteger(tokens) && tokens >= 0)) {
    throw new Error('deepDiveRequests record outputTokens must be a non-negative integer or null')
  }
  for (const field of ['turn', 'step']) {
    const v = record[field]
    if (v !== null && v !== undefined && !(typeof v === 'number' && Number.isInteger(v) && v >= 0)) {
      throw new Error(`deepDiveRequests record ${field} must be a non-negative integer or null`)
    }
  }
  const failureCode = record.failureCode
  if (failureCode !== null && typeof failureCode !== 'string') {
    throw new Error('deepDiveRequests record failureCode must be a string or null')
  }
  if (typeof record.status !== 'string' || !REQUEST_STATUSES.includes(record.status)) {
    throw new Error('deepDiveRequests record status must be one of ' + REQUEST_STATUSES.join(', '))
  }
  return record
}

function stateParse(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('deepDiveRequests state must be an object')
  }
  if (!Array.isArray(value.requests)) {
    throw new Error('deepDiveRequests state requests must be an array')
  }
  if (value.requests.length > MAX_REQUESTS) {
    throw new Error('deepDiveRequests state requests exceed the retained bound')
  }
  for (const record of value.requests) requestParse(record)
  if (value.current !== null && value.current !== undefined) requestParse(value.current)
  if (typeof value.open !== 'boolean') {
    throw new Error('deepDiveRequests state open must be a boolean')
  }
  return value
}

/** The fold-state validator (a superset of the view, which holds `requests`). */
const stateSchema = { parse: stateParse }

function truncate(requests) {
  return requests.length > MAX_REQUESTS ? requests.slice(requests.length - MAX_REQUESTS) : requests
}

/**
 * File one failed attempt into the request list, marking it error and
 * remembering its model. Such attempts never assemble into an
 * `assistant/message`, so without this they get silently overwritten by the
 * retry's next attempt and the failure vanishes from the panel.
 */
function finishFailedAttempt(state, current, eventTime, fallbackCode) {
  return {
    ...state,
    requests: truncate([...state.requests, {
      ...current,
      failureCode: current.failureCode ?? fallbackCode ?? null,
      status: 'error',
      endMs: current.endMs ?? Math.max(0, Math.round(eventTime - current.startMs)),
    }]),
    current: null,
    lastModel: { provider: current.provider, model: current.model },
    open: false,
  }
}

/** File the current provisional attempt when it already carries a failure. */
function fileFailedAttempt(state, eventTime, fallbackCode) {
  const current = state.current
  if (current === null || (current.status !== 'error' && current.failureCode === null)) return state
  return finishFailedAttempt(state, current, eventTime, fallbackCode)
}

/** Build one request record from a compact stream and its usage/event time. */
function recordFromStream(stream, eventTime, usage, provider, model, startMs, turn, step) {
  const first = firstTokenTime(stream)
  const last = lastChunkTime(stream) ?? eventTime
  const failureCode = failureCodeOf(stream)
  // Absolute send anchor: the step (or retry) start the latency is measured
  // from; fall back to the earliest streamed byte, then to assembly time.
  const anchor = typeof startMs === 'number' ? startMs : (typeof first === 'number' ? first : eventTime)
  const used = typeof usage?.outputTokens === 'number' && Number.isFinite(usage.outputTokens) && usage.outputTokens >= 0
    ? Math.round(usage.outputTokens)
    : null
  return {
    provider,
    model,
    turn: typeof turn === 'number' ? turn : null,
    step: typeof step === 'number' ? step : null,
    startMs: anchor,
    firstTokenMs: first === undefined ? null : Math.max(0, Math.round(first - anchor)),
    endMs: Math.max(0, Math.round(Math.max(last, eventTime) - anchor)),
    outputTokens: used,
    failureCode: failureCode ?? null,
    status: failureCode === undefined ? 'ok' : 'error',
  }
}

/** The `deepDiveRequests` projection unit (pure fold; the seam drives it). */
const deepDiveRequestsDefinition = {
  key: 'deepDiveRequests',
  stateVersion: 6,
  stateSchema,
  init: () => ({ requests: [], current: null, open: false }),
  apply: (state, event) => {
    switch (event.type) {
      case 'step/start': {
        // The first model call in a step starts its latency anchor here;
        // llm/retry-started moves the anchor for retried attempts.
        // The step number also labels the request row, because neither
        // request/header nor llm/retry carries the turn/step pair.
        return {
          ...state,
          stepStart: event.time,
          stepTurn: typeof event.data.turn === 'number' ? event.data.turn : state.stepTurn,
          stepNo: typeof event.data.step === 'number' ? event.data.step : state.stepNo,
        }
      }
      case 'request/header': {
        // Only emitted on model/route changes; remember the anchor for the
        // next request, but never create a request row from it alone.
        // File a leftover failed attempt first: some error paths (e.g. image
        // offload) go straight to a new header without an llm/retry event.
        const config = event.data.header?.config ?? {}
        const base = fileFailedAttempt(state, event.time)
        return {
          ...base,
          nextHeader: {
            provider: typeof config.provider === 'string' ? config.provider : '',
            model: typeof config.model === 'string' ? config.model : '',
            time: event.time,
          },
        }
      }
      case 'assistant/attempt': {
        // In-flight attempt: open a provisional row when no request header
        // anchored it. The assembled message below replaces it with full data.
        const base = fileFailedAttempt(state, event.time)
        const current = base.current
        const header = base.nextHeader
        const stream = event.data.stream
        const first = firstTokenTime(stream)
        // Anchor to the step start so even an aborted empty attempt shows the
        // real time the user waited before stopping it.
        const startMs = state.stepStart ?? header?.time ?? (typeof first === 'number' ? first : event.time)
        const provisional = {
          provider: header?.provider ?? current?.provider ?? state.lastModel?.provider ?? '',
          model: header?.model ?? current?.model ?? state.lastModel?.model ?? '',
          turn: typeof state.stepTurn === 'number' ? state.stepTurn : null,
          step: typeof state.stepNo === 'number' ? state.stepNo : null,
          startMs,
          firstTokenMs: first === undefined ? null : Math.max(0, Math.round(first - startMs)),
          endMs: null,
          outputTokens: null,
          failureCode: failureCodeOf(stream) ?? null,
          status: failureCodeOf(stream) === undefined ? 'in-flight' : 'error',
        }
        return { ...base, current: provisional, nextHeader: undefined, open: true }
      }
      case 'llm/retry': {
        // Authoritative "this attempt failed, retry it" marker. File the
        // provisional attempt even when its stream carried no finish chunk,
        // and synthesize one when no assistant/attempt was recorded at all:
        // a timeout must not vanish just because the retry that follows wins.
        const failure = event.data.failure
        const code = typeof failure?.code === 'string' ? failure.code : undefined
        const current = state.current
        if (current !== null) {
          return finishFailedAttempt(state, {
            ...current,
            failureCode: current.failureCode ?? code ?? null,
            status: 'error',
          }, event.time, code)
        }
        const header = state.nextHeader
        const provider = typeof event.data.provider === 'string' && event.data.provider !== ''
          ? event.data.provider
          : (header?.provider ?? state.lastModel?.provider ?? '')
        const model = header?.model ?? state.lastModel?.model ?? ''
        const startMs = state.stepStart ?? header?.time ?? event.time
        return {
          ...state,
          requests: truncate([...state.requests, {
            provider,
            model,
            turn: typeof state.stepTurn === 'number' ? state.stepTurn : null,
            step: typeof state.stepNo === 'number' ? state.stepNo : null,
            startMs,
            firstTokenMs: null,
            endMs: Math.max(0, Math.round(event.time - startMs)),
            outputTokens: null,
            failureCode: code ?? null,
            status: 'error',
          }]),
          current: null,
          lastModel: { provider, model },
          open: false,
        }
      }
      case 'llm/retry-started': {
        // The retry is a fresh model request. Re-anchor latency timing so the
        // successful (or next failed) attempt is not charged for the earlier
        // failed attempt or the retry backoff.
        return { ...state, stepStart: event.time }
      }
      case 'assistant/message': {
        // One assembled message == one model request. Its own stream carries
        // the absolute first-token time and its usage carries output tokens.
        const header = state.nextHeader
        const prior = state.current
        // Prefer the current attempt's anchor (step/start, or
        // llm/retry-started for a retry).
        const startMs = state.stepStart ?? header?.time ?? prior?.startMs
        // The assembled message source carries the exact provider/model of
        // this call; fall back to the last request/header otherwise.
        const source = event.data.message?.source
        const sourceProvider = typeof source?.provider === 'string' && source.provider !== '' ? source.provider : undefined
        const sourceModel = typeof source?.model === 'string' && source.model !== '' ? source.model : undefined
        const record = recordFromStream(
          event.data.stream,
          event.time,
          event.data.usage,
          sourceProvider ?? header?.provider ?? prior?.provider ?? '',
          sourceModel ?? header?.model ?? prior?.model ?? '',
          startMs,
          // The assembled message carries the authoritative turn/step pair;
          // the step/start fold only fills in for a stop that skipped it.
          typeof event.data.turn === 'number' ? event.data.turn
            : (typeof state.stepTurn === 'number' ? state.stepTurn : prior?.turn),
          typeof event.data.step === 'number' ? event.data.step
            : (typeof state.stepNo === 'number' ? state.stepNo : prior?.step),
        )
        return {
          ...state,
          requests: truncate([...state.requests, record]),
          current: null,
          nextHeader: undefined,
          stepStart: undefined,
          lastModel: { provider: record.provider, model: record.model },
          open: false,
        }
      }
      case 'turn/end': {
        // A user stop closes the turn after an `assistant/attempt` that often
        // has an empty stream (no token, no finish). It still is a real model
        // request the user waited on and then cancelled — file it as
        // `interrupted` instead of dropping it.
        const current = state.current
        const reason = event.data.reason
        const userStop = reason?.kind === 'aborted' || reason?.kind === 'interrupted'
        if (current === null) return { ...state, stepStart: undefined, open: false }
        if (!userStop && current.firstTokenMs === null && current.failureCode === null) {
          // No model output in a normally closed turn: not a model request.
          return { ...state, current: null, stepStart: undefined, open: false }
        }
        return {
          ...state,
          requests: truncate([...state.requests, {
            ...current,
            endMs: Math.max(0, Math.round(event.time - current.startMs)),
            status: userStop && current.status !== 'error' ? 'interrupted' : current.status,
          }]),
          current: null,
          stepStart: undefined,
          open: false,
        }
      }
      default:
        return state
    }
  },
  wire: {
    viewSchema: { parse: (value) => stateParse(value) },
    view: state => ({
      requests: state.current === null ? state.requests : [...state.requests, state.current],
      open: state.open,
    }),
    summary: false,
  },
}

/**
 * Install the request-metrics projection. Timeout enforcement belongs to the
 * separate watchdog settings plugin.
 * @param ctx - plugin context.
 * @returns when the projection unit is registered and ready.
 */
export async function apply(ctx) {
  await ctx.sessionProjections.register(deepDiveRequestsDefinition)
}
