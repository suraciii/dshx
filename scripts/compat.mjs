#!/usr/bin/env node
/**
 * Boot every dshx bundle on a real DSH release in a throwaway home, then check
 * that the Host halves activated and the Client halves reached the Web boot
 * manifest.
 *
 * Each run installs the requested DSH version from npm into a temporary
 * directory, creates a temporary `web` profile, installs the bundles, starts
 * `dsh web` on an OS-assigned port, and asks the running server for the routes
 * and client bundles the plugins own. Nothing in the user's DSH home or
 * profile is touched.
 *
 * Run: pnpm compat
 *      pnpm compat --dsh 0.3.0-rc.1
 *      pnpm compat --dsh 0.2.2-rc.5 --dsh next
 *      pnpm compat --dsh next --keep
 */
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PLUGINS_DIR } from './project.mjs'

/** Versions tested when none is supplied: the floor of `engines.dsh` and both npm release channels. */
const DEFAULT_SPECS = ['0.2.2-rc.5', 'latest', 'next']

/** Routes whose 2xx response proves the Host half of a bundle activated. */
const ROUTES = {
  'skills-editor': '/dshx/skills',
  'system-monitor': '/dshx/system-monitor/preferences',
  'command-reminders': '/dshx/command-reminders/settings',
}

/** Web boot-manifest marker that proves the Client half was accepted for the page. */
const CLIENT_MARKERS = {
  'skills-editor': '@dshx/skills-editor/client.js',
  'system-monitor': '@dshx/system-monitor/client.js',
  'command-reminders': '@dshx/command-reminders/client.js',
}

/** Time allowed for the Web app to print its URL and answer requests. */
const BOOT_TIMEOUT_MS = 120_000
const REQUEST_TIMEOUT_MS = 15_000

/**
 * Parse the command line.
 * @param argv - process arguments after the script name.
 * @returns the requested DSH specs, plugin subset, and cleanup preference.
 */
function parseArgs(argv) {
  const specs = []
  const plugins = []
  let keep = false
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dsh') {
      const spec = argv[++index]
      if (spec === undefined || spec.trim() === '') throw new Error('--dsh needs a version or npm dist-tag')
      specs.push(spec)
    } else if (arg === '--plugin') {
      const plugin = argv[++index]
      if (plugin === undefined) throw new Error('--plugin needs a plugin directory name')
      plugins.push(plugin)
    } else if (arg === '--keep') keep = true
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: pnpm compat [--dsh <version|dist-tag>]... [--plugin <name>]... [--keep]')
      process.exit(0)
    } else {
      throw new Error(`unknown argument: ${arg}`)
    }
  }
  return {
    specs: specs.length === 0 ? DEFAULT_SPECS : specs,
    plugins: plugins.length === 0 ? undefined : new Set(plugins),
    keep,
  }
}

/**
 * Enumerate the bundles to test, in directory order.
 * @param only - optional subset of plugin directory names.
 * @returns plugin directory names.
 */
async function listPlugins(only) {
  const entries = await readdir(PLUGINS_DIR, { withFileTypes: true })
  const names = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    if (only !== undefined && !only.has(entry.name)) continue
    const manifest = JSON.parse(await readFile(path.join(PLUGINS_DIR, entry.name, 'package.json'), 'utf8'))
    if (manifest.dsh?.bundle?.patch === undefined) continue
    names.push(entry.name)
  }
  if (only !== undefined) {
    const missing = [...only].filter(name => !names.includes(name))
    if (missing.length > 0) throw new Error(`unknown plugin(s): ${missing.join(', ')}`)
  }
  return names
}

/**
 * Run one command to completion and return its output.
 * @param command - executable or script.
 * @param args - arguments after it.
 * @param options - working directory, environment additions, and stdin input.
 * @returns stdout, stderr, and exit code.
 */
function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', code => resolve({ code, stdout, stderr }))
  })
}

/**
 * Fail with the command's trailing output, which is where npm and DSH put the cause.
 * @param label - what the command was doing.
 * @param result - the completed command.
 */
function assertOk(label, result) {
  if (result.code === 0) return result
  const tail = `${result.stdout}\n${result.stderr}`.trim().split(/\r?\n/).slice(-25).join('\n')
  throw new Error(`${label} failed (exit ${result.code}):\n${tail}`)
}

/**
 * Resolve the DSH CLI entry point inside one installation.
 * @param installDir - directory holding `node_modules/@deepseek-ai/dsh`.
 * @returns the CLI script path and its exact version.
 */
