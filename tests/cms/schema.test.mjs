import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../setup.mjs'

const S = await load('src/cms/schema.ts')
const { validateSiteReferences } = await load('src/cms/references.ts')
const { migrateSiteDocument } = await load('src/cms/migrate.ts')
const catalog = await load('src/sections/catalog.ts')

test('links a visitor may follow: http(s), mailto, tel, site paths — never javascript:, data: or //host', () => {
  for (const ok of ['https://example.com', 'mailto:a@b.co', 'tel:+441234', '/projects', '#top', '']) assert.ok(S.safeHref.safeParse(ok).success, ok)
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>', '//evil.example', 'vbscript:x']) assert.equal(S.safeHref.safeParse(bad).success, false, bad)
  assert.equal(S.safeSrc.safeParse('http://insecure.example/a.png').success, false)
  assert.ok(S.safeSrc.safeParse('/media/abc/x.png').success)
})

test('style values cannot escape their declaration', () => {
  for (const ok of ['24px', '2rem', '50%', 'clamp(1rem, 0.5rem + 2vw, 3rem)', 'auto']) assert.ok(S.cssLength.safeParse(ok).success, ok)
  for (const bad of ['10px;background:url(x)', '1px}body{display:none', 'expression(alert(1))', 'url(javascript:alert(1))']) assert.equal(S.cssLength.safeParse(bad).success, false, bad)
  for (const bad of ['red;}', 'url(x)', '#fff;position:fixed']) assert.equal(S.cssColor.safeParse(bad).success, false, bad)
})

test('cross-references are checked: unique slugs, real evidence, known sections', () => {
  const doc = {
    projects: [{ id: 'a', slug: 'same' }, { id: 'b', slug: 'same' }],
    techNodes: [{ name: 'Python', evidence: ['a', 'missing'] }],
    collections: { 'x.list': ['b', 'nope'] },
    journeys: { home: { sections: [{ id: 'about', kind: 'chapter', hidden: false }] }, projects: { sections: [{ id: 'not-a-chapter', kind: 'chapter', hidden: false }] } },
    additions: { 'ghost-section': [] },
  }
  const problems = validateSiteReferences(doc).map((p) => p.message).join(' | ')
  for (const want of [/share the slug/, /cites a project that does not exist/, /includes a project that does not exist/, /not a chapter this site can render/, /section that no longer exists/]) assert.match(problems, want)
})

test('animations must belong to their section; toolbox settings only to the toolbox', () => {
  const base = { projects: [], techNodes: [], collections: {}, additions: {} }
  const wrongSection = { ...base, journeys: { home: { sections: [{ id: 'about', title: 'About', kind: 'chapter', hidden: false, animation: { id: 'universe.orbits' } }] }, projects: { sections: [{ id: 'focus', kind: 'chapter', hidden: false }] } } }
  assert.match(validateSiteReferences(wrongSection).map((p) => p.message).join(' | '), /not one of the animations/)
  const notAnimated = { ...base, journeys: { home: { sections: [{ id: 'education', title: 'Education', kind: 'chapter', hidden: false, animation: { id: 'about.type-motion' } }, { id: 'about', title: 'About', kind: 'chapter', hidden: false, toolbox: { showCounts: true, showNames: false } }] }, projects: { sections: [{ id: 'focus', kind: 'chapter', hidden: false }] } } }
  const messages = validateSiteReferences(notAnimated).map((p) => p.message).join(' | ')
  assert.match(messages, /has no choice of animation/)
  assert.match(messages, /Toolbox settings belong to the Tech Toolbox/)
  const fine = { ...base, journeys: { home: { sections: [{ id: 'about', title: 'About', kind: 'chapter', hidden: false, animation: { id: 'about.type-motion', intensity: 0.4 } }] }, projects: { sections: [{ id: 'focus', kind: 'chapter', hidden: false }] } } }
  assert.deepEqual(validateSiteReferences(fine), [])
})

test('opening styles round-trip on the home prelude and stay out of other chapters', () => {
  const section = { id: 'prelude', kind: 'chapter', title: 'Intro', label: 'Intro', group: 'Home', vh: 3, quickVh: 1 }
  assert.equal(S.section.parse(section).opening, undefined)
  for (const opening of ['composition', 'portico', 'meridian', 'bloom', 'impact', 'ribbons']) {
    assert.equal(S.section.parse({ ...section, opening }).opening, opening)
  }
  assert.equal(S.section.safeParse({ ...section, opening: 'unknown' }).success, false)
  const doc = { projects: [], techNodes: [], collections: {}, additions: {},
    journeys: { home: { sections: [{ ...section, opening: 'composition' }] }, projects: { sections: [{ ...section, id: 'gym' }] } } }
  assert.deepEqual(validateSiteReferences(doc), [])
  doc.journeys.projects.sections[0].opening = 'composition'
  assert.ok(validateSiteReferences(doc).some(p => p.path.endsWith('.opening')))
})

test('every animated section offers exactly five options, all distinct, with a default among them', () => {
  for (const section of catalog.ANIMATED_SECTIONS) {
    const options = catalog.SECTION_ANIMATIONS[section]
    assert.equal(options.length, 5, section)
    assert.equal(new Set(options.map((o) => o.id)).size, 5, section)
    assert.ok(options.every((o) => o.id.startsWith(`${section}.`)), section)
    assert.ok(options.some((o) => o.id === catalog.DEFAULT_ANIMATION[section]), section)
  }
  // A stored id from another section, or one that was retired, falls back to the default with its own knobs.
  assert.equal(catalog.resolveAnimation('about', { id: 'universe.orbits', intensity: 0.1 }).id, catalog.DEFAULT_ANIMATION.about)
  assert.equal(catalog.resolveAnimation('about', { id: 'about.retired-one' }).id, catalog.DEFAULT_ANIMATION.about)
  const kept = catalog.resolveAnimation('universe', { id: 'universe.gallery', intensity: 5, speed: 0.1 })
  assert.deepEqual(kept, { id: 'universe.gallery', intensity: 1, speed: 0.5 })
})

