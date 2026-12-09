/* The island's daylight cycle and ground detail, in the player (/world's iframe page), headless.

     QA_BASE=http://localhost:3220 node scripts/qa/world-atmos.mjs [--out DIR]

   The cycle (runtime/daylight.js, runtime/atmosphere.js): the clock is moved through a whole round trip, sunrise → sunset → sunrise, in 120 steps
   (atmosphere.offset, a QA fast-forward; the sun, the light, the sky, the fog and the water follow it each frame). Checks: the time of day is
   continuous, goes forward and then back, visits every phase both ways and turns smoothly at both ends (still at the turn); the sun never goes below
   16° (never night); the light never drops below its floors; no shader program is compiled after the world is ready, at any time of day; a picture of
   each phase is neither dark nor blown out (mean and clipped pixels). One screenshot per phase.

   The ground detail (runtime/decor.js): grown, deterministic (a reload grows the same), nothing on blocked ground or in the air (every leaf on the
   ground it was given), leaves pushed by the car and settled again on the ground. Effects: under prefers-reduced-motion no creature flies and the
   wind is still; a phone gets the lighter tier.

   The world's own mechanics with it: driving, the M map (whose photograph is lit neutrally and gives the light back), travel, all with the cycle
   still running. ?atmos=off: the world as it was, without the cycle or the decor. Console errors fail every part. */
import sharp from 'sharp'
import { launch, BASE, sleep, assert, finish, watch } from './lib.mjs'
import path from 'node:path'
import fs from 'node:fs'

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback }
const OUT = path.resolve(arg('out', '.qa/runs/world-atmos'))
fs.mkdirSync(OUT, { recursive: true })
const results = []
const browser = await launch()
const PHASES = ['sunrise', 'morning', 'midday', 'afternoon', 'golden', 'sunset']

