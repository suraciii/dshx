#!/usr/bin/env node
/**
 * Print local and git install commands for every plugin bundle.
 *
 * Run: pnpm print:install [--profile <name>]
 */
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const PLUGINS_DIR = path.join(ROOT, 'plugins')
const REPOSITORY = 'suraciii/dshx'

/** Quote one shell argument. */
function quote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`
}

let profile = process.env.DSH_PROFILE ?? 'web'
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
  } else if (arg === '--help' || arg === '-h') {
    console.log('usage: pnpm print:install [--profile <name>]')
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

console.log(`# profile: ${profile}`)
console.log('')
console.log('# 本地目录（开发时；pnpm 存成 link:，改文件后重新组合即生效）')
for (const dir of dirs) {
  console.log(`dsh plugin --profile ${profile} add --save-exact ${quote(path.join(PLUGINS_DIR, dir))}`)
}
console.log('')
console.log('# Git 安装（把 <commit> 换成 40 位提交号）')
for (const dir of dirs) {
  const manifest = JSON.parse(await readFile(path.join(PLUGINS_DIR, dir, 'package.json'), 'utf8'))
  console.log(`# ${manifest.name}`)
  console.log(`dsh plugin --profile ${profile} add --save-exact ${quote(`git+https://github.com/${REPOSITORY}.git#<commit>&path:/plugins/${dir}`)}`)
}
console.log('')
console.log('# 装完重启 dsh web 并刷新页面，在 Plugins 页确认 bundle 已启用。')
