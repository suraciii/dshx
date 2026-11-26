/**
 * Host half of the skills editor.
 *
 * Registers an authenticated same-origin HTTP route under `/dshx/skills`.
 * The browser panel lists, reads, saves, and creates skill files in the user
 * skill roots (`$DSH_HOME/skills` and `$DSH_AGENTS_HOME/skills`). Every path is
 * resolved and checked against those roots; only the two discoverable skill
 * layouts are readable or writable.
 *
 * @module skills-editor
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  MAX_SKILL_BYTES, SKILL_NAME, isInside, isSkillPath, realSkillFile, renderSkillFile, rootForFile, scanSkillRoot,
  userSkillRoots,
} from './lib.js'

/** Plugin name reported to the Loader. */
export const name = 'skills-editor'

/** The WebServer route service this plugin contributes to. */
export const inject = ['webServer']

const ROUTE = '/dshx/skills'
const MAX_BODY_BYTES = 1024 * 1024
const MAX_NAME_LENGTH = 64
const MAX_DESCRIPTION_LENGTH = 500

/** One rejected request with its HTTP status and stable code. */
class HttpError extends Error {
  /**
   * @param status - HTTP status to answer with.
   * @param code - stable machine-readable error code.
   * @param message - human-readable reason.
   */
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** Answer one JSON document. */
function sendJson(response, status, payload) {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  response.end(body)
}

/** Answer a successful request. */
function sendValue(response, value) {
  sendJson(response, 200, { ok: true, value })
}

/** Answer a failed request. */
function sendError(response, error) {
  if (error instanceof HttpError) {
    sendJson(response, error.status, { ok: false, error: { code: error.code, message: error.message } })
    return
  }
  console.error('skills-editor: request failed', error)
  sendJson(response, 500, { ok: false, error: { code: 'internal', message: 'internal error' } })
}

/** Reject a cross-origin mutation; same-origin fetches keep the browser session authoritative. */
function requireSameOrigin(request) {
  const origin = request.headers.origin
  if (origin === undefined) return
  let host
  try {
    host = new URL(origin).host
  } catch {
    throw new HttpError(403, 'forbidden-origin', 'origin is not allowed')
  }
  if (host !== request.headers.host) throw new HttpError(403, 'forbidden-origin', 'origin is not allowed')
}

/** Reject mutations that are not JSON, which also blocks cross-site form posts. */
function requireJson(request) {
  const type = request.headers['content-type'] ?? ''
  if (!type.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'unsupported-media-type', 'content-type must be application/json')
  }
}

/** Read a bounded JSON request body. */
async function readJson(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'too-large', 'request body is too large')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'invalid-json', 'request body must be JSON')
  }
}

/** Require one non-empty string field. */
function requireString(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, 'invalid-body', `${field} is required`)
  }
  return value
}

/** Resolve a request path to an editable skill file, or reject it. */
function resolveSkillFile(input) {
  const text = requireString(input, 'path')
  const file = path.resolve(text)
  const root = rootForFile(file)
  if (root === undefined) {
    throw new HttpError(403, 'forbidden-path', 'path is outside the user skill roots')
  }
  if (!isSkillPath(root.path, file)) {
    throw new HttpError(400, 'invalid-path', 'path must be <root>/<name>/SKILL.md or <root>/<name>.md')
  }
  return { file, root }
}

/** Resolve one existing skill file, rejecting symlinks and escapes out of its root. */
async function resolveSafeSkillFile(input) {
  const { file, root } = resolveSkillFile(input)
  let info
  try {
    info = await lstat(file)
  } catch {
    throw new HttpError(404, 'not-found', 'skill file not found')
  }
  if (info.isSymbolicLink()) {
    throw new HttpError(403, 'forbidden-path', 'skill files must not be symlinks')
  }
  const resolved = await realSkillFile(root, file)
  if (resolved === undefined) {
    throw new HttpError(403, 'forbidden-path', 'skill file must stay inside its user root')
  }
  return { display: file, canonical: resolved.path, info: resolved.info }
}

/** List roots and their skills. */
async function listSkills() {
  const roots = userSkillRoots()
  const skills = []
  for (const root of roots) skills.push(...await scanSkillRoot(root))
  return {
    roots: roots.map(root => ({
      id: root.id,
      kind: root.kind,
      label: root.label,
      path: root.path,
      exists: existsSync(root.path),
    })),
    skills,
  }
}

