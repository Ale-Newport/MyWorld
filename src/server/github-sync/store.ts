import { randomUUID } from 'node:crypto'
import { db, tx } from '../db.ts'
import { BLOG_MEDIA } from '../blog.ts'
import { prune, publishedRevision, saveDraft, seed, head } from '../revisions.ts'
import type { Actor } from '../audit.ts'
import { defaultConfig, readConfig, type SyncConfig } from './config.ts'

/* ============================================================
   WHAT THE SYNC KEEPS (the content database: Supabase Postgres in
   production, SQLite on this machine — supabase/migrations/
   20261208000000_github_sync.sql and db.ts hold the schema)

   github_repos       the last successful snapshot of every public
                      repository ever seen, by GitHub's stable id:
                      its metadata, the details fetched for its last
                      push (languages, README, latest release,
                      manifest dependencies, with their ETags), the
                      address it was given, and `gone_at` once it
                      stops being public. A failed or partial run
                      never removes anything from it.
   github_sync_runs   one row per run: when, why, how it ended,
                      what it found, what went wrong.
   github_sync_state  small named values: the run lease (`lock`),
                      and `state` (listing ETags, when the last
                      successful run was, whether work is left).

   The admin's decisions are the revisioned document `github`
   (config.ts), in the same documents/revisions store as the blog.
   ============================================================ */

export interface RepoMeta {
  id: number
  name: string
  fullName: string
  owner: string
  url: string
  homepage: string | null
  description: string | null
  fork: boolean
  archived: boolean
  disabled: boolean
  isTemplate: boolean
  /** KB, as GitHub reports it; 0 for an empty repository. */
  size: number
  defaultBranch: string | null
  createdAt: string
  pushedAt: string
  updatedAt: string
  language: string | null
  topics: string[]
  stars: number
  forks: number
  watchers: number
  openIssues: number
  license: { spdx: string | null; name: string } | null
}

export interface RepoDetails {
  /** The push these details were read at (`pushedAt`). */
  key: string
  fetchedAt: number
  languages: { name: string; share: number }[]
  readme: { raw: string; path: string } | null
  release: { tag: string; name: string | null; url: string; publishedAt: string } | null
  /** Package names from the manifests at the repository's root. */
  dependencies: string[]
  /** ETags of the detail requests, by kind. */
  etags: Record<string, string>
}

export interface StoredRepo {
  meta: RepoMeta
  details: RepoDetails | null
  /** The address given to it (its own page), once it has been published. */
  slug: string | null
  /** The handcrafted project it was linked to (site.json id). */
  linkedTo: string | null
  firstSeenAt: number
  goneAt: number | null
}

export interface SyncState {
  /** ETag, repository ids and the next page of each listing page, by page URL. */
  pages: { url: string; etag: string | null; ids: number[]; next: string | null }[]
  lastSuccessAt: number | null
  lastAttemptAt: number | null
  /** The last run stopped early (rate limit, time): the next one goes on, whatever the frequency. */
  resume: boolean
  /** GitHub said when the budget comes back; nothing is due before. */
  rateLimitedUntil: number | null
  /** The last time the scheduler (Cloudflare cron) asked: proof that it runs. */
  lastScheduledCallAt: number | null
  /** When the catalogue was last written. */
  publishedAt: number | null
  /** Where it went: a commit URL, or the file written in the editor. */
  publishedTo: string | null
  /** The rate limit as last seen. */
  rate: { remaining: number | null; resetAt: number | null; authenticated: boolean } | null
  /** Settings changed while a run held the lease: the catalogue is to be rebuilt. */
  rebuildWanted: boolean
}

const EMPTY_STATE: SyncState = { pages: [], lastSuccessAt: null, lastAttemptAt: null, resume: false, rateLimitedUntil: null, lastScheduledCallAt: null, publishedAt: null, publishedTo: null, rate: null, rebuildWanted: false }

/* ---- the snapshot --------------------------------------------------- */

type RepoRow = { id: number; meta: string; details: string | null; slug: string | null; linked_to: string | null; first_seen_at: number; gone_at: number | null }

function fromRow(row: RepoRow): StoredRepo {
  return {
    meta: JSON.parse(row.meta) as RepoMeta,
    details: row.details ? (JSON.parse(row.details) as RepoDetails) : null,
    slug: row.slug ?? null,
    linkedTo: row.linked_to ?? null,
    firstSeenAt: Number(row.first_seen_at),
    goneAt: row.gone_at == null ? null : Number(row.gone_at),
  }
}

export async function loadRepos(): Promise<StoredRepo[]> {
  const rows = await (await db()).all<RepoRow>('select id, meta, details, slug, linked_to, first_seen_at, gone_at from github_repos order by first_seen_at, id')
  return rows.map(fromRow)
}

