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
  fetch: async () => {
    throw new Error('fetch should not run in tests')
  },
  setTimeout,
  clearTimeout,
  AbortController,
}))

assert.equal(entry?.id, '@dshx/command-reminders', 'the client registers the package id')
const exported = entry.factory(() => ({ createElement() {} }))
const {
  blankRule,
  canSave,
  clearRuleTouched,
  cloneRules,
  nextRuleId,
  previewText,
  renderPrompt,
  sampleCommand,
  sameRules,
  validateRules,
  wireForm,
} = exported.internals

test('a blank rule is incomplete until both fields are filled', () => {
  const errors = validateRules([blankRule('rule-1')])
  assert.equal(errors.ok, false)
  assert.equal(errors.errors['rule-1'].match, 'required')
  assert.equal(errors.errors['rule-1'].prompt, 'required')
  const complete = validateRules([{ ...blankRule('rule-1'), match: 'gh pr create*', prompt: 'check' }])
  assert.equal(complete.ok, true)
})

test('validation mirrors the Host limits', () => {
  const long = validateRules([{ ...blankRule('r'), match: 'x'.repeat(201), prompt: 'p' }])
  assert.equal(long.errors.r.match, 'tooLong')
  const control = validateRules([{ ...blankRule('r'), match: 'x\u0001y', prompt: 'p' }])
  assert.equal(control.errors.r.match, 'control')
  const many = validateRules(Array.from({ length: 21 }, (_, index) => ({ ...blankRule(`r${index}`), match: 'x', prompt: 'y' })))
  assert.equal(many.ok, false)
})

test('touched markers are dropped with the rule they belong to', () => {
  const touched = { 'rule-1:match': true, 'rule-1:prompt': true, 'rule-2:match': true }
  assert.deepEqual(JSON.parse(JSON.stringify(clearRuleTouched(touched, 'rule-1'))), { 'rule-2:match': true })
  assert.deepEqual(JSON.parse(JSON.stringify(clearRuleTouched(touched, 'rule-9'))), touched)
})

test('save is offered only for a dirty, valid, idle, conflict-free draft', () => {
  const ok = { ok: true, errors: {} }
  assert.equal(canSave({ dirty: true, errors: ok, saving: false, conflict: false }), true)
  assert.equal(canSave({ dirty: false, errors: ok, saving: false, conflict: false }), false)
  assert.equal(canSave({ dirty: true, errors: { ok: false, errors: {} }, saving: false, conflict: false }), false)
  assert.equal(canSave({ dirty: true, errors: ok, saving: true, conflict: false }), false)
  assert.equal(canSave({ dirty: true, errors: ok, saving: false, conflict: true }), false)
})

test('the preview uses a concrete sample command for the pattern', () => {
  assert.equal(sampleCommand('gh pr create*'), 'gh pr create')
  assert.equal(sampleCommand('gh pr creat?'), 'gh pr creatx')
  assert.equal(sampleCommand(''), 'echo ok')
})

test('preview text substitutes the documented variables only', () => {
  assert.equal(renderPrompt('{{command}} → {{url}} ({{exit}}) {{title}}', { command: 'npm publish', url: 'u', exit: '0' }), 'npm publish → u (0) {{title}}')
  const rule = { ...blankRule('r'), match: 'gh pr create*', prompt: 'Created {{url}}' }
  assert.ok(previewText(rule).includes('https://github.com/owner/repo/pull/42'))
  assert.equal(previewText({ ...rule, prompt: '{{url}}' }).includes('https://'), true)
})

test('wireForm and sameRules normalize the editable fields', () => {
  const rules = [blankRule('r1')]
  const wire = wireForm(rules)
  assert.deepEqual(JSON.parse(JSON.stringify(wire[0])), { id: 'r1', enabled: true, match: '', successOnly: true, prompt: '' })
  assert.equal(sameRules(rules, cloneRules(rules)), true)
  assert.equal(sameRules(rules, [{ ...rules[0], match: 'x' }]), false)
  assert.equal(sameRules(rules, [{ ...rules[0], enabled: false }]), false)
})

test('nextRuleId skips ids already in the draft', () => {
  assert.equal(nextRuleId([]), 'rule-1')
  assert.equal(nextRuleId([blankRule('rule-1')]), 'rule-2')
  assert.equal(nextRuleId([blankRule('rule-2'), blankRule('rule-1')]), 'rule-3')
})

test('apply registers the bundle configuration card', () => {
  const registered = []
  const ctx = {
    effect(fn) {
      return fn()
    },
    locale: {
      register() {},
      bind() {
        return key => key
      },
    },
    slots: {
      inject(_name, callback) {
        callback()
      },
      register(options, component) {
        registered.push({ options, component })
        return () => {}
      },
    },
  }
  exported.apply(ctx)
  assert.equal(registered.length, 1)
  assert.equal(registered[0].options.name, 'plugins.bundle.config')
  assert.equal(registered[0].options.key, '@dshx/command-reminders')
  assert.equal(registered[0].options.locale, 'dshxCommandReminders')
  assert.equal(typeof registered[0].component, 'function')
})