/** Read one skill file for editing. */
async function readSkillFile(fileInput) {
  const { display, canonical, info } = await resolveSafeSkillFile(fileInput)
  if (info.size > MAX_SKILL_BYTES) throw new HttpError(413, 'too-large', 'skill file is too large')
  return { path: display, content: await readFile(canonical, 'utf8'), mtimeMs: info.mtimeMs }
}

/** Save edited content over an existing skill file. */
async function saveSkillFile(body) {
  const content = body?.content
  if (typeof content !== 'string') throw new HttpError(400, 'invalid-body', 'content is required')
  if (Buffer.byteLength(content, 'utf8') > MAX_SKILL_BYTES) {
    throw new HttpError(413, 'too-large', 'content exceeds the skill file limit')
  }
  const { display, canonical, info } = await resolveSafeSkillFile(body?.path)
  const temporary = `${canonical}.dshx-${randomUUID()}.tmp`
  try {
    await writeFile(temporary, content, { mode: info.mode & 0o777, flag: 'wx' })
    await rename(temporary, canonical)
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }
  return { path: display, mtimeMs: (await stat(canonical)).mtimeMs }
}

/** Create a new directory-bundle skill in one user root. */
async function createSkill(body) {
  const name = requireString(body?.name, 'name')
  if (!SKILL_NAME.test(name) || name.length > MAX_NAME_LENGTH) {
    throw new HttpError(400, 'invalid-name', 'name must be lowercase kebab-case')
  }
  const description = requireString(body?.description, 'description').replace(/\s+/g, ' ').trim()
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw new HttpError(400, 'invalid-description', `description must be at most ${MAX_DESCRIPTION_LENGTH} characters`)
  }
  const bodyText = typeof body?.body === 'string' ? body.body : ''
  if (Buffer.byteLength(bodyText, 'utf8') > MAX_SKILL_BYTES) {
    throw new HttpError(413, 'too-large', 'content exceeds the skill file limit')
  }
  const root = userSkillRoots().find(candidate => path.resolve(candidate.path) === path.resolve(String(body?.root ?? '')))
  if (root === undefined) throw new HttpError(400, 'invalid-root', 'root must be a user skill root')
  await mkdir(root.path, { recursive: true })
  const rootReal = await realpath(root.path)
  const directory = path.join(rootReal, name)
  if (!isInside(rootReal, directory)) throw new HttpError(400, 'invalid-name', 'name escapes the skill root')
  try {
    await lstat(directory)
    throw new HttpError(409, 'exists', 'skill already exists')
  } catch (error) {
    if (error instanceof HttpError) throw error
    if (error?.code !== 'ENOENT') throw error
  }
  try {
    await mkdir(directory)
  } catch (error) {
    if (error?.code === 'EEXIST') throw new HttpError(409, 'exists', 'skill already exists')
    throw error
  }
  const file = path.join(directory, 'SKILL.md')
  await writeFile(file, renderSkillFile(name, description, bodyText), 'utf8')
  return { path: path.join(root.path, name, 'SKILL.md'), name }
}

/** Dispatch one request under the route prefix. */
async function dispatch(request, response) {
  const url = new URL(request.url ?? '/', 'http://dsh.invalid')
  const subpath = url.pathname.slice(ROUTE.length) || '/'
  if (subpath === '/' || subpath === '') {
    if (request.method === 'GET') {
      sendValue(response, await listSkills())
      return
    }
    if (request.method === 'POST') {
      requireSameOrigin(request)
      requireJson(request)
      sendValue(response, await createSkill(await readJson(request)))
      return
    }
    throw new HttpError(405, 'method-not-allowed', 'method not allowed')
  }
  if (subpath === '/file') {
    if (request.method === 'GET') {
      sendValue(response, await readSkillFile(url.searchParams.get('path')))
      return
    }
    if (request.method === 'PUT') {
      requireSameOrigin(request)
      requireJson(request)
      sendValue(response, await saveSkillFile(await readJson(request)))
      return
    }
    throw new HttpError(405, 'method-not-allowed', 'method not allowed')
  }
  throw new HttpError(404, 'not-found', 'unknown route')
}

/**
 * Register the authenticated skills route.
 * @param ctx - profile context carrying the WebServer service.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE,
    auth: 'required',
    handler(request, response) {
      dispatch(request, response).catch(error => sendError(response, error))
    },
  }), 'skills-editor: routes')
}
