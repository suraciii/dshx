import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { RuleError } from '../lib.js'
import {
  MAX_SETTINGS_BYTES,
  SettingsConflict,
  loadSettings,
  saveSettings,
  settingsPath,
} from '../settings.js'

/** One isolated settings directory plus its document path. */
async function workspace(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'command-reminders-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = path.join(root, 'nested', 'settings.json')
  return { root, file }
}

const RULES = [{ match: 'gh pr create*', prompt: 'Check {{url}}' }]

test('the settings path follows DSH_HOME and falls back to the user home', () => {
  assert.equal(
    settingsPath({ DSH_HOME: '/tmp/dsh-home' }, '/home/user'),
    path.join('/tmp/dsh-home', 'command-reminders', 'settings.json'),
  )
  assert.equal(
    settingsPath({}, '/home/user'),
    path.join('/home/user', '.dsh', 'command-reminders', 'settings.json'),
  )
  assert.equal(
    settingsPath({ DSH_HOME: '   ' }, '/home/user'),
    path.join('/home/user', '.dsh', 'command-reminders', 'settings.json'),
  )
})

test('a missing document is an empty configuration', async (t) => {
  const { file } = await workspace(t)
  assert.deepEqual(await loadSettings(file), { revision: 0, rules: [], problem: undefined })
})

test('save writes the document and the next read sees it', async (t) => {
  const { file } = await workspace(t)
  const saved = await saveSettings(file, { rules: RULES })
  assert.equal(saved.revision, 1)
  assert.equal(saved.rules[0].match, 'gh pr create*')
  const stored = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(stored.version, 1)
  assert.equal(stored.revision, 1)
  assert.equal(stored.rules.length, 1)
  assert.deepEqual((await loadSettings(file)).rules, saved.rules)
})

test('a stale expected revision is refused and reports the stored one', async (t) => {
  const { file } = await workspace(t)
  await saveSettings(file, { rules: RULES })
  const second = await saveSettings(file, { expectedRevision: 1, rules: [] })
  assert.equal(second.revision, 2)
  await assert.rejects(
    saveSettings(file, { expectedRevision: 1, rules: RULES }),
    (error) => error instanceof SettingsConflict && error.revision === 2,
  )
})

test('an omitted expected revision writes unconditionally', async (t) => {
  const { file } = await workspace(t)
  await saveSettings(file, { rules: RULES })
  const stored = JSON.parse(await readFile(file, 'utf8'))
  stored.revision = 7
  await writeFile(file, `${JSON.stringify(stored)}\n`)
  const saved = await saveSettings(file, { rules: [] })
  assert.equal(saved.revision, 8)
})

test('invalid rules are rejected before writing', async (t) => {
  const { file } = await workspace(t)
  await assert.rejects(saveSettings(file, { rules: [{ match: '', prompt: 'x' }] }), RuleError)
  await assert.rejects(readFile(file, 'utf8'), { code: 'ENOENT' })
})

test('a corrupt document loads as empty with a problem code', async (t) => {
  const { file } = await workspace(t)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, '{ not json')
  const loaded = await loadSettings(file)
  assert.deepEqual(loaded.rules, [])
  assert.equal(loaded.revision, 0)
  assert.equal(loaded.problem.code, 'invalid-json')
})

test('invalid stored rules load as empty with a problem code', async (t) => {
  const { file } = await workspace(t)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify({ version: 1, revision: 4, rules: [{ match: '', prompt: 'x' }] }))
  const loaded = await loadSettings(file)
  assert.deepEqual(loaded.rules, [])
  assert.equal(loaded.revision, 4)
  assert.equal(loaded.problem.code, 'invalid-rules')
})

test('an oversized document loads as empty', async (t) => {
  const { file } = await workspace(t)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify({ rules: [], padding: 'x'.repeat(MAX_SETTINGS_BYTES) }))
  const loaded = await loadSettings(file)
  assert.equal(loaded.problem.code, 'too-large')
})

test('saving leaves no temporary file behind', async (t) => {
  const { file } = await workspace(t)
  await saveSettings(file, { rules: RULES })
  const entries = await readdir(path.dirname(file))
  assert.deepEqual(entries, ['settings.json'])
})

test('a non-object document is invalid', async (t) => {
  const { file } = await workspace(t)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, '[]')
  assert.equal((await loadSettings(file)).problem.code, 'invalid-json')
})
