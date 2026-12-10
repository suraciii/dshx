/**
 * Durable reminder rules for command reminders.
 *
 * Rules live in one JSON document under
 * `$DSH_HOME/command-reminders/settings.json`. The document is trusted only
 * after validation: a missing, unreadable, oversized, malformed, or invalid
 * document normalizes to an empty rule list — and therefore to no reminders —
 * while reporting a problem code the settings card can explain.
 *
 * Writes go through a temporary file in the same directory and a rename, and
 * carry a revision so a settings card refuses to overwrite a change it did not
 * read.
 *
 * @module command-reminders/settings
 */
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

import { PLUGIN_ID, RuleError, normalizeRules } from './lib.js'

/** Document version written by this release. */
export const SETTINGS_VERSION = 1

/** Largest settings document accepted, in bytes. */
export const MAX_SETTINGS_BYTES = 64 * 1024

/** A write refused because the stored revision moved. */
export class SettingsConflict extends Error {
  /**
   * @param revision - the revision currently stored.
   */
  constructor(revision) {
    super(`settings changed elsewhere (stored revision ${revision})`)
    this.name = 'SettingsConflict'
    this.revision = revision
  }
}

/**
 * Resolve the settings path from the process home.
 * @param env - environment carrying `DSH_HOME`.
 * @param home - fallback user home.
 * @returns `$DSH_HOME/command-reminders/settings.json`.
 */
export function settingsPath(env = process.env, home = homedir()) {
  const configured = env.DSH_HOME === undefined ? '' : env.DSH_HOME.trim()
  const base = configured === '' ? path.join(home, '.dsh') : configured
  return path.join(base, PLUGIN_ID, 'settings.json')
}

/**
 * Read the stored rules.
 *
 * Never throws for a bad document: the caller gets no rules plus a problem code.
 *
 * @param file - settings document path.
 * @returns the stored revision, the validated rules, and an optional problem.
 */
export async function loadSettings(file) {
  try {
    const info = await stat(file)
    if (info.size > MAX_SETTINGS_BYTES) {
      return { revision: 0, rules: [], problem: { code: 'too-large', message: `document exceeds ${MAX_SETTINGS_BYTES} bytes` } }
    }
  } catch (error) {
    if (error?.code === 'ENOENT') return { revision: 0, rules: [], problem: undefined }
    return { revision: 0, rules: [], problem: { code: 'unreadable', message: String(error?.message ?? error) } }
  }
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return { revision: 0, rules: [], problem: undefined }
    return { revision: 0, rules: [], problem: { code: 'unreadable', message: String(error?.message ?? error) } }
  }
  if (Buffer.byteLength(raw, 'utf8') > MAX_SETTINGS_BYTES) {
    return { revision: 0, rules: [], problem: { code: 'too-large', message: `document exceeds ${MAX_SETTINGS_BYTES} bytes` } }
  }
  let document
  try {
    document = JSON.parse(raw)
  } catch (error) {
    return { revision: 0, rules: [], problem: { code: 'invalid-json', message: String(error?.message ?? error) } }
  }
  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    return { revision: 0, rules: [], problem: { code: 'invalid-json', message: 'top-level value must be an object' } }
  }
  const revision = Number.isInteger(document.revision) && document.revision >= 0 ? document.revision : 0
  try {
    return { revision, rules: normalizeRules(document.rules ?? []), problem: undefined }
  } catch (error) {
    return {
      revision,
      rules: [],
      problem: { code: 'invalid-rules', message: error instanceof RuleError ? error.message : String(error) },
    }
  }
}

/**
 * Validate and atomically store a new rule list.
 * @param file - settings document path.
 * @param input - write request.
 * @param input.expectedRevision - revision the caller read; omitted writes unconditionally.
 * @param input.rules - untrusted rule list.
 * @returns the stored revision and the validated rules.
 * @throws {RuleError} when the rule list is invalid.
 * @throws {SettingsConflict} when the stored revision moved.
 */
export async function saveSettings(file, { expectedRevision, rules } = {}) {
  const normalized = normalizeRules(rules)
  const current = await loadSettings(file)
  if (expectedRevision !== undefined && expectedRevision !== current.revision) {
    throw new SettingsConflict(current.revision)
  }
  const revision = current.revision + 1
  const body = `${JSON.stringify({ version: SETTINGS_VERSION, revision, rules: normalized }, null, 2)}\n`
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temp, body, { encoding: 'utf8', mode: 0o600 })
    await rename(temp, file)
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
  return { revision, rules: normalized }
}
