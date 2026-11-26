#!/usr/bin/env node
/**
 * Add or update a third-party plugin in market/upstream.json from the npm registry.
 *
 * The entry records metadata only: installs still fetch the package from npm, so
 * this repository never hosts third-party code.
 *
 * Run: pnpm market:add <name>[@<version>]
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { parseMarketIndex } from '@deepseek-ai/dsh-plugin-market-index'
import { MARKET_DIR, MARKET_UPSTREAM } from './project.mjs'

/** Print a failure and exit nonzero. */
function die(message) {
  console.error(`error: ${message}`)
  process.exit(1)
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

/** Split `name@version`, keeping a leading scope `@` out of the split. */
function splitSpec(spec) {
  const at = spec.lastIndexOf('@')
  if (at <= 0) return { name: spec, version: undefined }
  return { name: spec.slice(0, at), version: spec.slice(at + 1) }
}

/** Human-readable title from a package name: `@scope/dsh-mermaid` -> `Mermaid`. */
function humanizeName(name) {
  const base = name.slice(name.lastIndexOf('/') + 1)
  const stripped = base.startsWith('dsh-') ? base.slice(4) : base
  const words = stripped.split('-').filter(Boolean)
  if (words.length === 0) return name
  return [words[0][0].toUpperCase() + words[0].slice(1), ...words.slice(1)].join(' ')
}

/** Turn a manifest repository value into an https URL. */
function repositoryUrl(value) {
  const url = typeof value === 'string' ? value : value?.url
  if (typeof url !== 'string') return undefined
  const cleaned = url.replace(/^git\+/, '').replace(/\.git$/, '')
  return /^https?:\/\//.test(cleaned) ? cleaned : undefined
}

/** Whether a URL is plain http(s). */
function isHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\//.test(value)
}

const spec = process.argv[2]
if (spec === undefined || spec.startsWith('-')) {
  console.log('usage: pnpm market:add <name>[@<version>]')
  process.exit(spec === undefined ? 1 : 0)
}
const { name, version: requested } = splitSpec(spec)
if (name.trim() === '') die(`invalid package spec: ${spec}`)

const registryName = name.replace('/', '%2F')
let response
try {
  response = await fetch(`https://registry.npmjs.org/${registryName}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  })
} catch (error) {
  die(`cannot reach the npm registry for ${name}: ${error.message}`)
}
if (!response.ok) die(`npm registry returned ${response.status} for ${name}`)
const document = await response.json()
const version = requested ?? document['dist-tags']?.latest
if (typeof version !== 'string' || version === '') die(`${name} has no latest version; pass one explicitly`)
const manifest = document.versions?.[version]
if (manifest === undefined) die(`${name}@${version} is not published on npm`)
const published = document.time?.[version]
if (typeof published !== 'string' || Number.isNaN(Date.parse(published))) {
  die(`npm does not report a publish time for ${name}@${version}`)
}

const bundlePatch = manifest.dsh?.bundle?.patch
if (typeof bundlePatch !== 'string' || bundlePatch.trim() === '') {
  die(`${name}@${version} does not declare dsh.bundle.patch; it is not a DSH bundle`)
}
const enginesDsh = manifest.engines?.dsh
if (enginesDsh !== undefined && (typeof enginesDsh !== 'string' || enginesDsh.trim() === '')) {
  die(`${name}@${version} has an invalid engines.dsh field`)
}
const keywords = Array.isArray(manifest.keywords) ? manifest.keywords.filter(value => typeof value === 'string') : []
const repository = repositoryUrl(manifest.repository)
const author = typeof manifest.author === 'string'
  ? manifest.author
  : typeof manifest.author?.name === 'string' ? manifest.author.name : undefined
const entry = {
  name,
  title: { en: humanizeName(name) },
  ...(typeof manifest.description === 'string' && manifest.description.trim() !== ''
    ? { description: { en: manifest.description.trim() } }
    : {}),
  ...(author === undefined ? {} : { author }),
  ...(isHttpUrl(manifest.homepage) ? { homepage: manifest.homepage } : {}),
  ...(repository === undefined ? {} : { repository: { url: repository } }),
  ...(keywords.length === 0 ? {} : { metadata: { keywords } }),
  ...(document['dist-tags']?.latest === version ? { 'dist-tags': { latest: version } } : {}),
  versions: [{
    version,
    publishTimestamp: Math.floor(Date.parse(published) / 1000),
    source: { type: 'npm' },
    engines: enginesDsh === undefined ? {} : { dsh: enginesDsh },
  }],
}

try {
  parseMarketIndex({ format: 1, title: { en: 'entry check' }, plugins: [entry] }, 'https://example.invalid/index.json')
} catch (error) {
  die(`${name}@${version} cannot be listed: ${error.message}`)
}

let upstream
try {
  upstream = await readJson(MARKET_UPSTREAM)
} catch (error) {
  die(`market/upstream.json is invalid JSON: ${error.message}`)
}
let plugins = []
if (upstream !== undefined) {
  if (upstream === null || typeof upstream !== 'object' || Array.isArray(upstream) || !Array.isArray(upstream.plugins)) {
    die('market/upstream.json must be an object with a "plugins" array')
  }
  plugins = upstream.plugins
}
const existing = plugins.find(plugin => plugin?.name === name)
let changed = false
if (existing === undefined) {
  plugins.push(entry)
  changed = true
} else {
  for (const field of ['title', 'description', 'author', 'homepage', 'repository', 'metadata']) {
    if (existing[field] === undefined && entry[field] !== undefined) {
      existing[field] = entry[field]
      changed = true
    }
  }
  const versions = Array.isArray(existing.versions) ? existing.versions : []
  if (!versions.some(item => item?.version === version)) {
    versions.push(entry.versions[0])
    changed = true
  }
  existing.versions = versions
  if (document['dist-tags']?.latest === version && existing['dist-tags']?.latest !== version) {
    existing['dist-tags'] = { latest: version }
    changed = true
  }
}

if (!changed) {
  console.log(`${name}@${version} is already listed in market/upstream.json`)
  process.exit(0)
}
await mkdir(MARKET_DIR, { recursive: true })
await writeFile(MARKET_UPSTREAM, `${JSON.stringify({ plugins }, null, 2)}\n`)
console.log(`Added ${name}@${version} to market/upstream.json`)
console.log(`  source  npm`)
console.log(`  title   ${entry.title.en}`)
console.log('Next: edit the display text in market/upstream.json, then run pnpm market')
