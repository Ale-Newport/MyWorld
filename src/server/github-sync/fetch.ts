import { Buffer } from 'node:buffer'
import { GitHubClient, type Answer } from './client.ts'
import { manifestDependencies, MANIFESTS } from './extract.ts'
import type { RepoDetails, RepoMeta, StoredRepo, SyncState } from './store.ts'

/* ============================================================
   READING THE ACCOUNT

   listRepos: every PUBLIC repository the account owns, from
   GET /users/{login}/repos (which never lists a private one,
   whatever token is used), 100 a page, following GitHub's `next`
   links, each page asked with the ETag it last had: an unchanged
   page answers 304 and its repositories are the ones it had.
   A listing either completes or throws — a half listing is never
   taken as "the other repositories are gone".

   fetchDetails: for one repository, what only it can say — the
   languages, the README, the latest release and the package
   manifests at its root — four API requests, each conditional,
   and the manifests from raw.githubusercontent.com (not counted
   against the API's limit).

   confirmGone: a repository missing from the listing is asked for
   by its id before it is taken off the site, so a glitch in one
   listing can never empty the catalogue.
   ============================================================ */

interface ApiRepo {
  id: number
  name: string
  full_name: string
  owner: { login: string }
  html_url: string
  homepage: string | null
  description: string | null
  private: boolean
  visibility?: string
  fork: boolean
  archived: boolean
  disabled?: boolean
  is_template?: boolean
  size: number
  default_branch?: string | null
  created_at: string
  pushed_at: string | null
  updated_at: string
  language: string | null
  topics?: string[]
  stargazers_count: number
  forks_count: number
  watchers_count: number
  subscribers_count?: number
  open_issues_count: number
  license: { spdx_id: string | null; name: string } | null
}

const isPublic = (r: ApiRepo) => r.private === false && (r.visibility ?? 'public') === 'public'

export function toMeta(r: ApiRepo): RepoMeta {
  const spdx = r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : null
  return {
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: r.owner?.login ?? r.full_name.split('/')[0],
    url: r.html_url,
    homepage: r.homepage?.trim() || null,
    description: r.description?.trim() || null,
    fork: !!r.fork,
    archived: !!r.archived,
    disabled: !!r.disabled,
    isTemplate: !!r.is_template,
    size: Number(r.size) || 0,
    defaultBranch: r.default_branch || null,
    createdAt: r.created_at,
    pushedAt: r.pushed_at || r.created_at,
    updatedAt: r.updated_at,
    language: r.language || null,
    topics: Array.isArray(r.topics) ? [...r.topics].sort() : [],
    stars: Number(r.stargazers_count) || 0,
    forks: Number(r.forks_count) || 0,
    watchers: Number(r.subscribers_count ?? r.watchers_count) || 0,
    openIssues: Number(r.open_issues_count) || 0,
    license: r.license ? { spdx, name: r.license.name } : null,
  }
}

export interface Listing {
  /** Every public repository listed, in GitHub's order. */
  ids: number[]
  /** Metadata from the pages that changed (an unchanged page's repositories keep what the snapshot has). */
  fresh: RepoMeta[]
  pages: SyncState['pages']
}

export class AccountNotFoundError extends Error {
  name = 'AccountNotFoundError'
}

const MAX_PAGES = 30

export async function listRepos(client: GitHubClient, login: string, previous: SyncState['pages']): Promise<Listing> {
  const known = new Map(previous.map((p) => [p.url, p]))
  const pages: SyncState['pages'] = []
  const ids: number[] = []
  const fresh: RepoMeta[] = []
  let url: string | null = `/users/${encodeURIComponent(login)}/repos?type=owner&sort=full_name&direction=asc&per_page=100`
  for (let n = 0; url && n < MAX_PAGES; n++) {
    const before: SyncState['pages'][number] | undefined = known.get(url)
    const answer: Answer<ApiRepo[]> = await client.get<ApiRepo[]>(url, { etag: before?.etag })
    if (answer.status === 404) throw new AccountNotFoundError(`GitHub has no account named “${login}”.`)
    if (answer.status === 304 && before) {
      pages.push(before)
      ids.push(...before.ids)
      url = before.next
      continue
    }
    if (!Array.isArray(answer.data)) throw new Error('GitHub sent a listing that is not a list.')
    const mine = answer.data.filter((r) => isPublic(r) && r.owner?.login?.toLowerCase() === login.toLowerCase())
    const metas = mine.map(toMeta)
    fresh.push(...metas)
    ids.push(...metas.map((m) => m.id))
    pages.push({ url, etag: answer.etag, ids: metas.map((m) => m.id), next: answer.next })
    url = answer.next
  }
  return { ids: [...new Set(ids)], fresh, pages }
}

