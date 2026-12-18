import type { CSSProperties } from 'react'
import type { Section } from '@/cms/schema'
import { fitName } from '@/components/journey/chapters/nameFit'
import shared from '@/components/journey/chapters/chapters.module.css'
import prelude from '@/components/journey/chapters/Prelude.module.css'
import s from './Opening.module.css'

export type OpeningStyle = NonNullable<Section['opening']>
export const DEFAULT_OPENING: OpeningStyle = 'composition'

type Identity = { name: string; initials: string; rolesSize?: number }
const step = (i: number) => ({ '--i': i }) as CSSProperties

// Use the chapter's actual grid, line breaks and subtitle space so the title
// is already in position when the room appears through the paper.
function Composition({ name, rolesSize = 1 }: Identity) {
  const { lines, em } = fitName(name)
  return <div className={`${shared.stage} ${prelude.stage} ${s.composition}`}>
    <div className={`${prelude.center} ${s.block}`}>
      <div className={`${prelude.name} ${s.type}`}
        style={{ '--name-em': em.toFixed(3), '--name-lines': lines.length } as CSSProperties}>
        {lines.map((line, row) => {
          const letters = Array.from(line)
          const reverse = row % 2 === 1
          return <div key={row} className={prelude.nameLine}>
            <div className={s.row} style={step(row)}>
              <div className={s.guides}><i /><i /></div>
              <div className={s.mask}>
                {letters.map((letter, index) => {
                  const order = reverse ? letters.length - 1 - index : index
                  // Keep the last beat fixed even for a longer name in the editor.
                  const delay = 80 + row * 120 + (340 - row * 120) * order / Math.max(1, letters.length - 1)
                  return <span key={index} className={s.letter} style={{ animationDelay: delay + 'ms' }}
                    data-entrance={row === 0 && order === letters.length - 1 ? '' : undefined}>{letter}</span>
                })}
              </div>
            </div>
          </div>
        })}
      </div>
      <div className={`${prelude.rolesWrap} ${s.subtitle}`} style={{ '--roles-size': rolesSize } as CSSProperties} />
    </div>
  </div>
}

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

export function OpeningArt({ variant, opening, name, initials, rolesSize, preview, onFinish }: Identity & {
  variant: OpeningStyle; opening: boolean; preview?: boolean; onFinish?: () => void
}) {
  const Graphic = { composition: Composition, bloom: Bloom, impact: Impact, ribbons: Ribbons }[variant]
  return <div className={s.art} data-graphic={variant} data-exit={opening} data-preview={preview} aria-hidden="true"
    onAnimationEnd={e => { if (opening && e.currentTarget === e.target) onFinish?.() }}>
    <Graphic name={name} initials={initials} rolesSize={rolesSize} />
  </div>
}
