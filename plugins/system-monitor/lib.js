/**
 * Resource sampling and HTTP response helpers for the system monitor.
 *
 * The statistics come from `systeminformation`: `currentLoad()` owns the CPU
 * tick deltas and `mem()` owns the platform-specific memory accounting, so this
 * module only normalizes their answers into the wire shape the panel consumes.
 *
 * @module system-monitor/lib
 */
import { loadavg } from 'node:os'

/** How long one sample is reused before another collection starts, in milliseconds. */
export const SNAPSHOT_TTL_MS = 900

/** Upper bound on one collection; a stuck system call must not hold a request forever. */
export const SAMPLE_TIMEOUT_MS = 8_000

/** Coerce a value to a finite number, or zero. */
function number(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** Coerce a value to a non-negative byte count. */
function bytes(value) {
  return Math.max(0, number(value))
}

/** Keep a byte count only when the source reported a finite number. */
function optionalBytes(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : undefined
}

/** Coerce a value to a short display string. */
function text(value) {
  return typeof value === 'string' ? value.trim().slice(0, 200) : ''
}

/** Round to a fixed number of decimals. */
export function round(value, digits = 2) {
  const factor = 10 ** digits
  return Math.round(number(value) * factor) / factor
}

/** Clamp a percentage into `[0, 100]`. */
export function clampPercent(value) {
  return Math.min(100, Math.max(0, number(value)))
}

/** One percentage rounded for display. */
export function percent(value) {
  return round(clampPercent(value), 2)
}

/** Part of a whole as a clamped percentage; a zero total answers zero. */
export function ratioPercent(part, total) {
  const whole = number(total)
  return whole <= 0 ? 0 : clampPercent((number(part) / whole) * 100)
}

/**
 * Normalize one `systeminformation` collection into the panel's wire shape.
 * @param input - answers from `cpu()`, `osInfo()`, `currentLoad()`, `mem()`, `time()`, and raw load averages.
 * @param sampledAt - epoch milliseconds when collection started.
 * @returns a JSON-safe snapshot with every number finite and every percentage clamped.
 */
/** Normalize the host identity shared by every core sample. */
export function normalizeHost(osInfo, time) {
  return {
    hostname: text(osInfo?.hostname),
    platform: text(osInfo?.platform),
    distro: text(osInfo?.distro),
    release: text(osInfo?.release),
    kernel: text(osInfo?.kernel),
    arch: text(osInfo?.arch),
    uptimeSeconds: Math.max(0, Math.round(number(time?.uptime))),
    timezone: text(time?.timezone),
  }
}

/** Normalize the CPU half of a core sample. */
export function normalizeCpu(cpu, load, loadAverage) {
  const cores = Array.isArray(load?.cpus) ? load.cpus : []
  const averages = Array.isArray(loadAverage) ? loadAverage : []
  return {
    manufacturer: text(cpu?.manufacturer),
    brand: text(cpu?.brand),
    cores: Math.max(0, Math.round(number(cpu?.cores))) || cores.length,
    physicalCores: Math.max(0, Math.round(number(cpu?.physicalCores))),
    speedGHz: round(cpu?.speed, 2),
    load: {
      total: percent(load?.currentLoad),
      user: percent(load?.currentLoadUser),
      system: percent(load?.currentLoadSystem),
      idle: percent(load?.currentLoadIdle),
      average: round(averages[0], 2),
      five: round(averages[1], 2),
      fifteen: round(averages[2], 2),
    },
    perCore: cores.map(core => ({
      total: percent(core?.load),
      user: percent(core?.loadUser),
      system: percent(core?.loadSystem),
    })),
  }
}

/** Normalize the memory half of a core sample. */
export function normalizeMemory(mem) {
  return {
    total: bytes(mem?.total),
    used: bytes(mem?.used),
    active: optionalBytes(mem?.active),
    available: bytes(mem?.available),
    free: bytes(mem?.free),
    cached: bytes(mem?.cached),
    buffers: bytes(mem?.buffers),
    cache: bytes(mem?.buffcache),
    swapTotal: bytes(mem?.swaptotal),
    swapUsed: bytes(mem?.swapused),
    swapFree: bytes(mem?.swapfree),
  }
}

/** Normalize one complete core collection (kept for existing callers/tests). */
export function normalizeSnapshot({ cpu, osInfo, load, mem, time, loadAverage }, sampledAt) {
  return {
    sampledAt,
    host: normalizeHost(osInfo, time),
    cpu: normalizeCpu(cpu, load, loadAverage),
    memory: normalizeMemory(mem),
  }
}

/**
 * Wrap a collector in the shared TTL cache and one-underlying-call guard.
 *
 * @param options - collector, TTL, timeout, clock, and timer hooks.
 * @returns `{ snapshot, lastSnapshot, dispose }`.
 */
function createSingleSlotSampler({
  collect,
  ttlMs = SNAPSHOT_TTL_MS,
  timeoutMs = SAMPLE_TIMEOUT_MS,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  let cached
  let underlying
  let inFlight
  let disposed = false

  /** Reject a collection that outlives the timeout. */
  function withTimeout(promise) {
    return new Promise((resolve, reject) => {
      const timer = setTimer(() => {
        reject(new Error(`systeminformation did not answer within ${timeoutMs} ms`))
      }, timeoutMs)
      timer?.unref?.()
      promise.then(
        value => {
          clearTimer(timer)
          resolve(value)
        },
        error => {
          clearTimer(timer)
          reject(error)
        },
      )
    })
  }

  /** Read the current sample, reusing the cache and any collection already in flight. */
  function snapshot() {
    if (disposed) return Promise.reject(new Error('sampler is disposed'))
    if (cached !== undefined && now() - cached.sampledAt < ttlMs) return Promise.resolve(cached)
    if (underlying !== undefined) {
      if (inFlight !== undefined) return inFlight
      const busy = new Error('the previous sample is still running')
      busy.code = 'sample-busy'
      return Promise.reject(busy)
    }

    const attempt = collect()
    const settlement = attempt.settlement
    underlying = settlement
    const timed = withTimeout(attempt.result)
    inFlight = timed

    const release = () => {
      if (underlying !== settlement) return
      underlying = undefined
      if (inFlight === timed) inFlight = undefined
    }
    void settlement.then(release, release)
    void timed.then(
      () => {
        if (inFlight === timed) inFlight = undefined
      },
      () => {
        if (inFlight === timed) inFlight = undefined
      },
    )

    return timed.then(value => {
      if (!disposed) cached = value
      return value
    })
  }

  return {
    snapshot,
    lastSnapshot() {
      return cached
    },
    dispose() {
      disposed = true
      cached = undefined
      underlying = undefined
      inFlight = undefined
    },
  }
}

/**
 * Create a coalescing, short-lived snapshot cache.
 *
 * At most one collection runs at a time: the first request starts it, requests
 * inside the TTL reuse the last answer, and concurrent requests await the same
 * promise. A failed collection is not cached, so the next request retries.
 *
 * @param options - injectable `systeminformation`-like client and clock.
 * @returns the sampler surface used by the route and its tests.
 */
export function createSampler({
  si,
  loadAverage = () => [],
  ttlMs = SNAPSHOT_TTL_MS,
  timeoutMs = SAMPLE_TIMEOUT_MS,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  if (si === undefined || si === null) throw new TypeError('createSampler requires a systeminformation client')

  let staticValues

  /**
   * Start every raw call for one sample and return both the normalized result
   * and a settlement gate over all raw calls.
   *
   * The gate matters when the aggregate rejects early: a hanging `cpu()` or
   * `currentLoad()` must still hold the sampler's one underlying slot until it
   * settles, otherwise repeated timeouts would pile up raw calls.
   */
  function collect() {
    const raw = []

    /** Start one raw call and keep it for the settlement gate. */
    function track(operation) {
      let promise
      try {
        promise = Promise.resolve(operation())
      } catch (error) {
        promise = Promise.reject(error)
      }
      raw.push(promise)
      return promise
    }

    const staticInfo = staticValues !== undefined
      ? Promise.resolve(staticValues)
      : Promise.all([track(() => si.cpu()), track(() => si.osInfo())]).then(([cpu, osInfo]) => {
          const values = { cpu, osInfo }
          staticValues = values
          return values
        })
    const load = track(() => si.currentLoad())
    const mem = track(() => si.mem())
    const time = track(() => si.time())
    const settlement = Promise.allSettled(raw)
    const result = Promise.all([staticInfo, load, mem, time]).then(([info, loadValue, memValue, timeValue]) => normalizeSnapshot({
      ...info,
      load: loadValue,
      mem: memValue,
      time: timeValue,
      loadAverage: loadAverage(),
    }, now()))
    return { result, settlement }
  }

  const slot = createSingleSlotSampler({ collect, ttlMs, timeoutMs, now, setTimer, clearTimer })

  return {
    snapshot: slot.snapshot,
    lastSnapshot: slot.lastSnapshot,
    /** Start one collection without making its failure loud. */
    warm() {
      slot.snapshot().catch(() => {})
    },
    dispose() {
      slot.dispose()
      staticValues = undefined
    },
  }
}

/**
 * CPU-only core sampler. It never calls `mem()`, so a disabled memory metric
 * cannot fail or delay the CPU card.
 */
export function createCpuSampler({
  si,
  loadAverage = () => [],
  ttlMs = SNAPSHOT_TTL_MS,
  timeoutMs = SAMPLE_TIMEOUT_MS,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  if (si === undefined || si === null) throw new TypeError('createCpuSampler requires a systeminformation client')
  return createSingleSlotSampler({
    ttlMs,
    timeoutMs,
    now,
    setTimer,
    clearTimer,
    collect() {
      const raw = []
      const track = operation => {
        let promise
        try {
          promise = Promise.resolve(operation())
        } catch (error) {
          promise = Promise.reject(error)
        }
        raw.push(promise)
        return promise
      }
      const cpu = track(() => si.cpu())
      const osInfo = track(() => si.osInfo())
      const load = track(() => si.currentLoad())
      const time = track(() => si.time())
      const settlement = Promise.allSettled(raw)
      const result = Promise.all([cpu, osInfo, load, time]).then(([cpuValue, osValue, loadValue, timeValue]) => {
        const sampledAt = now()
        return {
          sampledAt,
          host: normalizeHost(osValue, timeValue),
          cpu: normalizeCpu(cpuValue, loadValue, loadAverage()),
        }
      })
      return { result, settlement }
    },
  })
}

/**
 * Memory-only core sampler. It never calls `currentLoad()` or `cpu()`, so a
 * broken CPU metric cannot fail or delay the memory card.
 */
export function createMemorySampler({
  si,
  ttlMs = SNAPSHOT_TTL_MS,
  timeoutMs = SAMPLE_TIMEOUT_MS,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  if (si === undefined || si === null) throw new TypeError('createMemorySampler requires a systeminformation client')
  return createSingleSlotSampler({
    ttlMs,
    timeoutMs,
    now,
    setTimer,
    clearTimer,
    collect() {
      const raw = []
      const track = operation => {
        let promise
        try {
          promise = Promise.resolve(operation())
        } catch (error) {
          promise = Promise.reject(error)
        }
        raw.push(promise)
        return promise
      }
      const osInfo = track(() => si.osInfo())
      const mem = track(() => si.mem())
      const time = track(() => si.time())
      const settlement = Promise.allSettled(raw)
      const result = Promise.all([osInfo, mem, time]).then(([osValue, memValue, timeValue]) => {
        const sampledAt = now()
        return {
          sampledAt,
          host: normalizeHost(osValue, timeValue),
          memory: normalizeMemory(memValue),
        }
      })
      return { result, settlement }
    },
  })
}

/** Answer one JSON document. */
export function sendJson(response, status, payload) {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  response.end(body)
}

/**
 * Build the `GET /dshx/system-monitor` handler.
 * @param options - the sampler to read and an optional logger for failures.
 * @returns an HTTP handler answering `{ ok: true, value: snapshot }`.
 */
export function createHandler({ sampler, logger = console } = {}) {
  return async function handler(request, response) {
    if (request.method !== 'GET') {
      sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'method not allowed' } })
      return
    }
    try {
      sendJson(response, 200, { ok: true, value: await sampler.snapshot() })
    } catch (error) {
      logger.error('system-monitor: snapshot failed', error)
      const busy = error?.code === 'sample-busy'
      sendJson(response, busy ? 503 : 500, {
        ok: false,
        error: busy
          ? { code: 'sample-busy', message: 'a sample is still running' }
          : { code: 'sample-failed', message: 'could not read system resources' },
      })
    }
  }
}
