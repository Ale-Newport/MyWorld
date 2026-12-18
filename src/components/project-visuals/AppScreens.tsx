'use client'

import { useState, type CSSProperties } from 'react'
import type { ProjectVisualProps } from './types'
import s from './AppScreens.module.css'

const forge = [
  ['01-home', 'Today'], ['03-active-workout', 'Workout'], ['06-nutrition-today', 'Nutrition'], ['07-progress', 'Progress'],
]
const wyllex = [
  ['study', 'Study'], ['create', 'Create'], ['profile', 'Profile'], ['applimits', 'App limits'],
]

type Props = ProjectVisualProps & {
  screen?: number
  onSelect?: (index: number) => void
}

export function AppScreens({ project, progress, reducedMotion, interactive, screen, onSelect }: Props) {
  const gym = project?.id === 'gym-app'
  const shots = gym ? forge : wyllex
  const [manual, pick] = useState<number | null>(null)
  const index = screen ?? manual ?? Math.round((progress ?? 0) * (shots.length - 1))
  const position = index / (shots.length - 1)
  const style = {
    '--slide': -100 * index + '%',
    '--lean': (position - .5) * 4 + 'deg',
    '--lift': (position - .5) * 4 + '%',
  } as CSSProperties

  return (
    <div className={s.stage} data-still={!!reducedMotion} style={style}>
      <div className={s.orbit} aria-hidden="true">
        <svg viewBox="0 0 400 400" fill="none" stroke="currentColor">
          <circle cx="200" cy="200" r="188" strokeDasharray="1 6" />
          <circle cx="200" cy="200" r="166" strokeWidth=".45" />
          <path d="M0 200h400M200 0v400" strokeWidth=".5" />
          <circle className={s.arc} cx="200" cy="200" r="188" stroke="var(--accent)" pathLength="1" strokeDasharray="1" strokeDashoffset={.92 - position * .9} transform="rotate(-90 200 200)" />
        </svg>
      </div>
      {/* Three permanent shells. Only the continuous strip inside each screen
          slides, so no overlapping devices ever exchange stacking order. */}
      <div className={s.phones}>
        {[-1, 1, 0].map(side => (
          <div key={side} data-device={side} className={s.phone} aria-hidden={side !== 0}>
            <div className={s.viewport}>
              <div className={s.strip}>
                {shots.map((_, i) => {
                  const [file, label] = shots[(i + side + shots.length) % shots.length]
                  return <img key={file} src={'/assets/showcase/' + (gym ? 'forge-' : 'wyllex-') + file + '.webp'}
                    alt={side === 0 ? project?.title + ' · ' + label : ''} aria-hidden={i !== index}
                    width="600" height="1304" decoding="async" draggable={false} />
                })}
              </div>
            </div>
          </div>
        ))}
      </div>
      {interactive !== false && <div role="group" aria-label="App screens" className={s.tabs}>
        {shots.map(([, label], i) => <button type="button" key={label} aria-pressed={index === i}
          onClick={() => (onSelect ?? pick)(i)}>{label}</button>)}
      </div>}
    </div>
  )
}
