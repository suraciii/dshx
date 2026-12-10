/**
 * User display preferences for the system monitor.
 *
 * Preferences decide which resource metrics the panel shows, which mounts the
 * disk gauge reads, and what the sidebar footer summarises. They live in one
 * JSON document under `$DSH_HOME/system-monitor/preferences.json`; every read
 * and request body is passed through `normalizePreferences` or
 * `validatePreferences`, so neither the file nor the network is trusted.
 *
 * Writes are atomic (temporary file plus rename) and serialized, and every
 * document carries a revision that `save` compares before overwriting.
 *
 * @module system-monitor/preferences
 */
import { randomBytes } from 'node:crypto'
import { link, mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

/** Metrics the panel can display, in display order. */
export const METRICS = ['cpu', 'memory', 'disk']

/** Metrics the compact footer can display, in display order. */
export const COMPACT_METRICS = ['cpu', 'memory', 'disk']

/** Newest preferences document version. */
const PREFERENCES_VERSION = 1

/** Most custom mounts one preference may list. */
const MAX_MOUNTS = 16

/** Longest accepted mount path, in characters. */
const MAX_MOUNT_LENGTH = 256

/** Characters a mount path may not contain. */
const MOUNT_FORBIDDEN = /[\0\n\r]/

/** Delay between attempts to acquire the cross-process write lock. */
const LOCK_RETRY_MS = 25

/** Maximum number of lock attempts before answering busy. */
const LOCK_ATTEMPTS = 200

/** Fresh value for a user who never saved preferences. */
export const DEFAULT_PREFERENCES = Object.freeze({
  version: PREFERENCES_VERSION,
  metrics: Object.freeze([...METRICS]),
  disk: Object.freeze({ mounts: 'auto' }),
  footer: Object.freeze({ enabled: true, metrics: Object.freeze(COMPACT_METRICS.slice(0, 2)) }),
})

/** True for a plain object; arrays and null are rejected. */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Copy one preference object so callers cannot mutate the service cache. */
function copyPreferences(preferences) {
  return {
    version: preferences.version,
    metrics: [...preferences.metrics],
    disk: {
      mounts: Array.isArray(preferences.disk.mounts) ? [...preferences.disk.mounts] : preferences.disk.mounts,
    },
    footer: { enabled: preferences.footer.enabled, metrics: [...preferences.footer.metrics] },
  }
}

/** Keep the known metrics from a list, in input order and without repeats. */
function normalizeMetrics(value) {
  const selected = []
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item !== 'string') continue
      const metric = item.trim()
      if (!METRICS.includes(metric) || selected.includes(metric)) continue
      selected.push(metric)
    }
  }
  return selected.length > 0 ? selected : [...DEFAULT_PREFERENCES.metrics]
}

/** Keep a custom mount list usable, or fall back to automatic discovery. */
function normalizeMounts(value) {
  if (value === 'auto' || value === undefined) return 'auto'
  if (!Array.isArray(value)) return 'auto'
  const mounts = []
  for (const item of value) {
    const mount = typeof item === 'string' ? item.trim() : ''
    if (mount.length === 0 || mount.length > MAX_MOUNT_LENGTH) continue
    if (MOUNT_FORBIDDEN.test(mount) || mounts.includes(mount)) continue
    mounts.push(mount)
    if (mounts.length === MAX_MOUNTS) break
  }
  return mounts.length > 0 ? mounts : 'auto'
}

/**
 * Pick fallback footer metrics from the selected metrics.
 *
 * The documented default is CPU and memory. When one of them was hidden the
 * remaining default still applies; if neither survives, the first compact
 * metric that does is shown, so an enabled footer always has a reading.
 */
function fallbackFooterMetrics(metrics) {
  const selected = new Set(metrics)
  const preferred = COMPACT_METRICS.filter(metric => (
    (metric === 'cpu' || metric === 'memory') && selected.has(metric)
  ))
  if (preferred.length > 0) return preferred
  const available = COMPACT_METRICS.find(metric => selected.has(metric))
  return available === undefined ? [] : [available]
}

