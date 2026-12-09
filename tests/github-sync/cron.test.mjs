import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { freshDataDir, load } from '../setup.mjs'
import { standIn, repo } from './standin.mjs'

/* The scheduler's door (server/github-sync/cron.ts, the route /api/internal/github-sync), the schedule arithmetic, and a
   first run on an empty database that starts from an already published catalogue (the deployed site's first day). */

const dir = freshDataDir('github-cron')
const out = path.join(dir, 'github.json')
const SECRET = 'a'.repeat(24) + 'b'.repeat(24)
let s, cron, sync, store, client, publish
const opts = () => ({ client: new client.GitHubClient({ apiUrl: s.url, sleep: async () => {} }), publisher: publish.filePublisher(out), handcrafted: [], login: 'Ale-Newport' })
const call = (headers = {}) => cron.cronRequest(new Request('http://localhost/api/internal/github-sync', { method: 'POST', headers }), opts())

before(async () => {
  s = await standIn()
  s.repos.set(1, repo(1, 'alpha'))
  s.repos.set(2, repo(2, 'beta'))
  cron = await load('src/server/github-sync/cron.ts')
  sync = await load('src/server/github-sync/sync.ts')
  store = await load('src/server/github-sync/store.ts')
  client = await load('src/server/github-sync/client.ts')
  publish = await load('src/server/github-sync/publish.ts')
})
after(() => s.close())

test('without CRON_SECRET configured the door stays shut', async () => {
  delete process.env.CRON_SECRET
  const r = await call({ authorization: `Bearer ${SECRET}` })
  assert.equal(r.status, 503)
  process.env.CRON_SECRET = 'too-short'
  assert.equal((await call({ authorization: 'Bearer too-short' })).status, 503)
})

test('a missing or wrong secret is refused before anything is read', async () => {
  process.env.CRON_SECRET = SECRET
  assert.equal((await call()).status, 401)
  assert.equal((await call({ authorization: SECRET })).status, 401, 'not a bearer header')
  assert.equal((await call({ authorization: `Bearer ${SECRET}x` })).status, 401)
  assert.equal((await call({ authorization: `Bearer ${SECRET.slice(1)}` })).status, 401)
  assert.equal((await store.readState()).lastScheduledCallAt, null, 'a refused call is not recorded')
  assert.equal(s.log.length, 0, 'GitHub was not asked')
  assert.equal(cron.sameSecret(SECRET, SECRET), true)
})

test('the scheduler’s call runs a sync when one is due, and records that it called', async () => {
  const r = await call({ authorization: `Bearer ${SECRET}` })
  assert.equal(r.status, 200)
  const body = await r.json()
  assert.equal(body.ran, true)
  assert.equal(body.status, 'success')
  assert.equal(body.published, 'written')
  assert.ok((await store.readState()).lastScheduledCallAt)
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).repos.length, 2)
  const runs = await store.listRuns()
  assert.equal(runs[0].trigger, 'schedule')
})

test('the next call within the frequency does nothing but say when the next sync is', async () => {
  s.log.length = 0
  const body = await (await call({ authorization: `Bearer ${SECRET}` })).json()
  assert.equal(body.ran, false)
  assert.ok(body.next > Date.now())
  assert.equal(s.log.length, 0)
})

test('automatic sync off: the scheduler never starts one', async () => {
  const { config, revision } = await store.readConfigDoc()
  await store.saveConfigDoc({ ...config, auto: false }, { base: revision, actor: { id: null, name: 'Test' }, message: 'off' })
  await store.updateState({ lastSuccessAt: 0 })
  const body = await (await call({ authorization: `Bearer ${SECRET}` })).json()
  assert.equal(body.ran, false)
  assert.equal(body.next, null)
})

test('the schedule: due by the frequency, at once after an early stop, never before GitHub’s limit resets', () => {
  const H = 3_600_000
  const config = { auto: true, frequencyHours: 24 }
  const base = { lastSuccessAt: Date.UTC(2026, 0, 1, 10, 17, 40), resume: false, rateLimitedUntil: null }
  assert.equal(sync.isDue(base, config, base.lastSuccessAt + 23 * H), false)
  assert.equal(sync.isDue(base, config, Date.UTC(2026, 0, 2, 10, 17, 5)), true, 'the same tick the next day')
  assert.equal(sync.isDue({ ...base, resume: true }, config, base.lastSuccessAt + H), true)
  assert.equal(sync.isDue({ ...base, resume: true, rateLimitedUntil: base.lastSuccessAt + 2 * H }, config, base.lastSuccessAt + H), false)
  assert.equal(sync.isDue({ ...base, lastSuccessAt: null }, config, 0), true)
  assert.equal(sync.isDue(base, { ...config, auto: false }, base.lastSuccessAt + 48 * H), false)
  assert.equal(sync.nextTick(Date.UTC(2026, 0, 1, 10, 20)), Date.UTC(2026, 0, 1, 11, 17))
  assert.equal(sync.nextTick(Date.UTC(2026, 0, 1, 10, 17)), Date.UTC(2026, 0, 1, 10, 17))
  assert.equal(sync.nextRunAt(base, config, base.lastSuccessAt + H), Date.UTC(2026, 0, 2, 10, 17))
  assert.equal(sync.nextRunAt(base, { ...config, frequencyHours: 6 }, base.lastSuccessAt + H), Date.UTC(2026, 0, 1, 16, 17))
})