async function resolveCli(installDir) {
  const packageDir = path.join(installDir, 'node_modules', '@deepseek-ai', 'dsh')
  const manifest = JSON.parse(await readFile(path.join(packageDir, 'package.json'), 'utf8'))
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.dsh
  if (typeof bin !== 'string') throw new Error(`@deepseek-ai/dsh@${manifest.version} declares no dsh bin`)
  return { script: path.join(packageDir, bin), version: manifest.version }
}

/**
 * Install one DSH release and prepare an isolated home.
 * @param spec - exact version or npm dist-tag.
 * @param workDir - temporary directory for this version.
 * @returns the CLI, its version, and the DSH home.
 */
async function installDsh(spec, workDir) {
  const installDir = path.join(workDir, 'install')
  const home = path.join(workDir, 'home')
  await mkdir(installDir, { recursive: true })
  await mkdir(home, { recursive: true })
  await writeFile(path.join(installDir, 'package.json'), `${JSON.stringify({
    name: 'dshx-compat-install',
    private: true,
  }, null, 2)}\n`)

  console.log(`  installing @deepseek-ai/dsh@${spec}…`)
  const installed = await run('npm', [
    'install',
    '--prefix', installDir,
    '--no-audit',
    '--no-fund',
    '--no-save',
    `@deepseek-ai/dsh@${spec}`,
  ])
  assertOk(`installing DSH ${spec}`, installed)

  const cli = await resolveCli(installDir)
  return { ...cli, home }
}

/**
 * Create the throwaway profile and install every bundle into it.
 * @param cli - DSH CLI script.
 * @param home - isolated DSH home.
 * @param plugins - plugin directory names.
 * @param workDir - temporary directory holding logs.
 */
async function prepareProfile(cli, home, plugins, workDir) {
  const env = { DSH_HOME: home, NO_COLOR: '1', CI: '1' }
  const init = await run(process.execPath, [cli, '--profile', 'compat', '--from-default-profile', 'web', '--dump-config'], { env })
  assertOk('initializing the compat profile', init)

  for (const plugin of plugins) {
    const dir = path.join(PLUGINS_DIR, plugin)
    const added = await run(process.execPath, [cli, 'plugin', '--profile', 'compat', 'add', '--save-exact', dir], { env })
    if (added.code !== 0) {
      const tail = `${added.stdout}\n${added.stderr}`.trim().split(/\r?\n/).slice(-15).join('\n')
      throw new Error(`DSH rejected ${plugin}; it no longer loads on this version:\n${tail}`)
    }
  }

  const dump = await run(process.execPath, [cli, '--profile', 'compat', '--dump-config'], { env })
  assertOk('dumping the compat profile', dump)
  for (const plugin of plugins) {
    if (!dump.stdout.includes(`dshx-${plugin}`)) {
      throw new Error(`the compat profile has no row for ${plugin}`)
    }
  }
  await writeFile(path.join(workDir, 'profile-dump.txt'), dump.stdout)
}

/**
 * Start `dsh web` and resolve once it prints its tokenized URL.
 * @param cli - DSH CLI script.
 * @param home - isolated DSH home.
 * @returns the child process, its tokenized URL, and an accessor for the boot output.
 */
function startWeb(cli, home) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      cli,
      '--profile', 'compat',
      '--host', '127.0.0.1',
      '--port', '0',
      '--no-open',
    ], {
      env: { ...process.env, DSH_HOME: home, NO_COLOR: '1', CI: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill('SIGKILL')
      reject(new Error(`dsh web did not print its URL within ${BOOT_TIMEOUT_MS / 1000}s:\n${output.slice(-2000)}`))
    }, BOOT_TIMEOUT_MS)
    const onData = chunk => {
      output += chunk
      const match = output.match(/dsh web: (http:\/\/\S+)/)
      if (match === null || settled) return
      settled = true
      clearTimeout(timer)
      resolve({ child, url: match[1].replace(/[).,]+$/, ''), output: () => output })
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('error', error => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', code => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new Error(`dsh web exited with ${code} before printing its URL:\n${output.slice(-2000)}`))
    })
  })
}

/**
 * Fetch one URL without following redirects.
 * @param url - request target.
 * @param options - headers and redirect policy.
 * @returns status, headers, and body text.
 */
async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: options.headers,
    redirect: options.redirect ?? 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  return { status: response.status, headers: response.headers, body: await response.text() }
}

/**
 * Exchange the printed token URL for the session cookie the Web app sets.
 * @param url - tokenized URL printed by `dsh web`.
 * @returns the cookie header value for later requests.
 */
