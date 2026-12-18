import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toolboxFit } from '../../src/components/journey/chapters/toolboxFit.ts'
import site from '../../content/published/site.json' with { type: 'json' }

const groups = Object.values(Object.groupBy(site.techNodes, node => node.group)).map(nodes => nodes.length)

function check(width, height, counts, caption = 0) {
  const { tile, columns, packed, gap, rail } = toolboxFit(width, height, counts, caption)
  const lines = packed ? [counts.reduce((sum, n) => sum + n, 0)] : counts
  const rows = lines.reduce((sum, n) => sum + Math.ceil(n / columns), 0)
  const usedWidth = columns * tile + (columns - 1) * gap + (packed ? 0 : rail + gap)
  const usedHeight = rows * (tile + caption) + (rows - 1) * gap + (packed ? 0 : counts.length * gap)
  assert.ok(usedWidth <= width && usedHeight <= height, `${usedWidth}×${usedHeight} in ${width}×${height}`)
  return { tile, packed }
}

test('all tiles fit between the heading and navigation in both orientations', () => {
  // Board sizes after accounting for the title, margins and both HUD rows.
  for (const [w, h] of [[272,304], [327,439], [342,550], [372,180], [530,250], [728,827], [870,647]]) {
    assert.ok(check(w, h, groups).tile >= 24)
  }
  assert.equal(check(327, 439, groups).packed, true)
  assert.equal(check(728, 827, groups).packed, false)
  check(1380, 812, groups, 32)
})

test('a changing tool count or a small viewport change cannot push out the final row', () => {
  for (let w = 258; w < 1120; w += 23) {
    for (let h = 170; h < 1150; h += 17) {
      check(w, h, groups)
      check(w, h, [8, 13, 5, 12, 1, 5])
    }
  }
})
