import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { ROUTE, createSettingsHandler } from '../routes.js'

const silent = { error() {} }

/** One isolated settings document. */
async function workspace(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'command-reminders-routes-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return { root, file: path.join(root, 'settings.json') }
}

function fakeRequest({ method = 'GET', headers = {}, body = '' } = {}) {
  const buffers = body === '' ? [] : [Buffer.from(body)]
  return {
    method,
    headers,
    async *[Symbol.asyncIterator]() {
      for (const buffer of buffers) yield buffer
    },
  }
}

function fakeResponse() {
  const out = { status: undefined, headers: undefined, body: undefined }
  return {
    out,
    writeHead(status, headers) {
      out.status = status
      out.headers = headers
    },
    end(body) {
      out.body = JSON.parse(body)
    },
  }
}

async function call(handler, request) {
  const response = fakeResponse()
  await handler(request, response)
  return response.out
}

const RULE = { id: 'r1', enabled: true, match: 'gh pr create*', successOnly: true, prompt: 'Check {{url}}' }

test('the route answers the empty configuration', async (t) => {
  const { file } = await workspace(t)
  const handler = createSettingsHandler({ file, logger: silent })
  const out = await call(handler, fakeRequest())
  assert.equal(out.status, 200)
  assert.equal(out.body.ok, true)
  assert.equal(out.body.value.rules.length, 0)
  assert.equal(out.body.value.revision, 0)
  assert.equal(out.body.value.path, file)
  assert.equal(ROUTE, '/dshx/command-reminders/settings')
})

test('a PUT stores the rules and the next GET returns them', async (t) => {
  const { file } = await workspace(t)
  const handler = createSettingsHandler({ file, logger: silent })
  const put = await call(handler, fakeRequest({
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: 'http://dsh.test', host: 'dsh.test' },
    body: JSON.stringify({ expectedRevision: 0, rules: [RULE] }),
  }))
  assert.equal(put.status, 200)
  assert.equal(put.body.value.revision, 1)
  assert.equal(put.body.value.rules[0].match, 'gh pr create*')
  const get = await call(handler, fakeRequest())
  assert.equal(get.body.value.rules[0].match, 'gh pr create*')
  assert.equal(JSON.parse(await readFile(file, 'utf8')).rules.length, 1)
})

test('a stale revision is a conflict carrying the stored revision', async (t) => {
  const { file } = await workspace(t)
  const handler = createSettingsHandler({ file, logger: silent })
  const headers = { 'content-type': 'application/json' }
  await call(handler, fakeRequest({ method: 'PUT', headers, body: JSON.stringify({ expectedRevision: 0, rules: [RULE] }) }))
  const out = await call(handler, fakeRequest({ method: 'PUT', headers, body: JSON.stringify({ expectedRevision: 0, rules: [] }) }))
  assert.equal(out.status, 409)
  assert.equal(out.body.error.code, 'conflict')
  assert.equal(out.body.error.revision, 1)
})

test('invalid rules answer 400', async (t) => {
  const { file } = await workspace(t)
  const handler = createSettingsHandler({ file, logger: silent })
  const out = await call(handler, fakeRequest({
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rules: [{ match: '', prompt: 'x' }] }),
  }))
  assert.equal(out.status, 400)
  assert.equal(out.body.error.code, 'invalid-rules')
})

test('mutations require the same origin and a JSON content type', async (t) => {
  const { file } = await workspace(t)
  const handler = createSettingsHandler({ file, logger: silent })
  const crossOrigin = await call(handler, fakeRequest({
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: 'http://evil.test', host: 'dsh.test' },
    body: JSON.stringify({ rules: [] }),
  }))
  assert.equal(crossOrigin.status, 403)
  assert.equal(crossOrigin.body.error.code, 'forbidden-origin')

  const formPost = await call(handler, fakeRequest({
    method: 'PUT',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'rules=[]',
  }))
  assert.equal(formPost.status, 415)
})

test('an oversized body is refused before parsing', async (t) => {
  const { file } = await workspace(t)
  const handler = createSettingsHandler({ file, logger: silent })
  const out = await call(handler, fakeRequest({
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'content-length': String(128 * 1024) },
    body: JSON.stringify({ rules: [] }),
  }))
  assert.equal(out.status, 413)
  assert.equal(out.body.error.code, 'too-large')
})

test('malformed bodies are rejected with a stable code', async (t) => {
  const { file } = await workspace(t)
  const handler = createSettingsHandler({ file, logger: silent })
  const headers = { 'content-type': 'application/json' }
  const empty = await call(handler, fakeRequest({ method: 'PUT', headers }))
  assert.equal(empty.status, 400)
  assert.equal(empty.body.error.code, 'invalid-body')

  const notJson = await call(handler, fakeRequest({ method: 'PUT', headers, body: '{nope' }))
  assert.equal(notJson.status, 400)
  assert.equal(notJson.body.error.code, 'invalid-json')

  const array = await call(handler, fakeRequest({ method: 'PUT', headers, body: '[]' }))
  assert.equal(array.status, 400)
  assert.equal(array.body.error.code, 'invalid-body')

  const badRevision = await call(handler, fakeRequest({
    method: 'PUT',
    headers,
    body: JSON.stringify({ expectedRevision: 'one', rules: [] }),
  }))
  assert.equal(badRevision.status, 400)
  assert.equal(badRevision.body.error.code, 'invalid-body')
})

test('a PUT without a rules array is rejected instead of wiping the list', async (t) => {
  const { file } = await workspace(t)
  const handler = createSettingsHandler({ file, logger: silent })
  const out = await call(handler, fakeRequest({
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ expectedRevision: 0 }),
  }))
  assert.equal(out.status, 400)
  assert.equal(out.body.error.code, 'invalid-body')
})

test('other methods answer 405', async (t) => {
  const { file } = await workspace(t)
  const handler = createSettingsHandler({ file, logger: silent })
  const out = await call(handler, fakeRequest({ method: 'DELETE' }))
  assert.equal(out.status, 405)
})

test('an unexpected storage failure answers 500 without leaking the cause', async (t) => {
  const { root } = await workspace(t)
  const blocker = path.join(root, 'blocker')
  await writeFile(blocker, 'not a directory')
  const handler = createSettingsHandler({ file: path.join(blocker, 'settings.json'), logger: silent })
  const out = await call(handler, fakeRequest({
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rules: [] }),
  }))
  assert.equal(out.status, 500)
  assert.equal(out.body.error.code, 'internal')
  assert.equal(out.body.error.message, 'settings storage failed')
})
