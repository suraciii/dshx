/**
 * Rule matching and message rendering for command reminders.
 *
 * A rule matches a shell command by glob, optionally gates on the command's
 * success, and carries the prompt injected after the tool result. There is no
 * built-in rule: an empty list means the plugin never injects anything.
 *
 * @module command-reminders/lib
 */

/** Shell tools watched when the bundle row does not configure `tools`. */
export const DEFAULT_TOOLS = Object.freeze(['bash', 'pwsh'])

/** Message source kind stamped on every reminder this bundle injects. */
export const SOURCE_KIND = 'command-reminders'

/** Path segment shared by the settings file and the Web route. */
export const PLUGIN_ID = 'command-reminders'

/** Bounds enforced on every stored rule. */
export const LIMITS = Object.freeze({ rules: 20, match: 200, prompt: 4000 })

/** Characters a rule may not contain; newlines and tabs stay legal. */
const FORBIDDEN_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

/** RegExp metacharacters that stay literal in a glob pattern. */
const GLOB_SPECIAL = /[|\\{}()[\]^$+.]/g

/** Command separators that start a new command segment. */
const SEGMENT_SEPARATOR = /\s*(?:&&|\|\||;|\n)\s*/

/** One `[exit code: N]` line the bash tool appends to a non-zero result. */
const EXIT_MARKER = /^\[exit code: (-?\d+)\]$/gm

/** Local-shell markers that end a non-successful result. */
const KILLED_MARKER = /^\[killed by signal: [^\]]+\]$/m
const TIMEOUT_MARKER = /^\[timed out after \d+ms\]$/m
const STOPPED_MARKER = /^\[stopped: [^\]]+\]$/m
const SANDBOX_DENIAL = /^\[sandbox: [^\]]*denied[^\]]*\]$/m
const PROMOTED_MARKER = /^\[still running after \d+ms; moved to background job [^\]]+\]$/m
const BACKGROUND_START = /^started background job \S+$/m

/** Markers a persistent shell appends instead of the local-shell ones. */
const SHELL_FINISHED = /^\[Command finished with exit code (-?\d+)\]$/m
const SHELL_KILLED = /^\[shell killed by signal: [^\]]+\]$/m
const SHELL_EXITED_CODE = /^\[shell exited: code (-?\d+)\]$/m
const SHELL_EXITED = /^\[shell exited\]$/m

/** How many trailing lines may carry the status markers. */
const MARKER_TAIL_LINES = 8

/** A model-facing prompt may not exceed one notice summary. */
const SUMMARY_LIMIT = 120

/** A rejected rule or rule list, reported to the settings page as a 400. */
export class RuleError extends Error {
  /** @param message - the rule field that failed validation. */
  constructor(message) {
    super(message)
    this.name = 'RuleError'
  }
}

/**
 * Compile the `tools` row configuration into a tool-name predicate.
 * @param patterns - bundle row `tools`; omitted selects {@link DEFAULT_TOOLS}.
 * @returns whether a tool name is watched.
 * @throws when the value is not a non-empty array of non-empty strings.
 */
export function compileToolPatterns(patterns) {
  const source = patterns === undefined ? DEFAULT_TOOLS : patterns
  if (!Array.isArray(source) || source.length === 0) {
    throw new RuleError('`tools` must be a non-empty array of tool-name patterns')
  }
  const matchers = source.map(pattern => {
    if (typeof pattern !== 'string' || pattern.trim() === '') {
      throw new RuleError('every `tools` entry must be a non-empty string')
    }
    return wildcard(pattern.trim())
  })
  return name => matchers.some(matcher => matcher.test(name))
}

/** Compile one `*`-wildcard tool pattern to an anchored RegExp. */
function wildcard(pattern) {
  const escaped = pattern.replace(GLOB_SPECIAL, String.raw`\$&`)
  return new RegExp(`^${escaped.replaceAll('*', '.*')}$`)
}

/**
 * Collect the string leaves of a parsed tool-argument value.
 * @param value - losslessly JSON-serializable tool arguments.
 * @returns every string leaf joined by newlines.
 */
export function argumentText(value) {
  const parts = []
  collectStrings(value, parts)
  return parts.join('\n')
}

/** Recursively push string leaves onto `parts`. */
function collectStrings(value, parts) {
  if (typeof value === 'string') {
    parts.push(value)
    return
  }
  if (value === null || typeof value !== 'object') return
  for (const item of Array.isArray(value) ? value : Object.values(value)) collectStrings(item, parts)
}

/**
 * Extract the model-facing text of a finished tool result.
 * @param content - rendered content blocks.
 * @returns the text blocks joined by newlines.
 */
