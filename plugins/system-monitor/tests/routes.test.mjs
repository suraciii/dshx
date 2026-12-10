import test from 'node:test'
import assert from 'node:assert/strict'

import { DEFAULT_PREFERENCES, normalizePreferences, validatePreferences } from '../preferences.js'
import { createPreferencesHandler, createSnapshotHandler } from '../routes.js'

/** One normalized mount with a valid local size. */
function mount(path, used, size = 10 * 1024 ** 3) {
  return {
    path,
    fs: '/dev/test',
    type: 'ext4',
    size,
    used,
    available: size - used,
    use: (used / size) * 100,
    kind: 'local',
    isRoot: path === '/',
  }
}

/** The core sampler shape the snapshot route consumes. */
function coreSample(cpuLoad = 12, memoryActive = 8 * 1024 ** 3) {
  return {
    sampledAt: 1700000000000,
    host: { hostname: 'pluto', distro: 'Ubuntu', release: '26.04', arch: 'x64', uptimeSeconds: 10 },
    cpu: { cores: 8, load: { total: cpuLoad, user: 5, system: 2, idle: 93, average: 0.4 }, perCore: [] },
    memory: { total: 16 * 1024 ** 3, active: memoryActive, used: memoryActive, available: 8 * 1024 ** 3 },
  }
}

/** The disk sampler shape the snapshot route consumes. */
function diskSample(mounts = [mount('/', 5 * 1024 ** 3), mount('/data', 9 * 1024 ** 3)]) {
  return { sampledAt: 1700000000100, mounts }
}

/** A preferences service backed by normalize/validate. */
function preferencesService(preferences = DEFAULT_PREFERENCES) {
  let current = normalizePreferences(preferences)
  let revision = 3
  return {
    async get() {
      return { preferences: current, revision, writable: true }
    },
    async save(next, expectedRevision) {
      const validation = validatePreferences(next)
      if (!validation.ok) {
        const error = new Error(validation.reason)
        error.code = 'invalid-preferences'
        throw error
      }
      if (expectedRevision !== undefined && expectedRevision !== revision) {
        const error = new Error('revision conflict')
        error.code = 'conflict'
        throw error
      }
      current = validation.value
      revision += 1
      return { preferences: current, revision }
    },
  }
}

/** Issue one fake request and resolve with the parsed JSON answer. */
function call(handler, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
    const request = {
      method,
      url,
      headers,
      async *[Symbol.asyncIterator]() {
        for (const chunk of chunks) yield chunk
      },
    }
    let status
    let responseHeaders
    const response = {
      writeHead(value, values) {
        status = value
        responseHeaders = values
      },
      end(payload) {
        try {
          resolve({ status, headers: responseHeaders, body: JSON.parse(String(payload ?? '')) })
        } catch (error) {
          reject(error)
        }
      },
    }
    Promise.resolve(handler(request, response)).catch(reject)
  })
}

const silentLogger = { error() {} }

test('snapshot returns only the selected sections and filters mounts', async () => {
  const core = { async snapshot() { return coreSample() } }
  const cpuOnly = {
    async snapshot() {
      const value = coreSample()
      return { sampledAt: value.sampledAt, host: value.host, cpu: value.cpu }
    },
  }
  const disk = { async snapshot() { return diskSample() } }
  const preferences = preferencesService({
    ...DEFAULT_PREFERENCES,
    metrics: ['cpu', 'disk'],
    disk: { mounts: ['/data'] },
    footer: { enabled: true, metrics: ['cpu'] },
  })
  const handler = createSnapshotHandler({ core, cpuOnly, disk, preferences, logger: silentLogger })
  const response = await call(handler)
  assert.equal(response.status, 200)
  const value = response.body.value
  assert.equal(value.version, 2)
  assert.equal(value.preferencesRevision, 3)
  assert.ok(value.sections.cpu !== undefined)
  assert.equal(value.sections.memory, undefined, 'a disabled metric is not returned')
  assert.deepEqual(value.sections.disk.mounts.map(item => item.path), ['/data'])
  assert.deepEqual(value.errors, {})
})

test('a disk failure leaves the CPU and memory sections available', async () => {
  const core = { async snapshot() { return coreSample() } }
  const disk = { async snapshot() { throw new Error('fsSize failed') } }
  const handler = createSnapshotHandler({
    core,
    disk,
    preferences: preferencesService(),
    logger: silentLogger,
  })
  const response = await call(handler)
  assert.equal(response.status, 200)
  const value = response.body.value
  assert.ok(value.sections.cpu !== undefined)
  assert.ok(value.sections.memory !== undefined)
  assert.equal(value.sections.disk, undefined)
  assert.equal(value.errors.disk.code, 'sample-failed')
})

