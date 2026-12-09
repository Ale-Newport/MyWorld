/* The studio's Environment panel (runtime/environment-panel.js), without an admin session: the studio page is served from its template
   (src/server/world-studio/studio-template.ts) with an empty config, as scripts/qa/world-studio-drive.mjs does, so it edits the published world in
   memory and nothing is saved.

     QA_BASE=http://localhost:3220 node scripts/qa/world-atmos-studio.mjs

   Checks: the admin's "Environment & daylight" message opens the panel; every control writes worldVariant.environment as one undoable edit, only
   what differs from the defaults, and the studio shows it at once (the cycle, the start, the light, the leaves regrown); undo and redo come back to the
   panel; the document the studio saves carries the settings; the previews hold the sun and store nothing; Restore defaults stores nothing again;
   Validate World warns about a value the runtime cannot read; a test drive grows the decor again from the edited world. */
import { BASE, launch, sleep, assert, finish, watch } from './lib.mjs'
import path from 'node:path'
import fs from 'node:fs'
const OUT = path.resolve('.qa/runs/world-atmos')
fs.mkdirSync(OUT, { recursive: true })
const results = []
const html = (await import(new URL('../../src/server/world-studio/studio-template.ts', import.meta.url))).STUDIO_HTML.replace('<!--CONFIG-->', '<script>window.ARCHIPELAGO_CONFIG={}</script>')
const browser = await launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = watch(page)
await page.route(`${BASE}/archipelago/preview/studio-qa.html`, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }))
await page.goto(`${BASE}/archipelago/preview/studio-qa.html`, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.dataset.ready === 'true', null, { timeout: 240_000 })
await page.waitForSelector('#environment-properties', { state: 'attached', timeout: 30_000 })
const env = () => page.evaluate(() => { const v = globalThis.__archipelago.root.userData.worldVariant; return v?.environment ? { ...v.environment } : null })
const live = () => page.evaluate(() => globalThis.__archipelago.atmosphere.state())
const form = () => page.evaluate(() => ({ cycle: document.querySelector('#env-cycle').checked, start: document.querySelector('#env-start').value, leaves: +document.querySelector('#env-leaves').value, status: document.querySelector('#env-status').textContent }))

assert(await page.evaluate(() => !document.body.dataset.player && !!globalThis.__archipelago.atmosphere && document.querySelector('#environment-properties').closest('#inspector') !== null), 'the studio has the Environment panel in its inspector', results)
assert((await env()) === null && (await form()).cycle && (await form()).start === 'morning', 'an untouched world stores nothing and the panel shows the defaults', results)
// The admin's More → Environment & daylight posts this message to the studio.
await page.evaluate(() => window.postMessage({ type: 'archipelago:environment' }, location.origin))
await page.waitForFunction(() => document.querySelector('#environment-properties').open)
assert(true, 'the admin’s “Environment & daylight” opens the panel', results)
await page.locator('#environment-properties').scrollIntoViewIfNeeded()
await page.screenshot({ path: path.join(OUT, 'studio-environment.png') })