test('v1 documents migrate to v2: text kept, geometry dropped, added elements moved into a content section', () => {
  const v1 = {
    schemaVersion: 1,
    journeys: {
      home: { sections: [{ id: 'about', kind: 'chapter', hidden: false, title: 'About', label: 'A LITTLE ABOUT ME', group: 'Introduction', vh: 3.4, quickVh: 1.8 }, { id: 'universe', kind: 'chapter', hidden: false, title: 'Project Universe', label: 'X', group: 'Practice', vh: 3.6, quickVh: 2, animation: { id: 'universe.gone' } }] },
      projects: { sections: [] },
    },
    elements: {
      'about.corner': { text: 'A NOTE', style: { base: { fontSize: '40px', translateX: '12px' } }, locked: true },
      'universe.cross': { props: { href: '/projects' } },
      'prelude.length': { style: { mobile: { display: 'none' } } },
      'about.tag': { hidden: true },
    },
    additions: { about: [{ id: 'el-1', type: 'heading', name: 'Heading', text: 'Kept', props: { level: 2 }, style: { base: { top: '10px' } }, layout: { mode: 'anchored' }, locked: true }] },
    groups: { about: [{ id: 'g1', name: 'Group', members: ['a', 'b'] }] },
  }
  const doc = migrateSiteDocument(v1)
  assert.equal(doc.schemaVersion, 2)
  assert.equal(doc.groups, undefined)
  assert.deepEqual(doc.elements['about.corner'], { text: 'A NOTE' })
  assert.deepEqual(doc.elements['universe.cross'], { href: '/projects' })
  assert.equal(doc.elements['prelude.length'], undefined, 'an override that only held geometry leaves nothing')
  assert.deepEqual(doc.elements['about.tag'], { hidden: true })
  assert.equal(doc.additions.about, undefined)
  assert.deepEqual(doc.additions['about-more'], [{ id: 'el-1', type: 'heading', name: 'Heading', text: 'Kept', props: { level: 2 } }])
  const ids = doc.journeys.home.sections.map((s) => s.id)
  assert.deepEqual(ids, ['about', 'about-more', 'universe'])
  assert.equal(doc.journeys.home.sections[1].kind, 'custom')
  assert.equal(doc.journeys.home.sections[2].animation, undefined, 'a retired animation id is dropped, so the default shows')
  assert.equal(v1.journeys.home.sections[1].animation.id, 'universe.gone', 'the stored document is never mutated')
  assert.throws(() => migrateSiteDocument({ schemaVersion: 99 }), /newer version/)
})

test('the typeface setting: a saved site without it (or with a retired face) wears Space Grotesk, unknown names are refused, and the CSS carries only a vetted stack', async () => {
  const T = await load('src/styles/typefaces.ts')
  const options = { worldEntrance: true, analytics: true, leafCharge: 'standard' }
  const parse = (extra) => S.settings.shape.options.safeParse({ ...options, ...extra })
  assert.equal(parse({}).data.typeface, 'grotesk')
  for (const t of T.TYPEFACES) assert.ok(parse({ typeface: t }).success, t)
  assert.equal(parse({ typeface: 'comic-sans' }).success, false)
  for (const v of [undefined, 'nonsense', 'akzidenz', 'montreal']) {
    assert.equal(T.resolveTypeface(v), 'grotesk', String(v))
    assert.equal(T.typefaceCss(v), '', 'a published document may hold no value, and must not break a page')
  }
  for (const t of T.TYPEFACES.filter((t) => t !== 'grotesk')) assert.match(T.typefaceCss(t), /^:root\{--font-display:[^;{}<>]+;--font-mono:[^;{}<>]+\}$/, t)
})

test('the site URL must be a web address: it becomes the build\'s metadataBase', () => {
  const field = S.settings.shape.siteUrl
  for (const ok of ['https://example.com', 'http://localhost:3000']) assert.ok(field.safeParse(ok).success, ok)
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', 'example.com', '']) assert.equal(field.safeParse(bad).success, false, bad)
})

test('the document committed as the published site is valid and has no broken references', async () => {
  const fs = await import('node:fs')
  const raw = JSON.parse(fs.readFileSync(new URL('../../content/published/site.json', import.meta.url), 'utf8'))
  const parsed = S.siteDocument.safeParse(migrateSiteDocument(raw))
  assert.ok(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 3)))
  assert.deepEqual(validateSiteReferences(parsed.data), [])
  // What the editor writes is what the schema produces: nothing is left to a default at build time.
  assert.deepEqual(parsed.data, raw)
})

test('links and media never leave the site through a backslash path', async () => {
  const { isSafeHref, isSafeSrc } = await load('src/cms/safe.ts')
  for (const v of ['//evil.example', '/\\evil.example', 'javascript:alert(1)', 'data:text/html,x']) {
    assert.equal(isSafeHref(v), false, v)
  }
  for (const v of ['//evil.example/a.png', '/\\evil.example/a.png', 'http://example.com/a.png']) {
    assert.equal(isSafeSrc(v), false, v)
  }
  for (const v of ['/projects', '#top', 'https://example.com', 'mailto:hi@example.com', '']) assert.equal(isSafeHref(v), true, v)
  assert.equal(isSafeSrc('/media/a.png'), true)
})
