/**
 * Host half of the configurable system monitor.
 *
 * Registers the authenticated snapshot route and the preferences route. The
 * snapshot route respects the user's metric and mount selection; the
 * preferences route persists display choices without restarting the plugin.
 *
 * @module system-monitor
 */
import { loadavg } from 'node:os'
import si from 'systeminformation'

import { createDiskSampler } from './disk.js'
import { createCpuSampler, createMemorySampler, createSampler } from './lib.js'
import { createPreferencesService } from './preferences.js'
import { createPreferencesHandler, createSnapshotHandler } from './routes.js'

/** Snapshot route served to the Web panel. */
export const ROUTE = '/dshx/system-monitor'

/** Preferences route served to the Web panel. */
export const PREFERENCES_ROUTE = `${ROUTE}/preferences`

/** The route service this plugin contributes to. */
export const inject = ['webServer']

/**
 * Register both routes and their samplers.
 * @param ctx - profile context carrying the WebServer service.
 */
export function apply(ctx) {
  const core = createSampler({ si, loadAverage: loadavg })
  const cpuOnly = createCpuSampler({ si, loadAverage: loadavg })
  const memoryOnly = createMemorySampler({ si })
  const disk = createDiskSampler({ si })
  const preferences = createPreferencesService()

  ctx.effect(() => () => {
    core.dispose()
    cpuOnly.dispose()
    memoryOnly.dispose()
  }, 'system-monitor: core samplers')

  ctx.effect(() => () => disk.dispose(), 'system-monitor: disk sampler')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE,
    auth: 'required',
    handler: createSnapshotHandler({ core, cpuOnly, memoryOnly, disk, preferences }),
  }), 'system-monitor: snapshot route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: PREFERENCES_ROUTE,
    auth: 'required',
    handler: createPreferencesHandler({ disk, preferences }),
  }), 'system-monitor: preferences route')
}
