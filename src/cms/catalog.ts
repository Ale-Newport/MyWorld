/* ============================================================
   THE GITHUB PROJECT CATALOGUE — shared contract

   The daily GitHub synchronisation (server/github-sync) publishes
   content/published/github.json: every eligible public repository,
   with the presentation decisions of the admin (inclusion, featured,
   order, overrides) already applied. The public site never calls
   GitHub: it reads that file at build, like site.json.

   Both website designs and /world read the catalogue through the
   site content (cms/derive.ts): a repository that has a handcrafted
   project (matched by its GitHub id or repository URL) only lends
   it its facts (stars, languages, release…) and never replaces a
   word of it; a repository without one becomes a project of its
   own, built from its metadata and README only.

   Client-safe: types and pure functions, no I/O.
   ============================================================ */

/** The groups projects are filed under (finer than the site document's own `category`). */
export const CATALOG_GROUPS = [
  { id: 'ai-ml', label: 'Artificial Intelligence & Machine Learning' },
  { id: 'data', label: 'Data Engineering' },
  { id: 'software', label: 'Software Engineering' },
  { id: 'web', label: 'Web Development' },
  { id: 'mobile', label: 'Mobile Applications' },
  { id: 'systems', label: 'Systems Programming' },
  { id: 'games', label: 'Games & Simulations' },
  { id: 'research', label: 'Research' },
  { id: 'devtools', label: 'Developer Tools' },
  { id: 'other', label: 'Other' },
] as const
export type CatalogGroup = (typeof CATALOG_GROUPS)[number]['id']

/** What a repository contributes to the site, as published. Everything here comes from GitHub or an admin override. */
export interface CatalogRepo {
  /** GitHub's stable repository id: the external key (a rename keeps it). */
  id: number
  name: string
  fullName: string
  url: string
  homepage: string | null
  description: string | null
  /** ISO dates. */
  createdAt: string
  pushedAt: string
  updatedAt: string
  language: string | null
  /** Share of the code, 0..1, largest first. */
  languages: { name: string; share: number }[]
  topics: string[]
  stars: number
  forks: number
  watchers: number
  openIssues: number
  license: { spdx: string | null; name: string } | null
  release: { tag: string; name: string | null; url: string; publishedAt: string } | null
  group: CatalogGroup
  /** Set when the admin chose the group (it then wins even for a handcrafted project). */
  groupByAdmin?: true
  /** Technologies named by the repository (languages, topics, manifest and README evidence); never guessed. */
  technologies: string[]
  /** Feature lines taken verbatim from the README's features section, when it has one. */
  features: string[]
  /** A picture from the README (absolute https) or an admin override; null when there is none. */
  image: { src: string; alt: string } | null
  /* ---- presentation, already decided ---- */
  /** The site project this repository is shown as: a handcrafted one's id when linked, else `gh-<slug>`. */
  projectId: string
  /** Stable once assigned: a rename never changes a published address. */
  slug: string
  /** A handcrafted project in site.json describes this repository (its words win). */
  linked: boolean
  title: string
  summary: string
  featured: boolean
  order: number
  /** Published but left out of listings (its page still answers). */
  hidden: boolean
}

/** The published file. `readme` is kept out of the light copy every page carries. */
export interface PublishedCatalog {
  placements?: import('./placements.ts').Placements
  version: 1
  account: { login: string; url: string }
  /** Last successful synchronisation (ISO), null before the first. */
  syncedAt: string | null
  repos: (CatalogRepo & { readme: string | null })[]
}

/** The copy of the catalogue the site document carries to every page (no READMEs). */
export interface LightCatalog {
  placements?: import('./placements.ts').Placements
  account: { login: string; url: string }
  syncedAt: string | null
  repos: CatalogRepo[]
}

export const groupLabel = (id: string): string => CATALOG_GROUPS.find((g) => g.id === id)?.label ?? 'Other'

export const isCatalogGroup = (v: unknown): v is CatalogGroup => typeof v === 'string' && CATALOG_GROUPS.some((g) => g.id === v)

/** The catalogue a document carries (attached by server/site.ts), read tolerantly: a missing or malformed one is none. */
export function readCatalog(doc: unknown): LightCatalog | null {
  const c = (doc as { catalog?: LightCatalog } | null)?.catalog
  return c && Array.isArray(c.repos) ? c : null
}

