import { canonicalProjects } from '../../cms/placements.ts'
import { z } from 'zod'
import { isSafeHref, isSafeSrc } from '../../cms/safe.ts'
import { CATALOG_GROUPS } from '../../cms/catalog.ts'

/* ============================================================
   WHAT THE ADMIN DECIDES

   The sync's configuration is one small revisioned document,
   `github`, in the same documents/revisions store as the blog:
   the eligibility rules, automatic sync on or off and how often,
   and per repository: included, excluded or automatic, featured,
   hidden from listings, and manual overrides of what GitHub says.

   An override is a field the admin typed. It always wins over
   GitHub, the sync never writes it, and deleting it ("restore the
   GitHub value") is the only way back. Fields GitHub manages and
   fields the admin manages therefore never mix.
   ============================================================ */

const groupIds = CATALOG_GROUPS.map((g) => g.id) as [string, ...string[]]

/** A repository-name pattern: letters, digits, . _ - and * as a wildcard. */
const pattern = z.string().min(1).max(100).regex(/^[\w.*-]+$/, 'Use letters, digits, . _ - and * as a wildcard')

export const repoOverrides = z.object({
  title: z.string().min(1).max(120).optional(),
  summary: z.string().min(1).max(600).optional(),
  image: z.string().max(2000).refine(isSafeSrc, 'Use an uploaded picture, a site path or an https address').optional(),
  imageAlt: z.string().max(300).optional(),
  liveUrl: z.string().max(2000).refine((v) => isSafeHref(v) && /^https?:\/\//i.test(v), 'Use an http(s) address').optional(),
  group: z.enum(groupIds).optional(),
}).strict()
export type RepoOverrides = z.infer<typeof repoOverrides>
export const OVERRIDE_FIELDS = ['title', 'summary', 'image', 'imageAlt', 'liveUrl', 'group'] as const

export const repoSettings = z.object({
  /** auto: the rules decide; include: always (if public); exclude: never, not even a linked project's facts. */
  mode: z.enum(['auto', 'include', 'exclude']).default('auto'),
  featured: z.boolean().default(false),
  /** Published, but left out of listings (its page still answers). */
  hidden: z.boolean().default(false),
  overrides: repoOverrides.default({}),
}).strict()
export type RepoSettings = z.infer<typeof repoSettings>

const sequence = z.array(z.string().max(120).regex(/^[a-z0-9][a-z0-9._:-]*$/i)).max(1000)
  .refine(ids => new Set(ids).size === ids.length, 'Each project can appear only once')
  .transform(canonicalProjects)

export const syncConfig = z.object({
  version: z.literal(1),
  placements: z.object({
    projects: sequence.optional(), universe: sequence.optional(),
    world: sequence.optional(), clients: sequence.optional(),
  }).strict().optional(),
  /** Sync on the schedule (the hourly cron asks; a sync runs when it is due). */
  auto: z.boolean(),
  /** How often a scheduled sync is due, in hours. */
  frequencyHours: z.number().int().min(1).max(24 * 7),
  rules: z.object({
    excludeForks: z.boolean(),
    excludeArchived: z.boolean(),
    excludeEmpty: z.boolean(),
    /** The <login>/<login> profile README repository. */
    excludeProfile: z.boolean(),
    /** No description and no README: nothing to present. */
    excludeUndocumented: z.boolean(),
    /** Name patterns of repositories that are not projects. */
    excludeNames: z.array(pattern).max(50),
  }).strict(),
  /** By repository id (GitHub's, as a string). */
  repos: z.record(z.string().regex(/^\d+$/), repoSettings),
  /** A custom order of repository ids; the rest follow, most recently pushed first. */
  order: z.array(z.number().int().positive()).max(1000),
}).strict()
export type SyncConfig = z.infer<typeof syncConfig>

export const DEFAULT_EXCLUDED_NAMES = ['homebrew-*', '*.github.io', '*-support', 'dotfiles', '.github']

export function defaultConfig(): SyncConfig {
  return {
    version: 1,
    auto: true,
    frequencyHours: 24,
    rules: { excludeForks: true, excludeArchived: true, excludeEmpty: true, excludeProfile: true, excludeUndocumented: true, excludeNames: [...DEFAULT_EXCLUDED_NAMES] },
    repos: {},
    order: [],
  }
}

/** A stored or submitted configuration, checked; unknown repository settings fall back to their defaults. */
export function parseConfig(input: unknown): SyncConfig {
  return syncConfig.parse(input)
}

/** A stored configuration read tolerantly: whatever is missing or no longer valid is the default. */
export function readConfig(input: unknown): SyncConfig {
  const parsed = syncConfig.safeParse(input)
  if (parsed.success) return parsed.data
  const d = defaultConfig()
  const o = (input ?? {}) as Partial<SyncConfig>
  const repos: SyncConfig['repos'] = {}
  for (const [id, s] of Object.entries(o.repos ?? {})) { const r = repoSettings.safeParse(s); if (r.success && /^\d+$/.test(id)) repos[id] = r.data }
  return {
    ...d,
    placements: syncConfig.shape.placements.safeParse(o.placements).data,
    auto: typeof o.auto === 'boolean' ? o.auto : d.auto,
    frequencyHours: Number.isInteger(o.frequencyHours) && o.frequencyHours! >= 1 && o.frequencyHours! <= 168 ? o.frequencyHours! : d.frequencyHours,
    rules: { ...d.rules, ...(syncConfig.shape.rules.partial().safeParse(o.rules).data ?? {}) },
    repos,
    order: Array.isArray(o.order) ? o.order.filter((n) => Number.isInteger(n) && n > 0) : [],
  }
}

export const settingsOf = (config: SyncConfig, id: number): RepoSettings => config.repos[String(id)] ?? { mode: 'auto', featured: false, hidden: false, overrides: {} }

/** `homebrew-*` matches `homebrew-tap`; case is ignored. */
export function matchesName(pattern: string, name: string): boolean {
  const re = new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i')
  return re.test(name)
}
