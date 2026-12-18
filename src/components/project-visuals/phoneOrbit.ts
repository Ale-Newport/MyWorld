/** One turn is four screens. Retarget a flick from its visible pose even
 * when the user directly selects the tab across the end of the list. */
export function nearestTurn(from: number, index: number) {
  const delta = (index - from) % 4
  return from + (delta > 2 ? delta - 4 : delta < -2 ? delta + 4 : delta)
}

export function phonePose(device: number, turn: number) {
  const angle = (device - turn) * Math.PI / 2
  const side = Math.sin(angle)
  const depth = Math.cos(angle)
  // Push both front devices outwards as they pass. By the time their
  // depths cross, even the tilted bezels have cleared one another.
  const x = side * (64 + 31 * Math.max(0, depth))
  const y = 4 * (1 - depth) - 3 * Math.sin(2 * angle) ** 2
  const tilt = side * 8
  const scale = .82 + .18 * depth * Math.abs(depth)
  const opacity = Math.max(0, Math.min(1, (depth + .96) * 3))
  return { x, y, depth, tilt, scale, opacity }
}

export function phoneFrame(device: number, turn: number) {
  const { x, y, depth, tilt, scale, opacity } = phonePose(device, turn)
  return {
    transform: `translate3d(${x.toFixed(3)}%, ${y.toFixed(3)}%, 0) rotate(${tilt.toFixed(3)}deg) scale(${scale.toFixed(4)})`,
    // The site isolates each drawing. Safari can flatten nested 3D scenes.
    // Only change stacking at the clear midpoints of the front and back arcs.
    zIndex: depth > Math.SQRT1_2 ? 2 : depth < -Math.SQRT1_2 ? 0 : 1,
    opacity,
  }
}

/** The browser interpolates these segments on its own timeline. */
export function phonePath(device: number, from: number, to: number) {
  const segments = Math.max(2, Math.ceil(Math.abs(to - from) * 16))
  return Array.from({ length: segments + 1 }, (_, i) => phoneFrame(device, from + (to - from) * i / segments))
}