export function resultText(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter(block => block?.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}

/**
 * Read a finished call's outcome from the result markers.
 *
 * The local bash tool appends `[exit code: N]` only for a non-zero exit, plus
 * markers for a timeout, an interruption, a sandbox denial, or a kill. A
 * persistent shell appends `[Command finished with exit code N]` instead. A
 * call that was promoted or started in the background has not finished yet, so
 * it is not a success even though it carries no exit code.
 *
 * Markers are only read from the trailing lines because the tool appends them
 * there; an echoed marker in the body must not decide the outcome.
 *
 * @param result - the dispatch result.
 * @returns whether the command succeeded, and the exit value quoted by `{{exit}}`.
 */
export function inspectResult(result) {
  if (result?.isError === true) return { ok: false, exit: 'error' }
  const lines = resultText(result?.content).split('\n')
  const tail = lines.slice(-MARKER_TAIL_LINES).join('\n')

  const finished = SHELL_FINISHED.exec(tail)
  if (finished !== null) {
    const exit = Number(finished[1])
    return { ok: exit === 0, exit }
  }
  if (SHELL_KILLED.test(tail)) return { ok: false, exit: 'signal' }
  const shellExited = SHELL_EXITED_CODE.exec(tail)
  if (shellExited !== null) {
    const exit = Number(shellExited[1])
    return { ok: exit === 0, exit }
  }
  if (SHELL_EXITED.test(tail)) return { ok: false, exit: 'unknown' }

  if (KILLED_MARKER.test(tail)) return { ok: false, exit: 'signal' }
  if (TIMEOUT_MARKER.test(tail)) return { ok: false, exit: 'timeout' }
  if (STOPPED_MARKER.test(tail)) return { ok: false, exit: 'stopped' }
  if (SANDBOX_DENIAL.test(tail)) return { ok: false, exit: 'sandbox' }
  if (PROMOTED_MARKER.test(tail) || BACKGROUND_START.test(tail)) return { ok: false, exit: 'unknown' }

  let exit = 0
  for (const match of tail.matchAll(EXIT_MARKER)) exit = Number(match[1])
  return { ok: exit === 0, exit }
}

/**
 * Compile one glob pattern for a command segment.
 *
 * `*` spans any characters including newlines, `?` matches one character, and
 * everything else is literal. The matcher is anchored at the start of a
 * segment, so `gh pr create*` hits a command that starts with it and does not
 * hit prose that merely mentions it; prefix the pattern with `*` to match
 * anywhere.
 *
 * @param pattern - validated rule pattern.
 * @returns the matcher; call `test(segment)`.
 */
export function compileGlob(pattern) {
  const escaped = pattern.replace(GLOB_SPECIAL, String.raw`\$&`)
  return new RegExp(`^${escaped.replaceAll('*', '[\\s\\S]*').replaceAll('?', '[\\s\\S]')}`)
}

/**
 * Split one command into the segments a rule may match: `&&`, `||`, `;`, and
 * newlines start a new segment.
 * @param commandText - the command text of a call.
 * @returns the trimmed, non-empty segments.
 */
export function commandSegments(commandText) {
  return String(commandText).split(SEGMENT_SEPARATOR).map(segment => segment.trim()).filter(segment => segment !== '')
}

/**
 * Pick the first rule that matches one call.
 *
 * Rules are tried in order. A rule whose pattern matches but whose success gate
 * rejects the outcome does not stop the search, so a failure-only rule may sit
 * below a success-only rule for the same command.
 *
 * @param rules - validated, ordered rules.
 * @param commandText - the call's argument text.
 * @param outcome - the result of {@link inspectResult}.
 * @returns the matching rule, or undefined.
 */
export function findRule(rules, commandText, outcome) {
  const segments = commandSegments(commandText)
  for (const rule of rules) {
    if (rule.enabled === false) continue
    if (rule.successOnly && !outcome.ok) continue
    const matcher = compileGlob(rule.match)
    if (!segments.some(segment => matcher.test(segment))) continue
    return rule
  }
  return undefined
}

/** The first non-empty line of a command, trimmed and bounded. */
export function commandHead(commandText) {
  const line = String(commandText).split('\n').find(candidate => candidate.trim() !== '')
  return (line ?? '').trim().slice(0, 500)
}

/**
 * The first HTTP(S) URL in a tool result, without trailing punctuation.
 * @param text - the rendered result text.
 * @returns the URL, or an empty string.
 */
export function firstUrl(text) {
  const match = /https?:\/\/[^\s<>()"']+/.exec(text)
  return match === null ? '' : match[0].replace(/[.,;:]+$/, '')
}

/**
 * The command a call ran, preferring the dedicated argument over companions
 * such as `description`, which commonly precede it in object order.
 * @param value - parsed tool arguments.
 * @returns the command argument text, or every string argument as a fallback.
 */
export function commandText(value) {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of ['command', 'text', 'code']) {
      const candidate = value[key]
      if (typeof candidate === 'string' && candidate.trim() !== '') return candidate
    }
  }
  return argumentText(value)
}

