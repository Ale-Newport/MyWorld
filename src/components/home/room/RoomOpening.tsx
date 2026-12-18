'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useSite } from '@/cms/context'
import s from './Opening.module.css'

// A hole with a semicircular crown. Equal vertex counts let the browser
// interpolate the aperture without a per-frame JS loop or an SVG filter.
function aperture(radius: number) {
  const point = (x: number, y: number) =>
    'calc(50% + ' + (x * radius).toFixed(3) + 'vmax) calc(50% + ' + (y * radius).toFixed(3) + 'vmax)'
  const crown = Array.from({ length: 33 }, (_, i) => {
    const angle = i * Math.PI / 32
    return point(-Math.cos(angle), -.24 - Math.sin(angle))
  })
  const base = point(-1, 1.35)
  return 'polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,' + [base, ...crown, point(1, 1.35), base].join(',') + ')'
}
const mask = { '--closed': aperture(0), '--open': aperture(78) } as CSSProperties

function Portico({ initials }: { initials: string }) {
  return <svg className={s.portico} viewBox="0 0 240 190" fill="none" aria-hidden="true">
    <g stroke="currentColor" strokeWidth=".95" strokeLinecap="round" strokeLinejoin="round">
      <path className={s.arch} pathLength="1" d="M59 161V85a61 61 0 0 1 122 0v76" />
      <path className={s.inner} pathLength="1" d="M172 161V85a52 52 0 1 0-104 0v76" />
      <path className={s.stone} d="M49 166h142M37 171h166M53 161h21l3 5H50zM166 161h21l3 5h-27zM53 85h21l-4 5H57zM166 85h21l-4 5h-13zM63.5 94v62M176.5 94v62" />
      <path className={s.stone} d="M114 22h12l-2 14h-8zM120 47v12m-6-6h12" />
    </g>
    <text x="119" y="125" textAnchor="middle" className={s.letters} fill="currentColor">{initials}</text>
    <path className={s.star} fill="currentColor" d="M120 44Q120 53 129 53Q120 53 120 62Q120 53 111 53Q120 53 120 44Z" />
    {[0,1].map(side => <g key={side} transform={side ? 'translate(240) scale(-1 1)' : undefined} className={s.sprig}>
      <path className={s.stem} pathLength="1" d="M55 164Q24 139 30 102" stroke="currentColor" strokeWidth="1.2" />
      {[[46,155,-67],[40,146,27],[34,135,-58],[31,124,33],[30,114,-45],[30,106,12]].map(([x,y,angle],i) =>
        <g key={i} transform={'translate(' + x + ' ' + y + ') rotate(' + angle + ')'}>
          <path className={s.leaf} style={{ animationDelay: (190 + i*60) + 'ms' }}
            d="M0 1Q-9-7 0-22Q8-8 0 1M0 0L1-13L-1-5Z" fill="currentColor" fillRule="evenodd" />
        </g>)}
    </g>)}
  </svg>
}

export function RoomOpening() {
  const { profile } = useSite()
  const [phase, setPhase] = useState<'drawing' | 'opening' | 'done'>('drawing')
  const emblem = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const entrance = emblem.current?.getAnimations()[0]
    let disposed = false
    let ready = false
    function reveal() {
      if (ready || disposed) return
      ready = true
      if (reduced.matches) { setPhase('done'); return }
      // The entrance begins with the server-rendered HTML. On a slow load it
      // has already finished when WebGL becomes ready, so there is no extra wait.
      void Promise.resolve(entrance?.finished).catch(() => {}).then(() => {
        if (!disposed) setPhase('opening')
      })
    }
    const skipMotion = () => { if (reduced.matches && ready) setPhase('done') }
    reduced.addEventListener('change', skipMotion)
    window.addEventListener('room:ready', reveal)
    window.addEventListener('room:still', reveal)
    if (document.querySelector('[data-room-host][data-ready=true], [data-room-host] img[data-loaded]')) reveal()
    const deadline = window.setTimeout(reveal, 3200)
    const finish = window.setTimeout(() => setPhase('done'), 4700)
    return () => {
      disposed = true
      clearTimeout(finish)
      clearTimeout(deadline)
      reduced.removeEventListener('change', skipMotion)
      window.removeEventListener('room:ready', reveal)
      window.removeEventListener('room:still', reveal)
    }
  }, [])

  if (phase === 'done') return null
  return <div className={s.opening} data-room-opening="" data-phase={phase} role="status" aria-label="Opening portfolio">
    <div className={s.veil} style={mask} onAnimationEnd={event => {
      if (event.target === event.currentTarget && phase === 'opening') setPhase('done')
    }} />
    <div className={s.seal} aria-hidden="true">
      <div ref={emblem} className={s.emblem}><Portico initials={profile.initials} /></div>
      <span className={s.name}>{profile.name}</span>
      <span className={s.rule} />
    </div>
    <noscript><style>{'[data-room-opening]{display:none}'}</style></noscript>
  </div>
}
