import { categoryGroup, repoKey, type CatalogGroup, type CatalogRepo, type PublishedCatalog } from '../../cms/catalog.ts'
import { matchesName, settingsOf, type SyncConfig } from './config.ts'
import { classify, features, firstImage, firstParagraph, plain, readmeTitle, sanitiseReadme, slugify, stackText, technologies, titleOf } from './extract.ts'
import type { StoredRepo, Totals } from './store.ts'

/* ============================================================
   FROM THE SNAPSHOT TO THE CATALOGUE — pure, deterministic

   The same snapshot, settings and handcrafted projects always give
   the same catalogue, byte for byte, so an unchanged GitHub account
   publishes nothing.

   For every repository the builder decides one of:
     published  on the site (its own page, or a handcrafted one's facts)
     hidden     published, but left out of listings
     excluded   by a rule or by the admin, with the reason
     pending    eligible, but its README and languages have not been
                read yet (rate limit): it appears once they have
     gone       no longer public: removed from the site at once

   A repository whose URL (or the id it was linked by before a
   rename) is a handcrafted project's `repository` is LINKED: that
   project keeps every word, picture and page it has, and only
   gains the repository's facts. Any other eligible repository
   becomes a project of its own at /projects/<slug>, `gh-<slug>`,
   where the slug is given once and kept through renames.
   ============================================================ */

export interface Handcrafted {
  id: string
  slug: string
  title: string
  /** The site document's category: a linked repository is filed by it, never re-filed by the classifier. */
  category?: string
  repository?: string | null
}

export type VerdictStatus = 'published' | 'hidden' | 'excluded' | 'pending' | 'gone'

export interface Verdict {
  id: number
  status: VerdictStatus
  reason: string | null
  /** The handcrafted project it lends its facts to. */
  linkedTo: string | null
  /** What the catalogue shows for it (with overrides) and what GitHub alone says (without), for the admin. */
  shown: Pick<CatalogRepo, 'title' | 'summary' | 'group' | 'image' | 'homepage'> | null
  github: Pick<CatalogRepo, 'title' | 'summary' | 'group' | 'image' | 'homepage'> | null
  slug: string | null
  projectId: string | null
  technologies: string[]
  features: string[]
  scores: Partial<Record<CatalogGroup, number>>
}

export interface BuildResult {
  catalog: Omit<PublishedCatalog, 'syncedAt'>
  verdicts: Verdict[]
  /** Addresses and links to keep in the snapshot (only those that changed). */
  assignments: { id: number; slug: string | null; linkedTo: string | null }[]
  totals: Totals
}

/**
 * Why the rules leave a repository out, or null. `include` and `exclude` settings come before the rules. A repository a
 * handcrafted project describes (`linked`) is documented by that project.
 */
export function ruleReason(repo: StoredRepo, config: SyncConfig, login: string, linked = false): string | null {
  const m = repo.meta
  const r = config.rules
  if (r.excludeProfile && m.name.toLowerCase() === login.toLowerCase()) return 'Profile README repository'
  if (r.excludeForks && m.fork) return 'Fork of another repository'
  if (r.excludeArchived && (m.archived || m.disabled)) return 'Archived on GitHub'
  if (r.excludeEmpty && m.size === 0) return 'Empty repository'
  const pattern = r.excludeNames.find((p) => matchesName(p, m.name))
  if (pattern) return `Not a project (name matches “${pattern}”)`
  if (r.excludeUndocumented && !linked && repo.details && !m.description?.trim() && !hasReadmeText(repo)) return repo.details.readme ? 'No description, and the README has no text beyond its title' : 'No description and no README'
  return null
}

/** A README with something to read besides its title. */
function hasReadmeText(repo: StoredRepo): boolean {
  const raw = repo.details?.readme?.raw.trim()
  if (!raw) return false
  return !!sanitiseReadme(raw, { fullName: repo.meta.fullName, branch: repo.meta.defaultBranch || 'HEAD', path: repo.details!.readme!.path }).trim()
}

/** Whether the details (languages, README…) are worth fetching: not when the repository is left out anyway. */
export function wantsDetails(repo: StoredRepo, config: SyncConfig, login: string): boolean {
  if (repo.goneAt) return false
  const mode = settingsOf(config, repo.meta.id).mode
  if (mode === 'exclude') return false
  if (mode === 'include') return true
  // The README is what tells whether an undocumented repository is a project: the other rules need no details.
  const r = ruleReason({ ...repo, details: null }, config, login)
  return r === null
}

