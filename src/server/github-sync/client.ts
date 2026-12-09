/* ============================================================
   GITHUB'S REST API, CAREFULLY

   The one place the sync talks to GitHub. It asks the official
   REST API (api.github.com) with:

   · conditional requests: every answer's ETag is kept and sent
     back as If-None-Match, and a 304 (nothing changed) costs no
     rate limit and no download;
   · rate-limit awareness: x-ratelimit-remaining/reset are read on
     every answer, and the client stops BEFORE the budget is gone
     (RateLimitError), so a run ends early and the next one goes
     on from there;
   · retries with exponential backoff and jitter on network errors
     and 5xx answers, and on secondary limits (403/429 with
     retry-after) when the wait is short;
   · a timeout per request and a cap on requests per run.

   Without a token it is anonymous (60 requests an hour); with
   GITHUB_SYNC_TOKEN (fine-grained, read-only, public repositories)
   it has 5,000. The token is only ever sent to the API host.
   ============================================================ */

export class RateLimitError extends Error {
  name = 'RateLimitError'
  /** When the budget comes back (ms since epoch), when GitHub said. */
  resetAt: number | null
  constructor(message: string, resetAt: number | null) {
    super(message)
    this.resetAt = resetAt
  }
}

export class GitHubError extends Error {
  name = 'GitHubError'
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export interface Answer<T> {
  status: number
  /** Parsed JSON (or text for raw media types); null on 304 and 404. */
  data: T | null
  etag: string | null
  /** The `next` page, from the Link header. */
  next: string | null
}

export interface ClientOptions {
  token?: string | null
  /** GitHub's API; tests point it at a stand-in. */
  apiUrl?: string
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  /** Requests this run may make at most (a run is resumed by the next). */
  maxRequests?: number
  /** Requests kept in reserve: the client stops when GitHub's remaining budget reaches this. */
  reserve?: number
  timeoutMs?: number
  retries?: number
  random?: () => number
}

const RAW_HOSTS = new Set(['raw.githubusercontent.com'])

export class GitHubClient {
  readonly apiUrl: string
  private readonly token: string | null
  private readonly doFetch: typeof fetch
  private readonly sleep: (ms: number) => Promise<void>
  private readonly random: () => number
  private readonly maxRequests: number
  private readonly reserve: number
  private readonly timeoutMs: number
  private readonly retries: number
  /** API requests made, and those answered 304. */
  requests = 0
  notModified = 0
  /** File downloads (raw.githubusercontent.com: not counted against the API's limit). */
  downloads = 0
  remaining: number | null = null
  resetAt: number | null = null

  constructor(o: ClientOptions = {}) {
    this.apiUrl = (o.apiUrl || 'https://api.github.com').replace(/\/+$/, '')
    this.token = o.token || null
    this.doFetch = o.fetch ?? ((...a) => fetch(...a))
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.random = o.random ?? Math.random
    this.maxRequests = o.maxRequests ?? 400
    this.reserve = o.reserve ?? 3
    this.timeoutMs = o.timeoutMs ?? 15_000
    this.retries = o.retries ?? 3
  }

  get authenticated() {
    return !!this.token
  }

  /** Throws before a request that would overdraw the budget. */
  private guard() {
    if (this.requests >= this.maxRequests) throw new RateLimitError(`This run reached its cap of ${this.maxRequests} requests; the next run goes on.`, null)
    if (this.remaining !== null && this.remaining <= this.reserve && (this.resetAt === null || this.resetAt > Date.now())) {
      throw new RateLimitError(`GitHub's rate limit is nearly used up (${this.remaining} left)${this.resetAt ? `; it resets at ${new Date(this.resetAt).toISOString()}` : ''}.`, this.resetAt)
    }
  }

  private backoff(attempt: number) {
    // 0.5 s, 1 s, 2 s … with ±50 % jitter, at most 8 s.
    return Math.min(8000, 500 * 2 ** attempt) * (0.5 + this.random())
  }

