import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('Discover can load the same plugin icon from the Git and HTTPS indexes', () => {
  const index = JSON.parse(readFileSync(new URL('../docs/index.json', import.meta.url), 'utf8'))
  for (const { icon } of index.plugins) {
    if (!icon) continue
    // DSH cannot resolve a relative icon path against a Git remote.
    assert.match(icon, /^(https:\/\/|data:image\/)/)
  }
})
