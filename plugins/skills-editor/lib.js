/**
 * Filesystem and frontmatter helpers for the skills editor.
 *
 * A skill is either a directory bundle `<root>/<name>/SKILL.md` or a flat
 * `<root>/<name>.md`; only those two levels are discoverable, matching the
 * filesystem skill provider.
 */
import { lstat, readFile, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

/** Largest skill file the editor reads or writes, in bytes. */
export const MAX_SKILL_BYTES = 512 * 1024

/** Kebab-case skill-name grammar. */
export const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** DSH configuration root that holds user skills. */
export function dshHome() {
  return process.env.DSH_HOME ?? path.join(homedir(), '.dsh')
}

/** Shared agents configuration root that holds compatible user skills. */
export function agentsHome() {
  return process.env.DSH_AGENTS_HOME ?? path.join(homedir(), '.agents')
}

/** Render an absolute path with the home directory shortened to `~`. */
export function prettyPath(target) {
  const home = homedir()
  return target === home || target.startsWith(`${home}${path.sep}`)
    ? `~${target.slice(home.length)}`
    : target
}

/**
 * The user-scope skill roots this editor owns, in display order.
 * @returns root descriptors with a stable id, kind, absolute path, and short label.
 */
export function userSkillRoots() {
  return [
    { id: 'user-dsh', kind: 'user', path: path.join(dshHome(), 'skills') },
    { id: 'user-agents', kind: 'user', path: path.join(agentsHome(), 'skills') },
  ].map(root => ({ ...root, label: prettyPath(root.path) }))
}

/**
 * Whether target resolves inside base without escaping it.
 * @param base - absolute directory.
 * @param target - absolute path to test.
 * @returns whether target is base itself or one of its descendants.
 */
export function isInside(base, target) {
  const relative = path.relative(base, target)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

/**
 * Whether a file is one of the two discoverable skill layouts under root.
 * @param root - absolute skill root.
 * @param file - absolute skill file path.
 * @returns true for `<root>/<name>.md` and `<root>/<name>/SKILL.md`.
 */
export function isSkillPath(root, file) {
  const relative = path.relative(root, file)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return false
  const parts = relative.split(path.sep)
  if (parts.length === 1) return parts[0] !== 'SKILL.md' && parts[0].length > 3 && parts[0].endsWith('.md')
  if (parts.length === 2) return parts[1] === 'SKILL.md'
  return false
}

/**
 * Parse the leading frontmatter block for display fields.
 *
 * This is a line reader for the flat `key: value` fields the editor shows,
 * not a YAML parser: nested or block values are left to the skill body.
 * @param text - complete skill file text.
 * @returns the fields found, with surrounding quotes removed.
 */
export function readFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
  if (match === null) return {}
  const fields = {}
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line)
    if (pair === null) continue
    let value = pair[2].trim()
    if (value.length >= 2
      && ((value.startsWith('"') && value.endsWith('"'))
        || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1)
    }
    if (value !== '') fields[pair[1]] = value
  }
  return fields
}

/**
 * Render a new skill file with the frontmatter fields the provider requires.
 * @param name - kebab-case skill name.
 * @param description - one-line routing description.
 * @param body - Markdown instructions.
 * @returns the complete file text.
 */
export function renderSkillFile(name, description, body) {
  const trimmed = body.replace(/\s+$/, '')
  return `---\nname: ${name}\ndescription: ${JSON.stringify(description.trim())}\n---\n\n${trimmed}\n`
}

/**
 * Resolve one skill file without following a symlink outside its root.
 * @param root - root descriptor owning the file.
 * @param file - absolute skill file path.
 * @returns the canonical file path and its lstat info, or undefined for links, escapes, or missing files.
 */
export async function realSkillFile(root, file) {
  try {
    const rootReal = await realpath(root.path)
    const parentReal = await realpath(path.dirname(file))
    if (!isInside(rootReal, parentReal)) return undefined
    const info = await lstat(file)
    if (info.isSymbolicLink() || !info.isFile()) return undefined
    const fileReal = await realpath(file)
    if (!isInside(rootReal, fileReal)) return undefined
    return { path: fileReal, info }
  } catch {
    return undefined
  }
}

/** Read one skill's display metadata; unreadable or oversized files stay listed. */
async function describeSkill(root, displayPath, readPath, fallbackName, format) {
  let text = ''
  try {
    const info = await stat(readPath)
    if (info.isFile() && info.size <= MAX_SKILL_BYTES) text = await readFile(readPath, 'utf8')
  } catch {
    // A file that vanished or cannot be read still appears by name.
  }
  const fields = readFrontmatter(text)
  return {
    name: fields.name ?? fallbackName,
    description: fields.description ?? '',
    path: displayPath,
    rootId: root.id,
    rootLabel: root.label,
    format,
  }
}

/**
 * List the skills discoverable in one root.
 * @param root - root descriptor from {@link userSkillRoots}.
 * @returns skill entries in directory order; a missing root yields none.
 */
export async function scanSkillRoot(root) {
  let entries
  try {
    entries = await readdir(root.path, { withFileTypes: true })
  } catch {
    return []
  }
  entries.sort((left, right) => left.name.localeCompare(right.name))
  const skills = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isDirectory()) {
      const file = path.join(root.path, entry.name, 'SKILL.md')
      const resolved = await realSkillFile(root, file)
      if (resolved === undefined) continue
      skills.push(await describeSkill(root, file, resolved.path, entry.name, 'bundle'))
    } else if (entry.isFile() && entry.name.length > 3 && entry.name.endsWith('.md')) {
      const file = path.join(root.path, entry.name)
      const resolved = await realSkillFile(root, file)
      if (resolved === undefined) continue
      skills.push(await describeSkill(root, file, resolved.path, entry.name.slice(0, -3), 'flat'))
    }
  }
  return skills
}

/**
 * Find the user root containing one skill file.
 * @param file - absolute skill file path.
 * @returns the owning root, or undefined when the path is not an editable skill.
 */
export function rootForFile(file) {
  const target = path.resolve(file)
  return userSkillRoots().find(root => isSkillPath(root.path, target))
}