async function authenticate(url) {
  const first = await request(url)
  if (first.status !== 303 && first.status !== 302) {
    throw new Error(`the token URL answered ${first.status} instead of a redirect`)
  }
  const cookies = first.headers.getSetCookie().map(value => value.split(';')[0])
  if (cookies.length === 0) throw new Error('the token URL set no cookie')
  return cookies.join('; ')
}

/**
 * Verify the Host routes, the Web shell, and every Client boot-manifest entry.
 * @param url - tokenized URL printed by `dsh web`.
 * @param plugins - plugin directory names under test.
 * @returns human-readable checks performed.
 */
async function checkWeb(url, plugins) {
  const cookie = await authenticate(url)
  const origin = new URL(url).origin
  const checks = []

  const page = await request(`${origin}/`, { headers: { cookie } })
  if (page.status !== 200) throw new Error(`the Web shell answered ${page.status}`)
  if (!page.body.includes('__DSH_BOOT__')) throw new Error('the Web shell response is not the DSH boot page')
  checks.push('shell')

  for (const plugin of plugins) {
    const route = ROUTES[plugin]
    if (route === undefined) {
      throw new Error(`${plugin}: add its Host route to ROUTES in scripts/compat.mjs so the matrix covers it`)
    }
    const response = await request(`${origin}${route}`, { headers: { cookie } })
    if (response.status !== 200) {
      throw new Error(`${plugin}: Host route ${route} answered ${response.status}; the bundle did not activate`)
    }
    checks.push(`${plugin}:host`)
  }

  for (const plugin of plugins) {
    const marker = CLIENT_MARKERS[plugin]
    if (marker === undefined) {
      throw new Error(`${plugin}: add its Client bundle to CLIENT_MARKERS in scripts/compat.mjs so the matrix covers it`)
    }
    if (!page.body.includes(marker)) {
      const listed = [...page.body.matchAll(/@dshx\/[\w-]+\/client\.js/g)].map(match => match[0])
      throw new Error(`${plugin}: the Web boot manifest does not list ${marker} (listed: ${listed.join(', ') || 'none'})`)
    }
    checks.push(`${plugin}:client`)
  }

  return checks
}

/**
 * Stop the Web process, escalating if it ignores SIGTERM.
 * @param child - the spawned `dsh web` process.
 */
async function stopWeb(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  await new Promise(resolve => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolve()
    }, 15_000)
    child.once('close', () => {
      clearTimeout(timer)
      resolve()
    })
    child.kill('SIGTERM')
  })
}

/**
 * Run one whole compatibility check for one DSH spec.
 * @param spec - exact version or npm dist-tag.
 * @param plugins - plugin directory names.
 * @param baseDir - parent directory for per-version work directories.
 * @returns the resolved version and the checks that passed.
 */
async function checkVersion(spec, plugins, baseDir) {
  const workDir = await mkdtemp(path.join(baseDir, 'dsh-'))
  console.log(`\nDSH ${spec}`)
  try {
    const { script, version, home } = await installDsh(spec, workDir)
    console.log(`  resolved ${version}`)
    await prepareProfile(script, home, plugins, workDir)
    const web = await startWeb(script, home)
    try {
      const checks = await checkWeb(web.url, plugins)
      return { version, checks }
    } finally {
      await stopWeb(web.child)
      await writeFile(path.join(workDir, 'web.log'), web.output())
    }
  } finally {
    if (!process.env.DSH_COMPAT_KEEP) await rm(workDir, { recursive: true, force: true })
  }
}

async function main() {
  const { specs, plugins: requested, keep } = parseArgs(process.argv.slice(2))
  const plugins = await listPlugins(requested)
  const baseDir = await mkdtemp(path.join(tmpdir(), 'dshx-compat-'))
  if (keep) {
    process.env.DSH_COMPAT_KEEP = '1'
    console.log(`keeping work directories under ${baseDir}`)
  }

  const results = []
  let failed = false
  for (const spec of specs) {
    try {
      const result = await checkVersion(spec, plugins, baseDir)
      results.push({ spec, ...result, ok: true })
      console.log(`  ✓ ${result.version}: ${result.checks.length} checks passed`)
    } catch (error) {
      failed = true
      results.push({ spec, ok: false, error: error.message })
      console.error(`  ✗ ${spec}: ${error.message}`)
    }
  }

  console.log('\nCompatibility matrix')
  for (const result of results) {
    console.log(`  ${result.ok ? '✓' : '✗'} ${result.version ?? result.spec}: ${result.ok ? `${result.checks.length} checks` : result.error.split('\n')[0]}`)
  }
  if (!keep) await rm(baseDir, { recursive: true, force: true })
  else console.log(`\nwork directories kept under ${baseDir}`)
  if (failed) process.exitCode = 1
}

await main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
