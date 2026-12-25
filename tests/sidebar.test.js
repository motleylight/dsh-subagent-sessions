import assert from 'node:assert/strict'
import test from 'node:test'
import { familySelector, foldPreferences, followRow, statusSelector, treeOf } from '../src/sidebar-state.js'

function sessions(current) {
  const row = (id, parentId) => ({
    id, title: id, parentId, origin: parentId ? 'subagent' : 'main',
    retainedBy: { mainView: id === current },
  })
  const catalog = id => ({
    state: 'ready', values: { subagentCatalog: [{ id, label: id, mode: 'continuable' }] },
  })
  return {
    byId: {
      a: row('a'), b: row('b', 'a'), c: row('c', 'b'),
      x: row('x'), y: row('y', 'x'),
    },
    projectionsBySession: { a: catalog('b'), b: catalog('c'), x: catalog('y') },
  }
}

test('unrelated activity and metadata changes reuse the family slice', () => {
  const select = familySelector('a')
  const list = sessions('x')
  const first = select(list)
  assert.equal(treeOf(list), treeOf(list))
  assert.deepEqual([...first.ids], ['a', 'b', 'c'])
  assert.deepEqual(Object.keys(first.summaries), ['a', 'b', 'c'])
  assert.equal(first.current, undefined)
  const changed = sessions('y')
  changed.byId.x.running = true
  changed.byId.a.updatedAt = 42
  changed.projectionsBySession.x.values.subagentCatalog[0].mode = 'one-shot'
  assert.equal(select(changed), first)
  const active = select(sessions('c'))
  assert.notEqual(active, first)
  assert.deepEqual([...active.path], ['a', 'b', 'c'])
  assert.equal(active.current, 'c')
  assert.equal(select(sessions('c')), active)
})

test('nested labels, modes, running state and removal invalidate the slice', () => {
  const select = familySelector('a', true)
  const first = select(sessions())
  const changed = sessions()
  changed.byId.c.running = true
  const running = select(changed)
  assert.notEqual(running, first)
  const renamed = structuredClone(changed)
  renamed.projectionsBySession.b.values.subagentCatalog[0].label = 'renamed'
  const next = select(renamed)
  assert.equal(next.children.get('b')[0].label, 'renamed')
  const readOnly = structuredClone(renamed)
  readOnly.projectionsBySession.b.values.subagentCatalog[0].mode = 'one-shot'
  assert.equal(select(readOnly).children.get('b')[0].mode, 'one-shot')
  const detached = sessions()
  detached.projectionsBySession.a.values.subagentCatalog = []
  assert.equal(select(detached), null)
  delete detached.byId.a
  const dialog = familySelector('a')({ ...detached })
  assert.deepEqual([...dialog.ids], ['a'])
  assert.equal(dialog.summaries.a, undefined)
})

test('a cold child gains its catalog mode when the projection arrives', () => {
  const select = familySelector('a')
  const cold = sessions()
  delete cold.projectionsBySession.b
  assert.equal(select(cold).children.get('b')[0].mode, 'unknown')
  assert.equal(select(sessions()).children.get('b')[0].mode, 'continuable')
})

test('only the visible family status fields invalidate the status map', () => {
  const select = statusSelector(familySelector('a')(sessions()).ids)
  const first = select(new Map([['b', { running: true }]]))
  const unrelated = new Map([['x', { running: true }], ['b', { running: true, timestamp: 5 }]])
  assert.equal(select(unrelated), first)
  assert.equal(first.has('x'), false)
  let previous = first
  let status = {}
  for (const delta of [
    { running: true }, { pendingInteraction: { kind: 'approval' } },
    { pendingInteraction: { kind: 'question' } }, { completionUnread: true }, { completionFailed: true },
  ]) {
    status = { ...status, ...delta }
    const update = new Map([...unrelated, ['c', status]])
    const next = select(update)
    assert.notEqual(next, previous)
    assert.equal(select(structuredClone(update)), next)
    previous = next
  }
  assert.equal(select(unrelated).has('c'), false)
  const hidden = statusSelector([])
  assert.equal(hidden(unrelated), hidden(new Map()))
})

test('root and nested choices survive a restart and storage failures preserve local changes', t => {
  const values = new Map()
  const storage = () => ({ getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) })
  const folds = foldPreferences(storage)
  assert.equal(folds.get('a'), undefined)
  folds.set('a', true)
  folds.set('b', false)
  const restored = foldPreferences(storage)
  assert.equal(restored.get('a'), true)
  assert.equal(restored.get('b'), false)
  const warning = t.mock.method(console, 'warn', () => {})
  const blocked = foldPreferences(() => { throw new Error('denied') })
  assert.equal(blocked.get('a'), undefined)
  blocked.set('a', true)
  assert.equal(blocked.get('a'), true)
  assert.equal(warning.mock.callCount(), 2)
})

test('each list observes displaced hosts once and disconnects with its last row', t => {
  const observers = []
  const original = globalThis.MutationObserver
  t.after(() => {
    if (original) globalThis.MutationObserver = original
    else delete globalThis.MutationObserver
  })
  globalThis.MutationObserver = class {
    constructor(callback) { this.notify = callback }
    observe(container, options) {
      assert.deepEqual(options, { childList: true })
      this.container = container
      observers.push(this)
    }
    disconnect = t.mock.fn()
  }
  const row = parentElement => ({
    parentElement, after: t.mock.fn(function (node) { this.nextSibling = node }),
  })
  const list = {}
  const a = row(list)
  const b = row(list)
  const other = row({})
  const host = { remove: t.mock.fn() }
  const detachA = followRow(list, a, host)
  const detachB = followRow(list, b, { remove: t.mock.fn() })
  const detachOther = followRow(other.parentElement, other, { remove: t.mock.fn() })
  assert.equal(observers.length, 2)
  assert.equal(observers[0].container, list)
  assert.equal(a.nextSibling, host)
  a.nextSibling = null
  b.nextSibling = null
  const records = [{ previousSibling: a, addedNodes: [b] }]
  observers[0].notify(records)
  observers[0].notify(records)
  assert.equal(a.after.mock.callCount(), 2)
  assert.equal(b.after.mock.callCount(), 2)
  assert.equal(other.after.mock.callCount(), 1)
  detachA()
  detachA()
  assert.equal(host.remove.mock.callCount(), 1)
  assert.equal(observers[0].disconnect.mock.callCount(), 0)
  detachB()
  assert.equal(observers[0].disconnect.mock.callCount(), 1)
  detachOther()
  assert.equal(observers[1].disconnect.mock.callCount(), 1)
})