async function open(query = '', context = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...context })
  const page = await ctx.newPage(), errors = watch(page)
  await page.goto(`${BASE}/archipelago/preview/index.html?qa${query}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.ready === 'true', null, { timeout: 600_000 })
  await sleep(1500)
  return { ctx, page, errors }
}
const frames = (page, n = 2) => page.evaluate((n) => new Promise((done) => { let k = 0; const step = () => (++k >= n ? done() : requestAnimationFrame(step)); requestAnimationFrame(step) }), n)
/** Mean luminance (0..1) and the share of blown-out pixels of a screenshot, the HUD's corners left out. */
async function picture(page, file) {
  const buffer = await page.screenshot({ path: file, quality: 80, type: 'jpeg' })
  const { data, info } = await sharp(buffer).extract({ left: 0, top: 90, width: 1440, height: 700 }).resize(360, 175).raw().toBuffer({ resolveWithObject: true })
  let sum = 0, clipped = 0
  for (let i = 0; i < data.length; i += info.channels) { const l = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255; sum += l; if (data[i] > 250 && data[i + 1] > 250 && data[i + 2] > 250) clipped++ }
  const n = data.length / info.channels
  return { mean: sum / n, clipped: clipped / n }
}

/* ---- the cycle ------------------------------------------------------------------------------------------------ */
{
  const { ctx, page, errors } = await open()
  // The player goes on preparing programs in idle time after it is ready (the drive's first sights): wait until the count holds still.
  const settledPrograms = await page.evaluate(async () => { const r = __archipelago.renderer; let last = -1, still = 0; for (let i = 0; i < 120 && still < 6; i++) { await new Promise((d) => setTimeout(d, 500)); const n = r.info.programs.length; still = n === last ? still + 1 : 0; last = n } return last })
  const base = await page.evaluate(() => { const A = __archipelago; return { programs: A.renderer.info.programs.length, state: A.atmosphere?.state(), fog: !!A.scene.fog, sky: !!A.scene.getObjectByName('Atmosphere · sky') } })
  assert(base.state && base.state.cycle && base.fog, `the player runs the daylight cycle (${base.state?.name}, ${base.state?.settings.dayMinutes} min each way)`, results)
  // A whole round trip in 120 steps, then the turns up close.
  const sweep = await page.evaluate(async () => {
    const A = __archipelago, a = A.atmosphere, c = a.clock, out = []
    const at = (p) => { const now = performance.now(); a.offset = (p - c.phaseAt(now)) * c.period }
    const tick = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const read = (p) => { const s = a.state(); return { p, s: s.s, direction: s.direction, name: s.name, elevation: s.elevation, sun: s.sunIntensity, hemi: s.hemisphere, exposure: s.exposure, fogFar: s.fog.far } }
    for (let i = 0; i <= 120; i++) { at(i / 120); await tick(); out.push(read(i / 120)) }
    const turns = []
    for (const p of [0.4995, 0.5, 0.5005, 0.9995, 1.0005]) { at(p); await tick(); turns.push(read(p)) }
    at(0.25); await tick()
    return { out, turns, programs: A.renderer.info.programs.length, turnsOfSun: a.sunTurns }
  })
  const S = sweep.out
  let maxJump = 0, maxLight = 0
  for (let i = 1; i < S.length; i++) { maxJump = Math.max(maxJump, Math.abs(S[i].s - S[i - 1].s)); maxLight = Math.max(maxLight, Math.abs(S[i].sun - S[i - 1].sun), Math.abs(S[i].exposure - S[i - 1].exposure)) }
  // ds/dp is at most 2/(1 - EASE) = 2.33: 1/120 of a round trip moves s by at most 0.0194.
  assert(maxJump <= 0.02, `the time of day is continuous through the round trip (largest step ${maxJump.toFixed(4)} for 1/120 of it)`, results)
  assert(maxLight <= 0.05, `the light changes gradually (largest step in sun intensity or exposure ${maxLight.toFixed(3)})`, results)
  const forward = S.filter((x) => x.p > 0.01 && x.p < 0.49), back = S.filter((x) => x.p > 0.51 && x.p < 0.99)
  assert(forward.every((x) => x.direction === 1) && back.every((x) => x.direction === -1), 'it goes towards sunset for the first half of the round trip and back towards sunrise for the second', results)
  const seen = (list) => PHASES.filter((n) => list.some((x) => x.name === n))
  assert(seen(forward).length === 6 && seen(back).length === 6, `every phase is visited both ways (out: ${seen(forward).join(', ')}; back: ${seen(back).join(', ')})`, results)
  const [b1, mid, a1, b0, a0] = sweep.turns
  assert(b1.direction === 1 && a1.direction === -1 && b1.s > 0.9999 && a1.s > 0.9999 && mid.s > 0.9999, `it turns at sunset still: s ${b1.s} → ${mid.s} → ${a1.s} around the turn`, results)
  assert(b0.direction === -1 && a0.direction === 1 && b0.s < 0.0001 && a0.s < 0.0001, `and at sunrise: s ${b0.s} → ${a0.s}`, results)
  const lowest = Math.min(...S.map((x) => x.elevation)), dimmest = Math.min(...S.map((x) => x.sun)), hemi = Math.min(...S.map((x) => x.hemi))
  assert(lowest >= 15.99, `the sun never goes below 16° above the horizon (lowest ${lowest}°): never night`, results)
  assert(dimmest >= 1.4 && hemi >= 1.3, `the light keeps its floors (sun ≥ 1.4: ${dimmest}; sky light ≥ 1.3: ${hemi})`, results)
  assert(sweep.programs === base.programs, `no shader is compiled by the time of day (${base.programs} programs before the round trip, ${sweep.programs} after; the count had settled at ${settledPrograms})`, results)
  assert(sweep.turnsOfSun > 0, `the sun and its shadows turned with the day (${sweep.turnsOfSun} steps)`, results)
  // One picture per phase, held: neither dark nor blown out.
  const looks = {}
  for (const name of PHASES) {
    await page.evaluate((n) => __archipelago.atmosphere.preview(n), name)
    await frames(page, 4); await sleep(200)
    looks[name] = await picture(page, path.join(OUT, `cycle-${name}.jpg`))
  }
  await page.evaluate(() => __archipelago.atmosphere.preview(null))
  const means = Object.values(looks).map((l) => l.mean), noon = looks.midday.mean
  console.log('  luminance', Object.entries(looks).map(([n, l]) => `${n} ${l.mean.toFixed(3)} (${(l.clipped * 100).toFixed(2)}% clipped)`).join(' · '))
  // Low suns are warmer and lower by design (long shadows cover more of the ground), never dark: a mid-tone at least, and two thirds of midday's.
  assert(Math.min(...means) >= 0.4 && Math.min(...means) >= noon * 0.65, `no phase is dark: the dimmest picture's mean is ${Math.min(...means).toFixed(3)}, ${(Math.min(...means) / noon * 100).toFixed(0)}% of midday's`, results)
  assert(Math.max(...means) <= noon * 1.2 && Object.values(looks).every((l) => l.clipped < 0.02), `none is blown out (brightest ${(Math.max(...means) / noon * 100).toFixed(0)}% of midday's; under 2% clipped pixels)`, results)
  // The clock keeps running (not held) through a drive, the map and a travel.
  const s0 = await page.evaluate(() => { const a = __archipelago.atmosphere; a.offset = (0.1 - a.clock.phaseAt(performance.now())) * a.clock.period; return a.state() })
  await page.keyboard.down('KeyW'); await sleep(2000); await page.keyboard.up('KeyW')
  const drove = await page.evaluate(() => { const d = __archipelago.driving; return { x: d.vehicle.position.x, z: d.vehicle.position.z } })
  const before = await page.evaluate(() => { const a = __archipelago.atmosphere.state(); return { sun: a.sunIntensity, fog: a.fog, exposure: a.exposure } })
  await page.keyboard.press('KeyM'); await page.waitForFunction(() => !document.querySelector('.atlas')?.hidden, null, { timeout: 20_000 }); await sleep(600)
  await page.keyboard.press('Escape'); await page.waitForFunction(() => document.querySelector('.atlas')?.hidden !== false, null, { timeout: 20_000 }); await frames(page, 3)
  const after = await page.evaluate(() => { const A = __archipelago, a = A.atmosphere.state(); return { sun: a.sunIntensity, fog: a.fog, exposure: a.exposure, sceneFog: A.scene.fog === A.atmosphere.fog } })
  assert(after.sceneFog && Math.abs(after.sun - before.sun) < 0.05 && Math.abs(after.exposure - before.exposure) < 0.02, `the M map opens and closes, and gives the light and the fog back (sun ${before.sun} → ${after.sun}, fog ${after.sceneFog ? 'kept' : 'lost'})`, results)
  const travel = await page.evaluate(() => { const d = __archipelago.driving, t = __archipelago.decor.sources.broadleaf[40]; for (const r of [6, 9, 12]) for (let k = 0; k < 8; k++) { const ar = d.arrival({ group: null, x: t.x + Math.cos(k) * r, z: t.z + Math.sin(k) * r, name: 'qa' }); if (ar.ok) { d.place(ar, { reason: 'travel' }); return true } } return false })
  await sleep(2500)
  const s1 = await page.evaluate(() => __archipelago.atmosphere.state())
  assert(Math.hypot(drove.x, drove.z) > 0 && travel && s1.s > s0.s && s1.direction === 1 && !s1.held, `the cycle runs on through driving, the map and a travel (s ${s0.s} → ${s1.s})`, results)
  assert(errors.length === 0, `cycle: no console errors ${errors.slice(0, 3).join(' | ')}`, results)
  await ctx.close()
}

/* ---- the ground detail ---------------------------------------------------------------------------------------- */
const placedOf = (page) => page.evaluate(() => {
  const D = __archipelago.decor, map = D.map, m4 = new __archipelago.THREE.Matrix4(), p = new __archipelago.THREE.Vector3()
  let pieces = 0, blocked = 0, off = 0, hash = 0
  for (const c of D.chunks) for (const mesh of c.meshes) for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m4); p.setFromMatrixPosition(m4); pieces++
    // A bed of worn soil or needles is centred on its tree's trunk (the trunk's own cell is blocked): its ring was checked instead.
    const cell = mesh.geometry.attributes.aDecor?.array[i * 3], bed = cell === 15 || cell === 16
    const kind = map.kindAt(p.x, p.z); if (!bed && (kind === 0 || kind === 4)) blocked++
    hash = (hash * 31 + Math.round(p.x * 100) + Math.round(p.z * 7)) | 0
  }
  const L = D.leaves; for (let k = 0; k < L.n; k++) { if (L.flying[k]) continue; const g = map.heightAt(L.x[k], L.z[k]); if (g !== null && Math.abs(L.y[k] - g) > 0.03) off++ }
  return { pieces, blocked, off, hash, state: D.state() }
})
{
  const { ctx, page, errors } = await open('&daytime=morning')
  const first = await placedOf(page)
  const st = first.state
  console.log('  decor', JSON.stringify({ pieces: st.pieces, meshes: st.meshes, chunks: st.chunks, placed: st.placed, ms: st.ms }))
  assert(st.built && st.pieces > 1500 && st.leaves > 500 && st.placed.flowers > 100 && st.placed.clover > 50 && st.placed.pebbles > 20 && st.placed.twigs > 20 && st.placed.tufts > 100, `the ground detail is grown: ${st.pieces} pieces (${st.leaves} leaves, ${st.placed.flowers} flowers, ${st.placed.clover} clover, ${st.placed.twigs} twigs, ${st.placed.pebbles} pebbles, ${st.placed.tufts} tufts) in ${st.meshes} instanced meshes`, results)
  assert(first.blocked === 0, `nothing stands on blocked ground or off the island (${first.blocked} of ${first.pieces})`, results)
  assert(first.off === 0, `every leaf lies on the ground under it (${first.off} floating or sunk)`, results)
  assert(st.ms.build < 400, `grown in ${st.ms.build} ms (ground map ${st.ms.map}, placement ${st.ms.place}), under the loading cover`, results)
  // Push: next to a grove, the car drives through.
  const spot = await page.evaluate(() => {
    const A = __archipelago, d = A.driving, trees = A.decor.sources.broadleaf
    const scored = trees.map((t) => ({ t, k: trees.filter((u) => Math.hypot(u.x - t.x, u.z - t.z) < 14).length })).sort((a, b) => b.k - a.k)
    for (const { t } of scored.slice(0, 6)) for (const r of [5, 7, 9]) for (let k = 0; k < 8; k++) { const ar = d.arrival({ group: null, x: t.x + Math.cos(k * 0.785) * r, z: t.z + Math.sin(k * 0.785) * r, name: 'grove' }); if (ar.ok) { d.place(ar, { reason: 'travel' }); return { x: t.x, z: t.z } } }
    return null
  })
  await sleep(1200)
  await page.screenshot({ path: path.join(OUT, 'decor-grove.jpg'), quality: 80 })
  await page.keyboard.down('KeyW'); await sleep(1500); await page.keyboard.down('KeyA'); await sleep(900); await page.keyboard.up('KeyA'); await sleep(600); await page.keyboard.up('KeyW')
  const pushed = await page.evaluate(() => __archipelago.decor.state())
  await page.screenshot({ path: path.join(OUT, 'decor-pushed.jpg'), quality: 80 })
  await sleep(4000)
  const settled = await placedOf(page)
  assert(spot && pushed.pushes > 5, `the car scatters the leaves it drives through (${pushed.pushes} pushes)`, results)
  assert(settled.state.flying === 0 && settled.off === 0, `and they land and settle on the ground (${settled.state.flying} still in the air, ${settled.off} off the ground)`, results)
  const creatures = await page.evaluate(() => { const D = __archipelago.decor; return { falling: D.falling.count, butterflies: D.butterflies.count, birds: D.birds.count, programs: __archipelago.renderer.info.programs.length } })
  assert(creatures.falling > 0 && creatures.butterflies > 0 && creatures.birds > 0, `leaves fall, butterflies and birds fly (${creatures.falling}, ${creatures.butterflies}, ${creatures.birds})`, results)
  assert(errors.length === 0, `decor: no console errors ${errors.slice(0, 3).join(' | ')}`, results)
  await ctx.close()
  // The same world grows the same detail.
  const again = await open('&daytime=morning')
  const second = await placedOf(again.page)
  assert(second.pieces === first.pieces && second.hash === first.hash, `deterministic: a reload grows the same ${second.pieces} pieces in the same places`, results)
  await again.ctx.close()
}

