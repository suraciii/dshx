import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'

import {
  COMPACT_METRICS,
  DEFAULT_PREFERENCES,
  METRICS,
  createPreferencesService,
  normalizePreferences,
  preferencesFile,
  validatePreferences,
} from '../preferences.js'

/** One throwaway directory per test, removed afterwards. */
async function tempDirectory(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'dsh-system-monitor-prefs-'))
  t.after(async () => {
    await rm(directory, { recursive: true, force: true })
  })
  return directory
}

/** A preferences path inside a throwaway directory. */
async function tempFile(t) {
  return path.join(await tempDirectory(t), 'system-monitor', 'preferences.json')
}

/** A complete payload accepted by strict validation. */
function payload(overrides = {}) {
  return {
    version: 1,
    metrics: ['cpu', 'memory', 'disk'],
    disk: { mounts: 'auto' },
    footer: { enabled: true, metrics: ['cpu', 'memory'] },
    ...overrides,
  }
}

/** Run a save expected to fail and return its error. */
async function saveError(service, preferences, expectedRevision) {
  try {
    await service.save(preferences, expectedRevision)
  } catch (error) {
    return error
  }
  assert.fail('expected save to reject')
}

test('default preferences are frozen and never polluted by callers', async t => {
  assert.deepEqual(METRICS, ['cpu', 'memory', 'disk'])
  assert.deepEqual(COMPACT_METRICS, ['cpu', 'memory', 'disk'])
  assert.deepEqual(DEFAULT_PREFERENCES, payload())
  assert.ok(Object.isFrozen(DEFAULT_PREFERENCES))
  assert.ok(Object.isFrozen(DEFAULT_PREFERENCES.metrics))
  assert.ok(Object.isFrozen(DEFAULT_PREFERENCES.disk))
  assert.ok(Object.isFrozen(DEFAULT_PREFERENCES.footer))
  assert.ok(Object.isFrozen(DEFAULT_PREFERENCES.footer.metrics))

  const service = createPreferencesService({ file: path.join(await tempDirectory(t), 'preferences.json') })
  const first = await service.get()
  assert.deepEqual(first, { preferences: DEFAULT_PREFERENCES, revision: 0, writable: true })
  assert.equal('warning' in first, false)

  first.preferences.metrics.length = 0
  first.preferences.disk.mounts = ['/changed']
  first.preferences.footer.metrics[0] = 'disk'
  assert.deepEqual((await service.get()).preferences, DEFAULT_PREFERENCES)
})

test('normalizePreferences accepts valid custom preferences', () => {
  const normalized = normalizePreferences({
    version: 1,
    metrics: ['disk', 'cpu', 'disk'],
    disk: { mounts: ['/data', '/mnt/backup'] },
    footer: { enabled: true, metrics: ['cpu'] },
    unknown: 'ignored',
  })
  assert.deepEqual(normalized, {
    version: 1,
    metrics: ['disk', 'cpu'],
    disk: { mounts: ['/data', '/mnt/backup'] },
    footer: { enabled: true, metrics: ['cpu'] },
  })

  const nodes = normalizePreferences({
    metrics: ['cpu'],
    footer: { enabled: true, metrics: ['disk'] },
  })
  assert.deepEqual(nodes.footer, { enabled: true, metrics: ['cpu'] })

  const many = Array.from({ length: 20 }, (_, index) => `/mnt/${index}`)
  assert.deepEqual(
    normalizePreferences({ metrics: ['cpu'], disk: { mounts: many } }).disk.mounts,
    many.slice(0, 16),
  )

  const input = { metrics: ['cpu'], footer: { enabled: true, metrics: ['cpu'] } }
  const copy = normalizePreferences(input)
  copy.metrics.push('disk')
  copy.footer.metrics.push('memory')
  assert.deepEqual(input, { metrics: ['cpu'], footer: { enabled: true, metrics: ['cpu'] } })
})

