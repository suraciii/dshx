/**
 * Shared repository facts for the dshx scripts.
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'

export const ROOT = path.resolve(import.meta.dirname, '..')
export const PLUGINS_DIR = path.join(ROOT, 'plugins')
export const MARKET_DIR = path.join(ROOT, 'market')
export const MARKET_INDEX = path.join(MARKET_DIR, 'index.json')
export const MARKET_UPSTREAM = path.join(MARKET_DIR, 'upstream.json')

const manifest = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'))

/** Author shown on market entries. */
export const AUTHOR = typeof manifest.author === 'string' ? manifest.author : undefined

/** Repository web URL without the git+ prefix or trailing .git. */
export const REPOSITORY_URL = String(manifest.repository?.url ?? '')
  .replace(/^git\+/, '')
  .replace(/\.git$/, '')

/** Raw URL of the committed market index on the main branch. */
export const MARKET_URL = `${REPOSITORY_URL.replace(/^https:\/\/github\.com\//, 'https://raw.githubusercontent.com/')}/main/market/index.json`
