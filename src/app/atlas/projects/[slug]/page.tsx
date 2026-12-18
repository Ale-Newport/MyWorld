import { notFound } from 'next/navigation'
import { renderMarkdown } from '@/cms/markdown'
import { repoPage } from '@/server/catalog'
import { projectMetadata, projectSlugs } from '@/designs/metadata'
import { atlasSite } from '@/designs/atlas/load'
import { ProjectSheet } from '@/designs/atlas/ProjectSheet'

export const generateStaticParams = projectSlugs

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return projectMetadata((await params).slug)
}

export default async function AtlasProject({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { site } = await atlasSite()
  const p = site.projectBySlug[slug]
  if (!p) notFound()
  // The repository's README, already sanitised by the sync and rendered as React elements only (never as HTML).
  const github = site.repoByProject[p.id] ? repoPage(p.id) : null
  return (
    <ProjectSheet
      site={site}
      p={p}
      readme={github?.readme ? renderMarkdown(github.readme, { firstHeading: 3, remoteImagesAsLinks: true }) : undefined}
      features={github?.features ?? []}
    />
  )
}
