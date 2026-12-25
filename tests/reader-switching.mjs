import assert from 'node:assert/strict'

/** Check a real map with at least three text arrows and no open reader. */
export async function checkReaderSwitching(page) {
  const rows = page.locator('.dst-event-row')
  const reader = page.locator('.dst-reader')
  const total = Math.min(await rows.count(), 10)
  const nav = reader.locator('.dst-nav button')
  const requests = []
  const count = request => {
    if (new URL(request.url()).pathname.endsWith('/session/events')) requests.push(request)
  }
  assert.ok(total >= 3)
  assert.equal(await reader.count(), 0)
  async function check(index) {
    await reader.locator('.dst-copy').waitFor()
    assert.equal(await reader.count(), 1)
    assert.equal(await reader.locator('.dst-route').count(), 1)
    assert.equal(await reader.locator('.dst-doc').count(), 1)
    assert.equal(await rows.nth(index).getAttribute('aria-expanded'), 'true')
    const route = await reader.locator('.dst-doc').getAttribute('aria-label')
    const labels = await reader.locator('.dst-route b').allTextContents()
    assert.equal(labels.length, 2)
    assert.equal(labels.join(' → '), route)
    assert.ok((await rows.nth(index).getAttribute('aria-label')).includes(route))
    assert.equal(await reader.locator('.dst-doc > div:visible').count(), 1)
  }
  page.on('request', count)
  try {
    for (const i of [0, 1, 0]) {
      await rows.nth(i).click()
      await check(i)
    }
    assert.equal(requests.length, 2, 'A → B → A must read only two bodies')
    for (let i = 1; i < total; i++) {
      await rows.nth(i).click()
      await check(i)
    }
    for (const direction of [-1, 1]) {
      const step = nav.nth(direction < 0 ? 0 : 1)
      await step.focus()
      for (let i = 1; i < total; i++) {
        await page.keyboard.press('Enter')
        await check(direction < 0 ? total - 1 - i : i)
        assert.ok(await step.evaluate(el => document.activeElement === el), 'paging must keep keyboard focus')
      }
    }
    assert.equal(requests.length, total)
    await reader.locator('.dst-dismiss').click()
    assert.equal(await reader.count(), 0)
    return { arrows: total, reads: requests.length, keyboardSteps: 2 * (total - 1) }
  } finally {
    page.off('request', count)
  }
}
