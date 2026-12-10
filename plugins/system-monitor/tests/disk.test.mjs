import test from 'node:test'
import assert from 'node:assert/strict'

import {
  NETWORK_FS_TYPES,
  PSEUDO_FS_TYPES,
  autoMounts,
  classifyMount,
  createDiskSampler,
  normalizeMounts,
  selectMounts,
} from '../disk.js'

/** One gibibyte in bytes. */
const GIB = 1024 ** 3

/** A raw `fsSize()` entry with plausible defaults. */
function entry(overrides = {}) {
  return {
    fs: '/dev/nvme0n1p2',
    type: 'ext4',
    size: 500 * GIB,
    used: 100 * GIB,
    available: 400 * GIB,
    use: 20,
    mount: '/',
    ...overrides,
  }
}

/** A fake `systeminformation` client whose `fsSize()` is scripted and counted. */
function fakeSi(fsSize = () => []) {
  const calls = { fsSize: 0 }
  const si = {
    async fsSize() {
      calls.fsSize += 1
      return fsSize(calls.fsSize)
    },
  }
  return { calls, si }
}

/** Manual timers, so timeout tests never wait on the wall clock. */
function fakeTimers() {
  let current
  return {
    setTimer(callback) {
      const timer = { active: true, callback, unref() {} }
      current = timer
      return timer
    },
    clearTimer(timer) {
      if (timer !== undefined) timer.active = false
      if (current === timer) current = undefined
    },
    fire() {
      const timer = current
      assert.ok(timer?.active, 'expected one pending timer')
      current = undefined
      timer.active = false
      timer.callback()
    },
    get pending() {
      return current !== undefined
    },
  }
}

/** Let pending microtasks and timers run before the next assertion. */
function later() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

test('normalizeMounts fills the mount shape in input order', () => {
  const mounts = normalizeMounts([
    entry({ mount: ' /home ', fs: '/dev/sda2', type: 'xfs', size: 2 * GIB, used: GIB, available: GIB, use: 50 }),
    entry({ mount: '/mnt/media', fs: '//nas/media', type: 'cifs' }),
    entry({ mount: '/mnt/nfs', fs: 'server:/export', type: 'NFS', size: 12, used: 3, available: 9, use: undefined }),
  ])

  assert.deepEqual(mounts.map(mount => mount.path), ['/home', '/mnt/media', '/mnt/nfs'])
  assert.deepEqual(mounts[0], {
    path: '/home',
    fs: '/dev/sda2',
    type: 'xfs',
    size: 2 * GIB,
    used: GIB,
    available: GIB,
    use: 50,
    kind: 'local',
    isRoot: false,
  })
  assert.equal(mounts[1].kind, 'network')
  assert.equal(mounts[2].kind, 'network', 'network types are classified case-insensitively')
  assert.equal(mounts[2].use, 25, 'a missing use percentage is computed from used / size')
})

test('the filesystem type sets match the documented contract', () => {
  assert.deepEqual([...NETWORK_FS_TYPES].sort(), [
    '9p',
    'afpfs',
    'ceph',
    'cifs',
    'davfs',
    'fuse.rclone',
    'fuse.sshfs',
    'glusterfs',
    'nfs',
    'nfs4',
    'smbfs',
    'sshfs',
    'webdav',
  ])
  assert.deepEqual([...PSEUDO_FS_TYPES].sort(), [
    'autofs',
    'bpf',
    'cgroup',
    'cgroup2',
    'debugfs',
    'devpts',
    'devtmpfs',
    'efivarfs',
    'hugetlbfs',
    'mqueue',
    'overlay',
    'proc',
    'securityfs',
    'squashfs',
    'sysfs',
    'tmpfs',
    'tracefs',
  ])

  for (const type of NETWORK_FS_TYPES) assert.equal(classifyMount({ type }), 'network', type)
  assert.equal(classifyMount({ type: 'CIFS' }), 'network')
  assert.equal(classifyMount({ type: 'ext4' }), 'local')
  assert.equal(classifyMount({}), 'local')
  assert.equal(classifyMount(undefined), 'local')
})

