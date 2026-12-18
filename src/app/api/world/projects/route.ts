import { publishedSite } from '@/server/site'
import { deriveSite } from '@/cms/derive'
import { groupLabel, liveUrlOf, projectGroup } from '@/cms/catalog'

/* ============================================================
   EVERY PROJECT, FOR /world

   The island's handcrafted locations stay as they are; this is the
   directory the world shows for everything else: every listed
   project, in the site's display order — the handcrafted ones
   (source "portfolio") and those made from GitHub repositories by
   the daily synchronisation (source "github").

   Static: built with the deploy from the published files, so it
   changes when a publish (or a sync's commit) rebuilds the site.
   ============================================================ */

export const dynamic = 'force-static'

export async function GET() {
  const { doc } = await publishedSite()
  const site = deriveSite(doc)
  const projects = site.worldProjects.map((p) => {
    const repo = site.repoByProject[p.id] ?? null
    const group = projectGroup(p, repo)
    return {
      id: p.id,
      slug: p.slug,
      title: p.title,
      summary: p.shortDescription,
      group,
      groupLabel: groupLabel(group),
      year: p.year,
      language: repo?.language ?? null,
      href: `/projects/${p.slug}`,
      repository: p.repository ?? repo?.url ?? null,
      liveUrl: p.liveUrl ?? (repo ? liveUrlOf(repo) : null),
      source: repo && !repo.linked ? ('github' as const) : ('portfolio' as const),
      featured: !!p.featured,
    }
  })
  // Built with the deploy: the moment this list was made.
  return Response.json({ generatedAt: new Date().toISOString(), curated: !!site.catalog?.placements?.world, projects })
}
