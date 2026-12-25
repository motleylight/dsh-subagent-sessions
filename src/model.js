import { indexKey, receiptSource, resultBlocks, taskArgs } from './traffic.js'

/** Follow only the subagent index. A manual fork is its own root. */
export function rootOf(tree, id) {
  const seen = new Set()
  while (tree.parents.has(id)) {
    if (seen.has(id)) return
    seen.add(id)
    id = tree.parents.get(id)
  }
  if (tree.children.has(id)) return id
}

// DSH resolves send_message names from the root. Unnamed ancestors leave only the session ID usable.
function agentName(parent, name) {
  if (!parent) return 'lead'
  if (!name || !parent.name) return
  return parent.parent ? parent.name + '/' + name : name
}

/** Assign one row per leaf and center each parent between its direct children. */
export function family(tree, root, t) {
  const nodes = new Map()
  let leaves = 0
  function visit(entry, parent, depth) {
    const { id, mode } = entry
    if (nodes.has(id)) return
    const row = tree.summaries[id]
    const label = entry.label || row?.title || entry.name || row?.displayTitle || t('unknown') + ' ' + id.slice(-6)
    const address = parent ? { parentSessionId: parent, childSessionId: id, mode } : id
    const name = agentName(nodes.get(parent), entry.name)
    const node = { id, label, name, mode, parent, address, depth, migration: row?.formatStatus === 'migration-required' }
    nodes.set(id, node)
    const children = mode === 'external' ? [] : tree.children.get(id) ?? []
    const branch = children.map(child => visit(child, id, depth + 1)).filter(Boolean)
    node.row = branch.length ? (branch[0].row + branch.at(-1).row) / 2 : leaves++
    return node
  }
  visit({ id: root }, undefined, 0)
  return nodes
}

/** Read a current index. A failed or absent projection must never look like an empty conversation. */
async function readNode(projections, node, members, signal) {
  if (node.migration) throw new Error('Migration required')
  const result = await projections({ sessionId: node.id }, signal)
  signal.throwIfAborted()
  if (!result.ok) throw result.error
  const snapshot = result.value
  const rows = snapshot?.kind === 'sequenced' && snapshot.values[indexKey]
  if (!Array.isArray(rows)) throw new Error('Missing agent traffic projection')
  const items = []
  for (const row of rows) {
    if (row.kind === 'send') {
      items.push(row)
      continue
    }
    const other = members.get(row.peer)
    if (!other || other.mode === 'external' || other.id === node.id) continue
    if (row.kind !== 'direct' && other.parent !== node.id) continue
    const outgoing = row.kind === 'dispatch'
    const from = outgoing ? node.id : other.id
    const to = outgoing ? other.id : node.id
    items.push({ ...row, from, to })
  }
  return items
}

/** Two readers bound concurrent session opens. Preserve family order for tied event timestamps. */
export async function readFamily(projections, members, signal, progress) {
  const pending = members.values()
  const results = new Map()
  let completed = 0
  async function drain() {
    for (const node of pending) {
      signal.throwIfAborted()
      if (node.mode !== 'external') {
        try {
          results.set(node.id, await readNode(projections, node, members, signal))
        } catch (error) {
          signal.throwIfAborted()
          console.warn('Agent map index unavailable', node.id, error?.code ?? error?.message)
        }
      }
      progress(++completed)
    }
  }
  await Promise.all([drain(), drain()])
  signal.throwIfAborted()
  const items = [], failed = [], outgoing = new Map()
  for (const node of members.values()) {
    if (node.mode === 'external') continue
    const rows = results.get(node.id)
    if (!rows) failed.push(node.label)
    else {
      const sends = []
      for (const item of rows) {
        if (item.kind === 'send') sends.push(item)
        else items.push(item)
      }
      if (sends.length) outgoing.set(node.id, sends)
    }
  }
  const dispatched = new Set(items.filter(item => item.kind === 'dispatch').map(item => item.to))
  const unique = items.filter(item => !item.initial || !dispatched.has(item.to))
  for (const item of unique) {
    if (item.kind === 'direct') item.sends = outgoing.get(item.from)
  }
  unique.sort((a, b) => a.time - b.time || a.seq - b.seq)
  return { items: unique, failed }
}

