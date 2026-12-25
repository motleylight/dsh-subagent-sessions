import { compactLabel, family, laneLabel, readFamily, rootOf, swimlanes } from './model.js'
import { createReader, readerLabels } from './reader.jsx'
import { createLocator } from './location.js'
import css from './topology.css'

export const graphLabels = {
  zh: {
    ...readerLabels.zh,
    map: '智能体关系图', short: '关系图', tree: '层级关系', flow: '消息泳道图', close: '关闭',
    main: '主智能体', agent: '子智能体', current: '当前', all: '全部', dispatch: '任务委派', direct: '消息', result: '任务结果',
    team: '团队消息', refresh: '刷新', allAgents: '全部智能体', focus: '只看相关智能体', clock: '时间',
    reading: '正在读取泳道索引', partial: '以下会话的索引不可用，请刷新重试', missing: '此会话已不在列表中',
    empty: '没有符合条件的传递记录',
    pin: '固定泳道',
    moreEvents: '显示更多记录', agents: '个智能体',
    inspect: '查看详情',
  },
  en: {
    ...readerLabels.en,
    map: 'Agent map', short: 'Map', tree: 'Hierarchy', flow: 'Swimlanes', close: 'Close',
    main: 'Main agent', agent: 'Subagent', current: 'Current', all: 'All', dispatch: 'Delegation', direct: 'Message', result: 'Task result',
    team: 'Team message', refresh: 'Refresh', allAgents: 'All agents', focus: 'Filter by agent', clock: 'Time',
    reading: 'Reading agent activity', partial: 'Could not load these indexes. Refresh to retry', missing: 'Session no longer listed',
    empty: 'No matching activity',
    pin: 'Pin lane',
    moreEvents: 'Show more', agents: 'agents',
    inspect: 'Show details',
  },
}

