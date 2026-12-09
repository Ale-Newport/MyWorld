import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { load, root } from '../setup.mjs'

const R = await load('src/designs/registry.ts')
const S = await load('src/cms/schema.ts')

test('a missing or unknown design setting reads as the original', () => {
  assert.equal(R.resolveDesign(undefined), 'original')
  assert.equal(R.resolveDesign('nonsense'), 'original')
  assert.equal(R.resolveDesign('atlas'), 'atlas')
  assert.equal(R.DEFAULT_DESIGN, 'original')
})

test('the setting is validated and defaults to the original for older documents', () => {
  const options = S.settings.shape.options
  assert.equal(options.parse({ worldEntrance: true, analytics: true, leafCharge: 'standard', leafParting: 'standard', typeface: 'grotesk' }).design, 'original')
  assert.equal(options.safeParse({ worldEntrance: true, analytics: true, leafCharge: 'standard', leafParting: 'standard', typeface: 'grotesk', design: 'nope' }).success, false)
})

test('while the original is published, Atlas answers only to a preview (query or cookie)', () => {
  const rules = R.designRewrites('original')
  assert.ok(rules.length > 0)
  for (const r of rules) {
    assert.ok(r.destination.startsWith('/atlas'), r.destination)
    assert.ok(r.has?.length, `${r.source} must need a preview query or cookie`)
  }
  for (const p of R.DESIGN_PATHS) {
    assert.ok(rules.some((r) => r.source === p && r.has.some((h) => h.type === 'query' && h.value === 'atlas')), `query preview for ${p}`)
    assert.ok(rules.some((r) => r.source === p && r.has.some((h) => h.type === 'cookie' && h.value === 'atlas')), `cookie preview for ${p}`)
  }
})

test('while Atlas is published, every public page is Atlas unless a preview asks for another design', () => {
  const rules = R.designRewrites('atlas')
  for (const p of R.DESIGN_PATHS) {
    const always = rules.find((r) => r.source === p && !r.has)
    assert.ok(always, `unconditional rule for ${p}`)
    const missing = always.missing.map((m) => `${m.type}:${m.key}`).sort()
    assert.deepEqual(missing, ['cookie:design-preview', 'query:design'])
  }
  assert.ok(!rules.some((r) => r.source.startsWith('/world')), 'the island is never rewritten')
})

test("a design's own address is not a page of the site without a preview", () => {
  const redirects = R.designRedirects()
  assert.ok(redirects.some((r) => r.source === '/atlas' && r.destination === '/'))
  assert.ok(redirects.every((r) => r.missing?.some((m) => m.type === 'cookie' && m.key === 'design-preview') && r.permanent === false))
})

test('an address nothing answers gets the 404 of the design that would have served it', () => {
  const inner = R.UNMATCHED.match(/^\/:path\((.*)\)$/)[1]
  const matches = (path) => new RegExp(`^${inner}$`).test(path.slice(1))
  for (const path of ['/nothing-here', '/projects/a/b', '/world/x', '/atlas/x']) assert.ok(matches(path), path)
  for (const path of ['/', '/_next/static/x.js', '/api/anything', '/admin', '/admin/x']) assert.ok(!matches(path), path)

  const original = R.designFallbacks('original')
  assert.ok(original.every((r) => r.has?.length), 'with the Original published, only a preview of Atlas falls back to Atlas')
  const atlas = R.designFallbacks('atlas')
  const visitors = atlas.filter((r) => !r.has)
  assert.equal(visitors.length, 1)
  assert.equal(visitors[0].destination, '/atlas/:path')
  assert.deepEqual(visitors[0].missing.map((m) => m.type).sort(), ['cookie', 'query'])
})

test('a preview, by query or by cookie, is never indexed; the public pages are untouched', () => {
  const rules = R.designPreviewHeaders()
  for (const source of R.DESIGN_PATHS) {
    for (const type of ['query', 'cookie']) {
      const rule = rules.find((r) => r.source === source && r.has[0].type === type)
      assert.ok(rule, `${type} preview of ${source}`)
      assert.deepEqual(rule.headers, [{ key: 'X-Robots-Tag', value: 'noindex' }])
    }
  }
  assert.ok(rules.every((r) => r.has.length === 1), 'a header rule only ever applies with a preview present')
  assert.ok(!rules.some((r) => r.source.startsWith('/world') || r.source.startsWith('/admin')))
})

test('the committed site document names a design the registry knows (or none)', () => {
  const doc = JSON.parse(fs.readFileSync(path.join(root, 'content/published/site.json'), 'utf8'))
  const value = doc.settings?.options?.design
  assert.ok(value === undefined || R.DESIGN_IDS.includes(value), String(value))
})

/* The Atlas pages must not be able to reach the original design's engines: walk every module the Atlas route tree
   imports (its own files and what they import from src/), and refuse the packages and folders that carry them. */
test('nothing the Atlas pages import reaches the original design’s scenes, motion or styles', () => {
  const FORBIDDEN_PACKAGES = /^(three|gsap|lenis|@react-three\/|@studio-freight\/|@dimforge\/|postprocessing|maath)/
  const FORBIDDEN_FILES = /^src\/(components\/(home|journey|projects|contact|blog|site\/(SiteHeader|ThemeToggle|AccentStyle))|experience|world|world2|animations)\b|^src\/cms\/context/
  const seen = new Set()
  const packages = new Set()
  const exts = ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
  const resolve = (from, spec) => {
    const base = spec.startsWith('@/') ? path.join(root, 'src', spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(from), spec) : null
    if (!base) return null
    for (const e of exts) if (fs.existsSync(base + e) && fs.statSync(base + e).isFile()) return base + e
    return undefined
  }
  const walk = (file) => {
    if (seen.has(file)) return
    seen.add(file)
    if (!/\.(ts|tsx)$/.test(file)) return
    const src = fs.readFileSync(file, 'utf8')
    for (const m of src.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const spec = m[1] ?? m[2]
      if (/^\s*(?:import|export)\s+type\s/.test(m[0].trim())) continue
      const target = resolve(file, spec)
      if (target === null) packages.add(spec)
      else if (target) walk(target)
    }
  }
  for (const dir of ['src/app/atlas', 'src/designs/atlas']) {
    for (const f of fs.readdirSync(path.join(root, dir), { recursive: true })) walk(path.join(root, dir, String(f)))
  }
  const files = [...seen].map((f) => path.relative(root, f))
  const badFiles = files.filter((f) => FORBIDDEN_FILES.test(f))
  const badPackages = [...packages].filter((p) => FORBIDDEN_PACKAGES.test(p))
  assert.deepEqual(badFiles, [], `Atlas reaches: ${badFiles.join(', ')}`)
  assert.deepEqual(badPackages, [], `Atlas imports: ${badPackages.join(', ')}`)
})
