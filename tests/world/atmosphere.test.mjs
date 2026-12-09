/* The island's daylight cycle, its settings in the world document, and its ground detail (runtime/daylight.js, atmosphere.js, decor.js, ambience.js).
   The rendered checks are scripts/qa/world-atmos.mjs (player) and scripts/qa/world-atmos-studio.mjs (the studio's Environment panel). */
import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync, gunzipSync } from 'node:zlib'
import * as THREE from 'three'
import { freshDataDir, load } from '../setup.mjs'
import * as D from '../../public/archipelago/preview/runtime/daylight.js'
import { Atmosphere, windMaterial } from '../../public/archipelago/preview/runtime/atmosphere.js'
import { placeDecor, GROUND, CELLS, hash3, TIERS } from '../../public/archipelago/preview/runtime/decor.js'
import { Ambience, birdActivity } from '../../public/archipelago/preview/runtime/ambience.js'
import { ShadowRig } from '../../public/archipelago/preview/runtime/shadow-rig.js'
import { qaSwitches } from '../../public/archipelago/preview/runtime/qa-switches.js'

/* ---- the cycle ---- */
test('the easing is continuous with its speed, and still at both ends', () => {
  const e = D.EASE, h = 1e-5
  assert.equal(D.ease(0), 0); assert.equal(D.ease(1), 1)
  let prev = 0, prevSpeed = 0
  for (let i = 1; i <= 2000; i++) {
    const q = i / 2000, s = D.ease(q), speed = (D.ease(Math.min(1, q + h)) - D.ease(Math.max(0, q - h))) / (Math.min(1, q + h) - Math.max(0, q - h))
    assert.ok(s >= prev, 'monotone'); assert.ok(Math.abs(speed - prevSpeed) < 0.02 || i === 1, `no kink in the speed at ${q}`)
    prev = s; prevSpeed = speed
  }
  assert.ok((D.ease(h) - D.ease(0)) / h < 1e-3 && (D.ease(1) - D.ease(1 - h)) / h < 1e-3, 'still at both ends')
  assert.ok(Math.abs((D.ease(0.5 + h) - D.ease(0.5 - h)) / (2 * h) - 1 / (1 - e)) < 1e-6, 'cruising at 1 / (1 - EASE)')
  for (let i = 0; i <= 100; i++) assert.ok(Math.abs(D.ease(D.uneased(i / 100)) - i / 100) < 1e-9, 'uneased inverts it')
})

test('the round trip: sunrise → sunset → sunrise, forward then back, through every phase both ways, turning without a jump', () => {
  const steps = 4800, out = []
  for (let i = 0; i <= steps; i++) out.push({ ...D.pingPong(i / steps) })
  for (let i = 1; i < out.length; i++) assert.ok(Math.abs(out[i].s - out[i - 1].s) <= 2 / (1 - D.EASE) / steps + 1e-9, `continuous at ${i}`)
  assert.equal(out[0].s, 0); assert.ok(Math.abs(out[steps / 2].s - 1) < 1e-12); assert.ok(out[steps].s < 1e-12)
  assert.ok(out.slice(1, steps / 2).every((x) => x.direction === 1) && out.slice(steps / 2 + 1, steps).every((x) => x.direction === -1))
  for (const name of D.PHASE_NAMES) {
    const at = D.PHASES[name], fwd = out.findIndex((x) => x.direction === 1 && Math.abs(x.s - at) < 0.002), back = out.findIndex((x) => x.direction === -1 && Math.abs(x.s - at) < 0.002)
    assert.ok(fwd >= 0 && back >= 0, `${name} on the way out and on the way back`)
  }
  // The phase a start name begins at is that phase.
  for (const name of D.PHASE_NAMES) assert.ok(Math.abs(D.pingPong(D.phaseOf(name)).s - D.PHASES[name]) < 1e-9, name)
})

