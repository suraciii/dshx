#!/usr/bin/env node
/**
 * Scaffold one plugin bundle under plugins/<name> from templates/plugin.
 *
 * Run: pnpm new-plugin <name> [--ui] [--title <title>] [--description <text>]
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const TEMPLATE_DIR = path.join(ROOT, 'templates', 'plugin')
const PLUGINS_DIR = path.join(ROOT, 'plugins')
const SCOPE = '@dshx/'
const ID_PREFIX = 'dshx-'
const PROFILE = process.env.DSH_PROFILE ?? 'web'

/** Print usage and exit; a message turns this into a failure. */
function usage(message) {
  if (message !== undefined) console.error(`error: ${message}\n`)
  console.error('usage: pnpm new-plugin <name> [--ui] [--title <title>] [--description <text>]')
  process.exit(message === undefined ? 0 : 1)
}

/** Turn a kebab-case name into a sentence-case title, e.g. "skill-editor" -> "Skill editor". */
function humanize(value) {
  const [first, ...rest] = value.split('-')
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(' ')
}

/** Pick a stable hue for generated artwork. */
function hueOf(value) {
  let hash = 0
  for (const char of value) hash = (hash * 31 + char.codePointAt(0)) % 360
  return hash
}

/** Collect every file below dir as a package-relative path. */
async function walk(dir, base = dir, files = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await walk(full, base, files)
    else files.push(path.relative(base, full))
  }
  return files
}

const options = { ui: false, title: undefined, description: undefined }
const names = []
const argv = process.argv.slice(2)
for (let index = 0; index < argv.length; index += 1) {
  const arg = argv[index]
  if (arg === '--ui' || arg === '--web') options.ui = true
  else if (arg === '--host' || arg === '--host-only') options.ui = false
  else if (arg === '--title') {
    index += 1
    if (argv[index] === undefined) usage('--title needs a value')
    options.title = argv[index]
  } else if (arg.startsWith('--title=')) options.title = arg.slice('--title='.length)
  else if (arg === '--description') {
    index += 1
    if (argv[index] === undefined) usage('--description needs a value')
    options.description = argv[index]
  } else if (arg.startsWith('--description=')) options.description = arg.slice('--description='.length)
  else if (arg === '--help' || arg === '-h') usage()
  else if (arg.startsWith('-')) usage(`unknown option: ${arg}`)
  else names.push(arg)
}

const name = names[0]
if (name === undefined) usage('missing plugin name')
if (names.length > 1) usage(`unexpected argument: ${names[1]}`)
if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name)) {
  usage(`invalid name "${name}": use lowercase kebab-case, e.g. skill-editor`)
}
if (name.length > 40) usage(`invalid name "${name}": keep it at most 40 characters`)

/** Normalize one display string and reject line breaks. */
function oneLine(value, label) {
  const text = String(value).trim()
  if (text === '' || text.includes('\n')) usage(`${label} must be a single non-empty line`)
  return text
}

const title = oneLine(options.title ?? humanize(name), 'title')
const description = oneLine(options.description ?? `TODO: describe what ${title} does.`, 'description')
const packageName = SCOPE + name
const rowId = ID_PREFIX + name
const target = path.join(PLUGINS_DIR, name)
if (existsSync(target)) usage(`plugins/${name} already exists`)

const tokens = {
  '{{name}}': name,
  '{{package}}': packageName,
  '{{id}}': rowId,
  '{{title}}': title,
  '{{description}}': description,
  '{{hue}}': String(hueOf(name)),
}

/** Replace every token; split/join keeps "$" and "$&" in values literal. */
function render(text) {
  let output = text
  for (const [token, value] of Object.entries(tokens)) output = output.split(token).join(value)
  return output
}

/** Produce the final content for one template file. */
function transform(relative, template) {
  if (relative === 'package.json') {
    const manifest = JSON.parse(template.split('{{package}}').join(packageName))
    manifest.name = packageName
    manifest.description = description
    if (!options.ui) {
      delete manifest.exports['./client']
      delete manifest.dsh.client
      manifest.files = manifest.files.filter(file => file !== 'client.js')
    }
    return `${JSON.stringify(manifest, null, 2)}\n`
  }
  if (relative === 'locale/en.json') {
    const locale = JSON.parse(template)
    locale.meta.title = title
    locale.meta.description = description
    return `${JSON.stringify(locale, null, 2)}\n`
  }
  if (relative === 'locale/zh.json') {
    const locale = JSON.parse(template)
    locale.meta.title = title
    locale.meta.description = `TODO: 用一句中文说明 ${title} 提供什么。`
    return `${JSON.stringify(locale, null, 2)}\n`
  }
  return render(template)
}

await mkdir(PLUGINS_DIR, { recursive: true })
for (const relative of (await walk(TEMPLATE_DIR)).sort()) {
  if (relative === 'client.js' && !options.ui) continue
  const destination = path.join(target, relative)
  await mkdir(path.dirname(destination), { recursive: true })
  const template = await readFile(path.join(TEMPLATE_DIR, relative), 'utf8')
  await writeFile(destination, transform(relative, template))
}

for (const relative of ['index.js', ...(options.ui ? ['client.js'] : [])]) {
  const result = spawnSync(process.execPath, ['--check', path.join(target, relative)], { encoding: 'utf8' })
  if (result.status !== 0) {
    console.error(`error: generated ${relative} has a syntax error:`)
    console.error(result.stderr)
    process.exit(1)
  }
}

console.log(`Created plugins/${name}`)
console.log(`  package  ${packageName}`)
console.log(`  row id   ${rowId}`)
console.log(`  kind     ${options.ui ? 'host + web' : 'host'}`)
console.log('')
console.log('Next:')
console.log(`  1. Replace the TODO text in plugins/${name}/locale/en.json, locale/zh.json, and docs/DETAIL.md`)
console.log('  2. pnpm check')
console.log('  3. pnpm test')
console.log(`  4. dsh plugin --profile ${PROFILE} add --save-exact "${target}"`)
console.log('  5. Restart dsh web, refresh, then confirm the bundle in Plugins.')
