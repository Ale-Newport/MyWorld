import type { CSSProperties } from 'react'
import type { Section } from '@/cms/schema'
import s from './Opening.module.css'

export type OpeningStyle = NonNullable<Section['opening']>
export const DEFAULT_OPENING: OpeningStyle = 'impact'

type Identity = { name: string; initials: string }
const step = (i: number) => ({ '--i': i }) as CSSProperties

function Spark() {
  return <svg aria-hidden="true" viewBox="-50 -50 100 100" fill="currentColor">
    {Array.from({ length: 6 }, (_, i) =>
      <rect key={i} x="-5" y="-48" width="10" height="96" transform={`rotate(${30 * i})`} />)}
  </svg>
}

function Bloom({ initials, name }: Identity) {
  return <div className={s.bloom}>
    <div className={s.flower} data-entrance="">
      <div className={s.dial} />
      <div className={s.petals}>
        {Array.from({ length: 18 }, (_, i) => (
          <div key={i} className={s.spoke} style={step(i)}><i /></div>
        ))}
      </div>
      <div className={s.core}>{initials}</div>
    </div>
    <div className={s.caption}>{name}</div>
  </div>
}

function Impact({ initials, name }: Identity) {
  return <>
    <div className={s.shutters}>
      {Array.from({ length: 7 }, (_, i) => <i key={i} style={step(Math.abs(i - 3))} />)}
    </div>
    <div className={s.impact}>
      <div className={s.stamp} data-entrance="">
        <span>{initials[0]}</span>
        <i><Spark /></i>
        <span>{initials.slice(1)}</span>
      </div>
      <div className={s.caption}>{name}</div>
    </div>
  </>
}

function Ribbons({ name }: Identity) {
  const [first, ...last] = name.split(' ')
  return <div className={s.ribbons}>
    <div data-entrance="" className={s.poster}>
      {[last.join(' ') || first, first, last.join(' ') || first, first].map((word, i) =>
        <div key={i} className={s.band} style={step(i)}>
          <div className={s.run}><Spark />{word}<Spark /></div>
        </div>)}
    </div>
  </div>
}

export function OpeningArt({ variant, opening, name, initials, onFinish }: Identity & {
  variant: OpeningStyle; opening: boolean; onFinish?: () => void
}) {
  const Graphic = { bloom: Bloom, impact: Impact, ribbons: Ribbons }[variant]
  return <div className={s.art} data-graphic={variant} data-exit={opening} aria-hidden="true"
    onAnimationEnd={e => { if (opening && e.currentTarget === e.target) onFinish?.() }}>
    <Graphic name={name} initials={initials} />
  </div>
}
