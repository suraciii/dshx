/**
 * Disk mount normalization, selection, and sampling for the system monitor.
 *
 * `systeminformation.fsSize()` reports every mounted filesystem, including
 * pseudo filesystems such as `tmpfs` and `proc` and network shares such as
 * `nfs` and `cifs`. This module normalizes that answer into the panel's wire
 * shape, decides which mounts the panel shows by default, and caches one
 * collection per TTL so the route can read it cheaply.
 *
 * @module system-monitor/disk
 */

/** Filesystems whose storage lives on another host; matched case-insensitively. */
export const NETWORK_FS_TYPES = new Set([
  'cifs',
  'smbfs',
  'nfs',
  'nfs4',
  'sshfs',
  'fuse.sshfs',
  'afpfs',
  'webdav',
  'davfs',
  '9p',
  'glusterfs',
  'ceph',
  'fuse.rclone',
])

/** Kernel bookkeeping filesystems that never belong in the default mount list. */
export const PSEUDO_FS_TYPES = new Set([
  'tmpfs',
  'devtmpfs',
  'efivarfs',
  'squashfs',
  'proc',
  'sysfs',
  'cgroup',
  'cgroup2',
  'devpts',
  'mqueue',
  'hugetlbfs',
  'debugfs',
  'tracefs',
  'securityfs',
  'bpf',
  'autofs',
  'overlay',
])

/** One gibibyte: the smallest filesystem selected automatically. */
const GIB = 1024 ** 3

/** How long one disk sample is reused before another collection starts, in milliseconds. */
const DISK_SNAPSHOT_TTL_MS = 15_000

/** Upper bound on one `fsSize()` collection; a stuck call must not hold a request forever. */
const DISK_SAMPLE_TIMEOUT_MS = 8_000

