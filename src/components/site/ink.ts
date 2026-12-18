/** An advancing wet edge. Long lobes move first, small fibres catch up later.
 * Each keyframe has the same ordered vertices so CSS can interpolate the rim. */
function edge(x: number, y: number, radius: number, t: number) {
  const points = Array.from({ length: 192 }, (_, i) => {
    const a = i * Math.PI / 96
    const growth = .053 * Math.sin(5*a + t*1.6) + .031 * Math.cos(9*a - t*3.1)
      + .019 * Math.sin(19*a + t*4.1) + .011 * Math.cos(37*a - t*3) + .006 * Math.sin(73*a)
    const r = radius * (1 + growth)
    return (x + Math.cos(a)*r).toFixed(2) + 'px ' + (y + Math.sin(a)*r).toFixed(2) + 'px'
  })
  return 'polygon(' + points.join(',') + ')'
}

let running = false

export function spreadInk(button: HTMLElement, apply: () => void, dark: boolean) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return apply()
  if (running) return
  const rect = button.getBoundingClientRect()
  const x = rect.left + rect.width/2, y = rect.top + rect.height/2
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) * 1.18
  const frames = [0, .055, .12, .24, .42, .62, .82, 1].map((t, i) => ({
    offset: t, clipPath: edge(x, y, [0, 9, 15, reach*.09, reach*.29, reach*.58, reach*.86, reach][i], t),
  }))
  running = true
  const root = document.documentElement
  root.dataset.ink = 'true'
  const done = () => { delete root.dataset.ink; running = false }
  if (document.startViewTransition) {
    // CSS on the pseudo-element also works in Safari builds without
    // Web Animations pseudo-element targeting.
    const css = document.createElement('style')
    css.textContent = '@keyframes inkSpread{' + frames.map(f => (f.offset * 100) + '%{clip-path:' + f.clipPath + '}').join('') +
      '}html[data-ink]::view-transition-new(root){animation:inkSpread 960ms linear both;mix-blend-mode:normal}' +
      'html[data-ink]::view-transition-old(root){animation:none;mix-blend-mode:normal}'
    document.head.append(css)
    const transition = document.startViewTransition(apply)
    void transition.ready.catch(() => {})
    void transition.finished.catch(apply).finally(() => { css.remove(); done() })
  } else {
    const veil = document.createElement('div')
    veil.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none;background:' + (dark ? '#151612' : '#f6f0e6')
    document.body.append(veil)
    void veil.animate(frames, { duration: 720, fill: 'both' }).finished
      .then(() => { apply(); return veil.animate([{ opacity: 1 }, { opacity: 0 }], 200).finished })
      .catch(apply).finally(() => { veil.remove(); done() })
  }
}
