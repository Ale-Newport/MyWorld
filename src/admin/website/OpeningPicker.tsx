'use client'

import { useEffect, useId, useState } from 'react'
import { DEFAULT_OPENING, OpeningArt, type OpeningStyle } from '@/components/home/room/OpeningArt'
import { fitName } from '@/components/journey/chapters/nameFit'
import { useSiteStore } from '../store/site'
import { Panel } from '../ui/kit'

const variants: Record<OpeningStyle, string> = {
  composition: 'Composición · typesetting guides',
  portico: 'Pórtico · parting columns',
  meridian: 'Meridiano · orbital dial',
  bloom: 'Bloom · rotating petals',
  impact: 'Impact · initials and shutters',
  ribbons: 'Ribbons · kinetic type',
}

function Preview({ variant, name, initials }: { variant: OpeningStyle; name: string; initials: string }) {
  const [opening, reveal] = useState(false)
  const { lines, em } = fitName(name)
  useEffect(() => {
    const timer = setTimeout(() => reveal(true), 1200)
    return () => clearTimeout(timer)
  }, [])
  return <div className="opening-preview" aria-hidden="true">
    <div className="opening-title" style={{ fontSize: `min(${85 / em}cqw, ${70 / lines.length}cqh)` }}>
      {lines.map((line, i) => <div key={i}>{line}</div>)}
    </div>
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
  return <Panel id="opening" title="Opening animation" description="Choose how the Original homepage opens. Visitors who prefer reduced motion skip the animation.">
    <div className="opening-picker">
      <div className="stack">
        <div className="field">
          <label htmlFor={id}>Style</label>
          <select id={id} className="input" value={variant} onChange={e => choose(e.target.value as OpeningStyle)}>
            {Object.entries(variants).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <div><button className="btn btn-sm" type="button" onClick={() => replay(p => p + 1)}>Replay opening</button></div>
        <small className="a-sub">Preview here, then use Publish to update the website.</small>
      </div>
      <Preview key={variant + play} variant={variant} name={profile.name} initials={profile.initials} />
    </div>
  </Panel>
}
