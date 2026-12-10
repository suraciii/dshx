/**
 * HTTP handlers for the configurable system monitor.
 *
 * The snapshot endpoint answers only the sections selected in the user's
 * preferences, so a disabled disk never starts `fsSize()` and a disk failure
 * never hides the live CPU and memory cards. Preferences are edited through a
 * separate authenticated route backed by the plugin-owned JSON file.
 *
 * @module system-monitor/routes
 */
import { arch, hostname, platform, release, uptime } from 'node:os'

import { autoMounts, selectMounts } from './disk.js'
import { sendJson } from './lib.js'

/** Largest preferences request body accepted, in bytes. */
export const MAX_PREFERENCES_BYTES = 16 * 1024

/** How long one snapshot waits for a section before answering a pending marker. */
export const SECTION_WAIT_MS = 1500

/** One rejected request with its HTTP status and stable code. */
class HttpError extends Error {
  /**
   * @param status - HTTP status to answer with.
   * @param code - stable machine-readable error code.
   * @param message - human-readable reason.
   */
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** Reject a cross-origin mutation; the browser session stays the authority. */
function requireSameOrigin(request) {
  const origin = request.headers.origin
  if (origin === undefined) return
  let host
  try {
    host = new URL(origin).host
  } catch {
    throw new HttpError(403, 'forbidden-origin', 'origin is not allowed')
  }
  if (host !== request.headers.host) throw new HttpError(403, 'forbidden-origin', 'origin is not allowed')
}

/** Reject mutations that are not JSON, which also blocks cross-site form posts. */
function requireJson(request) {
  const type = request.headers['content-type'] ?? ''
  const media = type.split(';', 1)[0].trim().toLowerCase()
  if (media !== 'application/json') {
    throw new HttpError(415, 'unsupported-media-type', 'content-type must be application/json')
  }
}

/** Read a bounded JSON request body. */
async function readJson(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_PREFERENCES_BYTES) throw new HttpError(413, 'too-large', 'request body is too large')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'invalid-json', 'request body must be JSON')
  }
}

/** Answer one expected request failure, or log and answer a generic 500. */
function sendError(response, error, logger) {
  if (error instanceof HttpError) {
    sendJson(response, error.status, { ok: false, error: { code: error.code, message: error.message } })
    return
  }
  logger.error('system-monitor: request failed', error)
  sendJson(response, 500, { ok: false, error: { code: 'internal', message: 'internal error' } })
}

/** The minimal host identity used when the core sampler is unavailable. */
function fallbackHost() {
  return {
    hostname: hostname(),
    platform: platform(),
    distro: '',
    release: '',
    kernel: release(),
    arch: arch(),
    uptimeSeconds: Math.max(0, Math.round(uptime())),
    timezone: '',
  }
}

/** Turn one sampler failure into the section error shape. */
function sectionFailure(error) {
  const busy = error?.code === 'sample-busy'
  return {
    code: busy ? 'sample-busy' : 'sample-failed',
    message: busy ? 'a sample is still running' : 'sample failed',
  }
}

/** Settle one section without rejecting the whole snapshot. */
async function settle(operation) {
  try {
    return { value: await operation() }
  } catch (error) {
    return { error }
  }
}

/**
 * Wait at most `waitMs` for one sampler. A slow sampler answers pending, but a
 * previously successful sample is returned instead so an established panel
 * does not regress to a loading state on every refresh.
 */
async function sampleSection(sampler, waitMs) {
  const result = await settleWithin(() => sampler.snapshot(), waitMs)
  if (result.pending === true) {
    const last = sampler.lastSnapshot?.()
    if (last !== undefined) return { value: last }
  }
  return result
}

/** Wait at most `waitMs`; used by {@link sampleSection}. */
async function settleWithin(operation, waitMs) {
  let timer
  const pending = new Promise(resolve => {
    timer = setTimeout(() => resolve({ pending: true }), waitMs)
    timer?.unref?.()
  })
  const settled = settle(operation)
  const answer = await Promise.race([settled, pending])
  clearTimeout(timer)
  return answer
}

/**
 * Build the snapshot handler.
 * @param options - core/disk samplers, preferences service, and logger.
 * @returns a GET-only HTTP handler for the enabled sections.
 */
