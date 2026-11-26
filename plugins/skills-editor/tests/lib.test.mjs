import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import {
  isInside, isSkillPath, readFrontmatter, realSkillFile, renderSkillFile, rootForFile, scanSkillRoot,
} from '../lib.js'

test('readFrontmatter reads flat display fields', () => {
  const fields = readFrontmatter('---\nname: release-notes\ndescription: "Write the notes."\nwhenToUse: after a release\n---\n\nBody\n')
  assert.deepEqual(fields, {
    name: 'release-notes',
    description: 'Write the notes.',
    whenToUse: 'after a release',
  })
})

test('readFrontmatter ignores a missing block', () => {
  assert.deepEqual(readFrontmatter('# Notes\n'), {})
})

test('renderSkillFile round-trips through readFrontmatter', () => {
  const text = renderSkillFile('release-notes', 'Write the notes.', 'Body line.\n')
  const fields = readFrontmatter(text)
  assert.equal(fields.name, 'release-notes')
  assert.equal(fields.description, 'Write the notes.')
  assert.ok(text.endsWith('Body line.\n'))
})

test('isSkillPath accepts bundle and flat layouts only', () => {
  const root = path.join(path.sep, 'home', 'u', '.dsh', 'skills')
  assert.equal(isSkillPath(root, path.join(root, 'alpha', 'SKILL.md')), true)
  assert.equal(isSkillPath(root, path.join(root, 'beta.md')), true)
  assert.equal(isSkillPath(root, path.join(root, 'alpha', 'notes.md')), false)
  assert.equal(isSkillPath(root, path.join(root, 'SKILL.md')), false)
  assert.equal(isSkillPath(root, path.join(root, '.md')), false)
  assert.equal(isSkillPath(root, path.join(root, '..', 'other.md')), false)
})

test('isInside rejects parent traversal', () => {
  const base = path.join(path.sep, 'home', 'u', '.dsh', 'skills')
  assert.equal(isInside(base, path.join(base, 'a', 'SKILL.md')), true)
  assert.equal(isInside(base, path.join(base, '..', 'x.md')), false)
})

test('scanSkillRoot lists bundles and flat files, skipping hidden entries', async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'dshx-skills-'))
  const root = { id: 'user-dsh', kind: 'user', path: path.join(base, 'skills'), label: 'tmp' }
  await mkdir(path.join(root.path, 'alpha'), { recursive: true })
  await writeFile(path.join(root.path, 'alpha', 'SKILL.md'), '---\nname: alpha\ndescription: Alpha skill.\n---\n\nBody\n')
  await writeFile(path.join(root.path, 'beta.md'), '---\nname: beta\ndescription: Beta skill.\n---\n')
  await mkdir(path.join(root.path, '.system'), { recursive: true })
  await writeFile(path.join(root.path, '.system', 'SKILL.md'), '---\nname: system\ndescription: Hidden.\n---\n')
  await writeFile(path.join(root.path, 'notes.txt'), 'not a skill')

  const skills = await scanSkillRoot(root)
  assert.deepEqual(skills.map(skill => skill.name), ['alpha', 'beta'])
  assert.equal(skills[0].format, 'bundle')
  assert.equal(skills[1].format, 'flat')
  assert.equal(skills[0].rootId, 'user-dsh')
})

test('realSkillFile rejects symlinked files and directories', { skip: process.platform === 'win32' }, async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'dshx-skills-'))
  const rootPath = path.join(base, 'skills')
  await mkdir(path.join(rootPath, 'alpha'), { recursive: true })
  await writeFile(path.join(rootPath, 'alpha', 'SKILL.md'), '---\nname: alpha\n---\n')
  const root = { id: 'user-dsh', kind: 'user', path: rootPath, label: 'tmp' }
  assert.ok(await realSkillFile(root, path.join(rootPath, 'alpha', 'SKILL.md')))

  const outside = path.join(base, 'outside')
  await mkdir(outside)
  await writeFile(path.join(outside, 'SKILL.md'), 'secret')
  await symlink(outside, path.join(rootPath, 'linked'))
  assert.equal(await realSkillFile(root, path.join(rootPath, 'linked', 'SKILL.md')), undefined)
  await symlink(path.join(outside, 'SKILL.md'), path.join(rootPath, 'flat-link.md'))
  assert.equal(await realSkillFile(root, path.join(rootPath, 'flat-link.md')), undefined)
})

test('rootForFile resolves only editable user skill files', async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'dshx-skills-'))
  const previousHome = process.env.DSH_HOME
  const previousAgents = process.env.DSH_AGENTS_HOME
  process.env.DSH_HOME = base
  process.env.DSH_AGENTS_HOME = path.join(base, 'agents')
  try {
    const root = path.join(base, 'skills')
    assert.equal(rootForFile(path.join(root, 'alpha', 'SKILL.md'))?.id, 'user-dsh')
    assert.equal(rootForFile(path.join(root, 'beta.md'))?.id, 'user-dsh')
    assert.equal(rootForFile(path.join(root, 'alpha', 'notes.md')), undefined)
    assert.equal(rootForFile(path.join(base, 'outside.md')), undefined)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    if (previousAgents === undefined) delete process.env.DSH_AGENTS_HOME
    else process.env.DSH_AGENTS_HOME = previousAgents
  }
})
