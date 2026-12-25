import { installTopology, graphLabels } from './topology.jsx'
import { familySelector, foldPreferences, followRow, statusSelector, treeOf } from './sidebar-state.js'

/** Inline navigation for the official workspace browser. Keep conversations in the original DSH views. */
window.__ModuleLoader__.load({
  id: 'dsh-local-subagent-tree',
  factory(require) {
    const React = require('react')
    const ui = require('@deepseek-ai/dsh-client-ui-primitives')
    const { createElement: h, Fragment, useEffect, useLayoutEffect, useMemo, useState, useRef, useId } = React
    const { createPortal } = require('react-dom')
    const {
      StateDot, IconChevronRightOutlineRegular: Chevron, writeClipboard,
      IconWindowOutlineRegular, IconCompareSplitOutlineRegular, IconChevronUpOutlineRegular,
    } = ui
    const ns = 'local-subagent-tree'
    const action = 'sidebar.session.row.trailing'
    const zh = {
      ...graphLabels.zh,
      expand: '展开子会话', fold: '收起子会话', children: '子会话',
      open: '在主窗口打开', aside: '在右侧边栏打开', parent: '打开父会话', readOnly: '只读', external: '外部任务',
      more: '显示其余子会话', less: '收起更多', unknown: '子会话', failedOpen: '无法打开，请重试',
    }
    const en = {
      ...graphLabels.en,
      expand: 'Expand subagents', fold: 'Collapse subagents', children: 'Subagents',
      open: 'Open in main window', aside: 'Open in right sidebar', parent: 'Open parent session',
      readOnly: 'Read only', external: 'External task', more: 'Show remaining subagents',
      less: 'Show fewer', unknown: 'Subagent', failedOpen: 'Could not open. Try again.',
    }
    const styles = `
      .dst-fold, .dst-item, .dst-more {
        appearance: none; font: inherit; color: inherit; background: transparent; border: 0;
        padding: 0; cursor: pointer; display: flex; align-items: center; box-sizing: border-box;
        border-radius: var(--dsw-radius-md, 8px); outline-offset: -2px; text-align: start;
      }
      .dst-fold {
        flex: 0 0 20px; width: 20px; height: 24px; justify-content: center;
        color: var(--dsw-alias-label-secondary); border-radius: var(--dsw-radius-sm, 5px);
      }
      .dst-fold[aria-expanded="true"] svg { transform: rotate(90deg); }
      .dst-fold[data-dst-root] { order: -1; flex-basis: 16px; width: 16px; }
      /* Idle rows can contain empty display:contents wrappers from leading plugins. */
      [data-row-key^="session:"]:has(> .dst-fold[data-dst-root]) > span:first-child:is(
        :empty, :has(> [data-slot="sidebar.session.row.leading"]:only-child)
      ) { width: auto; }
      .dst-children:empty { display: none; }
      .dst-group {
        min-width: 0;
        --dst-indent: calc(var(--dsh-workspace-indent, 0px) + var(--dsh-sidebar-row-padding, 12px)
          + 16px + var(--dsh-sidebar-label-gap, 6px) + var(--dst-level));
      }
      .dst-line {
        display: flex; align-items: center; margin-block-start: 2px; min-width: 0;
        margin-inline: var(--dsh-sidebar-paint-inset, 6px);
        padding-inline-start: calc(var(--dst-indent) - var(--dsh-sidebar-paint-inset, 6px));
        border-radius: var(--dsw-radius-md, 8px); color: var(--dsw-alias-label-secondary);
      }
      .dst-line > .dst-fold { margin-inline-start: -20px; }
      .dst-item {
        flex: 1; min-width: 0; height: 30px; gap: var(--dsh-sidebar-label-gap, 6px);
        padding-inline-end: 9px; font-size: 13px; line-height: 20px;
      }
      .dst-actions { display: none; align-items: center; padding-inline-end: 6px; }
      .dst-line:hover .dst-actions,
      html[data-input-modality='keyboard'] .dst-line:focus-within .dst-actions { display: flex; }
      .dst-line:hover .dst-tag,
      html[data-input-modality='keyboard'] .dst-line:focus-within .dst-tag { display: none; }
      .dst-dot { flex: 0 0 16px; display: flex; align-items: center; justify-content: center; }
      .dst-item .dst-label { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; flex:1; }
      .dst-tag { font-size: 11px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
      .dst-item:disabled { cursor: default; color: var(--dsw-alias-label-tertiary); }
      .dst-fold:hover, .dst-more:hover, .dst-line:hover, .dst-line[data-current] {
        background-color: var(--dsw-alias-interactive-bg-hover);
        color: var(--dsw-alias-label-primary);
      }
      .dst-line[data-current] .dst-item { font-weight: 500; }
      .dst-more { padding: 4px 10px; padding-inline-start: var(--dst-indent); font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .dst-fold:focus-visible, .dst-item:focus-visible, .dst-more:focus-visible {
        outline: 2px solid var(--dsw-alias-state-business-primary, Highlight);
      }
      [data-row-key][aria-selected=true]:has(> .dst-fold[data-active]):not(:hover) {
        background-color: transparent;
      }
    `

    function useFamily(useSessions, root, parentsOnly = false) {
      const select = useMemo(() => familySelector(root, parentsOnly), [root, parentsOnly])
      return useSessions(select)
    }

    const hiddenIds = []
    function useFamilyStatuses(useSessionStatus, tree, visible = true) {
      const ids = visible ? tree.ids : hiddenIds
      const select = useMemo(() => statusSelector(ids), [ids])
      return useSessionStatus(select)
    }

    function useFold(folds, id, initial, enabled = true) {
      const [choice, setChoice] = useState()
      const collapsed = choice ?? (enabled && (folds.get(id) ?? initial))
      return [collapsed, () => {
        folds.set(id, !collapsed)
        setChoice(!collapsed)
      }]
    }

    // Only this adapter depends on the row layout of 0.3.0-rc.4. The inline slot
    // supplies the row identity. Portals remain in its existing React tree.
    function useRowMount(ref, sessionId) {
      const [mount, publish] = useState(null)
      useLayoutEffect(() => {
        const row = ref.current?.closest('[data-row-key]')
        if (!row || row.dataset.rowKey !== 'session:' + sessionId || !row.parentElement) return
        const container = row.parentElement
        const host = row.ownerDocument.createElement('div')
        host.className = 'dst-children'
        host.dataset.dstParent = sessionId
        const detach = followRow(container, row, host)
        publish({ row, host })
        return detach
      }, [ref, sessionId])
      return mount
    }

    const stop = event => event.stopPropagation()
    function Fold({ collapsed, toggle, t, root, active, count, group }) {
      const label = t(collapsed ? 'expand' : 'fold') + ' (' + count + ')'
      return h('button', {
        className: 'dst-fold', type: 'button', title: label, 'aria-label': label,
        'aria-expanded': !collapsed, 'aria-controls': collapsed ? undefined : group,
        'data-dst-root': root ? '' : undefined, 'data-active': active && !collapsed ? '' : undefined,
        onClick: event => { stop(event); toggle() }, onKeyDown: stop, onDoubleClick: stop,
        onPointerDown: stop, onDragStart: event => event.preventDefault(),
      }, h(Chevron, { size: 14 }))
    }
    // Match the workspace row's priority. Only the shared reading service owns unread state.
    const pendingLabels = new Map([
      ['approval', ['status.waitingApproval', 'status.compact.approval']],
      ['plan-review', ['status.planReview', 'status.compact.planReview']],
      ['question', ['status.waitingAnswer', 'status.compact.answer']],
    ])
    function rowStatus(id, tree, statuses, w) {
      const running = key => statuses.get(key)?.running ?? tree.summaries[key]?.running
      const status = statuses.get(id)
      const pending = pendingLabels.get(status?.pendingInteraction?.kind)
      const children = tree.children.get(id)?.filter(child => running(child.id)).length ?? 0
      const labels = []
      if (pending) labels.push(w(pending[0]))
      else if (running(id)) labels.push(w('status.running'))
      if (children) labels.push(w(children === 1 ? 'status.subagentsRunning.one' : 'status.subagentsRunning.other', { n: children }))
      const unread = status?.completionUnread === true
      if (unread) labels.push(w(status.completionFailed ? 'status.failed' : 'status.unread'))
      if (!labels.length) labels.push(w('status.idle'))
      const state = pending ? 'warning' : running(id) || children ? 'ongoing'
        : !unread ? 'idle' : status.completionFailed ? 'error' : 'done'
      return { state, labels, trailing: pending && w(pending[1]) }
    }

    // The native subagent chat resource needs the immediate parent even for nested sessions.
    function openAside(sidebar, { parentSessionId, childSessionId, mode }) {
      const query = new URLSearchParams({ parent: parentSessionId, mode })
      sidebar.openResource('dsh-resource://subagentchat/session/' + encodeURIComponent(childSessionId) + '?' + query,
        { kind: 'subagentchat', preferNewPane: true })
    }

    const menuKind = 'localSubagentTree'
    function installMenu(ctx, w, open, graph) {
      const t = ctx.locale.bind(ns)
      const status = ctx.uiSession.sessionStatus
      const mounted = ctx.sidebarRight.mounted
      const permission = (id, endpoint) => ctx.remoteAccess.source('session', id, endpoint)
      ctx.slots.inject('contextMenu.icon', function* () {
        yield ctx.slots.register({ name: 'contextMenu.icon', key: 'dst.open' }, IconWindowOutlineRegular)
        yield ctx.slots.register({ name: 'contextMenu.icon', key: 'dst.aside' }, IconCompareSplitOutlineRegular)
        yield ctx.slots.register({ name: 'contextMenu.icon', key: 'dst.parent' }, IconChevronUpOutlineRegular)
      })
      ctx.effect(() => ctx.contextMenus.register({
        id: ns, target: menuKind, order: 100,
        observe: ({ childSessionId: id }) => [
          ctx.locale, ctx.workspaces.list, ctx.sessions.list, mounted, status, status.readingReady,
          permission(id, 'sessionStatus/mark'), permission(id, 'session/fork'),
        ],
        resolve({ parentSessionId, childSessionId, rootId }) {
          const id = childSessionId
          const tree = treeOf(ctx.sessions.list.getSnapshot())
          const entry = tree.children.get(parentSessionId)?.find(child => child.id === id)
          if (!entry || ctx.workspaces.list.getSnapshot().archivedSessionIds.includes(rootId)) return []
          const actions = []
          const address = { parentSessionId, childSessionId, mode: entry.mode }
          const local = entry.mode !== 'external'
          const ready = local && entry.mode !== 'unknown' && tree.summaries[id]?.formatStatus !== 'migration-required'
          if (local) actions.push({
            id: 'open', label: t('open'), icon: { key: 'dst.open' }, failureLabel: t('failedOpen'),
            run: () => open(address),
          })
          if (ready && mounted.getSnapshot()) actions.push({
            id: 'aside', label: t('aside'), icon: { key: 'dst.aside' }, failureLabel: t('failedOpen'),
            run: () => openAside(ctx.sidebarRight, address),
          })
          actions.push({
            id: 'parent', label: t('parent'), icon: { key: 'dst.parent' }, failureLabel: t('failedOpen'),
            run: () => open(ctx.sessions.subagentAddress(parentSessionId) ?? parentSessionId),
          })
          actions.push(graph.action(rootId))
          if (local && permission(id, 'sessionStatus/mark').getSnapshot()) {
            const unread = status.getSnapshot().get(id)?.completionUnread === true
            actions.push({
              id: 'mark', label: w(unread ? 'menu.markRead' : 'menu.markUnread'), separatorBefore: true,
              icon: { key: unread ? 'workspace.markRead' : 'workspace.markUnread' },
              disabled: !status.readingReady.getSnapshot(), failureLabel: w('toast.readingFailed'),
              run: () => status.mark(id, !unread),
            })
          }
          if (ready && permission(id, 'session/fork').getSnapshot()) actions.push({
            id: 'fork', label: w('menu.fork'), icon: { key: 'workspace.fork' }, failureLabel: w('shortcut.forkFailed'),
            run: async () => { await ctx.uiWorkspace.forkSession(id, undefined, { allowMigration: false }) },
          })
          if (local) actions.push({
            id: 'copy', label: w('menu.sessionId'), icon: { key: 'workspace.copy' }, separatorBefore: true,
            failureLabel: w('toast.sessionIdCopyFailed'),
            run: async () => {
              if (!await writeClipboard(id)) throw new Error('Clipboard write failed')
              ctx.contextMenus.notify(w('toast.sessionIdCopied'), true)
            },
          })
          return actions
        },
      }), 'subagent tree actions')
    }

    // A header identifies the parent even on a cache miss. Read only visible
    // parents with missing catalog labels. Session history stays closed.
    function catalogReader(sessions) {
      const waiting = new Set()
      let running = false
      async function drain() {
        if (running) return
        running = true
        try {
          for (const id of waiting) {
            waiting.delete(id)
            const state = sessions.list.getSnapshot().projectionsBySession[id]
            if (state?.state && state.state !== 'idle') continue
            try {
              await sessions.refreshProjections(id)
            } catch (error) {
              console.warn('Could not read subagent labels', error)
            }
          }
        } finally {
          running = false
        }
      }
      return id => {
        waiting.add(id)
        void drain()
        return () => { waiting.delete(id) }
      }
    }
    function Branch({ owner, depth, tree, statuses, open, t, panel, group, ancestors, controls, read }) {
      const [more, setMore] = useState(false)
      const entries = tree.children.get(owner) ?? []
      const cold = entries.some(entry => entry.mode === 'unknown')
      useEffect(() => cold ? read(owner) : undefined, [owner, read, cold])
      const preview = 5
      const visible = entries.map(entry => ({
        entry, activity: rowStatus(entry.id, tree, statuses, controls.w),
      })).filter(({ entry, activity }, i) => more || entries.length <= preview + 1 || i < preview
        || tree.path.has(entry.id) || activity.state !== 'idle')
      return h('div', { id: group, role: 'group', 'aria-label': t('children'), className: 'dst-group',
        style: { '--dst-level': Math.min(depth, 5) * 18 + 'px' },
        onClick: stop, onKeyDown: stop, onDoubleClick: stop, onContextMenu: stop,
      }, visible.map(({ entry, activity }) => h(Child, {
        key: entry.id, owner, entry, activity, tree, depth, t, statuses, open, panel, ancestors, controls, read,
      })), (visible.length !== entries.length || more && entries.length > preview)
        && h('button', { className: 'dst-more', type: 'button', onClick: () => setMore(!more) },
          more ? t('less') : t('more') + ' (' + (entries.length - visible.length) + ')'))
    }

    function Child({ entry, activity, owner, tree, depth, t, statuses, open, panel, ancestors, controls, read }) {
      const [error, setError] = useState(false)
      const group = useId()
      const id = entry.id
      const summary = tree.summaries[id]
      const external = entry.mode === 'external'
      const label = entry.label || summary?.title || entry.name || t('unknown') + ' ' + id.slice(-6)
      const mode = entry.mode === 'one-shot' ? t('readOnly') : external ? t('external') : undefined
      const tag = activity.trailing ?? mode
      const title = [label, entry.name !== label && entry.name, mode, ...external ? [] : activity.labels].filter(Boolean).join(' · ')
      const target = { kind: menuKind, value: { parentSessionId: owner, childSessionId: id, rootId: ancestors[0] } }
      const trigger = controls.getTriggerProps(target)
      const count = !external && summary?.formatStatus !== 'migration-required' ? tree.children.get(id)?.length : 0
      const [collapsed, toggle] = useFold(controls.folds, id, false, count > 0)
      if (ancestors.includes(id)) return null
      const selected = !panel && tree.current === id
      function go(event) {
        stop(event)
        if (external) return
        try {
          open({ parentSessionId: owner, childSessionId: id, mode: entry.mode })
          setError(false)
        } catch (cause) {
          setError(true)
          console.error('Subagent navigation failed', cause)
        }
      }
      return h(Fragment, null,
        h('div', {
          tabIndex: -1, onContextMenu: trigger.onContextMenu,
          className: 'dst-line', 'data-current': selected ? '' : undefined,
        },
        count > 0 && h(Fold, { collapsed, toggle, count, t, group }),
        h('button', {
          ...trigger, className: 'dst-item', type: 'button', 'aria-current': selected ? 'page' : undefined,
          'data-dst-child': id, title, 'aria-label': title, disabled: external, onClick: go,
        },
        !external && activity.state !== 'idle' && h('span', { className: 'dst-dot' }, h(StateDot, { state: activity.state })),
          h('span', { className: 'dst-label' }, label),
        tag && h('span', { className: 'dst-tag' }, tag)),
        h('span', { className: 'dst-actions' }, controls.renderFactorySlot('contextMenu.button', {
          target, label: controls.w('actions.session.aria', { name: label }), size: 'row',
        }))),
        error && h('span', { role: 'alert' }, t('failedOpen')),
        count > 0 && !collapsed && h(Branch, {
          owner: id, depth: depth + 1, tree, statuses, open, t, group, panel, ancestors: [...ancestors, id], controls, read,
        }))
    }

    // The native workspace list still renders its rows for updates to other sessions.
    const Root = React.memo(function Root({ sessionId, tree, useSessionStatus, usePanelInfo, useContextMenu, renderFactorySlot, w, open, t, folds, read }) {
      const ref = useRef(null)
      const group = useId()
      const mount = useRowMount(ref, sessionId)
      const inactive = !tree.current && !tree.summaries[sessionId]?.running
      const [collapsed, toggle] = useFold(folds, sessionId, inactive)
      const statuses = useFamilyStatuses(useSessionStatus, tree, !collapsed)
      const controls = { getTriggerProps: useContextMenu().getTriggerProps, renderFactorySlot, w, folds }
      const panel = usePanelInfo(s => s.activePanelId !== null)
      const active = !panel && tree.current !== sessionId && tree.path.has(sessionId)
      const count = tree.children.get(sessionId).length
      return h(Fragment, null, h('span', { hidden: true, ref }),
        mount && createPortal(h(Fold, { root: true, collapsed, toggle, active, t, count, group }), mount.row),
        mount && !collapsed && createPortal(h(Branch, {
          owner: sessionId, tree, depth: 1, statuses, open, t, group, panel, ancestors: [sessionId], controls, read,
        }), mount.host))
    })

    function Slot(props) {
      const { sessionId, useSessions, useWorkspaces } = props
      const archived = useWorkspaces(s => s.archivedSessionIds.includes(sessionId))
      const tree = useFamily(useSessions, sessionId, true)
      return !archived && tree ? h(Root, { ...props, tree, key: sessionId }) : null
    }

    return {
      inject: ['slots', 'sessions', 'uiWorkspace', 'locale', 'contextMenus', 'remoteAccess', 'workspaces',
        'sidebarRight', 'uiConversation', 'uiSession', 'uiSession.sessionStatus', 'remote', 'remote.session'],
      apply(ctx) {
        const folds = foldPreferences()
        const read = catalogReader(ctx.sessions)
        const open = address => ctx.uiWorkspace.openSession(address)
        ctx.effect(() => ctx.locale.register(ns, { zh, en, ja: en, de: en, fr: en, es: en, pt: en, ru: en }),
          'subagent tree labels')
        const w = ctx.locale.bind('workspace')
        const graph = installTopology(ctx, { React, ui, ns, treeOf, useFamily, useFamilyStatuses, rowStatus, open, w })
        installMenu(ctx, w, open, graph)
        ctx.effect(() => {
          const style = document.createElement('style')
          style.textContent = styles + graph.css
          document.head.append(style)
          return () => style.remove()
        }, 'subagent tree styles')
        ctx.slots.inject(action, () => ctx.slots.register({
          name: action, id: 'local-subagent-tree', order: 500, locale: ns, inject: () => ({ open, folds, read, w }),
        }, Slot))
      },
    }
  },
})
