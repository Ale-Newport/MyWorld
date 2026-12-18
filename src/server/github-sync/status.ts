import siteJson from '../../../content/published/site.json' with { type: 'json' }
import { canListRepoOnly, defaultShows, publicRepoId, type Choice, type Placements } from '../../cms/placements.ts'
import { CATALOG_GROUPS, type PublishedCatalog } from '../../cms/catalog.ts'
import { env } from '../env.ts'
import { EDITOR } from '../mode.ts'
import { buildCatalog, type Verdict } from './build.ts'
import { settingsOf, type RepoSettings, type SyncConfig } from './config.ts'
import { defaultPublisher, handcraftedProjects, isDue, nextRunAt, syncLogin, CRON_MINUTE } from './sync.ts'
import { leaseHolder, listRuns, loadRepos, readConfigDoc, readState, type RepoMeta, type RunRecord, type SyncState, type Totals } from './store.ts'

/* ============================================================
   WHAT THE ADMIN'S GITHUB PAGE SHOWS

   Everything from the store and the settings, and the catalogue the
   builder would publish from them — no request to GitHub: opening
   the page costs nothing against any limit. Secrets are reported as
   set or not, never shown.
   ============================================================ */

export interface RepoView {
  meta: RepoMeta
  goneAt: number | null
  firstSeenAt: number
  detailsAt: number | null
  hasReadme: boolean
  verdict: Verdict
  /** The handcrafted project it lends its facts to. */
  linkedTitle: string | null
  settings: RepoSettings
}

export interface SyncStatus {
  account: { login: string; url: string }
  mode: 'editor' | 'deployed'
  connection: { authenticated: boolean; rate: SyncState['rate'] }
  publishing: { target: string; configured: boolean }
  scheduler: { cron: string; secretSet: boolean; lastCallAt: number | null }
  choices: Choice[]
  defaults: Required<Placements>
  config: SyncConfig
  revision: string | null
  state: Pick<SyncState, 'lastSuccessAt' | 'lastAttemptAt' | 'resume' | 'rateLimitedUntil' | 'publishedAt' | 'publishedTo' | 'rebuildWanted'>
  due: boolean
  nextRunAt: number | null
  running: { until: number } | null
  totals: Totals
  repos: RepoView[]
  runs: RunRecord[]
  groups: typeof CATALOG_GROUPS
}

export async function syncStatus({ previous = null }: { previous?: PublishedCatalog | null } = {}): Promise<SyncStatus> {
  const login = syncLogin()
  const [{ config, revision }, state, stored, runs, holder] = await Promise.all([readConfigDoc(), readState(), loadRepos(), listRuns(30), leaseHolder()])
  const handcrafted = handcraftedProjects()
  const build = buildCatalog({ login, config, repos: stored, handcrafted, previous })
  const catalogue = !stored.length && previous ? previous.repos : build.catalog.repos
  const linked = new Map(catalogue.filter(r => r.linked).map(r => [r.projectId, r]))
  const choices: Choice[] = siteJson.projects
    .filter(p => p.status === 'published' && !p.hidden && !linked.get(p.id)?.hidden)
    .sort((a, b) => a.order - b.order)
    .map(p => ({ id: p.id, title: p.title, source: p.source, repository: linked.get(p.id)?.name }))
  for (const r of catalogue) {
    if (r.hidden || r.linked || choices.some(p => p.id === r.projectId)) continue
    choices.push({ id: r.projectId, title: r.title, source: 'github', repository: r.name })
  }
  const ids = choices.map(p => p.id)
  // Only show these as options, never include them in an automatic selection.
  for (const r of catalogue) {
    if (canListRepoOnly(siteJson.projects.find(p => p.id === r.projectId), r)) {
      choices.push({ id: publicRepoId(r.id), title: r.name, source: 'GitHub only' })
    }
  }
  const defaults = {
    projects: defaultShows(siteJson.journeys.projects.sections, new Set(ids)),
    universe: ids, world: ids, clients: siteJson.collections['pansofia.gallery'],
  }
  const verdicts = new Map(build.verdicts.map((v) => [v.id, v]))
  const titles = new Map(handcrafted.map((p) => [p.id, p.title]))
  const publisher = defaultPublisher()
  const at = Date.now()
  const order = new Map(build.catalog.repos.map((r) => [r.id, r.order]))
  const repos: RepoView[] = stored
    .map((r) => {
      const verdict = verdicts.get(r.meta.id)!
      return {
        meta: r.meta,
        goneAt: r.goneAt,
        firstSeenAt: r.firstSeenAt,
        detailsAt: r.details?.fetchedAt ?? null,
        hasReadme: !!r.details?.readme?.raw.trim(),
        verdict,
        linkedTitle: verdict.linkedTo ? titles.get(verdict.linkedTo) ?? null : null,
        settings: settingsOf(config, r.meta.id),
      }
    })
    // Published in the catalogue's order, then the rest by name.
    .sort((a, b) => (order.get(a.meta.id) ?? Infinity) - (order.get(b.meta.id) ?? Infinity) || a.meta.name.localeCompare(b.meta.name))
  return {
    choices, defaults,
    account: { login, url: `https://github.com/${login}` },
    mode: EDITOR ? 'editor' : 'deployed',
    connection: { authenticated: !!env('GITHUB_SYNC_TOKEN'), rate: state.rate },
    publishing: { target: publisher.target, configured: publisher.configured },
    scheduler: { cron: `${CRON_MINUTE} * * * *`, secretSet: (env('CRON_SECRET')?.length ?? 0) >= 32, lastCallAt: state.lastScheduledCallAt },
    config,
    revision,
    state: { lastSuccessAt: state.lastSuccessAt, lastAttemptAt: state.lastAttemptAt, resume: state.resume, rateLimitedUntil: state.rateLimitedUntil, publishedAt: state.publishedAt, publishedTo: state.publishedTo, rebuildWanted: state.rebuildWanted },
    due: isDue(state, config, at),
    nextRunAt: nextRunAt(state, config, at),
    running: holder ? { until: holder.until } : null,
    totals: build.totals,
    repos,
    runs,
    groups: CATALOG_GROUPS,
  }
}
