import { test } from 'node:test'
import assert from 'node:assert/strict'
import { screenAt, screenStop } from '../../src/components/journey/chapters/screenPosition.ts'

test('the pinned app tour visits the same four screens in both scroll directions', () => {
  for (const direction of [1,-1]) {
    let previous
    const order = []
    for (let step = -20; step <= 120; step++) {
      const p = direction === 1 ? step / 100 : 1 - step / 100
      const screen = screenAt(p, previous)
      if (screen !== previous) order.push(screen)
      previous = screen
    }
    assert.deepEqual(order, direction === 1 ? [0,1,2,3] : [3,2,1,0])
  }
})

test('a tab seeks into its own stable interval, including the first and last', () => {
  for (const target of [0,1,2,3]) {
    for (const from of [0,1,2,3]) {
      const stop = screenStop(target)
      assert.equal(screenAt(stop, from), target)
      assert.equal(screenAt(stop + .09, target), target)
      assert.equal(screenAt(stop - .09, target), target)
    }
  }
})

test('minor trackpad reversals do not flip the active screen at a boundary', () => {
  for (const boundary of [.25,.5,.75]) {
    const right = boundary * 4
    for (const previous of [right - 1, right]) {
      for (const delta of [-.01,.008,-.003,.02,-.02]) {
        assert.equal(screenAt(boundary + delta, previous), previous)
      }
    }
  }
})
