// Web half of the skills editor: a sidebar panel that lists, edits, and
// creates skill files through the host's authenticated /dshx/skills route.
window.__ModuleLoader__.load({
  id: '@dshx/skills-editor',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dshxSkills'
    const PANEL_ID = 'dshx-skills'
    const BASE = '/dshx/skills'

    const zh = {
      panel: '技能',
      title: '技能编辑器',
      new: '新建',
      refresh: '刷新',
      name: '名称',
      nameHint: '小写 kebab-case，例如 release-notes',
      description: '描述',
      descriptionHint: '一句话说明什么时候用这个技能。',
      body: '说明',
      root: '目录',
      create: '创建',
      save: '保存',
      saved: '已保存',
      created: '已创建',
      cancel: '取消',
      empty: '还没有用户技能。',
      emptyHint: '新建一个，或把 SKILL.md 放进 ~/.dsh/skills 或 ~/.agents/skills。',
      select: '从左侧选择一个技能，或者新建一个。',
      loading: '加载中…',
      failed: '加载失败',
      close: '关闭',
      unsaved: '有未保存的修改',
    }
    const en = {
      panel: 'Skills',
      title: 'Skills editor',
      new: 'New skill',
      refresh: 'Refresh',
      name: 'Name',
      nameHint: 'Lowercase kebab-case, for example release-notes',
      description: 'Description',
      descriptionHint: 'One sentence on when to use this skill.',
      body: 'Instructions',
      root: 'Directory',
      create: 'Create',
      save: 'Save',
      saved: 'Saved',
      created: 'Created',
      cancel: 'Cancel',
      empty: 'No user skills yet.',
      emptyHint: 'Create one, or drop a SKILL.md into ~/.dsh/skills or ~/.agents/skills.',
      select: 'Pick a skill on the left, or create one.',
      loading: 'Loading…',
      failed: 'Failed to load',
      close: 'Close',
      unsaved: 'Unsaved changes',
    }

    const style = `
      .dshx-skills { display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); font-family: var(--ds-font-family-text, inherit); }
      .dshx-skills-header { display: flex; align-items: center; gap: 8px; padding: 14px 18px; border-bottom: 1px solid var(--dsw-alias-border-l2); }
      .dshx-skills-title { margin: 0; flex: 1; font-size: 15px; font-weight: 600; }
      .dshx-skills-body { display: flex; flex: 1; min-height: 0; }
      .dshx-skills-list { width: 280px; overflow-y: auto; border-right: 1px solid var(--dsw-alias-border-l2); padding: 8px; }
      .dshx-skills-group { padding: 10px 10px 4px; font-size: 11px; letter-spacing: .02em; color: var(--dsw-alias-label-tertiary); }
      .dshx-skills-item { display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 8px 10px; border: 0; border-radius: 8px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      .dshx-skills-item:hover { background: var(--dsw-alias-card-fill-hover); }
      .dshx-skills-item[data-active="true"] { background: var(--dsw-alias-bg-layer-2); }
      .dshx-skills-item-name { font-size: 13px; font-weight: 500; }
      .dshx-skills-item-desc { font-size: 12px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dshx-skills-editor { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; padding: 16px 18px; overflow: hidden; }
      .dshx-skills-form { display: flex; flex: 1; min-height: 0; flex-direction: column; gap: 10px; }
      .dshx-skills-path { font-family: var(--ds-font-family-code, monospace); font-size: 12px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dshx-skills-textarea { flex: 1; min-height: 180px; resize: none; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); color: inherit; font-family: var(--ds-font-family-code, monospace); font-size: 12.5px; line-height: 1.55; outline: none; }
      .dshx-skills-input { padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: inherit; font: inherit; font-size: 13px; outline: none; }
      .dshx-skills-textarea:focus, .dshx-skills-input:focus { border-color: var(--dsw-alias-brand-primary); }
      .dshx-skills-row { display: flex; align-items: center; gap: 8px; }
      .dshx-skills-field { display: flex; flex-direction: column; gap: 6px; }
      .dshx-skills-label { font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .dshx-skills-hint { font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
      .dshx-skills-button { padding: 7px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: transparent; color: inherit; font: inherit; font-size: 13px; cursor: pointer; }
      .dshx-skills-button:hover { background: var(--dsw-alias-card-fill-hover); }
      .dshx-skills-button:disabled { opacity: .5; cursor: default; }
      .dshx-skills-button[data-primary="true"] { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-on-color); }
      .dshx-skills-empty { padding: 24px 18px; font-size: 13px; color: var(--dsw-alias-label-tertiary); line-height: 1.6; }
      .dshx-skills-notice { padding: 8px 10px; border-radius: 8px; font-size: 12.5px; }
      .dshx-skills-notice[data-kind="error"] { color: var(--dsw-alias-label-error); background: color-mix(in srgb, var(--dsw-alias-label-error) 10%, transparent); }
      .dshx-skills-notice[data-kind="ok"] { color: var(--dsw-alias-label-secondary); }
    `

    /** Read the message of an unknown failure. */
    function messageOf(error) {
      return error instanceof Error ? error.message : String(error)
    }

    /** One JSON request against the host route. */
    async function request(method, url, body) {
      const response = await fetch(url, {
        method,
        credentials: 'same-origin',
        ...(body === undefined ? {} : {
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      })
      const payload = await response.json().catch(() => undefined)
      if (!response.ok || payload?.ok !== true) {
        const message = payload?.error?.message
        throw new Error(typeof message === 'string' && message !== '' ? message : `request failed (${response.status})`)
      }
      return payload.value
    }

    const api = {
      list: () => request('GET', BASE),
      read: file => request('GET', `${BASE}/file?path=${encodeURIComponent(file)}`),
      save: (file, content) => request('PUT', `${BASE}/file`, { path: file, content }),
      create: values => request('POST', BASE, values),
    }

    /**
     * Apply a finished save without overwriting edits typed while it was in flight.
     * @param view - current editor state.
     * @param target - path and content that were written to disk.
     * @returns the state with the submitted content as baseline, or the unchanged state.
     */
    function settleSave(view, target) {
      return view.kind === 'edit' && view.skill.path === target.path
        ? { ...view, baseline: target.content }
        : view
    }

    /**
     * Hold one in-flight save; `begin` is synchronous, so repeated key events cannot interleave.
     * @returns the begin/end pair.
     */
    function createSaveGate() {
      let pending = false
      return {
        begin() {
          if (pending) return false
          pending = true
          return true
        },
        end() {
          pending = false
        },
      }
    }

    /** The sidebar entry glyph. */
    function PanelIcon({ size }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('path', { d: 'M4.5 5.5A2 2 0 0 1 6.5 3.5H11v17H6.5a2 2 0 0 1-2-2z' }),
        h('path', { d: 'M14 7.5l3.5 3.5L14 14.5' }),
        h('path', { d: 'M20 6v12' }),
      )
    }

    /** One skill row. */
    function SkillItem({ skill, active, onOpen }) {
      return h('button', {
        type: 'button',
        className: 'dshx-skills-item',
        'data-active': active ? 'true' : 'false',
        onClick: () => { void onOpen(skill) },
      },
      h('span', { className: 'dshx-skills-item-name' }, skill.name),
      skill.description === '' ? null : h('span', { className: 'dshx-skills-item-desc' }, skill.description),
      )
    }

    /** The panel page: catalog, editor, and creation form. */
    function SkillsEditor({ t }) {
      const [catalog, setCatalog] = React.useState({ status: 'loading', roots: [], skills: [], error: undefined })
      const [view, setView] = React.useState({ kind: 'empty' })
      const [notice, setNotice] = React.useState(undefined)
      const [busy, setBusy] = React.useState(false)
      const [form, setForm] = React.useState({ name: '', description: '', body: '', root: '' })
      const saveGate = React.useRef(null)
      if (saveGate.current === null) saveGate.current = createSaveGate()

      const load = React.useCallback(async () => {
        setCatalog(current => ({ ...current, status: 'loading', error: undefined }))
        try {
          const value = await api.list()
          setCatalog({ status: 'ready', roots: value.roots, skills: value.skills, error: undefined })
          setForm(current => current.root === '' ? { ...current, root: value.roots[0]?.path ?? '' } : current)
        } catch (error) {
          setCatalog({ status: 'error', roots: [], skills: [], error: messageOf(error) })
        }
      }, [])

      React.useEffect(() => { void load() }, [load])

      const open = React.useCallback(async (skill) => {
        setBusy(true)
        setNotice(undefined)
        try {
          const file = await api.read(skill.path)
          setView({ kind: 'edit', skill, content: file.content, baseline: file.content })
        } catch (error) {
          setNotice({ kind: 'error', text: messageOf(error) })
        } finally {
          setBusy(false)
        }
      }, [])

      const save = React.useCallback(async () => {
        if (view.kind !== 'edit') return
        if (!saveGate.current.begin()) return
        const target = { path: view.skill.path, content: view.content }
        setBusy(true)
        setNotice(undefined)
        try {
          await api.save(target.path, target.content)
          setView(current => settleSave(current, target))
          setNotice({ kind: 'ok', text: t('saved') })
          await load()
        } catch (error) {
          setNotice({ kind: 'error', text: messageOf(error) })
        } finally {
          saveGate.current.end()
          setBusy(false)
        }
      }, [load, t, view])

      const startNew = () => {
        setView({ kind: 'new' })
        setNotice(undefined)
        setForm(current => ({ name: '', description: '', body: '', root: current.root }))
      }

      const create = async () => {
        setBusy(true)
        setNotice(undefined)
        try {
          const result = await api.create({
            root: form.root,
            name: form.name.trim(),
            description: form.description.trim(),
            body: form.body,
          })
          await load()
          const file = await api.read(result.path)
          setView({ kind: 'edit', skill: { name: form.name.trim(), description: form.description.trim(), path: result.path }, content: file.content, baseline: file.content })
          setNotice({ kind: 'ok', text: t('created') })
          setForm(current => ({ name: '', description: '', body: '', root: current.root }))
        } catch (error) {
          setNotice({ kind: 'error', text: messageOf(error) })
        } finally {
          setBusy(false)
        }
      }

      const groups = catalog.roots
        .map(root => ({ root, skills: catalog.skills.filter(skill => skill.rootId === root.id) }))
        .filter(group => group.skills.length > 0)

      const activePath = view.kind === 'edit' ? view.skill.path : undefined

      return h('div', { className: 'dshx-skills' },
        h('style', null, style),
        h('div', { className: 'dshx-skills-header' },
          h('h1', { className: 'dshx-skills-title' }, t('title')),
          h('button', { type: 'button', className: 'dshx-skills-button', disabled: busy, onClick: () => { void load() } }, t('refresh')),
          h('button', { type: 'button', className: 'dshx-skills-button', 'data-primary': 'true', onClick: startNew }, t('new')),
        ),
        h('div', { className: 'dshx-skills-body' },
          h('div', { className: 'dshx-skills-list' },
            catalog.status === 'loading' && catalog.skills.length === 0
              ? h('div', { className: 'dshx-skills-empty' }, t('loading'))
              : null,
            catalog.status === 'error'
              ? h('div', { className: 'dshx-skills-empty' }, `${t('failed')}: ${catalog.error}`)
              : null,
            catalog.status === 'ready' && groups.length === 0
              ? h('div', { className: 'dshx-skills-empty' }, h('div', null, t('empty')), h('div', null, t('emptyHint')))
              : null,
            groups.map(group => h('div', { key: group.root.id },
              h('div', { className: 'dshx-skills-group' }, group.root.label),
              group.skills.map(skill => h(SkillItem, {
                key: skill.path,
                skill,
                active: skill.path === activePath,
                onOpen: open,
              })),
            )),
          ),
          h('div', { className: 'dshx-skills-editor' },
            notice === undefined ? null : h('div', { className: 'dshx-skills-notice', 'data-kind': notice.kind }, notice.text),
            view.kind === 'new' ? renderNewForm() : null,
            view.kind === 'edit' ? renderEditor() : null,
            view.kind === 'empty'
              ? h('div', { className: 'dshx-skills-empty' }, catalog.skills.length === 0 ? t('emptyHint') : t('select'))
              : null,
          ),
        ),
      )

      function renderNewForm() {
        return h('div', { className: 'dshx-skills-form' },
          h('div', { className: 'dshx-skills-field' },
            h('label', { className: 'dshx-skills-label' }, t('name')),
            h('input', {
              className: 'dshx-skills-input',
              value: form.name,
              placeholder: 'release-notes',
              onChange: event => setForm(current => ({ ...current, name: event.target.value })),
            }),
            h('span', { className: 'dshx-skills-hint' }, t('nameHint')),
          ),
          h('div', { className: 'dshx-skills-field' },
            h('label', { className: 'dshx-skills-label' }, t('description')),
            h('input', {
              className: 'dshx-skills-input',
              value: form.description,
              placeholder: t('descriptionHint'),
              onChange: event => setForm(current => ({ ...current, description: event.target.value })),
            }),
          ),
          h('div', { className: 'dshx-skills-field' },
            h('label', { className: 'dshx-skills-label' }, t('root')),
            h('select', {
              className: 'dshx-skills-input',
              value: form.root,
              onChange: event => setForm(current => ({ ...current, root: event.target.value })),
            }, catalog.roots.map(root => h('option', { key: root.id, value: root.path }, root.label))),
          ),
          h('div', { className: 'dshx-skills-field', style: { flex: 1, minHeight: 0 } },
            h('label', { className: 'dshx-skills-label' }, t('body')),
            h('textarea', {
              className: 'dshx-skills-textarea',
              value: form.body,
              onChange: event => setForm(current => ({ ...current, body: event.target.value })),
            }),
          ),
          h('div', { className: 'dshx-skills-row' },
            h('button', {
              type: 'button',
              className: 'dshx-skills-button',
              'data-primary': 'true',
              disabled: busy || form.name.trim() === '' || form.description.trim() === '',
              onClick: () => { void create() },
            }, t('create')),
            h('button', {
              type: 'button',
              className: 'dshx-skills-button',
              onClick: () => setView({ kind: 'empty' }),
            }, t('cancel')),
          ),
        )
      }

      function renderEditor() {
        return h('div', { className: 'dshx-skills-field', style: { flex: 1, minHeight: 0 } },
          h('div', { className: 'dshx-skills-path', title: view.skill.path }, view.skill.path),
          h('textarea', {
            className: 'dshx-skills-textarea',
            value: view.content,
            spellCheck: false,
            onChange: event => setView(current => ({ ...current, content: event.target.value })),
            onKeyDown: event => {
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
                event.preventDefault()
                void save()
              }
            },
          }),
          h('div', { className: 'dshx-skills-row' },
            h('button', {
              type: 'button',
              className: 'dshx-skills-button',
              'data-primary': 'true',
              disabled: busy,
              onClick: () => { void save() },
            }, t('save')),
            h('button', {
              type: 'button',
              className: 'dshx-skills-button',
              onClick: () => setView({ kind: 'empty' }),
            }, t('close')),
            view.content === view.baseline ? null : h('span', { className: 'dshx-skills-hint' }, t('unsaved')),
          ),
        )
      }
    }

    /**
     * Register the sidebar entry and its page.
     * @param ctx - client root context.
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'skills-editor: dictionaries')
      const t = ctx.locale.bind(NS)
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, SkillsEditor))
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 20,
        label: () => t('panel'),
        locale: NS,
      }, PanelIcon))
    }

    // `internals` exposes the save race transition to node:test without a DOM.
    return { inject: ['slots', 'locale'], apply, internals: { settleSave, createSaveGate } }
  },
})
