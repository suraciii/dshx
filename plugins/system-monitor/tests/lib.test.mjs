import test from 'node:test'
import assert from 'node:assert/strict'

import {
  clampPercent,
  createCpuSampler,
  createHandler,
  createMemorySampler,
  createSampler,
  normalizeSnapshot,
  percent,
  ratioPercent,
} from '../lib.js'

/** A fake `systeminformation` client with call counters. */
function fakeSi(overrides = {}) {
  const calls = { cpu: 0, osInfo: 0, currentLoad: 0, mem: 0, time: 0 }
  const values = {
    cpu: { manufacturer: 'AMD', brand: 'Ryzen 9', cores: 32, physicalCores: 16, speed: 2.5 },
    osInfo: { hostname: 'pluto', platform: 'linux', distro: 'Ubuntu', release: '26.04', kernel: '7.0', arch: 'x64' },
    load: {
      currentLoad: 12.3456,
      currentLoadUser: 10,
      currentLoadSystem: 4,
      currentLoadIdle: 86,
      cpus: [{ load: 1 }, { load: 120 }],
    },
    loadAverage: [0.5, 0.4, 0.3],
    mem: {
      total: 64 * 1024 ** 3,
      used: 55 * 1024 ** 3,
      active: 20 * 1024 ** 3,
      available: 44 * 1024 ** 3,
      free: 8 * 1024 ** 3,
      cached: 30 * 1024 ** 3,
      buffers: 1 * 1024 ** 3,
      buffcache: 36 * 1024 ** 3,
      swaptotal: 8 * 1024 ** 3,
      swapused: 8 * 1024 ** 3,
      swapfree: 0,
    },
    time: { uptime: 12345.6, timezone: 'Asia/Shanghai' },
    ...overrides,
  }
  const si = {
    async cpu() {
      calls.cpu += 1
      return values.cpu
    },
    async osInfo() {
      calls.osInfo += 1
      return values.osInfo
    },
    async currentLoad() {
      calls.currentLoad += 1
      if (typeof values.load === 'function') return values.load()
      return values.load
    },
    async mem() {
      calls.mem += 1
      return values.mem
    },
    async time() {
      calls.time += 1
      return values.time
    },
  }
  return { calls, si, values }
}

/** Collect one handler response. */
async function callHandler(handler, method = 'GET') {
  let status
  let headers
  let body
  await handler({ method }, {
    writeHead(value, values) {
      status = value
      headers = values
    },
    end(payload) {
      body = JSON.parse(String(payload ?? ''))
    },
  })
  return { status, headers, body }
}

test('percentages are clamped, rounded, and zero-safe', () => {
  assert.equal(clampPercent(-3), 0)
  assert.equal(clampPercent(140), 100)
  assert.equal(clampPercent(Number.NaN), 0)
  assert.equal(percent(12.3456), 12.35)
  assert.equal(ratioPercent(20, 64), 31.25)
  assert.equal(ratioPercent(20, 0), 0)
})

test('normalizeSnapshot produces the wire shape with finite values', () => {
  const { values } = fakeSi()
  const snapshot = normalizeSnapshot({
    cpu: values.cpu,
    osInfo: values.osInfo,
    load: values.load,
    mem: values.mem,
    time: values.time,
    loadAverage: values.loadAverage,
  }, 1700000000000)

  assert.equal(snapshot.sampledAt, 1700000000000)
  assert.equal(snapshot.host.hostname, 'pluto')
  assert.equal(snapshot.host.uptimeSeconds, 12346)
  assert.equal(snapshot.cpu.cores, 32)
  assert.equal(snapshot.cpu.load.total, 12.35)
  assert.equal(snapshot.cpu.load.average, 0.5)
  assert.equal(snapshot.cpu.load.five, 0.4)
  assert.equal(snapshot.cpu.load.fifteen, 0.3)
  assert.deepEqual(snapshot.cpu.perCore.map(core => core.total), [1, 100])
  assert.equal(snapshot.memory.active, 20 * 1024 ** 3)
  assert.equal(snapshot.memory.cache, 36 * 1024 ** 3)
  assert.equal(snapshot.memory.swapUsed, 8 * 1024 ** 3)
})

