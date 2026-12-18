import published from '../../content/published/github.json' with { type: 'json' }
import { publicRepoId } from '@/cms/placements'
import type { CatalogRepo, LightCatalog, PublishedCatalog } from '@/cms/catalog'

/* ============================================================
   THE PUBLISHED GITHUB CATALOGUE, FOR THE PAGES

   content/published/github.json, written by the daily GitHub
   synchronisation (server/github-sync) and built into each deploy
   like site.json: no page ever asks GitHub anything.

   Every page's site document carries the LIGHT copy (server/site.ts
   attaches it): the facts, without READMEs and feature lists, which
   only a project's own page shows and reads from here, on the
   server. A missing or malformed file is an empty catalogue.
   ============================================================ */

let full: PublishedCatalog | null | undefined
let light: LightCatalog | null | undefined

export function publishedCatalog(): PublishedCatalog | null {
  if (full === undefined) {
    const c = published as unknown as PublishedCatalog
    full = c && c.version === 1 && Array.isArray(c.repos) ? c : null
  }
  return full
}

/** What every page carries: no README, no feature lines (a project's page reads those with `repoPage`). */
export function lightCatalog(): LightCatalog | null {
  if (light === undefined) {
    const c = publishedCatalog()
    light = c ? { placements: c.placements, account: c.account, syncedAt: c.syncedAt, repos: c.repos.map((r) => { const repo: CatalogRepo & { readme?: string | null } = { ...r, features: [] }; delete repo.readme; return repo }) } : null
  }
  return light
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The README without the picture the page already shows as its hero (the README's first one), so it is not shown twice. */
function withoutHero(readme: string, src: string | undefined): string {
  if (!src) return readme
  const image = `!\\[[^\\]]*\\]\\(${escape(src)}(?:\\s+"[^"]*")?\\)`
  const once = new RegExp(`^[ \\t]*(?:\\[${image}\\]\\([^)\\s]*\\)|${image})[ \\t]*$\\n?`, 'm')
  return readme.replace(once, '').replace(/^\s+/, '')
}

const pages = new Map<string, (CatalogRepo & { readme: string | null }) | null>()

/** A project page's GitHub material: the README (sanitised Markdown) and the feature lines, by site project id. */
export function repoPage(projectId: string): (CatalogRepo & { readme: string | null }) | null {
  if (!pages.has(projectId)) {
    const repo = publishedCatalog()?.repos.find((r) => r.projectId === projectId || publicRepoId(r.id) === projectId) ?? null
    pages.set(projectId, repo && repo.readme ? { ...repo, readme: withoutHero(repo.readme, repo.image?.src) } : repo)
  }
  return pages.get(projectId)!
}