  /** GET an API path (or a `next` URL GitHub gave). 304 and 404 are answers, not errors. */
  async get<T = unknown>(pathOrUrl: string, { etag, accept }: { etag?: string | null; accept?: string } = {}): Promise<Answer<T>> {
    const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${this.apiUrl}${pathOrUrl}`
    if (!url.startsWith(this.apiUrl)) throw new GitHubError('Refused to send a request outside GitHub’s API.', 0)
    for (let attempt = 0; ; attempt++) {
      this.guard()
      this.requests++
      let response: Response
      try {
        response = await this.doFetch(url, {
          headers: {
            accept: accept ?? 'application/vnd.github+json',
            'x-github-api-version': '2022-11-28',
            'user-agent': 'portfolio-github-sync',
            ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
            ...(etag ? { 'if-none-match': etag } : {}),
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        })
      } catch (error) {
        if (attempt < this.retries) { await this.sleep(this.backoff(attempt)); continue }
        throw new GitHubError(`GitHub could not be reached: ${(error as Error).message}`, 0)
      }
      const remaining = response.headers.get('x-ratelimit-remaining')
      const reset = response.headers.get('x-ratelimit-reset')
      if (remaining !== null && remaining !== '') this.remaining = Number(remaining)
      if (reset) this.resetAt = Number(reset) * 1000
      if (response.status === 304) {
        this.notModified++
        await response.text().catch(() => '')
        return { status: 304, data: null, etag: etag ?? null, next: null }
      }
      if (response.status === 404 || response.status === 409 || response.status === 451) {
        // 409: an empty repository has no contents; 451: unavailable for legal reasons. Both mean "nothing here".
        await response.text().catch(() => '')
        return { status: response.status, data: null, etag: null, next: null }
      }
      if (response.status === 403 || response.status === 429) {
        const body = await response.text().catch(() => '')
        const retryAfter = Number(response.headers.get('retry-after'))
        if (this.remaining === 0 || (/rate limit/i.test(body) && !retryAfter)) {
          throw new RateLimitError(`GitHub's rate limit is used up${this.resetAt ? `; it resets at ${new Date(this.resetAt).toISOString()}` : ''}.`, this.resetAt)
        }
        if (retryAfter && retryAfter <= 60 && attempt < this.retries) { await this.sleep(retryAfter * 1000 + this.backoff(0)); continue }
        if (retryAfter) throw new RateLimitError(`GitHub asked to wait ${retryAfter} s (secondary rate limit).`, Date.now() + retryAfter * 1000)
        throw new GitHubError(response.status === 403 ? 'GitHub refused the request (403). If GITHUB_SYNC_TOKEN is set, check it can read public repositories.' : `GitHub answered ${response.status}.`, response.status)
      }
      if (response.status >= 500) {
        await response.text().catch(() => '')
        if (attempt < this.retries) { await this.sleep(this.backoff(attempt)); continue }
        throw new GitHubError(`GitHub answered ${response.status} after ${attempt + 1} attempts.`, response.status)
      }
      if (response.status === 401) {
        await response.text().catch(() => '')
        throw new GitHubError('GitHub refused GITHUB_SYNC_TOKEN (401): it has expired or was revoked.', 401)
      }
      if (!response.ok) {
        const body = await response.text().catch(() => '')
        throw new GitHubError(`GitHub answered ${response.status}: ${body.slice(0, 160)}`, response.status)
      }
      const type = response.headers.get('content-type') ?? ''
      const data = (type.includes('json') && !(accept ?? '').includes('raw') ? await response.json() : await response.text()) as T
      const next = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get('link') ?? '')?.[1] ?? null
      return { status: response.status, data, etag: response.headers.get('etag'), next }
    }
  }

  /** A file's bytes from GitHub's raw host (the `download_url` the contents API gives). Not counted against the API's limit. */
  async download(url: string, maxBytes = 256 * 1024): Promise<string | null> {
    let host: string
    try { host = new URL(url).hostname } catch { return null }
    if (!RAW_HOSTS.has(host) && !url.startsWith(this.apiUrl)) return null
    for (let attempt = 0; ; attempt++) {
      this.downloads++
      try {
        const response = await this.doFetch(url, { headers: { 'user-agent': 'portfolio-github-sync' }, signal: AbortSignal.timeout(this.timeoutMs) })
        if (response.status >= 500 && attempt < this.retries) { await response.text().catch(() => ''); await this.sleep(this.backoff(attempt)); continue }
        if (!response.ok) { await response.text().catch(() => ''); return null }
        const text = await response.text()
        return text.length > maxBytes ? text.slice(0, maxBytes) : text
      } catch {
        if (attempt < this.retries) { await this.sleep(this.backoff(attempt)); continue }
        return null
      }
    }
  }
}
