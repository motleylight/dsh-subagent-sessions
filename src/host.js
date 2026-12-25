/** Register a compact, text-free index with the desktop session projection service. */
import * as z from 'zod/mini'
import { indexKey, receiptSource, sendArgs, taskArgs } from './traffic.js'

export const inject = ['sessionProjections']
const position = { seq: z.int(), time: z.int() }
const rows = z.array(z.strictObject({
  ...position, peer: z.string(), kind: z.enum(['dispatch','direct','result','send']), size: z.optional(z.int()),
  team: z.optional(z.literal(true)), initial: z.optional(z.literal(true)),
}))
const call = z.strictObject({
  ...position, id: z.string(), name: z.optional(z.string()), turn: z.int(), step: z.int(),
})
const stateSchema = z.strictObject({
  cut: z.int(), parent: z.nullable(z.string()), ready: z.boolean(), hasInput: z.boolean(),
  calls: z.array(call), children: z.array(z.strictObject({ name: z.optional(z.string()), id: z.string() })), rows,
})

function clearStep(state) {
  return state.calls.length || state.children.length ? { ...state, calls: [], children: [] } : state
}

/** Older Desktop builds returned the exact child ID in a successful subagent tool receipt. */
function activatedChild(children, request, { message, meta }) {
  if (message.isError !== false) return
  if (meta?.kind === 'activation') {
    if (!meta.name || (request.name !== undefined && request.name !== meta.name)) return
    return children.find(child => child.name === meta.name)
  }
  if (meta !== undefined || message.source?.kind !== 'tool' || message.source.callId !== request.id) return
  const blocks = message.content
  if (blocks.length !== 1 || blocks[0].type !== 'text') return
  return children.find(child => !child.name && blocks[0].text === 'started subagent ' + child.id)
}

function advance(state, event) {
  if (event.seq < state.cut) return state
  if (!state.ready) return event.type === 'subagent/descriptor' ? { ...state, ready: true } : state
  const { type, data, seq, time } = event
  switch (type) {
    case 'user/message': {
      const source = receiptSource(event)
      if (!source) {
        if (state.parent && !state.hasInput && event.surfaceOp === 'append' && data.source?.kind === 'user') {
          return { ...state, hasInput: true }
        }
        return state
      }
      const initial = !state.hasInput && source.peer === state.parent && source.kind === 'direct' && !source.team
      const row = { ...source, seq, time, ...(initial ? { initial: true } : {}) }
      return { ...state, hasInput: true, rows: [...state.rows, row] }
    }
    case 'tool/call': {
      if (data.name === 'send_message') {
        const args = sendArgs(data.arguments)
        if (!args) return state
        const row = { kind: 'send', seq, time, peer: args.peer, size: args.message.length }
        return { ...state, rows: [...state.rows, row] }
      }
      const args = taskArgs(event)
      if (!args) return state
      const pending = { id: data.callId, turn: data.turn, step: data.step, seq, time }
      if (args.name !== undefined) pending.name = args.name
      return { ...state, calls: [...state.calls, pending] }
    }
    case 'subagent/catalog': {
      if (!state.calls.length || data.mode === 'external') return state
      const child = data.name ? { name: data.name, id: data.childId } : { id: data.childId }
      return { ...state, children: [...state.children, child] }
    }
    case 'tool/result': {
      if (!state.calls.length) return state
      const request = state.calls.find(c => c.id === data.message.toolCallId && c.turn === data.turn && c.step === data.step)
      if (!request) return state
      const next = state.calls.length === 1 ? clearStep(state)
        : { ...state, calls: state.calls.filter(c => c !== request) }
      const child = activatedChild(state.children, request, data)
      if (!child) return next
      const row = { kind: 'dispatch', peer: child.id, seq: request.seq, time: request.time }
      return { ...next, rows: [...state.rows, row], children: next.children.filter(c => c !== child) }
    }
    case 'step/start':
    case 'step/end':
    case 'turn/end':
      return clearStep(state)
    default:
      return state
  }
}

/** Registration and checkpoint recovery are owned by the DSH plugin lifetime. */
export async function apply(ctx) {
  await ctx.sessionProjections.register({
    key: indexKey, stateVersion: 4, stateSchema,
    init: (header, cut) => ({
      cut, parent: header.origin === 'subagent' ? header.parentSession ?? null : null,
      ready: header.origin !== 'subagent', hasInput: false, calls: [], children: [], rows: [],
    }),
    apply: advance,
    wire: { summary: false, viewSchema: z.nullable(rows), view: state => state.ready ? state.rows : null },
  })
}
