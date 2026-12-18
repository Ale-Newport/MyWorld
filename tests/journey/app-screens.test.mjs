import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nearestTurn, phoneFrame, phonePath, phonePose } from '../../src/components/project-visuals/phoneOrbit.ts'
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

test('each tab brings its own phone to the front, including a wrap and an interrupted turn', () => {
  assert.equal(nearestTurn(0, 3), -1)
  assert.equal(nearestTurn(3, 0), 4)
  const devices = [0, 1, 2, 3]
  for (const from of [-2.73, -.29, 0, .35, 1.89, 3, 4.4]) {
    for (const selected of devices) {
      const to = nearestTurn(from, selected)
      assert.ok(Math.abs(to - from) <= 2)
      assert.deepEqual(devices.filter(i => phoneFrame(i, to).zIndex === 2), [selected])
      for (const i of devices) {
        const frames = phonePath(i, from, to)
        assert.deepEqual(frames[0], phoneFrame(i, from))
        assert.equal(frames.at(-1).zIndex, phoneFrame(i, selected).zIndex)
        assert.ok(frames.length <= 33)
      }
    }
  }
})

test('the two front phones separate before their depth order changes', () => {
  const halfWidth = pose => {
    const angle = Math.abs(pose.tilt) * Math.PI / 180
    return 50 * pose.scale * (Math.cos(angle) + 1304 / 600 * Math.sin(angle))
  }
  for (let step = 0; step <= 100; step++) {
    const turn = .46 + step * .0008
    const a = phonePose(0, turn), b = phonePose(1, turn)
    assert.ok(a.x + halfWidth(a) < b.x - halfWidth(b))
  }
})