/** Keep a valid enabled footer, or disable it; invalid entries fall back. */
function normalizeFooter(value, metrics) {
  const footer = isObject(value) ? value : {}
  if (footer.enabled === false) return { enabled: false, metrics: [] }

  const selected = new Set(metrics)
  const footerMetrics = []
  if (Array.isArray(footer.metrics)) {
    for (const item of footer.metrics) {
      if (typeof item !== 'string') continue
      const metric = item.trim()
      if (!COMPACT_METRICS.includes(metric) || !selected.has(metric) || footerMetrics.includes(metric)) continue
      footerMetrics.push(metric)
      if (footerMetrics.length === 2) break
    }
  }
  return {
    enabled: true,
    metrics: footerMetrics.length > 0 ? footerMetrics : fallbackFooterMetrics(metrics),
  }
}

/**
 * Coerce untrusted preferences into the canonical, safe shape.
 *
 * Invalid metrics, mounts, and footer entries are dropped rather than failing,
 * so reading a stale or hand-edited file always yields a usable value.
 *
 * @param input - untrusted value from a file or request.
 * @returns a fresh preferences object in canonical shape.
 */
export function normalizePreferences(input) {
  const source = isObject(input) ? input : {}
  const metrics = normalizeMetrics(source.metrics)
  const disk = isObject(source.disk) ? source.disk : {}
  return {
    version: PREFERENCES_VERSION,
    metrics,
    disk: { mounts: normalizeMounts(disk.mounts) },
    footer: normalizeFooter(source.footer, metrics),
  }
}

/** Build the failure half of a validation result. */
function invalid(reason) {
  return { ok: false, reason }
}

/**
 * Strictly validate a preferences payload, as used for writes.
 *
 * Unlike `normalizePreferences` nothing is silently repaired: the first
 * problem produces a human-readable reason so the caller can reject the
 * request and leave the stored preferences untouched.
 *
 * @param input - untrusted value from a request body.
 * @returns `{ ok: true, value }` with a fresh canonical object, or `{ ok: false, reason }`.
 */
