import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { freshDataDir, load } from '../setup.mjs'
import { standIn, repo } from './standin.mjs'

/* The deployed site's first day: its database is empty, the catalogue committed with the code already has projects at
   their addresses, and an anonymous client runs out of requests before every README is read. Nothing published may
   disappear or move: entries wait as they were until their details are read. */

const dir = freshDataDir('github-fresh')
const out = path.join(dir, 'github.json')
let s, sync, client, publish

before(async () => {
  s = await standIn()
  for (const [id, name] of [[1, 'alpha'], [2, 'beta'], [3, 'gamma'], [4, 'delta']]) s.repos.set(id, repo(id, name))
  sync = await load('src/server/github-sync/sync.ts')
  client = await load('src/server/github-sync/client.ts')
  publish = await load('src/server/github-sync/publish.ts')
  // What an earlier import published: beta at a non-default address, with words of its own.
  const published = {
    version: 1, account: { login: 'Ale-Newport', url: 'https://github.com/Ale-Newport' }, syncedAt: '2026-01-01T00:00:00.000Z',
    repos: [1, 2, 3, 4].map((id, i) => ({
      id, name: s.repos.get(id).name, fullName: s.repos.get(id).full_name, url: s.repos.get(id).html_url, homepage: null, description: 'old',
      createdAt: '2025-01-01T00:00:00Z', pushedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', language: 'TypeScript',
      languages: [{ name: 'TypeScript', share: 1 }], topics: [], stars: 0, forks: 0, watchers: 0, openIssues: 0, license: null, release: null,
      group: 'web', technologies: ['TypeScript'], features: [], image: null, projectId: `gh-${id === 2 ? 'beta-app' : s.repos.get(id).name}`,
      slug: id === 2 ? 'beta-app' : s.repos.get(id).name, linked: false, title: `Old ${id}`, summary: 'old', featured: false, order: i, hidden: false, readme: 'Old README',
    })),
  }
  fs.writeFileSync(out, JSON.stringify(published))
})
after(() => s.close())

test('a partial first run keeps every published project at its address until its README is read', async () => {
  s.budget = 10 // the listing, then the details of one or two repositories
  const anon = new client.GitHubClient({ apiUrl: s.url, sleep: async () => {} })
  const r = await sync.runSync({ trigger: 'schedule', client: anon, publisher: publish.filePublisher(out), handcrafted: [], login: 'Ale-Newport' })
  assert.equal(r.status, 'partial')
  const c = JSON.parse(fs.readFileSync(out, 'utf8'))
  assert.deepEqual(c.repos.map((x) => x.slug).sort(), ['alpha', 'beta-app', 'delta', 'gamma'])
  s.budget = null
  const done = await sync.runSync({ trigger: 'schedule', client: new client.GitHubClient({ apiUrl: s.url, sleep: async () => {} }), publisher: publish.filePublisher(out), handcrafted: [], login: 'Ale-Newport' })
  assert.equal(done.status, 'success', done.error)
  const after = JSON.parse(fs.readFileSync(out, 'utf8'))
  assert.equal(after.repos.find((x) => x.id === 2).slug, 'beta-app', 'the published address is kept')
  assert.ok(after.repos.every((x) => x.summary === `${x.name}: a project`), 'and the words are GitHub’s now')
})
