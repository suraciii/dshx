/**
 * HTTP handler for the command-reminder rule document.
 *
 * The settings card reads the effective rules and writes the whole list back
 * with the revision it read. Mutations require the browser's own origin, a JSON
 * content type, and a bounded body; every refusal answers with a stable code.
 *
 * @module command-reminders/routes
 */
import { RuleError } from './lib.js'
import { MAX_SETTINGS_BYTES, SettingsConflict, loadSettings, saveSettings } from './settings.js'

/** Authenticated settings route served to the Web settings card. */
export const ROUTE = '/dshx/command-reminders/settings'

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

/** Reject a cross-origin mutation; the browser session stays the authority. */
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
  const media = type.split(';', 1)[0].trim().toLowerCase()
  if (media !== 'application/json') {
    throw new HttpError(415, 'unsupported-media-type', 'content-type must be application/json')
  }
}

/** Read a bounded JSON request body. */
async function readJson(request, limit) {
  const declared = Number(request.headers['content-length'])
  if (Number.isFinite(declared) && declared > limit) {
    throw new HttpError(413, 'too-large', `body exceeds ${limit} bytes`)
  }
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new HttpError(413, 'too-large', `body exceeds ${limit} bytes`)
    chunks.push(chunk)
  }
  if (size === 0) throw new HttpError(400, 'invalid-body', 'body is empty')
  let body
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch (error) {
    throw new HttpError(400, 'invalid-json', String(error?.message ?? error))
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'invalid-body', 'body must be a JSON object')
  }
  return body
}

/** Write one JSON response with no-store and nosniff headers. */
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

/**
 * Build the route handler for one settings document.
 * @param options - handler dependencies.
 * @param options.file - settings document path.
 * @param options.logger - sink for unexpected failures; defaults to console.
 * @returns the Node request handler.
 */
export function createSettingsHandler({ file, logger = console } = {}) {
  return async function handler(request, response) {
    try {
      if (request.method === 'GET') {
        const current = await loadSettings(file)
        sendJson(response, 200, { ok: true, value: { ...current, path: file } })
        return
      }
      if (request.method !== 'PUT') throw new HttpError(405, 'method-not-allowed', 'use GET or PUT')
      requireSameOrigin(request)
      requireJson(request)
      const body = await readJson(request, MAX_SETTINGS_BYTES)
      const expectedRevision = body.expectedRevision
      if (expectedRevision !== undefined && !Number.isInteger(expectedRevision)) {
        throw new HttpError(400, 'invalid-body', 'expectedRevision must be an integer')
      }
      if (!Array.isArray(body.rules)) throw new HttpError(400, 'invalid-body', 'rules must be an array')
      const saved = await saveSettings(file, { expectedRevision, rules: body.rules })
      sendJson(response, 200, { ok: true, value: { ...saved, path: file } })
    } catch (error) {
      if (error instanceof SettingsConflict) {
        sendJson(response, 409, {
          ok: false,
          error: { code: 'conflict', message: error.message, revision: error.revision },
        })
        return
      }
      if (error instanceof RuleError) {
        sendJson(response, 400, { ok: false, error: { code: 'invalid-rules', message: error.message } })
        return
      }
      if (error instanceof HttpError) {
        sendJson(response, error.status, { ok: false, error: { code: error.code, message: error.message } })
        return
      }
      logger.error('command-reminders: settings request failed', error)
      sendJson(response, 500, { ok: false, error: { code: 'internal', message: 'settings storage failed' } })
    }
  }
}
