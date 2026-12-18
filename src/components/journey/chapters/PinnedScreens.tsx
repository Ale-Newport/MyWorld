'use client'

import { useEffect, useRef, useState } from 'react'
import { AppScreens } from '@/components/project-visuals/AppScreens'
import type { Project } from '@/content/types'
import { getLenis } from '@/hooks/useLenisScroll'
import { IDLE, subscribe, wake } from '@/lib/ticker'
import { screenAt, screenStop } from './screenPosition'

export function PinnedScreens({ project, reduced }: { project: Project; reduced: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const [index, show] = useState(0)
  const seek = useRef<((i: number) => void) | null>(null)

  useEffect(() => {
    const section = host.current?.closest<HTMLElement>('[data-chapter]')
    const stage = section?.firstElementChild
    if (!section || !(stage instanceof HTMLElement) || reduced) return
    let current: number | undefined
    let destination: number | undefined
    let lastY = NaN
    const invalidate = () => { lastY = NaN; wake('app-layout') }
    const interrupt = () => { destination = undefined; invalidate() }
    const resize = new ResizeObserver(invalidate)
    resize.observe(section)
    resize.observe(stage)
    const update = (): typeof IDLE => {
      if (window.scrollY === lastY) return IDLE
      lastY = window.scrollY
      // Use the actual sticky distance, including the mobile safe viewport.
      const travel = Math.max(1, section.offsetHeight - stage.offsetHeight)
      const progress = -section.getBoundingClientRect().top / travel
      if (destination !== undefined) {
        if (screenAt(progress) !== destination) return IDLE
        destination = undefined
      }
      const next = screenAt(progress, current)
      if (next !== current) { current = next; show(next) }
      return IDLE
    }
    // A tab seeks to the centre of its own scroll interval. Resuming a scroll
    // therefore continues from the screen the visitor actually picked.
    seek.current = i => {
      const travel = Math.max(1, section.offsetHeight - stage.offsetHeight)
      const y = window.scrollY + section.getBoundingClientRect().top + travel * screenStop(i)
      current = destination = i
      show(i)
      const lenis = getLenis()
      if (lenis) lenis.scrollTo(y, { duration: .6, onComplete: interrupt })
      else window.scrollTo({ top: y, behavior: 'instant' })
      wake('app-screen')
    }
    const stop = subscribe(update, 'app-screens')
    const inputs = ['wheel', 'touchstart', 'keydown', 'pointerdown']
    const cancel = (event: Event) => {
      if (event.type === 'pointerdown' && event.target instanceof Element && host.current?.contains(event.target)) return
      if (destination !== undefined) interrupt()
    }
    for (const event of inputs) window.addEventListener(event, cancel, { passive:true })
    window.addEventListener('journey:layout', invalidate)
    return () => {
      stop()
      resize.disconnect()
      seek.current = null
      for (const event of inputs) window.removeEventListener(event, cancel)
      window.removeEventListener('journey:layout', invalidate)
    }
  }, [reduced])

  return <div ref={host} style={{ width: '100%', height: '100%' }}>
    <AppScreens project={project} screen={index} onSelect={i => seek.current ? seek.current(i) : show(i)} reducedMotion={reduced} />
  </div>
}