// createAgentMessage prepends a standalone sender path (historically a session ID).
// Preserve authored text, including any similar prefix inside a body block.
function directBody({ source, content }, text) {
  const first = content[0]
  if (source.kind !== 'agent-message' || content.length < 2 || first.type !== 'text') return text
  return /^Agent \S+ sent a message: $/u.test(first.text) ? text.slice(first.text.length) : text
}

/** Read one anchored event. Direct messages retain the original text for source view and copying. */
export async function readMessage(events, owner, item, signal) {
  const address = owner.parent ? { kind: 'subagent', ...owner.address } : { kind: 'session', sessionId: owner.id }
  signal.throwIfAborted()
  const result = await events({ address, throughSeq: item.seq, maxMessages: 1 }, signal)
  signal.throwIfAborted()
  if (!result.ok) throw result.error
  const event = result.value.records.at(-1)?.event
  if (event?.seq !== item.seq || event.time !== item.time) throw new Error('Event no longer available')
  let text
  if (item.kind === 'dispatch') {
    text = taskArgs(event)?.prompt
  } else {
    const source = receiptSource(event)
    if (source?.peer !== item.from || source.kind !== item.kind) throw new Error('Message changed')
    const content = item.kind === 'result' ? resultBlocks(event.data.content) : event.data.content
    text = content.filter(block => block.type === 'text').map(block => block.text).join('')
  }
  if (typeof text !== 'string') throw new Error('Content unavailable')
  if (item.kind !== 'direct') return { text }
  const payload = directBody(event.data, text)
  return { text, messageId: event.data.id, payload, displayText: payload }
}

/** A delegation is stored at the sender, a reply at its recipient. Both link to the child. */
export function messageRoute({ lanes, index }, item) {
  const from = lanes[index.get(item.from)], to = lanes[index.get(item.to)]
  const owner = item.kind === 'dispatch' ? from : to
  const child = item.kind === 'direct' ? null : item.kind === 'dispatch' ? to : from
  return { from, to, owner, child }
}

const graphemes = new Intl.Segmenter()

/** A collapsed reader title keeps both ends of a long display name. */
export function compactLabel(label, keep = 9) {
  if (label.length <= keep * 2) return label
  const parts = graphemes.segment(label)
  let start = 0, end = label.length
  for (let i = 0; i < keep && start < end; i++) {
    start += parts.containing(start).segment.length
    end = parts.containing(end - 1).index
  }
  return start < end ? label.slice(0, start) + '…' + label.slice(end) : label
}

/** Keep the end of a long name visible, including identifiers shared prefixes would hide. */
export function laneLabel(label, width, clamp, measure) {
  if (width <= 0 || !label) return label
  const lines = Number.isInteger(clamp) && clamp >= 2 ? clamp : 2
  const parts = graphemes.segment(label)
  let first = '', rowText = '', count = 1
  for (const { segment } of parts) {
    if (rowText && measure(rowText + segment) > width) {
      if (count === 1) first = rowText
      if (count === lines) {
        const tail = []
        let end = label.length, row = ''
        for (let n = 0; n < lines - 1; n++) {
          const prefix = n === lines - 2 ? '…' : ''
          while (end > 0) {
            const { segment: last, index } = parts.containing(end - 1)
            if (measure(prefix + last + row) > width) break
            row = last + row
            end = index
          }
          tail.unshift(prefix + row)
          row = ''
        }
          // Skip the remnant of a cut word when the final phrase still identifies the lane.
          if (/[a-z]/i.test(label[end - 1] ?? '')) {
            tail[0] = tail[0].replace(/^…[a-z]+\s+(?=\S)/i, '…')
          }
          return [first, ...tail].join('\n')
      }
      count++
      rowText = ''
    }
    rowText += segment
  }
  // Let the browser balance whole words when the complete name fits.
  return label
}

/** Keep one column per participant in family order. A focus includes both directions. */
export function swimlanes(nodes, items, focus, kind) {
  const counts = { all: 0, dispatch: 0, direct: 0, result: 0 }
  const participants = new Set()
  const rows = []
  for (const item of items) {
    if (focus && item.from !== focus && item.to !== focus) continue
    counts.all++
    counts[item.kind]++
    if (kind !== 'all' && item.kind !== kind) continue
    participants.add(item.from)
    participants.add(item.to)
    rows.push(item)
  }
  const lanes = [...nodes.values()].filter(node => (!focus && kind === 'all') || participants.has(node.id))
  const index = new Map(lanes.map((node, i) => [node.id, i]))
  return { counts, lanes, index, rows }
}