test('never night: the sun stays 16° up or more, the light keeps its floors and the lit ground at least 45% of midday’s, at every strength', () => {
  for (const strength of [0, 0.5, 1, 1.5]) {
    let ground = Infinity
    for (let i = 0; i <= 400; i++) {
      const s = i / 400, sun = D.sunAt(s), look = D.sampleDaylight(s, strength)
      assert.ok(sun.elevation * 180 / Math.PI >= D.SUN.minElevation - 1e-9 && sun.y > 0.27, `sun up at ${s}`)
      assert.ok(look.sunI >= D.FLOORS.sun && look.hemi >= D.FLOORS.hemisphere && look.exposure >= D.FLOORS.exposure && look.exposure <= 1.25, `floors at ${s}`)
      for (const c of ['sun', 'sky', 'ground', 'zenith', 'horizon', 'fog', 'sea']) assert.ok(look[c].every((v) => v >= 0 && v <= 1), `${c} in range`)
      assert.ok(D.luminance(look.horizon) > 0.25 && D.luminance(look.fog) > 0.3, `a day sky at ${s} (horizon ${D.luminance(look.horizon).toFixed(2)})`)
      ground = Math.min(ground, D.groundBrightness(look, sun))
    }
    assert.ok(ground >= D.FLOORS.brightness, `strength ${strength}: dimmest ground ${ground.toFixed(3)} of midday's`)
  }
  assert.ok(D.luminance(D.NIGHT.horizon) < 0.1, 'only the studio’s night view (☾) is night, never the cycle')
})

test('the clock: a new day length keeps the time of day; a new start restarts there; a held preview and a stopped cycle hold still', () => {
  const c = new D.DayClock({ dayMinutes: 8, start: 'morning' }, 0)
  assert.ok(Math.abs(c.at(0).s - D.PHASES.morning) < 1e-9 && c.at(0).direction === 1)
  const later = c.at(60_000).s
  c.set({ dayMinutes: 20, start: 'morning' }, 60_000)
  assert.ok(Math.abs(c.at(60_000).s - later) < 1e-9, 'no jump when the day gets longer')
  assert.ok(c.at(61_000).s > later, 'and it goes on')
  c.set({ dayMinutes: 20, start: 'golden' }, 90_000)
  assert.ok(Math.abs(c.at(90_000).s - D.PHASES.golden) < 1e-9, 'a new start starts there')
  c.hold('sunset'); assert.deepEqual({ ...c.at(1e9) }, { s: 1, direction: 0 })
  c.hold(0.5); assert.equal(c.at(5).s, 0.5)
  c.hold(null); assert.ok(c.at(91_000).direction !== 0)
  c.set({ dayMinutes: 20, start: 'midday', cycle: false }, 100_000)
  assert.deepEqual({ ...c.at(100_000) }, { s: 0.5, direction: 0 }); assert.deepEqual({ ...c.at(9e9) }, { s: 0.5, direction: 0 })
  assert.equal(c.period, 20 * 2 * 60_000, 'a round trip is twice the day length')
})

/* ---- the settings in the world document ---- */
test('a world saved before the settings existed reads as the defaults; stored values are read tolerantly and clamped', () => {
  assert.deepEqual(D.readEnvironment(undefined), D.ENVIRONMENT_DEFAULTS)
  assert.deepEqual(D.readEnvironment({ id: 'archipelago', name: 'Archipiélago' }), D.ENVIRONMENT_DEFAULTS)
  assert.deepEqual(D.readEnvironment({ environment: null }), D.ENVIRONMENT_DEFAULTS)
  assert.deepEqual(D.readEnvironment({ environment: [1, 2] }), D.ENVIRONMENT_DEFAULTS)
  const odd = D.readEnvironment({ environment: { cycle: 'yes', dayMinutes: 600, start: 'midnight', atmosphere: -2, leaves: Number.NaN, wind: 1.5, detail: '2', effects: false, colour: 'red' } })
  assert.deepEqual(odd, { ...D.ENVIRONMENT_DEFAULTS, dayMinutes: 60, atmosphere: 0, wind: 1.5, effects: false })
  assert.deepEqual(D.environmentProblems({ environment: { dayMinutes: 600, start: 'midnight', cycle: 'yes', colour: 'red' } }).length, 4)
  assert.deepEqual(D.environmentProblems({ environment: { cycle: false, start: 'sunset', dayMinutes: 12 } }), [])
  assert.deepEqual(D.environmentProblems({}), [])
  assert.deepEqual(D.environmentProblems({ environment: 'day' }), ['worldVariant.environment must be an object.'])
  assert.deepEqual(D.environmentDiff(D.ENVIRONMENT_DEFAULTS), {}, 'an untouched world stores nothing')
  assert.deepEqual(D.environmentDiff({ ...D.ENVIRONMENT_DEFAULTS, cycle: false, start: 'sunset' }), { cycle: false, start: 'sunset' })
})

