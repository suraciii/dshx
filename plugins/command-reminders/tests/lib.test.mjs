import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_TOOLS,
  argumentText,
  commandHead,
  commandSegments,
  commandText,
  compileGlob,
  compileToolPatterns,
  createReminder,
  findRule,
  firstUrl,
  inspectResult,
  normalizeRules,
  patternSummary,
  reminderContext,
  renderPrompt,
  resultText,
} from '../lib.js'

const ok = { ok: true, exit: 0 }
const failed = { ok: false, exit: 1 }

function rule(overrides = {}) {
  return {
    id: 'r1',
    enabled: true,
    match: 'gh pr create*',
    successOnly: true,
    prompt: 'Check {{url}}',
    ...overrides,
  }
}

test('a pattern matches from the start of each command segment', () => {
  const rules = [rule({ id: 'create', match: 'gh pr create*' })]
  const match = command => findRule(rules, command, ok)?.id
  assert.equal(match('gh pr create --fill'), 'create')
  assert.equal(match('git push -u origin feat && gh pr create --fill'), 'create')
  assert.equal(match('git push; gh pr create'), 'create')
  assert.equal(match('echo "gh pr create"'), undefined)
  assert.equal(match('grep -r "gh pr create" docs'), undefined)
  assert.equal(match('gh issue create'), undefined)
})

test('a leading * opts into matching anywhere in a segment', () => {
  const rules = [rule({ id: 'loose', match: '*gh pr create*' })]
  assert.equal(findRule(rules, 'bash -lc "gh pr create --fill"', ok)?.id, 'loose')
})

