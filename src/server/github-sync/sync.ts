import { randomUUID } from 'node:crypto'
import siteJson from '../../../content/published/site.json' with { type: 'json' }
import { audit, SYSTEM, type Actor } from '../audit.ts'
import { env } from '../env.ts'
import { EDITOR } from '../mode.ts'
import { repoRoot } from '../git-publish.ts'
import type { PublishedCatalog } from '../../cms/catalog.ts'
import { GitHubClient, GitHubError, RateLimitError } from './client.ts'
import { buildCatalog, catalogText, wantsDetails, type BuildResult, type Handcrafted } from './build.ts'
import { confirmGone, fetchDetails, listRepos, AccountNotFoundError } from './fetch.ts'
import { CATALOG_FILE, filePublisher, githubPublisher, NotConfiguredError, sameCatalog, type Publisher } from './publish.ts'
import type { SyncConfig } from './config.ts'
import {
  acquireLease, finishRun, loadRepos, markGone, readConfigDoc, readState, releaseLease, renewLease, saveAssignments, saveDetails, saveListing, startRun, updateState,
  type RunStatus, type RunSummary, type RunTrigger, type StoredRepo, type SyncState,
} from './store.ts'

/* ============================================================
   ONE SYNCHRONISATION RUN

     1. take the lease (one run at a time, whoever starts it);
     2. list the account's public repositories (ETags: an unchanged
        listing costs nothing) and store their metadata — new ones
        added, renamed ones updated in place by id, missing ones
        confirmed gone one by one;
     3. read the details (languages, README, release, manifests) of
        the repositories that were pushed since they were last read,
        new ones first, until done, out of rate limit or out of time
        (the next run goes on from there);
     4. build the catalogue from the whole snapshot and the admin's
        settings, and publish it if it differs from what is published;
     5. record the run, release the lease.

   A run that fails before its listing is complete changes nothing
   and publishes nothing: the last good snapshot stays. Nothing a
   repository contains is ever run: README text is data.
   ============================================================ */

/** The account synchronised: GITHUB_SYNC_USER, else the owner of the site's own repository (GITHUB_REPO). */
export function syncLogin(): string {
  const explicit = env('GITHUB_SYNC_USER')?.trim()
  if (explicit && /^[A-Za-z0-9-]{1,39}$/.test(explicit)) return explicit
  const owner = env('GITHUB_REPO')?.split('/')[0]
  return owner && /^[A-Za-z0-9-]{1,39}$/.test(owner) ? owner : 'Ale-Newport'
}

/** The site's handcrafted projects (content/published/site.json, as built into this deploy). */
export function handcraftedProjects(): Handcrafted[] {
  const projects = ((siteJson as { projects?: unknown[] }).projects ?? []) as { id: string; slug: string; title: string; category?: string; repository?: string | null }[]
  return projects.map((p) => ({ id: p.id, slug: p.slug, title: p.title, category: p.category, repository: p.repository ?? null }))
}

/** The editor writes the file in its checkout; the deployed site commits it. */
export function defaultPublisher(): Publisher {
  return EDITOR ? filePublisher(`${repoRoot()}/${CATALOG_FILE}`) : githubPublisher()
}

export function defaultClient(): GitHubClient {
  return new GitHubClient({ token: env('GITHUB_SYNC_TOKEN') || null, apiUrl: env('GITHUB_API_URL') || undefined })
}

/* ---- when -------------------------------------------------------------- */

/** The scheduler (wrangler.jsonc `triggers.crons`) asks every hour at this minute. */
export const CRON_MINUTE = 17
const HOUR = 3_600_000
/** A sync that started a little after the hour is still due on the same tick the next day. */
const SLACK = 10 * 60_000

/** The first scheduler call at or after `t`. */
export function nextTick(t: number): number {
  const d = new Date(t)
  d.setUTCMinutes(CRON_MINUTE, 0, 0)
  if (d.getTime() < t) d.setUTCHours(d.getUTCHours() + 1)
  return d.getTime()
}