// The cycle off, a start: one undoable edit each, shown at once.
await page.locator('#env-cycle').uncheck()
await sleep(200)
assert(JSON.stringify(await env()) === '{"cycle":false}' && (await live()).cycle === false && (await page.evaluate(() => !document.querySelector('#undo').disabled)), `switching the cycle off stores {cycle:false} only, as an undoable edit (${JSON.stringify(await env())})`, results)
await page.locator('#env-start').selectOption('sunset')
await sleep(300)
const fixed = await live()
assert(JSON.stringify(await env()) === '{"cycle":false,"start":"sunset"}' && fixed.s === 1 && fixed.direction === 0, `a fixed sunset: stored and shown (s ${fixed.s}, elevation ${fixed.elevation}°)`, results)
// Leaves: the decor is grown again with more of them.
const before = await page.evaluate(() => globalThis.__archipelago.decor.state().leaves)
await page.evaluate(() => { const r = document.querySelector('#env-leaves'); r.value = '2'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })) })
await sleep(400)
const after = await page.evaluate(() => globalThis.__archipelago.decor.state().leaves)
assert((await env()).leaves === 2 && after > before * 1.5, `Fallen leaves 200%: stored, and the leaves grown again (${before} → ${after})`, results)
// The document the studio saves carries them.
const saved = await page.evaluate(() => { const doc = globalThis.__archipelago.editor.document(); const st = Object.values(doc.states).find((s) => s?.data?.worldVariant); return st?.data.worldVariant.environment ?? null })
assert(saved && saved.cycle === false && saved.start === 'sunset' && saved.leaves === 2, `the world document the studio saves carries them (${JSON.stringify(saved)})`, results)
// Undo and redo reach the panel.
await page.locator('#undo').click()
await sleep(800)
assert(JSON.stringify(await env()) === '{"cycle":false,"start":"sunset"}' && (await form()).leaves === 1, 'undo takes the leaves back, and the panel follows', results)
await page.locator('#undo').click()
await sleep(800)
assert(JSON.stringify(await env()) === '{"cycle":false}' && (await form()).start === 'morning' && (await live()).s !== 1, 'a second undo, the start', results)
await page.locator('#redo').click()
await sleep(800)
assert(JSON.stringify(await env()) === '{"cycle":false,"start":"sunset"}' && (await form()).start === 'sunset', 'redo brings it back', results)
// The previews hold the sun and store nothing.
await page.locator('#env-cycle').check()
await sleep(200)
const stored = JSON.stringify(await env())
await page.locator('#environment-properties .env-preview button[data-at="midday"]').click()
await sleep(200)
const held = await live()
assert(held.held && held.s === 0.5 && JSON.stringify(await env()) === stored && /Previewing Midday/.test((await form()).status), `the Midday preview holds the sun (${held.elevation}°) and stores nothing`, results)
await page.locator('#environment-properties .env-preview button[data-at=""]').click()
await sleep(300)
assert(!(await live()).held, 'Follow the clock lets it run again', results)
// Restore defaults: nothing stored.
await page.locator('#env-defaults').click()
await sleep(300)
assert((await env()) === null && (await live()).cycle && (await form()).start === 'morning', 'Restore defaults stores nothing again', results)
// Validate World warns about a value the runtime cannot read.
await page.evaluate(() => { const A = globalThis.__archipelago; A.editor.mutate(() => { A.root.userData.worldVariant.environment = { dayMinutes: 600, start: 'midnight' } }) })
await page.locator('#validate-world').click()
await page.waitForFunction(() => document.querySelector('#validation-dialog').open)
const report = await page.evaluate(() => [...document.querySelectorAll('#validation-list button')].map((b) => b.textContent).filter((t) => /environment/i.test(t)))
assert(report.length === 2 && report.every((t) => t.startsWith('WARNING')), `Validate World warns about them (${report.join(' | ')})`, results)
await page.evaluate(() => document.querySelector('#validation-dialog').close())
assert((await form()).start === 'morning', 'and the panel reads them tolerantly (an unknown start is the default)', results)
await page.locator('#undo').click()
await sleep(700)
// A test drive grows the decor again from the edited world.
await page.evaluate(() => globalThis.__archipelago.editor.select([]))
await page.locator('#drive').click()
await page.waitForFunction(() => globalThis.__archipelago.mode === 'drive', null, { timeout: 60_000 })
await sleep(1500)
const drove = await page.evaluate(() => globalThis.__archipelago.decor.state())
assert(drove.built && drove.pieces > 1000, `a studio test drive has the ground detail (${drove.pieces} pieces)`, results)
await page.keyboard.press('Escape')
await page.waitForFunction(() => globalThis.__archipelago.mode === 'edit', null, { timeout: 30_000 })
assert(errors.length === 0, `no console errors ${errors.slice(0, 3).join(' | ')}`, results)
await browser.close()
finish(results)
