import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
let entry
vm.runInContext(source, vm.createContext({
  window: {
    __ModuleLoader__: {
      load(value) {
        entry = value
      },
    },
  },
  console,
  fetch: async () => {
    throw new Error('fetch should not run in tests')
  },
  setInterval,
  clearInterval,
  setTimeout,
  clearTimeout,
  AbortController,
}))
assert.equal(entry?.id, '@dshx/system-monitor', 'the client registers the package id')
const exported = entry.factory(() => ({ createElement() {} }))
const {
  appendHistory,
  clampPercent,
  createMetricsStore,
  createPreferencesStore,
  defaultPreferences,
  footerMetricEntries,
  formatBytes,
  formatUptime,
  memoryPercent,
  metricPercent,
  mountPercent,
  normalizeClientPreferences,
  worstMount,
  sparklinePath,
  toneFor,
  usedBytes,
} = exported.internals

/** A minimal wire snapshot for store tests. */
function snapshot(cpuLoad = 10, active = 20 * 1024 ** 3, total = 64 * 1024 ** 3, diskMounts = undefined) {
  return {
    version: 2,
    sampledAt: Date.now(),
    preferencesRevision: 1,
    host: { hostname: 'pluto', uptimeSeconds: 90 },
    sections: {
      cpu: { cores: 32, speedGHz: 2.5, load: { total: cpuLoad, user: 5, system: 2, idle: 93, average: 0.4 }, perCore: [] },
      memory: { total, active, used: active, available: total - active },
      ...(diskMounts === undefined ? {} : { disk: { sampledAt: Date.now(), mounts: diskMounts } }),
    },
    errors: {},
  }
}

test('bytes render in binary units with one decimal for gigabytes', () => {
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(1024), '1 KB')
  assert.equal(formatBytes(512 * 1024 ** 2), '512 MB')
  assert.equal(formatBytes(1024 ** 3), '1 GB')
  assert.equal(formatBytes(1.5 * 1024 ** 3), '1.5 GB')
  assert.equal(formatBytes(Number.NaN), '0 B')
})

test('memory use is the working set, with a fallback only when active is absent', () => {
  assert.equal(usedBytes({ active: 20, used: 55 }), 20)
  assert.equal(usedBytes({ active: 0, used: 55 }), 0, 'a reported zero working set is valid')
  assert.equal(usedBytes({ used: 55 }), 55)
  assert.equal(usedBytes({}), 0)
  assert.equal(memoryPercent({ active: 16, total: 64 }), 25)
  assert.equal(memoryPercent({ active: 1, total: 0 }), 0)
})

test('percentages clamp and tones follow the thresholds', () => {
  assert.equal(clampPercent(-1), 0)
  assert.equal(clampPercent(101), 100)
  assert.equal(toneFor(10), 'normal')
  assert.equal(toneFor(70), 'warn')
  assert.equal(toneFor(90), 'critical')
})

test('history keeps a bounded tail and clamps values', () => {
  const history = appendHistory({ cpu: [1], memory: [2] }, snapshot(120, 32 * 1024 ** 3, 64 * 1024 ** 3), 2)
  assert.deepEqual([...history.cpu], [1, 100])
  assert.deepEqual([...history.memory], [2, 50])
  const bounded = appendHistory({ cpu: [1, 2], memory: [3, 4] }, snapshot(10), 2)
  assert.deepEqual([...bounded.cpu], [2, 10])
  assert.deepEqual([...bounded.memory], [4, 31.25])
})

test('the sparkline path is flat for one point and maps 0..100 into the box', () => {
  assert.equal(sparklinePath([50], 100, 34, 2), 'M0.00 17.00 L100.00 17.00')
  assert.equal(sparklinePath([0, 100], 100, 34, 2), 'M0.00 32.00 L100.00 2.00')
  assert.equal(sparklinePath([], 100, 34, 2), 'M0.00 32.00 L100.00 32.00')
})

test('uptime picks at most two localized units', () => {
  const t = (key, params) => `${key}:${params.n}`
  assert.equal(formatUptime(90, t), 'durationMinutes:1')
  assert.equal(formatUptime(3 * 86400 + 4 * 3600, t), 'durationDays:3 durationHours:4')
  assert.equal(formatUptime(0, t), 'durationSeconds:0')
})

