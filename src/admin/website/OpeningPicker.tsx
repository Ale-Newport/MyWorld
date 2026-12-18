'use client'

import { useEffect, useId, useState } from 'react'
import { DEFAULT_OPENING, OpeningArt, type OpeningStyle } from '@/components/home/room/OpeningArt'
import { useSiteStore } from '../store/site'
import { Panel } from '../ui/kit'

const variants: Record<OpeningStyle, string> = {
  composition: 'Composición · typesetting guides',
  bloom: 'Bloom · rotating petals',
  impact: 'Impact · initials and shutters',
  ribbons: 'Ribbons · kinetic type',
}

function Preview({ variant, name, initials }: { variant: OpeningStyle; name: string; initials: string }) {
  const [opening, reveal] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => reveal(true), 1200)
    return () => clearTimeout(timer)
  }, [])
  return <div style={{ position: 'relative', aspectRatio: '16 / 9', overflow: 'hidden', background: '#f6f0e6', color: '#1a1712' }}>
    <div style={{ display: 'grid', placeItems: 'center', height: '100%', textTransform: 'uppercase' }}>{name}</div>
    <OpeningArt variant={variant} opening={opening} name={name} initials={initials} preview />
  </div>
}

export function OpeningPicker() {
  const id = useId()
  const [play, replay] = useState(0)
  const profile = useSiteStore(s => s.doc?.profile)
  const variant = useSiteStore(s => s.doc?.journeys.home.sections.find(x => x.id === 'prelude')?.opening ?? DEFAULT_OPENING)
  const choose = (value: OpeningStyle) => useSiteStore.getState().apply(d => {
    const section = d.journeys.home.sections.find(x => x.id === 'prelude')
    if (section) section.opening = value
  })
  if (!profile) return null
  return <Panel title="Opening animation" description="The homepage opens when the room is ready. Visitors who prefer reduced motion skip the animation.">
    <div className="field">
      <label htmlFor={id}>Style</label>
      <select id={id} className="input" value={variant} onChange={e => choose(e.target.value as OpeningStyle)}>
        {Object.entries(variants).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>
    <Preview key={variant + play} variant={variant} name={profile.name} initials={profile.initials} />
    <div><button className="btn btn-sm" type="button" onClick={() => replay(p => p + 1)}>Replay opening</button></div>
  </Panel>
}
