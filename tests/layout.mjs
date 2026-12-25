import assert from 'node:assert/strict'

/** Compare the idle title with the native 16px icon slot and the first subagent. */
export async function checkSidebar(root, child) {
  const positions = await root.evaluate(row => {
    const slot = row.firstElementChild
    const fold = row.querySelector('.dst-fold')
    const start = fold.getBoundingClientRect().left
    const title = slot.nextElementSibling
    return {
      emptyWidth: slot.getBoundingClientRect().width,
      offset: title.getBoundingClientRect().left - start - parseFloat(getComputedStyle(title).marginLeft),
      label: title.getBoundingClientRect().left,
    }
  })
  assert.equal(positions.emptyWidth, 0)
  assert.equal(positions.offset, 16)
  const indent = await child.locator('.dst-label').evaluate(el => el.getBoundingClientRect().left) - positions.label
  assert.ok(indent >= 16 && indent <= 18)
  assert.equal(await child.locator('.dst-dot:empty').count(), 0)
}

/** Check a pin at both ends of a non-blue route and the short filtered table. */
export async function checkLanes(page) {
  const map = page.locator('.dst-map')
  const filter = map.locator('.dst-filters > button')
  for (const kind of ['dispatch', 'result']) {
    if (kind === 'result') await filter.last().click()
    await map.locator('.dst-lane-title button').first().click()
    await map.locator('.dst-event.' + kind + ' button').first().click()
    await map.locator('.dst-crossing').waitFor()
    const metrics = await map.evaluate(async el => {
      const get = selector => el.querySelector(selector)
      const rect = selector => get(selector).getBoundingClientRect()
      const titles = [...el.querySelectorAll('.dst-lane-title button')]
      await Promise.all(titles.flatMap(t => t.getAnimations()).map(a => a.finished))
      const boxes = titles.map(t => t.getBoundingClientRect())
      const row = rect('.dst-event[data-selected]')
      const band = rect('.dst-selection')
      const mask = rect('.dst-crossing')
      const track = rect('.dst-tracks')
      return {
        gaps: [boxes[0].left - rect('.dst-axis').right, ...boxes.slice(1).map((b, i) => b.left - boxes[i].right),
          rect('.dst-lane-head').right - boxes.at(-1).right],
        colors: [...el.querySelectorAll('.dst-lane-title[data-lit] button')].map(t => getComputedStyle(t).backgroundColor),
        stripe: getComputedStyle(titles[0], '::before').content,
        end: track.bottom - rect('.dst-event:last-child').bottom,
        rowHeight: row.height,
        bandOffsets: [row.left - band.left, row.right - band.right, row.top - band.top, mask.top - band.top,
          mask.height - band.height, mask.left - rect('.dst-tracks [data-pinned]').left],
      }
    })
    assert.ok(metrics.gaps.every(gap => Math.abs(gap - 8) < 1))
    assert.equal(metrics.colors.length, 2)
    assert.equal(metrics.colors[0], metrics.colors[1])
    assert.equal(metrics.stripe, 'none')
    assert.ok(metrics.bandOffsets.every(d => Math.abs(d) < 1))
    assert.ok(metrics.rowHeight >= 40)
    assert.ok(Math.abs(metrics.end) < 1)
  }
  await filter.first().click()
}

/** Inspect the native nested scrolling context and the width after clearing the marker. */
export async function checkLocation(page) {
  const node = page.locator('[data-dst-located]').first()
  await node.waitFor()
  const key = await node.getAttribute('data-chat-node-key')
  const metrics = await node.evaluate(row => {
    const frame = row.closest('[data-step-process-body]')
    const r = row.getBoundingClientRect(), f = frame.getBoundingClientRect()
    const style = getComputedStyle(row)
    return {
      delta: r.top + r.height / 2 - f.top - f.height / 2,
      overflow: frame.scrollWidth - frame.clientWidth,
      radius: style.borderRadius,
      width: r.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      start: r.left + parseFloat(style.paddingLeft),
    }
  })
  assert.equal(metrics.radius, '10px')
  assert.ok(Math.abs(metrics.delta) < 2)
  assert.equal(metrics.overflow, 0)
  await page.keyboard.press('Shift')
  await node.waitFor({ state: 'detached' })
  const current = await page.evaluate(id => {
    const el = document.querySelector('[data-slot="main.conversation"] [data-chat-node-key="' + CSS.escape(id) + '"]')
    const r = el.getBoundingClientRect()
    return { start: r.left, width: r.width }
  }, key)
  assert.equal(metrics.start, current.start)
  assert.equal(metrics.width, current.width)
}
