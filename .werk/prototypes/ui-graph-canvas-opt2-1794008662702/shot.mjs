import { chromium } from '/Users/eryk.napierala/.npm/_npx/705bc6b22212b352/node_modules/playwright/index.mjs'
const dir = process.argv[2]
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1400, height: 900 } })
p.on('pageerror', e => console.log('PAGEERROR', e.message))
await p.goto('file://' + dir + '/index.html#map-links')
await p.waitForTimeout(400)
await p.screenshot({ path: dir + '/shot.png' })
// Zoom out until most of the map fits, with map-links still in the centre.
await p.evaluate(() => { const c = window.__cam; const x = c.cam.x, y = c.cam.y; c.cam.k = 0.97 * Math.min(450 / Math.max(y, c.bounds.h - y), 700 / Math.max(x, c.bounds.w - x)); c.render() })
await p.waitForTimeout(300)
await p.screenshot({ path: dir + '/shot-out.png' })
for (const k of (process.argv[3] || '').split(',').filter(Boolean)) {
  await p.evaluate(k => { const c = window.__cam; c.cam.k = +k; c.render() }, k)
  await p.waitForTimeout(200)
  await p.screenshot({ path: dir + '/x-' + k + '.png' })
}
console.log(await p.evaluate(() => JSON.stringify(window.__cam.bounds)))
await b.close()