test('commandSegments splits &&, ||, ; and newlines', () => {
  assert.deepEqual(commandSegments('a && b || c; d\ne'), ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(commandSegments('  '), [])
})

test('a glob is case-sensitive and supports ? and literal dots', () => {
  assert.equal(compileGlob('gh pr create*').test('GH PR CREATE'), false)
  assert.equal(compileGlob('gh pr creat?').test('gh pr create'), true)
  assert.equal(compileGlob('gh pr creat?').test('gh pr creat'), false)
  assert.equal(compileGlob('npm publish').test('npm publish --tag beta'), true)
  assert.equal(compileGlob('a.b').test('axb'), false)
  assert.equal(compileGlob('a.b').test('a.b'), true)
})



const content = text => [{ type: 'text', text }]

test('result markers decide success and the exit value', () => {
  assert.deepEqual(inspectResult({ isError: false, content: content('done') }), { ok: true, exit: 0 })
  assert.deepEqual(inspectResult({ isError: false, content: content('boom\n[exit code: 2]') }), { ok: false, exit: 2 })
  assert.deepEqual(inspectResult({ isError: false, content: content('[exit code: 1]\n[exit code: 0]') }), { ok: true, exit: 0 })
  assert.deepEqual(inspectResult({ isError: false, content: content('[killed by signal: SIGKILL]') }), { ok: false, exit: 'signal' })
  assert.deepEqual(inspectResult({ isError: true, content: content('failed') }), { ok: false, exit: 'error' })
})

test('interruption, sandbox, and unfinished background calls are not a success', () => {
  const cases = [
    ['[timed out after 30000ms]', 'timeout'],
    ['[stopped: cancelled]', 'stopped'],
    ['[sandbox: file access denied under workspace-write mode]', 'sandbox'],
    ['[still running after 30000ms; moved to background job job-1]', 'unknown'],
    ['started background job job-1', 'unknown'],
    ['[shell exited]', 'unknown'],
  ]
  for (const [body, exit] of cases) {
    assert.deepEqual(inspectResult({ isError: false, content: content(body) }), { ok: false, exit }, body)
  }
})

test('a persistent shell reports its own completion markers', () => {
  assert.deepEqual(inspectResult({ isError: false, content: content('[Command finished with exit code 0]') }), { ok: true, exit: 0 })
  assert.deepEqual(inspectResult({ isError: false, content: content('out\n[Command finished with exit code 3]') }), { ok: false, exit: 3 })
  assert.deepEqual(inspectResult({ isError: false, content: content('[shell killed by signal: SIGTERM]') }), { ok: false, exit: 'signal' })
  assert.deepEqual(inspectResult({ isError: false, content: content('[shell exited: code 0]') }), { ok: true, exit: 0 })
  assert.deepEqual(inspectResult({ isError: false, content: content('[shell exited: code 2]') }), { ok: false, exit: 2 })
})

test('a marker echoed early in the output does not decide the outcome', () => {
  const body = ['[exit code: 3]', ...Array.from({ length: 10 }, (_, index) => `line ${index}`)].join('\n')
  assert.deepEqual(inspectResult({ isError: false, content: content(body) }), { ok: true, exit: 0 })
})

test('argumentText and resultText flatten the model-facing text', () => {
  assert.equal(argumentText({ command: 'gh pr create', description: 'Create PR' }), 'gh pr create\nCreate PR')
  assert.equal(resultText([{ type: 'text', text: 'one' }, { type: 'image' }, { type: 'text', text: 'two' }]), 'one\ntwo')
  assert.equal(resultText(undefined), '')
})

test('commandText prefers the command argument over its description', () => {
  assert.equal(commandText({ description: 'Create PR', command: 'gh pr create' }), 'gh pr create')
  assert.equal(commandText({ text: 'npm publish' }), 'npm publish')
  assert.equal(commandText({ description: 'Create PR' }), 'Create PR')
})

test('commandHead takes the first non-empty line', () => {
  assert.equal(commandHead('\n  git push  \ngh pr create'), 'git push')
  assert.equal(commandHead(''), '')
})

test('firstUrl keeps punctuation out of the URL', () => {
  assert.equal(firstUrl('opened https://github.com/o/r/pull/42, ready'), 'https://github.com/o/r/pull/42')
  assert.equal(firstUrl('no link here'), '')
})

test('the first matching enabled rule wins', () => {
  const rules = [
    rule({ id: 'a', match: 'gh pr create*' }),
    rule({ id: 'b', match: 'gh *' }),
  ]
  assert.equal(findRule(rules, 'gh pr create --fill', ok)?.id, 'a')
  assert.equal(findRule(rules, 'gh pr merge 1', ok)?.id, 'b')
  assert.equal(findRule(rules, 'npm publish', ok), undefined)
  assert.equal(findRule([rule({ enabled: false })], 'gh pr create', ok), undefined)
})

test('a success-gated rule yields to a later failure-friendly rule', () => {
  const rules = [
    rule({ id: 'success', successOnly: true }),
    rule({ id: 'always', successOnly: false }),
  ]
  assert.equal(findRule(rules, 'gh pr create --fill', ok)?.id, 'success')
  assert.equal(findRule(rules, 'gh pr create --fill', failed)?.id, 'always')
})

test('prompt variables render and unknown placeholders stay literal', () => {
  const context = reminderContext({ command: 'gh pr create --fill' }, { content: [{ type: 'text', text: 'https://github.com/o/r/pull/42' }] }, ok)
  assert.deepEqual(context, {
    command: 'gh pr create --fill',
    url: 'https://github.com/o/r/pull/42',
    exit: '0',
  })
  assert.equal(renderPrompt('{{ command }} → {{url}} ({{exit}}) {{title}}', context), 'gh pr create --fill → https://github.com/o/r/pull/42 (0) {{title}}')
})

test('createReminder stamps the notice source and summarizes the pattern', () => {
  const context = { command: 'gh pr create --fill', url: 'https://github.com/o/r/pull/42', exit: '0' }
  const message = createReminder(rule(), context, 'id-1')
  assert.equal(message.role, 'user')
  assert.equal(message.id, 'id-1')
  assert.equal(message.source.kind, 'command-reminders')
  assert.equal(message.source.form, 'notice')
  assert.equal(message.source.summary, 'gh pr create')
  assert.equal(message.content[0].text, 'Check https://github.com/o/r/pull/42')
  assert.ok(Object.isFrozen(message))
  assert.ok(Object.isFrozen(message.content[0]))
})

test('a wildcard-only pattern summarizes by the command instead', () => {
  const context = { command: 'npm publish', url: '', exit: '0' }
  assert.equal(createReminder(rule({ match: '*', prompt: 'done' }), context, 'id').source.summary, 'npm publish')
})

test('patternSummary strips wildcards and collapses whitespace', () => {
  assert.equal(patternSummary('gh pr create*'), 'gh pr create')
  assert.equal(patternSummary('git  push?gh *'), 'git push gh')
  assert.equal(patternSummary('*'), '')
})

test('a prompt that renders blank injects nothing', () => {
  const context = { command: 'gh pr create', url: '', exit: '0' }
  assert.equal(createReminder(rule({ prompt: '{{url}}' }), context, 'id'), undefined)
})

test('normalizeRules trims, defaults, and generates ids', () => {
  const rules = normalizeRules([
    { match: '  gh pr create*  ', prompt: '  line one\nline two  ' },
    { id: 'merge', match: 'gh pr merge*', prompt: 'x', enabled: false, successOnly: false },
  ])
  assert.deepEqual(rules[0], {
    id: 'rule-1',
    enabled: true,
    match: 'gh pr create*',
    successOnly: true,
    prompt: 'line one\nline two',
  })
  assert.equal(rules[1].enabled, false)
  assert.equal(rules[1].successOnly, false)
})

test('normalizeRules rejects invalid rule lists', () => {
  assert.throws(() => normalizeRules('nope'), /must be an array/)
  assert.throws(() => normalizeRules([null]), /must be an object/)
  assert.throws(() => normalizeRules([{ prompt: 'x' }]), /match must be a string/)
  assert.throws(() => normalizeRules([{ match: '  ', prompt: 'x' }]), /match must not be empty/)
  assert.throws(() => normalizeRules([{ match: 'x', prompt: '' }]), /prompt must not be empty/)
  assert.throws(() => normalizeRules([{ match: 'x'.repeat(201), prompt: 'x' }]), /at most 200/)
  assert.throws(() => normalizeRules([{ match: 'x', prompt: 'x'.repeat(4001) }]), /at most 4000/)
  assert.throws(() => normalizeRules([{ match: 'x\u0001', prompt: 'x' }]), /control characters/)
  assert.throws(() => normalizeRules([{ id: 'a', match: 'x', prompt: 'x' }, { id: 'a', match: 'y', prompt: 'y' }]), /duplicated/)
  assert.throws(() => normalizeRules(Array.from({ length: 21 }, () => ({ match: 'x', prompt: 'y' }))), /at most 20/)
})

test('unknown rule fields are dropped', () => {
  assert.deepEqual(normalizeRules([{ match: 'x', prompt: 'y', label: 'ignored' }])[0], {
    id: 'rule-1',
    enabled: true,
    match: 'x',
    successOnly: true,
    prompt: 'y',
  })
})

test('the default tool patterns watch the shell tools only', () => {
  const watch = compileToolPatterns()
  for (const name of DEFAULT_TOOLS) assert.equal(watch(name), true, name)
  assert.equal(watch('read'), false)
  assert.equal(compileToolPatterns(['term_*'])('term_send'), true)
  assert.equal(compileToolPatterns(['term_*'])('terminal_send'), false)
  assert.throws(() => compileToolPatterns([]), /non-empty array/)
})
