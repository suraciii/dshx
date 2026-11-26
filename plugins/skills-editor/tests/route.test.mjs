import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { apply } from '../index.js'

/** Register the plugin against a fake WebServer and return the route. */
function captureRoute() {
  let route
  const ctx = {
    effect(callback) {
      return callback()
    },
    webServer: {
      register(value) {
        route = value
        return () => {}
      },
    },
  }
  apply(ctx)
  assert.ok(route !== undefined, 'the plugin registers a route')
  return route
}

/** Issue one fake HTTP request and resolve with the parsed JSON answer. */
function call(route, { method, url, headers = {}, body }) {
  return new Promise((resolve) => {
    const chunks = body === undefined ? [] : [Buffer.from(body)]
    const request = {
      method,
      url,
      headers,
      async *[Symbol.asyncIterator]() {
        for (const chunk of chunks) yield chunk
      },
    }
    let status
    let responseHeaders
    const response = {
      writeHead(value, values) {
        status = value
        responseHeaders = values
      },
      end(payload) {
        resolve({ status, headers: responseHeaders, body: JSON.parse(String(payload ?? '')) })
      },
    }
    route.handler(request, response)
  })
}

/** Create a temporary DSH home with two user skills. */
async function workspace() {
  const base = await mkdtemp(path.join(tmpdir(), 'dshx-route-'))
  process.env.DSH_HOME = path.join(base, 'dsh')
  process.env.DSH_AGENTS_HOME = path.join(base, 'agents')
  const root = path.join(base, 'dsh', 'skills')
  await mkdir(path.join(root, 'alpha'), { recursive: true })
  await writeFile(
    path.join(root, 'alpha', 'SKILL.md'),
    '---\nname: alpha\ndescription: Alpha skill.\n---\n\nBody\n',
  )
  await writeFile(path.join(root, 'beta.md'), '---\nname: beta\ndescription: Beta skill.\n---\n')
  return { base, root }
}

test('GET /dshx/skills lists user skills', async () => {
  const { root } = await workspace()
  const route = captureRoute()
  const response = await call(route, { method: 'GET', url: '/dshx/skills' })
  assert.equal(response.status, 200)
  assert.equal(response.body.ok, true)
  assert.deepEqual(response.body.value.skills.map(skill => skill.name), ['alpha', 'beta'])
  assert.equal(response.body.value.roots[0].path, root)
})

test('GET /dshx/skills/file reads one skill', async () => {
  const { root } = await workspace()
  const route = captureRoute()
  const file = path.join(root, 'alpha', 'SKILL.md')
  const response = await call(route, {
    method: 'GET',
    url: `/dshx/skills/file?path=${encodeURIComponent(file)}`,
  })
  assert.equal(response.status, 200)
  assert.match(response.body.value.content, /Alpha skill/)
})

test('PUT /dshx/skills/file saves content', async () => {
  const { root } = await workspace()
  const route = captureRoute()
  const file = path.join(root, 'alpha', 'SKILL.md')
  const response = await call(route, {
    method: 'PUT',
    url: '/dshx/skills/file',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      path: file,
      content: '---\nname: alpha\ndescription: Updated.\n---\n\nNew body\n',
    }),
  })
  assert.equal(response.status, 200)
  assert.match(await readFile(file, 'utf8'), /Updated\./)
})

test('POST /dshx/skills creates a directory bundle', async () => {
  const { root } = await workspace()
  const route = captureRoute()
  const response = await call(route, {
    method: 'POST',
    url: '/dshx/skills',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ root, name: 'gamma', description: 'Gamma skill.', body: 'Do it.' }),
  })
  assert.equal(response.status, 200)
  const file = path.join(root, 'gamma', 'SKILL.md')
  assert.equal(response.body.value.path, file)
  assert.match(await readFile(file, 'utf8'), /name: gamma/)
})

test('rejects a path outside the user skill roots', async () => {
  const { base } = await workspace()
  const route = captureRoute()
  const outside = path.join(base, 'outside', 'SKILL.md')
  const response = await call(route, {
    method: 'GET',
    url: `/dshx/skills/file?path=${encodeURIComponent(outside)}`,
  })
  assert.equal(response.status, 403)
  assert.equal(response.body.error.code, 'forbidden-path')
})

test('rejects a non-JSON mutation', async () => {
  const { root } = await workspace()
  const route = captureRoute()
  const response = await call(route, {
    method: 'PUT',
    url: '/dshx/skills/file',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify({ path: path.join(root, 'beta.md'), content: 'x' }),
  })
  assert.equal(response.status, 415)
})

test('rejects an invalid skill name on create', async () => {
  const { root } = await workspace()
  const route = captureRoute()
  const response = await call(route, {
    method: 'POST',
    url: '/dshx/skills',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ root, name: 'Not Kebab', description: 'x', body: '' }),
  })
  assert.equal(response.status, 400)
  assert.equal(response.body.error.code, 'invalid-name')
})