test('the settings survive the world’s draft, publish and restore (revisions); an older revision without them reads as the defaults', async () => {
  freshDataDir('world-environment')
  const R = await load('src/server/revisions.ts')
  const { putBlob, readBlob } = await load('src/server/blobs.ts')
  const actor = { id: null, name: 'Test' }
  const world = (variant) => ({ schema: 2, base: 'AlejandroWorld-v4', states: { 'v4:world': { name: 'World', data: { worldVariant: variant } } }, added: [], instanceRefs: [] })
  const store = async (doc) => { const bytes = gzipSync(Buffer.from(JSON.stringify(doc))); const ref = await putBlob(bytes); return ref }
  const assets = await putBlob(Buffer.from(JSON.stringify({ schema: 1, definitions: [] })))
  const envOf = async (rev) => D.readEnvironment(JSON.parse(gunzipSync(await readBlob(rev.blobs.world.sha)).toString('utf8')).states['v4:world'].data.worldVariant)
  // The first revision: a world saved before the settings existed.
  const old = await store(world({ id: 'archipelago', name: 'Archipiélago' }))
  const seeded = await R.seed('world', 'world', { blobs: { world: old, assets }, schemaVersion: 2, message: 'seed', actor })
  // The studio stores only what differs from the defaults.
  const chosen = { ...D.ENVIRONMENT_DEFAULTS, cycle: false, start: 'golden', leaves: 1.4, wind: 0.6 }
  const draft = await R.saveDraft('world', { base: seeded.draft.id, blobs: { world: await store(world({ id: 'archipelago', name: 'Archipiélago', environment: D.environmentDiff(chosen) })), assets }, schemaVersion: 2, message: 'environment', actor })
  assert.deepEqual(await envOf(await R.readRevision(draft.id)), chosen, 'the draft carries them')
  await R.publish('world', { actor, validate: () => {} })
  const published = await R.publishedRevision('world', { blobs: true })
  assert.equal(published.id, draft.id); assert.deepEqual(await envOf(published), chosen, 'publishing carries them')
  // Restoring the first revision: the defaults again, with no error.
  const restored = await R.restore('world', seeded.draft.id, actor, draft.id)
  assert.deepEqual(await envOf(await R.readRevision(restored.id)), D.ENVIRONMENT_DEFAULTS, 'the older world reads as the defaults')
  const history = await R.history('world')
  assert.ok(history.length >= 3, `history keeps every step (${history.length})`)
})

