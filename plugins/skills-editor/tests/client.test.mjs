import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
let entry
vm.runInContext(source, vm.createContext({
  window: {
    __ModuleLoader__: {
      load(value) {
        entry = value
      },
    },
  },
  console,
}))
assert.equal(entry?.id, '@dshx/skills-editor', 'the client registers the package id')
const exported = entry.factory(() => ({}))
const settleSave = exported.internals.settleSave

test('a save that resolves after more typing leaves the newer edits unsaved', () => {
  const target = { path: '/root/alpha/SKILL.md', content: 'one' }
  const typed = { kind: 'edit', skill: { path: target.path }, content: 'one\ntwo', baseline: 'one' }
  const settled = settleSave(typed, target)
  assert.equal(settled.baseline, 'one', 'the submitted content becomes the baseline')
  assert.equal(settled.content, 'one\ntwo', 'keystrokes typed during the PUT are preserved')
})

test('a completed save does not touch a different skill', () => {
  const target = { path: '/root/alpha/SKILL.md', content: 'one' }
  const other = { kind: 'edit', skill: { path: '/root/beta/SKILL.md' }, content: 'beta', baseline: 'beta' }
  assert.equal(settleSave(other, target), other)
})

test('a completed save leaves a non-editor view alone', () => {
  const target = { path: '/root/alpha/SKILL.md', content: 'one' }
  const empty = { kind: 'empty' }
  assert.equal(settleSave(empty, target), empty)
})
