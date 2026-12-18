import { test } from 'node:test'
import assert from 'node:assert/strict'
import site from '../../content/published/site.json' with { type: 'json' }
import { siteDocument } from '../../src/cms/schema.ts'
import { liveSettings, withLiveSettings } from '../../src/cms/liveSettings.ts'

const prelude = doc => doc.journeys.home.sections.find(s => s.id === 'prelude')

test('publishing an opening preserves newer settings and edits on GitHub', () => {
  const draft = structuredClone(site)
  const latest = structuredClone(site)
  latest.settings.title = 'Edited after the admin opened'
  latest.profile.name = 'Another name'
  for (const name of ['portico', 'meridian', 'composition']) {
    const before = structuredClone(draft)
    prelude(draft).opening = name
    const changes = liveSettings(draft, before)
    assert.deepEqual(changes, prelude(before).opening === name ? {} : { opening: name })
    const next = withLiveSettings(latest, changes)
    prelude(latest).opening = name
    assert.deepEqual(next, latest)
    assert.equal(prelude(siteDocument.parse(next)).opening, name)
  }
})

test('publishing settings preserves a newer opening and ignores unrelated document fields', () => {
  const draft = structuredClone(site)
  draft.settings.title = 'New title'
  const latest = structuredClone(site)
  prelude(latest).opening = 'meridian'
  const changes = liveSettings(draft, site)
  assert.deepEqual(changes, { settings: draft.settings })
  const next = withLiveSettings(latest, { ...changes, journeys: {}, profile: {} })
  assert.deepEqual(next, { ...latest, settings: draft.settings })
  assert.equal(siteDocument.safeParse(withLiveSettings(site, { opening: 'unknown' })).success, false)
})
