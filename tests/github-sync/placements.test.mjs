import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canListRepoOnly, defaultShows, publicRepoId, selectProjects } from '../../src/cms/placements.ts'
import { defaultConfig, syncConfig } from '../../src/server/github-sync/config.ts'
import { scenes } from '../../src/components/project-visuals/scenes.ts'
import site from '../../content/published/site.json' with { type: 'json' }
import snapshot from '../../content/published/github.json' with { type: 'json' }

test('custom order is independent by page and unknown or unavailable projects are skipped', () => {
  const a = { id: 'gym-app' }, b = { id: 'gh-myworld' }
  const pool = [a,b]
  const placements = { projects:[b.id, 'gone', a.id], world:[], universe:[a.id] }
  const config = syncConfig.parse({ ...defaultConfig(), placements })
  assert.deepEqual(selectProjects(pool, config.placements.projects), [b,a])
  assert.deepEqual(selectProjects(pool, config.placements.universe), [a])
  assert.deepEqual(selectProjects(pool, config.placements.world), [])
  assert.deepEqual(selectProjects(pool, config.placements.clients), pool)
  for (const invalid of [{ projects:[a.id,a.id] }, { projects:['../bad'] }, { typo:[] }]) {
    assert.equal(syncConfig.safeParse({ ...defaultConfig(), placements: invalid }).success, false)
  }
})

test('the Wyllex and FORGE chapters use distinct, stable project identities', () => {
  const sections = [{id:'focus'}, {id:'chess',hidden:true}, {id:'gym'}]
  assert.deepEqual(defaultShows(sections, new Set(['gh-wyllex-web','gym-app','chess-assistant','focus'])), ['gh-wyllex-web','gym-app'])
  const forge = site.projects.find(p => p.id === 'gym-app')
  assert.equal(forge.title, 'FORGE')
  assert.equal(forge.repository, 'https://github.com/Ale-Newport/Gym-App')
  assert.equal(forge.assets.screenshots.length, 4)
})

test('old Focus selections resolve once at the saved Wyllex position', () => {
  const wyllex = 'gh-wyllex-web'
  const placements = { projects: ['focus'], universe: ['focus', 'gym-app', wyllex], world: [wyllex, 'focus'] }
  const config = syncConfig.parse({ ...defaultConfig(), placements })
  assert.deepEqual(config.placements, { projects: [wyllex], universe: ['gym-app', wyllex], world: [wyllex] })
  assert.deepEqual(selectProjects([{ id: wyllex }], placements.projects), [{ id: wyllex }])
  assert.deepEqual(defaultShows([{ id: 'focus' }], new Set(['focus'])), [])
  assert.ok(!site.projects.some(p => p.slug === 'focus'))
  assert.ok(!site.techNodes.some(t => t.evidence.includes('focus')))
  for (const list of Object.values(snapshot.placements ?? {})) assert.ok(!list.includes('focus'))
})

test('every repository in the published snapshot has a specific motion design', () => {
  for (const { projectId } of snapshot.repos) {
    const motion = site.projects.find(p => p.id === projectId)?.presentation.motionComponent
    assert.ok(scenes[projectId] || projectId === 'gh-wyllex-web' || (motion && motion !== 'GenericProjectMotion'), projectId)
  }
})

test('a public repository linked to an archived page requires its own explicit choice', () => {
  const repo = { linked:true, hidden:false }
  const archived = { status:'archived', hidden:false, privateSource:false }
  assert.ok(canListRepoOnly(archived, repo))
  assert.equal(canListRepoOnly(archived, { ...repo, hidden:true }), false)
  assert.equal(canListRepoOnly({ ...archived, privateSource:true }, repo), false)
  assert.equal(canListRepoOnly({ ...archived, status:'draft' }, repo), false)
  assert.equal(canListRepoOnly({ ...archived, hidden:true }, repo), false)
  const only = { id:publicRepoId(835) }
  assert.deepEqual(selectProjects([only], ['old-project-id']), [])
  assert.deepEqual(selectProjects([only], [publicRepoId(835)]), [only])
})