test('the store publishes a ready sample and keeps history', async () => {
  const store = createMetricsStore({ request: async () => snapshot(12), intervalMs: 1000 })
  const seen = []
  const unsubscribe = store.subscribe(() => seen.push(store.getSnapshot()))
  await store.refresh()
  const state = store.getSnapshot()
  assert.equal(state.status, 'ready')
  assert.equal(state.value.sections.cpu.load.total, 12)
  assert.equal(state.history.cpu.length, 1)
  assert.ok(state.updatedAt > 0)
  assert.equal(seen.length, 1)
  unsubscribe()
  store.dispose()
})

test('a failed refresh keeps the last sample and reports a stale state', async () => {
  let attempts = 0
  const store = createMetricsStore({
    request: async () => {
      attempts += 1
      if (attempts === 1) return snapshot(10)
      throw new Error('host unreachable')
    },
    intervalMs: 1000,
  })
  await store.refresh()
  await store.refresh()
  const stale = store.getSnapshot()
  assert.equal(stale.status, 'stale')
  assert.equal(stale.value.sections.cpu.load.total, 10, 'the previous sample stays visible')
  assert.equal(stale.error.message, 'host unreachable')
  assert.equal(stale.history.cpu.length, 1)

  let recoveryAttempts = 0
  const store2 = createMetricsStore({
    request: async () => {
      recoveryAttempts += 1
      if (recoveryAttempts === 1) throw new Error('first failure')
      return snapshot(22)
    },
    intervalMs: 1000,
  })
  await store2.refresh()
  assert.equal(store2.getSnapshot().status, 'error')
  await store2.refresh()
  assert.equal(store2.getSnapshot().status, 'ready')
  assert.equal(store2.getSnapshot().error, undefined)
  assert.equal(store2.getSnapshot().history.cpu[0], 22)
  store.dispose()
  store2.dispose()
})

test('concurrent refreshes share one request', async () => {
  let requests = 0
  let release
  const blocked = new Promise(resolve => {
    release = resolve
  })
  const store = createMetricsStore({
    request: async () => {
      requests += 1
      await blocked
      return snapshot(5)
    },
    intervalMs: 1000,
  })
  const first = store.refresh()
  const second = store.refresh()
  await Promise.resolve()
  assert.equal(requests, 1)
  release()
  await Promise.all([first, second])
  assert.equal(store.getSnapshot().status, 'ready')
  store.dispose()
})


test('stopping aborts the in-flight request and restarting fetches fresh data', async () => {
  let requests = 0
  let rejectFirst
  let resolveSecond
  const store = createMetricsStore({
    request: async () => {
      requests += 1
      if (requests === 1) {
        return new Promise((resolve, reject) => {
          rejectFirst = reject
        })
      }
      return new Promise(resolve => {
        resolveSecond = resolve
      })
    },
    intervalMs: 100000,
  })
  store.start()
  await Promise.resolve()
  assert.equal(requests, 1)

  store.stop()
  store.start()
  assert.equal(requests, 2, 'a fresh subscriber does not join the aborted request')
  rejectFirst(new Error('late failure'))
  resolveSecond(snapshot(7))
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(store.getSnapshot().status, 'ready')
  assert.equal(store.getSnapshot().value.sections.cpu.load.total, 7)
  store.stop()
  store.dispose()
})

test('a coded failure is kept for the localized error panel', async () => {
  const failure = new Error('collection failed')
  failure.code = 'sample-failed'
  const store = createMetricsStore({
    request: async () => {
      throw failure
    },
    intervalMs: 1000,
  })
  await store.refresh()
  assert.equal(store.getSnapshot().status, 'error')
  assert.equal(store.getSnapshot().error.code, 'sample-failed')
  assert.equal(store.getSnapshot().error.message, 'collection failed')
  store.dispose()
})