/** A technology's name reduced for matching ("Next.js" = "nextjs" = "NextJS"; "C++" and "C#" stay apart from "C"). */
export const techKey = (name: string): string => name.toLowerCase().replace(/[^a-z0-9+#]+/g, '')

/** `https://github.com/Owner/Name(.git)(/)` → `owner/name`; anything else → null. */
export function repoKey(url: string | null | undefined): string | null {
  const m = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec((url ?? '').trim())
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null
}

/** The site document's coarser category for a catalogue group (the original design files projects under it). */
const CATEGORY: Record<CatalogGroup, 'ai-ml' | 'software' | 'web' | 'mobile' | 'data' | 'experiment'> = {
  'ai-ml': 'ai-ml', data: 'data', software: 'software', web: 'web', mobile: 'mobile',
  systems: 'software', games: 'experiment', research: 'experiment', devtools: 'software', other: 'software',
}

/** At most `max` characters, cut at a word and marked, never mid-word. */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const at = cut.lastIndexOf(' ')
  return `${(at > 0 ? cut.slice(0, at) : cut).replace(/[\s,;:.–—-]+$/, '')}…`
}

const year = (iso: string) => (/^\d{4}/.exec(iso)?.[0] ?? '')

/** A homepage that is a page of the site itself or a GitHub page (releases, the repository) is not a live demo. */
export function liveUrlOf(repo: Pick<CatalogRepo, 'homepage'>): string | null {
  const h = repo.homepage?.trim()
  if (!h || !/^https?:\/\//i.test(h)) return null
  try {
    return new URL(h).hostname.toLowerCase() === 'github.com' ? null : h
  } catch {
    return null
  }
}

/**
 * A repository that has no handcrafted project, as a project of the site document's shape: everything in it is the
 * repository's own metadata or README (or an admin's override, already applied to `repo`). Nothing is invented: what
 * GitHub does not say is left empty.
 */
export function projectFromRepo(repo: CatalogRepo, order: number) {
  const created = year(repo.createdAt)
  const pushed = year(repo.pushedAt)
  const live = liveUrlOf(repo)
  const release = repo.release && /^https:\/\//.test(repo.release.url) ? [{ label: `Release ${repo.release.tag}`, href: repo.release.url }] : []
  const createdAt = Date.parse(repo.createdAt)
  // Where on the 2018 → 2028 line the work started; only a coarse hint for the layouts that use it.
  const timelinePosition = Number.isFinite(createdAt) ? Math.min(1, Math.max(0, (createdAt - Date.UTC(2018, 0, 1)) / (Date.UTC(2028, 0, 1) - Date.UTC(2018, 0, 1)))) : 1
  return {
    id: repo.projectId,
    slug: repo.slug,
    title: repo.title,
    year: created || pushed,
    ...(created && pushed && created !== pushed ? { dates: `${created}–${pushed}` } : {}),
    source: 'personal' as const,
    category: CATEGORY[repo.group] ?? 'software',
    subcategory: groupLabel(repo.group),
    importance: repo.featured ? ('featured' as const) : ('archive' as const),
    shortDescription: clip(repo.summary, 200),
    description: repo.summary,
    verifiedFacts: repo.features,
    metrics: [],
    technologies: repo.technologies,
    repository: repo.url,
    ...(live ? { liveUrl: live } : {}),
    timelinePosition,
    presentation: { type: 'static' as const, motionComponent: 'GenericProjectMotion' as const, concept: '', interaction: '', duration: 0 },
    assets: { screenshots: repo.image ? [repo.image.src] : [], videos: [], models: [], textures: [], audio: [] },
    assetStatus: repo.image ? ('real' as const) : ('none-required' as const),
    dataStatus: 'verified' as const,
    privateSource: false,
    featured: repo.featured,
    status: 'published' as const,
    hidden: repo.hidden,
    order,
    links: release,
    seo: { description: clip(repo.summary, 320), ...(repo.image ? { image: repo.image.src } : {}) },
    sections: [],
  }
}

/**
 * The site document's categories as catalogue groups: how a handcrafted project is filed. `3d` names a medium, not a
 * field (a rigged iOS app, a WebGL site): it has no group of its own, and the repository's evidence decides.
 */
const FROM_CATEGORY: Record<string, CatalogGroup> = {
  'ai-ml': 'ai-ml', software: 'software', web: 'web', mobile: 'mobile', data: 'data', university: 'research', experiment: 'research', 'client-work': 'web',
}
export const categoryGroup = (category: string): CatalogGroup | null => FROM_CATEGORY[category] ?? null

/**
 * A site project's group. A handcrafted project is filed by its own category — the classifier never re-files it — unless
 * the admin chose a group for its repository in the GitHub page (or its category is `3d`, which only the repository's
 * evidence can file). A project made from a repository has the group the sync gave it (the rule table in
 * server/github-sync/extract.ts, or the admin's choice).
 */
export function projectGroup(project: { category: string }, repo?: Pick<CatalogRepo, 'group' | 'linked' | 'groupByAdmin'> | null): CatalogGroup {
  if (repo && (!repo.linked || repo.groupByAdmin)) return repo.group
  return categoryGroup(project.category) ?? repo?.group ?? 'other'
}
