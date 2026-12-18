'use client'

import { useState } from 'react'
import Link from 'next/link'
import { PinnedScreens } from './PinnedScreens'
import { Chapter } from '../Chapter'
import { TagRow } from '../parts'
import { useSite } from '@/cms/context'
import { E, useCms, useCmsText } from '@/cms/editable'
import { ProjectVisual } from '@/components/project-visuals/ProjectVisual'
import type { Chapter as Meta } from '@/content/types'
import { useChapterFrame } from '@/hooks/useChapterProgress'
import { useJourney } from '@/state/journey'
import { Arrow } from '@/components/ui/Arrow'
import shared from './chapters.module.css'
import s from './Showcase.module.css'

export function Showcase({ chapter }: { chapter: Meta }) {
  const { projectById, journeys, repoByProject } = useSite()
  const project = projectById[chapter.projectId!]
  const repo = repoByProject[project.id]
  const forge = project.id === 'gym-app'
  const wyllex = project.id === 'gh-wyllex-web'
  const heading = useCms(chapter.id + '.title', { kind: 'heading', label: 'Title' })
  const title = useCmsText(chapter.id + '.title', project.title)
  const tag = useCmsText(chapter.id + '.tag', wyllex ? 'Studying law' : chapter.label)
  const reduced = useJourney(st => st.reducedMotion)
  const [t, set] = useState<number | null>(null)
  useChapterFrame(chapter.id, (progress, active) => {
    if (forge || wyllex) return
    // The pinned part ends one viewport before the chapter does.
    const end = chapter.index === journeys.projects.chapters.length - 1 ? 1 : 1 - 1 / chapter.vh
    const next = Math.min(1, Math.max(0, progress / end))
    set(active ? (reduced ? 1 : Math.round(next * 400) / 400) : null)
  })
  const tools = (repo?.technologies.length ? repo.technologies : project.technologies).slice(0, 4)
  return (
    <Chapter id={chapter.id} labelledBy={chapter.id + '-title'}>
      <div className={shared.stage + ' ' + s.stage}>
        <div className={s.copy}>
          <E cms={chapter.id + '.tag'} kind="container" label="Chapter tag"><TagRow items={[chapter.number, tag, project.year]} /></E>
          <h2 {...heading} id={chapter.id + '-title'} data-long={title.length > 12} className={s.title}>{title}</h2>
          <p className={s.intro}>{wyllex ? 'Explore a law lesson, turn it into revision material and follow your progress. The Wyllex website lets you try the study flow before joining the waitlist.' : project.shortDescription}</p>
          <p className={s.tools}>{tools.join('  ·  ')}</p>
          <div className={s.actions}>
            <Link href={'/projects/' + project.slug}>View project <Arrow /></Link>
            {project.liveUrl && <a href={project.liveUrl} target="_blank" rel="noopener noreferrer">Live site ↗</a>}
            {project.repository && !project.privateSource && <a href={project.repository} target="_blank" rel="noopener noreferrer">GitHub ↗</a>}
          </div>
        </div>
        <div className={s.drawing} data-product={forge || wyllex}>
          {forge || wyllex
            ? <PinnedScreens project={project} reduced={reduced} />
            : t !== null && <ProjectVisual project={project} progress={t} active interactive reducedMotion={reduced} />}
        </div>
        {chapter.index === journeys.projects.chapters.length - 1 && <Link className={s.back} href="/">← Back to the portfolio</Link>}
      </div>
    </Chapter>
  )
}