/* ---- the atmosphere in a scene (no renderer: a stand-in with the fields it sets) ---- */
test('the atmosphere moves the sun and the shadows with the day, keeps one fog, and changes uniforms only', () => {
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(), hemi = new THREE.HemisphereLight(), renderer = { toneMappingExposure: 1 }
  const offset = new THREE.Vector3(60, 120, 40), rig = new ShadowRig({ renderer: { shadowMap: {} }, sun, offset })
  const a = new Atmosphere({ scene, renderer, sun, hemisphere: hemi, rig, sunOffset: offset, player: true, settings: { ...D.ENVIRONMENT_DEFAULTS, dayMinutes: 1 }, now: 0 })
  const fog = scene.fog, sky = a.sky.material, camera = new THREE.PerspectiveCamera()
  const seen = new Set()
  for (let t = 0; t <= 120_000; t += 500) {
    a.update(t, camera, 0)
    const st = a.state(t); seen.add(st.name)
    assert.equal(scene.fog, fog, 'the same fog object: no program is rebuilt')
    assert.ok(st.elevation >= 16 - 1e-6 && renderer.toneMappingExposure >= D.FLOORS.exposure && sun.intensity >= D.FLOORS.sun)
    assert.ok(Math.abs(rig.dir.length() - 1) < 1e-9 && rig.dir.y > 0.27, 'the shadow camera follows a sun above the horizon')
    assert.ok(Math.abs(offset.length() - a.distance) < 1e-6, 'the sun keeps its distance')
  }
  assert.equal(seen.size, 6, `every phase in one round trip (${[...seen]})`)
  assert.equal(a.sky.material, sky, 'one sky material throughout')
  assert.ok(a.sunTurns > 10, 'the sun turned in steps')
  // The map's photograph: neutral midday, then everything back.
  const before = [sun.intensity, renderer.toneMappingExposure, scene.fog.color.getHex()]
  const restore = a.photograph(); assert.equal(typeof restore, 'function'); restore()
  assert.deepEqual([sun.intensity, renderer.toneMappingExposure, scene.fog.color.getHex()], before)
  a.dispose(); assert.equal(scene.fog, null)
})

test('ShadowRig.setDirection: a unit direction, its basis, the offset at the rig’s length, and a redraw', () => {
  const sun = new THREE.DirectionalLight(), rig = new ShadowRig({ renderer: { shadowMap: {} }, sun, offset: new THREE.Vector3(60, 120, 40) })
  rig.dirty = false
  rig.setDirection(new THREE.Vector3(1, 1, 0))
  assert.ok(Math.abs(rig.dir.length() - 1) < 1e-12 && Math.abs(rig.offset.length() - rig.length) < 1e-9)
  assert.ok(Math.abs(rig.right.dot(rig.dir)) < 1e-9 && Math.abs(rig.up.dot(rig.dir)) < 1e-9 && Math.abs(rig.right.dot(rig.up)) < 1e-9, 'an orthonormal basis')
  assert.ok(rig.dirty && Number.isNaN(rig.ix), 'the shadow map is drawn again, re-snapped')
})

test('the trees’ wind is a vertex-shader change with its own program key, chained after any other', () => {
  const m = new THREE.MeshStandardMaterial(); let other = 0
  m.onBeforeCompile = () => { other++ }
  windMaterial(m, { uWindTime: { value: 0 }, uWindStrength: { value: 1 }, uWindDir: { value: new THREE.Vector2(1, 0) } })
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader }
  m.onBeforeCompile(shader, null)
  assert.equal(other, 1, 'the material’s own hook still runs')
  assert.ok(!shader.vertexShader.includes('#include <project_vertex>') && /uWindTime/.test(shader.vertexShader) && shader.uniforms.uWindTime)
  assert.match(m.customProgramCacheKey(), /world-wind/)
})

