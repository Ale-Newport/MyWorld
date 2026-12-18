import type { SiteContent } from '@/cms/derive'
import type { Project } from '@/cms/schema'
import { CATALOG_GROUPS, projectGroup, type CatalogGroup, type CatalogRepo } from '@/cms/catalog'

/* ============================================================
   ATLAS — WHAT THE PLATES DRAW

   Every plate is computed from the published content, the same
   content the original design reads: nothing here is typed in for
   the design, and nothing a plate shows can disagree with a
   project's own page. Pure functions; the pages are server
   components and render their result as static markup.
   ============================================================ */

export type Field = CatalogGroup

export const FIELDS = CATALOG_GROUPS

/** The facts GitHub keeps about a project's repository, when the catalogue has them. */
export function repoOf(site: SiteContent, projectId: string): CatalogRepo | null {
  return site.repoByProject[projectId] ?? null
}

/** The field a project is filed under: the rule every design shares (src/cms/catalog.ts projectGroup). */
export function fieldOf(site: SiteContent, p: Project): Field {
  return projectGroup(p, repoOf(site, p.id))
}

export const fieldLabel = (f: Field) => FIELDS.find((g) => g.id === f)!.label

/** A shorter name where a legend or a narrow column has no room for the full one. */
export const FIELD_SHORT: Record<Field, string> = {
  'ai-ml': 'AI & ML',
  data: 'Data',
  software: 'Software',
  web: 'Web',
  mobile: 'Mobile',
  systems: 'Systems',
  games: 'Games & simulation',
  research: 'Research',
  devtools: 'Developer tools',
  other: 'Other',
}

/** A project's year as a number (the first four digits of its year or dates). */
export function yearOf(p: Project): number | null {
  const m = /(\d{4})/.exec(p.year || p.dates || '')
  return m ? Number(m[1]) : null
}

/** The languages a project is written in, largest share first: GitHub's measure when there is one, else the stack's languages. */
export function languagesOf(site: SiteContent, p: Project): { name: string; share: number | null }[] {
  const repo = repoOf(site, p.id)
  if (repo && repo.languages.length) return repo.languages.map((l) => ({ name: l.name, share: l.share }))
  const langs = new Set(site.techNodes.filter((t) => t.group === 'language').map((t) => t.name.toLowerCase()))
  return p.technologies.filter((t) => langs.has(t.toLowerCase())).map((name) => ({ name, share: null }))
}

/* ---- Plate: everything, by year and field ------------------------- */

export interface Mark {
  slug: string
  title: string
  year: number
  field: Field
  summary: string
  featured: boolean
}

export interface WorkChart {
  years: number[]
  fields: { id: Field; label: string; count: number }[]
  /** Marks keyed `${field}:${year}`, in display order. */
  cells: Record<string, Mark[]>
  total: number
  undated: number
}

export function workChart(site: SiteContent): WorkChart {
  const marks: Mark[] = []
  let undated = 0
  for (const p of site.universeProjects) {
    const year = yearOf(p)
    if (year === null) { undated++; continue }
    marks.push({ slug: p.slug, title: p.title, year, field: fieldOf(site, p), summary: p.shortDescription, featured: p.featured })
  }
  const now = new Date().getUTCFullYear()
  const first = Math.min(...marks.map((m) => m.year), now)
  const last = Math.max(...marks.map((m) => m.year), first)
  const years = Array.from({ length: last - first + 1 }, (_, i) => first + i)
  const cells: Record<string, Mark[]> = {}
  for (const m of marks) (cells[`${m.field}:${m.year}`] ??= []).push(m)
  const fields = FIELDS.map((f) => ({ id: f.id, label: f.label, count: marks.filter((m) => m.field === f.id).length })).filter((f) => f.count > 0)
  return { years, fields, cells, total: marks.length, undated }
}

/* ---- Plate: career ------------------------------------------------- */

export interface Span {
  id: string
  kind: 'work' | 'study'
  title: string
  place: string
  dates: string
  /** Months since the plate's first January. */
  from: number
  to: number
  ongoing: boolean
}

const month = (ym: string): number | null => {
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(ym)
  return m ? Number(m[1]) * 12 + (m[2] ? Number(m[2]) - 1 : 0) : null
}

