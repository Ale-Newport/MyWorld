import { Journey } from '@/components/journey/Journey'
import { StaticProjects } from '@/components/journey/StaticProjects'
import { loadSite } from '@/server/site'
import { deriveSite } from '@/cms/derive'
import { projectsMetadata } from '@/designs/metadata'

export const generateMetadata = projectsMetadata

export default async function ProjectsPage() {
  const { doc } = await loadSite()
  return (
    <>
      {/* Server-rendered and crawlable: what was built and what was
          contributed to it, readable without WebGL or a scroll. */}
      <StaticProjects content={deriveSite(doc)} />
      <Journey journey="projects" />
    </>
  )
}
