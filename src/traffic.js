/** Shared by the host index and the client preview reader. */
export const indexKey = 'localSubagentTraffic'

/**
 * DSH rc.4 settlement content starts with a summary and a separate header.
 * Only the header followed by actual text carries a reply. A missing or omitted
 * reply may still include diagnostic text, so counting blocks is insufficient.
 */
export function resultBlocks(content) {
  if (content[1]?.type !== 'text' || content[1].text !== 'Its closing message:') return []
  return content.slice(2)
}

/** Identify committed receipts, including the older coordinator and team formats. */
export function receiptSource(event) {
  if (event.type !== 'user/message' || event.surfaceOp !== 'append') return
  const source = event.data.source
  const team = source?.kind === 'team-message'
  const notice = source?.kind === 'subagent-settled'
  if (!notice && !team && !['agent-message', 'coordinator', 'subagent-report'].includes(source?.kind)) return
  if (notice && !resultBlocks(event.data.content).some(b => b.type === 'text' && b.text.trim())) return
  const peer = team ? source.senderId : source.senderSessionId
  if (typeof peer !== 'string' || !peer) return
  return { peer, kind: notice ? 'result' : 'direct', ...(team ? { team: true } : {}) }
}

/** Only a successful, matched activation can turn a request into a delegation. */
export function taskArgs(event) {
  if (event.type !== 'tool/call' || event.data.name !== 'subagent') return
  const args = toolArgs(event.data.arguments)
  if (typeof args?.prompt === 'string' && (args.name === undefined || typeof args.name === 'string')) return args
}

function toolArgs(raw) {
  try {
    return JSON.parse(raw)
  } catch (error) {
    if (error instanceof SyntaxError) return
    throw error
  }
}

/** Resolve the recipient argument in current and older Desktop tool calls. */
export function sendArgs(raw) {
  const args = toolArgs(raw)
  const peer = args?.agent_id ?? args?.agent
  if (typeof peer === 'string' && peer && typeof args.message === 'string') return { peer, message: args.message }
}