export function isDue(state: SyncState, config: SyncConfig, at: number): boolean {
  if (!config.auto) return false
  if (state.rateLimitedUntil && state.rateLimitedUntil > at) return false
  if (state.resume || !state.lastSuccessAt) return true
  return at >= state.lastSuccessAt + config.frequencyHours * HOUR - SLACK
}

/** When the scheduler will next start a sync, or null when automatic sync is off. */
export function nextRunAt(state: SyncState, config: SyncConfig, at: number): number | null {
  if (!config.auto) return null
  if (state.rateLimitedUntil && state.rateLimitedUntil > at) return nextTick(state.rateLimitedUntil)
  if (state.resume || !state.lastSuccessAt) return nextTick(at)
  return nextTick(Math.max(at, state.lastSuccessAt + config.frequencyHours * HOUR - SLACK))
}

/* ---- the run ----------------------------------------------------------- */

export interface SyncOptions {
  trigger: RunTrigger
  actor?: Actor
  client?: GitHubClient
  publisher?: Publisher
  handcrafted?: Handcrafted[]
  login?: string
  now?: () => number
  /** A run stops reading details after this long; the next one goes on (default 8 minutes). */
  budgetMs?: number
  leaseMs?: number
}

export type SyncOutcome =
  | { status: 'busy' }
  | { status: RunStatus; runId: string; published: string; summary: RunSummary; error: string | null }

const WEEK = 7 * 24 * HOUR
const LEASE = 15 * 60_000

const emptySummary = (): RunSummary => ({ listed: 0, added: 0, updated: 0, renamed: [], gone: [], detailsFetched: 0, detailsPending: 0, requests: 0, notModified: 0, totals: null, problems: [] })

/** Details are read again after a push, and once a week anyway (a release made without a push). */
const needsDetails = (r: StoredRepo, at: number) => !r.details || r.details.key !== r.meta.pushedAt || at - r.details.fetchedAt > WEEK

