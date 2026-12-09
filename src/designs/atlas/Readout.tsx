'use client'

import { useState, type ReactNode } from 'react'
import s from './home.module.css'

/* The chart's one micro-interaction: point at (or tab to) a square and the
   line under the chart names it. The squares are links with their own
   accessible names, so nothing here is needed to use the chart, only to
   read it at a glance with a pointer. */
export function Readout({ children, hint }: { children: ReactNode; hint: string }) {
  const [mark, setMark] = useState<{ title: string; meta: string; summary: string } | null>(null)
  const read = (target: EventTarget | null) => {
    const el = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-mark]')
    if (el) setMark({ title: el.dataset.title ?? '', meta: el.dataset.meta ?? '', summary: el.dataset.summary ?? '' })
  }
  return (
    <div onPointerOver={(e) => read(e.target)} onFocus={(e) => read(e.target)} onPointerLeave={() => setMark(null)}>
      {children}
      <p className={s.readout} aria-hidden="true">
        {mark ? (
          <>
            <b>{mark.title}</b>, {mark.meta}. {mark.summary}
          </>
        ) : (
          hint
        )}
      </p>
    </div>
  )
}