test('normalizeMounts drops unusable entries and clamps values', () => {
  const mounts = normalizeMounts([
    entry(),
    entry({ mount: '' }),
    entry({ mount: '   ' }),
    { type: 'ext4' },
    null,
    'not an entry',
    entry({ mount: '/neg', size: -5, used: -1, available: Number.NaN, use: 140 }),
    entry({ mount: '/nan', size: Number.POSITIVE_INFINITY, used: 'oops', available: undefined, use: -1 }),
    entry({ mount: '/empty', size: 0, used: 1, available: 0, use: undefined }),
    entry({ mount: '/long', fs: `/${'x'.repeat(300)}` }),
  ])

  assert.deepEqual(mounts.map(mount => mount.path), ['/', '/neg', '/nan', '/empty', '/long'])
  assert.equal(mounts[0].isRoot, true)
  assert.deepEqual(
    { size: mounts[1].size, used: mounts[1].used, available: mounts[1].available, use: mounts[1].use },
    { size: 0, used: 0, available: 0, use: 100 },
  )
  assert.deepEqual(
    { size: mounts[2].size, used: mounts[2].used, available: mounts[2].available, use: mounts[2].use },
    { size: 0, used: 0, available: 0, use: 0 },
  )
  assert.equal(mounts[3].use, 0, 'a zero-size filesystem answers zero use')
  assert.equal(mounts[4].fs.length, 200, 'filesystem paths are capped at 200 characters')
  assert.deepEqual(normalizeMounts(undefined), [])
  assert.deepEqual(normalizeMounts({}), [])
})

test('autoMounts keeps the root and large local filesystems only', () => {
  const mounts = normalizeMounts([
    entry({ mount: '/zdata', fs: '/dev/sdc1', size: 4 * GIB }),
    entry({ mount: '/tmp', fs: 'tmpfs', type: 'tmpfs', size: 8 * GIB }),
    entry({ mount: '/boot/efi', fs: '/dev/sda1', type: 'vfat', size: 512 * 1024 ** 2 }),
    entry({ mount: '/snap/core', fs: '/dev/loop0', type: 'squashfs', size: 2 * GIB }),
    entry({ mount: '/sys/firmware/efi/efivars', fs: 'efivarfs', type: 'efivarfs', size: 1024 ** 2 }),
    entry({ mount: '/proc', fs: 'proc', type: 'proc', size: 0 }),
    entry({ mount: '/mnt/nfs', fs: 'server:/export', type: 'nfs', size: 10 * GIB }),
    entry({ mount: '/home', fs: '/dev/sdb1', size: GIB }),
    entry(),
  ])

  assert.deepEqual(autoMounts(mounts).map(mount => mount.path), ['/', '/home', '/zdata'])
  assert.equal(mounts[0].path, '/zdata', 'autoMounts does not reorder its input')

  const pseudoRoot = normalizeMounts([entry({ fs: 'overlay', type: 'overlay', size: 0 })])
  assert.deepEqual(autoMounts(pseudoRoot).map(mount => mount.path), ['/'], 'the root is never filtered out')
})

test('selectMounts resolves automatic, explicit, and invalid selections', () => {
  const mounts = normalizeMounts([
    entry({ mount: '/zdata' }),
    entry({ mount: '/home' }),
    entry({ mount: '/mnt/nfs', fs: 'server:/export', type: 'nfs', size: 10 * GIB }),
    entry(),
  ])

  assert.deepEqual(selectMounts(mounts, 'auto').map(mount => mount.path), ['/', '/home', '/zdata'])
  assert.deepEqual(selectMounts(mounts, ['/zdata', '/']).map(mount => mount.path), ['/', '/zdata'])
  assert.deepEqual(selectMounts(mounts, ['/home', '/home', '/zdata']).map(mount => mount.path), ['/home', '/zdata'])
  assert.deepEqual(selectMounts(mounts, ['/missing', 42, '/home']).map(mount => mount.path), ['/home'])
  assert.deepEqual(
    selectMounts(mounts, ['/mnt/nfs']).map(mount => mount.path),
    ['/mnt/nfs'],
    'an explicitly selected network mount is kept',
  )
  assert.deepEqual(selectMounts(mounts, 'bogus').map(mount => mount.path), ['/', '/home', '/zdata'])
  assert.deepEqual(selectMounts(mounts, undefined).map(mount => mount.path), ['/', '/home', '/zdata'])
})

