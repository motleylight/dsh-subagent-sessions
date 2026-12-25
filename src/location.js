import { sendArgs } from './traffic.js'

/** Sender call candidates are navigation hints, never evidence that a message arrived. */
export function possibleCalls({ item, to, receipt }) {
  if (!receipt?.payload) return []
  return (item.sends ?? []).filter(row => row.time <= item.time && row.size === receipt.payload.length
    && (row.peer === to.id || row.peer === to.name))
}

/** Resolve DSH's own node key. Reject duplicate historical sends when no cross-session ID identifies one. */
export function targetKey(chat, dest, request, candidates) {
  const { item, receipt } = request
  const receiving = dest === item.to
  const possible = new Map(candidates.map(c => [c.seq, c]))
  let found, matches = 0
  for (const key of chat.order) {
    const node = chat.nodes.get(key)
    if (!node) continue
    if (receiving) {
      if (node.anchorSeq === item.seq && node.id === receipt.messageId && node.data.time === item.time) return key
      continue
    }
    if (node.kind !== 'tool-call') continue
    const hint = possible.get(node.anchorSeq)
    const tool = node.data.root
    if (!hint || tool.kind !== 'tool-result' || tool.isError || tool.call?.name !== 'send_message') continue
    const args = sendArgs(tool.call.argsRaw)
    if (args?.peer !== hint.peer || args.message !== receipt.payload) continue
    if (tool.meta?.messageId && receipt.messageId) {
      if (tool.meta.messageId === receipt.messageId) return key
      continue
    }
    // A later exact receipt ID can still disambiguate repeated historical text.
    matches++
    found = key
  }
  if (matches === 1) return found
}

// Desktop rc.4 gives each native chat node an anchor and supports browser-find reveal on folded ancestors.
async function reveal(key, current) {
  const selector = '[data-slot="main.conversation"] [data-chat-node-key="' + CSS.escape(key) + '"]'
  const find = () => [...document.querySelectorAll(selector)].find(el => !el.closest('[hidden=""],[hidden="hidden"]'))
  let row
  for (let i = 0; i < 36 && current(); i++) {
    await new Promise(requestAnimationFrame)
    row = find()
    if (row) break
  }
  if (!row || !current()) return false
  row.dispatchEvent(new Event('beforematch', { bubbles: true }))
  let expanded = false
  for (let i = 0; i < 36; i++) {
    await new Promise(requestAnimationFrame)
    if (!current()) return false
    row = find()
    if (!row || row.closest('[hidden]') || !row.offsetHeight) continue
    if (!expanded) {
      row.querySelector('[data-disclosure-row][data-expandable="true"][aria-expanded="false"]')?.click()
      expanded = true
    }
    if (i < 2) continue
    center(row)
    await new Promise(resolve => setTimeout(resolve, 260))
    if (!current() || !row.isConnected) return false
    return row
  }
  return false
}

function center(row) {
  row.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
}

/** A single, cancellable reveal after normal main-window navigation. */
export function createLocator(ctx, t) {
  let active
  let marker
  function cancel() {
    active?.abort()
    marker?.abort()
    marker = undefined
  }
  function highlight(row) {
    marker = new AbortController()
    const { signal } = marker
    row.setAttribute('data-dst-located', '')
    signal.addEventListener('abort', () => row.removeAttribute('data-dst-located'), { once: true })
    center(row)
    const clear = () => cancel()
    for (const type of ['pointerdown', 'keydown']) {
      document.addEventListener(type, clear, { signal, capture: true, passive: true })
    }
  }
  ctx.effect(() => cancel, 'agent map location')
  async function locate(id, request) {
    cancel()
    const controller = new AbortController()
    active = controller
    const { signal } = controller
    const current = () => !signal.aborted && !!ctx.sessions.list.getSnapshot().byId[id]?.retainedBy.mainView
    const missed = () => { if (current()) ctx.contextMenus.notify(t('missed'), false) }
    try {
      for (const type of ['pointerdown', 'wheel', 'keydown']) {
        document.addEventListener(type, cancel, { signal, capture: true, passive: true })
      }
      const sender = id === request.item.from
      const candidates = sender ? possibleCalls(request) : []
      if (sender && !candidates.length) return missed()
      const binding = ctx.sessions.binding(id)
      if (!binding) return missed()
      const source = ctx.uiConversation.binding(binding).target('chat')
      const { session } = binding
      const until = performance.now() + 10000
      while (current() && (session.getSnapshot().openState !== 'open' || !source.getSnapshot())) {
        if (session.getSnapshot().openState === 'error' || performance.now() > until) return missed()
        await new Promise(resolve => setTimeout(resolve, 60))
      }
      if (!current()) return
      if (session.getSnapshot().hasMore) {
        const seq = sender ? candidates[0].seq : request.item.seq
        await session.loadThrough(seq)
      }
      if (!current()) return
      await new Promise(requestAnimationFrame)
      const chat = source.getSnapshot()
      const key = chat && targetKey(chat, id, request, candidates)
      const row = key && await reveal(key, current)
      if (row && current()) highlight(row)
      else missed()
    } catch (error) {
      if (current()) console.warn('Agent map location unavailable', error?.code ?? error?.name)
      missed()
    } finally {
      controller.abort()
      if (active === controller) active = undefined
    }
  }
  return { cancel, locate }
}