/* ---- reduced motion, a phone, ?atmos=off --------------------------------------------------------------------- */
{
  const { ctx, page, errors } = await open('', { reducedMotion: 'reduce' })
  const r = await page.evaluate(async () => { const A = __archipelago, w = A.atmosphere.wind.uWindTime.value; await new Promise((d) => setTimeout(d, 500)); const D = A.decor; return { falling: D.falling.count, butterflies: D.butterflies.count, birds: D.birds.count, wind: [w, A.atmosphere.wind.uWindTime.value] } })
  assert(r.falling + r.butterflies + r.birds === 0 && r.wind[0] === 0 && r.wind[1] === 0, `prefers-reduced-motion: nothing flies and the wind is still (${JSON.stringify(r)})`, results)
  assert(errors.length === 0, `reduced motion: no console errors ${errors.slice(0, 3).join(' | ')}`, results)
  await ctx.close()
}
{
  const { ctx, page, errors } = await open('', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  const r = await page.evaluate(() => __archipelago.decor.state())
  assert(r.buildTier >= 1 && r.butterflies <= 5, `a phone grows the lighter tier (tier ${r.buildTier}: ${r.pieces} pieces, ${r.butterflies} butterflies)`, results)
  await page.screenshot({ path: path.join(OUT, 'phone.jpg'), quality: 80 })
  assert(errors.length === 0, `phone: no console errors ${errors.slice(0, 3).join(' | ')}`, results)
  await ctx.close()
}
{
  const { ctx, page, errors } = await open('&atmos=off')
  const r = await page.evaluate(() => { const A = __archipelago; return { atmosphere: !!A.atmosphere, decor: !!A.decor, sky: !!A.scene.getObjectByName('Atmosphere · sky'), fog: !!A.scene.fog, mode: A.mode } })
  assert(!r.atmosphere && !r.decor && !r.sky && r.mode === 'drive', `?atmos=off: the world as it was, without the cycle or the decor (${JSON.stringify(r)})`, results)
  assert(errors.length === 0, `atmos=off: no console errors ${errors.slice(0, 3).join(' | ')}`, results)
  await ctx.close()
}

await browser.close()
finish(results)
