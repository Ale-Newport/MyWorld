'use client'

import { useEffect, useRef, useState } from 'react'
import { useSite } from '@/cms/context'
import { DEFAULT_OPENING, OpeningArt } from './OpeningArt'
import s from './Opening.module.css'

export function RoomOpening() {
  const { profile, journeys } = useSite()
  const prelude = journeys.home.sections.find(s => s.id === 'prelude')
  const variant = prelude?.opening ?? DEFAULT_OPENING
  const [phase, setPhase] = useState<'drawing' | 'opening' | 'done'>('drawing')
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const entrance = host.current?.querySelector('[data-entrance]')?.getAnimations?.()[0]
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
  return <div ref={host} className={s.opening} data-room-opening="" data-phase={phase} role="status" aria-label="Opening portfolio">
    <OpeningArt variant={variant} opening={phase === 'opening'} name={profile.name} initials={profile.initials}
      rolesSize={prelude?.rolesSize} onFinish={() => setPhase('done')} />
    <noscript><style>{'[data-room-opening]{display:none}'}</style></noscript>
  </div>
}