/** Desktop owns the overlay, focus, menu lifecycle, status, event reads and navigation. */
export function installTopology(ctx, { React, ui, ns, treeOf, useFamily, useFamilyStatuses, rowStatus, open, w }) {
  const { useState, useEffect, useLayoutEffect, useRef, useMemo, useId, useSyncExternalStore } = React
  const { Modal, StateDot, IconAgentsOutlineRegular: Agents, IconRefreshOutlineRegular: Refresh } = ui
  const translate = ctx.locale.bind(ns)
  const locator = createLocator(ctx, translate)
  const signal = new EventTarget()
  let shown
  function show(id) {
    shown = id
    signal.dispatchEvent(new Event('change'))
  }
  function subscribe(fn) {
    signal.addEventListener('change', fn)
    return () => signal.removeEventListener('change', fn)
  }
  const snapshot = () => shown
  const close = () => show(undefined)
  const action = id => ({
    id: 'map', label: translate('map'), icon: { key: 'dst.map' }, run: () => show(id),
  })
  const projections = (request, abort) => ctx.remote.session.projections(request, abort)
  const events = (request, abort) => ctx.remote.session.events(request, abort)

  const Reader = createReader(React, ui, events)

  function Header({ targetId, useSessions, t }) {
    const root = useSessions(list => rootOf(treeOf(list), targetId))
    return root && <button type="button" className="dst-map-open" title={t('map')} aria-label={t('map')}
      onClick={() => show(root)}><Agents size={16} /><span>{t('short')}</span></button>
  }

  function Overlay(props) {
    const root = useSyncExternalStore(subscribe, snapshot)
    return root ? <MapDialog key={root} {...props} root={root} /> : null
  }

  // Titles share one text measurer. Only column resizes and label changes trigger fitting.
  const meter = document.createElement('canvas').getContext('2d')
  function LaneName({ label }) {
    const ref = useRef(null)
    const [name, setName] = useState(label)
    useLayoutEffect(() => {
      const el = ref.current
      const observer = new ResizeObserver(([entry]) => {
        if (!entry.contentRect.width) return
        const style = getComputedStyle(el)
        meter.font = [600, style.fontSize, style.fontFamily].join(' ')
        const lines = Number(style.webkitLineClamp)
        setName(laneLabel(label, Math.floor(entry.contentRect.width) - 3, lines, text => meter.measureText(text).width))
      })
      observer.observe(el)
      return () => observer.disconnect()
    }, [label])
    return <span ref={ref} className="dst-node-name" data-short={name !== label || undefined}>{name}</span>
  }

  function MapDialog({ root, useSessions, useSessionStatus, t }) {
    const tree = useFamily(useSessions, root)
    const statuses = useFamilyStatuses(useSessionStatus, tree)
    const [flow, setFlow] = useState(true)
    const [error, setError] = useState(false)
    const nodes = useMemo(() => family(tree, root, t), [tree, root, t])
    const [scan, setScan] = useState(() => ({ nodes, revision: 0 }))
    const [kind, setKind] = useState('all')
    const [focus, setFocus] = useState('')
    const load = () => setScan({ nodes, revision: scan.revision + 1 })
    function go(node, request) {
      try {
        locator.cancel()
        open(node.address)
        close()
        if (request) void locator.locate(node.id, request)
      } catch (cause) {
        console.error('Agent map navigation failed', cause)
        setError(true)
      }
    }
    const card = (node, pin, pinned) => {
      const { label, id, mode, parent } = node
      const external = mode === 'external'
      const activity = rowStatus(id, tree, statuses, w)
      const role = external ? t('external') : !parent ? t('main') : mode === 'one-shot' ? t('readOnly') : t('agent')
      const current = id === tree.current
      const title = [label, role, ...external ? [] : activity.labels].filter(Boolean).join(' · ')
      const button = <button className="dst-node" aria-current={current ? 'page' : undefined}
          aria-pressed={pinned} aria-label={[pin && t('pin'), title, current && t('current')].filter(Boolean).join(' · ')} type="button"
          disabled={!pin && external} onClick={pin ? () => pin(pinned ? null : node) : () => go(node)}>
          <span className="dst-node-info">
            {!external && activity.state !== 'idle' && <StateDot state={activity.state} />}
            <b>{role}</b>{current && <i title={t('current')} />}
          </span>
          {pin ? <LaneName label={label} /> : <span className="dst-node-name">{label}</span>}
        </button>
      return <ui.Tooltip label={current ? title + ' · ' + t('current') : title} portal side="bottom" delayMs={400} maxWidth={540}>{button}</ui.Tooltip>
    }
    return <Modal open onClose={close} className="dst-map" title={t('map')} closeLabel={t('close')} contentClassName="dst-content">
      <div className="dst-tools">
        <div className="dst-switch">
          <button data-modal-autofocus="" type="button" aria-pressed={flow} onClick={() => setFlow(true)}>{t('flow')}</button>
          <button type="button" aria-pressed={!flow} onClick={() => setFlow(false)}>{t('tree')}</button>
        </div>
        <span className="dst-total">{flow ? scan.nodes.size : nodes.size} {t('agents')}</span>
        {flow && <button className="dst-refresh" type="button" title={t('refresh')} aria-label={t('refresh')} onClick={load}>
          <Refresh size={16} /><span>{t('refresh')}</span>
        </button>}
      </div>
      {error && <div role="alert">{t('failedOpen')}</div>}
      {!tree.summaries[root] ? <div role="alert">{t('missing')}</div> : <>
        {!flow && <Diagram nodes={nodes} card={card} t={t} />}
        <div className="dst-flow" hidden={!flow}>
          <Messages go={go} key={scan.revision} nodes={scan.nodes} card={card} t={t}
            kind={kind} setKind={setKind} focus={scan.nodes.has(focus) ? focus : ''} setFocus={setFocus} />
        </div>
      </>}
    </Modal>
  }

  function AgentFilter({ nodes, t, focus, setFocus }) {
    const [open, setOpen] = useState(false)
    const label = nodes.get(focus)?.label ?? t('allAgents')
    const items = useMemo(() => [
      { id: 'all', label: t('allAgents') },
      ...[...nodes.values()].filter(n => n.mode !== 'external').map(n => ({
        id: n.id, label: <span title={n.label}>{compactLabel(n.label, 11)}</span>,
      })),
    ], [nodes, t])
    return <div className="dst-agent-filter">
      <ui.Menu open={open} align="end" portal autoFocus items={items} selectedId={focus || 'all'}
        onSelect={id => setFocus(id === 'all' ? '' : id)} onClose={() => setOpen(false)}
        anchor={<button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={t('focus') + ' · ' + label}
          title={label} onClick={() => setOpen(!open)}>
          <span>{compactLabel(label, 6)}</span><ui.IconChevronRightOutlineRegular size={14} />
        </button>} />
    </div>
  }

  function Messages({ go, nodes, card, t, kind, setKind, focus, setFocus }) {
    const [cache] = useState(() => new Map())
    const [result, setResult] = useState(null)
    const [progress, setProgress] = useState(0)
    useEffect(() => {
      const controller = new AbortController()
      const { signal } = controller
      readFamily(projections, nodes, signal, setProgress).then(value => {
        if (!signal.aborted) setResult(value)
      }).catch(error => {
        if (signal.aborted) return
        console.error('Agent map read failed', error)
        setResult({ items: [], failed: [...nodes.values()].map(node => node.label) })
      })
      return () => controller.abort()
    }, [nodes])
    const diagram = useMemo(() => result && swimlanes(nodes, result.items, focus, kind), [nodes, result, focus, kind])
    if (!diagram) return <div role="status" className="dst-empty">{t('reading')} · {progress} / {nodes.size}</div>
    const { counts, rows } = diagram
    return <>
      <div className="dst-filters">
        {Object.keys(counts).map(key => <button key={key} type="button" aria-pressed={kind === key}
          onClick={() => setKind(key)}>
          {key !== 'all' && <span className={'dst-key ' + key} />}{t(key)} {counts[key]}
        </button>)}
        <AgentFilter nodes={nodes} t={t} focus={focus} setFocus={setFocus} />
      </div>
      {result.failed.length > 0 && <div role="alert" className="dst-failed">{t('partial')} · {result.failed.join('、')}</div>}
      {!rows.length ? <div className="dst-empty">{t('empty')}</div> :
        <Swimlanes cache={cache} go={go} key={kind + focus} diagram={diagram} card={card} t={t} />}
    </>
  }

  // Adjacent selections normally change just the previous and next arrow.
  const EventRow = React.memo(function EventRow({ row, index, expanded, selectedRow, select, dismiss, t }) {
    const { item, reverse, position, route, date, time, fullTime } = row
    const label = t(item.team ? 'team' : item.kind)
    return <div className={'dst-event ' + item.kind} data-selected={expanded || undefined}>
      <button type="button" ref={expanded ? selectedRow : null} className="dst-event-row" aria-expanded={expanded}
        aria-label={[fullTime, route, label, t('inspect')].join(' · ')}
        onClick={() => expanded ? dismiss() : select(index)}>
        <time title={fullTime}>{date && <small>{date}</small>}{time}</time>
        <span className="dst-ruler">
          <span className="dst-arrow" data-reverse={reverse || undefined} style={position} />
        </span>
      </button>
    </div>
  })

  const pageSize = 80
  function Swimlanes({ cache, go, diagram, card, t }) {
    const { lanes, rows, index } = diagram
    const [limit, setLimit] = useState(pageSize)
    const [selection, setSelection] = useState(null)
    const selected = selection?.index ?? null
    const [pinned, pin] = useState(null)
    const selectedRow = useRef(null)
    const active = rows[selected]
    // The pinned column clears its tint at the exact position of the moving row.
    const band = active && {
      'data-slide': selection.slide || undefined,
      style: { transform: 'translateY(' + selected * 100 + '%)' },
    }
    const select = React.useCallback(i => {
      setLimit(limit => Math.max(limit, Math.ceil((i + 1) / pageSize) * pageSize))
      setSelection(prev => ({ index: i, slide: !!prev && Math.abs(prev.index - i) === 1 }))
    }, [])
    const dismiss = React.useCallback(() => {
      selectedRow.current?.focus({ preventScroll: true })
      setSelection(null)
    }, [])
    useLayoutEffect(() => {
      const row = selectedRow.current
      if (!row) return
      row.querySelector('.dst-arrow')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }, [selected])
    const day = useMemo(() => new Intl.DateTimeFormat(undefined, { month: '2-digit', day: '2-digit' }), [])
    const clock = useMemo(() => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }), [])
    const visibleRows = useMemo(() => rows.slice(0, limit).map((item, i) => {
      const from = index.get(item.from), to = index.get(item.to)
      const showDay = !i || new Date(item.time).toDateString() !== new Date(rows[i-1].time).toDateString()
      return {
        item, reverse: to < from, position: {
          left: (Math.min(from, to) + .5) * 100 / lanes.length + '%',
          width: Math.abs(to - from) * 100 / lanes.length + '%',
        },
        route: lanes[from].label + ' → ' + lanes[to].label,
        fullTime: new Date(item.time).toLocaleString(), date: showDay ? day.format(item.time) : '', time: clock.format(item.time),
      }
    }), [rows, limit, index, lanes, day, clock])
    return <div className="dst-split" style={{ '--lanes': lanes.length }}>
      <div className="dst-sequence" role="region" aria-label={t('flow')} tabIndex={0}>
        <div className={'dst-lanes ' + (active?.kind ?? '')}>
          <div className="dst-lane-head">
            <div className="dst-axis">{t('clock')} ↓</div>
            {lanes.map(node => {
              const lit = active?.from === node.id || active?.to === node.id
              return <div key={node.id} className="dst-lane-title" data-pinned={pinned === node || undefined}
                data-lit={lit || undefined}>{card(node, pin, pinned === node)}</div>
            })}
          </div>
          <div className="dst-rows" data-has-selection={band ? true : undefined}>
            <div className="dst-tracks" aria-hidden="true">
              {lanes.map(node => <i key={node.id} data-pinned={pinned === node || undefined}>
                {pinned === node && band && <span className="dst-crossing" {...band} />}
              </i>)}
            </div>
            {band && <div aria-hidden="true" className="dst-selection" {...band} />}
            {visibleRows.map((row, i) =>
              <EventRow key={i} row={row} index={i} expanded={selected === i} selectedRow={selectedRow}
                select={select} dismiss={dismiss} t={t} />
            )}
          </div>
          {rows.length > limit && <button className="dst-load" type="button" onClick={() => setLimit(limit + pageSize)}>{t('moreEvents')}</button>}
        </div>
      </div>
      {selected !== null && <Reader cache={cache} diagram={diagram} selected={selected} select={select}
        dismiss={dismiss} go={go} t={t} />}
    </div>
  }

  function Diagram({ nodes, card, t }) {
    const viewport = useRef(null)
    const [width, setWidth] = useState(0)
    const id = useId().replace(/[^a-z0-9]/gi, '')
    useLayoutEffect(() => {
      const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
      observer.observe(viewport.current)
      return () => observer.disconnect()
    }, [])
    const all = [...nodes.values()]
    const columns = 1 + Math.max(1, ...all.map(node => node.depth))
    const gapMin = 56
    const visible = Math.min(columns, Math.max(2, Math.floor((width + gapMin) / (116 + gapMin))))
    const box = Math.max(106, Math.min(212, Math.floor((width - (visible - 1) * gapMin) / visible)))
    const dx = box + Math.max(gapMin, Math.min(266, (width - box * visible) / (visible - 1)))
    const height = 56, dy = 75
    const positions = new Map(all.map(node => [node.id, { x: node.depth * dx, y: node.row * dy }]))
    const boardHeight = height + dy * Math.max(0, ...all.map(node => node.row))
    return <div className="dst-canvas" ref={viewport}>
      <div className="dst-board" style={{ width: (columns - 1) * dx + box, height: boardHeight }}>
        <svg className="dst-wires tree" width="100%" height="100%" aria-label={t('tree')}>
          <defs><marker id={id + 'tree'} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8"
            markerUnits="userSpaceOnUse" orient="auto"><path className="dst-tip" d="M0 0L8 4L0 8L2 4Z"/></marker></defs>
          {all.filter(node => node.parent).map(node => {
            const a = positions.get(node.parent), b = positions.get(node.id)
            const x = a.x + box, end = b.x - 2, y = a.y + height / 2, dest = b.y + height / 2
            const bend = (end - x) * 0.52
            const d = 'M' + x + ' ' + y + 'C' + (x + bend) + ' ' + y + ' ' + (end - bend) + ' ' + dest + ' ' + end + ' ' + dest
            return <path key={node.id} d={d} className="dst-ink" markerEnd={'url(#' + id + 'tree)'} />
          })}
        </svg>
        {all.map(node => <div className="dst-position" key={node.id}
          style={{ left: positions.get(node.id).x, top: positions.get(node.id).y, width: box, height }}
          data-tight={box < 138 || undefined}>{card(node)}</div>)}
      </div>
    </div>
  }

  const header = 'conversation.session.header.actions'
  ctx.slots.inject(header, () => ctx.slots.register({
    name: header, id: ns, order: -5, locale: ns, inject: targetId => ({ targetId }),
  }, Header))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: ns, locale: ns, inject: () => ({}),
  }, Overlay))
  ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
    name: 'contextMenu.icon', key: 'dst.map',
  }, Agents))
  ctx.effect(() => ctx.contextMenus.register({
    id: ns, target: 'session', order: 275,
    observe: () => [ctx.sessions.list, ctx.locale],
    resolve: ({ sessionId }) => {
      const root = rootOf(treeOf(ctx.sessions.list.getSnapshot()), sessionId)
      return root ? [action(root)] : []
    },
  }), 'parent agent map menu')
  return { action, css }
}