test('normalizePreferences drops invalid values and falls back safely', () => {
  assert.deepEqual(normalizePreferences(), DEFAULT_PREFERENCES)
  assert.deepEqual(normalizePreferences('nonsense'), DEFAULT_PREFERENCES)

  const mixed = normalizePreferences({
    version: 99,
    metrics: [' memory ', 'memory', 'gpu', 'cpu', 5, null],
    disk: { mounts: ['  /data  ', '/data', '', '/bad\nmount', 'x'.repeat(257), 7, '/mnt/other'] },
    footer: { enabled: true, metrics: ['memory', 'memory', 'disk', 'gpu'] },
  })
  assert.deepEqual(mixed, {
    version: 1,
    metrics: ['memory', 'cpu'],
    disk: { mounts: ['/data', '/mnt/other'] },
    footer: { enabled: true, metrics: ['memory'] },
  })

  const fallbacks = normalizePreferences({
    metrics: ['gpu', 42],
    disk: { mounts: [] },
    footer: { enabled: 'yes', metrics: [] },
  })
  assert.deepEqual(fallbacks, DEFAULT_PREFERENCES)

  assert.deepEqual(
    normalizePreferences({ metrics: ['cpu', 'memory'], footer: { enabled: false, metrics: ['cpu'] } }).footer,
    { enabled: false, metrics: [] },
  )
})

test('validatePreferences accepts canonical payloads and fills defaults', () => {
  const accepted = validatePreferences(payload())
  assert.equal(accepted.ok, true)
  assert.deepEqual(accepted.value, payload())

  const minimal = validatePreferences({ metrics: ['memory'] })
  assert.equal(minimal.ok, true)
  assert.deepEqual(minimal.value, {
    version: 1,
    metrics: ['memory'],
    disk: { mounts: 'auto' },
    footer: { enabled: true, metrics: ['memory'] },
  })

  const custom = validatePreferences(payload({
    metrics: ['cpu', 'disk'],
    disk: { mounts: ['/data'] },
    footer: { enabled: true, metrics: ['disk'] },
  }))
  assert.equal(custom.ok, true)
  assert.deepEqual(custom.value.disk.mounts, ['/data'])
})

