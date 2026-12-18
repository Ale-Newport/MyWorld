'use client'

import { useState } from 'react'
import type { ProjectVisualProps } from './types'
import s from './AppScreens.module.css'

const forge = [
  ['01-home', 'Today'], ['03-active-workout', 'Workout'], ['06-nutrition-today', 'Nutrition'], ['07-progress', 'Progress'],
]
const wyllex = [
  ['study', 'Study'], ['create', 'Create'], ['profile', 'Profile'], ['applimits', 'App limits'],
]

export function AppScreens({ project, progress, reducedMotion }: ProjectVisualProps) {
  const gym = project?.id === 'gym-app'
  const shots = gym ? forge : wyllex
  const [pin, pick] = useState<{ index: number; at: number } | null>(null)
  const at = progress ?? 0
  const pos = pin && Math.abs(pin.at - at) < .07 ? pin.index : reducedMotion ? 0 : Math.max(0, Math.min(3, (at - .09) * 3.65))
  const nearest = Math.round(pos)
  return (
    <div className={s.stage} data-still={!!reducedMotion} data-auto={progress === undefined && !pin}>
      <div className={s.orbit} aria-hidden="true">
        <svg viewBox="0 0 400 400" fill="none" stroke="currentColor">
          <circle cx="200" cy="200" r="188" strokeDasharray="1 6" />
          <circle cx="200" cy="200" r="166" strokeWidth=".45" />
          <path d="M0 200h400M200 0v400" strokeWidth=".5" />
          <circle cx="200" cy="200" r="188" stroke="var(--accent)" pathLength="1" strokeDasharray="1" strokeDashoffset={.92 - pos * .3} transform="rotate(-90 200 200)" />
        </svg>
      </div>
      <div className={s.phones}>
        {shots.map(([file, label], i) => {
          const d = i - pos
          const k = Math.abs(d)
          const ease = Math.min(1, k)
          const x = Math.sign(d) * (ease * 67 + (k - ease) * 14)
          return <div className={s.phone} key={file} aria-hidden={nearest !== i} style={{
            zIndex: 100 - Math.round(24 * k),
            opacity: Math.max(0, 1 - Math.max(0, k - 1) * 1.65),
            transform: 'translate3d(' + x + '%, ' + (ease * 5) + '%, 0) rotate(' + (x * .115) + 'deg) scale(' + (1 - k * .18) + ')',
          }}>
            <img src={'/assets/showcase/' + (gym ? 'forge-' : 'wyllex-') + file + '.webp'} alt={project?.title + ' · ' + label} width="600" height="1304" decoding="async" draggable={false} />
          </div>
        })}
      </div>
      <div role="group" aria-label="App screens" className={s.tabs}>
        {shots.map(([, label], index) => <button type="button" key={label} aria-pressed={nearest === index}
          onClick={() => pick({ index, at })}>{label}</button>)}
      </div>
    </div>
  )
}
