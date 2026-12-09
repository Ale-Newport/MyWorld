/* A stand-in for GitHub's REST API, enough of it for the synchronisation: the account's repository listing (paged,
   with ETags and Link headers), a repository by id, languages, README, latest release, root contents and raw files,
   the rate-limit headers, and the contents API the deployed site publishes with. Tests change `repos` and the
   failure switches between runs. */
import http from 'node:http'
import { createHash } from 'node:crypto'

export function repo(id, name, extra = {}) {
  return {
    id,
    name,
    full_name: `Ale-Newport/${name}`,
    owner: { login: 'Ale-Newport' },
    html_url: `https://github.com/Ale-Newport/${name}`,
    homepage: null,
    description: `${name}: a project`,
    private: false,
    visibility: 'public',
    fork: false,
    archived: false,
    disabled: false,
    size: 100,
    default_branch: 'main',
    created_at: '2025-01-01T00:00:00Z',
    pushed_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    language: 'TypeScript',
    topics: [],
    stargazers_count: 1,
    forks_count: 0,
    watchers_count: 1,
    subscribers_count: 1,
    open_issues_count: 0,
    license: { spdx_id: 'MIT', name: 'MIT License' },
    ...extra,
  }
}

export function standIn() {
  const s = {
    repos: new Map(),
    /** By repository id: README text (null: none), languages, release, root files { name: text }. */
    readme: new Map(),
    languages: new Map(),
    release: new Map(),
    files: new Map(),
    perPage: 100,
    /** Requests left in the "hour"; null: unlimited. */
    budget: null,
    /** Paths that answer 502 this many more times. */
    fail: new Map(),
    log: [],
    /** The repository the publisher commits to. */
    published: null,
    commits: [],
    url: '',
  }
  const tag = (body) => `"${createHash('sha1').update(body).digest('hex')}"`
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const path = url.pathname
    s.log.push({ method: req.method, path: path + url.search, auth: req.headers.authorization ?? null, etag: req.headers['if-none-match'] ?? null })
    const raw = path.startsWith('/raw/')
    if (!raw && s.budget !== null) {
      if (s.budget <= 0) {
        res.writeHead(403, { 'content-type': 'application/json', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600) })
        return res.end(JSON.stringify({ message: 'API rate limit exceeded' }))
      }
      s.budget--
    }
    const limits = s.budget === null ? { 'x-ratelimit-remaining': '4999' } : { 'x-ratelimit-remaining': String(s.budget), 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600) }
    const failures = s.fail.get(path) ?? 0
    if (failures > 0) {
      s.fail.set(path, failures - 1)
      res.writeHead(502, limits)
      return res.end('bad gateway')
    }
    const send = (status, body, headers = {}) => {
      const text = typeof body === 'string' ? body : JSON.stringify(body)
      const etag = tag(text)
      if (status === 200 && req.headers['if-none-match'] === etag) { res.writeHead(304, { etag, ...limits }); return res.end() }
      res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/plain' : 'application/json', etag, ...limits, ...headers })
      res.end(text)
    }
    const byName = (o, r) => [...s.repos.values()].find((x) => x.full_name.toLowerCase() === `${o}/${r}`.toLowerCase())
    let m
    // ---- publishing (contents API of the site's own repository) ----
    if ((m = /^\/repos\/Ale-Newport\/MyWorld\/contents\/(.+)$/.exec(path))) {
      if (req.method === 'GET') {
        if (!s.published) return send(404, { message: 'Not Found' })
        return send(200, { content: Buffer.from(s.published.text).toString('base64'), sha: s.published.sha, size: s.published.text.length })
      }
      if (req.method === 'PUT') {
        let body = ''
        req.on('data', (c) => { body += c })
        req.on('end', () => {
          const data = JSON.parse(body)
          if ((s.published?.sha ?? null) !== (data.sha ?? null)) return send(409, { message: 'sha mismatch' })
          const text = Buffer.from(data.content, 'base64').toString('utf8')
          s.published = { text, sha: createHash('sha1').update(text).digest('hex') }
          s.commits.push({ path: m[1], message: data.message, branch: data.branch, auth: req.headers.authorization })
          send(200, { commit: { sha: `c${s.commits.length}`, html_url: `https://github.com/Ale-Newport/MyWorld/commit/c${s.commits.length}` } })
        })
        return
      }
    }
    if ((m = /^\/users\/([^/]+)\/repos$/.exec(path))) {
      if (m[1].toLowerCase() !== 'ale-newport') return send(404, { message: 'Not Found' })
      const all = [...s.repos.values()].filter((r) => !r.private && r.owner.login === 'Ale-Newport').sort((a, b) => a.full_name.localeCompare(b.full_name))
      const per = Math.min(Number(url.searchParams.get('per_page') ?? 30), s.perPage)
      const page = Number(url.searchParams.get('page') ?? 1)
      const items = all.slice((page - 1) * per, page * per)
      const next = page * per < all.length ? new URL(req.url, s.url) : null
      if (next) next.searchParams.set('page', String(page + 1))
      return send(200, items, next ? { link: `<${next.toString().replace(/^http:\/\/x/, s.url)}>; rel="next"` } : {})
    }
    if ((m = /^\/repositories\/(\d+)$/.exec(path))) {
      const r = s.repos.get(Number(m[1]))
      return r && !r.private ? send(200, r) : send(404, { message: 'Not Found' })
    }
    if ((m = /^\/repos\/([^/]+)\/([^/]+)\/(languages|readme|releases\/latest|contents\/)$/.exec(path))) {
      const r = byName(m[1], m[2])
      if (!r || r.private) return send(404, { message: 'Not Found' })
      if (m[3] === 'languages') return send(200, s.languages.get(r.id) ?? { TypeScript: 1000 })
      if (m[3] === 'readme') {
        const text = s.readme.has(r.id) ? s.readme.get(r.id) : `# ${r.name}\n\nThe ${r.name} project does something useful for people.\n`
        return text === null ? send(404, { message: 'Not Found' }) : send(200, { path: 'README.md', encoding: 'base64', content: Buffer.from(text).toString('base64') })
      }
      if (m[3] === 'releases/latest') {
        const rel = s.release.get(r.id)
        return rel ? send(200, rel) : send(404, { message: 'Not Found' })
      }
      const files = s.files.get(r.id) ?? {}
      return send(200, Object.keys(files).map((name) => ({ name, type: 'file', download_url: `${s.url}/raw/${r.full_name}/${name}` })))
    }
    if ((m = /^\/raw\/([^/]+)\/([^/]+)\/(.+)$/.exec(path))) {
      const r = byName(m[1], m[2])
      const text = r && s.files.get(r.id)?.[m[3]]
      return text ? send(200, text) : send(404, 'Not Found')
    }
    send(404, { message: `No stand-in for ${path}` })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      s.url = `http://127.0.0.1:${server.address().port}`
      s.close = () => new Promise((r) => server.close(r))
      resolve(s)
    })
  })
}