test('missing fields become safe zeroes and an absent active set stays absent', () => {
  const snapshot = normalizeSnapshot({}, 1)
  assert.equal(snapshot.cpu.load.total, 0)
  assert.equal(snapshot.cpu.load.average, 0)
  assert.equal(snapshot.memory.total, 0)
  assert.equal(snapshot.memory.active, undefined)
  assert.equal(snapshot.host.hostname, '')
  assert.deepEqual(snapshot.cpu.perCore, [])

  const zero = normalizeSnapshot({ mem: { total: 1, used: 0, active: 0 } }, 2)
  assert.equal(zero.memory.active, 0)
})

test('samples reuse the cache inside the TTL and load static data once', async () => {
  const { calls, si } = fakeSi()
  let clock = 1000
  const sampler = createSampler({ si, ttlMs: 500, now: () => clock })

  const first = await sampler.snapshot()
  clock += 100
  const second = await sampler.snapshot()
  assert.equal(first, second, 'a request inside the TTL gets the same object')
  assert.equal(calls.currentLoad, 1)
  assert.equal(calls.mem, 1)

  clock += 1000
  await sampler.snapshot()
  assert.equal(calls.currentLoad, 2)
  assert.equal(calls.cpu, 1, 'static CPU data is loaded only once')
  assert.equal(calls.osInfo, 1)
})

test('concurrent requests share one collection', async () => {
  const { calls, si } = fakeSi()
  let release
  const blocked = new Promise(resolve => {
    release = resolve
  })
  si.currentLoad = async () => {
    calls.currentLoad += 1
    await blocked
    return { currentLoad: 5, cpus: [] }
  }
  const sampler = createSampler({ si })
  const first = sampler.snapshot()
  const second = sampler.snapshot()
  assert.equal(calls.currentLoad, 1, 'the second request joins the first collection')
  release()
  assert.equal(await first, await second)
})

test('a failed collection is not cached and the next request retries', async () => {
  const { si } = fakeSi()
  let attempt = 0
  si.currentLoad = async () => {
    attempt += 1
    if (attempt === 1) throw new Error('temporary failure')
    return { currentLoad: 20, cpus: [] }
  }
  const sampler = createSampler({ si })
  await assert.rejects(sampler.snapshot(), /temporary failure/)
  assert.equal(sampler.lastSnapshot(), undefined)
  const recovered = await sampler.snapshot()
  assert.equal(recovered.cpu.load.total, 20)
})

test('a stuck collection rejects on its timeout', async () => {
  const { si } = fakeSi()
  si.currentLoad = () => new Promise(() => {})
  const sampler = createSampler({
    si,
    timeoutMs: 10,
    setTimer: callback => {
      callback()
      return { unref() {} }
    },
  })
  await assert.rejects(sampler.snapshot(), /within 10 ms/)
})

test('a timed-out static load holds the slot and adopts its late answer', async () => {
  const { calls, si, values } = fakeSi()
  let first = true
  let release
  const late = new Promise(resolve => {
    release = resolve
  })
  si.cpu = async () => {
    calls.cpu += 1
    if (first) {
      first = false
      return late
    }
    return values.cpu
  }

  let timers = 0
  const sampler = createSampler({
    si,
    timeoutMs: 10,
    setTimer(callback) {
      timers += 1
      if (timers === 1) {
        callback()
        return { unref() {} }
      }
      return setTimeout(callback, 50)
    },
  })

  await assert.rejects(sampler.snapshot(), /within 10 ms/)
  await assert.rejects(sampler.snapshot(), /still running/)
  assert.equal(calls.cpu, 1, 'the hanging static call keeps its only slot')

  release(values.cpu)
  await new Promise(resolve => setTimeout(resolve, 0))
  const recovered = await sampler.snapshot()
  assert.equal(recovered.cpu.cores, 32)
  assert.equal(calls.cpu, 1, 'the late static answer is adopted instead of refetched')
  sampler.dispose()
})

test('a failed static collection releases the slot and retries', async () => {
  const { calls, si, values } = fakeSi()
  let first = true
  si.cpu = async () => {
    calls.cpu += 1
    if (first) {
      first = false
      throw new Error('cpu failed')
    }
    return values.cpu
  }
  const sampler = createSampler({ si })

  await assert.rejects(sampler.snapshot(), /cpu failed/)
  const recovered = await sampler.snapshot()
  assert.equal(calls.cpu, 2, 'a failed static call is retried')
  assert.equal(recovered.cpu.cores, 32)
  sampler.dispose()
})

