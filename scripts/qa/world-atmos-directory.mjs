/* The Projects board's directory: every project of the portfolio from the board's focus bar (focus-ui.js, runtime/project-directory.js).

     QA_BASE=http://localhost:3220 node scripts/qa/world-atmos-directory.mjs

   The car is parked at the board's reading spot and E opens it, as a player does. Checks: nothing is fetched before the directory is
   opened; "All projects" opens it and fetches GET /api/world/projects once; the projects with a place on the island are marked; every
   entry is a link to /projects/<slug> in a new tab; a second opening fetches nothing; leaving the board closes it. With the route
   failing (answered 500 here), the directory is the board's own projects and says so. A phone: the bar and the list fit the screen. */
import { launch, BASE, sleep, assert, finish, watch } from './lib.mjs'
import path from 'node:path'
import fs from 'node:fs'
const OUT = path.resolve('.qa/runs/world-atmos')
fs.mkdirSync(OUT, { recursive: true })
const results = []
const browser = await launch()

async function board(context = {}, { fail = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...context })
  const page = await ctx.newPage(), errors = watch(page), asked = []
  page.on('request', (r) => { if (r.url().includes('/api/world/projects')) asked.push(r.url()) })
  if (fail) await page.route('**/api/world/projects', (route) => route.fulfill({ status: 500, body: 'no' }))
  await page.goto(`${BASE}/archipelago/preview/index.html?qa`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.ready === 'true', null, { timeout: 600_000 })
  await sleep(1500)
  await page.evaluate(async () => {
    const a = window.__archipelago, i = a.gameplay.instances.find((i) => i.parts.projects)
    const at = i.references.position('refInteractivePoint')
    a.driving.place({ position: i.physics.point(at.clone().add(new a.THREE.Vector3(0.8, 0.5, 0.8))), rotation: Math.PI * 1.25 })
    i.parts.projects.attract = -1e9
    document.getElementById('world').focus({ preventScroll: true })
    await new Promise((r) => setTimeout(r, 1300))
  })
  await page.waitForFunction(() => window.__archipelago.gameplay.instances.some((i) => i.parts.projects && i.prompts.activeLabel === 'Projects'), null, { timeout: 8000 })
  await page.keyboard.press('KeyE')
  await page.waitForFunction(() => window.__archipelago.gameplay.instances.find((i) => i.parts.projects).parts.projects.state === 'open', null, { timeout: 15_000 })
  await sleep(400)
  return { ctx, page, errors, asked }
}
const listed = (page) => page.evaluate(() => {
  const panel = document.getElementById('focus-directory'), links = [...panel.querySelectorAll('a.focus-dir-link')]
  const r = panel.getBoundingClientRect()
  return { shown: !panel.hidden, head: panel.querySelector('.focus-dir-head').textContent, count: links.length, island: panel.querySelectorAll('.focus-dir-island').length,
    hrefs: links.map((a) => a.getAttribute('href')), blank: links.every((a) => a.target === '_blank' && /noopener/.test(a.rel)), expanded: document.getElementById('focus-dir').getAttribute('aria-expanded'),
    inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0, board: window.__archipelago.gameplay.instances.find((i) => i.parts.projects).parts.projects.items.length }
})

{
  const { ctx, page, errors, asked } = await board()
  assert(asked.length === 0 && await page.locator('#focus-dir').isVisible(), `the focus bar offers “All projects”, and nothing was fetched yet (${asked.length} requests)`, results)
  await page.locator('#focus-dir').click()
  await page.waitForFunction(() => document.querySelectorAll('#focus-directory a.focus-dir-link').length > 0, null, { timeout: 30_000 })
  const d = await listed(page)
  console.log('  directory', JSON.stringify({ head: d.head, count: d.count, island: d.island, board: d.board }))
  assert(asked.length === 1 && d.shown && d.expanded === 'true', `opening it fetches /api/world/projects once (${asked.length})`, results)
  assert(d.count > 0 && d.hrefs.every((h) => /^\/projects\/[a-z0-9-]+$/.test(h)) && d.blank, `${d.count} projects, each a link to /projects/<slug> in a new tab`, results)
  assert(d.island > 0 && d.island <= d.board && /with a place on the island/.test(d.head), `those with a place on the island are marked (${d.island}; “${d.head}”)`, results)
  assert(d.inside, 'the list is inside the window', results)
  await page.screenshot({ path: path.join(OUT, 'directory.png') })
  await page.locator('#focus-dir').click(); await sleep(200)
  await page.locator('#focus-dir').click(); await sleep(400)
  assert(asked.length === 1 && (await listed(page)).count === d.count, 'closed and opened again, it fetches nothing more', results)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.__archipelago.gameplay.instances.find((i) => i.parts.projects).parts.projects.state === 'closed', null, { timeout: 15_000 })
  assert(await page.evaluate(() => document.getElementById('focus-bar').hidden && document.getElementById('focus-directory').hidden), 'leaving the board closes the directory with the bar', results)
  assert(errors.length === 0, `no console errors ${errors.slice(0, 3).join(' | ')}`, results)
  await ctx.close()
}
{
  const { ctx, page, errors } = await board({}, { fail: true })
  await page.locator('#focus-dir').click()
  await page.waitForFunction(() => document.querySelectorAll('#focus-directory a.focus-dir-link').length > 0, null, { timeout: 30_000 })
  const d = await listed(page)
  assert(d.count > 0 && d.count <= d.board && d.island === d.count && /could not be loaded/.test(d.head), `with the route failing, the board's own ${d.count} projects (“${d.head}”)`, results)
  // The failed request is the page's own 500 (routed here), reported by the browser as a resource error: anything else fails.
  const other = errors.filter((e) => !/500|Failed to load resource/.test(e))
  assert(other.length === 0, `no other console errors ${other.slice(0, 3).join(' | ')}`, results)
  await ctx.close()
}
{
  const { ctx, page, errors } = await board({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await page.locator('#focus-dir').tap()
  await page.waitForFunction(() => document.querySelectorAll('#focus-directory a.focus-dir-link').length > 0, null, { timeout: 30_000 })
  const fit = await page.evaluate(() => { const bar = document.getElementById('focus-bar').getBoundingClientRect(), list = document.getElementById('focus-directory').getBoundingClientRect(); return { bar: bar.left >= 0 && bar.right <= innerWidth, list: list.left >= 0 && list.right <= innerWidth && list.top >= 0 } })
  await page.screenshot({ path: path.join(OUT, 'directory-phone.png') })
  assert(fit.bar && fit.list, `a phone: the bar and the list fit the screen (${JSON.stringify(fit)})`, results)
  assert(errors.length === 0, `phone: no console errors ${errors.slice(0, 3).join(' | ')}`, results)
  await ctx.close()
}
await browser.close()
finish(results)
