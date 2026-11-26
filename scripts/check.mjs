#!/usr/bin/env node
/**
 * Validate every bundle under plugins/ against the DSH bundle contract.
 *
 * Run: pnpm check
 */
import { spawnSync } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { parseMarketIndex } from '@deepseek-ai/dsh-plugin-market-index'
import { parse as parseYaml } from 'yaml'
import { MARKET_INDEX, MARKET_UPSTREAM, MARKET_URL, PLUGINS_DIR, ROOT } from './project.mjs'

const SCOPE = '@dshx/'
const ID_PREFIX = 'dshx-'
const ICON_MAX_BYTES = 256 * 1024
const ICON_EXTENSIONS = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp'])

const problems = []
const warnings = []
const rows = []
const rowOwners = new Map()

/** Record one blocking problem for a plugin. */
function fail(plugin, message) {
  problems.push(`${plugin}: ${message}`)
}

/** Record one non-blocking observation. */
function warn(plugin, message) {
  warnings.push(`${plugin}: ${message}`)
}

/** Escape one literal character for a RegExp. */
function escapeRegExp(char) {
  return char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Match a package-relative path against a `files` entry; a literal directory covers its subtree. */
function matchesPattern(relative, pattern) {
  const normalized = String(pattern).replace(/^\.\//, '').split(path.sep).join('/')
  if (!normalized.includes('*') && !normalized.includes('?')) {
    return relative === normalized || relative.startsWith(`${normalized}/`)
  }
  const source = [...normalized].map(char => {
    if (char === '*') return '.*'
    if (char === '?') return '.'
    return escapeRegExp(char)
  }).join('')
  return new RegExp(`^${source}$`).test(relative)
}

/** Collect every package-relative file path, skipping installed dependencies. */
async function listFiles(dir, base = dir, files = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await listFiles(full, base, files)
    else files.push(path.relative(base, full).split(path.sep).join('/'))
  }
  return files
}

/** Whether target resolves inside base without escaping it. */
function isInside(base, target) {
  const relative = path.relative(base, target)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

/** Read the bundle patch and check the rows it declares. */
async function checkPatch(dir, base, manifest, patchRel) {
  const patchPath = path.join(base, patchRel)
  let document
  try {
    document = parseYaml(await readFile(patchPath, 'utf8'))
  } catch (error) {
    fail(dir, `${patchRel} is unreadable or invalid YAML (${error.message})`)
    return
  }
  if (!Array.isArray(document)) {
    fail(dir, `${patchRel} must be a YAML array`)
    return
  }
  const patchRows = []
  for (const item of document) {
    if (item === null || typeof item !== 'object') continue
    if (Array.isArray(item.insert)) {
      for (const row of item.insert) if (row !== null && typeof row === 'object') patchRows.push(row)
    } else if (typeof item.id === 'string' || typeof item.name === 'string') {
      patchRows.push(item)
    }
  }
  const own = patchRows.filter(row => row.name === manifest.name)
  if (own.length !== 1) {
    fail(dir, `${patchRel} must insert exactly one row named "${manifest.name}" (found ${own.length})`)
  }
  for (const row of patchRows) {
    if (typeof row.id !== 'string' || row.id.trim() === '') {
      fail(dir, `${patchRel} has a row without an id`)
      continue
    }
    if (row.name === manifest.name && !row.id.startsWith(ID_PREFIX)) {
      fail(dir, `row id "${row.id}" must start with "${ID_PREFIX}"`)
    }
    const owner = rowOwners.get(row.id)
    if (owner === undefined) rowOwners.set(row.id, dir)
    else if (owner === dir) fail(dir, `row id "${row.id}" is declared more than once`)
    else fail(dir, `row id "${row.id}" is already declared by ${owner}`)
  }
}

/** Check the icon named by the manifest. */
async function checkIcon(dir, base, iconRel) {
  const iconAbs = path.resolve(base, iconRel)
  if (!isInside(base, iconAbs)) {
    fail(dir, 'icon must stay inside the package')
    return
  }
  const extension = path.extname(iconAbs).toLowerCase()
  if (!ICON_EXTENSIONS.has(extension)) {
    fail(dir, `icon must be SVG, PNG, JPEG, or WebP (found "${extension || 'no extension'}")`)
    return
  }
  let info
  try {
    info = await stat(iconAbs)
  } catch {
    fail(dir, `icon file ${iconRel} is missing`)
    return
  }
  if (!info.isFile()) {
    fail(dir, 'icon must be a regular file')
    return
  }
  if (info.size > ICON_MAX_BYTES) fail(dir, `icon exceeds 256 KiB (${info.size} bytes)`)
  if (extension === '.svg' && !(await readFile(iconAbs, 'utf8')).trimStart().startsWith('<svg')) {
    fail(dir, 'icon SVG does not start with <svg')
  }
}

/** Validate display metadata for every locale file. */
async function checkLocales(dir, base, present) {
  const localeDir = path.join(base, 'locale')
  let files = []
  try {
    files = (await readdir(localeDir)).filter(file => file.endsWith('.json')).sort()
  } catch {
    fail(dir, 'locale/ directory is missing')
    return
  }
  if (!files.includes('en.json')) fail(dir, 'locale/en.json is required')
  if (!files.includes('zh.json')) warn(dir, 'locale/zh.json is missing')
  const details = new Set()
  for (const file of files) {
    const relative = `locale/${file}`
    let locale
    try {
      locale = JSON.parse(await readFile(path.join(localeDir, file), 'utf8'))
    } catch (error) {
      fail(dir, `${relative} is invalid JSON (${error.message})`)
      continue
    }
    const meta = locale?.meta
    if (typeof meta?.title !== 'string' || meta.title.trim() === '') fail(dir, `${relative} needs meta.title`)
    else if (meta.title.includes('TODO')) fail(dir, `${relative} meta.title still contains a TODO placeholder`)
    if (typeof meta?.description !== 'string' || meta.description.trim() === '') {
      fail(dir, `${relative} needs meta.description`)
    } else if (meta.description.includes('TODO')) {
      fail(dir, `${relative} meta.description still contains a TODO placeholder`)
    }
    if (meta?.detail === undefined) continue
    if (typeof meta.detail !== 'string' || meta.detail.trim() === '') {
      fail(dir, `${relative} meta.detail must be a path`)
      continue
    }
    const detailAbs = path.resolve(base, meta.detail)
    if (!isInside(base, detailAbs)) fail(dir, `${relative} meta.detail must stay inside the package`)
    else if (!present.has(meta.detail.replace(/^\.\//, ''))) fail(dir, `${relative} meta.detail file ${meta.detail} is missing`)
    else details.add(detailAbs)
  }
  for (const detailAbs of details) {
    if ((await readFile(detailAbs, 'utf8')).includes('TODO')) {
      fail(dir, `${path.relative(base, detailAbs)} still contains a TODO placeholder`)
    }
  }
}

/** Validate one plugin directory; records problems, warnings, and one summary row. */
async function checkPlugin(dir) {
  const base = path.join(PLUGINS_DIR, dir)
  let manifest
  try {
    manifest = JSON.parse(await readFile(path.join(base, 'package.json'), 'utf8'))
  } catch (error) {
    fail(dir, `package.json is missing or invalid JSON (${error.message})`)
    return
  }

  const expectedName = SCOPE + dir
  if (manifest.name !== expectedName) fail(dir, `package name must be "${expectedName}"`)
  if (typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version)) {
    fail(dir, 'version must be a semver string such as 0.1.0')
  }
  if (manifest.type !== 'module') fail(dir, 'package.json must set "type": "module"')
  if (typeof manifest.description !== 'string' || manifest.description.trim() === '') {
    fail(dir, 'description must be a non-empty string')
  } else if (manifest.description.includes('TODO')) {
    fail(dir, 'description still contains a TODO placeholder')
  }

  const range = manifest.engines?.dsh
  if (range === undefined) warn(dir, 'engines.dsh is missing; the plugin accepts any DSH version')
  else if (typeof range !== 'string' || range.trim() === '') fail(dir, 'engines.dsh must be a non-empty semver range')

  const present = new Set(await listFiles(base).catch(() => []))
  const client = manifest.dsh?.client !== undefined
  if (client && manifest.dsh.client?.platform !== undefined && manifest.dsh.client.platform !== 'web') {
    fail(dir, 'only platform "web" is supported by this repository')
  }

  const patchRel = manifest.dsh?.bundle?.patch
  if (typeof patchRel !== 'string' || patchRel.trim() === '') {
    fail(dir, 'dsh.bundle.patch must name the bundle patch file')
  } else {
    await checkPatch(dir, base, manifest, patchRel)
  }

  const exportsField = manifest.exports !== null && typeof manifest.exports === 'object' ? manifest.exports : undefined
  const entry = exportsField?.['.']
  if (typeof entry !== 'string') fail(dir, 'exports["."] must point at index.js')
  else if (!present.has(entry.replace(/^\.\//, ''))) fail(dir, `entry file ${entry} is missing`)
  if (exportsField === undefined || !Object.hasOwn(exportsField, './locale/*.json')) {
    fail(dir, 'exports must include "./locale/*.json"')
  }
  if (client) {
    const clientEntry = exportsField?.['./client']
    if (typeof clientEntry !== 'string') fail(dir, 'exports["./client"] must point at client.js for a Web plugin')
    else if (!present.has(clientEntry.replace(/^\.\//, ''))) fail(dir, `client entry ${clientEntry} is missing`)
  }

  const iconRel = (manifest.icon ?? exportsField?.['./icon'])?.replace(/^\.\//, '')
  if (iconRel === undefined) {
    fail(dir, 'exports must include "./icon" (or a package-level "icon")')
  } else {
    await checkIcon(dir, base, iconRel)
  }

  const files = Array.isArray(manifest.files) ? manifest.files : []
  if (files.length === 0) fail(dir, 'files must list the runtime files')
  for (const pattern of files) {
    if (typeof pattern !== 'string' || pattern.trim() === '') {
      fail(dir, 'files entries must be non-empty strings')
      continue
    }
    if (![...present].some(relative => matchesPattern(relative, pattern))) {
      fail(dir, `files entry "${pattern}" matches no file`)
    }
  }
  if (files.length > 0) {
    const required = ['index.js', 'cordis.patch.yml', 'locale/en.json', ...(client ? ['client.js'] : [])]
    if (iconRel !== undefined) required.push(iconRel)
    for (const relative of required) {
      if (!files.some(pattern => matchesPattern(relative, pattern))) {
        fail(dir, `files does not include ${relative}`)
      }
    }
  }

  await checkLocales(dir, base, present)

  for (const relative of ['index.js', ...(client ? ['client.js'] : [])]) {
    if (!present.has(relative)) {
      fail(dir, `${relative} is missing`)
      continue
    }
    const result = spawnSync(process.execPath, ['--check', path.join(base, relative)], { encoding: 'utf8' })
    if (result.status !== 0) {
      const line = (result.stderr ?? '').split('\n').find(text => text.includes('Error')) ?? 'unknown error'
      fail(dir, `${relative} has a syntax error: ${line.trim()}`)
    }
  }

  rows.push({ dir, name: manifest.name, version: manifest.version, kind: client ? 'host + web' : 'host' })
}

/** Validate market/index.json against format 1 and the current plugin manifests. */
async function checkMarket(dirs) {
  let document
  try {
    document = JSON.parse(await readFile(MARKET_INDEX, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') fail('market/index.json', `unreadable or invalid JSON (${error.message})`)
    return
  }
  let index
  try {
    index = parseMarketIndex(document, MARKET_URL)
  } catch (error) {
    fail('market/index.json', error.message)
    return
  }
  const manifests = new Map()
  for (const dir of dirs) {
    try {
      manifests.set(dir, JSON.parse(await readFile(path.join(PLUGINS_DIR, dir, 'package.json'), 'utf8')))
    } catch {
      // checkPlugin already reports the broken manifest.
    }
  }
  const listed = new Map(index.plugins.map(plugin => [plugin.name, plugin]))
  let upstreamPlugins = []
  try {
    const upstream = JSON.parse(await readFile(MARKET_UPSTREAM, 'utf8'))
    if (!Array.isArray(upstream?.plugins)) fail('market/upstream.json', 'plugins must be an array')
    else upstreamPlugins = upstream.plugins
  } catch (error) {
    if (error.code !== 'ENOENT') fail('market/upstream.json', `unreadable or invalid JSON (${error.message})`)
  }
  const upstreamNames = new Set()
  for (const plugin of upstreamPlugins) {
    if (plugin === null || typeof plugin !== 'object' || typeof plugin.name !== 'string' || plugin.name.trim() === '') {
      fail('market/upstream.json', 'every entry needs a string name')
      continue
    }
    if (upstreamNames.has(plugin.name)) {
      fail('market/upstream.json', `${plugin.name} is listed more than once`)
      continue
    }
    upstreamNames.add(plugin.name)
    if ([...manifests.values()].some(manifest => manifest.name === plugin.name)) {
      fail('market/upstream.json', `${plugin.name} collides with a local plugin`)
    }
    if (!Array.isArray(plugin.versions) || plugin.versions.length === 0) {
      fail('market/upstream.json', `${plugin.name} needs a non-empty versions array`)
      continue
    }
    const entry = listed.get(plugin.name)
    if (entry === undefined) {
      warn('market/upstream.json', `${plugin.name} is missing from market/index.json; run pnpm market`)
      continue
    }
    for (const version of plugin.versions) {
      if (typeof version?.version !== 'string') continue
      if (!entry.versions.some(item => item.version === version.version)) {
        warn('market/upstream.json', `${plugin.name}@${version.version} is missing from market/index.json; run pnpm market`)
      }
    }
  }
  for (const [dir, manifest] of manifests) {
    const plugin = listed.get(manifest.name)
    if (plugin === undefined) {
      warn(dir, 'market/index.json has no entry for this plugin; run pnpm market')
      continue
    }
    const newest = plugin.versions[0]?.version
    if (newest !== manifest.version) {
      warn(dir, `market/index.json lists ${newest ?? 'no version'}, manifest is ${manifest.version}; run pnpm market`)
    }
  }
  const names = new Set([...manifests.values()].map(manifest => manifest.name))
  for (const name of listed.keys()) {
    if (!names.has(name) && !upstreamNames.has(name)) {
      warn('market/index.json', `lists ${name}, but no plugin directory declares that package`)
    }
  }
}

/** Print the collected results and set the exit code. */
function printReport() {
  if (rows.length > 0) {
    const nameWidth = Math.max(...rows.map(row => row.name.length))
    const dirWidth = Math.max(...rows.map(row => row.dir.length))
    for (const row of rows) {
      console.log(`✓ ${row.dir.padEnd(dirWidth)}  ${row.name.padEnd(nameWidth)}  ${row.version.padEnd(7)}  ${row.kind}`)
    }
    console.log('')
    console.log(`${rows.length} plugin${rows.length === 1 ? '' : 's'} checked`)
  }
  for (const warning of warnings) console.log(`! ${warning}`)
  for (const problem of problems) console.error(`✗ ${problem}`)
  if (problems.length > 0) {
    console.error('')
    console.error(`${problems.length} problem${problems.length === 1 ? '' : 's'} found`)
    process.exitCode = 1
  }
}

const entries = await readdir(PLUGINS_DIR, { withFileTypes: true }).catch(() => [])
const dirs = entries
  .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
  .map(entry => entry.name)
  .sort()
if (dirs.length === 0) {
  console.log('No plugins yet. Scaffold one with: pnpm new-plugin <name>')
} else {
  for (const dir of dirs) await checkPlugin(dir)
}
await checkMarket(dirs)
printReport()