/** The listing's metadata, all at once: new repositories are added, known ones updated (a rename keeps its id), and none is gone. */
export async function saveListing(list: RepoMeta[], at: number): Promise<void> {
  await tx(async () => {
    const d = await db()
    for (const m of list) {
      await d.run(`insert into github_repos (id, full_name, meta, details, slug, linked_to, first_seen_at, updated_at, gone_at) values (?, ?, ?, null, null, null, ?, ?, null)
        on conflict (id) do update set full_name = excluded.full_name, meta = excluded.meta, updated_at = excluded.updated_at, gone_at = null`, [m.id, m.fullName, JSON.stringify(m), at, at])
    }
  })
}

/** Repositories a COMPLETE listing no longer has (deleted, made private, transferred away). Their data stays. */
export async function markGone(ids: number[], at: number): Promise<void> {
  if (!ids.length) return
  await tx(async () => {
    const d = await db()
    for (const id of ids) await d.run('update github_repos set gone_at = ?, updated_at = ? where id = ? and gone_at is null', [at, at, id])
  })
}

export async function saveDetails(id: number, details: RepoDetails): Promise<void> {
  await (await db()).run('update github_repos set details = ?, updated_at = ? where id = ?', [JSON.stringify(details), details.fetchedAt, id])
}

/** The addresses and links the builder decided (kept, so a rename never moves a page). */
export async function saveAssignments(list: { id: number; slug: string | null; linkedTo: string | null }[]): Promise<void> {
  if (!list.length) return
  await tx(async () => {
    const d = await db()
    for (const a of list) await d.run('update github_repos set slug = ?, linked_to = ? where id = ?', [a.slug, a.linkedTo, a.id])
  })
}

/* ---- named values: the state and the lease --------------------------- */

export async function readState(): Promise<SyncState> {
  const row = await (await db()).get<{ value: string }>("select value from github_sync_state where name = 'state'")
  if (!row) return { ...EMPTY_STATE }
  try {
    return { ...EMPTY_STATE, ...(JSON.parse(row.value) as Partial<SyncState>) }
  } catch {
    return { ...EMPTY_STATE }
  }
}

/** Changes some of the state (read and written in one transaction, so two writers never lose each other's fields). */
export async function updateState(patch: Partial<SyncState> | ((s: SyncState) => Partial<SyncState>)): Promise<SyncState> {
  return tx(async () => {
    const d = await db()
    if (d.dialect === 'postgres') await d.get("select name from github_sync_state where name = 'state' for update")
    const current = await readState()
    const next = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) }
    await d.run(`insert into github_sync_state (name, value, expires_at, updated_at) values ('state', ?, null, ?)
      on conflict (name) do update set value = excluded.value, updated_at = excluded.updated_at`, [JSON.stringify(next), Date.now()])
    return next
  })
}

/**
 * Takes the run lease for `ms` unless someone else holds an unexpired one: ONE statement, so two runs that start at the
 * same moment (the cron and Sync now, two Worker instances) cannot both get it. A run that dies leaves a lease that
 * simply expires.
 */
export async function acquireLease(owner: string, ms: number, at = Date.now()): Promise<boolean> {
  const d = await db()
  await d.run(`insert into github_sync_state (name, value, expires_at, updated_at) values ('lock', ?, ?, ?)
    on conflict (name) do update set value = excluded.value, expires_at = excluded.expires_at, updated_at = excluded.updated_at
    where github_sync_state.expires_at is null or github_sync_state.expires_at < ?`, [owner, at + ms, at, at])
  const row = await d.get<{ value: string }>("select value from github_sync_state where name = 'lock'")
  return row?.value === owner
}

/** Keeps the lease while a long run is still working. False when it was lost (expired and taken). */
export async function renewLease(owner: string, ms: number, at = Date.now()): Promise<boolean> {
  const d = await db()
  await d.run("update github_sync_state set expires_at = ?, updated_at = ? where name = 'lock' and value = ?", [at + ms, at, owner])
  const row = await d.get<{ value: string }>("select value from github_sync_state where name = 'lock'")
  return row?.value === owner
}

export async function releaseLease(owner: string): Promise<void> {
  await (await db()).run("update github_sync_state set expires_at = 0 where name = 'lock' and value = ?", [owner])
}

export async function leaseHolder(at = Date.now()): Promise<{ owner: string; until: number } | null> {
  const row = await (await db()).get<{ value: string; expires_at: number | null }>("select value, expires_at from github_sync_state where name = 'lock'")
  return row && row.expires_at != null && Number(row.expires_at) > at ? { owner: row.value, until: Number(row.expires_at) } : null
}

/* ---- run history ---------------------------------------------------- */

export type RunTrigger = 'schedule' | 'manual' | 'config'
export type RunStatus = 'running' | 'success' | 'partial' | 'failed'

export interface RunSummary {
  listed: number
  added: number
  updated: number
  renamed: { from: string; to: string }[]
  gone: string[]
  detailsFetched: number
  detailsPending: number
  requests: number
  notModified: number
  /** What the published catalogue holds after the run. */
  totals: Totals | null
  /** Problems with single repositories (the run went on). */
  problems: { repo: string; message: string }[]
}

