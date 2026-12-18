// The three boundaries are at 25, 50 and 75% of the pinned travel.
// Keep the current screen through small reversals from trackpad momentum.
export function screenAt(progress: number, previous?: number) {
  const band = Math.max(0, Math.min(3, Math.floor(progress * 4)))
  if (previous === undefined) return band
  if (progress >= previous / 4 - .024 && progress <= (previous + 1) / 4 + .024) return previous
  return band
}

export function screenStop(index: number) {
  return (index + .5) / 4
}