/**
 * Build the values a prompt may quote for one matched call.
 * @param args - the call's parsed arguments.
 * @param result - the dispatch result.
 * @param outcome - the result of {@link inspectResult}.
 * @returns `{ command, url, exit }`, with empty strings for absent values.
 */
export function reminderContext(args, result, outcome) {
  return {
    command: commandHead(commandText(args)),
    url: firstUrl(resultText(result?.content)),
    exit: String(outcome.exit),
  }
}

/**
 * Render `{{name}}` placeholders from the rule context.
 *
 * Only the documented variables are replaced; an unknown placeholder stays
 * literal so the author can spot it in the preview.
 *
 * @param template - the rule prompt.
 * @param context - values from {@link reminderContext}.
 * @returns the model-facing text.
 */
export function renderPrompt(template, context) {
  return String(template).replace(/\{\{\s*(command|url|exit)\s*\}\}/g, (_match, name) => context[name] ?? '')
}

/**
 * Build the notice injected for one matched rule.
 * @param rule - the matching rule.
 * @param context - values from {@link reminderContext}.
 * @param id - message identity supplied by the caller.
 * @returns the immutable user message, or undefined when the prompt renders blank.
 */
export function createReminder(rule, context, id) {
  const text = renderPrompt(rule.prompt, context)
  if (text.trim() === '') return undefined
  return Object.freeze({
    id,
    role: 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text })]),
    source: Object.freeze({ kind: SOURCE_KIND, form: 'notice', summary: summaryFor(rule, context) }),
  })
}

/**
 * The literal part of a pattern, used as the notice summary.
 * `gh pr create*` reads as `gh pr create`; a pattern made only of wildcards
 * yields an empty string.
 * @param match - the rule pattern.
 * @returns the pattern without wildcards, with runs of whitespace collapsed.
 */
export function patternSummary(match) {
  return String(match).replace(/[*?]/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * The one-line notice summary: the pattern's literal part, else the command.
 * @param rule - the matching rule.
 * @param context - values from {@link reminderContext}.
 * @returns the bounded summary.
 */
export function summaryFor(rule, context) {
  const summary = patternSummary(rule.match) || context.command.trim() || 'command reminder'
  return summary.length <= SUMMARY_LIMIT ? summary : `${summary.slice(0, SUMMARY_LIMIT - 1)}…`
}

/**
 * Validate and normalize the rule list from a file or a write request.
 * @param value - untrusted rule list.
 * @returns normalized rules with stable field order.
 * @throws {RuleError} on the first invalid field.
 */
export function normalizeRules(value) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new RuleError('`rules` must be an array')
  if (value.length > LIMITS.rules) throw new RuleError(`at most ${LIMITS.rules} rules are allowed`)
  const seen = new Set()
  return value.map((raw, index) => {
    const rule = normalizeRule(raw, index)
    if (seen.has(rule.id)) throw new RuleError(`rules[${index}].id "${rule.id}" is duplicated`)
    seen.add(rule.id)
    return rule
  })
}

/** Validate one rule object and fill its defaults. */
function normalizeRule(raw, index) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new RuleError(`rules[${index}] must be an object`)
  }
  const id = raw.id === undefined ? `rule-${index + 1}` : text(raw.id, `rules[${index}].id`, 80)
  return {
    id,
    enabled: raw.enabled !== false,
    match: text(raw.match, `rules[${index}].match`, LIMITS.match),
    successOnly: raw.successOnly !== false,
    prompt: text(raw.prompt, `rules[${index}].prompt`, LIMITS.prompt, true),
  }
}

/** Require a non-empty bounded string, rejecting control characters. */
function text(value, field, limit, multiline = false) {
  if (typeof value !== 'string') throw new RuleError(`${field} must be a string`)
  const trimmed = value.trim()
  if (trimmed === '') throw new RuleError(`${field} must not be empty`)
  if (trimmed.length > limit) throw new RuleError(`${field} must be at most ${limit} characters`)
  const body = multiline ? trimmed : trimmed.replaceAll('\n', ' ')
  if (FORBIDDEN_CONTROL.test(body)) throw new RuleError(`${field} contains control characters`)
  return body
}
