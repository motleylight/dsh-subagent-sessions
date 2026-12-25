import assert from 'node:assert/strict'
import test from 'node:test'
import { possibleCalls, targetKey } from '../src/location.js'
import { family, readMessage } from '../src/model.js'

const signal = new AbortController().signal
const text = text => ({ type: 'text', text })
const image = { type: 'image' }
const header = 'Agent review/writer sent a message: '
const relay = { kind: 'agent-message', form: 'relay', senderSessionId: 'sender' }
const members = family({
  summaries: {},
  children: new Map([
    ['root', [{ id: 'r', name: 'review' }, { id: 'a', name: 'main' }, { id: 'legacy' }]],
    ['r', [{ id: 'sender', name: 'writer' }, { id: 'b', name: 'main' }]],
    ['legacy', [{ id: 'c', name: 'main' }]],
  ]),
}, 'root', key => key)

async function receive(content, destination = 'root', source = relay) {
  const to = members.get(destination)
  const item = { kind: 'direct', seq: 8, time: 100, from: 'sender', to: destination }
  const event = {
    type: 'user/message', surfaceOp: 'append', seq: item.seq, time: item.time,
    data: { id: 'inbox-id', source, content },
  }
  const events = async () => ({ ok: true, value: { records: [{ event }] } })
  const receipt = await readMessage(events, to, item, signal)
  return { item, to, receipt }
}

function sent(query, peer, message, ids = [undefined]) {
  const nodes = new Map()
  const argsRaw = JSON.stringify({ agent: peer, message })
  query.item.sends = ids.map((messageId, seq) => {
    const root = { kind: 'tool-result', call: { name: 'send_message', argsRaw }, isError: false }
    if (messageId) root.meta = { messageId }
    nodes.set('call-' + seq, { kind: 'tool-call', anchorSeq: seq, data: { root } })
    return { kind: 'send', seq, time: 90, size: message.length, peer }
  })
  return targetKey({ nodes, order: [...nodes.keys()] }, query.item.from, query, possibleCalls(query))
}

test('direct messages retain all source text and locate the sender across interleaved images and text', async () => {
  const query = await receive([text(header), image, text('  报告\n'), image, text('正文 🌱 '), image])
  const body = '  报告\n正文 🌱 '
  assert.equal(query.receipt.text, header + body)
  assert.equal(query.receipt.displayText, body)
  assert.equal(query.receipt.payload, body)
  assert.equal(sent(query, 'lead', body), 'call-0')
  assert.equal(sent(query, 'main', body), undefined)
  assert.equal(sent(query, 'lead', '  报告\n修订 🌱 '), undefined)
})

test('legacy session IDs, nested paths and same-named children use the recipient address', async () => {
  const legacy = await receive([text('Agent sender sent a message: '), text('ok')], 'b')
  assert.equal(sent(legacy, 'review/main', 'ok'), 'call-0')
  assert.equal(sent(legacy, 'main', 'ok'), undefined)
  assert.equal(sent(legacy, 'b', 'ok'), 'call-0')
  const unnamed = await receive([text('ok')], 'c')
  assert.equal(sent(unnamed, 'main', 'ok'), undefined)
  assert.equal(sent(unnamed, 'c', 'ok'), 'call-0')
  const sibling = await receive([text('ok')], 'a')
  assert.equal(sent(sibling, 'main', 'ok'), 'call-0')
})

test('only a separate agent-message header is hidden and a header alone never becomes a send payload for images', async () => {
  const team = { kind: 'team-message', senderId: 'sender' }
  for (const [blocks, source, body] of [
    [[text(header), text(header), text('ok')], relay, header + 'ok'],
    [[text(header), text('ok')], team, header + 'ok'],
    [[text(header + 'ok'), text('!')], relay, header + 'ok!'],
    [[text('one'), text('two')], relay, 'onetwo'],
    [[text(header), image], relay, ''],
  ]) {
    const { receipt } = await receive(blocks, 'root', source)
    assert.equal(receipt.displayText, body)
    assert.equal(receipt.payload, body)
  }
})

test('identical sends need a matching receipt ID even when the matching call comes after two legacy calls', async () => {
  const query = await receive([text(header), text('o'), text('k')])
  assert.equal(sent(query, 'lead', 'ok', [undefined, undefined]), undefined)
  assert.equal(sent(query, 'lead', 'ok', ['different-id']), undefined)
  assert.equal(sent(query, 'lead', 'ok', [undefined, undefined, 'inbox-id']), 'call-2')
})
