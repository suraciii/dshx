import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { apply, evaluateCall } from '../index.js'
import { ROUTE } from '../routes.js'
import { saveSettings } from '../settings.js'
import { compileToolPatterns } from '../lib.js'

const RULE = { id: 'pr', match: 'gh pr create*', prompt: 'Check {{url}}' }

/** One isolated settings document. */
async function workspace(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'command-reminders-plugin-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return path.join(root, 'settings.json')
}

function finished(command, text = '', { name = 'bash', isError = false } = {}) {
  return {
    exec: { name, arguments: { description: 'Run a command', command }, signal: new AbortController().signal },
    result: { isError, content: text === '' ? [] : [{ type: 'text', text }] },
  }
}

function fakeContext() {
  const handlers = new Map()
  const routes = []
  const ctx = {
    logger: { warn() {} },
    on(name, handler) {
      handlers.set(name, handler)
      return () => {}
    },
    inject(_deps, callback) {
      callback({
        effect(fn) {
          return fn()
        },
        webServer: {
          register(route) {
            routes.push(route)
            return () => {}
          },
        },
      })
      return () => {}
    },
  }
  return { ctx, handlers, routes }
}

test('no rules means no evaluation', async (t) => {
  const file = await workspace(t)
  const watchTool = compileToolPatterns()
  const { exec, result } = finished('gh pr create --fill', 'https://github.com/o/r/pull/42')
  assert.equal(await evaluateCall({ file, watchTool, exec, result }), undefined)
})

test('a matching rule renders the URL into the notice', async (t) => {
  const file = await workspace(t)
  await saveSettings(file, { rules: [RULE] })
  const watchTool = compileToolPatterns()
  const { exec, result } = finished('gh pr create --fill', 'https://github.com/o/r/pull/42\n')
  const reminder = await evaluateCall({ file, watchTool, exec, result })
  assert.equal(reminder.source.kind, 'command-reminders')
  assert.equal(reminder.source.summary, 'gh pr create')
  assert.equal(reminder.content[0].text, 'Check https://github.com/o/r/pull/42')
})

test('the description does not stand in for the command', async (t) => {
  const file = await workspace(t)
  await saveSettings(file, { rules: [{ match: 'gh *', prompt: 'x' }] })
  const { exec, result } = finished('npm publish', 'https://github.com/o/r/pull/42')
  exec.arguments = { description: 'gh pr create', command: 'npm publish' }
  assert.equal(await evaluateCall({ file, watchTool: compileToolPatterns(), exec, result }), undefined)
})

test('a non-matching command, an unwatched tool, and a failed gated command stay silent', async (t) => {
  const file = await workspace(t)
  await saveSettings(file, { rules: [RULE] })
  const watchTool = compileToolPatterns()

  const unrelated = finished('npm publish')
  assert.equal(await evaluateCall({ file, watchTool, exec: unrelated.exec, result: unrelated.result }), undefined)

  const otherTool = finished('gh pr create', 'x', { name: 'read' })
  assert.equal(await evaluateCall({ file, watchTool, exec: otherTool.exec, result: otherTool.result }), undefined)

  const failedCall = finished('gh pr create --fill', 'auth failed\n[exit code: 1]')
  assert.equal(await evaluateCall({ file, watchTool, exec: failedCall.exec, result: failedCall.result }), undefined)

  const toolError = finished('gh pr create --fill', 'failed', { isError: true })
  assert.equal(await evaluateCall({ file, watchTool, exec: toolError.exec, result: toolError.result }), undefined)
})

test('successOnly can be turned off for a rule', async (t) => {
  const file = await workspace(t)
  await saveSettings(file, { rules: [{ match: '*', successOnly: false, prompt: 'exit={{exit}}' }] })
  const { exec, result } = finished('gh pr create --fill', 'conflict\n[exit code: 1]')
  const reminder = await evaluateCall({ file, watchTool: compileToolPatterns(), exec, result })
  assert.equal(reminder.content[0].text, 'exit=1')
  assert.equal(reminder.source.summary, 'gh pr create --fill')
})

