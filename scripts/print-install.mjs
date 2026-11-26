#!/usr/bin/env node
/**
 * Print install commands for every plugin bundle: a linked local directory and
 * a commit-pinned Git URL, plus the market index address.
 *
 * Run: pnpm print:install [--profile <name>] [--commit <sha>]
 */
import { execFileSync } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { MARKET_URL, PLUGINS_DIR, REPOSITORY_URL, ROOT } from './project.mjs'

/** Quote one shell argument. */
function quote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`
}

/** Resolve the commit to pin, defaulting to HEAD. */
function headCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
  } catch {
    return undefined
  }
}

let profile = process.env.DSH_PROFILE ?? 'web'
let commit = headCommit()
const argv = process.argv.slice(2)
for (let index = 0; index < argv.length; index += 1) {
  const arg = argv[index]
  if (arg === '--profile') {
    index += 1
    if (argv[index] === undefined) {
      console.error('error: --profile needs a value')
      process.exit(1)
    }
    profile = argv[index]
  } else if (arg === '--commit') {
    index += 1
    if (argv[index] === undefined) {
      console.error('error: --commit needs a commit')
      process.exit(1)
    }
    commit = argv[index]
  } else if (arg === '--help' || arg === '-h') {
    console.log('usage: pnpm print:install [--profile <name>] [--commit <sha>]')
    process.exit(0)
  } else {
    console.error(`error: unknown argument: ${arg}`)
    process.exit(1)
  }
}

const dirs = (await readdir(PLUGINS_DIR, { withFileTypes: true }).catch(() => []))
  .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
  .map(entry => entry.name)
  .sort()

if (dirs.length === 0) {
  console.log('No plugins yet. Scaffold one with: pnpm new-plugin <name>')
  process.exit(0)
}

const pinned = commit ?? '<commit>'
console.log(`# profile: ${profile}`)
console.log('')
console.log('# 本地目录（开发时；pnpm 存成 link:，改文件后重新组合即生效）')
for (const dir of dirs) {
  console.log(`dsh plugin --profile ${profile} add --save-exact ${quote(path.join(PLUGINS_DIR, dir))}`)
}
console.log('')
console.log(`# Git 安装（固定到 ${commit ?? '某个 40 位 commit'}；先 push，否则拉不到）`)
for (const dir of dirs) {
  const manifest = JSON.parse(await readFile(path.join(PLUGINS_DIR, dir, 'package.json'), 'utf8'))
  console.log(`# ${manifest.name}`)
  console.log(`dsh plugin --profile ${profile} add --save-exact ${quote(`git+${REPOSITORY_URL}.git#${pinned}&path:/plugins/${dir}`)}`)
}
console.log('')
console.log(`# 插件市场索引（Plugins → Discover → Add index）`)
console.log(MARKET_URL)
console.log('')
console.log('# 装完重启 dsh web 并刷新页面，在 Plugins 页确认 bundle 已启用。')