/* ---- the ground detail ---- */
/** A 60 × 60 m ground map: grass, a paved square, a blocked block (a building), sea past x = 50. */
function fakeMap() {
  const cell = 1, w = 60, h = 60, minX = -10, minZ = -10, kind = new Uint8Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = minX + i + 0.5, z = minZ + j + 0.5
    kind[j * w + i] = x > 40 ? GROUND.none : x > 5 && x < 15 && z > 5 && z < 15 ? GROUND.paved : x > 20 && x < 26 && z > 20 && z < 26 ? GROUND.blocked : GROUND.grass
  }
  const map = { cell, w, h, minX, minZ, kind }
  map.index = (x, z) => { const i = Math.floor((x - minX) / cell), j = Math.floor((z - minZ) / cell); return i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i }
  map.kindAt = (x, z) => { const i = map.index(x, z); return i < 0 ? GROUND.none : kind[i] }
  map.all = (x, z, r, kinds) => { const k = Math.floor(r / cell) * cell; for (let dz = -k; dz <= r; dz += cell) for (let dx = -k; dx <= r; dx += cell) { if (dx * dx + dz * dz > r * r + 0.01) continue; const i = map.index(x + dx, z + dz); if (i < 0 || !((1 << kind[i]) & kinds)) return false } return true }
  map.heightAt = (x, z) => (map.kindAt(x, z) === GROUND.paved ? 0.25 : 0.1 + x * 0.001)
  return map
}
const sources = () => ({
  broadleaf: [{ x: 0, y: 0.1, z: 0, s: 1, seed: hash3(0, 0, 1) }, { x: 22, y: 0.1, z: 30, s: 1.2, seed: hash3(22, 30, 1) }, { x: 38, y: 0.1, z: 0, s: 1, seed: hash3(38, 0, 1) }],
  cherry: [], snowPine: [], pine: [{ x: 30, y: 0.1, z: 40, s: 1, seed: hash3(30, 40, 1) }], palm: [],
  flowers: [{ x: -2, y: 0.1, z: 30, s: 1, seed: hash3(-2, 30, 1) }], rocks: [{ x: 30, y: 0.1, z: 10, s: 1, seed: hash3(30, 10, 1) }],
})

test('the ground detail is placed deterministically, only on open ground, at the ground’s height, never on blocked ground or the sea', () => {
  const map = fakeMap(), a = placeDecor(map, sources()), b = placeDecor(map, sources())
  assert.deepEqual(a, b, 'the same world grows the same detail')
  const all = [...a.cards, ...a.uprights, ...a.pebbles]
  assert.ok(a.stats.leaves > 40 && a.stats.twigs > 0 && a.stats.cones > 0 && a.stats.pebbles > 0 && a.stats.flowers > 0, JSON.stringify(a.stats))
  for (const p of all) {
    const k = map.kindAt(p.x, p.z)
    assert.ok(k !== GROUND.blocked && k !== GROUND.none, `on open ground (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`)
    assert.equal(p.y, map.heightAt(p.x, p.z), 'at the ground’s height: neither floating nor sunk')
  }
  // Flowers, clover and sprigs only on grass (leaves may also lie on paving); the tree at the sea’s edge drops none into it (checked above).
  for (const p of all) if ([CELLS.daisy, CELLS.flower5, CELLS.florets, CELLS.clover, CELLS.clover4, CELLS.sprig, CELLS.sprigBell].includes(p.cell)) assert.equal(map.kindAt(p.x, p.z), GROUND.grass)
  // Varied: several leaf shapes, sizes and colours.
  const leaves = a.cards.filter((p) => p.movable)
  assert.ok(new Set(leaves.map((p) => p.cell)).size >= 4 && new Set(leaves.map((p) => p.colour)).size >= 6 && Math.max(...leaves.map((p) => p.sx)) - Math.min(...leaves.map((p) => p.sx)) > 0.1)
})

test('density follows the settings and the tier; zero grows nothing of that kind', () => {
  const map = fakeMap(), full = placeDecor(map, sources(), { leaves: 1, detail: 1 }), more = placeDecor(map, sources(), { leaves: 2, detail: 2 }), none = placeDecor(map, sources(), { leaves: 0, detail: 0 })
  assert.ok(more.stats.leaves > full.stats.leaves * 1.6 && more.stats.flowers > full.stats.flowers)
  assert.equal(none.stats.leaves + none.stats.flowers + none.stats.clover + none.stats.twigs + none.stats.tufts + none.stats.soil + none.stats.pebbles, 0)
  assert.ok(TIERS[0].density > TIERS[1].density && TIERS[1].density > TIERS[2].density && !TIERS[2].interact && TIERS[2].falling === 0)
})