test('the first matching rule wins', async (t) => {
  const file = await workspace(t)
  await saveSettings(file, {
    rules: [
      { match: 'gh pr merge*', prompt: 'merge' },
      { match: 'gh *', prompt: 'generic' },
    ],
  })
  const watchTool = compileToolPatterns()
  const merge = finished('gh pr merge 42', '✓ Merged pull request #42')
  assert.equal((await evaluateCall({ file, watchTool, exec: merge.exec, result: merge.result })).content[0].text, 'merge')
  const view = finished('gh pr view 42', 'Title')
  assert.equal((await evaluateCall({ file, watchTool, exec: view.exec, result: view.result })).content[0].text, 'generic')
})

test('apply registers the listener and the authenticated settings route', async (t) => {
  const file = await workspace(t)
  const { ctx, handlers, routes } = fakeContext()
  apply(ctx, { settingsPath: file })
  assert.equal(typeof handlers.get('tools/post-execute'), 'function')
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, ROUTE)
  assert.equal(routes[0].kind, 'exact')
  assert.equal(routes[0].auth, 'required')
  assert.equal(typeof routes[0].handler, 'function')
})

test('the listener enriches the downstream decision and keeps its context order', async (t) => {
  const file = await workspace(t)
  await saveSettings(file, { rules: [RULE] })
  const { ctx, handlers } = fakeContext()
  apply(ctx, { settingsPath: file })
  const theirs = { id: 'theirs', role: 'user', content: [], source: { kind: 'other' } }
  const { exec, result } = finished('gh pr create --fill', 'https://github.com/o/r/pull/42')
  const decision = await handlers.get('tools/post-execute')(exec, result, () => Promise.resolve({ kind: 'accept', additionalContexts: [theirs] }))
  assert.equal(decision.kind, 'accept')
  assert.equal(decision.additionalContexts.length, 2)
  assert.equal(decision.additionalContexts[0].source.kind, 'command-reminders')
  assert.equal(decision.additionalContexts[1], theirs)
})

test('a block keeps its feedback and still carries the reminder', async (t) => {
  const file = await workspace(t)
  await saveSettings(file, { rules: [RULE] })
  const { ctx, handlers } = fakeContext()
  apply(ctx, { settingsPath: file })
  const feedback = [{ type: 'text', text: 'policy' }]
  const { exec, result } = finished('gh pr create --fill', 'https://github.com/o/r/pull/42')
  const decision = await handlers.get('tools/post-execute')(exec, result, () => Promise.resolve({ kind: 'block', feedback }))
  assert.equal(decision.kind, 'block')
  assert.equal(decision.feedback, feedback)
  assert.equal(decision.additionalContexts.length, 1)
})

test('the empty configuration delegates without touching the decision', async (t) => {
  const file = await workspace(t)
  const { ctx, handlers } = fakeContext()
  apply(ctx, { settingsPath: file })
  const downstream = { kind: 'accept', additionalContexts: [] }
  const { exec, result } = finished('gh pr create --fill', 'https://github.com/o/r/pull/42')
  const decision = await handlers.get('tools/post-execute')(exec, result, () => Promise.resolve(downstream))
  assert.equal(decision.additionalContexts.length, 0)
})

test('the row config can widen the watched tools', async (t) => {
  const file = await workspace(t)
  await saveSettings(file, { rules: [RULE] })
  const { ctx, handlers } = fakeContext()
  apply(ctx, { settingsPath: file, tools: ['term_*'] })
  const watched = finished('gh pr create --fill', 'https://github.com/o/r/pull/42', { name: 'term_send' })
  const decision = await handlers.get('tools/post-execute')(watched.exec, watched.result, () => Promise.resolve({ kind: 'accept' }))
  assert.equal(decision.additionalContexts.length, 1)

  const skipped = finished('gh pr create --fill', 'https://github.com/o/r/pull/42', { name: 'bash' })
  assert.equal((await handlers.get('tools/post-execute')(skipped.exec, skipped.result, () => Promise.resolve({ kind: 'accept' }))).additionalContexts, undefined)
})

test('an invalid tools configuration fails at load', () => {
  const { ctx } = fakeContext()
  assert.throws(() => apply(ctx, { tools: [] }), /non-empty array/)
})
