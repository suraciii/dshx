/**
 * Reminds the model after a shell command matches a configured rule.
 *
 * The reminder rides `tools/post-execute` as an `additionalContexts` entry, so
 * it reaches the model after the tool result and before the next request,
 * outside the tool output. Rules come from the user: this bundle ships none, so
 * an empty configuration — the state after installation — injects nothing.
 *
 * @module command-reminders
 */
import { randomUUID } from 'node:crypto'

import {
  commandText,
  compileToolPatterns,
  createReminder,
  findRule,
  inspectResult,
  reminderContext,
} from './lib.js'
import { ROUTE, createSettingsHandler } from './routes.js'
import { loadSettings, settingsPath } from './settings.js'

/**
 * Register the post-execute reminder listener and the settings route.
 * @param ctx - profile context; listeners and the route are disposed with it.
 * @param config - bundle row config.
 * @param config.tools - watched tool-name patterns; defaults to bash and pwsh.
 * @param config.settingsPath - overrides the settings document path (tests and custom homes).
 */
export function apply(ctx, config) {
  const options = resolveOptions(config)
  const watchTool = compileToolPatterns(options.tools)

  ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if (exec.signal?.aborted === true) return downstream
    const reminder = await evaluateCall({ file: options.file, watchTool, exec, result }).catch((error) => {
      ctx.logger?.warn?.(`command-reminders: ${String(error)}`)
      return undefined
    })
    if (reminder === undefined || exec.signal?.aborted === true) return downstream
    return {
      ...downstream,
      additionalContexts: [reminder, ...downstream.additionalContexts ?? []],
    }
  })

  ctx.inject(['webServer'], (child) => {
    child.effect(() => child.webServer.register({
      kind: 'exact',
      path: ROUTE,
      auth: 'required',
      handler: createSettingsHandler({ file: options.file }),
    }), 'command-reminders: settings route')
  })
}

/**
 * Resolve the row configuration into the values the plugin uses.
 * @param config - bundle row config, possibly absent.
 * @returns the watched-tool configuration and the settings document path.
 */
export function resolveOptions(config) {
  const configured = typeof config?.settingsPath === 'string' ? config.settingsPath.trim() : ''
  return {
    tools: config?.tools,
    file: configured === '' ? settingsPath() : configured,
  }
}

/**
 * Build the reminder for one finished call.
 *
 * The result is the dispatch outcome, not a later rewrite, so a downstream
 * listener that truncates or replaces the content cannot hide the evidence a
 * rule matched on.
 *
 * @param input - the call and its dispatch result.
 * @param input.file - settings document path.
 * @param input.watchTool - watched tool-name predicate.
 * @param input.exec - the finished call.
 * @param input.result - its dispatch result.
 * @returns the reminder message, or undefined when no rule applies.
 */
export async function evaluateCall({ file, watchTool, exec, result }) {
  if (!watchTool(exec.name)) return undefined
  const command = commandText(exec.arguments)
  if (command.trim() === '') return undefined
  const current = await loadSettings(file)
  if (current.rules.length === 0) return undefined
  const outcome = inspectResult(result)
  const rule = findRule(current.rules, command, outcome)
  if (rule === undefined) return undefined
  return createReminder(rule, reminderContext(exec.arguments, result, outcome), randomUUID())
}
