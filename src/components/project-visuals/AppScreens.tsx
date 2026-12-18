'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { nearestTurn, phoneFrame, phonePath } from './phoneOrbit'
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

export function AppScreens({ project, progress, reducedMotion, interactive, screen, onSelect, active }: Props) {
  const gym = project?.id === 'gym-app'
  const shots = gym ? forge : wyllex
  const [manual, pick] = useState<number | null>(null)
  const index = screen ?? manual ?? Math.round((progress ?? 0) * (shots.length - 1))
  const phones = useRef<HTMLDivElement>(null)
  const turn = useRef(index)

  useLayoutEffect(() => {
    const group = phones.current
    const from = turn.current
    const to = nearestTurn(from, index)
    turn.current = to
    if (!group || !group.animate || active === false || reducedMotion || from === to) return
    const duration = 450 + 200 * Math.abs(to - from)
    const flights = Array.from(group.children, (node, i) =>
      node.animate(phonePath(i, from, to), { duration, easing: 'cubic-bezier(.32,.06,.21,1)' }))
    // React has already set the final static style. An interrupted turn
    // continues from its eased position, never from a former destination.
    return () => {
      const progress = flights[0]?.effect?.getComputedTiming().progress ?? 1
      turn.current = from + (to - from) * progress
      for (const flight of flights) flight.cancel()
    }
  }, [index, active, reducedMotion])

  return (
    <div className={s.stage} data-still={!!reducedMotion}>
      <div className={s.orbit} aria-hidden="true">
        <svg viewBox="0 0 400 400" fill="none" stroke="currentColor">
          <circle cx="200" cy="200" r="188" strokeDasharray="1 6" />
          <circle cx="200" cy="200" r="166" strokeWidth=".45" />
          <path d="M0 200h400M200 0v400" strokeWidth=".5" />
          <circle className={s.arc} cx="200" cy="200" r="188" stroke="var(--accent)" pathLength="1" strokeDasharray="1" strokeDashoffset={.92 - index * .3} transform="rotate(-90 200 200)" />
        </svg>
      </div>
      <div ref={phones} className={s.phones}>
        {shots.map(([file, label], i) => (
          <div key={file} data-device={i} className={s.phone} aria-hidden={i !== index} style={phoneFrame(i, index)}>
            <img src={'/assets/showcase/' + (gym ? 'forge-' : 'wyllex-') + file + '.webp'}
              alt={project?.title + ' · ' + label} width="600" height="1304" decoding="async" draggable={false} />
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
