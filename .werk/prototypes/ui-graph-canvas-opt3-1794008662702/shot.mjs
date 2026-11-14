import { chromium } from '/Users/eryk.napierala/.npm/_npx/705bc6b22212b352/node_modules/playwright/index.mjs'
const dir = process.argv[2]
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1400, height: 900 } })
p.on('pageerror', e => console.log('PAGEERROR', e.message))
p.on('console', m => console.log('console', m.text()))
await p.goto('file://' + dir + '/index.html')
await p.waitForTimeout(400)
await p.screenshot({ path: dir + '/shot.png' })
await p.evaluate(() => window.__zoomOut())
await p.waitForTimeout(200)
await p.screenshot({ path: dir + '/shot-out.png' })
for (const id of process.argv.slice(3)) {
  await p.evaluate(i => { location.hash = '#' + i }, id); await p.waitForTimeout(800)
  await p.screenshot({ path: dir + '/x-' + id.replace(/[^a-z0-9-]/gi, '_') + '.png' })
}
await b.close()
