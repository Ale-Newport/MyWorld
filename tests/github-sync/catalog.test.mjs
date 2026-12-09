import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { load, root } from '../setup.mjs'

/* The published catalogue (content/published/github.json) as the site reads it: every repository that becomes a
   project of its own is a valid project of the site document, no address collides with a handcrafted one, and the
   groups follow the filing rule (cms/catalog.ts projectGroup). */

const S = await load('src/cms/schema.ts')
const C = await load('src/cms/catalog.ts')
const published = JSON.parse(fs.readFileSync(path.join(root, 'content/published/github.json'), 'utf8'))
const site = JSON.parse(fs.readFileSync(path.join(root, 'content/published/site.json'), 'utf8'))

test('the committed catalogue has the published shape', () => {
  assert.equal(published.version, 1)
  assert.equal(published.account.login, 'Ale-Newport')
  assert.ok(Array.isArray(published.repos) && published.repos.length > 0)
  for (const r of published.repos) {
    assert.ok(Number.isInteger(r.id) && r.id > 0)
    assert.ok(C.isCatalogGroup(r.group), r.group)
    assert.match(r.url, /^https:\/\/github\.com\//)
    if (r.linked) assert.equal(r.readme, null)
    assert.ok(!r.readme || !/<script|javascript:/i.test(r.readme), r.name)
  }
})

test('every repository of its own is a valid site project, at an address of its own', () => {
  const slugs = new Set(site.projects.map((p) => p.slug))
  const ids = new Set(site.projects.map((p) => p.id))
  for (const r of published.repos.filter((x) => !x.linked)) {
    const parsed = S.project.safeParse(C.projectFromRepo(r, 1000 + r.order))
    assert.ok(parsed.success, `${r.name}: ${parsed.error?.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`)
    assert.ok(!slugs.has(r.slug) && !ids.has(r.projectId), r.slug)
    slugs.add(r.slug)
    ids.add(r.projectId)
  }
  for (const r of published.repos.filter((x) => x.linked)) assert.ok(site.projects.some((p) => p.id === r.projectId && p.slug === r.slug), r.name)
})

test('filing: a handcrafted project keeps its category’s group unless the admin chose one; 3d asks the repository', () => {
  assert.equal(C.projectGroup({ category: 'experiment' }, { group: 'web', linked: true }), 'research')
  assert.equal(C.projectGroup({ category: 'experiment' }, { group: 'games', linked: true, groupByAdmin: true }), 'games')
  assert.equal(C.projectGroup({ category: '3d' }, { group: 'mobile', linked: true }), 'mobile')
  assert.equal(C.projectGroup({ category: 'software' }, { group: 'games', linked: false }), 'games')
  assert.equal(C.projectGroup({ category: 'client-work' }, null), 'web')
  assert.equal(C.projectGroup({ category: '3d' }, null), 'other')
  for (const r of published.repos.filter((x) => x.linked && !x.groupByAdmin)) {
    const p = site.projects.find((x) => x.id === r.projectId)
    assert.equal(C.projectGroup(p, r), C.categoryGroup(p.category) ?? r.group, r.name)
  }
})

test('a homepage on GitHub itself is not a live demo; clipping never cuts a word', () => {
  assert.equal(C.liveUrlOf({ homepage: 'https://github.com/Ale-Newport/x/releases' }), null)
  assert.equal(C.liveUrlOf({ homepage: 'https://ale-newport.github.io/x/' }), 'https://ale-newport.github.io/x/')
  assert.equal(C.liveUrlOf({ homepage: 'javascript:alert(1)' }), null)
  assert.equal(C.clip('one two three four', 12), 'one two…')
  assert.equal(C.repoKey('https://github.com/Ale-Newport/My-Repo.git'), 'ale-newport/my-repo')
  assert.equal(C.repoKey('https://gitlab.com/a/b'), null)
})