export function validatePreferences(input) {
  if (!isObject(input)) return invalid('preferences must be an object')
  if (input.version !== undefined && input.version !== PREFERENCES_VERSION) {
    return invalid(`preferences.version must be ${PREFERENCES_VERSION}`)
  }

  if (!Array.isArray(input.metrics) || input.metrics.length === 0) {
    return invalid('preferences.metrics must be a non-empty array')
  }
  const seenMetrics = new Set()
  const metrics = []
  for (const item of input.metrics) {
    const metric = typeof item === 'string' ? item.trim() : ''
    if (!METRICS.includes(metric)) {
      return invalid(`preferences.metrics contains an unsupported metric: ${String(item)}`)
    }
    if (seenMetrics.has(metric)) {
      return invalid(`preferences.metrics contains a duplicate metric: ${metric}`)
    }
    seenMetrics.add(metric)
    metrics.push(metric)
  }

  let mounts = 'auto'
  if (input.disk !== undefined) {
    if (!isObject(input.disk)) return invalid('preferences.disk must be an object')
    if (input.disk.mounts !== undefined) {
      const value = input.disk.mounts
      if (value === 'auto') {
        mounts = 'auto'
      } else if (!Array.isArray(value)) {
        return invalid('preferences.disk.mounts must be "auto" or a list of mounts')
      } else if (value.length === 0) {
        return invalid('preferences.disk.mounts must not be empty')
      } else if (value.length > MAX_MOUNTS) {
        return invalid(`preferences.disk.mounts must contain at most ${MAX_MOUNTS} entries`)
      } else {
        const seenMounts = new Set()
        mounts = []
        for (const item of value) {
          if (typeof item !== 'string') {
            return invalid('preferences.disk.mounts entries must be strings')
          }
          const mount = item.trim()
          if (mount.length === 0) {
            return invalid('preferences.disk.mounts entries must not be empty')
          }
          if (mount.length > MAX_MOUNT_LENGTH) {
            return invalid(`preferences.disk.mounts entries must be at most ${MAX_MOUNT_LENGTH} characters`)
          }
          if (MOUNT_FORBIDDEN.test(mount)) {
            return invalid('preferences.disk.mounts entries must not contain NUL or newline characters')
          }
          if (seenMounts.has(mount)) {
            return invalid(`preferences.disk.mounts contains a duplicate mount: ${mount}`)
          }
          seenMounts.add(mount)
          mounts.push(mount)
        }
      }
    }
  }

  let footer = { enabled: true, metrics: fallbackFooterMetrics(metrics) }
  if (input.footer !== undefined) {
    if (!isObject(input.footer)) return invalid('preferences.footer must be an object')
    const enabled = input.footer.enabled === undefined ? true : input.footer.enabled
    if (typeof enabled !== 'boolean') {
      return invalid('preferences.footer.enabled must be a boolean')
    }
    if (!enabled) {
      if (input.footer.metrics !== undefined) {
        if (!Array.isArray(input.footer.metrics)) {
          return invalid('preferences.footer.metrics must be an array')
        }
        if (input.footer.metrics.length > 0) {
          return invalid('preferences.footer.metrics must be empty when the footer is disabled')
        }
      }
      footer = { enabled: false, metrics: [] }
    } else {
      let footerMetrics
      if (input.footer.metrics === undefined) {
        footerMetrics = fallbackFooterMetrics(metrics)
      } else {
        if (!Array.isArray(input.footer.metrics)) {
          return invalid('preferences.footer.metrics must be an array')
        }
        if (input.footer.metrics.length === 0) {
          return invalid('preferences.footer.metrics must contain 1 or 2 metrics when the footer is enabled')
        }
        if (input.footer.metrics.length > 2) {
          return invalid('preferences.footer.metrics must contain at most 2 metrics')
        }
        footerMetrics = []
        for (const item of input.footer.metrics) {
          const metric = typeof item === 'string' ? item.trim() : ''
          if (!COMPACT_METRICS.includes(metric)) {
            return invalid(`preferences.footer.metrics contains an unsupported metric: ${String(item)}`)
          }
          if (!seenMetrics.has(metric)) {
            return invalid(`preferences.footer.metrics metric is not selected in preferences.metrics: ${metric}`)
          }
          if (footerMetrics.includes(metric)) {
            return invalid(`preferences.footer.metrics contains a duplicate metric: ${metric}`)
          }
          footerMetrics.push(metric)
        }
      }
      footer = { enabled: true, metrics: footerMetrics }
    }
  }

  return {
    ok: true,
    value: { version: PREFERENCES_VERSION, metrics, disk: { mounts }, footer },
  }
}

/**
 * Resolve the preferences file for the active DSH home.
 * @returns `$DSH_HOME/system-monitor/preferences.json`, or the same path under `~/.dsh`.
 */
export function preferencesFile() {
  const configured = process.env.DSH_HOME
  const home = typeof configured === 'string' && configured.trim() !== ''
    ? configured.trim()
    : path.join(homedir(), '.dsh')
  return path.join(home, 'system-monitor', 'preferences.json')
}

/** Sleep for a short retry interval. */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** Read the PID written into a lock file, or undefined when it is not a lock. */
async function readLockPid(lockFile) {
  try {
    const text = await readFile(lockFile, 'utf8')
    const pid = Number.parseInt(text.trim(), 10)
    return Number.isInteger(pid) && pid > 0 ? pid : undefined
  } catch {
    return undefined
  }
}

/** Whether a process is still alive on this host. */
function processAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

/**
 * Atomically publish a PID-bearing lock file.
 *
 * The PID reaches the final path through a hard link, so a crash or a failed
 * write can never leave an empty lock that hides its owner. A lock created
 * here is removed by unlinking the final path.
 *
 * @param lockFile - final lock path.
 * @returns true when acquired, false when another owner holds it.
 */