export interface Totals {
  discovered: number
  published: number
  linked: number
  hidden: number
  excluded: number
  pending: number
  gone: number
}

export interface RunRecord {
  id: string
  trigger: RunTrigger
  actorName: string | null
  startedAt: number
  finishedAt: number | null
  status: RunStatus
  /** committed | written | unchanged | failed | not-configured | skipped */
  published: string | null
  summary: RunSummary | null
  error: string | null
}

const KEEP_RUNS = 200

export async function startRun(trigger: RunTrigger, actorName: string | null, at: number): Promise<string> {
  const id = randomUUID()
  const d = await db()
  // A run that died (the Worker was stopped) never finished: say so, once its lease is gone.
  await d.run("update github_sync_runs set status = 'failed', finished_at = ?, error = coalesce(error, 'The run was interrupted before it finished.') where status = 'running'", [at])
  await d.run('insert into github_sync_runs (id, trigger, actor_name, started_at, finished_at, status, published, summary, error) values (?, ?, ?, ?, null, ?, null, null, null)', [id, trigger, actorName, at, 'running'])
  return id
}

export async function finishRun(id: string, at: number, result: { status: RunStatus; published: string | null; summary: RunSummary | null; error: string | null }): Promise<void> {
  const d = await db()
  await d.run('update github_sync_runs set finished_at = ?, status = ?, published = ?, summary = ?, error = ? where id = ?', [at, result.status, result.published, result.summary ? JSON.stringify(result.summary) : null, result.error, id])
  const cutoff = await d.get<{ started_at: number }>('select started_at from github_sync_runs order by started_at desc limit 1 offset ?', [KEEP_RUNS - 1])
  if (cutoff) await d.run('delete from github_sync_runs where started_at < ?', [Number(cutoff.started_at)])
}

export async function listRuns(limit = 30): Promise<RunRecord[]> {
  const rows = await (await db()).all<Record<string, unknown>>('select id, trigger, actor_name, started_at, finished_at, status, published, summary, error from github_sync_runs order by started_at desc limit ?', [limit])
  return rows.map((r) => ({
    id: r.id as string,
    trigger: r.trigger as RunTrigger,
    actorName: (r.actor_name as string) ?? null,
    startedAt: Number(r.started_at),
    finishedAt: r.finished_at == null ? null : Number(r.finished_at),
    status: r.status as RunStatus,
    published: (r.published as string) ?? null,
    summary: r.summary ? (JSON.parse(r.summary as string) as RunSummary) : null,
    error: (r.error as string) ?? null,
  }))
}

/* ---- the admin's configuration (document `github`) -------------------- */

const DOC = 'github' as const
const CONFIG_SCHEMA = 1

export async function readConfigDoc(): Promise<{ config: SyncConfig; revision: string | null }> {
  const rev = await publishedRevision(DOC, { content: true })
  if (!rev?.content) return { config: defaultConfig(), revision: null }
  try {
    return { config: readConfig(JSON.parse(rev.content)), revision: rev.id }
  } catch {
    return { config: defaultConfig(), revision: rev.id }
  }
}

/**
 * A new configuration, saved and in force at once (one revision, published). `base` is the revision the admin read:
 * when someone saved since, it is refused (409) unless `force`.
 */
export async function saveConfigDoc(config: SyncConfig, { base, force = false, actor, message }: { base: string | null; force?: boolean; actor: Actor; message: string }): Promise<string> {
  await seed(DOC, 'github', { content: JSON.stringify(defaultConfig()), schemaVersion: CONFIG_SCHEMA, message: 'GitHub synchronisation: the default settings', actor })
  const id = await tx(async () => {
    const d = await db()
    if (d.dialect === 'postgres') await d.get('select id from documents where id = ? for update', [DOC])
    const current = await head(DOC)
    // No base: the admin saw the defaults, which is only still true while nothing but the first revision exists.
    const seen = base ?? (current.draft && current.draft.parentId === null ? current.draft.id : null)
    const revision = await saveDraft(DOC, { base: seen, force, content: JSON.stringify(config), schemaVersion: CONFIG_SCHEMA, message, actor })
    await d.run('update revisions set published_at = coalesce(published_at, ?) where id = ?', [Date.now(), revision.id])
    await d.run('update documents set published_rev = ?, updated_at = ? where id = ?', [revision.id, Date.now(), DOC])
    return revision.id
  })
  await prune(DOC).catch((error) => console.error('[github-sync] pruning old settings', error))
  return id
}

/** Media library items an override uses (kept by the old-content cleanup, like the blog's). */
export async function githubMediaIds(): Promise<Set<string>> {
  const ids = new Set<string>()
  for (const row of await (await db()).all<{ content: string | null }>('select content from revisions where doc_id = ?', [DOC])) {
    for (const m of (row.content ?? '').matchAll(BLOG_MEDIA)) ids.add(m[1])
  }
  return ids
}