export function createSnapshotHandler({
  core,
  cpuOnly,
  memoryOnly,
  disk,
  preferences,
  logger = console,
  sectionWaitMs = SECTION_WAIT_MS,
} = {}) {
  return async function handler(request, response) {
    if (request.method !== 'GET') {
      sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'method not allowed' } })
      return
    }
    try {
      const state = await preferences.get()
      const selected = new Set(state.preferences.metrics)
      const needsCore = selected.has('cpu') || selected.has('memory')
      const wantsCpu = selected.has('cpu')
      const wantsMemory = selected.has('memory')
      const needsDisk = selected.has('disk')
      const coreSampler = wantsCpu && wantsMemory ? core : wantsCpu ? cpuOnly : memoryOnly

      const [coreResult, diskResult] = await Promise.all([
        needsCore ? sampleSection(coreSampler, sectionWaitMs) : Promise.resolve({ value: undefined }),
        needsDisk ? sampleSection(disk, sectionWaitMs) : Promise.resolve({ value: undefined }),
      ])

      const sections = {}
      const errors = {}
      let host = fallbackHost()
      let sampledAt

      if (coreResult.pending === true) {
        if (selected.has('cpu')) errors.cpu = { code: 'sample-pending', message: 'sample is still running' }
        if (selected.has('memory')) errors.memory = { code: 'sample-pending', message: 'sample is still running' }
      } else if (coreResult.error !== undefined) {
        if (selected.has('cpu')) errors.cpu = sectionFailure(coreResult.error)
        if (selected.has('memory')) errors.memory = sectionFailure(coreResult.error)
      } else if (coreResult.value !== undefined) {
        const coreValue = coreResult.value
        if (selected.has('cpu')) sections.cpu = coreValue.cpu
        if (selected.has('memory')) sections.memory = coreValue.memory
        host = coreValue.host
        sampledAt = coreValue.sampledAt
      }

      if (diskResult.pending === true) {
        errors.disk = { code: 'sample-pending', message: 'sample is still running' }
      } else if (diskResult.error !== undefined) {
        errors.disk = sectionFailure(diskResult.error)
      } else if (diskResult.value !== undefined) {
        sections.disk = {
          sampledAt: diskResult.value.sampledAt,
          mounts: selectMounts(diskResult.value.mounts, state.preferences.disk.mounts),
        }
        sampledAt = sampledAt === undefined
          ? diskResult.value.sampledAt
          : Math.max(sampledAt, diskResult.value.sampledAt)
      }

      sendJson(response, 200, {
        ok: true,
        value: {
          version: 2,
          ...(sampledAt === undefined ? {} : { sampledAt }),
          preferencesRevision: state.revision,
          host,
          sections,
          errors,
        },
      })
    } catch (error) {
      sendError(response, error, logger)
    }
  }
}

/**
 * Build the preferences handler.
 * @param options - disk sampler for the mount catalog and the preferences service.
 * @returns a GET/PUT HTTP handler.
 */
export function createPreferencesHandler({ disk, preferences, logger = console }) {
  return async function handler(request, response) {
    try {
      if (request.method === 'GET') {
        const url = new URL(request.url ?? '/', 'http://dsh.internal')
        const includeMounts = url.searchParams.get('mounts') === '1'
        // Opening the editor is also the point where a document written by
        // another DSH process should be picked up.
        if (includeMounts) await preferences.reload?.()
        const state = await preferences.get()
        let mounts = []
        let auto = []
        let warning
        if (includeMounts) {
          try {
            mounts = await disk.listMounts()
            auto = autoMounts(mounts).map(mount => mount.path)
          } catch (error) {
            warning = 'mounts-unavailable'
            logger.error('system-monitor: mount catalog failed', error)
          }
        }
        sendJson(response, 200, {
          ok: true,
          value: {
            preferences: state.preferences,
            revision: state.revision,
            writable: state.writable,
            mounts,
            autoMounts: auto,
            ...(warning === undefined ? {} : { warning }),
          },
        })
        return
      }

      if (request.method !== 'PUT') {
        sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'method not allowed' } })
        return
      }

      requireSameOrigin(request)
      requireJson(request)
      const body = await readJson(request)
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'invalid-body', 'body must be an object')
      }
      if (body.preferences === null || typeof body.preferences !== 'object' || Array.isArray(body.preferences)) {
        throw new HttpError(400, 'invalid-body', 'preferences must be an object')
      }
      const revision = body.revision
      if (!Number.isInteger(revision) || revision < 0) {
        throw new HttpError(400, 'revision-required', 'revision must be a non-negative integer')
      }
      let saved
      try {
        saved = await preferences.save(body.preferences, revision)
      } catch (error) {
        if (error?.code === 'conflict') throw new HttpError(409, 'conflict', 'preferences changed in another editor')
        if (error?.code === 'invalid-preferences') throw new HttpError(400, 'invalid-preferences', error.message)
        if (error?.code === 'busy') throw new HttpError(503, 'preferences-busy', 'preferences are being written; retry')
        throw error
      }
      sendJson(response, 200, {
        ok: true,
        value: { preferences: saved.preferences, revision: saved.revision },
      })
    } catch (error) {
      sendError(response, error, logger)
    }
  }
}