export async function runSync(o: SyncOptions): Promise<SyncOutcome> {
  const now = o.now ?? Date.now
  const owner = randomUUID()
  const leaseMs = o.leaseMs ?? LEASE
  if (!(await acquireLease(owner, leaseMs, now()))) return { status: 'busy' }
  const started = now()
  const runId = await startRun(o.trigger, o.actor?.name ?? null, started)
  const summary = emptySummary()
  const client = o.client ?? defaultClient()
  const login = o.login ?? syncLogin()
  let status: RunStatus = 'success'
  let error: string | null = null
  let published = 'skipped'
  try {
    const state = await readState()
    const { config } = await readConfigDoc()

    /* 2. the listing — all of it, or nothing changes */
    let listing
    try {
      listing = await listRepos(client, login, state.pages)
    } catch (e) {
      status = 'failed'
      error = `${(e as Error).message} Nothing was changed; the last successful snapshot stays published.`
      await updateState({ lastAttemptAt: started, rateLimitedUntil: e instanceof RateLimitError ? e.resetAt : null, rate: rateOf(client) })
      return await done()
    }
    const stored = new Map((await loadRepos()).map((r) => [r.meta.id, r]))
    for (const m of listing.fresh) {
      const was = stored.get(m.id)
      if (!was) summary.added++
      else if (was.meta.fullName !== m.fullName) summary.renamed.push({ from: was.meta.fullName, to: m.fullName })
      else if (JSON.stringify(was.meta) !== JSON.stringify(m) || was.goneAt) summary.updated++
    }
    summary.listed = listing.ids.length
    await saveListing(listing.fresh, now())

    // Missing from a complete listing: asked for by id before anything is taken off the site.
    const listed = new Set(listing.ids)
    const missing = [...stored.values()].filter((r) => !r.goneAt && !listed.has(r.meta.id))
    const gone: number[] = []
    let stop: string | null = null
    for (const r of missing) {
      try {
        const answer = await confirmGone(client, r.meta.id, login)
        if (answer === true) { gone.push(r.meta.id); summary.gone.push(r.meta.fullName) }
        else await saveListing([answer], now())
      } catch (e) {
        stop = stopReason(e)
        if (!stop) summary.problems.push({ repo: r.meta.fullName, message: (e as Error).message })
        else break
      }
    }
    await markGone(gone, now())
    await updateState({ pages: listing.pages })

    /* 3. details, new repositories first, then the most recently pushed */
    const repos = await loadRepos()
    const todo = repos
      .filter((r) => wantsDetails(r, config, login) && needsDetails(r, started))
      .sort((a, b) => Number(!!a.details) - Number(!!b.details) || b.meta.pushedAt.localeCompare(a.meta.pushedAt))
    const budget = o.budgetMs ?? 8 * 60_000
    for (const r of stop ? [] : todo) {
      if (now() - started > budget) { stop = 'This run used its time; the next one goes on.'; break }
      try {
        await saveDetails(r.meta.id, await fetchDetails(client, r, now()))
        summary.detailsFetched++
      } catch (e) {
        stop = stopReason(e)
        if (stop) break
        summary.problems.push({ repo: r.meta.fullName, message: (e as Error).message })
      }
      if (summary.detailsFetched % 5 === 0 && !(await renewLease(owner, leaseMs, now()))) { stop = 'The run lost its lease.'; break }
    }
    summary.detailsPending = todo.length - summary.detailsFetched
    if (stop) { status = 'partial'; error = stop }

    /* 4. build and publish */
    const result = await rebuild({ publisher: o.publisher, handcrafted: o.handcrafted, login, at: now(), message: `content: GitHub projects synchronised (${o.trigger === 'manual' ? `Sync now by ${o.actor?.name ?? 'an admin'}` : o.trigger === 'schedule' ? 'scheduled' : 'settings changed'})` })
    published = result.published
    summary.totals = result.build.totals
    if (result.error) { status = status === 'success' ? 'partial' : status; error = [error, result.error].filter(Boolean).join(' ') }
    // Settings saved while this run held the lease: built again with them.
    if ((await readState()).rebuildWanted) {
      await updateState({ rebuildWanted: false })
      const again = await rebuild({ publisher: o.publisher, handcrafted: o.handcrafted, login, at: now(), message: 'content: GitHub project settings changed' })
      if (again.published !== 'unchanged') published = again.published
      summary.totals = again.build.totals
    }

    await updateState({
      lastAttemptAt: started,
      ...(status === 'success' ? { lastSuccessAt: started } : {}),
      resume: !!stop,
      rateLimitedUntil: client.remaining !== null && client.remaining <= 3 ? client.resetAt : null,
      rate: rateOf(client),
    })
    return await done()
  } catch (e) {
    status = 'failed'
    error = (e as Error).message || 'Unexpected error.'
    console.error('[github-sync]', e)
    await updateState({ lastAttemptAt: started, rate: rateOf(client) }).catch(() => {})
    return await done()
  } finally {
    await releaseLease(owner).catch(() => {})
  }

  async function done(): Promise<SyncOutcome> {
    summary.requests = client.requests
    summary.notModified = client.notModified
    await finishRun(runId, now(), { status, published, summary, error })
    // The activity log keeps what people did and what changed the site; quiet scheduled runs stay in the run history.
    if (o.trigger === 'manual' || published === 'committed' || published === 'written' || status === 'failed') {
      await audit(o.actor ?? SYSTEM, 'github.sync', { docId: 'github', detail: `${status}${published === 'committed' || published === 'written' ? ', catalogue published' : ''}${error ? `: ${error.slice(0, 200)}` : ''}` }).catch(() => {})
    }
    return { status, runId, published, summary, error }
  }
}

function rateOf(client: GitHubClient): SyncState['rate'] {
  return { remaining: client.remaining, resetAt: client.resetAt, authenticated: client.authenticated }
}