test('a rejected sibling does not release the slot while currentLoad hangs', async () => {
  const { calls, si } = fakeSi()
  let firstLoad = true
  let releaseLoad
  const stuck = new Promise(resolve => {
    releaseLoad = resolve
  })
  si.currentLoad = async () => {
    calls.currentLoad += 1
    if (firstLoad) {
      firstLoad = false
      return stuck
    }
    return { currentLoad: 7, cpus: [] }
  }
  let firstMem = true
  si.mem = async () => {
    calls.mem += 1
    if (firstMem) {
      firstMem = false
      throw new Error('mem failed')
    }
    return { total: 100, used: 10, active: 5 }
  }

  let timers = 0
  const sampler = createSampler({
    si,
    timeoutMs: 10,
    setTimer(callback) {
      timers += 1
      if (timers === 1) {
        callback()
        return { unref() {} }
      }
      return setTimeout(callback, 50)
    },
  })

  await assert.rejects(sampler.snapshot())
  for (let index = 0; index < 3; index += 1) {
    await assert.rejects(sampler.snapshot(), /still running/)
  }
  assert.equal(calls.currentLoad, 1, 'timed-out attempts do not pile up currentLoad calls')
  assert.equal(calls.mem, 1, 'a rejected sibling does not start a fresh collection')

  releaseLoad({ currentLoad: 5, cpus: [] })
  await new Promise(resolve => setTimeout(resolve, 0))
  const recovered = await sampler.snapshot()
  assert.equal(calls.currentLoad, 2)
  assert.equal(calls.mem, 2)
  assert.equal(recovered.cpu.load.total, 7)
  sampler.dispose()
})

test('the handler answers a still-running sample with 503', async () => {
  const busy = new Error('a sample is still running')
  busy.code = 'sample-busy'
  const handler = createHandler({
    sampler: { snapshot: async () => { throw busy } },
    logger: { error() {} },
  })
  const response = await callHandler(handler)
  assert.equal(response.status, 503)
  assert.equal(response.body.error.code, 'sample-busy')
})

test('the handler answers GET with the snapshot and rejects other methods', async () => {
  const { si } = fakeSi()
  const sampler = createSampler({ si })
  const handler = createHandler({ sampler, logger: { error() {} } })

  const ok = await callHandler(handler)
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.equal(ok.body.value.cpu.load.total, 12.35)
  assert.equal(ok.headers['cache-control'], 'no-store')

  const refused = await callHandler(handler, 'POST')
  assert.equal(refused.status, 405)
  assert.equal(refused.body.error.code, 'method-not-allowed')
})

test('the handler answers a collection failure without leaking the cause', async () => {
  const { si } = fakeSi()
  si.mem = async () => {
    throw new Error('permission denied on /proc/meminfo')
  }
  const logged = []
  const sampler = createSampler({ si })
  const handler = createHandler({
    sampler,
    logger: { error: (...args) => logged.push(args) },
  })

  const response = await callHandler(handler)
  assert.equal(response.status, 500)
  assert.equal(response.body.error.code, 'sample-failed')
  assert.equal(response.body.error.message, 'could not read system resources')
  assert.equal(logged.length, 1)
})


test('the CPU-only sampler never calls mem() and survives a broken memory metric', async () => {
  const { calls, si } = fakeSi()
  si.mem = async () => {
    calls.mem += 1
    throw new Error('mem is broken')
  }
  const sampler = createCpuSampler({ si, loadAverage: () => [0.5, 0.4, 0.3] })
  const sample = await sampler.snapshot()
  assert.equal(calls.mem, 0)
  assert.equal(calls.currentLoad, 1)
  assert.equal(sample.cpu.load.total, 12.35)
  assert.equal(sample.memory, undefined)
  sampler.dispose()
})

test('the memory-only sampler never calls cpu() or currentLoad()', async () => {
  const { calls, si } = fakeSi()
  si.cpu = async () => {
    calls.cpu += 1
    throw new Error('cpu is broken')
  }
  si.currentLoad = async () => {
    calls.currentLoad += 1
    throw new Error('currentLoad is broken')
  }
  const sampler = createMemorySampler({ si })
  const sample = await sampler.snapshot()
  assert.equal(calls.cpu, 0)
  assert.equal(calls.currentLoad, 0)
  assert.equal(calls.mem, 1)
  assert.equal(sample.memory.total, 64 * 1024 ** 3)
  assert.equal(sample.cpu, undefined)
  sampler.dispose()
})