/** Coerce a value to a finite number, or zero. */
function number(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** Coerce a value to a non-negative byte count. */
function bytes(value) {
  return Math.max(0, number(value))
}

/** Coerce a value to a short display string. */
function text(value) {
  return typeof value === 'string' ? value.trim().slice(0, 200) : ''
}

/** Clamp a percentage into `[0, 100]` and round it for display. */
function percent(value) {
  return Math.round(Math.min(100, Math.max(0, number(value))) * 100) / 100
}

/**
 * Classify one raw `fsSize()` entry by its filesystem type.
 * @param entry - one `systeminformation` filesystem entry, possibly malformed.
 * @returns `'network'` for a remote filesystem, otherwise `'local'`.
 */
export function classifyMount(entry) {
  return NETWORK_FS_TYPES.has(text(entry?.type).toLowerCase()) ? 'network' : 'local'
}

/**
 * Normalize the raw `fsSize()` answer into mount records.
 *
 * Entries without a mount point are dropped; the rest keep their input order.
 * Byte counts are non-negative and finite, and `use` is clamped to `[0, 100]`,
 * computed from `used / size` when the source did not report one.
 *
 * @param fsSize - the raw answer from `systeminformation.fsSize()`.
 * @returns every usable mount in input order.
 */
export function normalizeMounts(fsSize) {
  const entries = Array.isArray(fsSize) ? fsSize : []
  const mounts = []
  for (const entry of entries) {
    const path = typeof entry?.mount === 'string' ? entry.mount.trim() : ''
    if (path === '') continue
    const size = bytes(entry.size)
    const used = bytes(entry.used)
    const reported = typeof entry.use === 'number' && Number.isFinite(entry.use)
    mounts.push({
      path,
      fs: text(entry.fs),
      type: text(entry.type),
      size,
      used,
      available: bytes(entry.available),
      use: reported ? percent(entry.use) : percent(size > 0 ? (used / size) * 100 : 0),
      kind: classifyMount(entry),
      isRoot: path === '/',
    })
  }
  return mounts
}

/** Whether a normalized mount uses a pseudo filesystem. */
function isPseudo(mount) {
  return PSEUDO_FS_TYPES.has(typeof mount.type === 'string' ? mount.type.toLowerCase() : '')
}

/** Order the root filesystem first, then the rest by path. */
function rootFirst(mounts) {
  return [...mounts].sort((left, right) => {
    if (left.isRoot !== right.isRoot) return left.isRoot ? -1 : 1
    return left.path.localeCompare(right.path)
  })
}

/**
 * Pick the mounts the panel shows in automatic mode.
 *
 * Only local filesystems are kept. Pseudo filesystems and filesystems smaller
 * than one GiB are hidden, except that the root filesystem is always shown.
 *
 * @param mounts - normalized mounts.
 * @returns a new list with the root filesystem first and the rest sorted by path.
 */
export function autoMounts(mounts) {
  const list = Array.isArray(mounts) ? mounts : []
  return rootFirst(list.filter(mount =>
    mount.kind === 'local'
    && (mount.isRoot || !isPseudo(mount))
    && (mount.isRoot || mount.size >= GIB)))
}

/**
 * Resolve a user selection into mounts.
 *
 * `'auto'` and any non-array selection answer {@link autoMounts}. An array
 * keeps only the paths that exist, in selection order, deduplicated, with the
 * root filesystem first; paths that are missing or not strings are ignored.
 *
 * @param mounts - normalized mounts.
 * @param selection - `'auto'` or an array of mount paths.
 * @returns the selected mounts.
 */
export function selectMounts(mounts, selection) {
  const list = Array.isArray(mounts) ? mounts : []
  if (!Array.isArray(selection)) return autoMounts(list)
  const byPath = new Map()
  for (const mount of list) {
    if (!byPath.has(mount.path)) byPath.set(mount.path, mount)
  }
  const picked = []
  const seen = new Set()
  for (const path of selection) {
    if (typeof path !== 'string' || seen.has(path)) continue
    seen.add(path)
    const mount = byPath.get(path)
    if (mount !== undefined) picked.push(mount)
  }
  return rootFirst(picked)
}

/**
 * Create a TTL-cached, single-slot disk sampler around `si.fsSize()`.
 *
 * At most one raw call runs at a time: requests inside the TTL reuse the last
 * answer and concurrent requests await the same call. A failed call is not
 * cached, so the next request retries. A call that outlives the timeout answers
 * an error but keeps its slot until `fsSize()` actually settles; requests made
 * meanwhile answer `sample-busy` instead of stacking up more stuck calls.
 *
 * @param options - injectable `systeminformation`-like client, clock, and timers.
 * @returns the sampler surface used by the routes and their tests.
 */
export function createDiskSampler({
  si,
  ttlMs = DISK_SNAPSHOT_TTL_MS,
  timeoutMs = DISK_SAMPLE_TIMEOUT_MS,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  if (si === undefined || si === null || typeof si.fsSize !== 'function') {
    throw new TypeError('createDiskSampler requires a systeminformation client with fsSize()')
  }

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

  /** The error answered while a timed-out call still holds the only slot. */
  function busyError() {
    const error = new Error('the previous disk sample is still running')
    error.code = 'sample-busy'
    return error
  }

  /**
   * Read one disk sample, reusing the cache and any collection already in flight.
   * @returns `{ sampledAt, mounts }` with every mount normalized but unfiltered.
   */
  function snapshot() {
    if (disposed) return Promise.reject(new Error('disk sampler is disposed'))
    if (cached !== undefined && now() - cached.sampledAt < ttlMs) return Promise.resolve(cached)
    if (underlying !== undefined) {
      if (inFlight !== undefined) return inFlight
      return Promise.reject(busyError())
    }

    let raw
    try {
      raw = Promise.resolve(si.fsSize())
    } catch (error) {
      raw = Promise.reject(error)
    }

    // The settlement gate holds the one raw-call slot until the call settles,
    // even when its answer has already been abandoned by the timeout.
    const settlement = raw.then(() => undefined, () => undefined)
    underlying = settlement
    const result = raw.then(fsSize => ({ sampledAt: now(), mounts: normalizeMounts(fsSize) }))
    const timed = withTimeout(result)
    inFlight = timed

    // Only the raw call settling frees the slot; a timeout merely stops the
    // request sharing the abandoned call, so the slot stays taken.
    const releaseSlot = () => {
      if (underlying !== settlement) return
      underlying = undefined
      if (inFlight === timed) inFlight = undefined
    }
    const releaseRequest = () => {
      if (inFlight === timed) inFlight = undefined
    }
    void settlement.then(releaseSlot)
    void timed.then(releaseRequest, releaseRequest)

    return timed.then(value => {
      if (!disposed) cached = value
      return value
    })
  }

  /**
   * Ensure a sample exists and return its mounts.
   * @returns every normalized mount; failures propagate.
   */
  async function listMounts() {
    const sample = await snapshot()
    return sample.mounts
  }

  return {
    snapshot,
    listMounts,
    /** Read the last successful disk sample, or undefined. */
    lastSnapshot() {
      return cached
    },
    /** Stop accepting work; an in-flight collection settles without publishing. */
    dispose() {
      disposed = true
      cached = undefined
      underlying = undefined
      inFlight = undefined
    },
  }
}
