import assert from 'node:assert/strict'
import test from 'node:test'
import { remember, safeMarkdown } from '../src/reading.js'
import { laneLabel } from '../src/model.js'

test('image markup stays literal without changing inline, fenced, indented or escaped text', () => {
  const literal = [
    "`!['a']` and `vec![1, 2, 3]` and ``a ` ![x](https://example.invalid)``",
    "```rust\nlet a = vec![1, 2]; // ![a](b)\n```",
    '> ~~~\n> ![example](url)\n> ~~~',
    '    ![example](url)',
    '\\![escaped](url) and ![not an image]',
    '| x | y |\n| - | - |\n| `![a](b)` | `vec![x]` |',
  ].join('\n\n')
  const prose = '🌿 ![a](url) and ![photo][p]\n\n[p]: https://example.invalid'
  const escaped = '🌿 \\!\\[a](url) and \\!\\[photo][p]\n\n[p]: https://example.invalid'
  assert.equal(safeMarkdown(literal), literal)
  assert.equal(safeMarkdown(prose + '\n\n' + literal), escaped + '\n\n' + literal)
  assert.equal(safeMarkdown('ordinary text'), 'ordinary text')
})

test('only the twelve most recently viewed bodies survive a cache miss', () => {
  const cache = new Map()
  const items = Array.from({ length: 13 }, (_, seq) => ({ seq }))
  for (const item of items.slice(0, 12)) remember(cache, item, { text: String(item.seq) })
  const first = cache.get(items[0])
  remember(cache, items[0], first)
  remember(cache, items[12], { text: '12' })
  assert.equal(cache.get(items[0]), first)
  assert.equal(cache.has(items[1]), false)
  assert.equal(cache.size, 12)
})

test('a browser without a numeric line clamp measures only two rows', () => {
  let calls = 0
  const label = laneLabel('Agent'.repeat(2000), 10, Number('none'), text => { calls++; return text.length })
  assert.equal(label.split('\n').length, 2)
  assert.ok(calls < 40)
})