/** What a repository's own metadata and README say, before any override. */
export function describe(repo: StoredRepo) {
  const m = repo.meta
  const raw = repo.details?.readme?.raw ?? ''
  const readme = raw ? sanitiseReadme(raw, { fullName: m.fullName, branch: m.defaultBranch || 'HEAD', path: repo.details!.readme!.path }) : ''
  const intro = readme ? firstParagraph(readme) : null
  const techs = technologies({ languages: repo.details?.languages ?? [], topics: m.topics, dependencies: repo.details?.dependencies ?? [], stack: readme ? stackText(readme) : '' })
  const { group, scores } = classify({ name: m.name, topics: m.topics, technologies: techs, description: m.description, intro: intro ? plain(intro) : null, language: m.language })
  const title = titleOf(m.name, raw ? readmeTitle(raw) : null)
  const description = m.description?.trim() ? m.description.trim() : null
  const summary = description ?? (intro ? plain(intro) : null) ?? `${m.language ? `A ${m.language} project` : 'A project'} on GitHub.`
  const image = readme ? firstImage(readme) : null
  return { readme: readme || null, title, summary, group, scores, technologies: techs, features: readme ? features(readme) : [], image: image ? { src: image.src, alt: image.alt || title } : null }
}

/** `name`, `name-2`, `name-3` … the first not taken. */
function freeSlug(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`
}

export interface BuildInput {
  login: string
  config: SyncConfig
  repos: StoredRepo[]
  handcrafted: Handcrafted[]
  /** The catalogue published now: a repository whose details are not read yet keeps its published entry. */
  previous?: PublishedCatalog | null
}

export function buildCatalog({ login, config, repos, handcrafted, previous = null }: BuildInput): BuildResult {
  const byProjectId = new Map(handcrafted.map((p) => [p.id, p]))
  const byRepoUrl = new Map<string, Handcrafted>()
  for (const p of handcrafted) { const k = repoKey(p.repository); if (k && !byRepoUrl.has(k)) byRepoUrl.set(k, p) }
  const before = new Map((previous?.repos ?? []).map((r) => [r.id, r]))
  // Addresses a repository may not take: the handcrafted projects' (and `gh-<slug>` ids one of them might use).
  const taken = new Set<string>(handcrafted.map((p) => p.slug))
  for (const p of handcrafted) if (p.id.startsWith('gh-')) taken.add(p.id.slice(3))

  // Oldest first: an address given earlier stays with its repository (excluded for now or not) when two would want it.
  // A repository without one yet keeps the address the published catalogue gives it (a fresh database, same pages).
  const ordered = [...repos].sort((a, b) => a.firstSeenAt - b.firstSeenAt || a.meta.id - b.meta.id)
  const slugOf = (r: StoredRepo) => r.slug ?? (before.get(r.meta.id)?.linked === false ? before.get(r.meta.id)!.slug : null)
  const owner = new Map<string, number>()
  for (const r of ordered) { const slug = slugOf(r); if (slug && !r.goneAt && !taken.has(slug) && !owner.has(slug)) owner.set(slug, r.meta.id) }
  for (const slug of owner.keys()) taken.add(slug)

  const verdicts: Verdict[] = []
  const entries: (CatalogRepo & { readme: string | null })[] = []
  const assignments = new Map<number, { id: number; slug: string | null; linkedTo: string | null }>()
  const linkedTaken = new Set<string>()
  const assign = (repo: StoredRepo, slug: string | null, linkedTo: string | null) => {
    if (slug !== repo.slug || linkedTo !== repo.linkedTo) assignments.set(repo.meta.id, { id: repo.meta.id, slug, linkedTo })
  }

  for (const repo of ordered) {
    const m = repo.meta
    const s = settingsOf(config, m.id)
    // Linked: the project it was linked to (survives renames), else the one naming its URL.
    let hand = repo.linkedTo ? byProjectId.get(repo.linkedTo) ?? null : null
    if (!hand) hand = byRepoUrl.get(repoKey(m.url) ?? '') ?? null
    if (hand && linkedTaken.has(hand.id)) hand = null
    const base: Verdict = { id: m.id, status: 'excluded', reason: null, linkedTo: hand?.id ?? null, shown: null, github: null, slug: null, projectId: null, technologies: [], features: [], scores: {} }

    if (repo.goneAt) { verdicts.push({ ...base, status: 'gone', reason: 'No longer public on GitHub (deleted, made private or transferred)' }); continue }
    const rule = s.mode === 'include' ? null : s.mode === 'exclude' ? 'Excluded by you' : ruleReason(repo, config, login, !!hand)
    if (rule) { verdicts.push({ ...base, reason: rule }); assign(repo, repo.slug, hand?.id ?? null); continue }
    const old = before.get(m.id) ?? null
    if (!repo.details && !old) { verdicts.push({ ...base, status: 'pending', reason: 'Waiting for its README and languages (the next sync reads them)' }); assign(repo, repo.slug, hand?.id ?? null); continue }

    // Its address: the handcrafted project's, or its own, given once.
    let slug: string
    let projectId: string
    if (hand) {
      linkedTaken.add(hand.id)
      slug = hand.slug
      projectId = hand.id
    } else {
      const mine = slugOf(repo)
      slug = mine && owner.get(mine) === m.id ? mine : freeSlug(slugify(m.name), taken)
      taken.add(slug)
      projectId = `gh-${slug}`
    }
    assign(repo, hand ? repo.slug : slug, hand?.id ?? null)

    // What GitHub says: read from the details, or — until they are read — as last published.
    const d = repo.details ? describe(repo) : null
    const github = d
      ? { title: d.title, summary: d.summary, group: d.group, image: d.image, homepage: m.homepage }
      : { title: old!.title, summary: old!.summary, group: old!.group, image: old!.image, homepage: old!.homepage }
    const o = s.overrides
    // A handcrafted project keeps its own filing; the admin's explicit choice is the one thing that changes it.
    const filed = hand?.category ? categoryGroup(hand.category) : null
    if (filed) github.group = filed
    const shown = {
      title: o.title ?? github.title,
      summary: o.summary ?? github.summary,
      group: (o.group as CatalogGroup | undefined) ?? github.group,
      image: o.image ? { src: o.image, alt: o.imageAlt ?? o.title ?? github.title } : github.image,
      homepage: o.liveUrl ?? github.homepage,
    }
    const techs = d ? d.technologies : old!.technologies
    const feats = d ? d.features : old!.features

    entries.push({
      id: m.id,
      name: m.name,
      fullName: m.fullName,
      url: m.url,
      homepage: shown.homepage,
      description: m.description,
      createdAt: m.createdAt,
      pushedAt: m.pushedAt,
      updatedAt: m.updatedAt,
      language: m.language,
      languages: repo.details ? repo.details.languages : old!.languages,
      topics: m.topics,
      stars: m.stars,
      forks: m.forks,
      watchers: m.watchers,
      openIssues: m.openIssues,
      license: m.license,
      release: repo.details ? repo.details.release : old!.release,
      group: shown.group,
      ...(o.group ? { groupByAdmin: true as const } : {}),
      technologies: techs,
      features: feats,
      image: shown.image,
      projectId,
      slug,
      linked: !!hand,
      title: hand ? hand.title : shown.title,
      summary: shown.summary,
      featured: s.featured,
      order: 0,
      hidden: s.hidden,
      // A handcrafted project has its own words: the README is only carried for the pages built from it.
      readme: hand ? null : d ? d.readme : old!.readme,
    })
    verdicts.push({
      ...base,
      status: s.hidden ? 'hidden' : 'published',
      reason: d ? null : 'Shown as last published until the next sync reads its README',
      shown, github, slug, projectId, technologies: techs, features: feats, scores: d?.scores ?? {},
    })
  }

  // The admin's order first, then the most recently pushed.
  const rank = new Map(config.order.map((id, i) => [id, i]))
  entries.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || b.pushedAt.localeCompare(a.pushedAt) || a.id - b.id)
  entries.forEach((e, i) => { e.order = i })

  const count = (st: VerdictStatus) => verdicts.filter((v) => v.status === st).length
  const totals: Totals = {
    discovered: verdicts.filter((v) => v.status !== 'gone').length,
    published: entries.filter((e) => !e.hidden && !e.linked).length,
    linked: entries.filter((e) => e.linked).length,
    hidden: count('hidden'),
    excluded: count('excluded'),
    pending: count('pending'),
    gone: count('gone'),
  }
  return { catalog: { version: 1, ...(config.placements ? { placements: config.placements } : {}), account: { login, url: `https://github.com/${login}` }, repos: entries }, verdicts, assignments: [...assignments.values()], totals }
}

/** The text of the published file: stable key order, two-space indent, a final newline. */
export function catalogText(catalog: PublishedCatalog): string {
  return JSON.stringify(catalog, null, 2) + '\n'
}