test('each activation owns a fresh polling store', () => {
  const ReactStub = {
    Fragment: 'fragment',
    createElement(type, props, ...children) {
      return { type, props, children }
    },
    useState(value) {
      return [value, () => {}]
    },
    useEffect() {},
    useCallback(callback) {
      return callback
    },
  }
  let entry
  vm.runInContext(source, vm.createContext({
    window: {
      __ModuleLoader__: {
        load(value) {
          entry = value
        },
      },
    },
    console,
    fetch: async () => {
      throw new Error('fetch should not run in tests')
    },
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
    AbortController,
  }))
  const exported = entry.factory(() => ReactStub)

  const registrations = []
  const cleanups = []
  const ctx = {
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return () => {}
    },
    locale: {
      register() {
        return () => {}
      },
      bind() {
        return key => key
      },
    },
    slots: {
      inject(name, callback) {
        callback()
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    layout: { selectPanel() {} },
  }

  /** Read the stores a slot wrapper hands to its component. */
  function storesOf(name) {
    const registration = registrations.find(entry => entry.options.name === name)
    assert.ok(registration !== undefined, `${name} is registered`)
    const element = registration.component({ t: key => key })
    return element.props
  }

  exported.apply(ctx)
  const first = storesOf('main')
  assert.ok(first.metricsStore !== undefined, 'the panel receives a metrics store')
  assert.ok(first.preferencesStore !== undefined, 'the panel receives a preferences store')
  for (const dispose of cleanups) dispose()

  registrations.length = 0
  cleanups.length = 0
  exported.apply(ctx)
  const second = storesOf('main')
  assert.ok(second.metricsStore !== undefined)
  assert.notEqual(second.metricsStore, first.metricsStore, 'reactivation must not reuse the disposed metrics store')
  assert.notEqual(second.preferencesStore, first.preferencesStore, 'reactivation must not reuse the disposed preferences store')
  const footer = storesOf('sidebar.footer.action')
  assert.equal(footer.metricsStore, second.metricsStore, 'both slots share the activation metrics store')
  assert.equal(footer.preferencesStore, second.preferencesStore, 'both slots share the activation preferences store')
})

test('client preferences normalize metrics, custom mounts, and footer choices', () => {
  const defaults = defaultPreferences()
  assert.deepEqual([...defaults.metrics], ['cpu', 'memory', 'disk'])

  const custom = normalizeClientPreferences({
    metrics: ['disk', 'bogus'],
    disk: { mounts: ['/data', '/data', ' / '] },
    footer: { enabled: true, metrics: ['disk', 'memory'] },
  })
  assert.deepEqual([...custom.metrics], ['disk'])
  assert.deepEqual([...custom.disk.mounts], ['/data', '/'])
  assert.deepEqual([...custom.footer.metrics], ['disk'])

  const draftEmpty = normalizeClientPreferences({ metrics: ['disk'], disk: { mounts: [] } }, { draft: true })
  assert.deepEqual([...draftEmpty.disk.mounts], [], 'the editor keeps an empty custom selection for validation')
  const savedEmpty = normalizeClientPreferences({ metrics: ['disk'], disk: { mounts: [] } })
  assert.equal(savedEmpty.disk.mounts, 'auto')

  const noFooter = normalizeClientPreferences({ metrics: ['cpu'], footer: { enabled: false, metrics: ['cpu'] } })
  assert.equal(noFooter.footer.enabled, false)
  assert.deepEqual([...noFooter.footer.metrics], [])
})

test('disks contribute their worst mount to cards and the footer', () => {
  const mounts = [
    { path: '/', size: 100, used: 50, available: 50, use: 50, isRoot: true, kind: 'local' },
    { path: '/data', size: 100, used: 95, available: 5, use: 95, isRoot: false, kind: 'local' },
    { path: '/net', size: 100, used: 10, available: 90, use: 10, isRoot: false, kind: 'network' },
  ]
  assert.equal(mountPercent(mounts[0]), 50)
  assert.equal(mountPercent({ size: 100, used: 25 }), 25)
  assert.equal(metricPercent('disk', snapshot(10, 1, 2, mounts)), 95)
  assert.equal(worstMount(mounts)?.path, '/data')
  assert.equal(worstMount([]), undefined)
  const prefs = normalizeClientPreferences({
    metrics: ['cpu', 'disk'],
    disk: { mounts: ['/', '/data'] },
    footer: { enabled: true, metrics: ['disk'] },
  })
  const entries = footerMetricEntries(prefs, snapshot(30, 1, 2, mounts))
  assert.equal(entries.length, 1)
  assert.equal(entries[0].id, 'disk')
  assert.equal(entries[0].percent, 95)
  assert.equal(footerMetricEntries({ ...prefs, footer: { enabled: false, metrics: [] } }, snapshot()).length, 0)
})

test('the preferences store loads once and publishes saved values', async () => {
  let loads = 0
  let saved
  const store = createPreferencesStore({
    request: async () => {
      loads += 1
      return {
        preferences: { ...defaultPreferences(), metrics: ['memory', 'disk'], footer: { enabled: true, metrics: ['memory'] } },
        revision: 4,
        writable: true,
        mounts: [{ path: '/', kind: 'local', isRoot: true }],
      }
    },
    save: async (preferences, revision) => {
      saved = { preferences, revision }
      return { preferences, revision: revision + 1 }
    },
  })
  await Promise.all([store.load(), store.load()])
  assert.equal(loads, 1, 'concurrent mounts share one load')
  assert.equal(store.getSnapshot().status, 'ready')
  assert.equal(store.getSnapshot().revision, 4)
  assert.deepEqual([...store.getSnapshot().preferences.metrics], ['memory', 'disk'])

  const next = { ...defaultPreferences(), metrics: ['cpu'] }
  await store.save(next, 4)
  assert.equal(saved.revision, 4)
  assert.equal(store.getSnapshot().revision, 5)
  assert.deepEqual([...store.getSnapshot().preferences.metrics], ['cpu'])
  store.dispose()
})


test('preferences store ignores a load that resolves after a save', async () => {
  let resolveLoad
  const store = createPreferencesStore({
    request: () => new Promise(resolve => {
      resolveLoad = resolve
    }),
    save: async (preferences, revision) => ({ preferences, revision: revision + 1 }),
  })
  const loading = store.load()
  await Promise.resolve()
  await store.save(defaultPreferences(), 0)
  resolveLoad({
    preferences: { ...defaultPreferences(), metrics: ['memory'], footer: { enabled: true, metrics: ['memory'] } },
    revision: 1,
    writable: true,
    mounts: [],
    autoMounts: [],
  })
  await loading
  assert.equal(store.getSnapshot().revision, 1)
  assert.deepEqual([...store.getSnapshot().preferences.metrics], ['cpu', 'memory', 'disk'])
  store.dispose()
})

test('preferences store loads the mount catalog on demand', async () => {
  const calls = []
  const store = createPreferencesStore({
    request: async options => {
      calls.push(options)
      if (options?.mounts === true) {
        return {
          preferences: {
            ...defaultPreferences(),
            metrics: ['disk'],
            disk: { mounts: ['/data'] },
            footer: { enabled: true, metrics: ['disk'] },
          },
          revision: 2,
          writable: true,
          mounts: [{ path: '/data', kind: 'local', use: 50 }],
          autoMounts: ['/data'],
        }
      }
      return {
        preferences: defaultPreferences(),
        revision: 0,
        writable: true,
        mounts: [],
        autoMounts: [],
      }
    },
  })
  await store.load()
  assert.equal(store.getSnapshot().mountsStatus, 'idle')
  await store.loadWithMounts()
  assert.equal(calls[1].mounts, true)
  assert.equal(store.getSnapshot().mountsStatus, 'ready')
  assert.deepEqual(store.getSnapshot().mounts.map(mount => mount.path), ['/data'])
  assert.deepEqual(store.getSnapshot().autoMounts, ['/data'])
  assert.deepEqual([...store.getSnapshot().preferences.disk.mounts], ['/data'])
  store.dispose()
})


test('a late load rejection cannot mark saved preferences as failed', async () => {
  let rejectLoad
  const store = createPreferencesStore({
    request: () => new Promise((resolve, reject) => {
      rejectLoad = reject
    }),
    save: async (preferences, revision) => ({ preferences, revision: revision + 1 }),
  })
  const loading = store.load()
  await Promise.resolve()
  await store.save(defaultPreferences(), 0)
  rejectLoad(new Error('late load failed'))
  await loading
  assert.equal(store.getSnapshot().status, 'ready')
  assert.equal(store.getSnapshot().error, undefined)
  store.dispose()
})