test('a core failure keeps the disk section and reports per-metric errors', async () => {
  const core = { async snapshot() { throw new Error('currentLoad failed') } }
  const disk = { async snapshot() { return diskSample() } }
  const handler = createSnapshotHandler({
    core,
    disk,
    preferences: preferencesService(),
    logger: silentLogger,
  })
  const response = await call(handler)
  assert.equal(response.status, 200)
  const value = response.body.value
  assert.equal(value.sections.cpu, undefined)
  assert.equal(value.sections.memory, undefined)
  assert.ok(value.sections.disk !== undefined)
  assert.equal(value.errors.cpu.code, 'sample-failed')
  assert.equal(value.errors.memory.code, 'sample-failed')
  assert.equal(value.host.hostname.length > 0, true, 'a fallback host identity is returned')
})

test('a disk-only selection does not sample CPU or memory', async () => {
  let coreCalls = 0
  const core = {
    async snapshot() {
      coreCalls += 1
      return coreSample()
    },
  }
  const disk = { async snapshot() { return diskSample() } }
  const preferences = preferencesService({
    ...DEFAULT_PREFERENCES,
    metrics: ['disk'],
    footer: { enabled: true, metrics: ['disk'] },
  })
  const handler = createSnapshotHandler({ core, disk, preferences, logger: silentLogger })
  const response = await call(handler)
  assert.equal(coreCalls, 0)
  assert.ok(response.body.value.sections.disk !== undefined)
  assert.equal(response.body.value.sections.cpu, undefined)
  assert.equal(typeof response.body.value.sampledAt, 'number', 'disk-only snapshots have a real timestamp')
})

test('a CPU-only selection uses the CPU sampler and does not sample memory', async () => {
  let coreCalls = 0
  let memoryCalls = 0
  const core = { async snapshot() { coreCalls += 1; return coreSample() } }
  const cpuOnly = {
    async snapshot() {
      return {
        sampledAt: 1700000000100,
        host: { hostname: 'pluto' },
        cpu: coreSample().cpu,
      }
    },
  }
  const memoryOnly = { async snapshot() { memoryCalls += 1; return { memory: {} } } }
  const disk = { async snapshot() { return diskSample() } }
  const preferences = preferencesService({
    ...DEFAULT_PREFERENCES,
    metrics: ['cpu'],
    footer: { enabled: true, metrics: ['cpu'] },
  })
  const handler = createSnapshotHandler({
    core,
    cpuOnly,
    memoryOnly,
    disk,
    preferences,
    logger: silentLogger,
  })
  const response = await call(handler)
  assert.equal(response.status, 200)
  assert.equal(coreCalls, 0)
  assert.equal(memoryCalls, 0)
  assert.ok(response.body.value.sections.cpu !== undefined)
  assert.equal(response.body.value.sections.memory, undefined)
})

test('a slow disk section answers pending without hiding CPU and memory', async () => {
  const core = { async snapshot() { return coreSample() } }
  const disk = { snapshot() { return new Promise(() => {}) } }
  const handler = createSnapshotHandler({
    core,
    disk,
    preferences: preferencesService(),
    logger: silentLogger,
    sectionWaitMs: 5,
  })
  const started = Date.now()
  const response = await call(handler)
  assert.equal(response.status, 200)
  assert.ok(Date.now() - started < 500, 'the response is not held for the slow section')
  assert.ok(response.body.value.sections.cpu !== undefined)
  assert.ok(response.body.value.sections.memory !== undefined)
  assert.equal(response.body.value.errors.disk.code, 'sample-pending')
})

test('a pending section reuses its last successful sample', async () => {
  const core = { async snapshot() { return coreSample() } }
  const disk = {
    snapshot() { return new Promise(() => {}) },
    lastSnapshot() { return diskSample([mount('/', 1)]) },
  }
  const handler = createSnapshotHandler({
    core,
    disk,
    preferences: preferencesService(),
    logger: silentLogger,
    sectionWaitMs: 5,
  })
  const response = await call(handler)
  assert.equal(response.status, 200)
  assert.equal(response.body.value.sections.disk.mounts.length, 1)
  assert.equal(response.body.value.errors.disk, undefined)
})

test('snapshot rejects non-GET methods', async () => {
  const handler = createSnapshotHandler({
    core: { async snapshot() { return coreSample() } },
    disk: { async snapshot() { return diskSample() } },
    preferences: preferencesService(),
    logger: silentLogger,
  })
  const response = await call(handler, { method: 'POST' })
  assert.equal(response.status, 405)
})