/* ---- ambient sound ---- */
test('ambient sound plays only unmuted, with volume, effects on and motion allowed; birds sing where there are trees', () => {
  const calls = []
  const audio = { ctx: {}, muted: true, volume: 1, environment: (kind, amount) => calls.push([kind, amount]) }
  let rustle = 3
  const decor = { takeRustle: () => { const r = rustle; rustle = 0; return r }, fallNear: [1, 2, 3] }
  const amb = new Ambience({ audio: () => audio, atmosphere: { look: { s: 0.1 } }, decor, random: () => 0.5 })
  amb.update(0); assert.equal(calls.length, 0, 'muted: nothing (and the rustle is consumed)')
  audio.muted = false; amb.update(10, { effects: false }); assert.equal(calls.length, 0, 'effects off: nothing')
  amb.update(20, { motion: false }); assert.equal(calls.length, 0, 'reduced motion: nothing')
  rustle = 5; amb.update(30); assert.deepEqual(calls.map((c) => c[0]), ['leaves', 'bird'])
  amb.update(40); assert.equal(calls.length, 2, 'the next bird waits')
  decor.fallNear = []; amb.nextBird = 0; amb.update(50); assert.equal(calls.length, 2, 'no trees, no birds')
  assert.ok(birdActivity(0.12) > birdActivity(0.5) && birdActivity(0.88) > birdActivity(0.5) && birdActivity(0.5) >= 0.35)
})

test('?atmos=off and ?daytime= are QA switches: never on a visitor’s host', () => {
  assert.equal(qaSwitches('?atmos=off&daytime=sunset', 'portfolio.example.com').atmosOff, false)
  assert.equal(qaSwitches('?atmos=off&daytime=sunset', 'portfolio.example.com').daytime, null)
  const s = qaSwitches('?qa&atmos=off&daytime=sunset', 'portfolio.example.com')
  assert.equal(s.atmosOff, true); assert.equal(s.daytime, 'sunset')
})

/* ---- the Projects board's directory (runtime/project-directory.js) ---- */
test('the directory lists the site’s projects, marks those on the island, links to /projects/<slug>, and falls back to the board’s own list', async () => {
  const { loadDirectory } = await import('../../public/archipelago/preview/runtime/project-directory.js')
  const local = [{ id: 'focus', slug: 'focus', title: 'Focus' }, { id: 'cinquillo-fair', slug: 'cinquillo-fair-variant', title: 'Cinquillo' }]
  const answer = (body, ok = true) => async () => ({ ok, json: async () => body })
  const site = await loadDirectory({ local, fetchImpl: answer({ generatedAt: 'x', projects: [
    { id: 'focus', slug: 'focus', title: 'Focus', summary: 'A', groupLabel: 'Personal', year: '2025', language: 'TypeScript', source: 'portfolio' },
    { id: 'gh-1', slug: 'tiny-tool', title: 'Tiny tool', groupLabel: 'GitHub', year: 2024, language: null, source: 'github' },
    { id: 'x', slug: '../../admin', title: 'Escape' }, { id: 'y', slug: 'no-title' }, 'nonsense',
    { id: 'cinquillo-fair', slug: 'cinquillo-fair-variant', title: 'Cinquillo <b>fair</b>' },
  ] }) })
  assert.equal(site.from, 'site')
  assert.deepEqual(site.entries.map((e) => [e.slug, e.href, e.onIsland, e.source]), [['focus', '/projects/focus', true, 'portfolio'], ['tiny-tool', '/projects/tiny-tool', false, 'github'], ['cinquillo-fair-variant', '/projects/cinquillo-fair-variant', true, 'portfolio']])
  assert.equal(site.entries[2].title, 'Cinquillo <b>fair</b>', 'kept as text: focus-ui.js never writes it as markup')
  for (const failing of [async () => { throw new Error('offline') }, answer({}, false), answer({ projects: 'no' }), answer({ projects: [] })]) {
    const found = await loadDirectory({ local, fetchImpl: failing })
    assert.equal(found.from, 'world'); assert.deepEqual(found.entries.map((e) => e.href), ['/projects/focus', '/projects/cinquillo-fair-variant'])
  }
})
