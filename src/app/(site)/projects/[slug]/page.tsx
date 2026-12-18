import { notFound } from 'next/navigation'
import { loadSite } from '@/server/site'
import { deriveSite } from '@/cms/derive'
import { ProjectPage } from '@/components/projects/ProjectPage'
import { GitHubDetails } from '@/components/projects/GitHubDetails'
import { repoPage } from '@/server/catalog'
import { projectMetadata, projectSlugs } from '@/designs/metadata'

/* One page per published project, rendered from the same entity the
   homepage cards, the universe, the toolbox evidence and the case-study
   overlay read. Prerendered at build in the deployed site; in the editor a
   project created in the draft renders on request. A project made from a
   GitHub repository also shows what the repository says (its README,
   rendered here on the server). */

export const generateStaticParams = projectSlugs

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return projectMetadata((await params).slug)
}

export default async function ProjectRoute({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { doc, preview } = await loadSite()
  // In the admin's preview the editor's live document decides: a project
  // created or renamed there has no saved page yet but must still show.
  const site = deriveSite(doc, { preview })
  if (!preview && !site.projectBySlug[slug]) notFound()
  const p = site.projectBySlug[slug]
  const repo = p && site.repoByProject[p.id] && (!site.repoByProject[p.id].linked || p.id === 'gym-app') ? repoPage(p.id) : null
  return <ProjectPage slug={slug} github={repo ? <GitHubDetails repo={repo} /> : undefined} />
}