test('the disk sampler reuses one collection inside the TTL', async () => {
  const { calls, si } = fakeSi(() => [entry(), entry({ mount: '/tmp', fs: 'tmpfs', type: 'tmpfs', size: 8 * GIB })])
  let clock = 1000
  const sampler = createDiskSampler({ si, ttlMs: 500, now: () => clock })

  const first = await sampler.snapshot()
  assert.equal(calls.fsSize, 1)
  assert.equal(first.sampledAt, 1000)
  assert.equal(first.mounts.length, 2, 'snapshot keeps every mount, including pseudo filesystems')

  const listed = await sampler.listMounts()
  assert.deepEqual(listed, first.mounts)
  clock = 1499
  assert.equal(await sampler.snapshot(), first, 'a request inside the TTL gets the same sample')
  assert.equal(calls.fsSize, 1)

  clock = 1500
  const second = await sampler.snapshot()
  assert.notEqual(second, first)
  assert.equal(second.sampledAt, 1500)
  assert.equal(calls.fsSize, 2, 'the sample is refreshed once the TTL has elapsed')
})

test('a failed collection is not cached and listMounts repeats the failure', async () => {
  let attempt = 0
  const { calls, si } = fakeSi(() => {
    attempt += 1
    if (attempt === 1) throw new Error('fsSize failed')
    return [entry()]
  })
  const sampler = createDiskSampler({ si })

  await assert.rejects(sampler.listMounts(), /fsSize failed/)
  const recovered = await sampler.snapshot()
  assert.equal(calls.fsSize, 2, 'the next request retries instead of reusing a failure')
  assert.equal(recovered.mounts[0].path, '/')
})

test('createDiskSampler requires a callable fsSize', () => {
  assert.throws(() => createDiskSampler(), TypeError)
  assert.throws(() => createDiskSampler({ si: {} }), TypeError)
  assert.throws(() => createDiskSampler({ si: { fsSize: 'nope' } }), TypeError)
})

test('a hung fsSize times out, answers busy, and recovers after it settles', async () => {
  let release
  const stuck = new Promise(resolve => {
    release = resolve
  })
  let attempt = 0
  const { calls, si } = fakeSi(() => {
    attempt += 1
    return attempt === 1 ? stuck : [entry()]
  })
  const timers = fakeTimers()
  const sampler = createDiskSampler({
    si,
    timeoutMs: 25,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  })

  const first = sampler.snapshot()
  const joined = sampler.snapshot()
  assert.equal(calls.fsSize, 1, 'concurrent requests share the one raw call')
  timers.fire()
  await assert.rejects(first, /within 25 ms/)
  await assert.rejects(joined, /within 25 ms/)
  await assert.rejects(sampler.snapshot(), error => error.code === 'sample-busy')
  assert.equal(calls.fsSize, 1, 'a timed-out call keeps its only slot')

  release([entry()])
  await later()
  const recovered = await sampler.snapshot()
  assert.equal(calls.fsSize, 2)
  assert.equal(recovered.mounts[0].path, '/')
  assert.equal(timers.pending, false, 'a successful sample clears its timeout')
  sampler.dispose()
})

test('dispose rejects every later snapshot', async () => {
  const { calls, si } = fakeSi(() => [entry()])
  const sampler = createDiskSampler({ si })
  await sampler.snapshot()
  sampler.dispose()
  await assert.rejects(sampler.snapshot(), /disposed/)
  assert.equal(calls.fsSize, 1)
})