export function careerSpans(site: SiteContent, today = new Date()): { spans: Span[]; startYear: number; endYear: number; nowMonth: number } {
  const now = today.getUTCFullYear() * 12 + today.getUTCMonth()
  const raw = [
    ...site.experience.map((e) => ({ id: e.id, kind: 'work' as const, title: e.role, place: e.organisation, dates: e.dates, start: month(e.start), end: month(e.end) })),
    ...site.education.map((e) => ({ id: e.id, kind: 'study' as const, title: e.degree, place: e.institution, dates: e.dates, start: month(e.start), end: month(e.end) })),
  ].filter((r) => r.start !== null)
  const startYear = Math.floor(Math.min(...raw.map((r) => r.start!)) / 12)
  const endYear = Math.floor(Math.max(...raw.map((r) => r.end ?? now), now) / 12)
  const origin = startYear * 12
  const spans = raw
    .map((r) => ({ id: r.id, kind: r.kind, title: r.title, place: r.place, dates: r.dates, from: r.start! - origin, to: (r.end ?? now) - origin + 1, ongoing: (r.end ?? now) >= now }))
    .sort((a, b) => a.from - b.from || a.kind.localeCompare(b.kind))
  return { spans, startYear, endYear, nowMonth: now - origin }
}

/* ---- Plate: tools -------------------------------------------------- */

export const TOOL_GROUPS = [
  { id: 'language', label: 'Languages' },
  { id: 'framework', label: 'Frameworks' },
  { id: 'ai', label: 'AI and machine learning' },
  { id: 'data', label: 'Data' },
  { id: 'cloud', label: 'Cloud and infrastructure' },
  { id: 'tooling', label: 'Tooling' },
  { id: 'design', label: 'Design and web' },
] as const

export function toolCounts(site: SiteContent) {
  return TOOL_GROUPS.map((g) => ({
    ...g,
    tools: site.techNodes.filter((t) => t.group === g.id && t.evidence.length > 0).map((t) => ({ id: t.id, name: t.name, count: t.evidence.length })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  })).filter((g) => g.tools.length)
}

/* ---- Plate: languages across the public repositories ------------- */

/** Each public repository counts once, divided by its own language mix; null without a catalogue. */
export function languageMix(site: SiteContent): { repos: number; languages: { name: string; share: number }[]; syncedAt: string | null } | null {
  const catalog = site.catalog
  const repos = catalog?.repos.filter((r) => r.languages.length) ?? []
  if (!catalog || repos.length < 3) return null
  const sum = new Map<string, number>()
  for (const r of repos) for (const l of r.languages) sum.set(l.name, (sum.get(l.name) ?? 0) + l.share / repos.length)
  const languages = [...sum].map(([name, share]) => ({ name, share })).sort((a, b) => b.share - a.share)
  return { repos: repos.length, languages, syncedAt: catalog.syncedAt }
}

/** When the GitHub catalogue was last synchronised, for the plates' source lines. */
export function syncedAt(site: SiteContent): string | null {
  return site.catalog?.syncedAt ?? null
}

export function formatDay(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** The projects shown as specimens on the home page: the featured ones in display order, at most six. */
export function selectedWork(site: SiteContent): SiteContent['projects'] {
  if (site.catalog?.placements?.universe) return site.universeProjects.slice(0, 6)
  const hero = site.projects.filter((p) => p.importance === 'hero')
  const rest = site.projects.filter((p) => p.importance !== 'hero' && p.featured && p.source !== 'client')
  return [...hero, ...rest].slice(0, 6)
}

/* ---- the opening's facts ------------------------------------------ */

/** What the author is doing now, read from the dates: current study and work, else the most recent role. */
export function standing(site: SiteContent, today = new Date()) {
  const now = today.getUTCFullYear() * 12 + today.getUTCMonth()
  const live = <T extends { start: string; end: string }>(r: T) => {
    const a = month(r.start), b = month(r.end)
    return a !== null && a <= now && (b === null || b >= now)
  }
  const studying = site.education.find(live) ?? null
  const working = site.experience.find(live) ?? null
  const past = [...site.experience].filter((e) => (month(e.end) ?? Infinity) < now).sort((a, b) => (month(b.end) ?? 0) - (month(a.end) ?? 0))[0] ?? null
  return { studying, working, recently: working ? null : past }
}

/** A screenshot's AVIF twin (every client screenshot is published in both formats). */
export const avifOf = (src: string) => (/\.webp$/.test(src) ? src.replace(/\.webp$/, '.avif') : null)

/** A contact entry the author has not published yet (the CV before its file exists): named, not linked. */
export const onRequest = (c: SiteContent['contact'][number]) => c.id === 'cv' && c.dataStatus === 'placeholder'

/** Who a project was made for, when that is not the author alone. */
export function madeFor(p: Project): string | null {
  if (p.source === 'personal') return null
  return p.organisation ?? (p.source === 'university' ? 'University coursework' : null)
}