test('validatePreferences rejects invalid payloads with a reason', () => {
  const rejected = [
    null,
    [],
    { metrics: [] },
    { metrics: 'cpu' },
    { metrics: ['gpu'] },
    { metrics: ['cpu', 7] },
    { metrics: ['cpu', 'cpu'] },
    { metrics: ['cpu'], disk: { mounts: [] } },
    { metrics: ['cpu'], disk: { mounts: [''] } },
    { metrics: ['cpu'], disk: { mounts: ['/bad\nmount'] } },
    { metrics: ['cpu'], disk: { mounts: Array.from({ length: 17 }, (_, index) => `/m/${index}`) } },
    { metrics: ['cpu'], disk: { mounts: ['/data', '/data'] } },
    { metrics: ['cpu'], footer: { enabled: true, metrics: [] } },
    { metrics: ['cpu', 'memory', 'disk'], footer: { enabled: true, metrics: ['cpu', 'memory', 'disk'] } },
    { metrics: ['cpu'], footer: { enabled: true, metrics: ['memory'] } },
    { metrics: ['cpu'], footer: { enabled: true, metrics: ['cpu', 'cpu'] } },
    { metrics: ['cpu'], footer: { enabled: 'yes' } },
    { metrics: ['cpu'], footer: { enabled: false, metrics: ['cpu'] } },
    { version: 2, metrics: ['cpu'] },
  ]

  for (const input of rejected) {
    const result = validatePreferences(input)
    assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(input)}`)
    assert.equal(typeof result.reason, 'string')
    assert.ok(result.reason.length > 0)
    assert.equal('value' in result, false)
  }
})

test('preferencesFile follows DSH_HOME and falls back to ~/.dsh', t => {
  const previous = process.env.DSH_HOME
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  })

  process.env.DSH_HOME = path.join(path.sep, 'tmp', 'dsh-home')
  assert.equal(preferencesFile(), path.join(path.sep, 'tmp', 'dsh-home', 'system-monitor', 'preferences.json'))

  delete process.env.DSH_HOME
  assert.equal(preferencesFile(), path.join(homedir(), '.dsh', 'system-monitor', 'preferences.json'))
})

test('a missing file reads as defaults without a warning', async t => {
  const service = createPreferencesService({ file: await tempFile(t) })
  const answer = await service.get()
  assert.deepEqual(answer.preferences, DEFAULT_PREFERENCES)
  assert.equal(answer.revision, 0)
  assert.equal(answer.writable, true)
  assert.equal(answer.warning, undefined)
  assert.equal('warning' in answer, false)
})

test('a corrupt or structurally invalid file warns and can be overwritten', async t => {
  const file = await tempFile(t)
  await mkdir(path.dirname(file), { recursive: true })

  await writeFile(file, '{"version": 1, "revision": 3, "preferences": {')
  const service = createPreferencesService({ file })
  const corrupt = await service.get()
  assert.deepEqual(corrupt.preferences, DEFAULT_PREFERENCES)
  assert.equal(corrupt.revision, 0)
  assert.match(corrupt.warning, /invalid preferences file/i)

  const saved = await service.save({ metrics: ['disk'], footer: { enabled: false } }, 0)
  assert.equal(saved.revision, 1)
  const healed = await service.get()
  assert.equal(healed.revision, 1)
  assert.equal('warning' in healed, false)
  assert.deepEqual(healed.preferences.metrics, ['disk'])
  assert.equal(healed.preferences.footer.enabled, false)

  for (const document of [[], { revision: '3', preferences: {} }, { revision: -1, preferences: {} }]) {
    await writeFile(file, JSON.stringify(document))
    const broken = await createPreferencesService({ file }).get()
    assert.deepEqual(broken.preferences, DEFAULT_PREFERENCES)
    assert.equal(broken.revision, 0)
    assert.match(broken.warning, /invalid preferences file/i)
  }
})

test('a stored document is normalized leniently on read', async t => {
  const file = await tempFile(t)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify({
    version: 1,
    revision: 7,
    preferences: {
      version: 1,
      metrics: ['memory', 'bogus', 'memory'],
      disk: { mounts: [] },
      footer: { enabled: false, metrics: ['cpu'] },
      extra: true,
    },
    extra: 'ignored',
  }))

  const answer = await createPreferencesService({ file }).get()
  assert.equal(answer.revision, 7)
  assert.equal(answer.warning, undefined)
  assert.deepEqual(answer.preferences, {
    version: 1,
    metrics: ['memory'],
    disk: { mounts: 'auto' },
    footer: { enabled: false, metrics: [] },
  })
})

test('save writes revision+1 and rejects a stale revision without touching the file', async t => {
  const file = await tempFile(t)
  const service = createPreferencesService({ file })
  const initial = await service.get()

  const first = await service.save({
    metrics: ['memory'],
    disk: { mounts: 'auto' },
    footer: { enabled: false },
  }, initial.revision)
  assert.deepEqual(first, {
    preferences: {
      version: 1,
      metrics: ['memory'],
      disk: { mounts: 'auto' },
      footer: { enabled: false, metrics: [] },
    },
    revision: 1,
  })

  const second = await service.save({
    metrics: ['cpu', 'disk'],
    disk: { mounts: ['/data'] },
    footer: { enabled: true, metrics: ['disk'] },
  }, 1)
  assert.equal(second.revision, 2)

  const document = JSON.parse(await readFile(file, 'utf8'))
  assert.deepEqual(document, {
    version: 1,
    revision: 2,
    preferences: {
      version: 1,
      metrics: ['cpu', 'disk'],
      disk: { mounts: ['/data'] },
      footer: { enabled: true, metrics: ['disk'] },
    },
  })
  const mode = (await stat(file)).mode & 0o777
  assert.equal(mode & 0o077, 0, 'the preferences file is private to its owner')

  const conflict = await saveError(service, { metrics: ['cpu'] }, 1)
  assert.equal(conflict.code, 'conflict')
  const after = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(after.revision, 2)
  assert.deepEqual(after.preferences.metrics, ['cpu', 'disk'])

  const cached = await service.get()
  assert.equal(cached.revision, 2)
  assert.deepEqual(cached.preferences.metrics, ['cpu', 'disk'])
  second.preferences.metrics.push('memory')
  assert.deepEqual((await service.get()).preferences.metrics, ['cpu', 'disk'])
})

test('save compares the revision on disk, not just the cached one', async t => {
  const file = await tempFile(t)
  const service = createPreferencesService({ file })
  assert.equal((await service.get()).revision, 0)

  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify({
    version: 1,
    revision: 5,
    preferences: normalizePreferences({ metrics: ['disk'], footer: { enabled: false } }),
  }))

  const conflict = await saveError(service, { metrics: ['cpu'] }, 0)
  assert.equal(conflict.code, 'conflict')
  const document = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(document.revision, 5)
  assert.deepEqual(document.preferences.metrics, ['disk'])
})

test('save rejects invalid preferences with invalid-preferences and writes nothing', async t => {
  const file = await tempFile(t)
  const service = createPreferencesService({ file })
  await service.get()

  const error = await saveError(service, { metrics: [] }, 0)
  assert.equal(error.code, 'invalid-preferences')
  assert.match(error.message, /metrics/)

  await assert.rejects(readFile(file, 'utf8'), { code: 'ENOENT' })
  assert.equal((await service.get()).revision, 0)
})

test('a write failure reports unwritable and leaves no temporary file', async t => {
  const directory = await tempDirectory(t)
  const blocker = path.join(directory, 'not-a-directory')
  await writeFile(blocker, 'file')
  const service = createPreferencesService({ file: path.join(blocker, 'preferences.json') })

  const error = await saveError(service, { metrics: ['cpu'] }, 0)
  assert.equal(error.code, 'unwritable')
  assert.equal((await service.get()).writable, false, 'a failed write reports a read-only catalog')
  assert.deepEqual(await readdir(directory), ['not-a-directory'])
})

test('concurrent saves are serialized and keep one valid document', async t => {
  const file = await tempFile(t)
  const service = createPreferencesService({ file })

  const results = await Promise.all([
    service.save({ metrics: ['cpu'] }),
    service.save({ metrics: ['memory'] }),
    service.save({ metrics: ['disk'] }),
  ])
  assert.deepEqual(results.map(result => result.revision), [1, 2, 3])
  assert.deepEqual(results.map(result => result.preferences.metrics), [['cpu'], ['memory'], ['disk']])

  const document = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(document.revision, 3)
  assert.deepEqual(document.preferences.metrics, ['disk'])
  assert.deepEqual(await readdir(path.dirname(file)), ['preferences.json'], 'no temporary file is left behind')

  const [accepted, refused] = await Promise.allSettled([
    service.save({ metrics: ['cpu'] }, 3),
    service.save({ metrics: ['memory'] }, 3),
  ])
  assert.equal(accepted.status, 'fulfilled')
  assert.equal(accepted.value.revision, 4)
  assert.equal(refused.status, 'rejected')
  assert.equal(refused.reason.code, 'conflict')

  const finalDocument = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(finalDocument.revision, 4)
  assert.deepEqual(finalDocument.preferences.metrics, ['cpu'])
  const cached = await service.get()
  assert.equal(cached.revision, 4)
  assert.deepEqual(cached.preferences.metrics, ['cpu'])
})

test('a fresh read sees a document written by another process', async t => {
  const file = await tempFile(t)
  const service = createPreferencesService({ file })
  assert.equal((await service.get()).revision, 0)

  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify({
    version: 1,
    revision: 7,
    preferences: {
      version: 1,
      metrics: ['disk'],
      disk: { mounts: 'auto' },
      footer: { enabled: false },
    },
  }, null, 2))

  const refreshed = await service.get()
  assert.equal(refreshed.revision, 7)
  assert.deepEqual(refreshed.preferences.metrics, ['disk'])
  assert.equal(refreshed.preferences.footer.enabled, false)
  await service.reload()
  assert.equal((await service.get()).revision, 7)
})


test('two service instances serialize revision CAS on the same file', async t => {
  const file = await tempFile(t)
  const first = createPreferencesService({ file })
  const second = createPreferencesService({ file })
  assert.equal((await first.get()).revision, 0)
  assert.equal((await second.get()).revision, 0)

  const results = await Promise.allSettled([
    first.save(payload({ metrics: ['cpu'], footer: { enabled: false, metrics: [] } }), 0),
    second.save(payload({ metrics: ['memory'], footer: { enabled: false, metrics: [] } }), 0),
  ])
  const accepted = results.filter(result => result.status === 'fulfilled')
  const refused = results.filter(result => result.status === 'rejected')
  assert.equal(accepted.length, 1)
  assert.equal(refused.length, 1)
  assert.equal(refused[0].reason.code, 'conflict')
  assert.equal(accepted[0].value.revision, 1)

  const document = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(document.revision, 1)
  assert.deepEqual(document.preferences.metrics, accepted[0].value.preferences.metrics)

  const loser = results[0].status === 'rejected' ? first : second
  assert.equal((await loser.get()).revision, 1, 'the losing service re-reads the winner')
  const names = await readdir(path.dirname(file))
  assert.equal(names.includes(`${path.basename(file)}.lock`), false, 'the lock is released')
})


test('an active lock holder is never stolen and contention stays retryable', async t => {
  const file = await tempFile(t)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(`${file}.lock`, `${process.pid}\n`)

  const service = createPreferencesService({ file, lockAttempts: 2, lockRetryMs: 1 })
  const error = await saveError(service, { metrics: ['cpu'] }, 0)
  assert.equal(error.code, 'busy', 'a live owner keeps the lock, without disabling writes')
  assert.equal((await service.get()).writable, true)
  await assert.rejects(readFile(file, 'utf8'), { code: 'ENOENT' }, 'no write happened')

  await unlink(`${file}.lock`)
  const saved = await service.save({ metrics: ['cpu'] }, 0)
  assert.equal(saved.revision, 1, 'the same service can retry after the lock is released')
})

test('a failed lock publication leaves no lock behind', async t => {
  const directory = await tempDirectory(t)
  const file = path.join(directory, 'system-monitor', 'preferences.json')
  await mkdir(path.dirname(file), { recursive: true })
  await chmod(path.dirname(file), 0o500)
  t.after(async () => {
    await chmod(path.dirname(file), 0o700).catch(() => {})
  })

  const service = createPreferencesService({ file, lockAttempts: 2, lockRetryMs: 1 })
  const error = await saveError(service, { metrics: ['cpu'] }, 0)
  assert.equal(error.code, 'unwritable')
  assert.deepEqual(await readdir(path.dirname(file)), [], 'no empty lock or temporary file remains')

  await chmod(path.dirname(file), 0o700)
  const saved = await service.save({ metrics: ['cpu'] }, 0)
  assert.equal(saved.revision, 1, 'the service recovers once the directory is writable')
  assert.equal((await service.get()).writable, true)
})


test('a stale main lock and stale guard never let two waiters recover together', async t => {
  const file = await tempFile(t)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(`${file}.lock`, '999999\n')
  await writeFile(`${file}.lock.reclaim`, '999998\n')

  const first = createPreferencesService({ file, lockAttempts: 2, lockRetryMs: 1 })
  const second = createPreferencesService({ file, lockAttempts: 2, lockRetryMs: 1 })
  const results = await Promise.allSettled([
    first.save(payload({ metrics: ['cpu'], footer: { enabled: false, metrics: [] } }), 0),
    second.save(payload({ metrics: ['memory'], footer: { enabled: false, metrics: [] } }), 0),
  ])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 0, 'stale guard answers busy')
  assert.equal(results.filter(result => result.status === 'rejected')[0].reason.code, 'busy')
  await assert.rejects(readFile(file, 'utf8'), { code: 'ENOENT' })

  // Manual recovery while stopped: remove the guard, then the dead main lock.
  await unlink(`${file}.lock.reclaim`)
  const recovered = await first.save(payload({ metrics: ['disk'], footer: { enabled: false, metrics: [] } }), 0)
  assert.equal(recovered.revision, 1)
})