test('preferences GET returns the current document and mount catalog', async () => {
  const preferences = preferencesService()
  const disk = { async listMounts() { return [mount('/', 1), mount('/data', 2)] } }
  const handler = createPreferencesHandler({ disk, preferences, logger: silentLogger })
  const response = await call(handler, { url: '/?mounts=1' })
  assert.equal(response.status, 200)
  assert.equal(response.body.value.revision, 3)
  assert.equal(response.body.value.preferences.metrics.length, 3)
  assert.equal(response.body.value.mounts.length, 2)
  assert.deepEqual(response.body.value.autoMounts, ['/', '/data'])
  assert.equal(response.body.value.writable, true)
})

test('preferences GET skips the mount catalog unless asked', async () => {
  let mountCalls = 0
  const preferences = preferencesService()
  const disk = {
    async listMounts() {
      mountCalls += 1
      return [mount('/', 1), mount('/data', 2)]
    },
  }
  const handler = createPreferencesHandler({ disk, preferences, logger: silentLogger })
  const plain = await call(handler)
  assert.equal(plain.status, 200)
  assert.equal(mountCalls, 0)
  assert.deepEqual(plain.body.value.mounts, [])
  assert.deepEqual(plain.body.value.autoMounts, [])

  const withMounts = await call(handler, { url: '/?mounts=1' })
  assert.equal(mountCalls, 1)
  assert.equal(withMounts.body.value.mounts.length, 2)
})

test('preferences PUT accepts a valid same-origin JSON body and increments revision', async () => {
  const preferences = preferencesService()
  const disk = { async listMounts() { return [] } }
  const handler = createPreferencesHandler({ disk, preferences, logger: silentLogger })
  const next = {
    ...DEFAULT_PREFERENCES,
    metrics: ['memory', 'disk'],
    footer: { enabled: true, metrics: ['memory'] },
  }
  const response = await call(handler, {
    method: 'PUT',
    headers: {
      host: 'dsh.local',
      origin: 'http://dsh.local',
      'content-type': 'application/json',
    },
    body: { preferences: next, revision: 3 },
  })
  assert.equal(response.status, 200)
  assert.equal(response.body.value.revision, 4)
  assert.deepEqual(response.body.value.preferences.metrics, ['memory', 'disk'])
  const current = await preferences.get()
  assert.equal(current.revision, 4)
})

test('preferences PUT refuses cross-origin, non-JSON, stale, and invalid writes', async () => {
  const preferences = preferencesService()
  const disk = { async listMounts() { return [] } }
  const handler = createPreferencesHandler({ disk, preferences, logger: silentLogger })
  const headers = { host: 'dsh.local', origin: 'http://dsh.local', 'content-type': 'application/json' }

  const crossOrigin = await call(handler, {
    method: 'PUT',
    headers: { ...headers, origin: 'http://evil.local' },
    body: { preferences: DEFAULT_PREFERENCES, revision: 3 },
  })
  assert.equal(crossOrigin.status, 403)

  const nonJson = await call(handler, {
    method: 'PUT',
    headers: { ...headers, 'content-type': 'text/plain' },
    body: { preferences: DEFAULT_PREFERENCES },
  })
  assert.equal(nonJson.status, 415)

  const stale = await call(handler, {
    method: 'PUT',
    headers,
    body: { preferences: DEFAULT_PREFERENCES, revision: 2 },
  })
  assert.equal(stale.status, 409)

  const invalid = await call(handler, {
    method: 'PUT',
    headers,
    body: { preferences: { ...DEFAULT_PREFERENCES, metrics: [] }, revision: 3 },
  })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.error.code, 'invalid-preferences')

  const noRevision = await call(handler, {
    method: 'PUT',
    headers,
    body: { preferences: DEFAULT_PREFERENCES },
  })
  assert.equal(noRevision.status, 400)
  assert.equal(noRevision.body.error.code, 'revision-required')
})


test('preferences PUT maps a busy lock to a retryable 503', async () => {
  const busy = new Error('another process is still writing preferences')
  busy.code = 'busy'
  const preferences = {
    async get() {
      return { preferences: normalizePreferences(DEFAULT_PREFERENCES), revision: 3, writable: true }
    },
    async save() {
      throw busy
    },
  }
  const disk = { async listMounts() { return [] } }
  const handler = createPreferencesHandler({ disk, preferences, logger: silentLogger })
  const response = await call(handler, {
    method: 'PUT',
    headers: { host: 'dsh.local', origin: 'http://dsh.local', 'content-type': 'application/json' },
    body: { preferences: DEFAULT_PREFERENCES, revision: 3 },
  })
  assert.equal(response.status, 503)
  assert.equal(response.body.error.code, 'preferences-busy')
})
