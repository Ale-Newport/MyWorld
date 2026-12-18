'use client'

import { memo, useRef, useState } from 'react'
import type { UniverseAnimationProps } from '../types'
import { useBoxSize, useHot, useTicker, clamp01, labelOf, CATEGORY_LABEL } from './shared'
import { ProjectVisual } from '@/components/project-visuals/ProjectVisual'
import s from './Orbits.module.css'

// Keep the original option id so a saved choice also gets the new botanical index.
function BotanicalIndex({ projects, filter, visible, active, reducedMotion, onHover, onOpen, progress, intensity, speed }: UniverseAnimationProps) {
  const host = useRef<HTMLDivElement>(null)
  const { w, h } = useBoxSize(host)
  const { hot, bind } = useHot(onHover)
  const [scrollPage, setPage] = useState(0)
  const [pick, select] = useState<{ page: number; filter: string } | null>(null)
  const matches = projects.filter(p => visible.has(p.id))
  const rows = Math.min(8, Math.max(1, Math.floor((h - 46) / (w < 660 ? 43 : 52))))
  const pages = Math.max(1, Math.ceil(matches.length / rows))
  const manual = pick?.filter === filter
  const page = Math.min(pages - 1, manual ? pick.page : reducedMotion || filter !== 'all' ? 0 : scrollPage)
  const start = page * rows
  const items = matches.slice(start, start + rows)
  const current = items.find(p => p.slug === hot) ?? items[0]
  const last = useRef(-1)
  useTicker(active && !reducedMotion && !manual, () => {
    if (hot || filter !== 'all') return
    const at = Math.min(pages - 1, Math.floor(clamp01((progress.current - .19) / .56) * pages))
    if (at !== last.current) { last.current = at; setPage(at) }
  })
  const go = (step: number) => {
    onHover(null)
    select({ filter, page: (page + pages + step) % pages })
  }
  return (
    <div ref={host} className={s.index} data-room-reserve="0" style={{
      ['--growth' as string]: (reducedMotion ? 0 : 450/speed) + 'ms',
      ['--reach' as string]: (reducedMotion ? 0 : intensity * 18) + 'px',
    }}>
      {current ? <>
        <div className={s.list}>
          <div key={filter + page} className={s.leaves} style={{ gridTemplateRows: 'repeat(' + rows + ',1fr)' }}>
            {items.map((p, i) => (
              <button key={p.id} className={s.entry} data-hot={current === p} data-cursor="link" type="button"
                aria-label={labelOf(p)} onClick={() => onOpen(p.slug)} {...bind(p.slug)}
                style={{ animationDelay: reducedMotion ? '0s' : i * 34/speed + 'ms' }}>
                <svg viewBox="0 0 36 44" fill="none" aria-hidden="true">
                  <path d="M1 43Q7 26 29 16" stroke="currentColor" />
                  <path d="M8 31C7 13 19 14 30 5C30 22 24 29 8 31Z" fill="currentColor" />
                  <path d="M6 35Q15 21 25 13" stroke="var(--bg-primary)" />
                </svg>
                <span>{String(start + i + 1).padStart(2, '0')}</span>
                <strong>{p.shortTitle ?? p.title}</strong>
                <span className={s.category}>{CATEGORY_LABEL[p.category]}</span>
                <span>{p.year}</span>
                <span className={s.arrow}>↗</span>
              </button>
            ))}
          </div>
          {pages > 1 && <div className={s.turn}>
            <button type="button" disabled={pages < 2} onClick={() => go(-1)} aria-label="Previous projects">←</button>
            <span aria-live="polite">{page + 1} / {pages}</span>
            <button type="button" disabled={pages < 2} onClick={() => go(1)} aria-label="Next projects">→</button>
          </div>}
        </div>
        {w >= 700 && active && <div className={s.plate} key={current.id} aria-hidden="true" inert>
          {current.source === 'client' && current.assets.screenshots.length
            ? <img alt="" src={current.assets.screenshots[0]} />
            : <ProjectVisual project={current} progress={.65} reducedMotion={reducedMotion} interactive={false} active />}
        </div>}
      </> : <p className={s.empty}>No projects in this selection.</p>}
    </div>
  )
}

export default memo(BotanicalIndex)