async function publishLock(lockFile) {
  const temporary = `${lockFile}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temporary, `${process.pid}\n`, { mode: 0o600, flag: 'wx' })
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw codedError('unwritable', `could not write preferences lock: ${error.message}`, error)
  }
  try {
    await link(temporary, lockFile)
    return true
  } catch (error) {
    if (error?.code !== 'EEXIST') {
      throw codedError('unwritable', `could not acquire preferences lock: ${error.message}`, error)
    }
    return false
  } finally {
    await unlink(temporary).catch(() => {})
  }
}

/**
 * Acquire the short-lived guard used by one waiter when reclaiming a dead
 * owner's lock. An existing guard is never reclaimed here: two waiters must
 * not both enter the dead-lock cleanup path and unlink each other's new lock.
 * A guard left by a crash is cleared manually while DSH is stopped.
 */
async function acquireReclaimGuard(guardFile) {
  return publishLock(guardFile)
}

/**
 * Serialize one read-compare-write across processes with a sibling lock file.
 *
 * The lock is reclaimed only when its recorded PID is dead on this host, never
 * by age: a writer that is merely paused must keep its lock, or two writers
 * could both believe they own the critical section. A separate reclaim guard
 * makes sure only one waiter performs the dead-owner cleanup.
 *
 * @param file - preferences file whose directory holds the lock.
 * @param operation - critical section.
 * @param limits - optional attempt count and retry delay for tests.
 * @returns the operation result.
 */
async function withFileLock(file, operation, { attempts = LOCK_ATTEMPTS, retryMs = LOCK_RETRY_MS } = {}) {
  const directory = path.dirname(file)
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 })
  } catch (error) {
    throw codedError('unwritable', `could not create preferences directory: ${error.message}`, error)
  }
  const lockFile = `${file}.lock`
  const guardFile = `${lockFile}.reclaim`
  let acquired = false
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await publishLock(lockFile)) {
      acquired = true
      break
    }
    const owner = await readLockPid(lockFile)
    if (owner !== undefined && !processAlive(owner) && await acquireReclaimGuard(guardFile)) {
      try {
        const current = await readLockPid(lockFile)
        if (current === owner && !processAlive(current)) await unlink(lockFile).catch(() => {})
      } finally {
        await unlink(guardFile).catch(() => {})
      }
    }
    await sleep(retryMs)
  }
  if (!acquired) {
    throw codedError('busy', 'another process is still writing preferences')
  }
  try {
    return await operation()
  } finally {
    await unlink(lockFile).catch(() => {})
  }
}

/**
 * Read and interpret the stored document, falling back to defaults.
 *
 * A missing file is a normal first run. Unreadable, unparsable, or
 * structurally invalid files still answer defaults, but carry a warning so
 * the route can surface the problem without failing the page.
 *
 * @param file - absolute preferences path.
 * @returns cached shape `{ preferences, revision, warning? }`.
 */
async function readPreferences(file) {
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
      return { preferences: copyPreferences(DEFAULT_PREFERENCES), revision: 0 }
    }
    return {
      preferences: copyPreferences(DEFAULT_PREFERENCES),
      revision: 0,
      warning: `could not read preferences file: ${error.message}`,
    }
  }

  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    return {
      preferences: copyPreferences(DEFAULT_PREFERENCES),
      revision: 0,
      warning: `invalid preferences file: ${error.message}`,
    }
  }

  if (!isObject(parsed) || !isObject(parsed.preferences) || !Number.isSafeInteger(parsed.revision) || parsed.revision < 0) {
    return {
      preferences: copyPreferences(DEFAULT_PREFERENCES),
      revision: 0,
      warning: 'invalid preferences file: expected a version 1 document with revision and preferences',
    }
  }

  return { preferences: normalizePreferences(parsed.preferences), revision: parsed.revision }
}

/**
 * Write the document through a same-directory temporary file and rename.
 * The temporary file is always cleaned up when the write or rename fails.
 */
async function writePreferences(file, document) {
  const directory = path.dirname(file)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temporary = path.join(
    directory,
    `.${path.basename(file)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
  )
  try {
    await writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

/** Build a service error with a stable `code`. */
function codedError(code, message, cause) {
  const error = new Error(message)
  error.code = code
  if (cause !== undefined) error.cause = cause
  return error
}

/**
 * Create the preferences service used by the route.
 *
 * The first `get` reads and caches the file. Saves are queued behind each
 * other, strict-validate their payload before touching the disk, and compare
 * `expectedRevision` with the revision currently on disk so a stale writer
 * cannot clobber a newer document. The cache is updated by a successful save,
 * so a later `get` answers the new value without another disk read.
 *
 * @param options - `file` overrides the on-disk location (tests); defaults to `preferencesFile()`.
 * @returns `{ get, save, reload }` as described above.
 */
export function createPreferencesService({ file = preferencesFile(), lockAttempts = LOCK_ATTEMPTS, lockRetryMs = LOCK_RETRY_MS } = {}) {
  if (typeof file !== 'string' || file.length === 0) {
    throw new TypeError('createPreferencesService requires a file path')
  }

  let state
  let writable = true
  let queue = Promise.resolve()

  /** Load the document once; concurrent callers share the read. */
  function load() {
    if (state !== undefined) return Promise.resolve(state)
    if (loading === undefined) {
      loading = readPreferences(file).then(value => {
        if (state === undefined) state = value
        return state
      }).finally(() => {
        loading = undefined
      })
    }
    return loading
  }

  /** Deep copy the cached state for one answer. */
  function answer() {
    const value = {
      preferences: copyPreferences(state.preferences),
      revision: state.revision,
      writable,
    }
    if (state.warning !== undefined) value.warning = state.warning
    return value
  }

  /** Run one write operation behind the previous one. */
  function enqueue(operation) {
    const result = queue.then(operation)
    queue = result.then(() => {}, () => {})
    return result
  }

  /** Read the preferences from disk. The file is tiny and atomic rename makes this safe. */
  async function get() {
    state = await readPreferences(file)
    return answer()
  }

  /** Read the file again; kept for callers that want an explicit refresh. */
  async function reload() {
    await enqueue(async () => {
      state = await readPreferences(file)
    })
  }

  /**
   * Validate and store new preferences.
   * @param preferences - the full preferences payload to store.
   * @param expectedRevision - the revision the caller read; a mismatching number is a conflict.
   * @returns the stored `{ preferences, revision }`.
   */
  async function save(preferences, expectedRevision) {
    return enqueue(async () => {
      const validation = validatePreferences(preferences)
      if (!validation.ok) throw codedError('invalid-preferences', validation.reason)

      try {
        return await withFileLock(file, async () => {
          const current = await readPreferences(file)
          if (typeof expectedRevision === 'number' && expectedRevision !== current.revision) {
            // Keep the cached answer in step with the writer that won, so
            // reopening the editor after a conflict reads the new revision.
            state = { preferences: current.preferences, revision: current.revision }
            throw codedError(
              'conflict',
              `preferences changed: expected revision ${expectedRevision}, current revision ${current.revision}`,
            )
          }

          const revision = current.revision + 1
          const value = validation.value
          try {
            await writePreferences(file, { version: PREFERENCES_VERSION, revision, preferences: value })
          } catch (error) {
            throw codedError('unwritable', `could not write preferences: ${error.message}`, error)
          }
          writable = true
          state = { preferences: copyPreferences(value), revision }
          return { preferences: copyPreferences(value), revision }
        }, { attempts: lockAttempts, retryMs: lockRetryMs })
      } catch (error) {
        if (error?.code === 'unwritable') writable = false
        throw error
      }
    })
  }

  return { get, save, reload }
}
