// Index each immutable snapshot once. A cold summary may precede its parent's catalog.
const cache = new WeakMap()

/** Return the shared catalog index for a DSH session list snapshot. */
export function treeOf(list) {
  let tree = cache.get(list)
  if (tree) return tree
  const children = new Map()
  const parents = new Map()
  const path = new Set()
  const summaries = list.byId
  let current
  function add(parent, entry) {
    if (parents.has(entry.id) || entry.id === parent) return
    parents.set(entry.id, parent)
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(entry)
  }
  for (const [id, projection] of Object.entries(list.projectionsBySession)) {
    if (projection.state === 'migration-required') continue
    for (const entry of projection.values.subagentCatalog ?? []) add(id, entry)
  }
  for (const row of Object.values(summaries)) {
    if (row.retainedBy.mainView) current = row.id
    if (row.origin !== 'subagent' || !row.parentId || parents.has(row.id)) continue
    const parent = list.projectionsBySession[row.parentId]
    if (parent?.state === 'ready' || parent?.state === 'migration-required') continue
    add(row.parentId, { id: row.id, mode: 'unknown', label: row.title })
  }
  for (let id = current; id && !path.has(id); id = summaries[id]?.parentId) path.add(id)
  tree = { children, parents, summaries, current, path }
  cache.set(list, tree)
  return tree
}

function sameSummary(a, b) {
  return a === b || (a && b && a.title === b.title && a.displayTitle === b.displayTitle
    && a.formatStatus === b.formatStatus && a.running === b.running)
}

function sameEntries(a, b) {
  if (a === b) return true
  if (a?.length !== b?.length) return false
  return a.every((entry, i) => entry === b[i] || (entry.id === b[i].id && entry.mode === b[i].mode
    && entry.name === b[i].name && entry.label === b[i].label))
}

function unchanged(family, tree) {
  for (const id of family.ids) {
    if (!sameSummary(family.summaries[id], tree.summaries[id])
      || family.path.has(id) !== tree.path.has(id)
      || (family.current === id) !== (tree.current === id)
      || !sameEntries(family.children.get(id), tree.children.get(id))) return false
  }
  return true
}

/** Keep only this root's descendants and retain their reference across unrelated updates. */
export function familySelector(root, parentsOnly = false) {
  let previous
  return list => {
    const tree = treeOf(list)
    if (parentsOnly && !tree.children.has(root)) {
      previous = null
      return null
    }
    if (previous && unchanged(previous, tree)) return previous
    const ids = new Set([root])
    const children = new Map()
    const parents = new Map()
    const summaries = Object.create(null)
    const path = new Set()
    // Set iteration visits newly added descendants once, even for a cyclic catalog.
    for (const id of ids) {
      if (tree.summaries[id]) summaries[id] = tree.summaries[id]
      if (tree.path.has(id)) path.add(id)
      const entries = tree.children.get(id)
      if (!entries) continue
      children.set(id, entries)
      for (const entry of entries) {
        ids.add(entry.id)
        parents.set(entry.id, id)
      }
    }
    const current = ids.has(tree.current) ? tree.current : undefined
    previous = { ids, children, parents, summaries, path, current }
    return previous
  }
}

function sameStatus(a, b) {
  return a === b || (a && b && a.running === b.running && a.completionUnread === b.completionUnread
    && a.completionFailed === b.completionFailed && a.pendingInteraction?.kind === b.pendingInteraction?.kind)
}

/** Compare the status fields used by rowStatus without copying unrelated entries. */
export function statusSelector(ids) {
  let previous = new Map()
  return statuses => {
    for (const id of ids) {
      if (sameStatus(previous.get(id), statuses.get(id))) continue
      const next = new Map()
      for (const key of ids) {
        if (statuses.has(key)) next.set(key, statuses.get(key))
      }
      previous = next
      break
    }
    return previous
  }
}

/** Preserve manual choices for this renderer even when storage is unavailable. */
export function foldPreferences(storage = () => window.localStorage) {
  const choices = new Map()
  const key = id => 'dsh-local-subagent-tree.collapsed.' + id
  return {
    get(id) {
      if (!choices.has(id)) {
        let raw
        try {
          raw = storage().getItem(key(id))
        } catch (error) {
          console.warn('Could not read the subagent fold preference', error)
        }
        choices.set(id, raw === '1' || raw === '0' ? raw === '1' : undefined)
      }
      return choices.get(id)
    },
    set(id, collapsed) {
      choices.set(id, collapsed)
      try {
        storage().setItem(key(id), collapsed ? '1' : '0')
      } catch (error) {
        console.warn('Could not save the subagent fold preference', error)
      }
    },
  }
}

const containers = new WeakMap()

function placeHost(container, hosts, row) {
  const host = hosts.get(row)
  if (host && row.parentElement === container && row.nextSibling !== host) row.after(host)
}

/** Share one child-list observer per native list and repair only displaced portals. */
export function followRow(container, row, host) {
  let group = containers.get(container)
  if (!group) {
    const hosts = new Map()
    const observer = new MutationObserver(records => {
      for (const record of records) {
        placeHost(container, hosts, record.previousSibling)
        for (const node of record.addedNodes) placeHost(container, hosts, node)
      }
    })
    observer.observe(container, { childList: true })
    group = { hosts, observer }
    containers.set(container, group)
  }
  const { hosts, observer } = group
  hosts.set(row, host)
  placeHost(container, hosts, row)
  return () => {
    if (hosts.get(row) !== host) return
    hosts.delete(row)
    if (!hosts.size) {
      observer.disconnect()
      containers.delete(container)
    }
    host.remove()
  }
}
