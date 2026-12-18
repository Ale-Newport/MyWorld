'use client'

import { useCallback, useMemo, useState } from 'react'
import Link from 'next/link'
import { Chapter } from '@/components/journey/Chapter'
import { Reveal } from '@/components/typography/Reveal'
import { TagRow } from '@/components/journey/parts'
import { universeFilters, categoryAccent } from '@/content/project-meta'
import { useSite } from '@/cms/context'
import { E, useCms, useCmsText } from '@/cms/editable'
import { useJourney } from '@/state/journey'
import { SectionAnimation } from '@/sections/SectionAnimation'
import { Arrow } from '@/components/ui/Arrow'
import shared from './chapters.module.css'
import styles from './Universe.module.css'

/* ============================================================
   HOME · 38 – 52%  PROJECT UNIVERSE
   Every project, in one structure. The section's animation draws
   the archive in the region between the heading and the footer;
   this layer owns the filters and the label. Every project in the
   animation is a button of its own, named and in the tab order, so
   the archive is usable by someone who never sees it move.

   Four rows that never overlap: heading and filters, the
   animation, the footer. On a phone the filters get a row of
   their own and scroll sideways instead of wrapping into the
   animation's space.
   ============================================================ */

export function Universe() {
  const { universeProjects: projects, chapterById, journeys, showcase } = useSite()
  const titleCms = useCms('universe.title', { kind: 'heading', label: 'Title' })
  const title = useCmsText('universe.title', 'Everything\nI have built')
  const tag = useCmsText('universe.tag', 'PROJECT UNIVERSE')
  const [filter, setFilter] = useState('all')
  const [hovered, setHovered] = useState<string | null>(null)
  const setActiveProject = useJourney((s) => s.setActiveProject)

  const filters = universeFilters.filter(f => f.id === 'all' || projects.some(f.match))
  const active = universeFilters.find((f) => f.id === filter)
  const visibleList = useMemo(() => (active ? projects.filter(active.match) : projects), [active, projects])
  const visible = useMemo(() => new Set(visibleList.map((p) => p.id)), [visibleList])
  const hoveredProject = hovered ? projects.find((p) => p.slug === hovered) ?? null : null

  const onOpen = useCallback((slug: string) => setActiveProject(slug), [setActiveProject])
  const onHover = useCallback((slug: string | null) => setHovered(slug), [])
  const extra = useMemo(() => ({ projects, visible, filter, onOpen, onHover }), [projects, visible, filter, onOpen, onHover])

  return (
    <Chapter id="universe" labelledBy="universe-title">
      <div className={`${shared.stage} ${styles.stage}`}>
        <E cms="universe.head" as="div" kind="container" label="Heading block" className={styles.head}>
          <E cms="universe.tag" kind="container" label="Chapter tag"><TagRow items={[chapterById['universe'].number, tag]} /></E>
          <Reveal as="h2" mode="mask" className={styles.title} id="universe-title" attrs={titleCms}>
            {title}
          </Reveal>
          <p className={styles.count} data-count-line="">
            {visibleList.length} of {projects.length} {projects.length === 1 ? 'project' : 'projects'}
          </p>
        </E>

        <E cms="universe.filters" as="div" kind="container" label="Filters" className={styles.filters} role="group" aria-label="Filter projects" data-room-reserve="0">
          <select aria-label="Project category" value={filter} onChange={e => setFilter(e.target.value)}>
            {filters.map(f => <option key={f.id} value={f.id}>{f.label} · {projects.filter(f.match).length}</option>)}
          </select>
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              className={styles.filter}
              data-filter-chip=""
              data-on={filter === f.id}
              onClick={() => setFilter(f.id)}
              aria-pressed={filter === f.id}
              data-cursor="link"
            >
              {f.label}
              <span className={styles.filterCount}>{projects.filter(f.match).length}</span>
            </button>
          ))}
        </E>

        <SectionAnimation section="universe" className={styles.visual} extra={extra} reserve />

        <E cms="universe.footer" as="div" kind="container" label="Footer" className={styles.footer}>
          {/* The project under the pointer or focus takes the hint's
              place, so its name is read beside the archive and never
              printed over it. The hint keeps its place in the flow, only
              unseen, and the label stands over it: the footer is the same
              height whatever is read, so pointing at a project never
              moves the archive above it, and the room (which measures
              the hint as copy and the label as a readout) has nothing to
              measure again. */}
          <div className={styles.readout} aria-live="polite" data-reading={hoveredProject ? 'true' : undefined}>
            <E cms="universe.hint" as="p" label="Hint" className={styles.hint} aria-hidden={hoveredProject ? 'true' : undefined}>
              Choose a project to open its case study
            </E>
            {hoveredProject && (
              <p className={styles.label} data-room-ignore="">
                <span className={styles.labelName}>{hoveredProject.title}</span>
                <span className={styles.labelMeta} style={{ color: hoveredProject.accent ?? categoryAccent[hoveredProject.category] }}>
                  {hoveredProject.category} · {hoveredProject.year}
                </span>
                <span className={styles.labelDesc}>{hoveredProject.shortDescription}</span>
              </p>
            )}
          </div>
          <div className={styles.actions}>
            <E
              cms="universe.cross"
              as={Link}
              kind="link"
              label="Link to the projects journey"
              href={journeys.projects.path}
              className={styles.cross}
              data-cross-link=""
              data-cursor="link"
            >
              {showcase.length} projects, up close
              <Arrow dir="right" />
            </E>
          </div>
        </E>
      </div>
    </Chapter>
  )
}