/** A failure that ends the run (rate limit, GitHub unreachable or down), as the reason, or null for one repository's own problem. */
function stopReason(e: unknown): string | null {
  if (e instanceof RateLimitError) return `${e.message} The next run goes on from here.`
  if (e instanceof GitHubError && (e.status === 0 || e.status >= 500 || e.status === 401)) return e.message
  if (e instanceof AccountNotFoundError) return e.message
  return null
}

/* ---- build and publish (also after the admin changes a setting) ---------- */

export interface RebuildOptions {
  publisher?: Publisher
  handcrafted?: Handcrafted[]
  login?: string
  at?: number
  message?: string
}

/**
 * Builds the catalogue from the stored snapshot and the settings in force, and publishes it when it differs from the
 * published one. No request to GitHub's API: settings changes take effect without a sync.
 */
export async function rebuild(o: RebuildOptions = {}): Promise<{ published: string; to: string | null; build: BuildResult; error: string | null }> {
  const publisher = o.publisher ?? defaultPublisher()
  const login = o.login ?? syncLogin()
  const at = o.at ?? Date.now()
  const { config } = await readConfigDoc()
  let previous: PublishedCatalog | null = null
  let readError: string | null = null
  try {
    previous = await publisher.read()
  } catch (e) {
    readError = (e as Error).message
  }
  const repos = await loadRepos()
  const build = buildCatalog({ login, config, repos, handcrafted: o.handcrafted ?? handcraftedProjects(), previous })
  // The editor may have a published catalogue but no local snapshot yet.
  // Changing its lists must not blank all the existing repository pages.
  if (!repos.length && previous?.repos.length) build.catalog.repos = previous.repos
  await saveAssignments(build.assignments)
  if (readError) return { published: publisher.configured ? 'failed' : 'not-configured', to: null, build, error: `The published catalogue could not be read: ${readError}` }
  const next: PublishedCatalog = { ...build.catalog, syncedAt: new Date(at).toISOString() }
  if (sameCatalog(previous, next)) return { published: 'unchanged', to: null, build, error: null }
  try {
    const { how, to } = await publisher.write(catalogText(next), o.message ?? 'content: GitHub projects synchronised')
    await updateState({ publishedAt: at, publishedTo: to })
    return { published: how, to, build, error: null }
  } catch (e) {
    if (e instanceof NotConfiguredError) return { published: 'not-configured', to: null, build, error: e.message }
    return { published: 'failed', to: null, build, error: `Publishing failed: ${(e as Error).message}` }
  }
}

/**
 * After a settings change: rebuild and publish now, unless a run holds the lease — then it is marked wanted, and the
 * running sync (or the scheduler's next call) does it.
 */
export async function applySettings(o: RebuildOptions & { actor: Actor }): Promise<{ published: string; to: string | null; error: string | null; queued: boolean }> {
  const owner = randomUUID()
  const at = o.at ?? Date.now()
  if (!(await acquireLease(owner, 2 * 60_000, at))) {
    await updateState({ rebuildWanted: true })
    return { published: 'queued', to: null, error: null, queued: true }
  }
  // Recorded with the runs, so the history shows every time the catalogue was published.
  const runId = await startRun('config', o.actor.name, at)
  let result: { published: string; to: string | null; error: string | null } = { published: 'failed', to: null, error: null }
  try {
    await updateState({ rebuildWanted: false })
    const r = await rebuild({ ...o, at, message: o.message ?? `content: GitHub project settings changed by ${o.actor.name}` })
    result = { published: r.published, to: r.to, error: r.error }
    const summary = { ...emptySummary(), totals: r.build.totals }
    await finishRun(runId, Date.now(), { status: r.error ? 'failed' : 'success', published: r.published, summary, error: r.error })
    return { ...result, queued: false }
  } catch (e) {
    result.error = (e as Error).message
    await finishRun(runId, Date.now(), { status: 'failed', published: 'failed', summary: null, error: result.error }).catch(() => {})
    throw e
  } finally {
    await releaseLease(owner).catch(() => {})
  }
}
