// Web half of command reminders: the bundle page card that edits the reminder
// rules the Host applies after shell commands. Nothing is injected until the
// user adds a rule, so the empty state is the real first-run experience.
window.__ModuleLoader__.load({
  id: '@dshx/command-reminders',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dshxCommandReminders'
    const PACKAGE = '@dshx/command-reminders'
    const ROUTE = '/dshx/command-reminders/settings'
    const LIMITS = { rules: 20, match: 200, prompt: 4000 }
    const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
    const SAMPLE_URL = 'https://github.com/owner/repo/pull/42'
    const REQUEST_TIMEOUT_MS = 10_000

    const zh = {
      title: '提醒规则',
      add: '添加规则',
      newRule: '新规则',
      loading: '正在读取配置…',
      loadFailed: '无法读取配置',
      retry: '重试',
      unavailable: '插件未启用，保存不会生效。',
      emptyTitle: '还没有规则',
      emptyBody: '命令命中规则后，向 agent 注入一段提醒。',
      match: '命令匹配',
      matchHint: '支持 * 和 ?；按 &&、; 、换行分段，从每段开头匹配。',
      prompt: '提醒内容',
      vars: '可用变量',
      successOnly: '仅在命令成功时提醒',
      preview: '模型将看到',
      orderHint: '从上到下匹配，第一条生效。',
      cancel: '取消',
      save: '保存',
      saving: '保存中…',
      saved: '已保存',
      invalid: '请检查标红的字段',
      required: '不能为空',
      tooLong: '超出长度限制',
      control: '包含不允许的字符',
      remove: '删除',
      confirmRemove: '确认删除',
      up: '上移',
      down: '下移',
      enabled: '启用这条规则',
      conflictTitle: '配置已在别处修改',
      conflictBody: '别处已经改过配置。重新加载会丢弃当前编辑，避免覆盖别人的修改。',
      reload: '重新加载',
      saveFailed: '保存失败：{message}',
      problemUnreadable: '配置文件无法读取，已按空配置处理：{message}',
      problemTooLarge: '配置文件过大，已按空配置处理。',
      problemInvalidJson: '配置文件不是有效 JSON，已按空配置处理：{message}',
      problemInvalidRules: '配置里的规则无效，已按空配置处理：{message}',
      problemUnknown: '配置文件有误，已按空配置处理：{code}',
      settingsPath: '配置文件：{path}',
    }

    const en = {
      title: 'Reminder rules',
      add: 'Add rule',
      newRule: 'New rule',
      loading: 'Loading configuration…',
      loadFailed: 'Cannot read configuration',
      retry: 'Retry',
      unavailable: 'This plugin is not active, so saving has no effect.',
      emptyTitle: 'No rules yet',
      emptyBody: 'When a command matches a rule, a reminder is injected for the agent.',
      match: 'Command',
      matchHint: '* and ? wildcards, matched from the start of each segment (split on &&, ;, newlines).',
      prompt: 'Reminder',
      vars: 'Variables',
      successOnly: 'Only when the command succeeds',
      preview: 'The model will see',
      orderHint: 'Top to bottom; the first match wins.',
      cancel: 'Cancel',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved',
      invalid: 'Check the highlighted fields',
      required: 'Required',
      tooLong: 'Too long',
      control: 'Contains a forbidden character',
      remove: 'Delete',
      confirmRemove: 'Confirm delete',
      up: 'Move up',
      down: 'Move down',
      enabled: 'Enable this rule',
      conflictTitle: 'Configuration changed elsewhere',
      conflictBody: 'The configuration changed elsewhere. Reloading discards your edits and avoids overwriting the other change.',
      reload: 'Reload',
      saveFailed: 'Save failed: {message}',
      problemUnreadable: 'The settings document cannot be read; treating it as empty: {message}',
      problemTooLarge: 'The settings document is too large; treating it as empty.',
      problemInvalidJson: 'The settings document is not valid JSON; treating it as empty: {message}',
      problemInvalidRules: 'The stored rules are invalid; treating them as empty: {message}',
      problemUnknown: 'The settings document is unusable; treating it as empty: {code}',
      settingsPath: 'Settings document: {path}',
    }

    const css = `
      .dshx-cr { display: flex; flex-direction: column; gap: 10px; max-width: 820px; color: var(--dsw-alias-label-primary); }
      .dshx-cr *, .dshx-cr *::before, .dshx-cr *::after { box-sizing: border-box; }
      .dshx-cr-head { display: flex; align-items: center; gap: 12px; }
      .dshx-cr-fieldset { display: flex; flex-direction: column; gap: 10px; border: 0; margin: 0; padding: 0; min-width: 0; }
      .dshx-cr-title { margin: 0; font-size: 13px; font-weight: 600; }
      .dshx-cr-head .dshx-cr-button { margin-left: auto; }
      .dshx-cr-button { border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-primary); border-radius: 8px; padding: 4px 10px; font: inherit; font-size: 12px; cursor: pointer; }
      .dshx-cr-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
      .dshx-cr-button:disabled { opacity: 0.5; cursor: default; }
      .dshx-cr-button-primary { background: var(--dsw-alias-button-primary-fill); border-color: transparent; color: var(--dsw-alias-label-primary-inverted); }
      .dshx-cr-button-quiet { border-color: transparent; }
      .dshx-cr-button-danger { border-color: transparent; color: var(--dsw-alias-state-error-primary); }
      .dshx-cr-empty { border: 1px dashed var(--dsw-alias-border-l2); border-radius: 12px; padding: 30px 20px; text-align: center; }
      .dshx-cr-empty-title { margin: 0; font-size: 13px; font-weight: 600; }
      .dshx-cr-empty-body { margin: 6px 0 16px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
      .dshx-cr-list { display: flex; flex-direction: column; gap: 8px; }
      .dshx-cr-order { margin: 0; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
      .dshx-cr-rule { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
      .dshx-cr-rule-open { background: var(--dsw-alias-bg-base); }
      .dshx-cr-rule-head { display: flex; align-items: center; gap: 10px; padding: 0 12px; }
      .dshx-cr-invalid { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; border-radius: 50%; background: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-label-primary-inverted); font-size: 10px; font-weight: 700; line-height: 1; }
      .dshx-cr-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
      .dshx-cr-toggle { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; border: 0; padding: 11px 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      .dshx-cr-caret { flex: none; width: 6px; height: 6px; margin: 0 2px; border-right: 1.5px solid var(--dsw-alias-label-tertiary); border-bottom: 1.5px solid var(--dsw-alias-label-tertiary); transform: rotate(-45deg); transition: transform 120ms ease; }
      .dshx-cr-caret[data-open] { transform: rotate(45deg); }
      .dshx-cr-pattern { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--ds-font-family-code, ui-monospace, monospace); font-size: 12.5px; }
      .dshx-cr-pattern-empty { color: var(--dsw-alias-label-tertiary); }
      .dshx-cr-rule-head[data-off] .dshx-cr-pattern { color: var(--dsw-alias-label-tertiary); }
      .dshx-cr-switch { position: relative; flex: none; width: 30px; height: 18px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-layer-2); cursor: pointer; padding: 0; }
      .dshx-cr-switch[data-on] { background: var(--dsw-alias-state-success-primary); border-color: transparent; }
      .dshx-cr-knob { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--dsw-alias-label-primary); transition: transform 120ms ease; }
      .dshx-cr-switch[data-on] .dshx-cr-knob { transform: translateX(12px); background: var(--dsw-alias-label-primary-inverted); }
      .dshx-cr-editor { display: flex; flex-direction: column; gap: 12px; border-top: 1px solid var(--dsw-alias-border-l1); padding: 14px; }
      .dshx-cr-field { display: flex; flex-direction: column; gap: 6px; }
      .dshx-cr-field-row { display: flex; align-items: baseline; gap: 8px; }
      .dshx-cr-field-label { font-size: 12px; font-weight: 600; }
      .dshx-cr-count { margin-left: auto; font-size: 11px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
      .dshx-cr-input, .dshx-cr-textarea { width: 100%; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-specific-input-major, var(--dsw-alias-bg-base)); color: var(--dsw-alias-label-primary); padding: 7px 9px; font: inherit; font-size: 12px; }
      .dshx-cr-input { font-family: var(--ds-font-family-code, ui-monospace, monospace); }
      .dshx-cr-textarea { min-height: 92px; resize: vertical; line-height: 1.55; }
      .dshx-cr-input:focus, .dshx-cr-textarea:focus { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -1px; }
      .dshx-cr-hint { margin: 0; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
      .dshx-cr-hint code { border-radius: 4px; padding: 0 4px; background: var(--dsw-alias-bg-layer-2); font-size: 10.5px; }
      .dshx-cr-error { margin: 0; font-size: 11px; color: var(--dsw-alias-state-error-primary); }
      .dshx-cr-check { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .dshx-cr-preview { border-left: 2px solid var(--dsw-alias-border-l3); padding: 1px 0 1px 10px; }
      .dshx-cr-preview-label { display: block; margin-bottom: 4px; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
      .dshx-cr-preview-body { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--ds-font-family-code, ui-monospace, monospace); font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .dshx-cr-actions { display: flex; align-items: center; gap: 6px; }
      .dshx-cr-spacer { flex: 1; }
      .dshx-cr-footer { display: flex; align-items: center; gap: 8px; }
      .dshx-cr-footer .dshx-cr-hint { margin-right: auto; }
      .dshx-cr-note { margin: 0; font-size: 11px; }
      .dshx-cr-note-ok { color: var(--dsw-alias-state-success-primary); }
      .dshx-cr-banner { border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 8px 10px; font-size: 12px; }
      .dshx-cr-banner-title { font-weight: 600; }
      .dshx-cr-banner-body { margin: 4px 0 0; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .dshx-cr-banner-actions { display: flex; justify-content: flex-end; margin-top: 8px; }
      .dshx-cr-muted { margin: 0; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
    `

    // ---- pure helpers (also exported through `internals` for tests) ----

    /** A new rule with every field empty; the user fills it in. */
    function blankRule(id) {
      return { id, enabled: true, match: '', successOnly: true, prompt: '' }
    }

    /** Project rules to the exact shape sent to the Host. */
    function wireForm(rules) {
      return rules.map(rule => ({
        id: String(rule.id),
        enabled: rule.enabled !== false,
        match: String(rule.match ?? ''),
        successOnly: rule.successOnly !== false,
        prompt: String(rule.prompt ?? ''),
      }))
    }

    /** Copy rules so edits never mutate the persisted snapshot. */
    function cloneRules(rules) {
      return wireForm(rules)
    }

    /** Whether the draft differs from the persisted snapshot. */
    function sameRules(left, right) {
      return JSON.stringify(wireForm(left)) === JSON.stringify(wireForm(right))
    }

    /** Validate the draft exactly as the Host will. */
    function validateRules(rules) {
      const errors = {}
      let ok = rules.length <= LIMITS.rules
      for (const rule of rules) {
        const fieldErrors = {}
        const match = String(rule.match ?? '').trim()
        if (match === '') fieldErrors.match = 'required'
        else if (match.length > LIMITS.match) fieldErrors.match = 'tooLong'
        else if (CONTROL.test(match)) fieldErrors.match = 'control'
        const prompt = String(rule.prompt ?? '').trim()
        if (prompt === '') fieldErrors.prompt = 'required'
        else if (prompt.length > LIMITS.prompt) fieldErrors.prompt = 'tooLong'
        else if (CONTROL.test(prompt)) fieldErrors.prompt = 'control'
        if (Object.keys(fieldErrors).length > 0) {
          errors[rule.id] = fieldErrors
          ok = false
        }
      }
      return { ok, errors }
    }

    /** A concrete sample command for a pattern, used only by the preview. */
    function sampleCommand(pattern) {
      const literal = String(pattern ?? '').replace(/\?/g, 'x').replace(/\*/g, ' ').replace(/\s+/g, ' ').trim()
      return literal === '' ? 'echo ok' : literal
    }

    /** Drop the touched markers that belong to one removed rule. */
    function clearRuleTouched(touched, id) {
      const next = {}
      for (const [key, value] of Object.entries(touched)) {
        if (!key.startsWith(`${id}:`)) next[key] = value
      }
      return next
    }

    /** Whether the footer may offer Save for the current state. */
    function canSave({ dirty, errors, saving, conflict }) {
      return dirty && errors.ok && !saving && !conflict
    }

    /** The values a preview renders with. */
    function previewContext(rule) {
      return { command: sampleCommand(rule.match), url: SAMPLE_URL, exit: '0' }
    }

    /** Render `{{command}}`, `{{url}}`, and `{{exit}}`; other placeholders stay literal. */
    function renderPrompt(template, context) {
      return String(template ?? '').replace(/\{\{\s*(command|url|exit)\s*\}\}/g, (_match, name) => context[name] ?? '')
    }

    /** The exact text the model receives for a rule under sample values. */
    function previewText(rule) {
      return renderPrompt(rule.prompt, previewContext(rule))
    }

    /** A rule id not used by the draft. */
    function nextRuleId(rules) {
      let index = rules.length + 1
      const used = new Set(rules.map(rule => rule.id))
      while (used.has(`rule-${index}`)) index += 1
      return `rule-${index}`
    }

    /** Map a Host problem code to a locale key. */
    function problemKey(code) {
      if (code === 'unreadable') return 'problemUnreadable'
      if (code === 'too-large') return 'problemTooLarge'
      if (code === 'invalid-json') return 'problemInvalidJson'
      if (code === 'invalid-rules') return 'problemInvalidRules'
      return 'problemUnknown'
    }

    async function requestSettings(method, body) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
      try {
        const headers = { accept: 'application/json' }
        if (body !== undefined) headers['content-type'] = 'application/json'
        const response = await fetch(ROUTE, {
          method,
          credentials: 'same-origin',
          cache: 'no-store',
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        })
        let payload
        try {
          payload = await response.json()
        } catch {
          payload = undefined
        }
        return { status: response.status, ok: response.ok, payload }
      } finally {
        clearTimeout(timer)
      }
    }

    /** The bundle configuration card rendered by the Plugins page. */
    function RulesCard({ t }) {
      const [phase, setPhase] = React.useState('loading')
      const [rules, setRules] = React.useState([])
      const [draft, setDraft] = React.useState([])
      const [revision, setRevision] = React.useState(0)
      const [documentPath, setDocumentPath] = React.useState('')
      const [problem, setProblem] = React.useState(undefined)
      const [notice, setNotice] = React.useState(undefined)
      const [saving, setSaving] = React.useState(false)
      const [conflict, setConflict] = React.useState(false)
      const [editing, setEditing] = React.useState(undefined)
      const [confirmRemove, setConfirmRemove] = React.useState(undefined)
      const [touched, setTouched] = React.useState({})
      const [loadError, setLoadError] = React.useState('')

      const load = React.useCallback(async () => {
        setPhase('loading')
        setNotice(undefined)
        try {
          const result = await requestSettings('GET')
          if (result.status === 404) {
            setPhase('unavailable')
            return
          }
          if (!result.ok || result.payload?.ok !== true) {
            throw new Error(result.payload?.error?.message ?? `HTTP ${result.status}`)
          }
          const value = result.payload.value ?? {}
          const loaded = cloneRules(value.rules ?? [])
          setRules(loaded)
          setDraft(cloneRules(loaded))
          setRevision(Number.isInteger(value.revision) ? value.revision : 0)
          setDocumentPath(typeof value.path === 'string' ? value.path : '')
          setProblem(value.problem)
          setEditing(undefined)
          setConfirmRemove(undefined)
          setTouched({})
          setConflict(false)
          setPhase('ready')
        } catch (error) {
          setLoadError(String(error?.message ?? error))
          setPhase('error')
        }
      }, [])

      React.useEffect(() => {
        void load()
      }, [load])

      React.useEffect(() => {
        if (notice?.kind !== 'saved') return undefined
        const timer = setTimeout(() => setNotice(undefined), 2500)
        return () => clearTimeout(timer)
      }, [notice])

      const errors = validateRules(draft)
      const dirty = !sameRules(draft, rules)
      const saveEnabled = canSave({ dirty, errors, saving, conflict })

      const update = (id, patch) => {
        if (saving) return
        setDraft(current => current.map(rule => (rule.id === id ? { ...rule, ...patch } : rule)))
      }

      const touch = (id, field) => {
        setTouched(current => (current[`${id}:${field}`] ? current : { ...current, [`${id}:${field}`]: true }))
      }

      const ruleTouched = (id) => Object.keys(touched).some((key) => key.startsWith(`${id}:`))
      const visibleError = (id, field) => (ruleTouched(id) ? errors.errors[id]?.[field] : undefined)

      const add = () => {
        if (draft.length >= LIMITS.rules) return
        const id = nextRuleId(draft)
        setDraft([...draft, blankRule(id)])
        setEditing(id)
        setNotice(undefined)
      }

      const remove = (id) => {
        setDraft(current => current.filter(rule => rule.id !== id))
        setTouched(current => clearRuleTouched(current, id))
        setEditing(undefined)
        setConfirmRemove(undefined)
      }

      const move = (id, delta) => {
        const index = draft.findIndex(rule => rule.id === id)
        const target = index + delta
        if (index < 0 || target < 0 || target >= draft.length) return
        const next = [...draft]
        const [rule] = next.splice(index, 1)
        next.splice(target, 0, rule)
        setDraft(next)
      }

      const undo = () => {
        setDraft(cloneRules(rules))
        setEditing(undefined)
        setTouched({})
        setConfirmRemove(undefined)
        setNotice(undefined)
      }

      const save = async () => {
        if (saving || conflict) return
        if (!errors.ok) {
          setNotice({ kind: 'invalid' })
          return
        }
        setSaving(true)
        setNotice(undefined)
        try {
          const result = await requestSettings('PUT', { expectedRevision: revision, rules: wireForm(draft) })
          if (result.status === 409) {
            setConflict(true)
            return
          }
          if (!result.ok || result.payload?.ok !== true) {
            const message = result.payload?.error?.message ?? `HTTP ${result.status}`
            setNotice({ kind: 'error', message })
            return
          }
          const value = result.payload.value ?? {}
          const saved = cloneRules(value.rules ?? [])
          setRules(saved)
          setDraft(cloneRules(saved))
          setRevision(Number.isInteger(value.revision) ? value.revision : revision + 1)
          setProblem(undefined)
          setEditing(undefined)
          setConflict(false)
          setConfirmRemove(undefined)
          setTouched({})
          setNotice({ kind: 'saved' })
        } catch (error) {
          setNotice({ kind: 'error', message: String(error?.message ?? error) })
        } finally {
          setSaving(false)
        }
      }

      const button = (label, onClick, options = {}) => h('button', {
        type: 'button',
        className: `dshx-cr-button${options.variant === undefined ? '' : ` dshx-cr-button-${options.variant}`}`,
        onClick,
        onKeyDown: options.onKeyDown,
        disabled: options.disabled === true,
        title: options.ariaLabel ?? label,
        'aria-label': options.ariaLabel ?? label,
      }, label)

      const editor = (rule) => {
        const rendered = previewText(rule).trim()
        const matchId = `dshx-cr-match-${rule.id}`
        const promptId = `dshx-cr-prompt-${rule.id}`
        const matchHintId = `dshx-cr-matchhint-${rule.id}`
        const promptVarsId = `dshx-cr-vars-${rule.id}`
        const matchError = visibleError(rule.id, 'match')
        const promptError = visibleError(rule.id, 'prompt')
        const matchErrorId = `dshx-cr-matcherr-${rule.id}`
        const promptErrorId = `dshx-cr-prompt-${rule.id}`
        return h('div', { className: 'dshx-cr-editor', id: `dshx-cr-editor-${rule.id}` },
          h('div', { className: 'dshx-cr-field' },
            h('label', { className: 'dshx-cr-field-label', htmlFor: matchId }, t('match')),
            h('input', {
              id: matchId,
              className: 'dshx-cr-input',
              value: rule.match,
              spellCheck: false,
              autoComplete: 'off',
              placeholder: 'gh pr create*',
              'aria-invalid': matchError === undefined ? undefined : true,
              'aria-describedby': matchError === undefined ? matchHintId : `${matchErrorId} ${matchHintId}`,
              onChange: event => {
                update(rule.id, { match: event.target.value })
                touch(rule.id, 'match')
              },
            }),
            h('p', { id: matchHintId, className: 'dshx-cr-hint' }, t('matchHint')),
            matchError === undefined ? null : h('p', { id: matchErrorId, className: 'dshx-cr-error', role: 'alert' }, t(matchError)),
          ),
          h('div', { className: 'dshx-cr-field' },
            h('span', { className: 'dshx-cr-field-row' },
              h('label', { className: 'dshx-cr-field-label', htmlFor: promptId }, t('prompt')),
              h('span', { className: 'dshx-cr-count' }, `${rule.prompt.trim().length} / ${LIMITS.prompt}`),
            ),
            h('textarea', {
              id: promptId,
              className: 'dshx-cr-textarea',
              value: rule.prompt,
              spellCheck: false,
              'aria-invalid': promptError === undefined ? undefined : true,
              'aria-describedby': promptError === undefined ? promptVarsId : `${promptErrorId} ${promptVarsId}`,
              onChange: event => {
                update(rule.id, { prompt: event.target.value })
                touch(rule.id, 'prompt')
              },
            }),
            h('p', { id: promptVarsId, className: 'dshx-cr-hint' },
              t('vars'),
              ' ',
              h('code', null, '{{command}}'),
              ' ',
              h('code', null, '{{url}}'),
              ' ',
              h('code', null, '{{exit}}'),
            ),
            promptError === undefined ? null : h('p', { id: promptErrorId, className: 'dshx-cr-error', role: 'alert' }, t(promptError)),
          ),
          h('label', { className: 'dshx-cr-check' },
            h('input', {
              type: 'checkbox',
              checked: rule.successOnly !== false,
              onChange: event => update(rule.id, { successOnly: event.target.checked }),
            }),
            t('successOnly'),
          ),
          rendered === '' ? null : h('div', { className: 'dshx-cr-preview' },
            h('span', { className: 'dshx-cr-preview-label' }, t('preview')),
            h('pre', { className: 'dshx-cr-preview-body' }, rendered),
          ),
          h('div', { className: 'dshx-cr-actions' },
            button(confirmRemove === rule.id ? t('confirmRemove') : t('remove'), () => {
              if (confirmRemove === rule.id) remove(rule.id)
              else setConfirmRemove(rule.id)
            }, {
              variant: 'danger',
              ariaLabel: confirmRemove === rule.id ? t('confirmRemove') : t('remove'),
              onKeyDown: event => {
                if (event.key === 'Escape') setConfirmRemove(undefined)
              },
            }),
            h('span', { className: 'dshx-cr-sr', 'aria-live': 'polite' }, confirmRemove === rule.id ? t('confirmRemove') : ''),
            h('span', { className: 'dshx-cr-spacer' }),
            draft.length > 1 ? button('↑', () => move(rule.id, -1), {
              variant: 'quiet',
              disabled: draft.findIndex(item => item.id === rule.id) === 0,
              ariaLabel: t('up'),
            }) : null,
            draft.length > 1 ? button('↓', () => move(rule.id, 1), {
              variant: 'quiet',
              disabled: draft.findIndex(item => item.id === rule.id) === draft.length - 1,
              ariaLabel: t('down'),
            }) : null,
          ),
        )
      }

      const row = (rule, index) => {
        const open = editing === rule.id
        const rowErrors = errors.errors[rule.id]
        const invalidTitle = rowErrors === undefined || !ruleTouched(rule.id) ? '' : t(Object.values(rowErrors)[0])
        return h('div', { className: `dshx-cr-rule${open ? ' dshx-cr-rule-open' : ''}`, key: rule.id },
          h('div', { className: 'dshx-cr-rule-head', 'data-off': rule.enabled === false ? '' : undefined },
            h('button', {
              type: 'button',
              className: 'dshx-cr-toggle',
              'aria-expanded': open,
              'aria-controls': open ? `dshx-cr-editor-${rule.id}` : undefined,
              title: invalidTitle === '' ? undefined : invalidTitle,
              onClick: () => {
                setConfirmRemove(undefined)
                setEditing(open ? undefined : rule.id)
              },
            },
            h('span', { className: 'dshx-cr-caret', 'data-open': open ? '' : undefined, 'aria-hidden': true }),
            h('code', { className: `dshx-cr-pattern${rule.match.trim() === '' ? ' dshx-cr-pattern-empty' : ''}` },
              rule.match.trim() === '' ? t('newRule') : rule.match),
            invalidTitle === '' ? null : h('span', {
              className: 'dshx-cr-invalid',
              title: invalidTitle,
              'aria-hidden': true,
            }, '!'),
            ),
            h('button', {
              type: 'button',
              role: 'switch',
              'aria-checked': rule.enabled !== false,
              'aria-label': `${t('enabled')}: ${rule.match.trim() || t('newRule')}`,
              className: 'dshx-cr-switch',
              'data-on': rule.enabled !== false ? '' : undefined,
              onClick: () => update(rule.id, { enabled: rule.enabled === false }),
            }, h('span', { className: 'dshx-cr-knob' })),
          ),
          open ? editor(rule) : null,
        )
      }

      const banner = (title, body, action) => h('div', { className: 'dshx-cr-banner', role: 'status' },
        h('div', { className: 'dshx-cr-banner-title' }, title),
        body === undefined ? null : h('p', { className: 'dshx-cr-banner-body' }, body),
        action === undefined ? null : h('div', { className: 'dshx-cr-banner-actions' }, action),
      )

      if (phase === 'loading') {
        return h('section', { className: 'dshx-cr' }, h('style', null, css), h('p', { className: 'dshx-cr-muted' }, t('loading')))
      }

      if (phase === 'unavailable' || phase === 'error') {
        return h('section', { className: 'dshx-cr' }, h('style', null, css),
          banner(phase === 'unavailable' ? t('unavailable') : t('loadFailed'), phase === 'error' ? loadError : undefined,
            button(t('retry'), () => void load(), { variant: 'quiet' })),
        )
      }

      return h('section', { className: 'dshx-cr' },
        h('style', null, css),
        h('fieldset', { className: 'dshx-cr-fieldset', disabled: saving || undefined },
          h('div', { className: 'dshx-cr-head' },
            h('h3', { className: 'dshx-cr-title' }, t('title')),
            draft.length > 0
              ? button(t('add'), add, { disabled: draft.length >= LIMITS.rules })
              : null,
          ),
          draft.length === 0
            ? h('div', { className: 'dshx-cr-empty' },
              h('p', { className: 'dshx-cr-empty-title' }, t('emptyTitle')),
              h('p', { className: 'dshx-cr-empty-body' }, t('emptyBody')),
              button(t('add'), add, { variant: 'primary' }),
            )
            : h('div', { className: 'dshx-cr-list' },
              draft.length > 1 ? h('p', { className: 'dshx-cr-order' }, t('orderHint')) : null,
              draft.map(row),
            ),
        ),
        problem === undefined ? null : banner(
          t(problemKey(problem.code), { message: problem.message ?? '', code: problem.code ?? '' }),
          documentPath === '' ? undefined : t('settingsPath', { path: documentPath }),
          button(t('retry'), () => void load(), { variant: 'quiet' }),
        ),
        conflict
          ? banner(t('conflictTitle'), t('conflictBody'), button(t('reload'), () => void load(), { variant: 'quiet' }))
          : null,
        notice?.kind === 'saved' && !dirty ? h('p', { className: 'dshx-cr-note dshx-cr-note-ok', role: 'status' }, t('saved')) : null,
        notice?.kind === 'invalid' ? h('p', { className: 'dshx-cr-error', role: 'alert' }, t('invalid')) : null,
        notice?.kind === 'error' ? banner(t('saveFailed', { message: notice.message })) : null,
        dirty
          ? h('div', { className: 'dshx-cr-footer' },
            h('p', { className: 'dshx-cr-hint' }, errors.ok ? '' : t('invalid')),
            button(t('cancel'), undo, { variant: 'quiet', disabled: saving }),
            button(saving ? t('saving') : t('save'), () => void save(), {
              variant: 'primary',
              disabled: !saveEnabled,
              ariaLabel: saving ? t('saving') : t('save'),
            }),
          )
          : null,
      )
    }

    /** Register the locale dictionaries and the bundle configuration card. */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'command-reminders: dictionaries')
      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: PACKAGE,
        locale: NS,
      }, RulesCard))
    }

    return {
      inject: ['slots', 'locale'],
      apply,
      internals: {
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
      },
    }
  },
})
