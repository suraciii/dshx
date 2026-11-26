#!/usr/bin/env node
/**
 * Build market/index.json (DSH plugin market index format 1) from plugins/.
 *
 * Each new plugin version is pinned to a commit that already contains that
 * version, so the index never points at an uncommitted or unpushed tree.
 *
 * Run: pnpm market [--commit <ref>] [--check]
 */
import { execFileSync } from 'node:child_process'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseMarketIndex } from '@deepseek-ai/dsh-plugin-market-index'
import {
  AUTHOR, MARKET_DIR, MARKET_INDEX, MARKET_URL, PLUGINS_DIR, REPOSITORY_URL, ROOT,
} from './project.mjs'

const ICON_TYPES = new Map([
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
])
const MAX_INLINE_ICON_BYTES = 32 * 1024

/** Print a failure and exit nonzero. */
function die(message) {
  console.error(`error: ${message}`)
  process.exit(1)
}

/** Run git in the repository and return trimmed stdout. */
function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
}

/** Read JSON, treating a missing file as absent. */
async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw error
  }
}

/** Inline one package icon as a data URL, or omit it when it exceeds the market bound. */
async function iconDataUrl(base, manifest) {
  const reference = manifest.icon ?? manifest.exports?.['./icon']
  if (typeof reference !== 'string') return undefined
  const file = path.join(base, reference.replace(/^\.\//, ''))
  const type = ICON_TYPES.get(path.extname(file).toLowerCase())
  if (type === undefined) return undefined
  const bytes = await readFile(file)
  if (bytes.length > MAX_INLINE_ICON_BYTES) return undefined
  return `data:${type};base64,${bytes.toString('base64')}`
}

/** Collect one localized display field from the package locale files. */
async function localizedMeta(base, key) {
  const dir = path.join(base, 'locale')
  let files = []
  try {
    files = (await readdir(dir)).filter(file => file.endsWith('.json')).sort()
  } catch {
    return undefined
  }
  const text = {}
  for (const file of files) {
    const language = path.basename(file, '.json')
    try {
      const value = JSON.parse(await readFile(path.join(dir, file), 'utf8'))?.meta?.[key]
      if (typeof value === 'string' && value.trim() !== '') text[language] = value
    } catch {
      // A malformed locale is reported by pnpm check.
    }
  }
  return Object.keys(text).length > 0 ? text : undefined
}

let commitRef = 'HEAD'
let checkOnly = false
const argv = process.argv.slice(2)
for (let index = 0; index < argv.length; index += 1) {
  const arg = argv[index]
  if (arg === '--commit') {
    index += 1
    if (argv[index] === undefined) die('--commit needs a ref')
    commitRef = argv[index]
  } else if (arg.startsWith('--commit=')) {
    commitRef = arg.slice('--commit='.length)
  } else if (arg === '--check') {
    checkOnly = true
  } else if (arg === '--help' || arg === '-h') {
    console.log('usage: pnpm market [--commit <ref>] [--check]')
    process.exit(0)
  } else {
    die(`unknown argument: ${arg}`)
  }
}

if (checkOnly) {
  const document = await readJson(MARKET_INDEX)
  if (document === undefined) {
    console.log('market/index.json does not exist yet; run pnpm market')
    process.exit(0)
  }
  let index
  try {
    index = parseMarketIndex(document, MARKET_URL)
  } catch (error) {
    die(`market/index.json is invalid: ${error.message}`)
  }
  console.log(`market/index.json is valid (${index.plugins.length} plugin${index.plugins.length === 1 ? '' : 's'})`)
  process.exit(0)
}

const dirs = (await readdir(PLUGINS_DIR, { withFileTypes: true }).catch(() => []))
  .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
  .map(entry => entry.name)
  .sort()

const previousDocument = await readJson(MARKET_INDEX)
let previous
if (previousDocument !== undefined) {
  try {
    previous = parseMarketIndex(previousDocument, MARKET_URL)
  } catch (error) {
    die(`existing market/index.json is invalid: ${error.message}`)
  }
}
const previousPlugins = new Map((previous?.plugins ?? []).map(plugin => [plugin.name, plugin]))

let commit
const notes = []
const plugins = []
for (const dir of dirs) {
  const base = path.join(PLUGINS_DIR, dir)
  const manifest = JSON.parse(await readFile(path.join(base, 'package.json'), 'utf8'))
  if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string') {
    die(`plugins/${dir}/package.json needs a string name and version`)
  }
  const range = manifest.engines?.dsh
  if (typeof range !== 'string' || range.trim() === '') {
    die(`${manifest.name} needs engines.dsh before it can be listed in the market`)
  }

  const previousPlugin = previousPlugins.get(manifest.name)
  const versions = new Map((previousPlugin?.versions ?? []).map(version => [version.version, version]))
  let entry = versions.get(manifest.version)
  if (entry === undefined) {
    commit = commit ?? git('rev-parse', commitRef)
    if (!/^[0-9a-f]{40}$/.test(commit)) die(`${commitRef} does not resolve to a commit`)
    let committed
    try {
      committed = JSON.parse(git('show', `${commit}:plugins/${dir}/package.json`))
    } catch {
      die(`${manifest.name}: commit ${commit} does not contain plugins/${dir}/package.json; commit the plugin before building the market`)
    }
    if (committed.version !== manifest.version) {
      die(`${manifest.name}: commit ${commit} has version ${committed.version}, but the working tree has ${manifest.version}; commit the version bump first or pass --commit`)
    }
    entry = {
      version: manifest.version,
      publishTimestamp: Number(git('show', '-s', '--format=%ct', commit)),
      source: { type: 'git', url: REPOSITORY_URL, commit, path: `plugins/${dir}` },
      engines: { dsh: range },
    }
  } else {
    notes.push(`${manifest.name}@${manifest.version}: reused the commit already recorded in market/index.json`)
  }

  const icon = await iconDataUrl(base, manifest)
  if (icon === undefined) notes.push(`${manifest.name}: no inline icon (unsupported format or over 32 KiB)`)
  const title = await localizedMeta(base, 'title')
  const description = await localizedMeta(base, 'description')
  const keywords = Array.isArray(manifest.keywords) ? manifest.keywords.filter(value => typeof value === 'string') : []
  versions.set(entry.version, entry)
  const ordered = [entry, ...[...versions.values()].filter(version => version.version !== entry.version)]

  plugins.push({
    name: manifest.name,
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(icon === undefined ? {} : { icon }),
    ...(AUTHOR === undefined ? {} : { author: AUTHOR }),
    ...(REPOSITORY_URL === '' ? {} : { repository: { url: REPOSITORY_URL, directory: `plugins/${dir}` } }),
    ...(keywords.length === 0 ? {} : { metadata: { keywords } }),
    'dist-tags': { latest: manifest.version },
    versions: ordered,
  })
}

const document = {
  format: 1,
  title: { en: 'dshx plugins', zh: 'dshx 插件' },
  description: { en: 'Personal DeepSeek Harness plugins.', zh: '个人 DeepSeek Harness 插件。' },
  plugins,
}
parseMarketIndex(document, MARKET_URL)
await mkdir(MARKET_DIR, { recursive: true })
await writeFile(MARKET_INDEX, `${JSON.stringify(document, null, 2)}\n`)

console.log(`Wrote market/index.json (${plugins.length} plugin${plugins.length === 1 ? '' : 's'})`)
for (const plugin of plugins) {
  const latest = plugin['dist-tags'].latest
  const total = plugin.versions.length
  console.log(`  ${plugin.name}  ${latest}  ${total} version${total === 1 ? '' : 's'}`)
}
if (commit !== undefined) console.log(`\nPinned commit: ${commit}`)
console.log(`\nIndex URL: ${MARKET_URL}`)
console.log('Push the pinned commit before sharing the index; installs fetch exactly that commit.')
for (const note of notes) console.log(`! ${note}`)
