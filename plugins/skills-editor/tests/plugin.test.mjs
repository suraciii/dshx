import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { apply } from '../index.js'

const packageName = '@dshx/skills-editor'

test('exports an apply function', () => {
  assert.equal(typeof apply, 'function')
})

test('bundle patch names this package', async () => {
  const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.ok(patch.includes(`name: '${packageName}'`), 'patch inserts the package row')
})

test('locales carry display metadata', async () => {
  for (const locale of ['en', 'zh']) {
    const raw = await readFile(new URL(`../locale/${locale}.json`, import.meta.url), 'utf8')
    const { meta } = JSON.parse(raw)
    assert.equal(typeof meta?.title, 'string')
    assert.ok(meta.title.length > 0, `${locale}: meta.title is not empty`)
    assert.equal(typeof meta?.description, 'string')
    assert.ok(meta.description.length > 0, `${locale}: meta.description is not empty`)
  }
})