/** For a repository the listing no longer has: gone (true), or still public and ours (its metadata), as GitHub says by its id. */
export async function confirmGone(client: GitHubClient, id: number, login: string): Promise<true | RepoMeta> {
  const answer = await client.get<ApiRepo>(`/repositories/${id}`)
  const r = answer.data
  if (answer.status === 404 || !r || !isPublic(r) || r.owner?.login?.toLowerCase() !== login.toLowerCase()) return true
  return toMeta(r)
}

const MAX_README_BYTES = 200_000
const MAX_MANIFESTS = 4

/** Languages as shares of the code, largest first, to four decimals. */
export function shares(bytes: Record<string, number>): { name: string; share: number }[] {
  const total = Object.values(bytes).reduce((n, b) => n + (Number(b) || 0), 0)
  if (!total) return []
  return Object.entries(bytes)
    .map(([name, b]) => ({ name, share: Math.round(((Number(b) || 0) / total) * 10_000) / 10_000 }))
    .filter((l) => l.share > 0)
    .sort((a, b) => b.share - a.share || a.name.localeCompare(b.name))
}

export async function fetchDetails(client: GitHubClient, repo: StoredRepo, at: number): Promise<RepoDetails> {
  const full = repo.meta.fullName.split('/').map(encodeURIComponent).join('/')
  const prev = repo.details
  const tags = prev?.etags ?? {}
  const etags: Record<string, string> = {}
  const keep = (kind: string, etag: string | null) => { if (etag) etags[kind] = etag }

  const langs = await client.get<Record<string, number>>(`/repos/${full}/languages`, { etag: prev ? tags.languages : null })
  const languages = langs.status === 304 && prev ? prev.languages : langs.data && typeof langs.data === 'object' ? shares(langs.data) : []
  keep('languages', langs.status === 304 ? tags.languages : langs.etag)

  const readmeAnswer = await client.get<{ content?: string; encoding?: string; path?: string }>(`/repos/${full}/readme`, { etag: prev ? tags.readme : null })
  let readme: RepoDetails['readme'] = null
  if (readmeAnswer.status === 304 && prev) readme = prev.readme
  else if (readmeAnswer.data?.content && readmeAnswer.data.encoding === 'base64') {
    const raw = Buffer.from(readmeAnswer.data.content, 'base64').toString('utf8')
    readme = { raw: raw.length > MAX_README_BYTES ? raw.slice(0, MAX_README_BYTES) : raw, path: readmeAnswer.data.path || 'README.md' }
  }
  keep('readme', readmeAnswer.status === 304 ? tags.readme : readmeAnswer.etag)

  const rel = await client.get<{ tag_name?: string; name?: string | null; html_url?: string; published_at?: string | null; draft?: boolean; prerelease?: boolean }>(`/repos/${full}/releases/latest`, { etag: prev ? tags.release : null })
  let release: RepoDetails['release'] = null
  if (rel.status === 304 && prev) release = prev.release
  else if (rel.data?.tag_name && rel.data.html_url?.startsWith('https://github.com/') && !rel.data.draft) {
    release = { tag: rel.data.tag_name, name: rel.data.name?.trim() || null, url: rel.data.html_url, publishedAt: rel.data.published_at ?? '' }
  }
  keep('release', rel.status === 304 ? tags.release : rel.etag)

  const root = await client.get<{ name: string; type: string; download_url: string | null }[]>(`/repos/${full}/contents/`, { etag: prev ? tags.contents : null })
  let dependencies: string[] = []
  if (root.status === 304 && prev) dependencies = prev.dependencies
  else if (Array.isArray(root.data)) {
    const files = root.data.filter((f) => f.type === 'file' && f.download_url && MANIFESTS.includes(f.name)).slice(0, MAX_MANIFESTS)
    const found = new Set<string>()
    for (const f of files) {
      const text = await client.download(f.download_url!)
      if (text) for (const d of manifestDependencies(f.name, text)) found.add(d)
    }
    dependencies = [...found].sort()
  }
  keep('contents', root.status === 304 ? tags.contents : root.etag)

  return { key: repo.meta.pushedAt, fetchedAt: at, languages, readme, release, dependencies, etags }
}
